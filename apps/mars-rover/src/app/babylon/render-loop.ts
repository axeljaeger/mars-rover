import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';

/**
 * Creates a Babylon engine + scene on a canvas, renders it every frame and
 * keeps the drawing buffer in sync with the canvas' CSS size.
 *
 * @returns the scene and a `dispose` that stops rendering and frees all GPU resources.
 */
export function createRenderLoop(canvas: HTMLCanvasElement) {
  const engine = new Engine(canvas, true);
  const scene = new Scene(engine);

  let resizeRequired = true;
  const resizeObserver = new ResizeObserver(() => (resizeRequired = true));
  resizeObserver.observe(canvas);

  engine.runRenderLoop(() => {
    if (resizeRequired) {
      engine.resize(true);
      resizeRequired = false;
    }
    scene.render();
  });

  return {
    engine,
    scene,
    dispose() {
      resizeObserver.disconnect();
      engine.stopRenderLoop();
      scene.dispose();
      engine.dispose();
    },
  };
}
