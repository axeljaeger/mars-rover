import { Directive, effect, ElementRef, inject, input, output, untracked, type OnDestroy } from '@angular/core';

import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import '@babylonjs/core/Culling/ray';

import { StaticObjectsEditorStore, type ToolMode } from '../static-objects-editor/StaticObjectsEditorStore';
import { createRenderLoop } from '../babylon/render-loop';
import { loadMapMeshes, WHITE, type MapElementType, type MapMeshes, type Rgba } from '../babylon/map-meshes';

export interface MapSelection {
  stableIndex: string;
  type: MapElementType;
}

const HOVER: Rgba = [0, 1, 0, 1];
const SELECTED: Rgba = [0, 0.55, 1, 1];

/**
 * Babylon.js view of the map editor. Reads the tool mode and map from the
 * editor store; pointer input is dispatched to the active tool.
 *
 * Map (x, y) is rendered at world (-x, 0, y).
 */
@Directive({
  // eslint-disable-next-line @angular-eslint/directive-selector
  selector: 'canvas[staticObjectsEditorCanvas]',
})
export class StaticObjectsEditorCanvas implements OnDestroy {
  readonly staticObjectsId = input.required<string>();
  readonly selectionToolbarPosition = output<{ left: number; top: number } | null>();
  readonly selectedElement = output<MapSelection | null>();

  private readonly store = inject(StaticObjectsEditorStore);
  private readonly canvas: HTMLCanvasElement = inject(ElementRef).nativeElement;
  private readonly view = createRenderLoop(this.canvas);
  private readonly material = new StandardMaterial('map', this.view.scene);

  private map: MapMeshes | null = null;
  private hovered: MapSelection | null = null;
  private selected: MapSelection | null = null;
  private selectedPoint: Vector3 | null = null;
  private activeTool: ToolMode | null = null;
  /** First node picked by the edge tool. */
  private edgeSource: string | null = null;

  /** Re-import the GLB whenever the route resource delivers a new version of the map. */
  private readonly reloadOnChange = effect(() => {
    if (this.store.staticObjects()) void untracked(() => this.reloadMap());
  });

  private readonly resetOnToolChange = effect(() => {
    const tool = this.store.toolMode();
    untracked(() => this.syncTool(tool));
  });

  constructor() {
    const { scene } = this.view;
    scene.clearColor.set(0.25, 0.12, 0.08, 1);
    this.material.backFaceCulling = false;

    new HemisphericLight('light', new Vector3(0, 1, 0), scene);
    const camera = new ArcRotateCamera('camera', -Math.PI / 2, Math.PI / 3, 16, Vector3.Zero(), scene);
    camera.lowerRadiusLimit = 4;
    camera.upperRadiusLimit = 40;
    camera.wheelDeltaPercentage = 0.01;
    camera.attachControl(this.canvas, true);

    const ground = CreateGround('ground', { width: 6, height: 6 }, scene);
    const groundMaterial = new StandardMaterial('ground', scene);
    groundMaterial.diffuseColor.set(0.3, 0.25, 0.15);
    ground.material = groundMaterial;

    scene.onPointerObservable.add((info) => {
      if (info.type === PointerEventTypes.POINTERMOVE) this.hover();
      if (info.type === PointerEventTypes.POINTERDOWN && info.event.button === 0) void this.handleClick();
    });
    camera.onViewMatrixChangedObservable.add(() => this.emitToolbarPosition());
  }

  /**
   * Drops tool-local state when the tool changes. Also called on click, because
   * the effect above may run only after a click that follows the switch immediately.
   */
  private syncTool(tool: ToolMode) {
    if (tool === this.activeTool) return;
    this.activeTool = tool;
    this.edgeSource = null;
    this.select(null);
  }

  private async handleClick() {
    const tool = this.store.toolMode();
    this.syncTool(tool);
    const pick = this.view.scene.pick(this.view.scene.pointerX, this.view.scene.pointerY);
    const hit = this.hitAt(pick.pickedMesh, pick.thinInstanceIndex);

    switch (tool) {
      case 'select':
        this.selectedPoint = pick.pickedPoint?.clone() ?? null;
        this.select(hit);
        break;
      case 'add':
        if (pick.pickedMesh?.name === 'ground' && pick.pickedPoint) {
          await this.store.addNode(-pick.pickedPoint.x, pick.pickedPoint.z);
        }
        break;
      case 'edge':
        if (hit?.type !== 'node') {
          this.edgeSource = null;
          this.select(null);
        } else if (!this.edgeSource) {
          this.edgeSource = hit.stableIndex;
          this.select(hit);
        } else {
          const from = this.edgeSource;
          this.edgeSource = null;
          this.select(null);
          if (from !== hit.stableIndex) await this.store.addEdge(from, hit.stableIndex);
        }
        break;
    }
  }

  private hitAt(mesh: AbstractMesh | null, thinInstanceIndex: number | undefined): MapSelection | null {
    const type = this.map?.typeOf(mesh) ?? null;
    const stableIndex = type ? this.map?.layer(type)?.stableIndexAt(thinInstanceIndex) : undefined;
    return type && stableIndex ? { type, stableIndex } : null;
  }

  private hover() {
    const pick = this.view.scene.pick(this.view.scene.pointerX, this.view.scene.pointerY);
    const hit = this.hitAt(pick.pickedMesh, pick.thinInstanceIndex);
    if (hit?.stableIndex === this.hovered?.stableIndex) return;
    const previous = this.hovered;
    this.hovered = hit;
    this.paint(previous);
    this.paint(hit);
  }

  private select(selection: MapSelection | null) {
    const previous = this.selected;
    this.selected = selection;
    this.paint(previous);
    this.paint(selection);
    this.selectedElement.emit(selection);
    this.emitToolbarPosition();
  }

  private paint(element: MapSelection | null) {
    if (!element) return;
    const color =
      element.stableIndex === this.selected?.stableIndex
        ? SELECTED
        : element.stableIndex === this.hovered?.stableIndex
          ? HOVER
          : WHITE;
    this.map?.layer(element.type)?.setColor(element.stableIndex, color);
  }

  /** Projects the picked point to screen space so the selection toolbar can follow it. */
  private emitToolbarPosition() {
    const { scene, engine } = this.view;
    const camera = scene.activeCamera;
    if (!this.selected || this.store.toolMode() !== 'select' || !this.selectedPoint || !camera) {
      this.selectionToolbarPosition.emit(null);
      return;
    }
    const viewport = camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
    const p = Vector3.Project(this.selectedPoint, Matrix.IdentityReadOnly, scene.getTransformMatrix(), viewport);
    this.selectionToolbarPosition.emit(p.z < 0 || p.z > 1 ? null : { left: p.x, top: p.y });
  }

  private async reloadMap() {
    try {
      const next = await loadMapMeshes(this.view.scene, this.staticObjectsId(), this.material);
      this.map?.dispose();
      this.map = next;
      this.hovered = null;
      this.select(null);
    } catch (error) {
      console.error('Could not load map', error);
    }
  }

  ngOnDestroy(): void {
    this.view.dispose();
  }
}
