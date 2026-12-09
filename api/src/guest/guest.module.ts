import { Module } from "@nestjs/common";
import { BillingModule } from "../billing/billing.module";
import { KitchenModule } from "../kitchen/kitchen.module";
import { GuestController } from "./guest.controller";
import { GuestService } from "./guest.service";

@Module({
  imports: [KitchenModule, BillingModule],
  controllers: [GuestController],
  providers: [GuestService],
  exports: [GuestService],
})
export class GuestModule {}
