import { Directive, effect, ElementRef, inject, input, output, signal, type OnDestroy, type OnInit } from '@angular/core';

import { Scene } from '@babylonjs/core/scene';
import { Engine } from '@babylonjs/core/Engines/engine';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { ImportMeshAsync } from '@babylonjs/core/Loading/sceneLoader';

import "@babylonjs/core/Animations/animatable";
import '@babylonjs/core/Culling/ray';

import { PointerEventTypes, type PointerInfo } from '@babylonjs/core/Events/pointerEvents';
import { MarsStore } from '../static-objects-editor/StaticObjectsStore';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { ActionManager } from '@babylonjs/core/Actions/actionManager';
import { ExecuteCodeAction } from '@babylonjs/core/Actions/directActions';
import { StaticObjectsMapGltfNames } from '@mars-rover/mars-rover-shared';


export const makePushableAsyncGenerator = <T>() => {
  const queue: T[] = [];
  let done = false;
  let failure: Error | null = null;

  type Wait = ReturnType<typeof Promise.withResolvers<void>>;
  let wait: Wait | null = null;

  const ensureWait = () => (wait ??= Promise.withResolvers<void>());
  const clearWait = () => {
    wait = null;
  };

  const wake = () => {
    if (wait) {
      wait.resolve();
      clearWait();
    }
  };

  const failWait = (err: Error) => {
    if (wait) {
      wait.reject(err);
      clearWait();
    }
  };

  const push = (value: T) => {
    if (done) throw new Error("Cannot push after close()");
    if (failure) throw failure;

    queue.push(value);
    wake();
  };

  const close = () => {
    if (done) return;
    done = true;
    wake();
  };

  const error = (err: unknown) => {
    if (done) return;
    failure = err instanceof Error ? err : new Error(String(err));
    failWait(failure);
  };

  const iterable = (async function* (): AsyncGenerator<T, void, void> {
    try {
      while (true) {
        while (queue.length) {
          yield queue.shift()!;
        }

        if (failure) throw failure;
        if (done) return;

        await ensureWait().promise;
      }
    } finally {
      done = true;
      queue.length = 0;
      clearWait();
    }
  })();

  return { iterable, push, close, error };
};


@Directive({
  /* eslint-disable-next-line @angular-eslint/directive-selector */
  selector: 'canvas[staticObjectsEditorCanvas]'
})
export class StaticObjectsEditorCanvas implements OnInit, OnDestroy {
  readonly staticObjectsId = input.required<string>();
  readonly reloadToken = input(0);
  readonly selectionToolbarPosition = output<{ left: number; top: number } | null>();
  readonly selectedElement = output<{ stableIndex: string; type: 'node' | 'edge' } | null>();
  private hostRef = inject(ElementRef);
  private store = inject(MarsStore);
  private scene: Scene | null = null;

  private rootMesh: Mesh | null = null;
  private nodeMesh: Mesh | null = null;
  private edgeMesh: Mesh | null = null;

  private mapMaterial: StandardMaterial | null = null;
  private mapRevision = 0;

  private nodeThinToStable = new Map<number, string>();
  private nodeStableToThin = new Map<string, number>();
  private edgeThinToStable = new Map<number, string>();
  private edgeStableToThin = new Map<string, number>();

  protected hovered = signal<Set<string>>(new Set<string>([]));
  protected hoveredType = signal<'node' | 'edge' | null>(null);
  protected selected = signal<Set<string>>(new Set<string>([]));
  protected selectedType = signal<'node' | 'edge' | null>(null);

  toolStateMachine = effect(async () => {
    const mode = this.store.toolMode();
    console.log('Tool mode in canvas effect: ', mode);
    switch (mode) {
      case 'select':
        this.activeEventConsumer?.close();
        this.activeEventConsumer = null;
        break;
      case 'add':
        this.activeEventConsumer?.close();
        this.activeEventConsumer = null;
        await this.addNodeTool();
        break;
      case 'edge':
        this.activeEventConsumer?.close();
        this.activeEventConsumer = null;
        await this.addEdgeTool();
        break;
    }
  });

  reloadStateMachine = effect(async () => {
    this.reloadToken();
    await this.reloadMapMesh();
  });

  private engine = new Engine(this.hostRef.nativeElement, true);
  private resizeRequired = true;
  private resizeObserver = new ResizeObserver(() => this.resizeRequired = true);
  private actionManager: ActionManager | null = null;
  
