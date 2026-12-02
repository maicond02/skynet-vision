import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";

function compile(filename) {
  return ts.transpileModule(readFileSync(new URL(`../src/features/${filename}`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
}

const codes = {
  preferences: compile("settings/services/app-settings.service.ts"),
  backend: compile("monitoring/services/monitoring-settings.service.ts"),
  history: compile("monitoring/services/incident-history.service.ts"),
  monitoring: compile("monitoring/services/monitoring.service.ts"),
};

function setup({ storage = new Map(), writable = true } = {}) {
  const events = new Map();
  const context = {
    process: { env: { NODE_ENV: "production" } },
    window: {
      localStorage: {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => {
          if (!writable) throw new Error("Storage unavailable");
          storage.set(key, String(value));
        },
      },
      addEventListener: (event, listener) => events.set(event, listener),
      removeEventListener: (event) => events.delete(event),
    },
  };
  const modules = {};
  for (const name of ["preferences", "backend", "history"]) {
    modules[name] = {};
    vm.runInNewContext(codes[name], { ...context, exports: modules[name] });
  }
  const calls = [];
  let online = true;
  let confirmed = true;
  let remoteSettings = { video_save_path: "recordings", telegram_alert_interval: 20, emergency_call_interval: 60 };
  const monitoring = {};
  vm.runInNewContext(codes.monitoring, {
    ...context, exports: monitoring, FormData,
    require: (name) => name.endsWith("app-settings.service") ? modules.preferences
      : name.endsWith("monitoring-settings.service") ? modules.backend : modules.history,
    AbortSignal: { timeout: (ms) => ({ timeout: ms }) },
    fetch: async (url, init) => {
      calls.push({ url, ...init });
      if (!online) throw new Error("Offline");
      if (url.endsWith("update_settings")) {
        remoteSettings = {
          video_save_path: init.body.get("video_save_path"),
          telegram_alert_interval: Number(init.body.get("telegram_alert_interval")),
          emergency_call_interval: Number(init.body.get("emergency_call_interval")),
        };
        return { ok: true, json: async () => ({ success: confirmed, settings: remoteSettings }) };
      }
      return { ok: true, json: async () => url.endsWith("status_view") ? { level: "NONE" } : remoteSettings };
    },
  });
  return {
    ...modules, service: monitoring.monitoringService, storage, events, calls,
    setOnline: (value) => { online = value; },
    setConfirmed: (value) => { confirmed = value; },
  };
}

test("preference snapshots are stable and saved preferences survive a new session", () => {
  const app = setup();
  assert.equal(app.preferences.getAppSettings(), app.preferences.getAppSettings());
  app.preferences.saveAppSettings({ ...app.preferences.DEFAULT_APP_SETTINGS, pageSize: 20, reportPeriod: "all", autoRefresh: false });
  const restored = setup({ storage: app.storage }).preferences.getAppSettings();
  assert.equal(restored.pageSize, 20);
  assert.equal(restored.reportPeriod, "all");
  assert.equal(restored.autoRefresh, false);
});

test("rejects preferences outside the supported ranges", () => {
  const { preferences } = setup();
  for (const patch of [
    { pageSize: 0 }, { reportPeriod: "365" }, { incidentRefreshSeconds: 0 },
    { statusRefreshSeconds: 0 }, { requestTimeoutSeconds: 600 }, { autoRefresh: "yes" },
  ]) {
    assert.throws(() => preferences.saveAppSettings({ ...preferences.DEFAULT_APP_SETTINGS, ...patch }));
  }
});

test("notifies subscribers for saved changes and storage events", () => {
  const { preferences, events } = setup();
  let notifications = 0;
  const unsubscribe = preferences.subscribeToAppSettings(() => { notifications++; });
  preferences.saveAppSettings({ ...preferences.DEFAULT_APP_SETTINGS, pageSize: 50 });
  assert.equal(notifications, 1);
  events.get("storage")({ key: preferences.APP_SETTINGS_KEY });
  assert.equal(notifications, 2);
  events.get("storage")({ key: "unrelated" });
  assert.equal(notifications, 2);
  unsubscribe();
  preferences.saveAppSettings(preferences.DEFAULT_APP_SETTINGS);
  assert.equal(notifications, 2);
});

test("recovers invalid or corrupt saved preferences", () => {
  for (const raw of ["not-json", JSON.stringify({ pageSize: 999 })]) {
    const app = setup({ storage: new Map([["skynet-vision:app-settings:v1", raw]]) });
    assert.equal(app.preferences.getAppSettings().pageSize, 10);
    assert.equal(app.preferences.getAppSettings(), app.preferences.getAppSettings());
  }
});

test("uses the saved request timeout for monitoring requests", async () => {
  const app = setup();
  app.preferences.saveAppSettings({ ...app.preferences.DEFAULT_APP_SETTINGS, requestTimeoutSeconds: 7 });
  await app.service.getStatusView();
  assert.equal(app.calls[0].signal.timeout, 7000);
});

test("loads and caches the supported settings from the backend", async () => {
  const app = setup();
  const result = await app.service.getSettings();
  assert.equal(result.syncStatus, "online");
  assert.equal(result.pending, false);
  assert.equal(result.settings.video_save_path, "recordings");
  app.setOnline(false);
  const cached = await app.service.getSettings();
  assert.equal(cached.settings.video_save_path, "recordings");
  assert.equal(cached.syncStatus, "offline");
});

test("sends only the backend-supported fields as form data", async () => {
  const app = setup();
  const result = await app.service.updateSettings({ video_save_path: " new-output ", telegram_alert_interval: 45, emergency_call_interval: 90 });
  assert.equal(result.success, true);
  assert.equal(result.pending, false);
  assert.equal(app.calls[0].method, "POST");
  assert.deepEqual([...app.calls[0].body.keys()].sort(), ["emergency_call_interval", "telegram_alert_interval", "video_save_path"]);
  assert.equal(app.calls[0].body.get("video_save_path"), "new-output");
});

test("keeps offline backend edits pending and retries when settings are reloaded", async () => {
  const app = setup();
  app.setOnline(false);
  const result = await app.service.updateSettings({ video_save_path: "pending-output", telegram_alert_interval: 45, emergency_call_interval: 90 });
  assert.equal(result.pending, true);
  assert.equal(result.success, false);
  const restored = setup({ storage: app.storage });
  assert.equal(restored.backend.getStoredMonitoringSettings().pending, true);
  const synced = await restored.service.getSettings();
  assert.equal(restored.calls[0].method, "POST");
  assert.equal(synced.pending, false);
  assert.equal(synced.settings.video_save_path, "pending-output");
  assert.equal(restored.backend.getStoredMonitoringSettings().pending, false);
});

test("does not report a backend save as successful without server confirmation", async () => {
  const app = setup();
  app.setConfirmed(false);
  const result = await app.service.updateSettings(app.backend.DEFAULT_MONITORING_SETTINGS);
  assert.equal(result.success, false);
  assert.equal(result.pending, true);
});

test("rejects invalid backend settings before making a request", async () => {
  const app = setup();
  for (const patch of [{ video_save_path: " " }, { telegram_alert_interval: 0 }, { emergency_call_interval: 1.5 }]) {
    await assert.rejects(app.service.updateSettings({ ...app.backend.DEFAULT_MONITORING_SETTINGS, ...patch }));
  }
  assert.equal(app.calls.length, 0);
});

test("retains offline edits in memory if a previously populated cache cannot be written", async () => {
  const initial = setup();
  await initial.service.getSettings();
  const app = setup({ storage: initial.storage, writable: false });
  app.backend.getStoredMonitoringSettings();
  app.setOnline(false);
  await app.service.updateSettings({ video_save_path: "unsaved-cache", telegram_alert_interval: 50, emergency_call_interval: 90 });
  const cached = app.backend.getStoredMonitoringSettings();
  assert.equal(cached.pending, true);
  assert.equal(cached.settings.video_save_path, "unsaved-cache");
});
