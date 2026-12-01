import { Module } from "@nestjs/common";
import { PermissionsGuard } from "../users/permissions.guard";
import { SystemTypeGuard } from "../users/system-type.guard";
import { TaqreebController } from "./taqreeb.controller";
import { TaqreebService } from "./taqreeb.service";

@Module({
  controllers: [TaqreebController],
  providers: [TaqreebService, PermissionsGuard, SystemTypeGuard],
  exports: [TaqreebService],
})
export class TaqreebModule {}