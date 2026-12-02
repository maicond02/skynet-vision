"use client";

import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "primereact/button";
import Sidebar from "../Dashboard/Sidebar";
import Topbar from "../Dashboard/Topbar";
import { useTheme } from "../../providers/theme-provider";
import { API_BASE_URL } from "../../config/env";
import { monitoringService } from "../../features/monitoring/services/monitoring.service";
import type { MonitoringSettings } from "../../features/monitoring/types/monitoring.types";
import { DEFAULT_MONITORING_SETTINGS, getStoredMonitoringSettings, validateMonitoringSettings } from "../../features/monitoring/services/monitoring-settings.service";
import { type AppSettings, DEFAULT_APP_SETTINGS, getAppSettings, saveAppSettings, validateAppSettings } from "../../features/settings/services/app-settings.service";

function SettingsSection({ title, description, icon, children }: {
  title: string; description: string; icon: string; children: ReactNode;
}) {
  return (
    <section className="config-section min-w-0 rounded-2xl border border-white/10 bg-black p-5 sm:p-6">
      <div className="mb-6 flex items-start gap-3 border-b border-white/10 pb-5">
        <div className="config-section-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 text-sky-400">
          <i className={`pi ${icon}`} aria-hidden="true" />
        </div>
        <div>
          <h2 className="m-0 text-base font-semibold text-white">{title}</h2>
          <p className="mb-0 mt-1 text-sm leading-5 text-white/50">{description}</p>
        </div>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function SettingsField({ id, label, hint, children }: {
  id: string; label: string; hint?: string; children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-2">
      <label htmlFor={id} className="block text-sm font-medium text-white/80">{label}</label>
      {children}
      {hint && <p id={`${id}-hint`} className="m-0 text-xs leading-5 text-white/40">{hint}</p>}
    </div>
  );
}

export default function ConfigPage() {
  const { theme, setTheme } = useTheme();
  const [draftTheme, setDraftTheme] = useState<"dark" | "light" | null>(null);
  const [preferences, setPreferences] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [backend, setBackend] = useState<MonitoringSettings>(DEFAULT_MONITORING_SETTINGS);
  const baselineBackend = useRef(DEFAULT_MONITORING_SETTINGS);
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [connection, setConnection] = useState<"unknown" | "online" | "offline">("unknown");
  const [connectionMessage, setConnectionMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    setMessage(null);
    setDraftTheme(null);
    setPreferences(getAppSettings());
    const cached = getStoredMonitoringSettings();
    setBackend(cached.settings);
    baselineBackend.current = cached.settings;
    setPending(cached.pending);
    try {
      const result = await monitoringService.getSettings();
      setBackend(result.settings);
      baselineBackend.current = result.settings;
      setPending(result.pending);
      setConnection(result.syncStatus);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    monitoringService.getSettings().then((result) => {
      if (!active) return;
      setPreferences(getAppSettings());
      setBackend(result.settings);
      baselineBackend.current = result.settings;
      setPending(result.pending);
      setConnection(result.syncStatus);
      setLoading(false);
    });
    return () => { active = false; };
  }, []);

  function updatePreference<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
    setPreferences((current) => ({ ...current, [key]: value }));
    setMessage(null);
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const validatedPreferences = validateAppSettings(preferences);
      const validatedBackend = validateMonitoringSettings(backend);
      saveAppSettings(validatedPreferences);
      setTheme(draftTheme ?? theme);
      const backendChanged = pending || JSON.stringify(validatedBackend) !== JSON.stringify(baselineBackend.current);
      if (backendChanged) {
        const result = await monitoringService.updateSettings(validatedBackend);
        setBackend(result.settings);
        baselineBackend.current = result.settings;
        setPending(result.pending);
        setConnection(result.syncStatus);
        setMessage(result.pending
          ? "Preferências salvas. Ajustes de alertas e gravação aguardam envio. Use Recarregar para sincronizar."
          : "Configurações salvas e sincronizadas com sucesso.");
      } else {
        setMessage("Preferências salvas com sucesso.");
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível salvar as configurações.");
    } finally {
      setSaving(false);
    }
  }

  async function testConnection() {
    setTesting(true);
    setConnectionMessage(null);
    const start = performance.now();
    try {
      const status = await monitoringService.getStatusView();
      if (!status || typeof status.level !== "string") throw new Error("Resposta inválida");
      setConnection("online");
      setConnectionMessage(`Conexão estabelecida em ${Math.round(performance.now() - start)} ms.`);
    } catch {
      setConnection("offline");
      setConnectionMessage("Não foi possível conectar ao serviço de monitoramento. Verifique se o servidor está ativo.");
    } finally {
      setTesting(false);
    }
  }

  function restoreDefaults() {
    setPreferences({ ...DEFAULT_APP_SETTINGS });
    setBackend({ ...DEFAULT_MONITORING_SETTINGS });
    setDraftTheme("dark");
    setError(null);
    setMessage("Valores padrão carregados. Clique em Salvar alterações para aplicá-los.");
  }

  const busy = loading || saving || testing;

  return (
    <div className="dashboard-page config-page min-h-screen bg-black text-white">
      <Sidebar />
      <div className="dashboard-content min-h-screen lg:pl-[280px]">
        <Topbar />
        <main className="mx-auto max-w-[1600px] space-y-6 p-4 lg:p-6">
          <section className="flex flex-col gap-5 rounded-2xl border border-white/10 bg-black p-5 sm:p-6 xl:flex-row xl:items-center xl:justify-between">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">Preferências do sistema</p>
              <h1 className="m-0 text-2xl font-bold text-slate-200 md:text-3xl">Configurações</h1>
              <p className="mb-0 mt-2 text-sm text-white/50">Personalize o painel, as atualizações e o serviço de monitoramento.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button type="button" icon="pi pi-refresh" label={loading ? "Carregando..." : "Recarregar"} outlined onClick={() => { void loadSettings(); }} disabled={busy} />
              <Button type="submit" form="settings-form" icon="pi pi-save" label={saving ? "Salvando..." : "Salvar alterações"} disabled={busy} />
            </div>
          </section>

          {error && <div role="alert" className="rounded-xl border border-red-500/30 bg-black p-4 text-sm text-red-200">{error}</div>}
          {message && <div role="status" className="rounded-xl border border-sky-400/30 bg-black p-4 text-sm text-sky-300">{message}</div>}

          <form id="settings-form" onSubmit={handleSave}>
            <fieldset disabled={busy} className="m-0 min-w-0 space-y-6 border-0 p-0">
              <div className="grid items-start gap-6 xl:grid-cols-2">
                <SettingsSection title="Aparência e navegação" description="Defina como você prefere visualizar os dados do painel." icon="pi-palette">
                  <SettingsField id="settings-theme" label="Tema do site">
                    <select id="settings-theme" className="config-input" value={draftTheme ?? theme} onChange={(event) => setDraftTheme(event.target.value as "dark" | "light")}>
                      <option value="dark">Escuro</option><option value="light">Claro</option>
                    </select>
                  </SettingsField>
                  <SettingsField id="settings-page-size" label="Registros por página" hint="Aplicado às listas de incidentes e relatórios.">
                    <select id="settings-page-size" className="config-input" value={preferences.pageSize} onChange={(event) => updatePreference("pageSize", Number(event.target.value) as AppSettings["pageSize"])}>
                      {[10, 20, 50].map((size) => <option key={size} value={size}>{size} registros</option>)}
                    </select>
                  </SettingsField>
                  <SettingsField id="settings-report-period" label="Período inicial dos relatórios">
                    <select id="settings-report-period" className="config-input" value={preferences.reportPeriod} onChange={(event) => updatePreference("reportPeriod", event.target.value as AppSettings["reportPeriod"])}>
                      <option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option><option value="all">Todo o período</option>
                    </select>
                  </SettingsField>
                </SettingsSection>

                <SettingsSection title="Atualização dos dados" description="Controle a frequência de atualização do monitoramento e do histórico." icon="pi-sync">
                  <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 p-4 sm:col-span-2">
                    <div><p id="settings-auto-label" className="m-0 text-sm font-medium text-white/80">Atualizações automáticas</p><p className="mb-0 mt-1 text-xs text-white/40">Busque novos dados sem recarregar a página.</p></div>
                    <button type="button" role="switch" aria-checked={preferences.autoRefresh} aria-labelledby="settings-auto-label" className={`config-switch relative h-7 w-12 shrink-0 rounded-full border transition-colors ${preferences.autoRefresh ? "border-sky-400 bg-sky-500" : "border-white/30 bg-black"}`} onClick={() => updatePreference("autoRefresh", !preferences.autoRefresh)}>
                      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${preferences.autoRefresh ? "left-0.5 translate-x-5" : "left-0.5"}`} />
                    </button>
                  </div>
                  <SettingsField id="settings-incident-refresh" label="Incidentes e relatórios (s)" hint="Entre 5 e 300 segundos.">
                    <input id="settings-incident-refresh" type="number" className="config-input" value={preferences.incidentRefreshSeconds} min={5} max={300} step={1} required disabled={!preferences.autoRefresh || busy} aria-describedby="settings-incident-refresh-hint" onChange={(event) => updatePreference("incidentRefreshSeconds", Number(event.target.value))} />
                  </SettingsField>
                  <SettingsField id="settings-status-refresh" label="Status do monitoramento (s)" hint="Entre 1 e 60 segundos.">
                    <input id="settings-status-refresh" type="number" className="config-input" value={preferences.statusRefreshSeconds} min={1} max={60} step={0.5} required disabled={!preferences.autoRefresh || busy} aria-describedby="settings-status-refresh-hint" onChange={(event) => updatePreference("statusRefreshSeconds", Number(event.target.value))} />
                  </SettingsField>
                </SettingsSection>

                <SettingsSection title="Alertas e gravação" description="Configure os intervalos de alerta e o destino das gravações no servidor." icon="pi-video">
                  <div className="sm:col-span-2">
                    <SettingsField id="settings-video-path" label="Pasta para salvar vídeos" hint="Caminho no servidor de monitoramento, como output ou C:\videos.">
                      <input id="settings-video-path" className="config-input" type="text" value={backend.video_save_path} required maxLength={500} aria-describedby="settings-video-path-hint" onChange={(event) => setBackend((current) => ({ ...current, video_save_path: event.target.value }))} />
                    </SettingsField>
                  </div>
                  <SettingsField id="settings-telegram" label="Intervalo dos alertas Telegram (s)" hint="Mínimo de 1 segundo entre alertas.">
                    <input id="settings-telegram" className="config-input" type="number" min={1} max={86400} step={1} required value={backend.telegram_alert_interval} onChange={(event) => setBackend((current) => ({ ...current, telegram_alert_interval: Number(event.target.value) }))} />
                  </SettingsField>
                  <SettingsField id="settings-emergency" label="Intervalo das chamadas de emergência (s)" hint="Mínimo de 1 segundo entre chamadas.">
                    <input id="settings-emergency" className="config-input" type="number" min={1} max={86400} step={1} required value={backend.emergency_call_interval} onChange={(event) => setBackend((current) => ({ ...current, emergency_call_interval: Number(event.target.value) }))} />
                  </SettingsField>
                  {pending && <p className="m-0 text-xs text-sky-300 sm:col-span-2">Alterações aguardando envio. Recarregue para tentar sincronizar.</p>}
                </SettingsSection>

                <SettingsSection title="Conexão com o backend" description="Verifique o serviço e ajuste o tempo de espera das solicitações." icon="pi-server">
                  <div className="sm:col-span-2">
                    <SettingsField id="settings-server" label="Servidor de monitoramento" hint="Endereço definido na configuração do ambiente.">
                      <input id="settings-server" className="config-input font-mono text-sm" value={API_BASE_URL} readOnly aria-describedby="settings-server-hint" />
                    </SettingsField>
                  </div>
                  <SettingsField id="settings-timeout" label="Tempo limite de resposta (s)" hint="Entre 3 e 60 segundos. Aplicado após salvar.">
                    <input id="settings-timeout" type="number" className="config-input" min={3} max={60} step={1} required value={preferences.requestTimeoutSeconds} aria-describedby="settings-timeout-hint" onChange={(event) => updatePreference("requestTimeoutSeconds", Number(event.target.value))} />
                  </SettingsField>
                  <div className="flex items-end pb-1">
                    <Button type="button" icon="pi pi-link" label={testing ? "Testando..." : "Testar conexão"} outlined onClick={() => { void testConnection(); }} disabled={busy} className="w-full" />
                  </div>
                  <div className="flex items-center gap-2 text-xs text-white/60 sm:col-span-2">
                    <span className={`h-2 w-2 rounded-full ${connection === "online" ? "bg-emerald-400" : "bg-white/30"}`} />
                    {connection === "online" ? "Conectado" : connection === "offline" ? "Sem conexão" : "Verificando conexão..."}
                  </div>
                  {connectionMessage && <p role="status" className="m-0 text-xs leading-5 text-white/60 sm:col-span-2">{connectionMessage}</p>}
                </SettingsSection>
              </div>
              <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-black p-5 sm:flex-row sm:items-center sm:justify-between">
                <p className="m-0 text-xs leading-5 text-white/40">As preferências do site são salvas neste navegador. Alertas e gravação são sincronizados com o servidor.</p>
                <Button type="button" icon="pi pi-undo" label="Restaurar padrões" outlined onClick={restoreDefaults} className="shrink-0" />
              </div>
            </fieldset>
          </form>
        </main>
      </div>
    </div>
  );
}
