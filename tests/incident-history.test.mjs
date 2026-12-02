import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";

const directory = path.dirname(fileURLToPath(import.meta.url));

function compile(filename) {
  const source = readFileSync(path.join(directory, "..", "src/features/monitoring/services", filename), "utf8");
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
}

const historyCode = compile("incident-history.service.ts");
const monitoringCode = compile("monitoring.service.ts");
const preferencesCode = compile("../../settings/services/app-settings.service.ts");
const monitoringSettingsCode = compile("monitoring-settings.service.ts");

function setup({ environment = "development", storage = new Map(), browser = true, writable = true } = {}) {
  const localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => {
      if (!writable) throw new Error("Storage unavailable");
      storage.set(key, String(value));
    },
  };
  const history = {};
  const context = {
    exports: history,
    process: { env: { NODE_ENV: environment } },
    ...(browser ? { window: { localStorage } } : {}),
  };
  vm.runInNewContext(historyCode, context);
  const preferences = {};
  vm.runInNewContext(preferencesCode, { ...context, exports: preferences });
  const monitoringSettings = {};
  vm.runInNewContext(monitoringSettingsCode, { ...context, exports: monitoringSettings });
  let response = { incidents: [] };
  let online = true;
  const monitoring = {};
  vm.runInNewContext(monitoringCode, {
    ...context,
    exports: monitoring,
    require: (name) => name.endsWith("app-settings.service") ? preferences
      : name.endsWith("monitoring-settings.service") ? monitoringSettings : history,
    AbortSignal,
    fetch: async () => {
      if (!online) throw new Error("Backend offline");
      return { ok: true, json: async () => response };
    },
  });
  return {
    history,
    service: monitoring.monitoringService,
    storage,
    respond: (value) => { response = value; },
    goOffline: () => { online = false; },
  };
}

function incident(overrides = {}) {
  return {
    date: "2026-12-02", time: "10:30:00", severity: "HIGH",
    confidence: 0.95, detections: 3, message: "Backend event", ...overrides,
  };
}

test("creates exactly 100 distinct historical examples with realistic metadata", () => {
  const { history } = setup();
  const today = new Date(2026, 0, 3);
  const examples = history.createExampleIncidents(today);
  assert.equal(examples.length, 100);
  assert.equal(new Set(examples.map(history.getIncidentKey)).size, 100);
  assert.ok(examples.every((item) => history.isIncident(item) && item.source === "example"));
  assert.ok(examples.every((item) => history.parseIncidentDate(item.date) < today));
  assert.equal(new Set(examples.map((item) => item.severity)).size, 4);
  assert.ok(examples.some((item) => item.date.startsWith("2025-")));
});

test("seeds once and restores the same dates after remounting", () => {
  const first = setup();
  const original = first.history.getCachedIncidentHistory();
  const restored = setup({ storage: first.storage }).history.getCachedIncidentHistory();
  assert.equal(original.incidents.length, 100);
  assert.equal(JSON.stringify(restored), JSON.stringify(original));
  assert.equal(first.history.getCachedIncidentHistory().incidents.length, 100);
});

test("does not seed production or render browser history on the server", () => {
  assert.equal(setup({ environment: "production" }).history.getCachedIncidentHistory().incidents.length, 0);
  assert.equal(setup({ browser: false }).history.getCachedIncidentHistory().incidents.length, 0);
});

test("adds new backend events, deduplicates repeated polls and preserves earlier batches", async () => {
  const app = setup();
  app.respond({ incidents: [incident({ id: 1 })] });
  let result = await app.service.getIncidents();
  assert.equal(result.incidents.length, 101);
  assert.equal(result.syncStatus, "online");
  assert.ok(result.lastSyncedAt);
  assert.equal((await app.service.getIncidents()).incidents.length, 101);
  app.respond({ incidents: [incident({ id: 2, time: "11:30:00" })] });
  result = await app.service.getIncidents();
  assert.equal(result.incidents.length, 102);
  assert.equal(result.incidents.filter((item) => item.source === "backend").length, 2);
  assert.equal(setup({ storage: app.storage }).history.getCachedIncidentHistory().incidents.length, 102);
  app.respond({ incidents: [] });
  assert.equal((await app.service.getIncidents()).incidents.length, 102);
});

test("updates a backend ID without overwriting another event at the same time", () => {
  const { history } = setup();
  const merged = history.mergeIncidents(
    [incident({ id: 1 }), incident({ id: 2 })],
    [incident({ id: 1, detections: 8, severity: "MILD" })],
  );
  assert.equal(merged.length, 2);
  assert.equal(merged.find((item) => item.id === 1).detections, 8);
});

test("deduplicates legacy events across supported date and time formats", () => {
  const { history } = setup();
  const merged = history.mergeIncidents(
    [incident()], [incident({ date: "02/12/2026", time: "10:30", confidence: 0.99, detections: 5 })],
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].detections, 5);
});

test("sorts mixed date formats by actual date and time", () => {
  const { history } = setup();
  const merged = history.mergeIncidents([], [
    incident({ id: 1, date: "31/12/2025" }),
    incident({ id: 2, date: "2026-01-01", time: "09:30:00" }),
    incident({ id: 3, date: "01/01/2026", time: "10:30:00" }),
  ]);
  assert.deepEqual(Array.from(merged, (item) => item.id), [3, 2, 1]);
});

test("keeps examples and backend history available when the backend goes offline", async () => {
  const app = setup();
  app.respond({ incidents: [incident()] });
  const online = await app.service.getIncidents();
  app.goOffline();
  const offline = await app.service.getIncidents();
  assert.equal(offline.syncStatus, "offline");
  assert.equal(offline.incidents.length, 101);
  assert.equal(offline.lastSyncedAt, online.lastSyncedAt);
});

test("rejects invalid backend payloads without losing the cached data", async () => {
  const app = setup();
  for (const response of [null, {}, { incidents: [incident({ date: "2026-02-31" })] }, { incidents: [null] }]) {
    app.respond(response);
    const result = await app.service.getIncidents();
    assert.equal(result.syncStatus, "offline");
    assert.equal(result.incidents.length, 100);
  }
});

test("recovers a corrupted local cache", () => {
  const app = setup({ storage: new Map([["skynet-vision:incident-history:v1", "not-json"]]) });
  assert.equal(app.history.getCachedIncidentHistory().incidents.length, 100);
});

test("retains incident history in memory when localStorage cannot be written", () => {
  const app = setup({ writable: false });
  assert.equal(app.history.getCachedIncidentHistory().incidents.length, 100);
  app.history.saveBackendIncidents([incident()]);
  assert.equal(app.history.getCachedIncidentHistory().incidents.length, 101);
});
