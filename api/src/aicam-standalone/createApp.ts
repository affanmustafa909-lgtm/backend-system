/**
 * AI Camera Monitoring control-plane API.
 * Co-hosted on the same backend-system process at `/aicam`.
 * Separate JWT + JSON DB from ERP Nest modules; frontend is Universal `apps/ai-camera-web`.
 */
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import bcrypt from "bcryptjs";
import express, { Router, type Request, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import { brandAdapters, listBrandAdapters } from "./adapters/brands";
import {
  DEMO_BROWSER_FEED,
  classifyStream,
  generateAiPoints,
  resolveAiScene,
} from "./aiDetections";
import { JsonStore } from "./db";
import type { Camera, EdgeDevice, Integration, JwtPayload, User } from "./types";

const CAMERA_BRANDS = ["generic", "onvif", "rtsp", "hikvision", "dahua", "axis"] as const;
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(6) });
const registerOrgSchema = z.object({
  organizationName: z.string().min(2).max(200),
  countryCode: z.string().min(2).max(8).default("PK"),
  adminName: z.string().min(1).max(120),
  adminEmail: z.string().email(),
  adminPassword: z.string().min(8).max(128),
  branchName: z.string().min(1).max(120).default("Main"),
});
const cameraInputSchema = z.object({
  branchId: z.string().uuid().optional().nullable(),
  name: z.string().min(1).max(120),
  brand: z.enum(CAMERA_BRANDS).default("generic"),
  protocol: z.enum(["onvif", "rtsp", "vendor_api", "manual"]).default("rtsp"),
  streamUrl: z.string().max(2000).optional().nullable(),
  host: z.string().max(255).optional().nullable(),
  port: z.number().int().min(1).max(65535).optional().nullable(),
  username: z.string().max(120).optional().nullable(),
  password: z.string().max(120).optional().nullable(),
  enabled: z.boolean().default(true),
  tags: z.array(z.string()).default([]),
  metadata: z.record(z.unknown()).default({}),
  /** Optional browser-playable HLS/MP4/MJPEG URL when RTSP can't play in the web UI. */
  previewUrl: z.string().max(2000).optional().nullable(),
});
const deviceInputSchema = z.object({
  branchId: z.string().uuid().optional().nullable(),
  name: z.string().min(1).max(120),
  hostname: z.string().max(255).optional().nullable(),
  localIp: z.string().max(64).optional().nullable(),
  version: z.string().max(64).optional().nullable(),
  capabilities: z.array(z.string()).default(["inference", "rtsp"]),
});
const integrationInputSchema = z.object({
  name: z.string().min(1).max(120),
  kind: z.enum(["zivra", "rest_erp", "webhook", "custom"]).default("zivra"),
  baseUrl: z.string().url().optional().nullable(),
  webhookUrl: z.string().url().optional().nullable(),
  enabled: z.boolean().default(true),
  config: z.record(z.unknown()).default({}),
});
const integrationEventSchema = z.object({
  type: z.string().min(1).max(120),
  tableRef: z.string().max(64).optional().nullable(),
  cameraId: z.string().uuid().optional().nullable(),
  branchCode: z.string().max(64).optional().nullable(),
  payload: z.record(z.unknown()).default({}),
  occurredAt: z.string().datetime().optional(),
});

/** Omit Express `user` (Passport User) so our JWT payload does not conflict. */
type AuthedRequest = Omit<Request, "user"> & {
  user?: JwtPayload;
  integration?: Integration;
};

function b64url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function signAccessToken(user: User, secret: string): string {
  const payload: JwtPayload & { exp: number } = {
    sub: user.id,
    organizationId: user.organizationId,
    email: user.email,
    role: user.role,
    name: user.name,
    exp: Date.now() + 12 * 60 * 60 * 1000,
  };
  const body = b64url(JSON.stringify(payload));
  const sig = b64url(createHmac("sha256", secret).update(body).digest());
  return `${body}.${sig}`;
}