  private nodeColorBuffer: Float32Array | null = null;
  private edgeColorBuffer: Float32Array | null = null;

  private readonly defaultColor = [1, 1, 1, 1] as const;
  private readonly hoverColor = [0, 1, 0, 1] as const;
  private readonly selectedColor = [0, 0.55, 1, 1] as const;
  private selectedWorldPoint: Vector3 | null = null;

  private setInstanceColor(type: 'node' | 'edge', index: number, color: readonly [number, number, number, number]) {
    const buffer = type === 'node' ? this.nodeColorBuffer : this.edgeColorBuffer;
    const mesh = type === 'node' ? this.nodeMesh : this.edgeMesh;
    if (!buffer || !mesh) {
      return;
    }

    buffer.set(color, index * 4);
    mesh.thinInstanceBufferUpdated('color');
  }

  private refreshInstanceColor(stableIndex: string, type: 'node' | 'edge') {
    const index = type === 'node'
      ? this.nodeStableToThin.get(stableIndex)
      : this.edgeStableToThin.get(stableIndex);

    if (index === undefined) {
      return;
    }

    if (this.selected().has(stableIndex)) {
      this.setInstanceColor(type, index, this.selectedColor);
      return;
    }

    if (this.hovered().has(stableIndex)) {
      this.setInstanceColor(type, index, this.hoverColor);
      return;
    }

    this.setInstanceColor(type, index, this.defaultColor);
  }

  private updateSelectionToolbarPosition() {
    if (!this.scene || !this.selectedWorldPoint) {
      this.selectionToolbarPosition.emit(null);
      return;
    }

    const camera = this.scene.activeCamera;
    if (!camera) {
      this.selectionToolbarPosition.emit(null);
      return;
    }

    const globalViewport = camera.viewport.toGlobal(this.engine.getRenderWidth(), this.engine.getRenderHeight());
    const projectedPoint = Vector3.Project(
      this.selectedWorldPoint,
      Matrix.IdentityReadOnly,
      this.scene.getTransformMatrix(),
      globalViewport
    );

    if (projectedPoint.z < 0 || projectedPoint.z > 1) {
      this.selectionToolbarPosition.emit(null);
      return;
    }

    this.selectionToolbarPosition.emit({
      left: projectedPoint.x,
      top: projectedPoint.y,
    });
  }

  private getTypeFromMesh(mesh: any): 'node' | 'edge' | null {
    if (!mesh) return null;
    if (mesh.name === StaticObjectsMapGltfNames.nodeNode) return 'node';
    if (mesh.name === StaticObjectsMapGltfNames.edgeNode) return 'edge';
    return null;
  }

  private async reloadMapMesh() {
    if (!this.scene) {
      return;
    }

    try {
      const meshResult = await ImportMeshAsync(
        `/api/static-objects/${this.staticObjectsId()}/map?rev=${this.mapRevision++}`,
        this.scene,
        { pluginExtension: '.glb' }
      );

      this.rootMesh?.dispose();
      
      if (this.nodeMesh) {
        this.nodeMesh.actionManager = null;
        this.nodeMesh.dispose();
        this.nodeMesh = null;
      }

      if (this.edgeMesh) {
        this.edgeMesh.actionManager = null;
        this.edgeMesh.dispose();
        this.edgeMesh = null;
      }

      this.rootMesh = meshResult.meshes.find(mesh => mesh.name === StaticObjectsMapGltfNames.root) as Mesh;

      // Setup Node Mesh
      this.nodeMesh = meshResult.meshes.find(mesh => mesh.name === StaticObjectsMapGltfNames.nodeNode) as Mesh;
      if (this.nodeMesh) {
        this.nodeMesh.isPickable = true;
        this.nodeMesh.thinInstanceEnablePicking = true;
        this.nodeMesh.actionManager = this.actionManager;
        this.nodeMesh.material = this.mapMaterial;

        const colorBufferSize = this.nodeMesh.thinInstanceCount * 4;
        this.nodeColorBuffer = new Float32Array(colorBufferSize);
        for (let i = 0; i < this.nodeMesh.thinInstanceCount; i++) {
          this.nodeColorBuffer.set([1, 1, 1, 1], i * 4);
        }
        this.nodeMesh.thinInstanceSetBuffer('color', this.nodeColorBuffer, 4, false);
      }

      // Setup Edge Mesh
      this.edgeMesh = meshResult.meshes.find(mesh => mesh.name === StaticObjectsMapGltfNames.edgeNode) as Mesh;
      if (this.edgeMesh) {
        this.edgeMesh.isPickable = true;
        this.edgeMesh.thinInstanceEnablePicking = true;
        this.edgeMesh.actionManager = this.actionManager;
        this.edgeMesh.material = this.mapMaterial;

        const colorBufferSize = this.edgeMesh.thinInstanceCount * 4;
        this.edgeColorBuffer = new Float32Array(colorBufferSize);
        for (let i = 0; i < this.edgeMesh.thinInstanceCount; i++) {
          this.edgeColorBuffer.set([1, 1, 1, 1], i * 4);
        }
        this.edgeMesh.thinInstanceSetBuffer('color', this.edgeColorBuffer, 4, false);
      }

      // Load Node Mapping
      const nodeMapping = await this.store.getNodeIndexMap(this.staticObjectsId());
      this.nodeThinToStable = new Map(nodeMapping.map((entry) => [entry.thinInstanceIndex, entry.stableIndex]));
      this.nodeStableToThin = new Map(nodeMapping.map((entry) => [entry.stableIndex, entry.thinInstanceIndex]));

      // Load Edge Mapping
      const edgeMapping = await this.store.getEdgeIndexMap(this.staticObjectsId());
      this.edgeThinToStable = new Map(edgeMapping.map((entry) => [entry.thinInstanceIndex, entry.stableIndex]));
      this.edgeStableToThin = new Map(edgeMapping.map((entry) => [entry.stableIndex, entry.thinInstanceIndex]));

      this.hovered.set(new Set<string>());
      this.hoveredType.set(null);
      this.selected.set(new Set<string>());
      this.selectedType.set(null);
      this.selectedWorldPoint = null;
      this.selectionToolbarPosition.emit(null);
      this.selectedElement.emit(null);
    } catch (err) {
      console.error('Error while reloading mesh:', err);
    }
  }

