import { Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  staticObjectsControllerCreateStaticObjects,
  staticObjectsControllerDeleteStaticObjects,
  staticObjectsControllerStartSimulation,
  staticObjectsControllerStopSimulation,
} from '@mars-rover-api';
import { MarsBackground } from '../../mars-background/MarsBackground';
import { ApiOptionsService } from '../api-options.service';
import { StaticObjectsTile } from '../static-objects-tile/StaticObjectsTile';
import { injectStaticObjectsListResource } from '../static-objects/static-objects.resources';
import { staticObjectsPreviewUrl } from '../static-objects/static-objects.urls';
import { registerMapListTools } from './maps.webmcp';
import { MISSIONS } from '@mars-rover/sim';
import { HudButton } from '@mars-rover/ui';

@Component({
  selector: 'app-static-objects-list',
  imports: [MarsBackground, StaticObjectsTile, HudButton, RouterLink],
  templateUrl: './StaticObjectsList.html',
  styleUrl: './StaticObjectsList.css',
})
export class StaticObjectsList {
  private readonly api = inject(ApiOptionsService);
  private readonly router = inject(Router);

  /** Loaded by the `maps` route resource (see static-objects.resources.ts). */
  protected readonly staticObjectsList = injectStaticObjectsListResource();
  protected readonly missions = MISSIONS;
  protected readonly previewUrl = staticObjectsPreviewUrl;

  constructor() {
    registerMapListTools();
  }

  protected async create() {
    const { data } = await staticObjectsControllerCreateStaticObjects({
      ...this.api.options,
      body: { name: 'New Map' },
      throwOnError: true,
    });
    await this.router.navigate(['/editor', data.id]);
  }

  protected async delete(id: string) {
    await staticObjectsControllerDeleteStaticObjects({ ...this.api.options, path: { id }, throwOnError: true });
    this.staticObjectsList.reload();
  }

  protected async start(id: string) {
    await staticObjectsControllerStartSimulation({ ...this.api.options, path: { id }, throwOnError: true });
    await this.router.navigate(['/runtime', id]);
  }

  protected async stop(id: string) {
    await staticObjectsControllerStopSimulation({ ...this.api.options, path: { id }, throwOnError: true });
    this.staticObjectsList.reload();
  }
}
