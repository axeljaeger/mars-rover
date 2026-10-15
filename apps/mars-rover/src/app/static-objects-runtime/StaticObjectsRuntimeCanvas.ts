import { Directive, effect, ElementRef, inject, input, output, signal, type OnDestroy, type OnInit } from '@angular/core';

import { Scene } from '@babylonjs/core/scene';
import { Engine } from '@babylonjs/core/Engines/engine';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { ImportMeshAsync } from '@babylonjs/core/Loading/sceneLoader';

import "@babylonjs/core/Animations/animatable";
import '@babylonjs/core/Culling/ray';

import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents';
import { MarsStore } from '../static-objects-editor/StaticObjectsStore';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { StaticObjectsMapGltfNames } from '@mars-rover/mars-rover-shared';

@Directive({
  /* eslint-disable-next-line @angular-eslint/directive-selector */
  selector: 'canvas[staticObjectsRuntimeCanvas]',
  standalone: true
})
export class StaticObjectsRuntimeCanvas implements OnInit, OnDestroy {
  readonly staticObjectsId = input.required<string>();
  readonly vehiclePosition = input<{ x: number; y: number; angle: number } | null>(null);
  readonly nodeSelected = output<string>();

  private hostRef = inject(ElementRef);
  private store = inject(MarsStore);
  private scene: Scene | null = null;

  private rootMesh: Mesh | null = null;
  private nodeMesh: Mesh | null = null;
  private edgeMesh: Mesh | null = null;
  private vehicleMesh: Mesh | null = null;

  private mapMaterial: StandardMaterial | null = null;
  private mapRevision = 0;

  private nodeThinToStable = new Map<number, string>();
  private nodeStableToThin = new Map<string, number>();
  private edgeThinToStable = new Map<number, string>();
  private edgeStableToThin = new Map<string, number>();

  private nodeColorBuffer: Float32Array | null = null;
  private edgeColorBuffer: Float32Array | null = null;

  private readonly defaultColor = [1, 1, 1, 1] as const;
  private readonly targetColor = [0, 0.55, 1, 1] as const;
  private highlightedNodeId: string | null = null;

  private engine = new Engine(this.hostRef.nativeElement, true);
  private resizeRequired = true;
  private resizeObserver = new ResizeObserver(() => this.resizeRequired = true);

  reloadStateMachine = effect(async () => {
    this.staticObjectsId();
    await this.reloadMapMesh();
  });

  vehiclePositionStateMachine = effect(() => {
    const pos = this.vehiclePosition();
    if (pos && this.vehicleMesh) {
      this.vehicleMesh.position.x = -pos.x;
      this.vehicleMesh.position.y = 0.1;
      this.vehicleMesh.position.z = pos.y;
      this.vehicleMesh.rotation.y = -pos.angle + Math.PI / 2;
    }
  });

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
        this.nodeMesh.dispose();
        this.nodeMesh = null;
      }

      if (this.edgeMesh) {
        this.edgeMesh.dispose();
        this.edgeMesh = null;
      }

      this.rootMesh = meshResult.meshes.find(mesh => mesh.name === StaticObjectsMapGltfNames.root) as Mesh;

      // Setup Node Mesh
      this.nodeMesh = meshResult.meshes.find(mesh => mesh.name === StaticObjectsMapGltfNames.nodeNode) as Mesh;
      if (this.nodeMesh) {
        this.nodeMesh.isPickable = true;
        this.nodeMesh.thinInstanceEnablePicking = true;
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
        this.edgeMesh.isPickable = false;
        this.edgeMesh.thinInstanceEnablePicking = false;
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

      this.highlightedNodeId = null;
    } catch (err) {
      console.error('Error while reloading mesh:', err);
    }
  }

  public highlightNode(stableIndex: string | null) {
    if (this.highlightedNodeId) {
      this.setNodeColor(this.highlightedNodeId, this.defaultColor);
    }
    this.highlightedNodeId = stableIndex;
    if (stableIndex) {
      this.setNodeColor(stableIndex, this.targetColor);
    }
  }

  private setNodeColor(stableIndex: string, color: readonly [number, number, number, number]) {
    const index = this.nodeStableToThin.get(stableIndex);
    if (index !== undefined && this.nodeColorBuffer && this.nodeMesh) {
      this.nodeColorBuffer.set(color, index * 4);
      this.nodeMesh.thinInstanceBufferUpdated('color');
    }
  }

  async ngOnInit() {
    const scene = new Scene(this.engine);
    this.scene = scene;
    scene.clearColor.set(0.1, 0.12, 0.15, 1);

    new HemisphericLight('light1', new Vector3(0, 1, 0), scene);
    const camera = new ArcRotateCamera('camera1', -Math.PI / 2, Math.PI / 3, 16, Vector3.Zero(), scene);
    camera.lowerRadiusLimit = 4;
    camera.upperRadiusLimit = 40;
    camera.wheelDeltaPercentage = 0.01;
    camera.attachControl(this.hostRef.nativeElement, true);

    const ground = CreateGround("ground", { width: 6, height: 6 }, scene);
    ground.isPickable = true;

    const groundMaterial = new StandardMaterial("groundMaterial", scene);
    groundMaterial.diffuseColor.set(0.15, 0.18, 0.22);
    ground.material = groundMaterial;

    const vehicleMaterial = new StandardMaterial("vehicleMaterial", scene);
    vehicleMaterial.diffuseColor.set(1, 0.45, 0.0);
    vehicleMaterial.emissiveColor.set(0.2, 0.09, 0.0);

    this.vehicleMesh = CreateBox("vehicle", { width: 0.4, height: 0.2, depth: 0.6 }, scene);
    this.vehicleMesh.material = vehicleMaterial;

    const noseMaterial = new StandardMaterial("noseMaterial", scene);
    noseMaterial.diffuseColor.set(1, 0.7, 0.0);
    const nose = CreateBox("nose", { width: 0.2, height: 0.15, depth: 0.2 }, scene);
    nose.material = noseMaterial;
    nose.position.z = 0.3;
    nose.parent = this.vehicleMesh;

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
        const pickInfo = pointerInfo.pickInfo;
        const type = this.getTypeFromMesh(pickInfo?.pickedMesh);
        const thinIndex = pickInfo?.thinInstanceIndex;
        if (type === 'node' && thinIndex !== undefined) {
          const stableIndex = this.nodeThinToStable.get(thinIndex);
          if (stableIndex) {
            this.nodeSelected.emit(stableIndex);
          }
        }
      }
    });
  }

  ngOnDestroy(): void {
    this.rootMesh?.dispose();
    this.nodeMesh?.dispose();
    this.edgeMesh?.dispose();
    this.vehicleMesh?.dispose();
    this.mapMaterial?.dispose();
    this.scene = null;
    this.engine?.stopRenderLoop();
    this.engine?.dispose();
    this.resizeObserver.unobserve(this.hostRef.nativeElement);
  }
}
