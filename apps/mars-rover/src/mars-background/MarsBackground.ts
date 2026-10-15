import { Directive, ElementRef, inject, OnDestroy, OnInit } from '@angular/core';

import { Scene } from '@babylonjs/core/scene';
import { Engine } from '@babylonjs/core/Engines/engine';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Animation } from '@babylonjs/core/Animations/animation';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';

import '@babylonjs/core/Animations/animatable';

// import { Inspector } from '@babylonjs/inspector';

@Directive({
  /* eslint-disable-next-line @angular-eslint/directive-selector */
  selector: 'canvas[marsBackground]'
})
export class MarsBackground implements OnInit, OnDestroy {
  private hostRef = inject(ElementRef);

  private engine = new Engine(this.hostRef.nativeElement, true);
  private resizeObserver = new ResizeObserver(() => this.resizeRequired = true);
  private resizeRequired = true;
  
  ngOnInit() {
    const scene = new Scene(this.engine);
    scene.clearColor.set(0.1, 0.1, 0.1, 1);

    new HemisphericLight('light1', new Vector3(0, 1, 0), scene);
    const camera = new FreeCamera("camera1", new Vector3(3, 5, -10), scene);
    camera.setTarget(Vector3.Zero());

    const sphere = CreateSphere("sphere", { diameter: 8, segments: 32 }, scene);

    const texture = new Texture("mars-texture.jpg", scene);
    const material = new StandardMaterial("sphereMaterial", scene);
    material.diffuseTexture = texture;
    material.specularColor.set(0, 0, 0);
    sphere.material = material;

    const frameRate = 10;

    const xSlide = new Animation("rotate", "rotation.y", frameRate, Animation.ANIMATIONTYPE_FLOAT, Animation.ANIMATIONLOOPMODE_CYCLE);
    xSlide.setKeys([
      { frame: 0, value: 0 },
      { frame: 50 * frameRate, value: Math.PI },
      { frame: 50 * 2 * frameRate, value: 2 * Math.PI }
    ]);
    sphere.animations.push(xSlide);
    scene.beginAnimation(sphere, 0, 2 * 50 * frameRate, true);

    this.engine.runRenderLoop(() => {
      if (this.resizeRequired) {
        this.engine.resize(true);
        this.resizeRequired = false;
      }
      scene.render();
    }); 
    this.resizeObserver.observe(this.hostRef.nativeElement);
  };

  ngOnDestroy(): void {
    this.engine?.stopRenderLoop();
    this.engine?.dispose();
    this.resizeObserver.unobserve(this.hostRef.nativeElement);
  }
}
