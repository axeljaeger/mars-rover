import { computed, Directive, effect, ElementRef, inject, input, output, type OnDestroy } from '@angular/core';

import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { CreateLineSystem } from '@babylonjs/core/Meshes/Builders/linesBuilder';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import type { LinesMesh } from '@babylonjs/core/Meshes/linesMesh';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { CreateTube } from '@babylonjs/core/Meshes/Builders/tubeBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Culling/ray';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Building, HarvesterState } from '@mars-rover/sim';
import { heightAt, nodeToWorld, toCoord, type Costmap, type OreDeposit, type WorldPoint } from '@mars-rover/terrain';

import { createRenderLoop } from '../babylon/render-loop';
import { rgb, sceneTheme } from '../babylon/theme';
import { loadModel, placeOnGround, vehicleRotation } from './base-models';
import { createTerrainMesh, type TerrainShading } from './terrain-mesh';

/** Route and markers float this far above the ground so they never z-fight with it. */
const LIFT = 2;
/** Height of the ore column over the richest cell. */
const COLUMN_MAX_M = 14;

/** From farther away than this (m) the selection ring grows with the distance, so the harvester stays easy to spot. */
const RING_FULL_SIZE_M = 200;

/** Seconds the explored-cells overlay takes to replay the search. */
const SEARCH_REPLAY_S = 2.5;
/** With `exploredFades`: how long the finished search stays, then how long it takes to fade out. */
const SEARCH_HOLD_S = 2.5;
const SEARCH_FADE_S = 1;

/**
 * Terrain view shared by the crater lab and the missions: height field, the
 * planned route, base and ore markers, the live harvester. Clicking the
 * ground emits the clicked point.
 */
@Directive({
  // eslint-disable-next-line @angular-eslint/directive-selector
  selector: 'canvas[terrainLabCanvas]',
})
export class TerrainLabCanvas implements OnDestroy {
  readonly costmap = input.required<Costmap>();
  readonly ore = input<readonly OreDeposit[]>([]);
  readonly goal = input<WorldPoint | null>(null);
  readonly route = input<readonly number[] | null>(null);
  /** Meander over the ore field, in world points. */
  readonly sweep = input<readonly WorldPoint[] | null>(null);
  readonly homeRoute = input<readonly number[] | null>(null);
  readonly buildings = input<readonly Building[]>([]);
  /** Ids of buildings under construction: drawn see-through. */
  readonly ghosts = input<readonly string[]>([]);
  /** Boulder nodes (1 = rock). The costmap's obstacles also hold the buildings, which must not be drawn as rocks. */
  readonly boulders = input.required<Uint8Array>();
  /** Live harvesters from the simulation. */
  readonly harvesters = input<readonly HarvesterState[]>([]);
  /** The selected harvester: ringed, its route ahead drawn, the camera can follow it. */
  readonly selectedHarvester = input<string | null>(null);
  /** Keep the camera on the selected harvester. */
  readonly follow = input(false);
  /** Points of `sweep` already driven; drawn dimmer. */
  readonly sweepDone = input(0);
  /** `slope` paints the vehicle's slope classes (lab), `natural` plain ground (missions). */
  readonly shading = input<TerrainShading>('slope');
  /** Nodes A* expanded, in order; replayed as a growing heatmap. */
  readonly explored = input<Int32Array | null>(null);
  /** Fade the search out a few seconds after the replay (missions); otherwise it stays (lab). */
  readonly exploredFades = input(false);
  /** Ore per node as cells (missions); drawn as tiles that pale as they are scraped. */
  readonly oreCells = input<{ readonly kg: Float32Array; readonly field: Int16Array } | null>(null);
  /** Where the camera starts looking, and from how far. */
  readonly frame = input<{ readonly center: WorldPoint; readonly radius: number } | null>(null);
  readonly pointPicked = output<WorldPoint>();
  /** Right click (RTS-style order). */
  readonly pointCommanded = output<WorldPoint>();
  /** Where the selected harvester is on screen (CSS pixels in the canvas), for a label above it; null when off. */
  readonly selectedScreen = output<{ x: number; y: number } | null>();
  private lastScreen: { x: number; y: number } | null = null;

