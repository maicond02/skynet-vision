import type { MonitoringSettings } from "../types/monitoring.types";

export const MONITORING_SETTINGS_KEY = "skynet-vision:monitoring-settings:v1";
export const DEFAULT_MONITORING_SETTINGS: MonitoringSettings = {
  video_save_path: "output",
  telegram_alert_interval: 10,
  emergency_call_interval: 30,
};

export type StoredMonitoringSettings = { settings: MonitoringSettings; pending: boolean };
let memory: StoredMonitoringSettings = { settings: DEFAULT_MONITORING_SETTINGS, pending: false };
let previousRaw: string | null | undefined;

export function validateMonitoringSettings(value: unknown): MonitoringSettings {
  if (typeof value !== "object" || value === null) throw new Error("Configurações de monitoramento inválidas.");
  const settings = value as Partial<MonitoringSettings>;
  if (typeof settings.video_save_path !== "string" || !settings.video_save_path.trim()) {
    throw new Error("Informe a pasta para salvar os vídeos.");
  }
  for (const interval of [settings.telegram_alert_interval, settings.emergency_call_interval]) {
    if (typeof interval !== "number" || !Number.isInteger(interval) || interval < 1 || interval > 86400) {
      throw new Error("Os intervalos de alerta devem estar entre 1 e 86400 segundos.");
    }
  }
  return {
    video_save_path: settings.video_save_path.trim(),
    telegram_alert_interval: settings.telegram_alert_interval as number,
    emergency_call_interval: settings.emergency_call_interval as number,
  };
}

export function getStoredMonitoringSettings(): StoredMonitoringSettings {
  if (typeof window === "undefined") return { settings: DEFAULT_MONITORING_SETTINGS, pending: false };
  try {
    const raw = window.localStorage.getItem(MONITORING_SETTINGS_KEY);
    if (raw !== previousRaw) {
      previousRaw = raw;
      if (raw) {
        const stored = JSON.parse(raw);
        memory = { settings: validateMonitoringSettings(stored.settings), pending: stored.pending === true };
      } else {
        memory = { settings: DEFAULT_MONITORING_SETTINGS, pending: false };
      }
    }
  } catch {
    // Preserve the current session if the browser storage cannot be read.
  }
  return memory;
}

export function storeMonitoringSettings(settings: MonitoringSettings, pending: boolean) {
  memory = { settings: validateMonitoringSettings(settings), pending };
  try {
    const raw = JSON.stringify(memory);
    window.localStorage.setItem(MONITORING_SETTINGS_KEY, raw);
    previousRaw = raw;
  } catch {
    // A successful backend save remains valid even if the local cache is full.
  }
  return memory;
}
