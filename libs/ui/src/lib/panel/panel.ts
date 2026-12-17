import { Directive } from '@angular/core';

/** Typed API for the `.hud-panel` primitive: chamfered translucent surface. */
@Directive({
  selector: '[hudPanel]',
  host: { class: 'hud-panel' },
})
export class HudPanel {}
