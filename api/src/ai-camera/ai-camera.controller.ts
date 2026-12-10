import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Patch,
  UseGuards,
} from "@nestjs/common";
import { setAiCameraFeaturesSchema } from "@platform/contracts";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CurrentUser } from "../auth/current-user.decorator";
import { isSuperAdmin, type AccessJwtPayload } from "../auth/jwt.types";
import { PermissionsGuard } from "../users/permissions.guard";
import { RequirePermissions } from "../users/require-permission.decorator";
import { AiCameraService } from "./ai-camera.service";

/**
 * Org Admin may turn AI Camera Monitoring Active / Inactive.
 * Super Admin only grants Allowed (platform business update).
 */
function assertCanToggleAiCameraActive(user: AccessJwtPayload): void {
  if (isSuperAdmin(user) || user.permissions?.includes("platform.businesses.manage")) return;
  const perms = user.permissions ?? [];
  if (perms.includes("*")) return;
  if (perms.includes("pops.users.manage") || perms.includes("pops.accounting.manage")) return;
  throw new ForbiddenException(
    "Only business Admin can turn AI Camera Monitoring Active or Inactive. Super Admin decides whether the feature is unlocked.",
  );
}

@Controller()
export class AiCameraController {
  constructor(private readonly aiCamera: AiCameraService) {}

  @Get("v1/ai-camera/features")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions("pops.read")
  features(@CurrentUser() user: AccessJwtPayload) {
    return this.aiCamera.getFeatures(user.organizationId);
  }

  /** Org Admin: Active/Inactive only (Allowed is Super Admin via platform). */
  @Patch("v1/ai-camera/features")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions("pops.read")
  setFeatures(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    assertCanToggleAiCameraActive(user);
    const parsed = setAiCameraFeaturesSchema.parse(body);
    return this.aiCamera.setEnabled(user.organizationId, parsed.enabled);
  }
}
