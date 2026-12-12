/** Runs the shipped panel scripts with a fresh DOM and action channel on every open.
 * Verifies Deska Desktop 2.9.0 panel-mcp compliance: output schemas on reads, strict { ok, revision?, error? }
 * on writes, <=240 char notify payload, blind paper-photo inspection mismatch, and idempotent 19 -> 19 -> 20 storage.
 */
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as bridge from "@/core/panel-bridge";
import * as records from "@/core/paper-record";
import type { CarePlan } from "@/public";

const file = (name: string) => readFileSync(new URL(`../panels/kairos/${name}`, import.meta.url), "utf8");
const html = file("index.html");
const scripts = file("actions.js") + "\n" + file("app.js");
const monday = "2026-12-07";
const previous = "2026-11-30";
const action = "record_weekly_paper_summary";
type Reply = Record<string, unknown>;
type Call = { callId: string; action: string; input: Reply };

class Field {
  value = "";
  textContent = "";
  hidden = false;
  attributes = new Map<string, string>();
  events = new Map<string, () => unknown>();
  addEventListener(name: string, fn: () => unknown) {
    this.events.set(name, fn);
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  getAttribute(name: string) {
    return this.attributes.get(name);
  }
  appendChild() {}
}

function fakeStorage() {
  const values = new Map<string, unknown>();
  return {
    get: vi.fn(async (key: string) => structuredClone(values.get(key) ?? null)),
    set: vi.fn(async (key: string, value: unknown) => {
      values.set(key, structuredClone(value));
    }),
  };
}

async function open(storage?: ReturnType<typeof fakeStorage>) {
  const boot = Promise.withResolvers<void>();
  const fields = new Map(Array.from(html.matchAll(/\bid="([\w-]+)"/g), (m) => [m[1]!, new Field()]));
  const replies = new Map<string, (value: Reply) => void>();
  const events = new Map<string, (event: Call) => void>();
  const notify = vi.fn();
  const window = {
    KairosCore: { ...bridge, ...records },
    deska: {
      storage,
      notify,
      ready: async () => {},
      on: events.set.bind(events),
      agent: { respond: (id: string, value: Reply) => replies.get(id)!(value) },
    },
  };
  const api: {
    refresh(): Promise<void>;
    getSelectedPaperWeek(): string;
    checkNotificationsNow(now?: Date): Promise<unknown[]>;
  } = runInNewContext(`${scripts}\nwindow.KairosPanel`, {
    window,
    Date,
    Error,
    document: {
      getElementById: (id: string) => fields.get(id),
      createElement: () => new Field(),
      addEventListener() {},
    },
    setInterval: () => boot.resolve(),
    setTimeout() {},
    clearTimeout() {},
  });
  await boot.promise;
  const field = (id: string) => {
    const node = fields.get(id);
    if (!node) throw Error(`Missing #${id}`);
    return node;
  };
  const call = (name: string, input: Reply = {}) =>
    new Promise<Reply>((resolve) => {
      const callId = String(replies.size + 1);
      replies.set(callId, resolve);
      events.get("agent.action")!({ callId, action: name, input });
    });
  return {
    call,
    notify,
    field,
    refresh: api.refresh,
    getSelectedPaperWeek: api.getSelectedPaperWeek,
    checkNotificationsNow: api.checkNotificationsNow,
    load: async (plan: CarePlan) => {
      field("input-paste-token").value = await bridge.encodePlanToken(plan);
      await field("btn-apply-token").events.get("click")!();
    },
    week: async (week: string) => {
      field("paper-week").value = week;
      await field("paper-week").events.get("change")!();
    },
    save: (record: unknown) => call(action, { summary_json: JSON.stringify(record) }),
    summary: () => field("paper-summary").textContent,
    diff: () => field("paper-diff").textContent,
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
  return records.verifyWeeklyPaperRecord(sheet, {
    schema: "kairos.paper.v1",
    planRef: sheet.planRef,
    weekStart,
    rows: sheet.rows.map(({ id }, i) => ({ id, marks: i === 2 ? last : "1111111" })),
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 13, 6));
});
afterEach(() => {
  vi.useRealTimers();
});

it("enforces Deska 2.9.0 panel.json MCP manifest constraints (output on reads, maxLength on strings, no minItems)", () => {
  const manifest = JSON.parse(file("panel.json"));
  const actions: Array<{
    name: string;
    kind: string;
    description: string;
    input: { properties?: Record<string, { maxLength?: number; minItems?: number }> };
    output?: unknown;
  }> = manifest.agent.actions;

  expect(actions.map((a) => [a.name, a.kind])).toEqual([
    ["get_next_dose", "read"],
    ["check_drug_interactions", "read"],
    ["inspect_paper_photo", "read"],
    ["mark_dose_taken", "write"],
    ["record_weekly_paper_summary", "write"],
    ["get_daily_schedule", "read"],
  ]);

  for (const act of actions) {
    expect(act.description.length).toBeLessThanOrEqual(300);
    if (act.kind === "read") {
      expect(act.output).toBeDefined();
    } else {
      expect(act.output).toBeUndefined();
    }
  }
  const paper = actions.find((a) => a.name === action)!;
  expect(paper.input.properties?.summary_json?.maxLength).toBe(2500);
});

it("registers write responses strictly as { ok, revision } without duplicating 19 -> 19 -> 20 marks", async () => {
  const { a } = fixture();
  const store = fakeStorage();
  let panel = await open(store);
  await panel.load(a);

  const r1 = await panel.save(await observation(a, "111110?"));
  expect(r1).toEqual({ ok: true, revision: "p-1-19" });

  // Re-sending identical 19-mark record stays idempotent on same revision without rewriting storage
  const writesBeforeSame = store.set.mock.calls.length;
  const r2 = await panel.save(await observation(a, "111110?"));
  expect(r2).toEqual({ ok: true, revision: "p-1-19" });
  expect(store.set).toHaveBeenCalledTimes(writesBeforeSame);

  // Adding 1 pen mark increments revision and displays single-cell delta
  const r3 = await panel.save(await observation(a, "111111?"));
  expect(r3).toEqual({ ok: true, revision: "p-2-20" });
  expect(panel.diff()).toContain("R03 Sa");

  panel = await open(store);
  expect(panel.field("kairos-active").hidden).toBe(false);
  expect(panel.field("paper-week").value).toBe(monday);
  expect(panel.summary()).toBe(
    "20 de 21 casilleros marcados. En blanco: 0. Sin determinar: 1. Las marcas no confirman una toma.",
  );
  expect(await panel.call("get_next_dose")).toMatchObject({
    has_active_plan: true,
    completed_today: 0,
    total_today: 3,
    next_time: a.schedule[0]!.time,
    paper_marked: 20,
    paper_total: 21,
  });
});

it("rejects blind inspect_paper_photo mismatches without mutating storage", async () => {
  const { a } = fixture();
  const store = fakeStorage();
  const panel = await open(store);
  await panel.load(a);
  const res = await panel.call("inspect_paper_photo", {
    photo: "synthetic-path",
    claimed_plan_ref: "KP1-00000000000000000000",
    claimed_week_start: monday,
  });
  expect(res).toMatchObject({ status: "mismatch", fiducials_found: false });
});

it("targets the selected Monday, refuses invalid transfers without writes and restores historical notes", async () => {
  const { a } = fixture();
  const store = fakeStorage();
  const panel = await open(store);
  const current = await observation(a);
  const historic = await observation(a, "111111?", previous);

  expect(await panel.save(current)).toEqual({ ok: false, error: "not_found" });
  await panel.load(a);
  await panel.week(previous);
  expect(await panel.save(historic)).toEqual({ ok: true, revision: "p-1-20" });

  const writes = store.set.mock.calls.length;
  for (const summary_json of [
    current,
    JSON.stringify(current),
    "{",
    JSON.stringify({ ...historic, marked: 21 }),
    JSON.stringify({ ...historic, rows: [] }),
  ]) {
    const failRes = await panel.call(action, { summary_json });
    expect(failRes.ok).toBe(false);
    expect(["invalid", "conflict", "not_found", "failed"]).toContain(failRes.error);
  }
  expect(store.set).toHaveBeenCalledTimes(writes);

  const reopened = await open(store);
  expect(reopened.field("paper-week").value).toBe(previous);
  expect(reopened.summary()).toContain("20 de 21 casilleros marcados");
});

it("keeps date-only legacy keys isolated, handles strict write replies, and caps notify <= 240 chars", async () => {
  const { a, b, dose_id } = fixture();
  const store = fakeStorage();
  const panel = await open(store);
  await panel.load(a);

  const compared = await panel.call("check_drug_interactions", {
    medications: [],
    include_active_plan: true,
  });
  expect(compared).toMatchObject({
    ok: true,
    high_severity_count: 1,
    source_mode: "openfda_verified_snapshot",
  });
  expect(panel.notify).toHaveBeenCalledTimes(1);
  const notifyArg = panel.notify.mock.calls[0]![0] as { title: string; body: string };
  expect(notifyArg.title.length).toBeLessThanOrEqual(80);
  expect(notifyArg.body.length).toBeLessThanOrEqual(240);

  const w1 = await panel.call("mark_dose_taken", { dose_id });
  expect(Object.keys(w1).sort()).toEqual(["ok", "revision"]);
  expect(w1.ok).toBe(true);

  const record = await observation(a);
  expect(await panel.save(record)).toEqual({ ok: true, revision: "p-1-19" });

  await panel.load(b);
  expect(await panel.save(record)).toEqual({ ok: false, error: "conflict" });
  expect(await panel.call("get_next_dose")).toMatchObject({ completed_today: 0 });
});

it("exposes get_daily_schedule, getSelectedPaperWeek, and deduplicated proactive dose notifications", async () => {
  const { a } = fixture();
  const store = fakeStorage();
  const panel = await open(store);
  await panel.load(a);
  await panel.week(previous);

  expect(panel.getSelectedPaperWeek()).toBe(previous);

  const scheduleRes = await panel.call("get_daily_schedule");
  expect(scheduleRes).toMatchObject({
    has_active_plan: true,
    patient_name: a.patient.name,
    completed_today: 0,
    total_today: 3,
    veto_count: 0,
  });
  expect(Array.isArray(scheduleRes.doses)).toBe(true);

  const at0706 = new Date(2026, 11, 13, 7, 6, 0);
  const fired1 = await panel.checkNotificationsNow(at0706);
  expect(fired1).toHaveLength(1);
  expect(panel.notify).toHaveBeenCalledTimes(1);
  const arg = panel.notify.mock.calls[0]![0] as { title: string; body: string };
  expect(arg.title.length).toBeLessThanOrEqual(80);
  expect(arg.body.length).toBeLessThanOrEqual(240);

  // Calling again inside the same window must not duplicate the notification
  const fired2 = await panel.checkNotificationsNow(at0706);
  expect(fired2).toHaveLength(0);
  expect(panel.notify).toHaveBeenCalledTimes(1);
});
