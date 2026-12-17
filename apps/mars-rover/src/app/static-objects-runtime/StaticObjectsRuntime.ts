import { Component, computed, DestroyRef, inject, input, PLATFORM_ID, signal, type OnInit } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Router } from '@angular/router';
import { VehiclePositionEventSchema, type VehiclePositionEvent } from '@mars-rover/mars-rover-shared';
import { staticObjectsControllerDriveToNode } from '@mars-rover-api';
import { ApiOptionsService } from '../api-options.service';
import { injectStaticObjectsResource } from '../static-objects/static-objects.resources';
import { simulationStreamUrl } from '../static-objects/static-objects.urls';
import { StaticObjectsRuntimeCanvas } from './StaticObjectsRuntimeCanvas';
import { registerRuntimeTools } from './runtime.webmcp';
import { HudBadge, HudButton, HudPanel } from '@mars-rover/ui';

@Component({
  selector: 'app-static-objects-runtime',
  imports: [StaticObjectsRuntimeCanvas, HudBadge, HudButton, HudPanel],
  templateUrl: './StaticObjectsRuntime.html',
  styleUrl: './StaticObjectsRuntime.css',
})
export class StaticObjectsRuntime implements OnInit {
  readonly staticObjectsId = input.required<string>();

  /** Map document, loaded by the route resource while the route activates. */
  protected readonly staticObjects = injectStaticObjectsResource();
  /** Latest vehicle state from the simulation stream. */
  protected readonly vehicle = signal<VehiclePositionEvent | null>(null);
  /** Compass-style heading: 0° = +y ("north"), clockwise. */
  protected readonly headingDegrees = computed(() => {
    const angle = this.vehicle()?.angle ?? 0;
    return Math.round((((90 - (angle * 180) / Math.PI) % 360) + 360) % 360);
  });

  private readonly router = inject(Router);
  private readonly api = inject(ApiOptionsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  constructor() {
    registerRuntimeTools(this.staticObjectsId, this.vehicle, (id) => this.driveTo(id));
  }

  ngOnInit(): void {
    if (!this.isBrowser) return;

    const events = new EventSource(simulationStreamUrl(this.staticObjectsId()));
    events.onmessage = ({ data }) => {
      // The payload contract is shared with the backend; never trust the wire blindly.
      const parsed = VehiclePositionEventSchema.safeParse(JSON.parse(data));
      if (parsed.success) this.vehicle.set(parsed.data);
    };
    this.destroyRef.onDestroy(() => events.close());
  }

  protected async driveTo(targetNodeId: string) {
    await staticObjectsControllerDriveToNode({
      ...this.api.options,
      path: { id: this.staticObjectsId() },
      body: { targetNodeId },
      throwOnError: true,
    });
  }

  protected close() {
    return this.router.navigate(['/maps']);
  }
}
