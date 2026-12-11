/** Runs the shipped panel scripts with a fresh DOM and action channel on every open.
 * Only the SDK boundary is simulated. Plans, transport, sheet identity and counts use source core.
 */
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as bridge from "@/core/panel-bridge";
import * as records from "@/core/paper-record";
import type { CarePlan } from "@/public";

const file = (name: string) => readFileSync(new URL(`../panels/kairos/${name}`, import.meta.url), "utf8");
const html = file("index.html"), scripts = file("app.js") + "\n" + file("actions.js");
const monday = "2026-12-07", previous = "2026-11-30", action = "record_weekly_paper_summary";
type Reply = Record<string, unknown>;
type Call = { callId: string; action: string; input: Reply };

class Field {
  value = ""; textContent = ""; hidden = false;
  attributes = new Map<string, string>();
  events = new Map<string, () => unknown>();
  addEventListener(name: string, fn: () => unknown) { this.events.set(name, fn); }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  getAttribute(name: string) { return this.attributes.get(name); }
  appendChild() {}
}

function fakeStorage() {
  const values = new Map<string, unknown>();
  return {
    get: vi.fn(async (key: string) => structuredClone(values.get(key) ?? null)),
    set: vi.fn(async (key: string, value: unknown) => { values.set(key, structuredClone(value)); }),
  };
}

async function open(storage?: ReturnType<typeof fakeStorage>) {
  const boot = Promise.withResolvers<void>();
  const fields = new Map(Array.from(html.matchAll(/\bid="([\w-]+)"/g), m => [m[1]!, new Field()]));
  const replies = new Map<string, (value: Reply) => void>();
  const events = new Map<string, (event: Call) => void>();
  const notify = vi.fn();
  const window = {
    KairosCore: { ...bridge, ...records },
    deska: { storage, notify, ready: async () => {}, on: events.set.bind(events),
      agent: { respond: (id: string, value: Reply) => replies.get(id)!(value) } },
  };
  const api: { refresh(): Promise<void> } = runInNewContext(`${scripts}\nwindow.KairosPanel`, {
    window, Date, Error, document: { getElementById: (id: string) => fields.get(id),
      createElement: () => new Field(), addEventListener() {} },
    setInterval: () => boot.resolve(), setTimeout() {}, clearTimeout() {},
  });
  await boot.promise;
  const field = (id: string) => { const node = fields.get(id); if (!node) throw Error(`Missing #${id}`); return node; };
  const call = (name: string, input: Reply = {}) => new Promise<Reply>(resolve => {
    const callId = String(replies.size + 1);
    replies.set(callId, resolve);
    events.get("agent.action")!({ callId, action: name, input });
  });
  return { call, notify, field, refresh: api.refresh,
    load: async (plan: CarePlan) => {
      field("input-paste-token").value = await bridge.encodePlanToken(plan);
      await field("btn-apply-token").events.get("click")!();
    },
    week: async (week: string) => { field("paper-week").value = week; await field("paper-week").events.get("change")!(); },
    save: (record: unknown) => call(action, { summary_json: JSON.stringify(record) }),
    summary: () => field("paper-summary").textContent,
  };
}

function fixture() {
  const a = bridge.buildDemoCarePlan();
  a.schedule = a.schedule.slice(0, 3);
  const b = { ...a, patient: { ...a.patient, allergies: [] } };
  return { a, b, dose_id: a.schedule[0]!.id };
}
async function observation(plan: CarePlan, last = "111110?", weekStart = monday) {
  const sheet = await bridge.createPaperSheet(plan, weekStart);
  return records.verifyWeeklyPaperRecord(sheet, { schema: "kairos.paper.v1", planRef: sheet.planRef, weekStart,
    rows: sheet.rows.map(({ id }, i) => ({ id, marks: i === 2 ? last : "1111111" })) });
}
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 13, 6)); });
afterEach(() => { vi.useRealTimers(); });

it("registers a write and reopens 19 → 19 → 20 paper marks without changing digital progress", async () => {
  const { a } = fixture(), store = fakeStorage();
  let panel = await open(store);
  await panel.load(a);
  for (const [last, marked, blank] of [["111110?", 19, 1], ["111110?", 19, 1], ["111111?", 20, 0]] as const) {
    const record = await observation(a, last);
    expect(await panel.save(record)).toMatchObject({ ok: true, weekStart: monday, marked, blank, unknown: 1, total: 21 });
    panel = await open(store);
    expect(panel.field("kairos-active").hidden).toBe(false);
    expect(panel.field("paper-week").value).toBe(monday);
    expect(panel.summary()).toBe(`${marked} de 21 casilleros marcados. En blanco: ${blank}. Sin determinar: 1. Las marcas no confirman una toma.`);
    expect(await panel.call("get_next_dose")).toMatchObject({ completedToday: 0, totalToday: 3, nextDose: a.schedule[0] });
  }
  expect(JSON.parse(file("panel.json")).agent.actions).toContainEqual(expect.objectContaining({ name: action, kind: "write",
    input: expect.objectContaining({ properties: { summary_json: { type: "string" } }, required: ["summary_json"] }) }));
});

