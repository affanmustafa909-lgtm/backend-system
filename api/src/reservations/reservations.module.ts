import { Module } from "@nestjs/common";
import { BillingModule } from "../billing/billing.module";
import { KitchenModule } from "../kitchen/kitchen.module";
import { PublicReservationsController } from "./public-reservations.controller";
import { ReservationsStaffController } from "./reservations-staff.controller";
import { ReservationsService } from "./reservations.service";

@Module({
  imports: [KitchenModule, BillingModule],
  controllers: [PublicReservationsController, ReservationsStaffController],
  providers: [ReservationsService],
  exports: [ReservationsService],
})
export class ReservationsModule {}
