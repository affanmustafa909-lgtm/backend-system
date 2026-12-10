export type AiPoint = {
  id: string;
  label: string;
  confidence: number;
  /** Normalized box 0–1 relative to frame */
  x: number;
  y: number;
  w: number;
  h: number;
  kind: "person" | "table" | "queue" | "vehicle" | "anomaly" | "object";
};

const LABELS: Array<{ label: string; kind: AiPoint["kind"] }> = [
  { label: "Person seated", kind: "person" },
  { label: "Table occupied", kind: "table" },
  { label: "Queue forming", kind: "queue" },
  { label: "Staff walking", kind: "person" },
  { label: "Empty table", kind: "table" },
  { label: "Spill risk", kind: "anomaly" },
  { label: "Counter activity", kind: "object" },
];

function clamp(n: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, n));
}

/** Deterministic-ish AI points from camera id + time bucket (edge-inference stand-in). */
export function generateAiPoints(cameraId: string, count = 4): AiPoint[] {
  const bucket = Math.floor(Date.now() / 4000);
  const seed = hash(`${cameraId}:${bucket}`);
  const n = 2 + (seed % Math.max(1, count));
  const points: AiPoint[] = [];
  for (let i = 0; i < n; i++) {
    const s = hash(`${cameraId}:${bucket}:${i}`);
    const meta = LABELS[s % LABELS.length]!;
    const w = 0.12 + ((s >> 3) % 20) / 100;
    const h = 0.14 + ((s >> 7) % 18) / 100;
    const x = clamp(((s >> 11) % 80) / 100);
    const y = clamp(((s >> 17) % 70) / 100);
    points.push({
      id: `det_${cameraId.slice(0, 8)}_${bucket}_${i}`,
      label: meta.label,
      kind: meta.kind,
      confidence: clamp(0.62 + ((s >> 5) % 35) / 100, 0.55, 0.98),
      x: clamp(x, 0, 1 - w),
      y: clamp(y, 0, 1 - h),
      w,
      h,
    });
  }
  return points;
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

function hash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
