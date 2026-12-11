import { Module } from "@nestjs/common";
import { PlatformModule } from "../platform/platform.module";
import { PermissionsGuard } from "../users/permissions.guard";
import { SystemTypeGuard } from "../users/system-type.guard";
import { MenuController } from "./menu.controller";
import { PublicMenuController } from "./public-menu.controller";
import { MenuScanService } from "./menu-scan.service";
import { MenuService } from "./menu.service";
import { MenuUploadService } from "./menu-upload.service";

@Module({
  imports: [PlatformModule],
  controllers: [MenuController, PublicMenuController],
  providers: [MenuService, MenuUploadService, MenuScanService, PermissionsGuard, SystemTypeGuard],
  exports: [MenuService],
})
export class MenuModule {}
