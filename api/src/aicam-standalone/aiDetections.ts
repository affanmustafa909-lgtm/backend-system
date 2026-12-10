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

function clamp(n: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, n));
}

function hash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Stable dining-floor detections (not random scatter).
 * Positions stay fixed per camera so overlays do not jump every poll.
 * Only occupancy / confidence drift slowly — like a calm edge model.
 */
export function generateAiPoints(cameraId: string, _count = 4): AiPoint[] {
  const seed = hash(cameraId);
  // Slow occupancy flip (~30s), not every 4s
  const epoch = Math.floor(Date.now() / 30_000);
  const drift = hash(`${cameraId}:${epoch}`);

  const tableAOccupied = (drift & 1) === 0;
  const tableBOccupied = ((drift >> 1) & 1) === 0;
  const tableCOccupied = ((drift >> 2) & 1) === 1;
  const staffPresent = ((drift >> 3) & 1) === 1;

  const conf = (base: number, salt: number) =>
    clamp(base + ((seed ^ salt ^ drift) % 9) / 100, 0.72, 0.97);

  const points: AiPoint[] = [];

  // Table A (left) — people seated at table
  points.push({
    id: `${cameraId.slice(0, 8)}_table_a`,
    label: tableAOccupied ? "Table 1 · occupied" : "Table 1 · empty",
    kind: "table",
    confidence: conf(0.9, 11),
    x: 0.06,
    y: 0.48,
    w: 0.28,
    h: 0.38,
  });
  if (tableAOccupied) {
    points.push({
      id: `${cameraId.slice(0, 8)}_person_a1`,
      label: "Person at table",
      kind: "person",
      confidence: conf(0.88, 21),
      x: 0.09,
      y: 0.36,
      w: 0.11,
      h: 0.28,
    });
    points.push({
      id: `${cameraId.slice(0, 8)}_person_a2`,
      label: "Person at table",
      kind: "person",
      confidence: conf(0.86, 31),
      x: 0.2,
      y: 0.38,
      w: 0.11,
      h: 0.26,
    });
  }

  // Table B (center) — main dining focus
  points.push({
    id: `${cameraId.slice(0, 8)}_table_b`,
    label: tableBOccupied ? "Table 2 · occupied" : "Table 2 · empty",
    kind: "table",
    confidence: conf(0.92, 41),
    x: 0.38,
    y: 0.46,
    w: 0.28,
    h: 0.4,
  });
  if (tableBOccupied) {
    points.push({
      id: `${cameraId.slice(0, 8)}_person_b1`,
      label: "Person seated",
      kind: "person",
      confidence: conf(0.91, 51),
      x: 0.42,
      y: 0.32,
      w: 0.12,
      h: 0.3,
    });
    points.push({
      id: `${cameraId.slice(0, 8)}_person_b2`,
      label: "Person seated",
      kind: "person",
      confidence: conf(0.89, 61),
      x: 0.54,
      y: 0.34,
      w: 0.11,
      h: 0.28,
    });
  }

  // Table C (right)
  points.push({
    id: `${cameraId.slice(0, 8)}_table_c`,
    label: tableCOccupied ? "Table 3 · occupied" : "Table 3 · empty",
    kind: "table",
    confidence: conf(0.87, 71),
    x: 0.7,
    y: 0.5,
    w: 0.24,
    h: 0.34,
  });
  if (tableCOccupied) {
    points.push({
      id: `${cameraId.slice(0, 8)}_person_c1`,
      label: "Person at table",
      kind: "person",
      confidence: conf(0.84, 81),
      x: 0.76,
      y: 0.4,
      w: 0.12,
      h: 0.26,
    });
  }

  if (staffPresent) {
    points.push({
      id: `${cameraId.slice(0, 8)}_staff`,
      label: "Staff on floor",
      kind: "person",
      confidence: conf(0.8, 91),
      x: 0.3,
      y: 0.18,
      w: 0.09,
      h: 0.22,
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
