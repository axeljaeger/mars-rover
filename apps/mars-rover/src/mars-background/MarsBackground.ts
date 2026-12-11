import { Directive, ElementRef, inject, type OnDestroy } from '@angular/core';

import { Animation } from '@babylonjs/core/Animations/animation';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import '@babylonjs/core/Animations/animatable';

import { createRenderLoop } from '../app/babylon/render-loop';

/** Slowly rotating Mars globe used as page background. */
@Directive({
  // eslint-disable-next-line @angular-eslint/directive-selector
  selector: 'canvas[marsBackground]',
})
export class MarsBackground implements OnDestroy {
  private readonly view = createRenderLoop(inject(ElementRef).nativeElement);

  constructor() {
    const { scene } = this.view;
    scene.clearColor.set(0, 0, 0, 0); // transparent: let the CSS HUD grid show through

    new HemisphericLight('light', new Vector3(0, 1, 0), scene);
    new FreeCamera('camera', new Vector3(3, 5, -10), scene).setTarget(Vector3.Zero());

    const material = new StandardMaterial('mars', scene);
    material.diffuseTexture = new Texture('mars-texture.jpg', scene);
    material.specularColor.set(0, 0, 0);

    const globe = CreateSphere('mars', { diameter: 8, segments: 32 }, scene);
    globe.material = material;

    // One revolution every 100 seconds.
    const fps = 10;
    const frames = 100 * fps;
    const spin = new Animation('spin', 'rotation.y', fps, Animation.ANIMATIONTYPE_FLOAT, Animation.ANIMATIONLOOPMODE_CYCLE);
    spin.setKeys([
      { frame: 0, value: 0 },
      { frame: frames, value: 2 * Math.PI },
    ]);
    globe.animations.push(spin);
    scene.beginAnimation(globe, 0, frames, true);
  }

  ngOnDestroy(): void {
    this.view.dispose();
  }
}
