// apps/api/src/security/filters/http-exception.filter.ts
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import type { Response } from "express";

@Catch()
export class SafeHttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();

    // Default: never leak internals
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = "INTERNAL_ERROR";

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const r = exception.getResponse() as any;
      // Accept only a small safe string code
      if (typeof r === "string") code = r;
      else if (r && typeof r.error === "string") code = r.error;
      else if (r && typeof r.message === "string") code = r.message;
      else code = "HTTP_ERROR";
    }

    // 204 must not send body, but we never use it here
    res.status(status).json({ ok: false, error: code });
  }
}
