import { Injectable, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformServer } from '@angular/common';
import { REQUEST } from '@angular/core';

// Looks like this can be a pure function
@Injectable({ providedIn: 'root' })
export class ApiOptionsService {
  private readonly req = inject<Request | null>(REQUEST, { optional: true });
  private readonly platformId = inject(PLATFORM_ID);

  get options() {
    // Browser
    if (!isPlatformServer(this.platformId) || !this.req) {
      return { baseUrl: '' };
    }

    // Server (Web Request API)
    const h = this.req.headers;

    const proto =
      h.get('x-forwarded-proto') ??
      (new URL(this.req.url).protocol.replace(':', '') || 'http');

    const host =
      h.get('x-forwarded-host') ??
      h.get('host') ??
      new URL(this.req.url).host;

    const cookie = h.get('cookie') ?? '';

    return {
      baseUrl: `${proto}://${host}/api`,
      headers: cookie ? { cookie } : undefined,
    };
  }
}