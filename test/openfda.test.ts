/**
 * Unit and opt-in LIVE_FDA=1 integration tests for the 2-stage openFDA interaction engine.
 * Verifies anti-combo filtering, EPC pharmacologic class matching, discriminated union outcomes,
 * bidirectional pair deduplication, and verified offline snapshot fallback.
 */
import { describe, expect, it } from "vitest";
import {
  DEMO_MEDICATIONS,
  buildDemoCarePlan,
  checkInteractionsCore,
  findRawInteractions,
  lookupOpenFdaLabel,
  selectSingleIngredientLabel,
  type SingleIngredientLabel,
} from "@/core";

describe("selectSingleIngredientLabel (anti-combo filter)", () => {
  it("rejects Butalbital/Aspirin and Sitagliptin/Metformin combo labels in favor of mono-ingredient labels", () => {
    const pickedAspirin = selectSingleIngredientLabel(
      [
        {
          set_id: "combo-butalbital",
          drug_interactions: ["Barbiturate interaction text..."],
          openfda: {
            generic_name: ["BUTALBITAL, ASPIRIN, AND CAFFEINE"],
            substance_name: ["BUTALBITAL", "ASPIRIN", "CAFFEINE"],
          },
        },
        {
          set_id: "mono-aspirin",
          drug_interactions: ["Increased risk of bleeding with anticoagulants such as warfarin."],
          openfda: {
            generic_name: ["ASPIRIN"],
            substance_name: ["ASPIRIN"],
            pharm_class_epc: ["Nonsteroidal Anti-inflammatory Drug [EPC]"],
          },
        },
      ],
      "aspirin",
    );

    expect(pickedAspirin?.setId).toBe("mono-aspirin");

    const pickedMetformin = selectSingleIngredientLabel(
      [
        {
          set_id: "combo-sitagliptin",
          drug_interactions: ["Sitagliptin combo text"],
          openfda: {
            generic_name: ["SITAGLIPTIN AND METFORMIN HYDROCHLORIDE"],
            substance_name: ["SITAGLIPTIN", "METFORMIN HYDROCHLORIDE"],
          },
        },
        {
          set_id: "mono-metformin",
          drug_interactions: ["Carbonic anhydrase inhibitors increase risk of lactic acidosis."],
          openfda: {
            generic_name: ["METFORMIN HYDROCHLORIDE"],
            substance_name: ["METFORMIN HYDROCHLORIDE"],
          },
        },
      ],
      "metformin",
    );

    expect(pickedMetformin?.setId).toBe("mono-metformin");
  });
});

describe("lookupOpenFdaLabel discriminated union", () => {
  it("returns not_found on HTTP 404 without fabricating data", async () => {
    const fakeFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ error: { code: "NOT_FOUND" } }), { status: 404 });

    const res = await lookupOpenFdaLabel("xyzfakeingredient", { fetchImpl: fakeFetch });
    expect(res).toEqual({ status: "not_found" });
  });

  it("returns error when network fails and snapshot fallback is disabled", async () => {
    const failingFetch: typeof fetch = async () => new Response("rate limited", { status: 429 });

    const res = await lookupOpenFdaLabel("losartan", {
      fetchImpl: failingFetch,
      disableSnapshotFallback: true,
    });
    expect(res.status).toBe("error");
    if (res.status === "error") {
      expect(res.httpStatus).toBe(429);
    }
  });

  it("falls back automatically to openfda_verified_snapshot on transient live error", async () => {
    const failingFetch: typeof fetch = async () => {
      throw new Error("socket hang up");
    };

    const res = await lookupOpenFdaLabel("losartan", { fetchImpl: failingFetch });
    expect(res.status).toBe("found");
    if (res.status === "found") {
      expect(res.sourceMode).toBe("openfda_verified_snapshot");
      expect(res.label.setId.length).toBeGreaterThan(10);
      expect(res.label.sourceUrl).toContain("dailymed.nlm.nih.gov");
    }
  });
});

