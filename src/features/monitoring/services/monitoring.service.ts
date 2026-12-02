import type {
  DashboardStatus,
  IncidentsResponse,
  IncidentHistoryResponse,
  MonitoringSettings,
} from "../types/monitoring.types";
import { getCachedIncidentHistory, isIncident, saveBackendIncidents } from "./incident-history.service";
import { getAppSettings } from "../../settings/services/app-settings.service";
import { getStoredMonitoringSettings, storeMonitoringSettings, validateMonitoringSettings } from "./monitoring-settings.service";

const API_PROXY_BASE = "/api/monitoring";

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(getAppSettings().requestTimeoutSeconds * 1000),
    ...init,
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} - ${response.statusText}`);
  }

  return (await response.json()) as T;
}

async function sendMonitoringSettings(input: MonitoringSettings) {
  const form = new FormData();
  form.set("telegram_alert_interval", String(input.telegram_alert_interval));
  form.set("emergency_call_interval", String(input.emergency_call_interval));
  form.set("video_save_path", input.video_save_path);
  const result = await fetchJson<{ success: boolean; settings: MonitoringSettings }>(
    `${API_PROXY_BASE}/update_settings`, { method: "POST", body: form },
  );
  if (!result || result.success !== true) throw new Error("O servidor não confirmou as alterações.");
  return validateMonitoringSettings(result.settings);
}

export const monitoringService = {
  getVideoFeedUrl(): string {
    return `${API_PROXY_BASE}/video_feed`;
  },

  async getStatusView(): Promise<DashboardStatus> {
    return fetchJson<DashboardStatus>(`${API_PROXY_BASE}/status_view`);
  },

  getCachedIncidents: getCachedIncidentHistory,

  async getIncidents(): Promise<IncidentHistoryResponse> {
    try {
      const data = await fetchJson<IncidentsResponse>(`${API_PROXY_BASE}/incidents`);
      if (!data || !Array.isArray(data.incidents) || !data.incidents.every(isIncident)) {
        throw new Error("Resposta de incidentes inválida.");
      }
      return { ...saveBackendIncidents(data.incidents), syncStatus: "online" };
    } catch {
      return { ...getCachedIncidentHistory(), syncStatus: "offline" };
    }
  },

  async getSettings() {
    const cached = getStoredMonitoringSettings();
    try {
      const settings = cached.pending
        ? await sendMonitoringSettings(cached.settings)
        : validateMonitoringSettings(await fetchJson<MonitoringSettings>(`${API_PROXY_BASE}/settings`));
      return { ...storeMonitoringSettings(settings, false), syncStatus: "online" as const };
    } catch {
      return { ...cached, syncStatus: "offline" as const };
    }
  },

  async updateSettings(input: MonitoringSettings) {
    const payload = validateMonitoringSettings(input);
    storeMonitoringSettings(payload, true);
    try {
      const settings = await sendMonitoringSettings(payload);
      return { ...storeMonitoringSettings(settings, false), success: true, syncStatus: "online" as const };
    } catch {
      return { settings: payload, pending: true, success: false, syncStatus: "offline" as const };
    }
  },
};
