import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import {
  publicDemoSignupSchema,
  updateDemoSignupSchema,
} from "@platform/contracts";
import type { Request } from "express";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AccessJwtPayload } from "../auth/jwt.types";
import { PermissionsGuard } from "../users/permissions.guard";
import { RequirePermissions } from "../users/require-permission.decorator";
import { PlatformService } from "./platform.service";
import { DemoSignupService } from "./demo-signup.service";

@Controller()
export class DemoSignupController {
  constructor(
    private readonly demos: DemoSignupService,
    private readonly platform: PlatformService,
  ) {}

  @Get("v1/public/azra-marketing")
  getMarketing() {
    return this.demos.getMarketingPublic();
  }

  @Post("v1/public/azra-demo")
  submit(@Body() body: unknown, @Req() req: Request) {
    const input = publicDemoSignupSchema.parse(body);
    const forwarded = req.headers["x-forwarded-for"];
    const ip = Array.isArray(forwarded) ? forwarded[0] : forwarded || req.ip;
    return this.demos.submitPublic(input, {
      ip: ip ?? null,
      userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null,
    });
  }

  @Get("v1/platform/demo-signups")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions("platform.businesses.manage")
  list(@CurrentUser() user: AccessJwtPayload) {
    this.platform.assertSuperAdmin(user);
    return this.demos.list();
  }

  @Get("v1/platform/demo-signups/unread-count")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions("platform.businesses.manage")
  async unread(@CurrentUser() user: AccessJwtPayload) {
    this.platform.assertSuperAdmin(user);
    return { unreadCount: await this.demos.unreadCount() };
  }

  @Post("v1/platform/demo-signups/mark-seen")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions("platform.businesses.manage")
  markSeen(@CurrentUser() user: AccessJwtPayload) {
    this.platform.assertSuperAdmin(user);
    return this.demos.markAllSeen();
  }

  @Patch("v1/platform/demo-signups/:id")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions("platform.businesses.manage")
  update(
    @CurrentUser() user: AccessJwtPayload,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    this.platform.assertSuperAdmin(user);
    const input = updateDemoSignupSchema.parse(body);
    return this.demos.update(id, input);
  }
}
