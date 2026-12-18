import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';

/**
 * Horizontal level meter, e.g. battery charge, with an optional reserve mark.
 *
 * The fill turns amber when the level gets close to the reserve and red once
 * it is at or below it, so "must return to base now" is visible at a glance.
 * Exposed to assistive tech as role="meter".
 */
@Component({
  selector: 'hud-meter',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'meter',
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    '[attr.aria-valuenow]': 'percent()',
    '[attr.aria-valuetext]': 'valueText()',
    '[attr.aria-label]': 'label()',
    '[class]': 'hostClass()',
    '[style.--_level]': 'level()',
    '[style.--_reserve]': 'reserveLevel()',
  },
  template: `
    <div class="head">
      <span class="label">{{ label() }}</span>
      <span class="value">{{ valueText() }}</span>
    </div>
    <div class="track">
      <div class="fill"></div>
      @if (reserve() > 0) {
        <div class="reserve" title="Reserve {{ reservePercent() }} %"></div>
      }
    </div>
  `,
  styleUrl: './meter.css',
})
export class HudMeter {
  readonly label = input.required<string>();
  /** Level from 0 to 1. Values outside are clamped. */
  readonly value = input.required<number>();
  /** Reserve that must stay available, 0 to 1. 0 hides the mark. */
  readonly reserve = input(0);
  /** Fill colour while above the reserve: go (energy), accent, or mars (ore, cargo). */
  readonly tone = input<'go' | 'accent' | 'mars'>('go');
  /** Text shown and announced instead of the percentage, e.g. "38 kWh". */
  readonly text = input<string>();

  protected readonly level = computed(() => clamp(this.value()));
  protected readonly reserveLevel = computed(() => clamp(this.reserve()));
  protected readonly percent = computed(() => Math.round(this.level() * 100));
  protected readonly reservePercent = computed(() =>
    Math.round(this.reserveLevel() * 100),
  );
  protected readonly valueText = computed(
    () => this.text() ?? `${this.percent()} %`,
  );

  protected readonly state = computed(() => {
    const reserve = this.reserveLevel();
    if (reserve <= 0) return 'ok';
    const level = this.level();
    if (level <= reserve) return 'critical';
    if (level <= reserve + 0.1) return 'low';
    return 'ok';
  });

  protected readonly hostClass = computed(
    () => `${this.state()} tone-${this.tone()}`,
  );
}

function clamp(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}
