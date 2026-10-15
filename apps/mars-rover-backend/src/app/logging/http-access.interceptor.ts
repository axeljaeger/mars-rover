import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';

@Injectable()
export class HttpAccessInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request & { route?: any }>();
    const res = http.getResponse<any>();

    const start = Date.now();

    // Je nach Adapter verfügbar; bei Express oft gut genug:
    const method = (req as any).method;
    const url = (req as any).originalUrl ?? (req as any).url;

    return next.handle().pipe(
      finalize(() => {
        const ms = Date.now() - start;
        const status = res.statusCode;

        // Heute: Debug log
        console.log(`${method} ${url} ${status} - ${ms}ms`);

        // Morgen: Prometheus
        // httpRequestsTotal.inc({ method, route, status });
        // httpRequestDuration.observe({ method, route, status }, ms / 1000);
      }),
    );
  }
}