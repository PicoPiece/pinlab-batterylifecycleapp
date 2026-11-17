import type {
  AnalyticsResponse,
  ConfigurationResponse,
  EnergyDevice,
  EnergyEvent,
  EnergySite,
  InsightsResponse,
  InverterDetail,
  OverviewResponse,
  Period,
  PreviewResponse,
} from "./energy/types";
import type {
  AccessInfo,
  AdminPasswordResetResponse,
  Attachment,
  Battery,
  BatteryAssignment,
  BatteryPortfolioItem,
  BatteryPresenceResponse,
  DashboardSummary,
  DeviceIdentity,
  Inspection,
  InspectionSummary,
  LifecycleEvent,
  Measurement,
  Membership,
  Organization,
  OrganizationRole,
  Page,
  ProviderInfo,
  Role,
  SecurityAuditEvent,
  TelemetryHistory,
  DiagnosticEvidence,
  TelemetryLatest,
  TelemetryRange,
  User,
} from "./types";

const BASE = (import.meta.env.VITE_API_BASE_URL || "/api/v1").replace(/\/$/, "");

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}

function formatDetail(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "Đã có lỗi xảy ra";
  const detail = (payload as { detail?: unknown }).detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && "msg" in item) return String(item.msg);
        return "";
      })
      .filter(Boolean)
      .join("; ");
  }
  return "Đã có lỗi xảy ra";
}

/** Concurrent identical GETs share one network request (StrictMode, remounts,
 *  two views asking for the same site overview in the same tick). */
const inflight = new Map<string, Promise<unknown>>();

function shared<T>(key: string, run: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key);
  if (existing) return existing as Promise<T>;
  const promise = run().finally(() => { inflight.delete(key); });
  inflight.set(key, promise);
  return promise;
}

function abortError(): Error {
  return typeof DOMException !== "undefined"
    ? new DOMException("Aborted", "AbortError")
    : Object.assign(new Error("Aborted"), { name: "AbortError" });
}

