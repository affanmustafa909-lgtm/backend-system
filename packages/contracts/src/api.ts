import { z } from "zod";

export const loginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

export const pinLoginRequestSchema = z.object({
  branchCode: z.string().min(1).max(64),
  pin: z.string().regex(/^\d{4}$/, "PIN must be 4 digits"),
});

export const refreshRequestSchema = z.object({
  refreshToken: z.string().min(10),
});

export const tokenPairSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number().int().positive(),
});

/** Returned by POST /v1/auth/login when Super Admin has Google Authenticator enabled. */
export const mfaChallengeSchema = z.object({
  mfaRequired: z.literal(true),
  mfaToken: z.string().min(10),
});

export const mfaLoginRequestSchema = z.object({
  mfaToken: z.string().min(10),
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit authenticator code"),
});

export const mfaConfirmRequestSchema = z.object({
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit authenticator code"),
});

export const mfaDisableRequestSchema = z.object({
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit authenticator code"),
  password: z.string().min(8),
});

export const mfaStatusSchema = z.object({
  enabled: z.boolean(),
  enabledAt: z.string().datetime().nullable(),
});

export const mfaSetupResponseSchema = z.object({
  secret: z.string().min(16),
  otpauthUrl: z.string().min(20),
});

export const catalogModuleSchema = z.object({
  slug: z.string(),
  displayName: z.string(),
  description: z.string().optional(),
  latestVersion: z.string(),
  publisher: z.string().optional(),
});

export const syncPushBatchSchema = z.object({
  idempotencyKey: z.string().uuid(),
  organizationId: z.string().uuid(),
  protocolVersion: z.number().int().positive().optional(),
  deviceId: z.string().min(1).optional(),
  mutations: z.array(
    z.object({
      entityType: z.string().min(1),
      operation: z.enum(["create", "update", "delete"]),
      clientMutationId: z.string().uuid(),
      payload: z.record(z.string(), z.unknown()),
    }),
  ),
});

export const syncRegisterDeviceSchema = z.object({
  deviceId: z.string().min(8).max(128),
  deviceName: z.string().min(1).max(120).optional(),
  appVersion: z.string().max(40).optional(),
  platform: z.string().max(40).optional(),
});

export const syncResolveSchema = z.object({
  conflictId: z.string().min(1),
  choice: z.enum(["keep_local", "keep_cloud"]),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type PinLoginRequest = z.infer<typeof pinLoginRequestSchema>;
export type RefreshRequest = z.infer<typeof refreshRequestSchema>;
export type TokenPair = z.infer<typeof tokenPairSchema>;
export type MfaChallenge = z.infer<typeof mfaChallengeSchema>;
export type MfaLoginRequest = z.infer<typeof mfaLoginRequestSchema>;
export type MfaConfirmRequest = z.infer<typeof mfaConfirmRequestSchema>;
export type MfaDisableRequest = z.infer<typeof mfaDisableRequestSchema>;
export type MfaStatus = z.infer<typeof mfaStatusSchema>;
export type MfaSetupResponse = z.infer<typeof mfaSetupResponseSchema>;
export type CatalogModule = z.infer<typeof catalogModuleSchema>;
export type SyncPushBatch = z.infer<typeof syncPushBatchSchema>;
export type SyncRegisterDevice = z.infer<typeof syncRegisterDeviceSchema>;
export type SyncResolve = z.infer<typeof syncResolveSchema>;
