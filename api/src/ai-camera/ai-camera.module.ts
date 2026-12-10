import { Module } from "@nestjs/common";
import { PermissionsGuard } from "../users/permissions.guard";
import { AiCameraController } from "./ai-camera.controller";
import { AiCameraService } from "./ai-camera.service";

@Module({
  controllers: [AiCameraController],
  providers: [AiCameraService, PermissionsGuard],
  exports: [AiCameraService],
})
export class AiCameraModule {}
