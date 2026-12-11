import { Module } from "@nestjs/common";
import { AccountingModule } from "../accounting/accounting.module";
import { BillingModule } from "../billing/billing.module";
import { InventoryModule } from "../inventory/inventory.module";
import { KitchenModule } from "../kitchen/kitchen.module";
import { PlatformModule } from "../platform/platform.module";
import { ReportsModule } from "../reports/reports.module";
import { PermissionsGuard } from "../users/permissions.guard";
import { SystemTypeGuard } from "../users/system-type.guard";
import { RestaurantAiController } from "./restaurant-ai.controller";
import { RestaurantAiService } from "./restaurant-ai.service";
import { RestaurantAiToolsService } from "./restaurant-ai-tools.service";

@Module({
  imports: [
    BillingModule,
    ReportsModule,
    InventoryModule,
    AccountingModule,
    KitchenModule,
    PlatformModule,
  ],
  controllers: [RestaurantAiController],
  providers: [RestaurantAiService, RestaurantAiToolsService, PermissionsGuard, SystemTypeGuard],
  exports: [RestaurantAiService],
})
export class RestaurantAiModule {}
