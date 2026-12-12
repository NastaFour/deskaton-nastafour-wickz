import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildStarDemoCarePlan } from "@/core";
import { AccountProvider } from "@/ui/AccountContext";
import { KairosWorkspace } from "@/ui/KairosWorkspace";
import HomePage from "../src/app/page";

describe("public landing and studio workspace", () => {
  beforeAll(() => vi.stubGlobal("React", React));
  afterAll(() => vi.unstubAllGlobals());

  it("opens with the clean consumer hero, 1-click example, paper handoff preview, and studio link", () => {
    const page = renderToStaticMarkup(React.createElement(HomePage));
    for (const text of [
      "Ordena las medicinas de tu familia en segundos.",
      "Probar con Doña Elena",
      "Ejemplo ficticio",
      "19 de 21 casilleros marcados",
      'id="crear-hoja"',
      "Espacio de trabajo de KairosBy",
    ]) {
      expect(page.includes(text), text).toBe(true);
    }
    expect(page.includes("Datos en tu dispositivo")).toBe(false);
  });

  it("keeps multimodal photo and free-text intake reachable on the home page", () => {
    const page = renderToStaticMarkup(React.createElement(HomePage));
    expect(page.includes('type="file"')).toBe(true);
    expect(page.includes('id="kairos-free-text"')).toBe(true);
  });

  it("hydrates authenticated sessions directly into Mi Día without flashing the intake form", () => {
    const demoPlan = buildStarDemoCarePlan();
    const html = renderToStaticMarkup(
      React.createElement(AccountProvider, {
        initialState: {
          authenticated: true,
          user: {
            id: "user-ssr-1",
            email: "familia@ejemplo.mx",
            displayName: "Familia Demo",
            createdAt: "2026-12-12T08:00:00Z",
          },
          plans: [
            {
              id: "plan-ssr-1",
              label: "Doña Elena",
              planRef: "KP1-TEST1234567890ABCD",
              plan: demoPlan,
              medStock: {},
              createdAt: "2026-12-12T08:00:00Z",
              updatedAt: "2026-12-12T08:00:00Z",
            },
          ],
          activePlanId: "plan-ssr-1",
          doseLogs: { "plan-ssr-1": [] },
          contingencyLog: { "plan-ssr-1": [] },
        },
        children: React.createElement(KairosWorkspace),
      }),
    );
    expect(html).toContain("Mi Día (1)");
    expect(html).not.toContain('id="kairos-free-text"');
  });

  it("hides the top-bar Gemini API key button when server GEMINI_API_KEY is configured", () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevOverride = process.env.KAIROS_HIDE_API_KEY_BUTTON;
    try {
      delete process.env.KAIROS_HIDE_API_KEY_BUTTON;
      delete process.env.GEMINI_API_KEY;
      const publicHtml = renderToStaticMarkup(React.createElement(HomePage));
      expect(publicHtml).toContain("Clave Gemini");

      process.env.GEMINI_API_KEY = "AIzaTestServerDeployedKey123456";
      const deployHtml = renderToStaticMarkup(React.createElement(HomePage));
      expect(deployHtml).not.toContain("Clave Gemini");
    } finally {
      if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevKey;
      if (prevOverride === undefined) delete process.env.KAIROS_HIDE_API_KEY_BUTTON;
      else process.env.KAIROS_HIDE_API_KEY_BUTTON = prevOverride;
    }
  });
});
