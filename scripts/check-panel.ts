/**
 * Deska SDK v8 Community Panel integrity verifier (pnpm check:panel).
 * Validates panels/kairos/panel.json manifest invariants, core.bundle.js artifact presence,
 * zero network exfiltration policy, and strict MCP action schemas (no forbidden output key).
 */
import fs from "node:fs/promises";
import path from "node:path";
import { runInNewContext } from "node:vm";

interface PanelAction {
  name: string;
  description: string;
  kind: string;
  input: {
    type?: string;
    properties?: Record<string, unknown>;
    required?: string[];
  };
  output?: unknown;
}

interface PanelManifest {
  schema?: number;
  id?: string;
  name?: string;
  sdk?: number;
  permissions?: string[];
  network?: string[];
  contributes?: {
    panel?: {
      entry?: string;
      scope?: string;
      size?: { width?: number; height?: number };
    };
  };
  agent?: {
    summary?: string;
    actions?: PanelAction[];
  };
}

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`Panel check failed: ${message}`);
  }
}

async function fileExistsNonEmpty(filePath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const panelDir = path.resolve(process.cwd(), "panels/kairos");
  const manifestPath = path.join(panelDir, "panel.json");

  const rawManifest = await fs.readFile(manifestPath, "utf8");
  const manifest = JSON.parse(rawManifest) as PanelManifest;

  assert(manifest.schema === 1, `Expected schema: 1, got ${String(manifest.schema)}`);
  assert(manifest.id === "kairos-med-tracker", `Expected id "kairos-med-tracker", got ${String(manifest.id)}`);
  assert(manifest.name === "Kairos", `Expected name "Kairos", got ${String(manifest.name)}`);
  assert(manifest.sdk === 8, `Expected sdk: 8, got ${String(manifest.sdk)}`);

  assert(
    Array.isArray(manifest.permissions) &&
      manifest.permissions.includes("agent") &&
      manifest.permissions.includes("notify"),
    "permissions must include 'agent' and 'notify'",
  );
  assert(
    Array.isArray(manifest.network) && manifest.network.length === 0,
    "network MUST be an empty array [] for Deska agent sandbox compliance",
  );
  assert(
    manifest.contributes?.panel?.entry === "index.html",
    "contributes.panel.entry must be 'index.html'",
  );

  const actions = manifest.agent?.actions ?? [];
  assert(actions.length === 4, `Expected 4 agent.actions, got ${actions.length}`);
  const kinds = { check_drug_interactions: "read", get_next_dose: "read", mark_dose_taken: "write", record_weekly_paper_summary: "write" };
  for (const [name, kind] of Object.entries(kinds)) {
    const action = actions.find((a) => a.name === name);
    assert(action, `Missing required MCP action: ${name}`);
    assert(!("output" in action!), `Action '${name}' must NOT declare forbidden 'output' key`);
    assert(
      action!.kind === kind,
      `Action '${name}' must have kind '${kind}'`,
    );
    assert(
      action!.input && action!.input.type === "object",
      `Action '${name}' input schema must be type 'object'`,
    );
  }

  const paper = actions.find(a => a.name === "record_weekly_paper_summary")!.input;
  const summary = paper.properties?.summary_json as { type?: string } | undefined;
  assert(summary?.type === "string" && Object.keys(paper.properties ?? {}).length === 1 &&
    paper.required?.length === 1 && paper.required[0] === "summary_json", "Paper write must require only summary_json (string)");

  const checkAction = actions.find((a) => a.name === "check_drug_interactions")!;
  const medsProp = checkAction.input.properties?.medications as { minItems?: number } | undefined;
  assert(
    medsProp?.minItems === 1,
    "check_drug_interactions.input.properties.medications.minItems must be 1",
  );
  assert(
    Boolean(checkAction.input.properties?.include_active_plan),
    "check_drug_interactions must expose include_active_plan boolean",
  );

  const requiredFiles = ["panel.json", "core.bundle.js", "app.js", "actions.js"];
  for (const rel of requiredFiles) {
    const full = path.join(panelDir, rel);
    assert(await fileExistsNonEmpty(full), `Required panel file missing or empty: panels/kairos/${rel}`);
  }

  const bundleSource = await fs.readFile(path.join(panelDir, "core.bundle.js"), "utf8");
  assert(bundleSource.includes("KairosCore"), "core.bundle.js must expose KairosCore global");
  const core = runInNewContext(`${bundleSource}\nKairosCore`, { TextEncoder, TextDecoder }, { timeout: 2000 });
  for (const name of ["getPaperPlanRef", "currentPaperWeek", "isPaperWeek", "createPaperSheet", "parseWeeklyPaperRecord", "verifyWeeklyPaperRecord", "countPaperMarks"]) {
    assert(typeof core[name] === "function", `core.bundle.js is missing KairosCore.${name}`);
  }
  assert(
    bundleSource.length < 2_000_000,
    `core.bundle.js unexpectedly large (${bundleSource.length} bytes)`,
  );

  const uiFiles = ["index.html", "styles.css", "icon.svg"];
  for (const rel of uiFiles) {
    assert(
      await fileExistsNonEmpty(path.join(panelDir, rel)),
      `Required panel UI asset missing or empty: panels/kairos/${rel}`,
    );
  }

  const indexHtml = await fs.readFile(path.join(panelDir, "index.html"), "utf8");
  assert(
    /<ul\b[^>]*id="schedule-list"/i.test(indexHtml),
    "panels/kairos/index.html must declare #schedule-list as a <ul> element",
  );
  assert(
    /<ul\b[^>]*id="alerts-list"/i.test(indexHtml),
    "panels/kairos/index.html must declare #alerts-list as a <ul> element",
  );

  const stylesCss = await fs.readFile(path.join(panelDir, "styles.css"), "utf8");
  assert(
    stylesCss.includes(".dose-item") && stylesCss.includes(".dose-check-btn"),
    "panels/kairos/styles.css must define .dose-item and .dose-check-btn to match app.js DOM",
  );

  console.log(
    `[OK] panels/kairos manifest, DOM/CSS contract & bundle exports verified (sdk=8, network=[], actions=4, bundle=${Math.round(bundleSource.length / 1024)} KB)`,
  );
  console.log(`[OK] All panel UI assets present: ${uiFiles.join(", ")}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