  private readonly canvas: HTMLCanvasElement = inject(ElementRef).nativeElement;
  private readonly view = createRenderLoop(this.canvas);
  private readonly materials = {
    terrain: this.material('terrain', [1, 1, 1], 0),
    route: this.material('route', rgb(sceneTheme.edge), 1, true),
    ore: this.material('ore', rgb(sceneTheme.node), 0.5),
    goal: this.material('goal', rgb(sceneTheme.selected), 1, true),
    boulder: this.material('boulder', [0.22, 0.17, 0.15], 0),
    sweep: this.material('sweep', rgb(sceneTheme.node), 1, true),
    home: this.material('home', rgb(sceneTheme.selected), 1, true),
    trip: this.material('trip', rgb(sceneTheme.rover), 1, true),
    // Lit: an unlit StandardMaterial shows only its emissive colour, which per-instance colours do not tint.
    oreCell: this.oreMaterial(),
    swept: this.material('swept', rgb(sceneTheme.node, 0.45), 0.3, true),
    ring: this.material('ring', rgb(sceneTheme.edge), 1, true),
    explored: this.material('explored', [1, 1, 1], 0.35),
  };

  private terrain: Mesh | null = null;
  private routeMesh: Mesh | null = null;
  private sweepMesh: Mesh | null = null;
  private homeMesh: Mesh | null = null;
  private markers: Mesh[] = [];
  private goalMarker: Mesh | null = null;
  private boulderMesh: Mesh | null = null;
  private buildingNodes: TransformNode[] = [];
  /** Bumped on every redraw, so a slow model load cannot place a stale building. */
  private buildingGeneration = 0;
  /** One model per harvester id; loading starts on first sight. */
  private readonly harvesterNodes = new Map<string, TransformNode>();
  private readonly harvesterLoads = new Set<string>();
  private selectionRing: Mesh | null = null;
  private sweepDoneMesh: Mesh | null = null;
  private tripMesh: Mesh | null = null;
  private tripKey = '';
  private exploredMesh: Mesh | null = null;
  private exploredShown = 0;
  private exploredAgeS = 0;
  private oreMesh: Mesh | null = null;
  private readonly selectedState = computed(() => this.harvesters().find((h) => h.id === this.selectedHarvester()) ?? null);
  /** Ore nodes in instance order, and each one's starting amount (for the colour scale). */
  private oreNodes: number[] = [];
  private oreMaxKg = 1;

  private readonly drawTerrain = effect(() => {
    const costmap = this.costmap();
    this.terrain?.dispose();
    this.terrain = createTerrainMesh(this.view.scene, costmap, this.shading());
    this.terrain.material = this.materials.terrain;
  });

  private readonly drawMarkers = effect(() => {
    const costmap = this.costmap();
    const ore = this.ore();
    for (const marker of this.markers) marker.dispose();
    this.markers = [];
    for (const deposit of ore) {
      const marker = CreateSphere(deposit.id, { diameter: 6 + deposit.tonnes / 4, segments: 8 }, this.view.scene);
      marker.position.set(deposit.x, heightAt(costmap.field, deposit) + LIFT, deposit.z);
      marker.material = this.materials.ore;
      this.markers.push(marker);

      const ring = Array.from({ length: 49 }, (_, k) => {
        const a = (k / 48) * 2 * Math.PI;
        const p = { x: deposit.x + Math.cos(a) * deposit.radiusM, z: deposit.z + Math.sin(a) * deposit.radiusM };
        return new Vector3(p.x, heightAt(costmap.field, p) + 1, p.z);
      });
      const outline = this.tube(`${deposit.id}-field`, ring, 0.5, this.materials.ore);
      if (outline) this.markers.push(outline);
    }
  });

