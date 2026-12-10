import { z } from "zod";

/** Super Admin Allowed + Org Admin Active flags for AI Camera Monitoring. */
export const aiCameraFeaturesSchema = z.object({
  /** Super Admin: unlock AI Camera Monitoring for this business. */
  allowed: z.boolean().default(false),
  /** Org Admin Active: monitoring on/off (org-wide, all branches). */
  enabled: z.boolean().default(false),
});
export type AiCameraFeatures = z.infer<typeof aiCameraFeaturesSchema>;

/** Org Admin Active/Inactive patch body. */
export const setAiCameraFeaturesSchema = z.object({
  enabled: z.boolean(),
});
export type SetAiCameraFeatures = z.infer<typeof setAiCameraFeaturesSchema>;
