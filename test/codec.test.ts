/**
 * Unit tests for KRS1:/KRS0:/JSON CarePlan token codec round-trip and Zod schema validation.
 */
import { describe, expect, it } from "vitest";
import { buildDemoCarePlan, decodePlanToken, encodePlanToken } from "@/core";

describe("CarePlan token codec (KRS1 / KRS0 / JSON)", () => {
  it("round-trips a full CarePlan via compressed KRS1: token", async () => {
    const plan = buildDemoCarePlan();
    const token = await encodePlanToken(plan);

    expect(token.startsWith("KRS1:")).toBe(true);
    const decoded = await decodePlanToken(token);
    expect(decoded).toEqual(plan);
  });

  it("decodes uncompressed KRS0: tokens and raw JSON strings", async () => {
    const plan = buildDemoCarePlan();
    const json = JSON.stringify(plan);

    const fromJson = await decodePlanToken(json);
    expect(fromJson.patient.name).toBe(plan.patient.name);

    const b64url = Buffer.from(json, "utf8").toString("base64url");
    const fromKrs0 = await decodePlanToken(`KRS0:${b64url}`);
    expect(fromKrs0.schedule).toHaveLength(plan.schedule.length);
  });

  it("rejects malformed or non-CarePlan tokens", async () => {
    await expect(decodePlanToken("INVALID:abc")).rejects.toThrow();
    await expect(decodePlanToken('{"patient":{}}')).rejects.toThrow();
  });
});
