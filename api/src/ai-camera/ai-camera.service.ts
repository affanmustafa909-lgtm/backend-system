import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { organizations, type PlatformPgDb } from "@platform/database-pg";
import type { AiCameraFeatures } from "@platform/contracts";
import { eq } from "drizzle-orm";
import { DRIZZLE } from "../drizzle/drizzle.tokens";

@Injectable()
export class AiCameraService {
  constructor(@Inject(DRIZZLE) private readonly db: PlatformPgDb) {}

  async getFeatures(organizationId: string): Promise<AiCameraFeatures> {
    const [row] = await this.db
      .select({
        aiCameraMonitoringAllowed: organizations.aiCameraMonitoringAllowed,
        aiCameraMonitoringEnabled: organizations.aiCameraMonitoringEnabled,
      })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    if (!row) throw new NotFoundException("Organization not found");

    const allowed =
      Boolean(row.aiCameraMonitoringAllowed) || Boolean(row.aiCameraMonitoringEnabled);
    const enabled = allowed && Boolean(row.aiCameraMonitoringEnabled);

    return { allowed, enabled };
  }

  async setEnabled(organizationId: string, enabled: boolean): Promise<AiCameraFeatures> {
    const current = await this.getFeatures(organizationId);

    if (enabled && !current.allowed) {
      throw new ForbiddenException(
        "AI Camera Monitoring is locked. Ask Super Admin to unlock it for this business.",
      );
    }

    if (typeof enabled !== "boolean") {
      throw new BadRequestException("Provide enabled: true or false");
    }

    const [updated] = await this.db
      .update(organizations)
      .set({
        aiCameraMonitoringEnabled: enabled,
        updatedAt: new Date(),
      })
      .where(eq(organizations.id, organizationId))
      .returning({
        aiCameraMonitoringAllowed: organizations.aiCameraMonitoringAllowed,
        aiCameraMonitoringEnabled: organizations.aiCameraMonitoringEnabled,
      });

    if (!updated) throw new NotFoundException("Organization not found");

    const allowed =
      Boolean(updated.aiCameraMonitoringAllowed) || Boolean(updated.aiCameraMonitoringEnabled);
    return {
      allowed,
      enabled: allowed && Boolean(updated.aiCameraMonitoringEnabled),
    };
  }
}
