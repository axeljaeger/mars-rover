import { Directive, input } from '@angular/core';

export type HudTone = 'accent' | 'go' | 'warn' | 'danger' | 'muted';

/**
 * Typed API for the `.hud-badge` primitive.
 *
 * ```html
 * <span hudBadge tone="go" live>Live</span>
 * ```
 */
@Directive({
  selector: '[hudBadge]',
  host: {
    class: 'hud-badge',
    '[class.go]': "tone() === 'go'",
    '[class.warn]': "tone() === 'warn'",
    '[class.danger]': "tone() === 'danger'",
    '[class.muted]': "tone() === 'muted'",
    '[class.live]': 'live()',
  },
})
export class HudBadge {
  readonly tone = input<HudTone>('accent');
  /** Pulsing dot in front of the text, for "something is running right now". */
  readonly live = input(false, {
    transform: (v: boolean | '') => v === '' || v,
  });
}
