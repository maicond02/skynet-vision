"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { monitoringService } from "../services/monitoring.service";
import { INCIDENTS_STORAGE_KEY } from "../services/incident-history.service";
import type { Incident } from "../types/monitoring.types";
import { useAppSettings } from "../../settings/hooks/use-app-settings";

export function useIncidents() {
  const { autoRefresh, incidentRefreshSeconds } = useAppSettings();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [today, setToday] = useState<Date | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const mounted = useRef(false);
  const fetching = useRef(false);

  const refresh = useCallback(async () => {
    if (fetching.current) return;
    fetching.current = true;
    setLoading(true);
    try {
      const data = await monitoringService.getIncidents();
      if (!mounted.current) return;
      setIncidents(data.incidents);
      setLastSyncedAt(data.lastSyncedAt);
      setLastUpdated(new Date());
      setToday(new Date());
      setError(data.syncStatus === "offline"
        ? "Backend indisponível. Exibindo o histórico local; novas tentativas são feitas automaticamente."
        : null);
    } finally {
      fetching.current = false;
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    function loadCached() {
      const cached = monitoringService.getCachedIncidents();
      setIncidents(cached.incidents);
      setLastSyncedAt(cached.lastSyncedAt);
      setToday(new Date());
      if (cached.incidents.length) setLastUpdated(new Date());
    }
    function handleStorage(event: StorageEvent) {
      if (event.key === INCIDENTS_STORAGE_KEY || event.key === null) loadCached();
    }
    loadCached();
    void refresh();
    const interval = autoRefresh
      ? window.setInterval(() => { void refresh(); }, incidentRefreshSeconds * 1000)
      : null;
    window.addEventListener("storage", handleStorage);
    return () => {
      mounted.current = false;
      if (interval !== null) window.clearInterval(interval);
      window.removeEventListener("storage", handleStorage);
    };
  }, [refresh, autoRefresh, incidentRefreshSeconds]);

  return { incidents, loading, error, lastUpdated, lastSyncedAt, today, refresh };
}
