import { Directive, input } from '@angular/core';

export type HudButtonVariant = 'accent' | 'go' | 'danger';
export type HudButtonSize = 'regular' | 'large';

/**
 * Typed API for the `.hud-button` primitive (styles in libs/ui/src/styles).
 *
 * ```html
 * <button hudButton variant="go" size="large">Start</button>
 * <a hudButton routerLink="/">Home</a>
 * ```
 */
@Directive({
  selector: 'button[hudButton], a[hudButton]',
  host: {
    class: 'hud-button',
    '[class.go]': "variant() === 'go'",
    '[class.danger]': "variant() === 'danger'",
    '[class.large]': "size() === 'large'",
  },
})
export class HudButton {
  readonly variant = input<HudButtonVariant>('accent');
  readonly size = input<HudButtonSize>('regular');
}
