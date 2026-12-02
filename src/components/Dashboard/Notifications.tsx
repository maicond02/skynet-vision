"use client";

import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { OverlayPanel } from "primereact/overlaypanel";
import { Tag } from "primereact/tag";
import { useTheme } from "../../providers/theme-provider";
import { monitoringService } from "../../features/monitoring/services/monitoring.service";
import { getIncidentKey, INCIDENTS_STORAGE_KEY, parseIncidentDate } from "../../features/monitoring/services/incident-history.service";
import type { Incident } from "../../features/monitoring/types/monitoring.types";

function recentAlerts(incidents: Incident[]) {
  return incidents.filter((incident) => incident.severity !== "NONE").slice(0, 4);
}

function alertPresentation(incident: Incident) {
  if (incident.severity === "HIGH") return { label: "Alta prioridade", severity: "danger" as const, icon: "pi-exclamation-triangle" };
  if (incident.severity === "MILD") return { label: "Moderada", severity: "warning" as const, icon: "pi-exclamation-circle" };
  if (incident.severity === "ERROR") return { label: "Monitoramento", severity: "danger" as const, icon: "pi-video" };
  return { label: "Alerta", severity: "info" as const, icon: "pi-info-circle" };
}

export default function Notifications({ onViewAll }: { onViewAll: () => void }) {
  const { theme } = useTheme();
  const panel = useRef<OverlayPanel>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const mounted = useRef(false);
  const fetching = useRef(false);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    mounted.current = true;
    function loadCached() {
      if (mounted.current) setNotifications(recentAlerts(monitoringService.getCachedIncidents().incidents));
    }
    function handleStorage(event: StorageEvent) {
      if (event.key === INCIDENTS_STORAGE_KEY || event.key === null) loadCached();
    }
    void Promise.resolve().then(loadCached);
    window.addEventListener("storage", handleStorage);
    window.addEventListener("focus", loadCached);
    return () => {
      mounted.current = false;
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("focus", loadCached);
    };
  }, []);

  async function toggleNotifications(event: MouseEvent<HTMLButtonElement>) {
    const wasOpen = panel.current?.isVisible();
    panel.current?.toggle(event);
    setOpen(!wasOpen);
    if (wasOpen) return;
    setNotifications(recentAlerts(monitoringService.getCachedIncidents().incidents));
    if (fetching.current) return;
    fetching.current = true;
    setLoading(true);
    try {
      const data = await monitoringService.getIncidents();
      if (mounted.current) setNotifications(recentAlerts(data.incidents));
    } finally {
      fetching.current = false;
      if (mounted.current) setLoading(false);
    }
  }

  function close() {
    panel.current?.hide();
    trigger.current?.focus();
  }

  return (
    <div className="relative shrink-0">
      <button
        ref={trigger}
        type="button"
        aria-label="Notificações"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={id}
        onClick={(event) => { void toggleNotifications(event); }}
        className="notifications-trigger flex h-12 w-12 items-center justify-center rounded-full transition-colors"
      >
        <i className="pi pi-bell text-lg" aria-hidden="true" />
        {notifications.length > 0 && (
          <span className="pointer-events-none absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[0.7rem] font-bold text-white" aria-label={`${notifications.length} alertas recentes`}>
            {notifications.length}
          </span>
        )}
      </button>

      <OverlayPanel
        ref={panel}
        id={id}
        className={`notifications-popover ${theme === "light" ? "notifications-popover-light" : ""}`}
        dismissable
        closeOnEscape
        pt={{ root: { role: "dialog", "aria-labelledby": `${id}-title` } }}
        onShow={() => { setOpen(true); closeButton.current?.focus(); }}
        onHide={() => setOpen(false)}
        onKeyDown={(event) => { if (event.key === "Escape") trigger.current?.focus(); }}
      >
        <div className="notifications-heading">
          <div>
            <h2 id={`${id}-title`}>Notificações</h2>
            <p>Alertas recentes do monitoramento</p>
          </div>
          <button ref={closeButton} type="button" className="notifications-close" aria-label="Fechar notificações" onClick={close}>
            <i className="pi pi-times" aria-hidden="true" />
          </button>
        </div>

        <div className="notifications-list" aria-busy={loading}>
          {notifications.length ? (
            <ul>
              {notifications.map((incident) => {
                const presentation = alertPresentation(incident);
                const date = parseIncidentDate(incident.date)?.toLocaleDateString("pt-BR") ?? incident.date;
                return (
                  <li key={getIncidentKey(incident)}>
                    <Link
                      href={{ pathname: "/incidents", query: { incident: getIncidentKey(incident) }, hash: "selected-incident" }}
                      className="notifications-item"
                      onClick={() => panel.current?.hide()}
                    >
                    <div className="notifications-icon"><i className={`pi ${presentation.icon}`} aria-hidden="true" /></div>
                    <div className="min-w-0 flex-1">
                      <div className="notifications-meta">
                        <Tag value={presentation.label} severity={presentation.severity} />
                        <span>{date} · {incident.time.slice(0, 5)}</span>
                      </div>
                      <p className="notifications-description">{incident.message || "Novo evento registrado no monitoramento."}</p>
                    </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="notifications-empty">
              <i className={`pi ${loading ? "pi-spin pi-spinner" : "pi-bell"}`} aria-hidden="true" />
              <p>{loading ? "Buscando notificações..." : "Nenhuma notificação disponível."}</p>
            </div>
          )}
        </div>

        <button type="button" className="notifications-view-all" onClick={() => { panel.current?.hide(); onViewAll(); }}>
          Ver todos os incidentes <i className="pi pi-arrow-right" aria-hidden="true" />
        </button>
      </OverlayPanel>
    </div>
  );
}
