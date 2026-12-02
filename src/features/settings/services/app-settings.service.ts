export type ReportPeriod = "7" | "30" | "90" | "all";

export type AppSettings = {
  pageSize: 10 | 20 | 50;
  reportPeriod: ReportPeriod;
  autoRefresh: boolean;
  incidentRefreshSeconds: number;
  statusRefreshSeconds: number;
  requestTimeoutSeconds: number;
};

export const APP_SETTINGS_KEY = "skynet-vision:app-settings:v1";
export const DEFAULT_APP_SETTINGS: AppSettings = {
  pageSize: 10,
  reportPeriod: "30",
  autoRefresh: true,
  incidentRefreshSeconds: 15,
  statusRefreshSeconds: 1.5,
  requestTimeoutSeconds: 10,
};

let snapshot = DEFAULT_APP_SETTINGS;
let previousRaw: string | null | undefined;
const listeners = new Set<() => void>();

function inRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

export function validateAppSettings(value: unknown): AppSettings {
  if (typeof value !== "object" || value === null) throw new Error("Preferências inválidas.");
  const settings = value as Partial<AppSettings>;
  if (![10, 20, 50].includes(settings.pageSize ?? 0)
    || !["7", "30", "90", "all"].includes(settings.reportPeriod ?? "")
    || typeof settings.autoRefresh !== "boolean"
    || !inRange(settings.incidentRefreshSeconds, 5, 300)
    || !inRange(settings.statusRefreshSeconds, 1, 60)
    || !inRange(settings.requestTimeoutSeconds, 3, 60)) {
    throw new Error("Revise os valores das preferências e os limites de cada campo.");
  }
  return {
    pageSize: settings.pageSize as AppSettings["pageSize"],
    reportPeriod: settings.reportPeriod as ReportPeriod,
    autoRefresh: settings.autoRefresh,
    incidentRefreshSeconds: settings.incidentRefreshSeconds,
    statusRefreshSeconds: settings.statusRefreshSeconds,
    requestTimeoutSeconds: settings.requestTimeoutSeconds,
  };
}

export function getAppSettings(): AppSettings {
  if (typeof window === "undefined") return DEFAULT_APP_SETTINGS;
  try {
    const raw = window.localStorage.getItem(APP_SETTINGS_KEY);
    if (raw !== previousRaw) {
      previousRaw = raw;
      snapshot = raw ? validateAppSettings({ ...DEFAULT_APP_SETTINGS, ...JSON.parse(raw) }) : DEFAULT_APP_SETTINGS;
    }
  } catch {
    snapshot = DEFAULT_APP_SETTINGS;
  }
  return snapshot;
}

export function saveAppSettings(input: AppSettings) {
  const settings = validateAppSettings(input);
  const raw = JSON.stringify(settings);
  window.localStorage.setItem(APP_SETTINGS_KEY, raw);
  previousRaw = raw;
  snapshot = settings;
  listeners.forEach((listener) => listener());
  return settings;
}

export function subscribeToAppSettings(listener: () => void) {
  listeners.add(listener);
  function handleStorage(event: StorageEvent) {
    if (event.key === APP_SETTINGS_KEY || event.key === null) listener();
  }
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}
