import "reflect-metadata";
import { createServer } from "node:http";
import { join } from "node:path";
import { NestFactory } from "@nestjs/core";
import { ExpressAdapter, NestExpressApplication } from "@nestjs/platform-express";
import compression from "compression";
import express from "express";
import { AppModule } from "./app.module";
import { createAicamApp } from "./aicam-standalone/createApp";
import { ZodExceptionFilter } from "./common/zod-exception.filter";
import { createRequestConcurrencyMiddleware } from "./load/requestConcurrency";

const compressionMiddleware =
  (compression as unknown as { default?: typeof compression }).default ?? compression;

function desktopCorsPatterns(): RegExp[] {
  return [
    /^https?:\/\/localhost(:\d+)?$/,
    /^https?:\/\/127\.0\.0\.1(:\d+)?$/,
    /^tauri:\/\/.+/,
    /^https?:\/\/tauri\.localhost(:\d+)?$/,
  ];
}

function hostedWebCorsPatterns(): RegExp[] {
  return [
    /^https:\/\/taqreeb-web(?:-[a-z0-9-]+)?\.vercel\.app$/i,
    /^https:\/\/mobizone-web(?:-[a-z0-9-]+)?\.vercel\.app$/i,
    /^https:\/\/universal-web(?:-[a-z0-9-]+)?\.vercel\.app$/i,
    /^https:\/\/universal-application-system(?:-[a-z0-9-]+)?\.vercel\.app$/i,
  ];
}

function normalizeCorsOrigin(entry: string): string {
  // Browsers send Origin without a trailing slash; env values often include one.
  return entry.trim().replace(/\/+$/, "");
}

function parseCorsEntry(entry: string): string | RegExp {
  const normalized = normalizeCorsOrigin(entry);
  if (!normalized.includes("*")) return normalized;
  const escaped = normalized.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`, "i");
}

function parseCorsOrigins(): true | (string | RegExp)[] {
  const raw = process.env.CORS_ORIGINS?.trim();
  const builtIn = [...desktopCorsPatterns(), ...hostedWebCorsPatterns()];
  if (!raw) {
    const isProd = process.env.NODE_ENV === "production";
    if (!isProd) return true;
    return builtIn;
  }
  if (raw === "*") return true;
  const explicit = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map(parseCorsEntry);
  // Always allow installed desktop (Tauri/localhost) and first-party Vercel web origins
  // even when CORS_ORIGINS is set on Railway (avoids blocking release .exe or web builds).
  return [...explicit, ...builtIn];
}

/** Apply CORS early so preflight works before Nest is ready (and when Nest fails). */
function applyEarlyCors(expressApp: express.Express): void {
  const allowed = parseCorsOrigins();
  expressApp.use((req, res, next) => {
    const origin = req.headers.origin;
    let ok = false;
    if (allowed === true) {
      ok = true;
      if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
      else res.setHeader("Access-Control-Allow-Origin", "*");
    } else if (origin) {
      ok = allowed.some((entry) =>
        typeof entry === "string" ? entry === origin : entry.test(origin),
      );
      if (ok) res.setHeader("Access-Control-Allow-Origin", origin);
    }
    if (ok) {
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader(
        "Access-Control-Allow-Headers",
        req.headers["access-control-request-headers"] ||
          "Authorization, Content-Type, Accept, Origin",
      );
      res.setHeader("Access-Control-Allow-Methods", "GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS");
      res.setHeader("Vary", "Origin");
    }
    if (req.method === "OPTIONS") {
      res.status(ok ? 204 : 403).end();
      return;
    }
    next();
  });
}

function listenFallbackHealth(host: string, port: number): void {
  const server = createServer((req, res) => {
    const path = req.url?.split("?")[0] ?? "";
    if (path === "/health" || path.startsWith("/health/")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "ok", mode: "fallback", ts: new Date().toISOString() }));
      return;
    }
    res.writeHead(503, { "content-type": "application/json" });
    res.end(JSON.stringify({ status: "starting" }));
  });
  server.listen(port, host, () => {
    console.error(`[api] Fallback /health listening on http://${host}:${port} after Nest bootstrap failure`);
  });
}