function verifyAccessToken(token: string, secret: string): JwtPayload {
  const [body, sig] = token.split(".");
  if (!body || !sig) throw new Error("bad token");
  const expect = b64url(createHmac("sha256", secret).update(body).digest());
  if (expect !== sig) throw new Error("bad signature");
  const padded = body.replace(/-/g, "+").replace(/_/g, "/");
  const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  const json = JSON.parse(Buffer.from(padded + pad, "base64").toString("utf8")) as JwtPayload & {
    exp: number;
  };
  if (json.exp < Date.now()) throw new Error("expired");
  return json;
}

export function createAicamApp(): Router {
  const secret = process.env.AICAM_JWT_SECRET?.trim() || process.env.JWT_ACCESS_SECRET?.trim() || "aicam-dev-secret";
  const dataDir = resolve(process.env.AICAM_DATA_DIR ?? resolve(process.cwd(), "data", "aicam"));
  const uploadDir = join(dataDir, "uploads");
  mkdirSync(uploadDir, { recursive: true });
  const store = new JsonStore(dataDir);
  const router = Router();
  const TEMP_VIDEO_TTL_MS = 24 * 60 * 60 * 1000;
  const tempUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 80 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
      const ok =
        file.mimetype.startsWith("video/") ||
        /\.(mp4|webm|mov|m4v|ogg)$/i.test(file.originalname);
      if (!ok) {
        cb(new Error("Only video files are allowed"));
        return;
      }
      cb(null, true);
    },
  });

  function purgeExpiredTempVideos() {
    const now = Date.now();
    for (const name of readdirSync(uploadDir)) {
      if (!name.startsWith("temp_")) continue;
      const full = join(uploadDir, name);
      try {
        const stamp = Number(name.split("_")[1] || 0);
        if (stamp && now - stamp > TEMP_VIDEO_TTL_MS) unlinkSync(full);
      } catch {
        // ignore cleanup errors
      }
    }
  }

  // Explicit CORS for browser calls from the Vercel embed (and direct Railway testing).
  router.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Credentials", "true");
    } else {
      res.setHeader("Access-Control-Allow-Origin", "*");
    }
    res.setHeader("Access-Control-Allow-Methods", "GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      req.headers["access-control-request-headers"] || "Authorization, Content-Type, Accept, Origin",
    );
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  const nowIso = () => new Date().toISOString();
  const publicUser = (u: User) => ({
    id: u.id,
    organizationId: u.organizationId,
    name: u.name,
    email: u.email,
    role: u.role,
    branchScope: u.branchScope,
    active: u.active,
    createdAt: u.createdAt,
  });
  const publicCamera = (c: Camera) => {
    const { passwordEnc: _p, ...rest } = c;
    return { ...rest, hasPassword: Boolean(_p) };
  };
  const canManage = (role: User["role"]) => role === "owner" || role === "admin";
  const canOperate = (role: User["role"]) => canManage(role) || role === "operator";
  const hashApiKey = (raw: string) => createHash("sha256").update(raw).digest("hex");
  const generateApiKey = () => {
    const raw = `aicam_${randomBytes(24).toString("hex")}`;
    return { raw, hash: hashApiKey(raw), prefix: raw.slice(0, 14) };
  };
  const obfuscateSecret = (plain: string) => Buffer.from(plain, "utf8").toString("base64");

  /** Ephemeral Railway disk can wipe JsonStore while JWTs remain valid — restore org/branch/user. */
  function ensureWorkspaceFromJwt(jwt: JwtPayload): { branchId: string } {
    const createdAt = nowIso();
    let branchId = "";
    store.update((db) => {
      if (!db.organizations.some((o) => o.id === jwt.organizationId)) {
        db.organizations.push({
          id: jwt.organizationId,
          name: `${jwt.name || "AI Cam"} Org`,
          countryCode: "PK",
          createdAt,
        });
      }
      let branch = db.branches.find((b) => b.organizationId === jwt.organizationId);
      if (!branch) {
        branch = {
          id: randomUUID(),
          organizationId: jwt.organizationId,
          code: "MAIN",
          name: "Main",
          createdAt,
        };
        db.branches.push(branch);
      }
      branchId = branch.id;
      if (!db.users.some((u) => u.id === jwt.sub)) {
        const email = jwt.email.trim().toLowerCase();
        if (!db.users.some((u) => u.email === email)) {
          db.users.push({
            id: jwt.sub,
            organizationId: jwt.organizationId,
            name: jwt.name || "Admin",
            email,
            passwordHash: "", // restored shell — password login needs re-register if wiped
            role: jwt.role,
            branchScope: "all",
            active: true,
            createdAt,
          });
        }
      }
    });
    return { branchId };
  }

  function resolveBranchId(orgId: string, requested?: string | null): string {
    const branches = store.snapshot.branches.filter((b) => b.organizationId === orgId);
    if (requested && branches.some((b) => b.id === requested)) return requested;
    if (branches[0]) return branches[0].id;
    // Should not happen after ensureWorkspaceFromJwt, but create one if needed.
    const createdAt = nowIso();
    const id = randomUUID();
    store.update((db) => {
      db.branches.push({
        id,
        organizationId: orgId,
        code: "MAIN",
        name: "Main",
        createdAt,
      });
    });
    return id;
  }

  const requireAuth: RequestHandler = (req, res, next) => {
    const areq = req as AuthedRequest;
    const header = areq.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) {
      res.status(401).json({ message: "Missing bearer token" });
      return;
    }
    try {
      areq.user = verifyAccessToken(token, secret);
      ensureWorkspaceFromJwt(areq.user);
      next();
    } catch {
      res.status(401).json({ message: "Invalid or expired token" });
    }
  };

  const requireApiKey: RequestHandler = (req, res, next) => {
    const areq = req as AuthedRequest;
    const header = areq.headers.authorization ?? "";
    const raw = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!raw.startsWith("aicam_")) {
      res.status(401).json({ message: "Integration API key required" });
      return;
    }
    const integration = store.snapshot.integrations.find(
      (i) => i.apiKeyHash === hashApiKey(raw) && i.enabled,
    );
    if (!integration) {
      res.status(401).json({ message: "Invalid API key" });
      return;
    }
    areq.integration = integration;
    next();
  };

  function requireRole(check: (role: User["role"]) => boolean): RequestHandler {
    return (req, res, next) => {
      const areq = req as AuthedRequest;
      if (!areq.user || !check(areq.user.role)) {
        res.status(403).json({ message: "Insufficient permissions" });
        return;
      }
      next();
    };
  }

  const auth = (req: Request): AuthedRequest => req as AuthedRequest;

  router.post(
    "/v1/uploads/temp-video",
    requireAuth,
    (req, res, next) => {
      tempUpload.single("video")(req, res, (err: unknown) => {
        if (err) {
          res.status(400).json({ message: err instanceof Error ? err.message : "Upload failed" });
          return;
        }
        next();
      });
    },
    (req, res) => {
      purgeExpiredTempVideos();
      const file = (req as Request & { file?: Express.Multer.File }).file;
      if (!file?.buffer?.length) {
        res.status(400).json({ message: "Choose a video file to upload" });
        return;
      }
      const ext = extname(file.originalname || "").toLowerCase() || ".mp4";
      const safeExt = [".mp4", ".webm", ".mov", ".m4v", ".ogg"].includes(ext) ? ext : ".mp4";
      const filename = `temp_${Date.now()}_${randomUUID().slice(0, 8)}${safeExt}`;
      writeFileSync(join(uploadDir, filename), file.buffer);
      const previewUrl = `/uploads/${filename}`;
      res.status(201).json({
        previewUrl,
        filename,
        bytes: file.size,
        contentType: file.mimetype,
        temporary: true,
        expiresInHours: 24,
        note: "Temporary preview video — use as Browser preview URL. Cleared after ~24h or Railway disk reset.",
      });
    },
  );

  router.get("/health", (_req, res) => {
    res.json({ ok: true, service: "ai-camera-monitoring-api", mount: "/aicam", time: nowIso() });
  });

  // Temporary uploaded preview videos (served under /aicam/uploads/…).
  router.use("/uploads", express.static(uploadDir, { fallthrough: false, maxAge: "1h" }));

  router.get("/v1/meta/brands", (_req, res) => {
    res.json({ brands: listBrandAdapters() });
  });

  router.post("/v1/auth/register", async (req, res) => {
    const parsed = registerOrgSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.flatten() });
    const input = parsed.data;
    const email = input.adminEmail.trim().toLowerCase();
    if (store.snapshot.users.some((u) => u.email === email)) {
      return res.status(409).json({ message: "Email already registered" });
    }
    const orgId = randomUUID();
    const branchId = randomUUID();
    const userId = randomUUID();
    const createdAt = nowIso();
    const passwordHash = await bcrypt.hash(input.adminPassword, 10);
    store.update((db) => {
      db.organizations.push({
        id: orgId,
        name: input.organizationName.trim(),
        countryCode: input.countryCode.toUpperCase(),
        createdAt,
      });
      db.branches.push({
        id: branchId,
        organizationId: orgId,
        code: "MAIN",
        name: input.branchName.trim(),
        createdAt,
      });
      db.users.push({
        id: userId,
        organizationId: orgId,
        name: input.adminName.trim(),
        email,
        passwordHash,
        role: "owner",
        branchScope: "all",
        active: true,
        createdAt,
      });
    });
    const user = store.snapshot.users.find((u) => u.id === userId)!;
    res.status(201).json({
      accessToken: signAccessToken(user, secret),
      user: publicUser(user),
      organization: store.snapshot.organizations.find((o) => o.id === orgId),
      branches: store.snapshot.branches.filter((b) => b.organizationId === orgId),
    });
  });

  router.post("/v1/auth/login", async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid credentials payload" });
    const email = parsed.data.email.trim().toLowerCase();
    const user = store.snapshot.users.find((u) => u.email === email && u.active);
    if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
      return res.status(401).json({ message: "Invalid email or password" });
    }
    res.json({
      accessToken: signAccessToken(user, secret),
      user: publicUser(user),
      organization: store.snapshot.organizations.find((o) => o.id === user.organizationId),
      branches: store.snapshot.branches.filter((b) => b.organizationId === user.organizationId),
    });
  });

  router.get("/v1/auth/me", requireAuth, (req, res) => {
    const jwt = auth(req).user!;
    ensureWorkspaceFromJwt(jwt);
    let user = store.snapshot.users.find((u) => u.id === jwt.sub);
    if (!user) user = store.snapshot.users.find((u) => u.email === jwt.email.trim().toLowerCase());
    if (!user) return res.status(401).json({ message: "User not found — sign in again" });
    res.json({
      user: publicUser(user),
      organization: store.snapshot.organizations.find((o) => o.id === user!.organizationId),
      branches: store.snapshot.branches.filter((b) => b.organizationId === user!.organizationId),
    });
  });

  router.get("/v1/dashboard", requireAuth, (req, res) => {
    const orgId = auth(req).user!.organizationId;
    const cameras = store.snapshot.cameras.filter((c) => c.organizationId === orgId);
    const devices = store.snapshot.devices.filter((d) => d.organizationId === orgId);
    const integrations = store.snapshot.integrations.filter((i) => i.organizationId === orgId);
    const events = store.snapshot.events
      .filter((e) => e.organizationId === orgId)
      .slice(-20)
      .reverse();
    res.json({
      stats: {
        cameras: cameras.length,
        camerasOnline: cameras.filter((c) => c.status === "online").length,
        devices: devices.length,
        devicesOnline: devices.filter((d) => d.status === "online").length,
        integrations: integrations.filter((i) => i.enabled).length,
        events24h: store.snapshot.events.filter(
          (e) =>
            e.organizationId === orgId &&
            Date.now() - new Date(e.createdAt).getTime() < 86_400_000,
        ).length,
      },
      recentEvents: events,
      brands: listBrandAdapters(),
    });
  });

  router.get("/v1/branches", requireAuth, (req, res) => {
    res.json({
      branches: store.snapshot.branches.filter((b) => b.organizationId === auth(req).user!.organizationId),
    });
  });

  router.get("/v1/cameras", requireAuth, (req, res) => {
    const orgId = auth(req).user!.organizationId;
    const branchId = typeof req.query.branchId === "string" ? req.query.branchId : null;
    let cameras = store.snapshot.cameras.filter((c) => c.organizationId === orgId);
    if (branchId) cameras = cameras.filter((c) => c.branchId === branchId);
    res.json({ cameras: cameras.map(publicCamera) });
  });

  router.post("/v1/cameras", requireAuth, requireRole(canOperate), async (req, res) => {
    const parsed = cameraInputSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.flatten() });
    const jwt = auth(req).user!;
    ensureWorkspaceFromJwt(jwt);
    const orgId = jwt.organizationId;
    const branchId = resolveBranchId(orgId, parsed.data.branchId);
    const branch = store.snapshot.branches.find((b) => b.id === branchId && b.organizationId === orgId);
    if (!branch) return res.status(400).json({ message: "Could not resolve a branch for this organization" });
    const adapter = brandAdapters[parsed.data.brand];
    const probe = await adapter.probe({
      host: parsed.data.host,
      port: parsed.data.port,
      streamUrl: parsed.data.streamUrl,
    });
    const camera: Camera = {
      id: randomUUID(),
      organizationId: orgId,
      branchId: branch.id,
      name: parsed.data.name,
      brand: parsed.data.brand,
      protocol: parsed.data.protocol,
      streamUrl: parsed.data.streamUrl ?? null,
      host: parsed.data.host ?? null,
      port: parsed.data.port ?? null,
      username: parsed.data.username ?? null,
      passwordEnc: parsed.data.password ? obfuscateSecret(parsed.data.password) : null,
      enabled: parsed.data.enabled,
      status: probe.ok ? "online" : "unknown",
      tags: parsed.data.tags,
      metadata: {
        ...parsed.data.metadata,
        lastProbe: probe,
        ...(parsed.data.previewUrl ? { previewUrl: parsed.data.previewUrl } : {}),
      },
      lastSeenAt: probe.ok ? nowIso() : null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    store.update((db) => {
      db.cameras.push(camera);
    });
    res.status(201).json({ camera: publicCamera(camera), probe });
  });

  function findOrgCamera(req: Request, orgId: string): Camera | undefined {
    return store.snapshot.cameras.find(
      (c) => c.id === String(req.params.id) && c.organizationId === orgId,
    );
  }

  function livePayload(camera: Camera) {
    const previewMeta =
      typeof camera.metadata?.previewUrl === "string" ? camera.metadata.previewUrl : null;
    const classified = classifyStream(previewMeta || camera.streamUrl);
    const usesDemo = classified.mode === "rtsp" || classified.mode === "none";
    const playUrl = usesDemo ? DEMO_BROWSER_FEED : classified.playUrl;
    const scene = resolveAiScene(playUrl);
    const aiPoints = camera.enabled ? generateAiPoints(camera.id, 4, scene) : [];
    return {
      camera: publicCamera(camera),
      playback: {
        mode: usesDemo ? ("demo" as const) : classified.mode,
        playUrl,
        sourceUrl: camera.streamUrl,
        scene,
        note:
          scene === "cafe_couple"
            ? "Café table scene: 2 people + 1 occupied table (calibrated boxes)."
            : "Dining floor scene: table occupancy points.",
      },
      aiPoints,
      generatedAt: nowIso(),
    };
  }

  router.get("/v1/cameras/:id/live", requireAuth, (req, res) => {
    const orgId = auth(req).user!.organizationId;
    const camera = findOrgCamera(req, orgId);
    if (!camera) return res.status(404).json({ message: "Camera not found" });
    res.json(livePayload(camera));
  });

  router.get("/v1/cameras/:id/ai-points", requireAuth, (req, res) => {
    const orgId = auth(req).user!.organizationId;
    const camera = findOrgCamera(req, orgId);
    if (!camera) return res.status(404).json({ message: "Camera not found" });
    const previewMeta =
      typeof camera.metadata?.previewUrl === "string" ? camera.metadata.previewUrl : null;
    const classified = classifyStream(previewMeta || camera.streamUrl);
    const playUrl =
      classified.mode === "rtsp" || classified.mode === "none" ? DEMO_BROWSER_FEED : classified.playUrl;
    const scene = resolveAiScene(playUrl);
    res.json({
      cameraId: camera.id,
      scene,
      aiPoints: camera.enabled ? generateAiPoints(camera.id, 4, scene) : [],
      generatedAt: nowIso(),
    });
  });

  router.post("/v1/cameras/:id/ai-scan", requireAuth, requireRole(canOperate), (req, res) => {
    const orgId = auth(req).user!.organizationId;
    const camera = findOrgCamera(req, orgId);
    if (!camera) return res.status(404).json({ message: "Camera not found" });
    const previewMeta =
      typeof camera.metadata?.previewUrl === "string" ? camera.metadata.previewUrl : null;
    const classified = classifyStream(previewMeta || camera.streamUrl);
    const playUrl =
      classified.mode === "rtsp" || classified.mode === "none" ? DEMO_BROWSER_FEED : classified.playUrl;
    const scene = resolveAiScene(playUrl);
    const aiPoints = generateAiPoints(camera.id, 4, scene);
    const branch = store.snapshot.branches.find((b) => b.id === camera.branchId);
    const event = {
      id: randomUUID(),
      organizationId: orgId,
      integrationId: null as string | null,
      type: "ai.scan",
      tableRef: aiPoints.find((p) => p.kind === "table")?.label ?? null,
      cameraId: camera.id,
      branchCode: branch?.code ?? null,
      payload: { aiPoints, cameraName: camera.name },
      occurredAt: nowIso(),
      createdAt: nowIso(),
    };
    store.update((db) => {
      const row = db.cameras.find((c) => c.id === camera.id);
      if (row) {
        row.lastSeenAt = nowIso();
        row.status = "online";
        row.updatedAt = nowIso();
        row.metadata = { ...row.metadata, lastAiScanAt: nowIso(), lastAiCount: aiPoints.length };
      }
      db.events.push(event);
    });
    res.status(201).json({ aiPoints, event, generatedAt: nowIso() });
  });

  router.patch("/v1/cameras/:id", requireAuth, requireRole(canOperate), (req, res) => {
    const orgId = auth(req).user!.organizationId;
    const camera = store.snapshot.cameras.find(
      (c) => c.id === req.params.id && c.organizationId === orgId,
    );
    if (!camera) return res.status(404).json({ message: "Camera not found" });
    const patch = req.body ?? {};
    store.update((db) => {
      const row = db.cameras.find((c) => c.id === camera.id)!;
      if (typeof patch.name === "string") row.name = patch.name;
      if (typeof patch.enabled === "boolean") row.enabled = patch.enabled;
      if (typeof patch.streamUrl === "string" || patch.streamUrl === null) row.streamUrl = patch.streamUrl;
      if (typeof patch.host === "string" || patch.host === null) row.host = patch.host;
      if (typeof patch.status === "string") row.status = patch.status;
      if (typeof patch.password === "string") row.passwordEnc = obfuscateSecret(patch.password);
      if (typeof patch.previewUrl === "string" || patch.previewUrl === null) {
        row.metadata = { ...row.metadata, previewUrl: patch.previewUrl };
      }
      row.updatedAt = nowIso();
    });
    res.json({ camera: publicCamera(store.snapshot.cameras.find((c) => c.id === camera.id)!) });
  });

  router.delete("/v1/cameras/:id", requireAuth, requireRole(canManage), (req, res) => {
    const orgId = auth(req).user!.organizationId;
    store.update((db) => {
      db.cameras = db.cameras.filter((c) => !(c.id === req.params.id && c.organizationId === orgId));
    });
    res.status(204).end();
  });

  router.get("/v1/devices", requireAuth, (req, res) => {
    res.json({
      devices: store.snapshot.devices.filter((d) => d.organizationId === auth(req).user!.organizationId),
    });
  });

  router.post("/v1/devices", requireAuth, requireRole(canManage), (req, res) => {
    const parsed = deviceInputSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.flatten() });
    const jwt = auth(req).user!;
    ensureWorkspaceFromJwt(jwt);
    const orgId = jwt.organizationId;
    const branchId = resolveBranchId(orgId, parsed.data.branchId);
    const branch = store.snapshot.branches.find((b) => b.id === branchId && b.organizationId === orgId);
    if (!branch) return res.status(400).json({ message: "Could not resolve a branch for this organization" });
    const device: EdgeDevice = {
      id: randomUUID(),
      organizationId: orgId,
      branchId: branch.id,
      deviceKey: `edge_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
      name: parsed.data.name,
      hostname: parsed.data.hostname ?? null,
      localIp: parsed.data.localIp ?? null,
      version: parsed.data.version ?? null,
      status: "pairing",
      capabilities: parsed.data.capabilities,
      lastHeartbeatAt: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    store.update((db) => {
      db.devices.push(device);
    });
    res.status(201).json({ device });
  });

  router.post("/v1/devices/:deviceKey/heartbeat", (req, res) => {
    const device = store.snapshot.devices.find((d) => d.deviceKey === req.params.deviceKey);
    if (!device) return res.status(404).json({ message: "Unknown device" });
    const status =
      req.body?.status === "degraded" || req.body?.status === "offline" ? req.body.status : "online";
    store.update((db) => {
      const row = db.devices.find((d) => d.id === device.id)!;
      row.status = status;
      row.lastHeartbeatAt = nowIso();
      row.updatedAt = nowIso();
      if (typeof req.body?.localIp === "string") row.localIp = req.body.localIp;
      if (typeof req.body?.version === "string") row.version = req.body.version;
    });
    res.json({ ok: true, device: store.snapshot.devices.find((d) => d.id === device.id) });
  });

  router.get("/v1/integrations", requireAuth, (req, res) => {
    res.json({
      integrations: store.snapshot.integrations
        .filter((i) => i.organizationId === auth(req).user!.organizationId)
        .map(({ apiKeyHash: _h, ...rest }) => rest),
    });
  });

  router.post("/v1/integrations", requireAuth, requireRole(canManage), (req, res) => {
    const parsed = integrationInputSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.flatten() });
    const key = generateApiKey();
    const integration: Integration = {
      id: randomUUID(),
      organizationId: auth(req).user!.organizationId,
      name: parsed.data.name,
      kind: parsed.data.kind,
      apiKeyHash: key.hash,
      apiKeyPrefix: key.prefix,
      baseUrl: parsed.data.baseUrl ?? null,
      webhookUrl: parsed.data.webhookUrl ?? null,
      enabled: parsed.data.enabled,
      config: parsed.data.config,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    store.update((db) => {
      db.integrations.push(integration);
    });
    const { apiKeyHash: _h, ...safe } = integration;
    res.status(201).json({
      integration: safe,
      apiKey: key.raw,
      note: "Store this API key now — it will not be shown again.",
    });
  });

  router.get("/v1/integrations/floor-summary", requireApiKey, (req, res) => {
    const orgId = auth(req).integration!.organizationId;
    const cameras = store.snapshot.cameras.filter((c) => c.organizationId === orgId);
    const devices = store.snapshot.devices.filter((d) => d.organizationId === orgId);
    res.json({
      organizationId: orgId,
      cameras: cameras.map((c) => ({
        id: c.id,
        name: c.name,
        brand: c.brand,
        enabled: c.enabled,
        status: c.status,
        branchId: c.branchId,
      })),
      devices: devices.map((d) => ({
        id: d.id,
        name: d.name,
        status: d.status,
        branchId: d.branchId,
        lastHeartbeatAt: d.lastHeartbeatAt,
      })),
      generatedAt: nowIso(),
    });
  });

  router.post("/v1/integrations/events", requireApiKey, (req, res) => {
    const parsed = integrationEventSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.flatten() });
    const event = {
      id: randomUUID(),
      organizationId: auth(req).integration!.organizationId,
      integrationId: auth(req).integration!.id,
      type: parsed.data.type,
      tableRef: parsed.data.tableRef ?? null,
      cameraId: parsed.data.cameraId ?? null,
      branchCode: parsed.data.branchCode ?? null,
      payload: parsed.data.payload,
      occurredAt: parsed.data.occurredAt ?? nowIso(),
      createdAt: nowIso(),
    };
    store.update((db) => {
      db.events.push(event);
      if (db.events.length > 5000) db.events = db.events.slice(-4000);
    });
    res.status(201).json({ event });
  });

  router.get("/v1/events", requireAuth, (req, res) => {
    res.json({
      events: store.snapshot.events
        .filter((e) => e.organizationId === auth(req).user!.organizationId)
        .slice(-100)
        .reverse(),
    });
  });

  return router;
}