  /** One thin instance per obstacle node: thousands of rocks in a single draw call. */
  private readonly drawBoulders = effect(() => {
    const { field } = this.costmap();
    const obstacles = this.boulders();
    this.boulderMesh?.dispose();
    const rock = CreateIcoSphere('boulders', { radius: field.grid.cellSize * 0.55, subdivisions: 1, flat: true }, this.view.scene);
    rock.material = this.materials.boulder;
    rock.isPickable = false;
    const matrices: number[] = [];
    let seed = 1;
    const jitter = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (let n = 0; n < obstacles.length; n++) {
      if (!obstacles[n]) continue;
      const { i, j } = toCoord(field.grid, n);
      const { x, z } = nodeToWorld(field.grid, i, j);
      const s = 0.8 + 0.3 * jitter();
      Matrix.Compose(
        new Vector3(s, s * (0.6 + 0.2 * jitter()), s),
        Quaternion.RotationYawPitchRoll(jitter() * Math.PI, 0, 0),
        new Vector3(x + jitter(), field.heights[n], z + jitter()),
      ).copyToArray(matrices, matrices.length);
    }
    rock.thinInstanceSetBuffer('matrix', new Float32Array(matrices), 16);
    this.boulderMesh = rock;
  });

  /**
   * One flat tile per expanded node, coloured from early (cool) to late (warm)
   * and revealed in search order, so the viewer watches A* push towards the goal
   * and flow round the ridge.
   */
  private readonly drawExplored = effect(() => {
    const nodes = this.explored();
    const { field, gradX, gradZ } = this.costmap();
    this.exploredMesh?.dispose();
    this.exploredMesh = null;
    if (!nodes?.length) return;
    const size = field.grid.cellSize * 0.9;
    const tile = CreatePlane('explored', { size, sideOrientation: Mesh.DOUBLESIDE }, this.view.scene);
    tile.material = this.materials.explored;
    tile.material.alpha = 0.6;
    tile.isPickable = false;
    const matrices = new Float32Array(nodes.length * 16);
    const colors = new Float32Array(nodes.length * 4);
    const flat = Quaternion.RotationYawPitchRoll(0, Math.PI / 2, 0);
    const tilt = new Quaternion();
    nodes.forEach((n, k) => {
      const { i, j } = toCoord(field.grid, n);
      const { x, z } = nodeToWorld(field.grid, i, j);
      // Tilted with the ground, so the tiles do not sink into the crater wall.
      Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, new Vector3(-gradX[n], 1, -gradZ[n]).normalize(), tilt);
      Matrix.Compose(Vector3.One(), tilt.multiply(flat), new Vector3(x, field.heights[n] + 0.6, z)).copyToArray(matrices, k * 16);
      const t = k / nodes.length;
      colors.set([0.28 + 0.7 * t, 0.84 - 0.4 * t, 0.76 - 0.6 * t, 1], k * 4);
    });
    tile.thinInstanceSetBuffer('matrix', matrices, 16);
    tile.thinInstanceSetBuffer('color', colors, 4);
    tile.thinInstanceCount = 0;
    this.exploredShown = 0;
    this.exploredAgeS = 0;
    this.exploredMesh = tile;
  });

  private replaySearch() {
    const mesh = this.exploredMesh;
    const total = this.explored()?.length ?? 0;
    if (!mesh) return;
    const dt = this.view.engine.getDeltaTime() / 1000;
    this.exploredAgeS += dt;
    if (this.exploredShown < total) {
      this.exploredShown = Math.min(total, this.exploredShown + Math.max(1, (total * dt) / SEARCH_REPLAY_S));
      mesh.thinInstanceCount = Math.floor(this.exploredShown);
      return;
    }
    if (!this.exploredFades()) return;
    const fade = (this.exploredAgeS - SEARCH_REPLAY_S - SEARCH_HOLD_S) / SEARCH_FADE_S;
    mesh.visibility = Math.max(0, Math.min(1, 1 - fade));
    if (fade >= 1) mesh.setEnabled(false);
  }

  /** Ore tiles: laid out when the field set changes, recoloured on every snapshot. */
  private readonly layOre = effect(() => {
    const field = this.costmap().field;
    const cells = this.oreCells();
    const key = cells ? Array.from(cells.field).join() : '';
    if (this.oreMesh && key === this.oreKey) return;
    this.oreKey = key;
    this.oreMesh?.dispose();
    this.oreMesh = null;
    this.columnMesh?.dispose();
    this.columnMesh = null;
    this.oreNodes = [];
    if (!cells) return;
    for (let n = 0; n < cells.field.length; n++) if (cells.field[n] >= 0) this.oreNodes.push(n);
    this.oreMaxKg = Math.max(1, ...this.oreNodes.map((n) => cells.kg[n]));
    const tile = CreatePlane('ore', { size: field.grid.cellSize * 0.94, sideOrientation: Mesh.DOUBLESIDE }, this.view.scene);
    tile.material = this.materials.oreCell;
    tile.hasVertexAlpha = true;
    tile.isPickable = false;
    const flat = Quaternion.RotationYawPitchRoll(0, Math.PI / 2, 0);
    const matrices = new Float32Array(this.oreNodes.length * 16);
    this.oreNodes.forEach((n, k) => {
      const { i, j } = toCoord(field.grid, n);
      const { x, z } = nodeToWorld(field.grid, i, j);
      Matrix.Compose(Vector3.One(), flat, new Vector3(x, field.heights[n] + 0.25, z)).copyToArray(matrices, k * 16);
    });
    tile.thinInstanceSetBuffer('matrix', matrices, 16);
    this.oreColors = new Float32Array(this.oreNodes.length * 4);
    tile.thinInstanceSetBuffer('color', this.oreColors, 4, false);
    this.oreMesh = tile;
  });
  private oreKey = '';
  private oreColors = new Float32Array(0);
  private columnMesh: LinesMesh | null = null;

  /**
   * Wireframe columns over the ore cells: height = ore left, so the stock
   * reads like a bar chart on the map. The selected harvester's cells for
   * this trip light up in the accent colour, the one it scrapes in white –
   * the plan is visible before it is driven. One mesh per ore layout, updated
   * in place: a new one per snapshot would not be ready to draw on slow GPUs.
   */
  private readonly drawColumns = effect(() => {
    const cells = this.oreCells();
    const state = this.selectedState();
    const { field } = this.costmap();
    if (!cells || !this.oreNodes.length) return;
    const planned = new Set(state?.plannedCells ?? []);
    const current = state?.cell ?? null;
    const fullHalf = field.grid.cellSize * 0.32;
    const lines: Vector3[][] = [];
    const colors: Color4[][] = [];
    const rest = new Color4(...rgb(sceneTheme.node), 1);
    const next = new Color4(...rgb(sceneTheme.edge), 1);
    const now = new Color4(1, 1, 1, 1);
    for (const n of this.oreNodes) {
      const kg = cells.kg[n];
      const { i, j } = toCoord(field.grid, n);
      const { x, z } = nodeToWorld(field.grid, i, j);
      // The line count must stay the same, so an empty cell's column shrinks to a point under the ground.
      const half = kg < 0.5 ? 0 : fullHalf;
      const y0 = field.heights[n] + (kg < 0.5 ? -5 : 0.3);
      const y1 = y0 + COLUMN_MAX_M * (kg / this.oreMaxKg);
      const color = n === current ? now : planned.has(n) ? next : rest;
      const corners = [
        [x - half, z - half],
        [x + half, z - half],
        [x + half, z + half],
        [x - half, z + half],
      ];
      const ring = (y: number) => [...corners, corners[0]].map(([cx, cz]) => new Vector3(cx, y, cz));
      lines.push(ring(y0), ring(y1));
      for (const [cx, cz] of corners) lines.push([new Vector3(cx, y0, cz), new Vector3(cx, y1, cz)]);
      for (let k = 0; k < 6; k++) colors.push(lines[lines.length - 6 + k].map(() => color));
    }
    if (this.columnMesh) {
      CreateLineSystem('ore-columns', { lines, colors, instance: this.columnMesh });
      return;
    }
    this.columnMesh = CreateLineSystem('ore-columns', { lines, colors, updatable: true }, this.view.scene);
    this.columnMesh.isPickable = false;
  });

  private readonly colourOre = effect(() => {
    // Declared after `layOre`, so it runs after a new layout.
    const cells = this.oreCells();
    const mesh = this.oreMesh;
    if (!cells || !mesh) return;
    const colors = this.oreColors;
    this.oreNodes.forEach((n, k) => {
      // Rich ore is a deep rust-gold; scraped cells pale towards the ground colour; empty ones vanish.
      const t = Math.sqrt(cells.kg[n] / this.oreMaxKg);
      colors.set(cells.kg[n] > 0.5 ? [0.55 + 0.4 * t, 0.36 + 0.24 * t, 0.16 + 0.04 * t, 1] : [0, 0, 0, 0], k * 4);
    });
    mesh.thinInstanceBufferUpdated('color');
  });

  private readonly frameCamera = effect(() => {
    const frame = this.frame();
    if (!frame) return;
    const { field } = this.costmap();
    const camera = this.view.scene.activeCamera as ArcRotateCamera;
    camera.target.set(frame.center.x, heightAt(field, frame.center), frame.center.z);
    camera.radius = frame.radius;
  });

  private readonly drawGoal = effect(() => {
    const goal = this.goal();
    const { field } = this.costmap();
    this.goalMarker?.dispose();
    this.goalMarker = null;
    if (!goal) return;
    this.goalMarker = CreateCylinder('goal', { diameterTop: 0, diameterBottom: 14, height: 24 }, this.view.scene);
    this.goalMarker.position.set(goal.x, heightAt(field, goal) + 20, goal.z);
    this.goalMarker.rotation.x = Math.PI;
    this.goalMarker.material = this.materials.goal;
    this.goalMarker.isPickable = false;
  });

  private readonly drawRoute = effect(() => {
    this.routeMesh?.dispose();
    this.routeMesh = this.tube('route', this.nodesToPath(this.route(), LIFT), 2.5, this.materials.route);
  });

  /** The way home is drawn a little higher, so it stays visible where it shares the way out. */
  private readonly drawHomeRoute = effect(() => {
    this.homeMesh?.dispose();
    this.homeMesh = this.tube('home', this.nodesToPath(this.homeRoute(), LIFT + 3), 1.6, this.materials.home);
  });

  /** The meander; the part already driven dimmer, so the harvester's progress through the field shows. */
  private readonly drawSweep = effect(() => {
    const points = this.sweep();
    const done = this.sweepDone();
    const { field } = this.costmap();
    this.sweepMesh?.dispose();
    this.sweepDoneMesh?.dispose();
    const path = points?.map((p) => new Vector3(p.x, heightAt(field, p) + 0.8, p.z)) ?? null;
    const split = Math.min(done, (path?.length ?? 1) - 1);
    this.sweepDoneMesh = path && split > 0 ? this.tube('swept', path.slice(0, split + 1), 0.45, this.materials.swept) : null;
    this.sweepMesh = this.tube('sweep', path?.slice(Math.max(0, split)) ?? null, 0.6, this.materials.sweep);
  });

  private readonly drawBuildings = effect(() => {
    const buildings = this.buildings();
    const ghosts = new Set(this.ghosts());
    const { field } = this.costmap();
    const generation = ++this.buildingGeneration;
    for (const node of this.buildingNodes) node.dispose();
    this.buildingNodes = [];
    for (const building of buildings) {
      void loadModel(this.view.scene, building.kind, building.id).then((node) => {
        if (generation !== this.buildingGeneration) return node.dispose();
        placeOnGround(node, field, building.at, building.yaw);
        if (ghosts.has(building.id)) for (const mesh of node.getChildMeshes()) mesh.visibility = 0.35;
        this.buildingNodes.push(node);
      });
    }
  });


  /** Remaining route of the selected harvester's trip; redrawn only when the plan changes, not on every snapshot. */
  private readonly drawTrip = effect(() => {
    const state = this.selectedState();
    const { field } = this.costmap();
    const route = state?.routeAhead ?? [];
    const end = route[route.length - 1];
    const key = state ? `${state.id}:${state.phase}:${state.trips}:${end?.x}:${end?.z}` : '';
    if (key === this.tripKey) return;
    this.tripKey = key;
    this.tripMesh?.dispose();
    const path = route.map((p) => new Vector3(p.x, heightAt(field, p) + 1.2, p.z));
    this.tripMesh = this.tube('trip', path, 0.5, this.materials.trip);
  });

  /** Loads a model for every harvester that appears; hides those that are gone. */
  private readonly showHarvesters = effect(() => {
    const states = this.harvesters();
    for (const state of states) {
      if (this.harvesterLoads.has(state.id)) continue;
      this.harvesterLoads.add(state.id);
      void loadModel(this.view.scene, 'harvester', state.id).then((node) => {
        // First appearance: jump straight to the simulated pose.
        placeOnGround(node, this.costmap().field, state.position, 0);
        this.harvesterNodes.set(state.id, node);
      });
    }
    const ids = new Set(states.map((h) => h.id));
    for (const [id, node] of this.harvesterNodes) node.setEnabled(ids.has(id));
  });

  /**
   * Snapshots arrive a few times per second; in between, the models glide
   * towards the latest simulated poses so they move smoothly at any time warp.
   */
  private moveHarvesters() {
    const { field } = this.costmap();
    const dt = Math.min(0.1, this.view.engine.getDeltaTime() / 1000);
    const k = 1 - Math.exp(-dt * 12);
    for (const state of this.harvesters()) {
      const node = this.harvesterNodes.get(state.id);
      if (!node) continue;
      const target = new Vector3(state.position.x, heightAt(field, state.position), state.position.z);
      if (Vector3.Distance(node.position, target) > 40) node.position.copyFrom(target);
      else node.position = Vector3.Lerp(node.position, target, k);
      node.position.y = heightAt(field, { x: node.position.x, z: node.position.z });
      const rotation = vehicleRotation(field, { x: node.position.x, z: node.position.z }, state.heading);
      node.rotationQuaternion = node.rotationQuaternion ? Quaternion.Slerp(node.rotationQuaternion, rotation, k) : rotation;
    }

    const selected = this.selectedHarvester();
    const node = selected ? this.harvesterNodes.get(selected) : undefined;
    this.selectionRing ??= this.createRing();
    this.selectionRing.setEnabled(!!node && node.isEnabled());
    this.emitScreen(node && node.isEnabled() ? node.position : null);
    if (!node) return;
    this.selectionRing.position.set(node.position.x, node.position.y + 0.3, node.position.z);
    const camera = this.view.scene.activeCamera as ArcRotateCamera;
    this.selectionRing.scaling.setAll(Math.max(1, camera.radius / RING_FULL_SIZE_M));
    if (this.follow()) {
      // In place: assigning `target` would keep the camera where it is and only turn it.
      camera.target.copyFrom(Vector3.Lerp(camera.target, node.position, k));
    }
  }

  private emitScreen(at: Vector3 | null) {
    let screen: { x: number; y: number } | null = null;
    if (at) {
      const { engine, scene } = this.view;
      const camera = scene.activeCamera;
      if (camera) {
        const viewport = camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
        const p = Vector3.Project(at.add(new Vector3(0, 4, 0)), Matrix.Identity(), scene.getTransformMatrix(), viewport);
        const scale = this.canvas.clientWidth / engine.getRenderWidth();
        if (p.z > 0 && p.z < 1) screen = { x: Math.round(p.x * scale), y: Math.round(p.y * scale) };
      }
    }
    const last = this.lastScreen;
    if (screen === last || (screen && last && screen.x === last.x && screen.y === last.y)) return;
    this.lastScreen = screen;
    this.selectedScreen.emit(screen);
  }

  private createRing(): Mesh {
    const ring = CreateTorus('selection', { diameter: 7, thickness: 0.35, tessellation: 32 }, this.view.scene);
    ring.material = this.materials.ring;
    ring.isPickable = false;
    return ring;
  }

  /** Following starts close up; the user can still zoom and orbit. */
  private readonly following = computed(() => this.follow() && this.selectedState() !== null);
  private readonly zoomToHarvester = effect(() => {
    if (!this.following()) return;
    const camera = this.view.scene.activeCamera as ArcRotateCamera;
    camera.radius = Math.min(camera.radius, 70);
  });

  private nodesToPath(nodes: readonly number[] | null, lift: number): Vector3[] | null {
    if (!nodes) return null;
    const { field } = this.costmap();
    return nodes.map((n) => {
      const { i, j } = toCoord(field.grid, n);
      const { x, z } = nodeToWorld(field.grid, i, j);
      return new Vector3(x, field.heights[n] + lift, z);
    });
  }

  private tube(name: string, path: Vector3[] | null, radius: number, material: StandardMaterial): Mesh | null {
    if (!path || path.length < 2) return null;
    const mesh = CreateTube(name, { path, radius, tessellation: 6 }, this.view.scene);
    mesh.material = material;
    mesh.isPickable = false;
    return mesh;
  }

  constructor() {
    const { scene } = this.view;
    scene.clearColor.set(...sceneTheme.clear);

    const sky = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
    sky.intensity = 0.35;
    // Low sun: hillshading makes the crater wall readable.
    const sun = new DirectionalLight('sun', new Vector3(-0.6, -0.5, 0.4), scene);
    sun.intensity = 1.1;

    const camera = new ArcRotateCamera('camera', -Math.PI / 2, 0.55, 1900, new Vector3(0, -100, 0), scene);
    camera.lowerRadiusLimit = 12;
    camera.upperRadiusLimit = 4000;
    camera.upperBetaLimit = Math.PI / 2.05;
    camera.wheelDeltaPercentage = 0.02;
    camera.zoomToMouseLocation = true;
    camera.panningSensibility = 2;
    camera.minZ = 1;
    camera.maxZ = 10000;
    camera.attachControl(this.canvas, true);

    scene.onBeforeRenderObservable.add(() => {
      this.moveHarvesters();
      this.replaySearch();
    });

    scene.onPointerObservable.add((info) => {
      if (info.type !== PointerEventTypes.POINTERTAP) return;
      const point = info.pickInfo?.pickedPoint;
      if (!point) return;
      if (info.event.button === 0) this.pointPicked.emit({ x: point.x, z: point.z });
      if (info.event.button === 2) this.pointCommanded.emit({ x: point.x, z: point.z });
    });
    // Right click gives orders; the browser menu would get in the way.
    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  /** Lit, so the tiles follow the hillshading; per-instance alpha hides empty cells. */
  private oreMaterial() {
    const material = this.material('ore-cells', [1, 1, 1], 0.15);
    material.alpha = 0.85;
    return material;
  }

  private material(name: string, color: readonly [number, number, number], emissive: number, unlit = false) {
    const material = new StandardMaterial(name, this.view.scene);
    material.diffuseColor.set(...color);
    material.emissiveColor.set(color[0] * emissive, color[1] * emissive, color[2] * emissive);
    material.specularColor.set(0, 0, 0);
    material.disableLighting = unlit;
    return material;
  }

  ngOnDestroy(): void {
    this.view.dispose();
  }
}
