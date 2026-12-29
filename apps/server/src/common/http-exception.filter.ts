import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  private logger = new Logger('HttpError');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      const body =
        typeof response === 'string'
          ? { statusCode: status, message: response }
          : (response as Record<string, unknown>);
      res.status(status).json(body);
      return;
    }

    const err = exception as any;
    // Never log query strings: password reset tokens are passed there.
    const safePath = String(req.originalUrl || req.url || '').split('?')[0];
    this.logger.error(
      `${req.method} ${safePath}: ${err?.message || 'Unhandled error'}`,
      process.env.NODE_ENV === 'production' ? undefined : err?.stack,
    );
    // Never leak stack traces, SQL errors, file paths or secrets in HTTP responses.
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
    });
  }
}
