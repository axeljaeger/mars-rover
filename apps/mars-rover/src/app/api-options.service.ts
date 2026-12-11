import { inject, Injectable, REQUEST } from '@angular/core';

/**
 * Options for the generated API client.
 *
 * In the browser the API is same-origin (`/api`, proxied in dev). During SSR
 * there is no origin, so requests go to the host of the incoming request and
 * forward its cookies.
 */
@Injectable({ providedIn: 'root' })
export class ApiOptionsService {
  private readonly request = inject(REQUEST, { optional: true });

  get options(): { baseUrl: string; headers?: Record<string, string> } {
    if (!this.request) {
      return { baseUrl: '' };
    }

    const headers = this.request.headers;
    const url = new URL(this.request.url);
    const proto = headers.get('x-forwarded-proto') ?? url.protocol.replace(':', '');
    const host = headers.get('x-forwarded-host') ?? headers.get('host') ?? url.host;
    const cookie = headers.get('cookie');

    return {
      baseUrl: `${proto}://${host}`,
      headers: cookie ? { cookie } : undefined,
    };
  }
}