  async ngOnInit() {
    const scene = new Scene(this.engine);
    this.scene = scene;
    scene.clearColor.set(0.25, 0.12, 0.08, 1);

    new HemisphericLight('light1', new Vector3(0, 1, 0), scene);
    const camera = new ArcRotateCamera('camera1', -Math.PI / 2, Math.PI / 3, 16, Vector3.Zero(), scene);
    camera.lowerRadiusLimit = 4;
    camera.upperRadiusLimit = 40;
    camera.wheelDeltaPercentage = 0.01;
    camera.attachControl(this.hostRef.nativeElement, true);

    const ground = CreateGround("ground", { width: 6, height: 6 }, scene);
    ground.isPickable = true;

    const groundMaterial = new StandardMaterial("groundMaterial", scene);
    groundMaterial.diffuseColor.set(0.3, 0.25, 0.15);
    ground.material = groundMaterial;

    this.actionManager = new ActionManager(scene);
    this.actionManager.disposeWhenUnowned = false;

    const actions = [
      new ExecuteCodeAction(
        { trigger: ActionManager.OnPointerOverTrigger },
        (event) => {
          const pickResult = event?.additionalData?.pickResult;
          const type = this.getTypeFromMesh(pickResult?.pickedMesh);
          const thinIndex = pickResult?.thinInstanceIndex;
          if (type && thinIndex !== undefined) {
            const stableIndex = type === 'node'
              ? this.nodeThinToStable.get(thinIndex)
              : this.edgeThinToStable.get(thinIndex);

            if (stableIndex) {
              this.hovered.set(new Set([stableIndex]));
              this.hoveredType.set(type);
              this.refreshInstanceColor(stableIndex, type);
            }
          }
        }
      ),
      new ExecuteCodeAction(
        { trigger: ActionManager.OnPointerOutTrigger },
        () => {
          const stableIndex = Array.from(this.hovered())[0];
          const type = this.hoveredType();
          if (stableIndex !== undefined && type) {
            this.hovered.set(new Set([]));
            this.hoveredType.set(null);
            this.refreshInstanceColor(stableIndex, type);
          }
        }
      )
    ];
    actions.forEach(action => this.actionManager?.registerAction(action));

    this.mapMaterial = new StandardMaterial('loadedMaterial', this.scene);
    this.mapMaterial.cullBackFaces = false;
    this.mapMaterial.backFaceCulling = false;

    this.engine.runRenderLoop(() => {
      if (this.resizeRequired) {
        this.engine?.resize(true);
        this.resizeRequired = false;
      }
      scene.render();
    });

    this.resizeObserver.observe(this.hostRef.nativeElement);

    scene.onPointerObservable.add((pointerInfo) => {
      if (pointerInfo.type === PointerEventTypes.POINTERDOWN && (pointerInfo.event.button === 0)) {
        if (this.activeEventConsumer) {
          this.activeEventConsumer.push(pointerInfo);
        } else {
          this.selectTool(pointerInfo);
        }
      }
    });
  }

