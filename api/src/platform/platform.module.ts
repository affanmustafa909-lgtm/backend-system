import { Module } from "@nestjs/common";
import { MailModule } from "../mail/mail.module";
import { OrgAlertsModule } from "../org-alerts/org-alerts.module";
import { UsersModule } from "../users/users.module";
import { PermissionsGuard } from "../users/permissions.guard";
import { DemoSignupController } from "./demo-signup.controller";
import { DemoSignupService } from "./demo-signup.service";
import { PlatformLicenceReminderJob } from "./platform-licence-reminder.job";
import { PlatformController } from "./platform.controller";
import { PlatformService } from "./platform.service";

@Module({
  imports: [OrgAlertsModule, UsersModule, MailModule],
  controllers: [PlatformController, DemoSignupController],
  providers: [PlatformService, DemoSignupService, PlatformLicenceReminderJob, PermissionsGuard],
  exports: [PlatformService, DemoSignupService],
})
export class PlatformModule {}
