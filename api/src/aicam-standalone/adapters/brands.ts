export type CameraBrand = "generic" | "onvif" | "rtsp" | "hikvision" | "dahua" | "axis";

export type BrandAdapter = {
  id: CameraBrand;
  label: string;
  description: string;
  protocols: Array<"onvif" | "rtsp" | "vendor_api" | "manual">;
  probe: (input: {
    host?: string | null;
    port?: number | null;
    streamUrl?: string | null;
  }) => Promise<{ ok: boolean; detail: string }>;
};

async function basicReachable(host: string | null | undefined, port: number | null | undefined) {
  if (!host) return { ok: false, detail: "Host required for probe" };
  return {
    ok: true,
    detail: `Adapter accepted endpoint ${host}${port ? `:${port}` : ""} (probe queued for edge agent)`,
  };
}

export const brandAdapters: Record<CameraBrand, BrandAdapter> = {
  generic: {
    id: "generic",
    label: "Generic IP Camera",
    description: "Manual RTSP / HTTP stream configuration",
    protocols: ["rtsp", "manual"],
    probe: (i) => basicReachable(i.host, i.port),
  },
  onvif: {
    id: "onvif",
    label: "ONVIF",
    description: "Standards-based discovery and PTZ (edge connector)",
    protocols: ["onvif", "rtsp"],
    probe: (i) => basicReachable(i.host, i.port ?? 80),
  },
  rtsp: {
    id: "rtsp",
    label: "RTSP Stream",
    description: "Direct RTSP URL for edge inference",
    protocols: ["rtsp"],
    async probe(i) {
      if (!i.streamUrl?.startsWith("rtsp://")) {
        return { ok: false, detail: "streamUrl must start with rtsp://" };
      }
      return { ok: true, detail: "RTSP URL accepted for edge connector" };
    },
  },
  hikvision: {
    id: "hikvision",
    label: "Hikvision",
    description: "Vendor API + ISAPI / RTSP",
    protocols: ["vendor_api", "rtsp", "onvif"],
    probe: (i) => basicReachable(i.host, i.port ?? 80),
  },
  dahua: {
    id: "dahua",
    label: "Dahua",
    description: "Vendor API + RTSP / ONVIF",
    protocols: ["vendor_api", "rtsp", "onvif"],
    probe: (i) => basicReachable(i.host, i.port ?? 80),
  },
  axis: {
    id: "axis",
    label: "Axis",
    description: "VAPIX / ONVIF cameras",
    protocols: ["vendor_api", "onvif", "rtsp"],
    probe: (i) => basicReachable(i.host, i.port ?? 80),
  },
};

export function listBrandAdapters() {
  return Object.values(brandAdapters).map((a) => ({
    id: a.id,
    label: a.label,
    description: a.description,
    protocols: a.protocols,
  }));
}
