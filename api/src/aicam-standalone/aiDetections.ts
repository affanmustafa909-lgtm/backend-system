export type AiPoint = {
  id: string;
  label: string;
  confidence: number;
  /** Normalized box 0–1 relative to the visible video frame */
  x: number;
  y: number;
  w: number;
  h: number;
  kind: "person" | "table" | "queue" | "vehicle" | "anomaly" | "object";
};

export type AiScene = "cafe_couple" | "dining_floor";

function clamp(n: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, n));
}

/** Calibrated for Mixkit café couple clip (4879) and similar 2-person table shots. */
function cafeCouplePoints(cameraId: string): AiPoint[] {
  const id = cameraId.slice(0, 8);
  return [
    {
      id: `${id}_person_left`,
      label: "Person seated",
      kind: "person",
      confidence: 0.94,
      // Man on the left — full head-to-torso
      x: 0.16,
      y: 0.06,
      w: 0.3,
      h: 0.72,
    },
    {
      id: `${id}_person_right`,
      label: "Person seated",
      kind: "person",
      confidence: 0.93,
      // Woman on the right — full head-to-torso
      x: 0.48,
      y: 0.04,
      w: 0.34,
      h: 0.74,
    },
    {
      id: `${id}_table_main`,
      label: "Table · occupied (2)",
      kind: "table",
      confidence: 0.96,
      // Shared table / cups in foreground
      x: 0.14,
      y: 0.56,
      w: 0.72,
      h: 0.38,
    },
  ];
}

/** Wider floor plan for real multi-table deployments (not the café demo clip). */
function diningFloorPoints(cameraId: string): AiPoint[] {
  const id = cameraId.slice(0, 8);
  return [
    {
      id: `${id}_table_1`,
      label: "Table 1 · occupied",
      kind: "table",
      confidence: 0.9,
      x: 0.08,
      y: 0.52,
      w: 0.36,
      h: 0.4,
    },
    {
      id: `${id}_person_1a`,
      label: "Person seated",
      kind: "person",
      confidence: 0.88,
      x: 0.1,
      y: 0.22,
      w: 0.16,
      h: 0.42,
    },
    {
      id: `${id}_person_1b`,
      label: "Person seated",
      kind: "person",
      confidence: 0.86,
      x: 0.26,
      y: 0.24,
      w: 0.15,
      h: 0.4,
    },
    {
      id: `${id}_table_2`,
      label: "Table 2 · empty",
      kind: "table",
      confidence: 0.84,
      x: 0.58,
      y: 0.55,
      w: 0.32,
      h: 0.36,
    },
  ];
}

export function resolveAiScene(playUrl: string | null | undefined): AiScene {
  const u = (playUrl ?? "").toLowerCase();
  // Default demo clip + typical café couple stock
  if (
    !u ||
    u.includes("mixkit.co/videos/4879") ||
    u.includes("4879-1080") ||
    u.includes("4879-720") ||
    u.includes("cafe") ||
    u.includes("couple")
  ) {
    return "cafe_couple";
  }
  return "dining_floor";
}

export function generateAiPoints(
  cameraId: string,
  _count = 4,
  scene: AiScene = "cafe_couple",
): AiPoint[] {
  const points = scene === "dining_floor" ? diningFloorPoints(cameraId) : cafeCouplePoints(cameraId);
  return points.map((p) => ({
    ...p,
    x: clamp(p.x),
    y: clamp(p.y),
    w: clamp(p.w),
    h: clamp(p.h),
    confidence: clamp(p.confidence, 0.5, 0.99),
  }));
}

export function classifyStream(streamUrl: string | null | undefined): {
  mode: "browser" | "mjpeg" | "rtsp" | "none";
  playUrl: string | null;
} {
  const url = (streamUrl ?? "").trim();
  if (!url) return { mode: "none", playUrl: null };
  const lower = url.toLowerCase();
  if (lower.startsWith("rtsp://") || lower.startsWith("rtsps://")) {
    return { mode: "rtsp", playUrl: null };
  }
  if (
    lower.includes(".mjpg") ||
    lower.includes("mjpeg") ||
    lower.includes("/video.cgi") ||
    lower.includes("snapshot")
  ) {
    return { mode: "mjpeg", playUrl: url };
  }
  if (
    lower.startsWith("http://") ||
    lower.startsWith("https://") ||
    lower.startsWith("blob:") ||
    lower.startsWith("/uploads/") ||
    lower.endsWith(".m3u8") ||
    lower.endsWith(".mp4") ||
    lower.endsWith(".webm")
  ) {
    return { mode: "browser", playUrl: url };
  }
  return { mode: "none", playUrl: null };
}

/** Public CORS-open café/dining MP4 (people at a table) for RTSP browser preview demos. */
export const DEMO_BROWSER_FEED = "https://assets.mixkit.co/videos/4879/4879-1080.mp4";
