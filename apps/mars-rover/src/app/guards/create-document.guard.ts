import { inject, PLATFORM_ID } from '@angular/core';
import { type CanMatchFn, Router, type UrlTree } from '@angular/router';
import { isPlatformBrowser } from '@angular/common';
import { staticObjectsControllerCreateStaticObjects } from '@mars-rover-api';
import { ApiOptionsService } from '../api-options.service';

export const createDocumentGuard: CanMatchFn = async (): Promise<boolean | UrlTree> => {
  const platformId = inject(PLATFORM_ID);
  const router = inject(Router);
  const optionsService = inject(ApiOptionsService);
  
  if (!isPlatformBrowser(platformId)) {
    return true;
  }

  try {
    const doc = await staticObjectsControllerCreateStaticObjects({...optionsService.options, body: { name: 'New Map'}});
    const id = doc.data?.id;

    return router.createUrlTree(['/editor', id]);
  } catch {
    return router.createUrlTree(['/error']);
  }
};