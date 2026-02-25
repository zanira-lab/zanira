import { Controller, Get, Req } from "@nestjs/common";

@Controller("debug/abac")
export class AbacDebugController {
  @Get("me")
  me(@Req() req: any) {
    return {
      user: req.user ?? null,
      abacScope: req.abacScope ?? null,
    };
  }
}
