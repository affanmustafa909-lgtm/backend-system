export type Organization = {
  id: string;
  name: string;
  countryCode: string;
  createdAt: string;
};

export type Branch = {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  createdAt: string;
};

export type User = {
  id: string;
  organizationId: string;
  name: string;
  email: string;
  passwordHash: string;
  role: "owner" | "admin" | "operator" | "viewer";
  branchScope: "all" | string;
  active: boolean;
  createdAt: string;
};

export type Camera = {
  id: string;
  organizationId: string;
  branchId: string;
  name: string;
  brand: string;
  protocol: string;
  streamUrl: string | null;
  host: string | null;
  port: number | null;
  username: string | null;
  /** Stored encrypted-at-rest placeholder (base64 obfuscation for MVP). */
  passwordEnc: string | null;
  enabled: boolean;
  status: "online" | "offline" | "unknown";
  tags: string[];
  metadata: Record<string, unknown>;
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type EdgeDevice = {
  id: string;
  organizationId: string;
  branchId: string;
  deviceKey: string;
  name: string;
  hostname: string | null;
  localIp: string | null;
  version: string | null;
  status: "online" | "offline" | "degraded" | "pairing";
  capabilities: string[];
  lastHeartbeatAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Integration = {
  id: string;
  organizationId: string;
  name: string;
  kind: string;
  apiKeyHash: string;
  apiKeyPrefix: string;
  /** Shown once at creation only — not persisted after response. */
  baseUrl: string | null;
  webhookUrl: string | null;
  enabled: boolean;
  config: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type IntegrationEvent = {
  id: string;
  organizationId: string;
  integrationId: string | null;
  type: string;
  tableRef: string | null;
  cameraId: string | null;
  branchCode: string | null;
  payload: Record<string, unknown>;
  occurredAt: string;
  createdAt: string;
};

export type DbShape = {
  organizations: Organization[];
  branches: Branch[];
  users: User[];
  cameras: Camera[];
  devices: EdgeDevice[];
  integrations: Integration[];
  events: IntegrationEvent[];
};

export type JwtPayload = {
  sub: string;
  organizationId: string;
  email: string;
  role: User["role"];
  name: string;
};
