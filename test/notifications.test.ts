import { describe, expect, it } from "vitest";
import {
  DEFAULT_REMINDER_PREFERENCE,
  buildDemoCarePlan,
  buildFamilyShareMessage,
  buildUpcomingNotifications,
  findDueNotificationTriggers,
} from "@/core";

describe("proactive medication notifications", () => {
  it("computes upcoming and due notifications respecting leadMinutes and 80/240 char Deska bounds", () => {
    const plan = buildDemoCarePlan();
    const at0704 = new Date(2026, 11, 10, 7, 4, 0);
    const upcoming = buildUpcomingNotifications(plan, {}, DEFAULT_REMINDER_PREFERENCE, at0704);

    expect(upcoming.length).toBeGreaterThanOrEqual(4);
    expect(upcoming[0]?.triggerKind).toBe("upcoming");
    expect(upcoming[0]?.time).toBe("07:15");
    expect(upcoming[0]?.title.length).toBeLessThanOrEqual(80);
    expect(upcoming[0]?.body.length).toBeLessThanOrEqual(240);
  });

  it("fires deduplicated triggers exactly when entering the lead window", () => {
    const plan = buildDemoCarePlan();
    const at0705 = new Date(2026, 11, 10, 7, 5, 30);
    const sent = new Set<string>();

    const first = findDueNotificationTriggers(plan, {}, sent, DEFAULT_REMINDER_PREFERENCE, at0705);
    expect(first).toHaveLength(1);
    expect(first[0]?.doseId).toBe("dose-manana-0715");
    expect(first[0]?.triggerKind).toBe("upcoming");

    sent.add(first[0]!.key);
    const second = findDueNotificationTriggers(plan, {}, sent, DEFAULT_REMINDER_PREFERENCE, at0705);
    expect(second).toHaveLength(0);
  });

  it("formats a clear Spanish WhatsApp/family summary with disclaimer", () => {
    const plan = buildDemoCarePlan();
    const msg = buildFamilyShareMessage(plan, { planRef: "KP1-12345" });
    expect(msg).toContain("Doña Elena Martínez");
    expect(msg).toContain("KP1-12345");
    expect(msg).toContain("07:15");
    expect(msg).toContain("Preguntar al médico:");
  });
});
