import { Component, inject } from '@angular/core';
import { MarsBackground } from "../../mars-background/MarsBackground";
import {
  staticObjectsControllerDeleteStaticObjects,
  staticObjectsControllerStartSimulation,
  staticObjectsControllerStopSimulation
} from '@mars-rover-api';
import { Router, RouterLink } from '@angular/router';
import { ApiOptionsService } from '../api-options.service';
import { StaticObjectsTile } from '../static-objects-tile/StaticObjectsTile';
import { injectStaticObjectsListResource } from '../static-objects/static-objects.resources';

@Component({
  selector: 'app-static-objects-list',
  imports: [MarsBackground, RouterLink, StaticObjectsTile],
  templateUrl: './StaticObjectsList.html',
  styleUrl: './StaticObjectsList.css'
})
export class StaticObjectsList {  
  optionsService = inject(ApiOptionsService);
  router = inject(Router);

  /** Loaded by the `maps` route resource (see static-objects.resources.ts). */
  staticObjectsList = injectStaticObjectsListResource();

  async deleteStaticObjects(id: string) {
    await staticObjectsControllerDeleteStaticObjects({
      ...this.optionsService.options,
      path: {
        id
      }
    });
    this.staticObjectsList.reload();
  } 

  async startSimulation(id: string) {
    await staticObjectsControllerStartSimulation({
      ...this.optionsService.options,
      path: {
        id
      }
    });
    this.staticObjectsList.reload();
    this.router.navigate(['/runtime', id]);
  }

  async stopSimulation(id: string) {
    await staticObjectsControllerStopSimulation({
      ...this.optionsService.options,
      path: {
        id
      }
    });
    this.staticObjectsList.reload();
  }
}
