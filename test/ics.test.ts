/**
 * Unit tests for RFC 5545 .ics calendar generation, COUNT duration rules, VALARM, and UTF-8 folding.
 */
import { describe, expect, it } from "vitest";
import { buildDemoCarePlan, generateCarePlanIcs } from "@/core";

const UTF8_ENCODER = new TextEncoder();

describe("generateCarePlanIcs", () => {
  it("emits RFC 5545 VCALENDAR with X-WR-TIMEZONE, COUNT on finite-duration blocks, VALARM -PT10M, and <=75 UTF-8 byte lines", () => {
    const plan = buildDemoCarePlan();
    const ics = generateCarePlanIcs(plan, {
      startDate: new Date(2026, 11, 10, 6, 0, 0),
      timeZone: "America/Mexico_City",
    });

    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("X-WR-TIMEZONE:America/Mexico_City\r\n");
    expect(ics).toContain("TRIGGER:-PT10M\r\n");

    // 14:00 dose contains ONLY Ibuprofeno (durationDays: 5) -> must emit COUNT=5
    expect(ics).toContain("RRULE:FREQ=DAILY;COUNT=5\r\n");
    // 07:15 Omeprazol has no finite duration -> infinite daily recurrence
    expect(ics).toContain("RRULE:FREQ=DAILY\r\n");

    // Verify EVERY single physical line is strictly <= 75 UTF-8 octets even with Spanish accents
    const lines = ics.split("\r\n");
    for (const line of lines) {
      const byteLength = UTF8_ENCODER.encode(line).length;
      expect(byteLength, `Line exceeded 75 UTF-8 octets: "${line}"`).toBeLessThanOrEqual(75);
    }
  });

  it("supports configurable leadMinutes and optional exact-time VALARM", () => {
    const plan = buildDemoCarePlan();
    const ics = generateCarePlanIcs(plan, {
      startDate: new Date(2026, 11, 10, 6, 0, 0),
      timeZone: "America/Mexico_City",
      leadMinutes: 15,
      includeExactAlarm: true,
    });
    expect(ics).toContain("TRIGGER:-PT15M\r\n");
    expect(ics).toContain("TRIGGER:PT0M\r\n");
  });
});
