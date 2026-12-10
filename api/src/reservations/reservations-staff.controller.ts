import { Body, Controller, Get, Param, Patch, Query, UseGuards } from "@nestjs/common";
import {
  setPublicReservationEnabledSchema,
  updateGuestSecuritySettingsSchema,
  updateStaffReservationSchema,
} from "@platform/contracts";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AccessJwtPayload } from "../auth/jwt.types";
import { PermissionsGuard } from "../users/permissions.guard";
import { RequirePermissions } from "../users/require-permission.decorator";
import { SystemTypeGuard } from "../users/system-type.guard";
import { RequireSystemType } from "../users/require-system-type.decorator";
import { ReservationsService } from "./reservations.service";

@Controller("v1/reservations")
@UseGuards(JwtAuthGuard, PermissionsGuard, SystemTypeGuard)
@RequireSystemType("restaurant")
export class ReservationsStaffController {
  constructor(private readonly reservations: ReservationsService) {}

  @Get("qr")
  @RequirePermissions("pops.menu.manage")
  getQr(@CurrentUser() user: AccessJwtPayload, @Query("branchCode") branchCode?: string) {
    return this.reservations.ensureReservationQr(user.organizationId, branchCode?.trim());
  }

  @Patch("qr/enabled")
  @RequirePermissions("pops.menu.manage")
  setEnabled(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    const parsed = setPublicReservationEnabledSchema.parse(body);
    return this.reservations.setReservationEnabled(user.organizationId, parsed.enabled);
  }

  @Get("guest-security")
  @RequirePermissions("pops.menu.manage")
  getSecurity(@CurrentUser() user: AccessJwtPayload, @Query("branchCode") branchCode: string) {
    return this.reservations.getGuestSecuritySettings(
      user.organizationId,
      branchCode?.trim() ?? "",
    );
  }

  @Patch("guest-security")
  @RequirePermissions("pops.menu.manage")
  updateSecurity(
    @CurrentUser() user: AccessJwtPayload,
    @Query("branchCode") branchCode: string,
    @Body() body: unknown,
  ) {
    return this.reservations.updateGuestSecuritySettings(
      user.organizationId,
      branchCode?.trim() ?? "",
      updateGuestSecuritySettingsSchema.parse(body),
    );
  }

  @Get()
  @RequirePermissions("pops.read")
  list(
    @CurrentUser() user: AccessJwtPayload,
    @Query("branchCode") branchCode: string,
    @Query("status") status?: string,
  ) {
    return this.reservations.listStaff(
      user.organizationId,
      branchCode?.trim() ?? "",
      status?.trim() || undefined,
    );
  }

  @Patch(":reservationId")
  @RequirePermissions("pops.read")
  update(
    @CurrentUser() user: AccessJwtPayload,
    @Param("reservationId") reservationId: string,
    @Body() body: unknown,
  ) {
    return this.reservations.updateStaff(
      user.organizationId,
      reservationId,
      updateStaffReservationSchema.parse(body),
    );
  }
}
