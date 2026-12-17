import { Directive, effect, ElementRef, inject, input, output, type OnDestroy } from '@angular/core';

import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTube } from '@babylonjs/core/Meshes/Builders/tubeBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Culling/ray';
import { heightAt, nodeToWorld, toCoord, type Costmap, type OreDeposit, type WorldPoint } from '@mars-rover/terrain';

import { createRenderLoop } from '../babylon/render-loop';
import { rgb, sceneTheme } from '../babylon/theme';
import { createTerrainMesh } from './terrain-mesh';

/** Route and markers float this far above the ground so they never z-fight with it. */
const LIFT = 2;

/**
 * Debug view of the terrain planner: slope-coloured height field, the planned
 * route, base and ore markers. Clicking the ground emits the clicked point.
 */
@Directive({
  // eslint-disable-next-line @angular-eslint/directive-selector
  selector: 'canvas[terrainLabCanvas]',
})
export class TerrainLabCanvas implements OnDestroy {
  readonly costmap = input.required<Costmap>();
  readonly base = input.required<WorldPoint>();
  readonly ore = input<readonly OreDeposit[]>([]);
  readonly goal = input<WorldPoint | null>(null);
  readonly route = input<readonly number[] | null>(null);
  readonly pointPicked = output<WorldPoint>();

  private readonly canvas: HTMLCanvasElement = inject(ElementRef).nativeElement;
  private readonly view = createRenderLoop(this.canvas);
  private readonly materials = {
    terrain: this.material('terrain', [1, 1, 1], 0),
    route: this.material('route', rgb(sceneTheme.edge), 1, true),
    base: this.material('base', rgb(sceneTheme.rover), 0.4),
    ore: this.material('ore', rgb(sceneTheme.node), 0.5),
    goal: this.material('goal', rgb(sceneTheme.selected), 1, true),
    boulder: this.material('boulder', [0.22, 0.17, 0.15], 0),
  };

  private terrain: Mesh | null = null;
  private routeMesh: Mesh | null = null;
  private markers: Mesh[] = [];
  private goalMarker: Mesh | null = null;
  private boulders: Mesh | null = null;

  private readonly drawTerrain = effect(() => {
    const costmap = this.costmap();
    this.terrain?.dispose();
    this.terrain = createTerrainMesh(this.view.scene, costmap);
    this.terrain.material = this.materials.terrain;
  });

  private readonly drawMarkers = effect(() => {
    const costmap = this.costmap();
    const base = this.base();
    const ore = this.ore();
    for (const marker of this.markers) marker.dispose();

    const pad = CreateCylinder('base', { diameter: 50, height: 4 }, this.view.scene);
    pad.position.set(base.x, heightAt(costmap.field, base) + 2, base.z);
    pad.material = this.materials.base;
    this.markers = [pad];

    for (const deposit of ore) {
      const marker = CreateSphere(deposit.id, { diameter: 6 + deposit.tonnes / 4, segments: 8 }, this.view.scene);
      marker.position.set(deposit.x, heightAt(costmap.field, deposit) + LIFT, deposit.z);
      marker.material = this.materials.ore;
      this.markers.push(marker);
    }
  });

  /** One thin instance per obstacle node: thousands of rocks in a single draw call. */
  private readonly drawBoulders = effect(() => {
    const { field, obstacles } = this.costmap();
    this.boulders?.dispose();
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
    this.boulders = rock;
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
    const nodes = this.route();
    const { field } = this.costmap();
    this.routeMesh?.dispose();
    this.routeMesh = null;
    if (!nodes || nodes.length < 2) return;
    const path = nodes.map((n) => {
      const { i, j } = toCoord(field.grid, n);
      const { x, z } = nodeToWorld(field.grid, i, j);
      return new Vector3(x, field.heights[n] + LIFT, z);
    });
    this.routeMesh = CreateTube('route', { path, radius: 2.5, tessellation: 6 }, this.view.scene);
    this.routeMesh.material = this.materials.route;
    this.routeMesh.isPickable = false;
  });

  constructor() {
    const { scene } = this.view;
    scene.clearColor.set(...sceneTheme.clear);

    const sky = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
    sky.intensity = 0.35;
    // Low sun: hillshading makes the crater wall readable.
    const sun = new DirectionalLight('sun', new Vector3(-0.6, -0.5, 0.4), scene);
    sun.intensity = 1.1;

    const camera = new ArcRotateCamera('camera', -Math.PI / 2, 0.55, 1900, new Vector3(0, -100, 0), scene);
    camera.lowerRadiusLimit = 80;
    camera.upperRadiusLimit = 4000;
    camera.upperBetaLimit = Math.PI / 2.05;
    camera.wheelDeltaPercentage = 0.02;
    camera.zoomToMouseLocation = true;
    camera.panningSensibility = 2;
    camera.minZ = 1;
    camera.maxZ = 10000;
    camera.attachControl(this.canvas, true);

    scene.onPointerObservable.add((info) => {
      if (info.type !== PointerEventTypes.POINTERTAP || info.event.button !== 0) return;
      const point = info.pickInfo?.pickedPoint;
      if (point) this.pointPicked.emit({ x: point.x, z: point.z });
    });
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
