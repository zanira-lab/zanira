// apps/api/src/security/request-context/request-context.module.ts
import { Module, MiddlewareConsumer, NestModule } from "@nestjs/common";
import { RequestContextService } from "./request-context.service";
import { RequestContextMiddleware } from "./request-context.middleware";

@Module({
  providers: [RequestContextService],
  exports: [RequestContextService],
})
export class RequestContextModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestContextMiddleware).forRoutes("*");
  }
}