describe("2-stage EPC matching & bidirectional deduplication (real harvested snapshot)", () => {
  it("detects Losartan + Ibuprofen via NSAID pharmacologic class citing real section 7.3", async () => {
    const report = await checkInteractionsCore(DEMO_MEDICATIONS, { offlineOnly: true });
    expect(report.sourceMode).toBe("openfda_verified_snapshot");

    const losartanIbuprofen = report.interactions.find(
      (i) => i.id === "int-ibuprofen-losartan",
    );
    expect(losartanIbuprofen).toBeDefined();
    expect(losartanIbuprofen?.severity).toBe("alta");
    expect(losartanIbuprofen?.matchedBy).toBe("pharm_class");
    expect(losartanIbuprofen?.sourceUrl).toContain("dailymed.nlm.nih.gov");
    expect(losartanIbuprofen?.setId).toBeTruthy();
    expect(losartanIbuprofen?.summaryForDoctor.startsWith("Preguntar al médico: ")).toBe(true);
    expect(losartanIbuprofen?.rawExcerpt?.toLowerCase()).toContain("nsaid");
  });

  it("detects Warfarin + Aspirin, Omeprazole + Clopidogrel, and Losartan + Naproxen offline", async () => {
    const pairs: Array<[string, string]> = [
      ["warfarin", "aspirin"],
      ["omeprazole", "clopidogrel"],
      ["losartan", "naproxen"],
    ];

    for (const [a, b] of pairs) {
      const report = await checkInteractionsCore(
        [
          { brandName: a, activeIngredientEs: a, activeIngredientEn: a, dosage: "10 mg" },
          { brandName: b, activeIngredientEs: b, activeIngredientEn: b, dosage: "10 mg" },
        ],
        { offlineOnly: true },
      );
      expect(report.interactions.length, `Expected interaction for ${a} + ${b}`).toBeGreaterThanOrEqual(1);
      expect(report.interactions[0]?.summaryForDoctor.startsWith("Preguntar al médico: ")).toBe(true);
    }
  });

  it("deduplicates reciprocal (A->B and B->A) hits into a single highest-severity alert", () => {
    const labels = new Map<
      string,
      { label: SingleIngredientLabel; sourceMode: "openfda_verified_snapshot" }
    >([
      [
        "warfarin",
        {
          sourceMode: "openfda_verified_snapshot",
          label: {
            genericName: "warfarin",
            labelGenericName: "WARFARIN",
            substanceNames: ["warfarin"],
            setId: "set-warfarin",
            effectiveTime: "20250101",
            sourceUrl: "https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=set-warfarin",
            pharmClassEpc: ["Vitamin K Antagonist [EPC]"],
            drugInteractions: "Concomitant aspirin causes major bleeding risk.",
            warnings: "",
          },
        },
      ],
      [
        "aspirin",
        {
          sourceMode: "openfda_verified_snapshot",
          label: {
            genericName: "aspirin",
            labelGenericName: "ASPIRIN",
            substanceNames: ["aspirin"],
            setId: "set-aspirin",
            effectiveTime: "20250101",
            sourceUrl: "https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=set-aspirin",
            pharmClassEpc: ["Platelet Aggregation Inhibitor [EPC]"],
            drugInteractions: "Monitor cautiously with warfarin.",
            warnings: "",
          },
        },
      ],
    ]);

    const matches = findRawInteractions(
      [
        { activeIngredientEs: "Warfarina", activeIngredientEn: "warfarin" },
        { activeIngredientEs: "Aspirina", activeIngredientEn: "aspirin" },
      ],
      labels,
    );

    expect(matches).toHaveLength(1);
    expect(matches[0]?.id).toBe("int-aspirin-warfarin");
    expect(matches[0]?.severity).toBe("alta");
  });

  it("buildDemoCarePlan embeds the real verified openFDA interaction synchronously", () => {
    const plan = buildDemoCarePlan();
    expect(plan.interactions.some((i) => i.id === "int-ibuprofen-losartan")).toBe(true);
  });
});

describe.runIf(process.env.LIVE_FDA === "1")("LIVE_FDA=1 integration against api.fda.gov", () => {
  it(
    "detects Losartan + Ibuprofen and Warfarin + Aspirin live from api.fda.gov",
    async () => {
      const demoLive = await checkInteractionsCore([
        { brandName: "Losartán", activeIngredientEs: "Losartán", activeIngredientEn: "losartan", dosage: "50 mg" },
        { brandName: "Ibuprofeno", activeIngredientEs: "Ibuprofeno", activeIngredientEn: "ibuprofen", dosage: "400 mg" },
      ]);
      expect(demoLive.sourceMode).toBe("openfda_live");
      expect(demoLive.interactions.some((i) => i.id === "int-ibuprofen-losartan")).toBe(true);

      const bleedingLive = await checkInteractionsCore([
        { brandName: "Warfarina", activeIngredientEs: "Warfarina", activeIngredientEn: "warfarin", dosage: "5 mg" },
        { brandName: "Aspirina", activeIngredientEs: "Aspirina", activeIngredientEn: "aspirin", dosage: "100 mg" },
      ]);
      expect(bleedingLive.interactions.some((i) => i.id === "int-aspirin-warfarin")).toBe(true);
    },
    25_000,
  );
});
