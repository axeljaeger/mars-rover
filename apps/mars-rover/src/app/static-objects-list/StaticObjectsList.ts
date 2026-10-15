import { Component, inject, resource } from '@angular/core';
import { MarsBackground } from "../../mars-background/MarsBackground";
import {
  staticObjectsControllerDeleteStaticObjects,
  staticObjectsControllerGetStaticObjects,
  staticObjectsControllerStartSimulation,
  staticObjectsControllerStopSimulation
} from '@mars-rover-api';
import { Router, RouterLink } from '@angular/router';
import { ApiOptionsService } from '../api-options.service';
import { StaticObjectsTile } from '../static-objects-tile/StaticObjectsTile';

@Component({
  selector: 'app-static-objects-list',
  imports: [MarsBackground, RouterLink, StaticObjectsTile],
  templateUrl: './StaticObjectsList.html',
  styleUrl: './StaticObjectsList.css'
})
export class StaticObjectsList {  
  optionsService = inject(ApiOptionsService);
  router = inject(Router);

  staticObjectsList = resource({
    loader: async () => (await staticObjectsControllerGetStaticObjects(this.optionsService.options)).data
  });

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