it("targets the selected Monday, refuses invalid transfers without writes and restores historical notes", async () => {
  const { a } = fixture(), store = fakeStorage(), panel = await open(store);
  const current = await observation(a), historic = await observation(a, "111111?", previous);
  expect(await panel.save(current)).toMatchObject({ ok: false });
  await panel.load(a);
  await panel.week(previous);
  expect(await panel.save(historic)).toMatchObject({ ok: true, weekStart: previous });
  const writes = store.set.mock.calls.length;
  for (const summary_json of [current, JSON.stringify(current), "{", JSON.stringify({ ...historic, marked: 21 }),
    JSON.stringify({ ...historic, image: "fictional", email: "fictional", medications: [], name: "fictional" }),
    JSON.stringify({ ...historic, rows: [] })]) {
    expect(await panel.call(action, { summary_json })).toMatchObject({ ok: false });
  }
  expect(store.set).toHaveBeenCalledTimes(writes);
  const reopened = await open(store);
  expect(reopened.field("paper-week").value).toBe(previous);
  expect(reopened.summary()).toContain("20 de 21 casilleros marcados");
  await reopened.week("2026-12-08");
  expect(reopened.field("paper-week").value).toBe(previous);
  await reopened.week(monday);
  expect(reopened.summary()).toContain("Sin registro");
  expect(await reopened.call("get_next_dose")).toMatchObject({ completedToday: 0 });
});

it("does not assign date-only history or either type of mark to a different revision with identical dose IDs", async () => {
  const { a, b, dose_id } = fixture(), store = fakeStorage();
  const legacy = { [dose_id]: "2026-12-13T05:00:00Z" }, key = "kairos:taken:2026-12-13";
  await store.set(key, legacy);
  const panel = await open(store);
  await panel.load(a);
  expect(await panel.call("get_next_dose")).toMatchObject({ completedToday: 0 });
  expect(await panel.call("mark_dose_taken", { dose_id })).toMatchObject({ alreadyTaken: false, completedToday: 1 });
  const record = await observation(a);
  expect(await panel.save(record)).toMatchObject({ ok: true });
  await panel.load(b);
  const writes = store.set.mock.calls.length;
  expect(await panel.save(record)).toMatchObject({ ok: false });
  expect(store.set).toHaveBeenCalledTimes(writes);
  expect(await panel.call("get_next_dose")).toMatchObject({ completedToday: 0 });
  expect(panel.summary()).toContain("Sin registro");
  await panel.load(a);
  expect(await panel.call("get_next_dose")).toMatchObject({ completedToday: 1 });
  expect(panel.summary()).toContain("19 de 21");
  vi.setSystemTime(new Date(2026, 11, 14, 6));
  expect(await panel.call("get_next_dose")).toMatchObject({ completedToday: 0 });
  expect(await store.get(key)).toEqual(legacy);
});

it("does not report or display an unpersisted correction, including outside a host", async () => {
  const { a } = fixture(), store = fakeStorage(), panel = await open(store);
  await panel.load(a);
  expect(await panel.save(await observation(a))).toMatchObject({ ok: true });
  store.set.mockRejectedValueOnce(new Error("storage unavailable"));
  expect(await panel.save(await observation(a, "111111?"))).toMatchObject({ ok: false });
  expect(panel.summary()).toContain("19 de 21");
  expect((await open(store)).summary()).toContain("19 de 21");
  const standalone = await open();
  await standalone.load(a);
  expect(await standalone.save(await observation(a))).toMatchObject({ ok: false });
  expect(standalone.summary()).not.toContain("19 de 21");
});

