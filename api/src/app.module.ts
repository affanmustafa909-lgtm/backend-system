import { join } from "node:path";
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AccountingModule } from "./accounting/accounting.module";
import { AuthModule } from "./auth/auth.module";
import { BillingModule } from "./billing/billing.module";
import { CatalogModule } from "./catalog/catalog.module";
import { DeliveryModule } from "./delivery/delivery.module";
import { DrizzleModule } from "./drizzle/drizzle.module";
import { MailModule } from "./mail/mail.module";
import { GoogleDriveModule } from "./google-drive/google-drive.module";
import { HealthModule } from "./health/health.module";
import { HrModule } from "./hr/hr.module";
import { MultiBranchModule } from "./multi-branch/multi-branch.module";
import { NotificationsModule } from "./notifications/notifications.module";
import { InventoryModule } from "./inventory/inventory.module";
import { KitchenModule } from "./kitchen/kitchen.module";
import { MenuModule } from "./menu/menu.module";
import { OperationsModule } from "./operations/operations.module";
import { SyncModule } from "./sync/sync.module";
import { ClosingModule } from "./closing/closing.module";
import { PharmacyModule } from "./pharmacy/pharmacy.module";
import { StoreModule } from "./store/store.module";
import { EducationModule } from "./education/education.module";
import { EmbroideryModule } from "./embroidery/embroidery.module";
import { TaqreebModule } from "./taqreeb/taqreeb.module";
import { SecurityModule } from "./security/security.module";
import { TablesModule } from "./tables/tables.module";
import { GuestModule } from "./guest/guest.module";
import { ReservationsModule } from "./reservations/reservations.module";
import { UsersModule } from "./users/users.module";
import { PlatformModule } from "./platform/platform.module";
import { PlatformMediaModule } from "./platform-media/platform-media.module";
import { OrgAlertsModule } from "./org-alerts/org-alerts.module";
import { TaxAuthorityModule } from "./tax-authority/tax-authority.module";
import { AiCameraModule } from "./ai-camera/ai-camera.module";
import { PrintingModule } from "./printing/printing.module";
import { ReportsModule } from "./reports/reports.module";
import { RestaurantAiModule } from "./restaurant-ai/restaurant-ai.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Load backend-system/.env first, then repo-root .env (later files do not override earlier by default in Nest — order matters: last wins in dotenv; Nest merges with last loaded taking precedence for duplicate keys depending on version — we put most specific last).
      envFilePath: [
        join(process.cwd(), "..", "..", "..", "backend-system", ".env"),
        join(process.cwd(), "..", "..", "backend-system", ".env"),
        join(process.cwd(), "..", "..", ".env"),
        join(process.cwd(), "..", ".env"),
        join(process.cwd(), ".env"),
        join(process.cwd(), "..", "..", "local", "google-drive.env"),
        join(process.cwd(), "..", "..", "..", "local", "google-drive.env"),
      ],
    }),
    DrizzleModule,
    MailModule,
    HealthModule,
    AuthModule,
    AccountingModule,
    BillingModule,
    CatalogModule,
    DeliveryModule,
    OperationsModule,
    MenuModule,
    InventoryModule,
    HrModule,
    MultiBranchModule,
    NotificationsModule,
    KitchenModule,
    TablesModule,
    GuestModule,
    ReservationsModule,
    UsersModule,
    PlatformModule,
    PlatformMediaModule,
    OrgAlertsModule,
    SyncModule,
    SecurityModule,
    ClosingModule,
    PharmacyModule,
    StoreModule,
    EducationModule,
    EmbroideryModule,
    TaqreebModule,
    TaxAuthorityModule,
    AiCameraModule,
    PrintingModule,
    ReportsModule,
    RestaurantAiModule,
    GoogleDriveModule,
  ],
})
export class AppModule {}
