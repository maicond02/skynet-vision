import type { Incident, IncidentHistory } from "../types/monitoring.types";

export const INCIDENTS_STORAGE_KEY = "skynet-vision:incident-history:v1";

type StoredHistory = IncidentHistory & { examplesSeeded: boolean };

let memoryHistory: StoredHistory = {
  incidents: [],
  lastSyncedAt: null,
  examplesSeeded: false,
};

export function parseIncidentDate(value: string): Date | null {
  const match = value.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T.*)?$|^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;

  const year = Number(match[1] ?? match[6]);
  const month = Number(match[2] ?? match[5]);
  const day = Number(match[3] ?? match[4]);
  const date = new Date(year, month - 1, day);

  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null;
}

function timestamp(incident: Incident): number {
  const date = parseIncidentDate(incident.date);
  if (!date) return 0;
  const [hours = 0, minutes = 0, seconds = 0] = incident.time.split(":").map(Number);
  date.setHours(hours, minutes, seconds, 0);
  return date.getTime() || 0;
}

export function getIncidentKey(incident: Incident): string {
  const source = incident.source ?? "backend";
  if (incident.id !== undefined) return JSON.stringify([source, incident.id]);
  // Older backends do not provide an ID. Keep mutable metrics out of this key.
  return JSON.stringify([source, timestamp(incident), incident.severity, incident.message]);
}

export function mergeIncidents(existing: Incident[], incoming: Incident[]): Incident[] {
  const incidents = new Map(existing.map((incident) => [getIncidentKey(incident), incident]));
  incoming.forEach((incident) => incidents.set(getIncidentKey(incident), incident));
  return [...incidents.values()].sort((a, b) => timestamp(b) - timestamp(a));
}

export function isIncident(value: unknown): value is Incident {
  if (typeof value !== "object" || value === null) return false;
  const incident = value as Partial<Incident>;
  return typeof incident.date === "string"
    && parseIncidentDate(incident.date) !== null
    && typeof incident.time === "string"
    && /^(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(incident.time)
    && typeof incident.severity === "string"
    && typeof incident.confidence === "number" && Number.isFinite(incident.confidence)
    && typeof incident.detections === "number" && Number.isFinite(incident.detections)
    && typeof incident.message === "string"
    && (incident.id === undefined || typeof incident.id === "string" || typeof incident.id === "number");
}

export function createExampleIncidents(today = new Date()): Incident[] {
  const scenarios = [
    { severity: "HIGH", message: "Possível invasão identificada no perímetro de acesso." },
    { severity: "MILD", message: "Aglomeração detectada; acompanhamento preventivo solicitado." },
    { severity: "MILD", message: "Movimentação fora do horário habitual identificada." },
    { severity: "NONE", message: "Evento revisado e classificado como movimentação normal." },
    { severity: "HIGH", message: "Possível queda detectada; verificação da equipe solicitada." },
    { severity: "MILD", message: "Permanência prolongada identificada em área monitorada." },
    { severity: "ERROR", message: "Interrupção temporária de imagem durante o monitoramento." },
    { severity: "NONE", message: "Alerta revisado sem identificação de risco." },
  ];
  const locations = ["Pátio principal", "Portaria", "Estacionamento", "Corredor de acesso", "Área externa"];

  return Array.from({ length: 100 }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    date.setDate(date.getDate() - 1 - Math.floor(index * 89 / 99));
    const scenario = scenarios[index % scenarios.length];
    const dateLabel = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

    return {
      id: `example-incident-${String(index + 1).padStart(3, "0")}`,
      source: "example",
      date: dateLabel,
      time: `${String((index * 7 + 6) % 24).padStart(2, "0")}:${String(index * 13 % 60).padStart(2, "0")}:${String(index * 17 % 60).padStart(2, "0")}`,
      severity: scenario.severity,
      confidence: scenario.severity === "ERROR" ? 0 : (68 + index * 7 % 32) / 100,
      detections: scenario.severity === "ERROR" ? 0 : 1 + index * 3 % 12,
      message: `${locations[index % locations.length]} — ${scenario.message}`,
    };
  });
}

function persist(history: StoredHistory) {
  memoryHistory = history;
  try {
    window.localStorage.setItem(INCIDENTS_STORAGE_KEY, JSON.stringify(history));
  } catch {
    // Keep the current session usable when storage is unavailable or full.
  }
}

export function getCachedIncidentHistory(): IncidentHistory {
  if (typeof window === "undefined") return { incidents: [], lastSyncedAt: null };

  let history = memoryHistory;
  try {
    const raw = window.localStorage.getItem(INCIDENTS_STORAGE_KEY);
    if (raw) {
      const stored = JSON.parse(raw) as Partial<StoredHistory> | null;
      if (stored && Array.isArray(stored.incidents)) {
        const storedIncidents = stored.incidents.filter(isIncident);
        const storedSync = typeof stored.lastSyncedAt === "string" ? stored.lastSyncedAt : null;
        const memoryIsNewer = (history.lastSyncedAt ?? "") > (storedSync ?? "");
        history = {
          incidents: memoryIsNewer
            ? mergeIncidents(storedIncidents, history.incidents)
            : mergeIncidents(history.incidents, storedIncidents),
          lastSyncedAt: memoryIsNewer ? history.lastSyncedAt : storedSync,
          examplesSeeded: history.examplesSeeded || stored.examplesSeeded === true,
        };
      }
    }
  } catch {
    // A damaged cache must not prevent fetching new incidents.
  }

  if (process.env.NODE_ENV === "development" && !history.examplesSeeded) {
    history = {
      ...history,
      incidents: mergeIncidents(history.incidents, createExampleIncidents()),
      examplesSeeded: true,
    };
    persist(history);
  }

  memoryHistory = history;
  return { incidents: history.incidents, lastSyncedAt: history.lastSyncedAt };
}

export function saveBackendIncidents(incidents: Incident[]): IncidentHistory {
  const cached = getCachedIncidentHistory();
  const history = {
    ...memoryHistory,
    incidents: mergeIncidents(cached.incidents, incidents.map((incident) => ({ ...incident, source: "backend" }))),
    lastSyncedAt: new Date().toISOString(),
  } satisfies StoredHistory;
  persist(history);
  return { incidents: history.incidents, lastSyncedAt: history.lastSyncedAt };
}