/** Let a consumer stop waiting without cancelling the shared request. */
function withSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => { signal.removeEventListener("abort", onAbort); resolve(value); },
      (error) => { signal.removeEventListener("abort", onAbort); reject(error); },
    );
  });
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  const method = (init.method ?? "GET").toUpperCase();
  const url = `${BASE}${path}`;
  const send = () => fetch(url, {
    ...init,
    headers,
    credentials: "include",
  });
  const response = method === "GET" && !init.body
    ? await withSignal(shared(url, send), init.signal ?? undefined)
    : await send();

  if (!response.ok) {
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      // ignore
    }
    if (response.status === 401 && typeof window !== "undefined") {
      window.dispatchEvent(new Event("pinlab:unauthorized"));
    }
    throw new ApiError(response.status, formatDetail(payload));
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const api = {
  login: (email: string, password: string) =>
    request<User>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  logout: () => request<void>("/auth/logout", { method: "POST" }),
  me: () => request<User>("/auth/me"),
  access: () => request<AccessInfo>("/auth/access"),
  changePassword: (payload: { current_password: string; new_password: string; confirm_password: string }) =>
    request<void>("/auth/change-password", { method: "POST", body: JSON.stringify(payload) }),

  health: () => request<{ status: string; database: string; version: string }>("/health"),
  dashboard: () => request<DashboardSummary>("/dashboard"),

  listBatteries: (params: { search?: string; status?: string; page?: number; pageSize?: number }) => {
    const query = new URLSearchParams();
    if (params.search) query.set("search", params.search);
    if (params.status) query.set("status", params.status);
    query.set("page", String(params.page ?? 1));
    query.set("page_size", String(params.pageSize ?? 20));
    return request<Page<Battery>>(`/batteries?${query.toString()}`);
  },
  getBattery: (id: number) => request<Battery>(`/batteries/${id}`),
  portfolio: () => request<BatteryPortfolioItem[]>("/batteries/portfolio"),
  createBattery: (payload: Record<string, unknown>) =>
    request<Battery>("/batteries", { method: "POST", body: JSON.stringify(payload) }),
  updateBattery: (id: number, payload: Record<string, unknown>) =>
    request<Battery>(`/batteries/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  setBatteryClassification: (id: number, classification: "real" | "demo") =>
    request<Battery>(`/batteries/${id}/classification`, {
      method: "PATCH",
      body: JSON.stringify({ classification }),
    }),
  deleteBattery: (id: number) => request<void>(`/batteries/${id}`, { method: "DELETE" }),

  latestTelemetry: (batteryId: number, signal?: AbortSignal) =>
    request<TelemetryLatest>(`/batteries/${batteryId}/telemetry/latest`, { signal }),
  telemetryHistory: (batteryId: number, range: TelemetryRange, options: { includeCells?: boolean; signal?: AbortSignal } = {}) => {
    const includeCells = options.includeCells ?? true;
    return request<TelemetryHistory>(
      `/batteries/${batteryId}/telemetry/history?range=${range}&include_cells=${includeCells}`,
      { signal: options.signal },
    );
  },
  telemetryEvidence: (batteryId: number, range: TelemetryRange, signal?: AbortSignal) =>
    request<DiagnosticEvidence>(`/batteries/${batteryId}/telemetry/evidence?range=${range}`, { signal }),
  energySites: () => request<EnergySite[]>("/energy/sites"),
  energyOverview: (siteId: string, quality?: string, signal?: AbortSignal) =>
    request<OverviewResponse>(`/energy/sites/${siteId}/overview${quality ? `?quality=${quality}` : ""}`, { signal }),
  energyInsights: (siteId: string, period: "day" | "month" | "year", quality?: string, signal?: AbortSignal) =>
    request<InsightsResponse>(`/energy/sites/${siteId}/insights?period=${period}${quality ? `&quality=${quality}` : ""}`, { signal }),
  energyAnalytics: (siteId: string, period: Period, signal?: AbortSignal) =>
    request<AnalyticsResponse>(`/energy/sites/${siteId}/analytics?period=${period}`, { signal }),
  energyDevices: (signal?: AbortSignal) => request<EnergyDevice[]>("/energy/devices", { signal }),
  energyInverter: (deviceId: string, signal?: AbortSignal) =>
    request<InverterDetail>(`/energy/inverters/${deviceId}`, { signal }),
  energyEvents: (deviceId: string, signal?: AbortSignal) =>
    request<{ simulated: boolean; events: EnergyEvent[] }>(`/energy/inverters/${deviceId}/events`, { signal }),
  energyConfiguration: (deviceId: string) =>
    request<ConfigurationResponse>(`/energy/inverters/${deviceId}/configuration`),
  energyPreview: (deviceId: string, changes: Record<string, string>) =>
    request<PreviewResponse>(`/energy/inverters/${deviceId}/configuration/preview`, {
      method: "POST",
      body: JSON.stringify({ changes }),
    }),
  deviceIdentity: (batteryId: number, signal?: AbortSignal) =>
    request<DeviceIdentity>(`/batteries/${batteryId}/device-identity`, { signal }),
  setBatteryPresence: (
    batteryId: number,
    payload: { session_id: string; active: boolean },
    keepalive = false,
  ) =>
    request<BatteryPresenceResponse>(`/batteries/${batteryId}/presence`, {
      method: "POST",
      body: JSON.stringify(payload),
      keepalive,
    }),

  getMeasurements: (batteryId: number, pageSize = 100) =>
    request<Page<Measurement>>(`/batteries/${batteryId}/measurements?page_size=${pageSize}`),
  latestMeasurements: (batteryId: number) =>
    request<Record<string, Measurement | null>>(`/batteries/${batteryId}/measurements/latest`),
  createMeasurement: (batteryId: number, payload: Record<string, unknown>) =>
    request<Measurement>(`/batteries/${batteryId}/measurements`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getInspections: (batteryId: number, pageSize = 100) =>
    request<Page<Inspection>>(`/batteries/${batteryId}/inspections?page_size=${pageSize}`),
  listInspections: (page = 1, pageSize = 50) =>
    request<Page<InspectionSummary>>(`/inspections?page=${page}&page_size=${pageSize}`),
  getInspection: (id: number) => request<Inspection>(`/inspections/${id}`),
  getInspectionAttachments: (id: number) =>
    request<Attachment[]>(`/inspections/${id}/attachments`),
  createInspection: (batteryId: number, payload: Record<string, unknown>) =>
    request<Inspection>(`/batteries/${batteryId}/inspections`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getLifecycle: (batteryId: number, pageSize = 100) =>
    request<Page<LifecycleEvent>>(`/batteries/${batteryId}/lifecycle-events?page_size=${pageSize}`),
  createLifecycleEvent: (batteryId: number, payload: Record<string, unknown>) =>
    request<LifecycleEvent>(`/batteries/${batteryId}/lifecycle-events`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getAttachments: (batteryId: number) => request<Attachment[]>(`/batteries/${batteryId}/attachments`),
  uploadAttachment: (batteryId: number, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<Attachment>(`/batteries/${batteryId}/attachments`, {
      method: "POST",
      body: form,
    });
  },
  uploadInspectionAttachment: (inspectionId: number, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<Attachment>(`/inspections/${inspectionId}/attachments`, {
      method: "POST",
      body: form,
    });
  },
  downloadUrl: (attachmentId: number) => `${BASE}/attachments/${attachmentId}/download`,

  getUsers: () => request<User[]>("/users"),
  createUser: (payload: { email: string; full_name: string; role: Role; password: string }) =>
    request<User>("/users", { method: "POST", body: JSON.stringify(payload) }),
  updateUser: (userId: number, payload: { full_name?: string; role?: Role; is_active?: boolean }) =>
    request<User>(`/users/${userId}`, { method: "PATCH", body: JSON.stringify(payload) }),
  resetUserPassword: (userId: number) =>
    request<AdminPasswordResetResponse>(`/users/${userId}/reset-password`, { method: "POST" }),

  listOrganizations: () => request<Organization[]>("/organizations"),
  createOrganization: (payload: { slug: string; name: string; kind: "agency" | "pinlab" }) =>
    request<Organization>("/organizations", { method: "POST", body: JSON.stringify(payload) }),
  listMemberships: (organizationId: number) =>
    request<Membership[]>(`/organizations/${organizationId}/memberships`),
  createMembership: (organizationId: number, payload: { user_id: number; role: OrganizationRole }) =>
    request<Membership>(`/organizations/${organizationId}/memberships`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateMembership: (membershipId: number, payload: { role?: OrganizationRole; is_active?: boolean }) =>
    request<Membership>(`/organizations/memberships/${membershipId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  createOrganizationUser: (
    organizationId: number,
    payload: { email: string; full_name: string; password: string; role: OrganizationRole },
  ) =>
    request<User>(`/organizations/${organizationId}/users`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  resetOrganizationUserPassword: (organizationId: number, userId: number) =>
    request<AdminPasswordResetResponse>(`/organizations/${organizationId}/users/${userId}/reset-password`, {
      method: "POST",
    }),
  listAudit: (organizationId: number) =>
    request<SecurityAuditEvent[]>(`/organizations/${organizationId}/audit`),
  listAssignments: (batteryId: number) =>
    request<BatteryAssignment[]>(`/batteries/${batteryId}/assignments`),
  createAssignment: (batteryId: number, userId: number) =>
    request<BatteryAssignment>(`/batteries/${batteryId}/assignments`, {
      method: "POST",
      body: JSON.stringify({ user_id: userId }),
    }),
  endAssignment: (assignmentId: number) =>
    request<void>(`/assignments/${assignmentId}`, { method: "DELETE" }),

  getProviders: () => request<ProviderInfo[]>("/integrations/providers"),
};
