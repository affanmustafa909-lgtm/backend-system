import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { DbShape } from "./types";

const emptyDb = (): DbShape => ({
  organizations: [],
  branches: [],
  users: [],
  cameras: [],
  devices: [],
  integrations: [],
  events: [],
});

export function getAicamDataDir(): string {
  return resolve(process.env.AICAM_DATA_DIR ?? resolve(process.cwd(), "data", "aicam"));
}

export class JsonStore {
  private path: string;
  private data: DbShape;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.path = join(dataDir, "aicam-db.json");
    this.data = this.load();
  }

  private load(): DbShape {
    if (!existsSync(this.path)) {
      const db = emptyDb();
      this.persist(db);
      return db;
    }
    try {
      const raw = JSON.parse(readFileSync(this.path, "utf8")) as Partial<DbShape>;
      return {
        ...emptyDb(),
        ...raw,
        organizations: raw.organizations ?? [],
        branches: raw.branches ?? [],
        users: raw.users ?? [],
        cameras: raw.cameras ?? [],
        devices: raw.devices ?? [],
        integrations: raw.integrations ?? [],
        events: raw.events ?? [],
      };
    } catch {
      return emptyDb();
    }
  }

  private persist(db: DbShape): void {
    const tmp = `${this.path}.tmp`;
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(tmp, JSON.stringify(db, null, 2), "utf8");
    renameSync(tmp, this.path);
  }

  /** Re-read disk (safe if another writer touched the file). */
  reload(): void {
    this.data = this.load();
  }

  get snapshot(): DbShape {
    return this.data;
  }

  update(mutator: (db: DbShape) => void): DbShape {
    mutator(this.data);
    this.persist(this.data);
    return this.data;
  }
}

let singleton: JsonStore | null = null;

/** Shared store for Express `/aicam` and Nest Super Admin provisioning (same process). */
export function getAicamStore(): JsonStore {
  if (!singleton) singleton = new JsonStore(getAicamDataDir());
  return singleton;
}
