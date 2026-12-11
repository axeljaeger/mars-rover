import { Directive, effect, ElementRef, inject, input, output, untracked, type OnDestroy } from '@angular/core';

import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import '@babylonjs/core/Culling/ray';

import { createRenderLoop } from '../babylon/render-loop';
import { loadMapMeshes, WHITE, type MapMeshes, type Rgba } from '../babylon/map-meshes';

export interface VehiclePose {
  x: number;
  y: number;
  angle: number;
}

const TARGET: Rgba = [0, 0.55, 1, 1];

/** Babylon.js view of a running simulation: map, rover and target highlight. Clicking a node emits it. */
@Directive({
  // eslint-disable-next-line @angular-eslint/directive-selector
  selector: 'canvas[staticObjectsRuntimeCanvas]',
})
export class StaticObjectsRuntimeCanvas implements OnDestroy {
  readonly staticObjectsId = input.required<string>();
  readonly vehicle = input<VehiclePose | null>(null);
  readonly targetNodeId = input<string | null>(null);
  readonly nodeSelected = output<string>();

  private readonly canvas: HTMLCanvasElement = inject(ElementRef).nativeElement;
  private readonly view = createRenderLoop(this.canvas);
  private readonly material = new StandardMaterial('map', this.view.scene);
  private readonly rover = this.createRover();

  private map: MapMeshes | null = null;
  private highlighted: string | null = null;

  private readonly loadMap = effect(() => {
    const id = this.staticObjectsId();
    void untracked(async () => {
      const next = await loadMapMeshes(this.view.scene, id, this.material);
      if (next.edges) next.edges.mesh.isPickable = false;
      this.map?.dispose();
      this.map = next;
      this.highlighted = null;
      this.highlight(this.targetNodeId());
    });
  });

  private readonly moveRover = effect(() => {
    const pose = this.vehicle();
    if (!pose) return;
    this.rover.position.set(-pose.x, 0.1, pose.y);
    this.rover.rotation.y = -pose.angle + Math.PI / 2;
  });

  private readonly highlightTarget = effect(() => this.highlight(this.targetNodeId()));

  constructor() {
    const { scene } = this.view;
    scene.clearColor.set(0.1, 0.12, 0.15, 1);
    this.material.backFaceCulling = false;

    new HemisphericLight('light', new Vector3(0, 1, 0), scene);
    const camera = new ArcRotateCamera('camera', -Math.PI / 2, Math.PI / 3, 16, Vector3.Zero(), scene);
    camera.lowerRadiusLimit = 4;
    camera.upperRadiusLimit = 40;
    camera.wheelDeltaPercentage = 0.01;
    camera.attachControl(this.canvas, true);

    const ground = CreateGround('ground', { width: 6, height: 6 }, scene);
    const groundMaterial = new StandardMaterial('ground', scene);
    groundMaterial.diffuseColor.set(0.15, 0.18, 0.22);
    ground.material = groundMaterial;

    scene.onPointerObservable.add((info) => {
      if (info.type !== PointerEventTypes.POINTERDOWN || info.event.button !== 0) return;
      const pick = info.pickInfo;
      if (this.map?.typeOf(pick?.pickedMesh) !== 'node') return;
      const stableIndex = this.map.nodes?.stableIndexAt(pick?.thinInstanceIndex);
      if (stableIndex) this.nodeSelected.emit(stableIndex);
    });
  }

  private highlight(stableIndex: string | null) {
    if (this.highlighted === stableIndex) return;
    if (this.highlighted) this.map?.nodes?.setColor(this.highlighted, WHITE);
    this.highlighted = stableIndex;
    if (stableIndex) this.map?.nodes?.setColor(stableIndex, TARGET);
  }

  private createRover() {
    const { scene } = this.view;
    const body = CreateBox('rover', { width: 0.4, height: 0.2, depth: 0.6 }, scene);
    const bodyMaterial = new StandardMaterial('rover', scene);
    bodyMaterial.diffuseColor.set(1, 0.45, 0);
    bodyMaterial.emissiveColor.set(0.2, 0.09, 0);
    body.material = bodyMaterial;

    const nose = CreateBox('rover-nose', { width: 0.2, height: 0.15, depth: 0.2 }, scene);
    const noseMaterial = new StandardMaterial('rover-nose', scene);
    noseMaterial.diffuseColor.set(1, 0.7, 0);
    nose.material = noseMaterial;
    nose.position.z = 0.3;
    nose.parent = body;
    return body;
  }

  ngOnDestroy(): void {
    this.view.dispose();
  }
}