async function bootstrap(): Promise<void> {
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? "0.0.0.0";
  console.log(`[api] Bootstrapping on ${host}:${port} (NODE_ENV=${process.env.NODE_ENV ?? "development"})`);

  /**
   * Bind `/health` BEFORE NestFactory.create.
   * Railway healthchecks `$PORT/health` immediately; Nest module init can take
   * a long time (or hang). A separate proxy left Nest unreachable (`nest:false`)
   * and the app showed Offline even though the user was online.
   */
  const expressApp = express();
  let nestReady = false;
  let nestError: string | null = null;
  // Distinct from the old public-proxy deploy (`nest:false` forever, no `boot` field).
  const BOOT_MARK = "early-express-v2";

  applyEarlyCors(expressApp);

  // Parse JSON once for the shared Express app (Nest bodyParser disabled below).
  // Mounting express.json() only under /aicam previously left Nest routes with an empty body,
  // so login always failed Zod as "Invalid email or password format".
  expressApp.use(express.json({ limit: "2mb" }));
  expressApp.use(express.urlencoded({ extended: true, limit: "2mb" }));

  expressApp.get("/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      nest: nestReady,
      boot: BOOT_MARK,
      error: nestError,
      ts: new Date().toISOString(),
    });
  });

  // Independent AI Camera product API (separate auth/DB) — available before Nest is ready.
  expressApp.use("/aicam", createAicamApp());
  console.log("[api] AI Camera Monitoring API mounted at /aicam");

  // While Nest is still loading, answer other routes with a clear 503 (same Express
  // process — never the old internal :3999 proxy that masked Nest crashes).
  expressApp.use((req, res, next) => {
    if (nestReady) return next();
    const path = req.path || "";
    if (path === "/health" || path.startsWith("/health/")) return next();
    if (path === "/aicam" || path.startsWith("/aicam/")) return next();
    res.status(503).json({
      status: "starting",
      nest: false,
      boot: BOOT_MARK,
      error: nestError,
    });
  });

  const httpServer = createServer(expressApp);
  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(port, host, () => {
      console.log(`[api] Early /health listening on http://${host}:${port} (${BOOT_MARK})`);
      resolve();
    });
  });

  try {
    console.log("[api] NestFactory.create starting…");
    const app = await NestFactory.create<NestExpressApplication>(
      AppModule,
      new ExpressAdapter(expressApp),
      { bufferLogs: true, bodyParser: false },
    );
    console.log("[api] NestFactory.create done — applying middleware…");
    app.useGlobalFilters(new ZodExceptionFilter());
    app.use(compressionMiddleware());
    app.use(createRequestConcurrencyMiddleware());
    app.enableCors({
      origin: parseCorsOrigins(),
      credentials: true,
    });
    app.useStaticAssets(join(process.cwd(), "data", "uploads"), { prefix: "/uploads/" });
    console.log("[api] app.init starting…");
    await app.init();
    nestReady = true;
    nestError = null;
    console.log(`[api] Nest ready on http://${host}:${port} (${BOOT_MARK})`);
  } catch (err) {
    nestError = err instanceof Error ? err.message : String(err);
    console.error("[api] Nest init failed after early /health bind:", err);
    // Keep early /health alive so Railway does not flap; clients see nest:false + error.
  }
}

bootstrap().catch((err) => {
  console.error("[api] Nest bootstrap failed:", err);
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? "0.0.0.0";
  // If early listen already took the port, Nest failed after /health was bound —
  // leave that process up (Railway stays "healthy") and surface the error in logs.
  // Only start a separate fallback if early listen never claimed the port.
  try {
    listenFallbackHealth(host, port);
  } catch {
    // ignore — early /health already owns $PORT
  }
});
