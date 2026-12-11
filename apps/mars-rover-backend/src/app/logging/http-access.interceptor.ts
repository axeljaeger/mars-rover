import { Injectable, Logger, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';

/** Logs one line per HTTP request: method, URL, status and duration. */
@Injectable()
export class HttpAccessInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const { method, originalUrl } = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const start = performance.now();

    return next.handle().pipe(
      finalize(() => {
        const ms = Math.round(performance.now() - start);
        this.logger.log(`${method} ${originalUrl} ${response.statusCode} - ${ms}ms`);
      }),
    );
  }
}
