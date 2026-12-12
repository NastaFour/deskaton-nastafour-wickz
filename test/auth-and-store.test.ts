import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from "@/server/auth";
import { fileCareStore, toLocalDateKey } from "@/server/care-store";

describe("auth crypto and persistent family care store", () => {
  let tempDir = "";
  const prevDir = process.env.KAIROS_DATA_DIR;

  beforeAll(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "kairos-store-test-"));
    process.env.KAIROS_DATA_DIR = tempDir;
  });

  afterAll(async () => {
    if (prevDir === undefined) {
      delete process.env.KAIROS_DATA_DIR;
    } else {
      process.env.KAIROS_DATA_DIR = prevDir;
    }
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it("hashes passwords with scrypt and signs/verifies HMAC session tokens", async () => {
    const hash = hashPassword("familia-segura-2026");
    expect(verifyPassword("familia-segura-2026", hash)).toBe(true);
    expect(verifyPassword("clave-incorrecta", hash)).toBe(false);

    const token = await signSessionToken("user-abc-123");
    expect(await verifySessionToken(token)).toEqual({ userId: "user-abc-123" });
    expect(await verifySessionToken(`${token}tampered`)).toBeNull();
  });

  it("seeds Familia Martínez demo with 2 profiles, 3-day logs, and low-stock Losartán", async () => {
    const demo = await fileCareStore.getOrCreateDemoUser();
    expect(demo.authenticated).toBe(true);
    expect(demo.user?.displayName).toBe("Familia Martínez");
    expect(demo.plans).toHaveLength(2);

    const elenaPlan = demo.plans.find((p) => p.label.includes("Doña Elena"));
    expect(elenaPlan).toBeDefined();
    const losartan = elenaPlan!.plan.medications.find((m) => m.activeIngredientEn === "losartan");
    expect(elenaPlan!.medStock[losartan!.id]!.pillsRemaining).toBe(2);
    expect((demo.doseLogs[elenaPlan!.id] ?? []).length).toBeGreaterThan(5);
  });

  it("registers a user, persists dose checkmarks + notes, and decrements/restores pill stock", async () => {
    const demo = await fileCareStore.getOrCreateDemoUser();
    const registered = await fileCareStore.registerUser({
      email: "lopez@ejemplo.mx",
      password: "mi-clave-segura",
      displayName: "Familia López",
    });
    expect(registered.user?.email).toBe("lopez@ejemplo.mx");

    const authed = await fileCareStore.authenticateUser({
      email: "lopez@ejemplo.mx",
      password: "mi-clave-segura",
    });
    expect(authed.user?.id).toBe(registered.user?.id);

    const sourcePlan = demo.plans[0]!;
    const savedState = await fileCareStore.savePlanForUser(authed.user!.id, {
      plan: sourcePlan.plan,
      planRef: sourcePlan.planRef,
      label: "Abuela Rosa",
    });
    const savedId = savedState.activePlanId!;
    const firstDose = savedState.plans[0]!.plan.schedule[0]!;
    const firstMedId = firstDose.medications[0]!.medicationId;
    const beforePills = savedState.plans[0]!.medStock[firstMedId]!.pillsRemaining;

    const today = toLocalDateKey(new Date());
    const afterMark = await fileCareStore.toggleDoseLog(authed.user!.id, {
      savedPlanId: savedId,
      dateKey: today,
      doseId: firstDose.id,
      status: "taken",
      note: "Con agua tibia",
    });

    expect(afterMark.plans[0]!.medStock[firstMedId]!.pillsRemaining).toBe(beforePills - 1);
    expect(afterMark.doseLogs[savedId]).toEqual([
      expect.objectContaining({
        dateKey: today,
        doseId: firstDose.id,
        status: "taken",
        note: "Con agua tibia",
      }),
    ]);

    // Unmarking restores pill inventory cleanly on disk.
    const afterUnmark = await fileCareStore.toggleDoseLog(authed.user!.id, {
      savedPlanId: savedId,
      dateKey: today,
      doseId: firstDose.id,
      status: "taken",
    });
    expect(afterUnmark.plans[0]!.medStock[firstMedId]!.pillsRemaining).toBe(beforePills);
    expect(afterUnmark.doseLogs[savedId]).toHaveLength(0);
  });

  it("deduplicates by label, renames, deletes contingency history, and deletes profiles", async () => {
    const demo = await fileCareStore.getOrCreateDemoUser();
    const user = await fileCareStore.registerUser({
      email: "garcia@ejemplo.mx",
      password: "clave-garcia-2026",
      displayName: "Familia García",
    });

    const p1 = await fileCareStore.savePlanForUser(user.user!.id, {
      plan: demo.plans[0]!.plan,
      planRef: "KP1-TEST-A",
      label: "Mamá",
    });
    // Saving again with same normalized label ("mamá") updates in place rather than duplicating.
    const p2 = await fileCareStore.savePlanForUser(user.user!.id, {
      plan: demo.plans[1]!.plan,
      planRef: "KP1-TEST-B",
      label: "mamá",
    });
    expect(p2.plans).toHaveLength(1);
    const savedId = p2.plans[0]!.id;

    const renamed = await fileCareStore.renamePlan(user.user!.id, savedId, "Abuela Lucía");
    expect(renamed.plans[0]!.label).toBe("Abuela Lucía");
    expect(renamed.plans[0]!.plan.patient.name).toBe("Abuela Lucía");

    const withHist = await fileCareStore.appendContingencyDecision(user.user!.id, savedId, {
      id: "cont-del-1",
      createdAt: new Date().toISOString(),
      dateKey: toLocalDateKey(new Date()),
      kind: "symptom_or_extra",
      userInput: "Prueba",
      headline: "Registro de prueba",
      riskLevel: "bajo",
      actionTaken: "Nota.",
      adjustedSlots: [],
      appliedToToday: false,
    });
    expect(withHist.contingencyLog[savedId]).toHaveLength(1);

    const afterDelHist = await fileCareStore.deleteContingencyDecision(
      user.user!.id,
      savedId,
      "cont-del-1",
    );
    expect(afterDelHist.contingencyLog[savedId]).toHaveLength(0);

    const afterDelPlan = await fileCareStore.deletePlan(user.user!.id, savedId);
    expect(afterDelPlan.plans).toHaveLength(0);
    expect(afterDelPlan.activePlanId).toBeNull();
  });

  it("persists custom classification categories and dual-audience memory notes", async () => {
    const demo = await fileCareStore.getOrCreateDemoUser();
    const user = await fileCareStore.registerUser({
      email: "mendoza@ejemplo.mx",
      password: "clave-mendoza-2026",
      displayName: "Familia Mendoza",
    });

    const savedState = await fileCareStore.savePlanForUser(user.user!.id, {
      plan: demo.plans[0]!.plan,
      planRef: "KP1-MEM-TEST",
      label: "Mamá Mendoza",
    });
    const savedId = savedState.activePlanId!;

    const withCats = await fileCareStore.saveCustomCategories(user.user!.id, savedId, [
      "Presión arterial",
      "Preferencias",
    ]);
    expect(withCats.plans[0]!.customCategories).toEqual(["Presión arterial", "Preferencias"]);

    const withNote = await fileCareStore.addMemoryNote(user.user!.id, savedId, {
      id: "mem-test-1",
      createdAt: new Date().toISOString(),
      dateKey: toLocalDateKey(new Date()),
      text: "Prefiere agua tibia en la mañana",
      category: "Preferencias",
      audience: "both",
      source: "user",
    });
    expect(withNote.plans[0]!.memoryNotes).toHaveLength(1);

    const afterDel = await fileCareStore.deleteMemoryNote(user.user!.id, savedId, "mem-test-1");
    expect(afterDel.plans[0]!.memoryNotes).toHaveLength(0);
  });
});
