// apps/api/src/security/request-context/request-context.service.ts
import { Injectable } from "@nestjs/common";
import { AsyncLocalStorage } from "node:async_hooks";
import type { AuthContext } from "../http/authed-request";

export type RequestContextValue = {
  requestId: string;
  ip: string;
  ua: string;
  auth?: AuthContext;
};

@Injectable()
export class RequestContextService {
  private readonly als = new AsyncLocalStorage<RequestContextValue>();

  run<T>(value: RequestContextValue, fn: () => T): T {
    return this.als.run(value, fn);
  }

  get(): RequestContextValue | undefined {
    return this.als.getStore();
  }

  requestId(): string | undefined {
    return this.get()?.requestId;
  }

  auth(): AuthContext | undefined {
    return this.get()?.auth;
  }
}
