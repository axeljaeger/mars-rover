import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { StaticObjectsDto } from '@mars-rover-api';
import { HudBadge, HudButton } from '@mars-rover/ui';

@Component({
  selector: 'app-static-objects-tile',
  imports: [RouterLink, HudBadge, HudButton],
  templateUrl: './StaticObjectsTile.html',
  styleUrl: './StaticObjectsTile.css',
  host: { class: 'hud-chamfer' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StaticObjectsTile {
  readonly staticObjects = input.required<StaticObjectsDto>();
  readonly previewSvgUrl = input('/static-objects-preview.svg');
  readonly deleteRequested = output<string>();
  readonly startRequested = output<string>();
  readonly stopRequested = output<string>();

  protected requestDelete(event: Event) {
    event.stopPropagation();
    event.preventDefault();
    this.deleteRequested.emit(this.staticObjects().id);
  }

  protected requestStart(event: Event) {
    event.stopPropagation();
    event.preventDefault();
    this.startRequested.emit(this.staticObjects().id);
  }

  protected requestStop(event: Event) {
    event.stopPropagation();
    event.preventDefault();
    this.stopRequested.emit(this.staticObjects().id);
  }
}
