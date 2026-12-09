import { Body, Controller, Get, Param, Patch, Query, UseGuards } from "@nestjs/common";
import { updateGuestStaffServiceRequestSchema } from "@platform/contracts";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AccessJwtPayload } from "../auth/jwt.types";
import { PermissionsGuard } from "../users/permissions.guard";
import { RequirePermissions } from "../users/require-permission.decorator";
import { SystemTypeGuard } from "../users/system-type.guard";
import { RequireSystemType } from "../users/require-system-type.decorator";
import { GuestService } from "./guest.service";

/** Authenticated staff view of guest Call staff / pay requests. */
@Controller("v1/guest-service-requests")
@UseGuards(JwtAuthGuard, PermissionsGuard, SystemTypeGuard)
@RequireSystemType("restaurant")
export class GuestStaffController {
  constructor(private readonly guest: GuestService) {}

  @Get()
  @RequirePermissions("pops.read")
  list(@CurrentUser() user: AccessJwtPayload, @Query("branchCode") branchCode: string) {
    return this.guest.listServiceRequests(user.organizationId, branchCode?.trim() ?? "");
  }

  @Patch(":requestId")
  @RequirePermissions("pops.read")
  update(
    @CurrentUser() user: AccessJwtPayload,
    @Param("requestId") requestId: string,
    @Body() body: unknown,
  ) {
    return this.guest.updateServiceRequest(
      user.organizationId,
      requestId,
      updateGuestStaffServiceRequestSchema.parse(body),
    );
  }
}