it("does not render a delayed refresh under a new week or a delayed write under a new plan", async () => {
  const { a, b } = fixture(), store = fakeStorage(), panel = await open(store);
  await panel.load(a);
  const record = await observation(a);
  expect(await panel.save(record)).toMatchObject({ ok: true });
  const read = store.get.getMockImplementation()!, started = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
  store.get.mockImplementation(async key => {
    const value = await read(key);
    if (value && typeof value === "object" && "schema" in value) { started.resolve(); await finish.promise; }
    return value;
  });
  const refresh = panel.refresh();
  await started.promise;
  await panel.week(previous);
  finish.resolve(); await refresh;
  expect(panel.field("paper-week").value).toBe(previous);
  expect(panel.summary()).toContain("Sin registro");
  await panel.week(monday);
  const put = store.set.getMockImplementation()!, writing = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  store.set.mockImplementationOnce(async (key, value) => { writing.resolve(); await release.promise; await put(key, value); });
  const write = panel.save(await observation(a, "111111?"));
  await writing.promise; await panel.load(b); release.resolve(); await write;
  expect(panel.summary()).toContain("Sin registro");
  await panel.load(a);
  expect(panel.summary()).toContain("20 de 21");
});

it("preserves the three existing action replies and idempotent daily marks for the active plan", async () => {
  const { a, dose_id } = fixture(), panel = await open(fakeStorage());
  await panel.load(a);
  const disclaimer = bridge.CLINICAL_DISCLAIMER;
  const compared = await panel.call("check_drug_interactions", { medications: [], include_active_plan: true });
  expect(compared).toEqual({ ok: true, checkedMedications: a.medications.map(m => m.activeIngredientEs),
    interactions: a.interactions, highSeverityCount: 1, unverifiedMedications: a.unverifiedMedications,
    sourceMode: "openfda_verified_snapshot", disclaimer });
  expect(panel.notify).toHaveBeenCalledTimes(1);
  const { nextDose, minutesUntil, isTomorrow, completedToday, totalToday } = bridge.getNextDose(a, {}, new Date());
  expect(await panel.call("get_next_dose", { patient_id: a.patient.id })).toEqual({ hasActivePlan: true,
    patientId: a.patient.id, patientName: a.patient.name, nextDose, minutesUntil, isTomorrow, completedToday,
    totalToday, activeAlertCount: a.interactions.length, disclaimer });
  const takenAt = new Date().toISOString(), next = bridge.getNextDose(a, { [dose_id]: takenAt }, new Date());
  for (const alreadyTaken of [false, true]) {
    expect(await panel.call("mark_dose_taken", { dose_id })).toEqual({ ok: true, alreadyTaken, doseId: dose_id,
      takenAt, completedToday: 1, totalToday: 3, nextDose: next.nextDose, minutesUntilNext: next.minutesUntil,
      isTomorrow: next.isTomorrow, disclaimer });
  }
});

it("keeps the visible plan aligned with a successful switch when another import is rejected mid-write", async () => {
  const { a, b } = fixture(), store = fakeStorage(), panel = await open(store);
  await panel.load(a);
  const put = store.set.getMockImplementation()!, writing = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  store.set.mockImplementationOnce(async (key, value) => { writing.resolve(); await release.promise; await put(key, value); });
  const switching = panel.load(b);
  await writing.promise;
  panel.field("input-paste-token").value = "not a plan";
  await panel.field("btn-apply-token").events.get("click")!();
  release.resolve(); await switching;
  expect(await panel.save(await observation(b))).toMatchObject({ ok: true });
  expect((await open(store)).summary()).toContain("19 de 21");
});

it("keeps the later paste and its Monday when an earlier file finishes reading", async () => {
  const store = fakeStorage();
  const panel = await open(store);
  const { a, b, dose_id } = fixture();
  const file = Promise.withResolvers<string>();
  const change = panel.field("input-import-file").events.get("change")! as
    (event: { target: { files: { text(): Promise<string> }[] } }) => Promise<void>;
  const pending = change({ target: { files: [{ text: () => file.promise }] } });
  await panel.load(b);
  await panel.week(previous);
  expect(await panel.call("mark_dose_taken", { dose_id }))
    .toMatchObject({ ok: true, completedToday: 1 });
  expect(await panel.save(await observation(b, "111111?", previous)))
    .toMatchObject({ ok: true, marked: 20 });
  file.resolve(JSON.stringify(a));
  await pending;
  const reopened = await open(store);
  expect(reopened.field("patient-allergies").textContent).toBe("Sin alergias registradas");
  expect(reopened.field("paper-week").value).toBe(previous);
  expect(reopened.summary()).toBe(
    "20 de 21 casilleros marcados. En blanco: 0. Sin determinar: 1. Las marcas no confirman una toma."
  );
  expect(await reopened.call("get_next_dose")).toMatchObject({ completedToday: 1 });
});
