import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'crypto';
import { maskSecrets } from '../../utils/mask';

export interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    correlationId?: string;
  };
}

/**
 * Global exception filter: every unhandled error becomes a structured,
 * sanitized JSON error body. Internal details and stack traces are never
 * leaked to clients; they go to the structured log instead.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { correlationId?: string }>();

    const correlationId = req.correlationId ?? randomUUID();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let message = 'An unexpected error occurred. Please try again.';
    let details: unknown;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object') {
        const b = body as Record<string, unknown>;
        message = typeof b.message === 'string' ? b.message : Array.isArray(b.message) ? (b.message as string[]).join('; ') : message;
        code = typeof b.code === 'string' ? b.code : httpStatusToCode(status);
        if (b.details !== undefined) details = b.details;
        if (b.zodIssues !== undefined) details = b.zodIssues;
      }
      if (status >= 500) {
        message = 'An unexpected error occurred. Please try again.';
      }
    } else if (exception instanceof Error) {
      this.logger.error(
        `${req.method} ${maskSecrets(req.url)} → ${exception.name}: ${maskSecrets(exception.message)}`,
        exception.stack,
      );
    }

    if (status >= 500) {
      this.logger.error(
        `${req.method} ${maskSecrets(req.url)} → ${code} (correlationId=${correlationId})`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    const payload: ErrorBody = {
      error: { code, message, details, correlationId },
    };

    if (!res.headersSent) {
      res.status(status).json(payload);
    } else {
      res.end();
    }
  }
}

function httpStatusToCode(status: number): string {
  switch (status) {
    case 400:
      return 'BAD_REQUEST';
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 413:
      return 'PAYLOAD_TOO_LARGE';
    case 422:
      return 'VALIDATION_ERROR';
    case 429:
      return 'RATE_LIMITED';
    default:
      return `HTTP_${status}`;
  }
}