  activeEventConsumer: ReturnType<typeof makePushableAsyncGenerator<PointerInfo>> | null = null;

  queryPicks() {
    this.activeEventConsumer = makePushableAsyncGenerator<PointerInfo>();
    return this.activeEventConsumer.iterable;
  }

  selectTool(pointerInfo: PointerInfo) {
    const pickInfo = pointerInfo.pickInfo;
    const type = this.getTypeFromMesh(pickInfo?.pickedMesh);
    const thinIndex = pickInfo?.thinInstanceIndex;
    const stableIndex = (type && thinIndex !== undefined)
      ? (type === 'node' ? this.nodeThinToStable.get(thinIndex) : this.edgeThinToStable.get(thinIndex))
      : undefined;

    const previousSelection = Array.from(this.selected());
    const previousType = this.selectedType();

    if (!stableIndex || !type) {
      this.selected.set(new Set<string>());
      this.selectedType.set(null);
      this.selectedWorldPoint = null;
      if (previousType && previousSelection.length > 0) {
        for (const selectedIndex of previousSelection) {
          this.refreshInstanceColor(selectedIndex, previousType);
        }
      }
      this.selectionToolbarPosition.emit(null);
      this.selectedElement.emit(null);
      return;
    }

    this.selected.set(new Set<string>([stableIndex]));
    this.selectedType.set(type);
    this.selectedWorldPoint = pickInfo?.pickedPoint?.clone() ?? null;

    if (previousType && previousSelection.length > 0) {
      for (const selectedIndex of previousSelection) {
        if (selectedIndex !== stableIndex || previousType !== type) {
          this.refreshInstanceColor(selectedIndex, previousType);
        }
      }
    }

    this.refreshInstanceColor(stableIndex, type);
    this.updateSelectionToolbarPosition();
    this.selectedElement.emit({ stableIndex, type });
  }

  async addNodeTool() {
    try {
      for await (const event of this.queryPicks()) {
        const pickedPoint = event.pickInfo?.pickedPoint;
        if (pickedPoint && event.pickInfo?.pickedMesh?.name === 'ground') {
          await this.store.addNode(this.staticObjectsId(), -pickedPoint.x, pickedPoint.z);
          await this.reloadMapMesh();
        }
      }
    } catch (err) {
      console.error('Error in addNodeTool: ', err);
    }
  }

  async addEdgeTool() {
    try {
      let sourceStableIndex: string | null = null;
      for await (const event of this.queryPicks()) {
        const pickedMesh = event.pickInfo?.pickedMesh;
        const type = this.getTypeFromMesh(pickedMesh);
        const thinIndex = event.pickInfo?.thinInstanceIndex;

        if (type === 'node' && thinIndex !== undefined) {
          const stableIndex = this.nodeThinToStable.get(thinIndex);
          if (stableIndex) {
            if (!sourceStableIndex) {
              sourceStableIndex = stableIndex;
              this.selected.set(new Set([stableIndex]));
              this.refreshInstanceColor(stableIndex, 'node');
            } else {
              const targetStableIndex = stableIndex;
              if (sourceStableIndex !== targetStableIndex) {
                await this.store.addEdge(this.staticObjectsId(), sourceStableIndex, targetStableIndex);
                await this.reloadMapMesh();
              }
              const prevSource = sourceStableIndex;
              sourceStableIndex = null;
              this.selected.set(new Set());
              this.refreshInstanceColor(prevSource, 'node');
            }
          }
        } else {
          if (sourceStableIndex) {
            const prevSource = sourceStableIndex;
            sourceStableIndex = null;
            this.selected.set(new Set());
            this.refreshInstanceColor(prevSource, 'node');
          }
        }
      }
    } catch (err) {
      console.error('Error in addEdgeTool: ', err);
    }
  }

  ngOnDestroy(): void {
    this.rootMesh?.dispose();
    this.nodeMesh?.dispose();
    this.edgeMesh?.dispose();
    this.mapMaterial?.dispose();
    this.scene = null;
    this.engine?.stopRenderLoop();
    this.engine?.dispose();
    this.resizeObserver.unobserve(this.hostRef.nativeElement);
  }
}
