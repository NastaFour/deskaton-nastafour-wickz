/**
 * Deska SDK v8 Community Panel verifier (pnpm check:panel).
 * Validates panels/kairos/panel.json strictly against Deska Desktop 2.9.0 panel-mcp rules:
 * - read actions require output; write actions forbid output
 * - schema nesting <= 4 levels; forbidden JSON Schema keywords rejected
 * - every string requires maxLength (1..4000); every array requires maxItems (1..100)
 * - script load order registers agent.action before deska.ready()
 * - runtime contract tests run cleanly inside Node vm
 */
import fs from "node:fs/promises";
import path from "node:path";
import { runInNewContext } from "node:vm";

interface SchemaNode {
  type?: string;
  properties?: Record<string, SchemaNode>;
  required?: string[];
  items?: SchemaNode;
  maxLength?: number;
  maxItems?: number;
  minimum?: number;
  maximum?: number;
  enum?: unknown[];
  format?: string;
  description?: string;
  minItems?: unknown;
  minLength?: unknown;
  pattern?: unknown;
  $ref?: unknown;
  oneOf?: unknown;
  anyOf?: unknown;
  allOf?: unknown;
  additionalProperties?: unknown;
}

interface PanelAction {
  name: string;
  description: string;
  kind: string;
  input: SchemaNode;
  output?: SchemaNode;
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

function assert(condition: unknown, message: string): asserts condition {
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

const FORBIDDEN_KEYWORDS = [
  "minItems",
  "minLength",
  "pattern",
  "$ref",
  "oneOf",
  "anyOf",
  "allOf",
] as const;

function validateSchemaNode(node: SchemaNode | undefined, loc: string, depth: number): void {
  assert(node && typeof node === "object", `${loc}: schema node missing`);
  assert(depth <= 4, `${loc}: schema nesting depth ${depth} exceeds Deska limit of 4`);

  for (const kw of FORBIDDEN_KEYWORDS) {
    assert(!(kw in node), `${loc}: forbidden JSON Schema keyword '${kw}'`);
  }

  if (node.description !== undefined) {
    assert(
      typeof node.description === "string" &&
        node.description.length >= 1 &&
        node.description.length <= 200,
      `${loc}: node description must be 1..200 chars`,
    );
  }

  switch (node.type) {
    case "object": {
      if (node.additionalProperties !== undefined) {
        assert(
          node.additionalProperties === false,
          `${loc}: additionalProperties may only be omitted or false`,
        );
      }
      const props = node.properties ?? {};
      const keys = Object.keys(props);
      assert(keys.length <= 32, `${loc}: object has ${keys.length} properties (max 32)`);
      for (const propName of keys) {
        assert(
          /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(propName),
          `${loc}: invalid property name '${propName}'`,
        );
        validateSchemaNode(props[propName], `${loc}.${propName}`, depth + 1);
      }
      if (node.required !== undefined) {
        assert(Array.isArray(node.required), `${loc}: required must be array`);
        for (const reqKey of node.required) {
          assert(reqKey in props, `${loc}: required key '${reqKey}' missing from properties`);
        }
      }
      break;
    }
    case "string": {
      assert(
        typeof node.maxLength === "number" &&
          Number.isInteger(node.maxLength) &&
          node.maxLength >= 1 &&
          node.maxLength <= 4000,
        `${loc}: string requires integer maxLength in 1..4000`,
      );
      if (node.enum !== undefined) {
        assert(!node.format, `${loc}: string enum cannot be combined with format`);
        assert(
          Array.isArray(node.enum) && node.enum.length >= 1 && node.enum.length <= 50,
          `${loc}: enum must have 1..50 items`,
        );
        for (const val of node.enum) {
          assert(
            typeof val === "string" &&
              val.length <= node.maxLength &&
              /^[A-Za-z0-9 ._-]{1,64}$/.test(val),
            `${loc}: invalid enum value '${String(val)}'`,
          );
        }
      }
      if (node.format !== undefined) {
        assert(
          node.format === "deska-image" || node.format === "deska-file",
          `${loc}: unsupported format '${node.format}'`,
        );
      }
      break;
    }
    case "array": {
      assert(
        typeof node.maxItems === "number" &&
          Number.isInteger(node.maxItems) &&
          node.maxItems >= 1 &&
          node.maxItems <= 100,
        `${loc}: array requires integer maxItems in 1..100`,
      );
      validateSchemaNode(node.items, `${loc}[]`, depth + 1);
      break;
    }
    case "integer":
    case "number": {
      assert(
        typeof node.minimum === "number" && typeof node.maximum === "number",
        `${loc}: ${node.type} requires both minimum and maximum`,
      );
      assert(node.minimum <= node.maximum, `${loc}: minimum > maximum`);
      break;
    }
    case "boolean":
      break;
    default:
      throw new Error(`Panel check failed: ${loc}: unsupported schema type '${String(node.type)}'`);
  }
}

async function main(): Promise<void> {
  const panelDir = path.resolve(process.cwd(), "panels/kairos");
  const manifestPath = path.join(panelDir, "panel.json");

  const rawManifest = await fs.readFile(manifestPath, "utf8");
  const manifest = JSON.parse(rawManifest) as PanelManifest;

  assert(manifest.schema === 1, `Expected schema: 1, got ${String(manifest.schema)}`);
  assert(
    manifest.id === "kairos-med-tracker",
    `Expected id "kairos-med-tracker", got ${String(manifest.id)}`,
  );
  assert(manifest.name === "KairosBy", `Expected name "KairosBy", got ${String(manifest.name)}`);
  assert(manifest.sdk === 8, `Expected sdk: 8, got ${String(manifest.sdk)}`);

  assert(
    Array.isArray(manifest.permissions) &&
      manifest.permissions.includes("agent") &&
      manifest.permissions.includes("notify"),
    "permissions must include 'agent' and 'notify'",
  );
  assert(
    Array.isArray(manifest.network) && manifest.network.length === 0,
    "network MUST be [] for Deska MCP panel compliance",
  );
  assert(
    manifest.contributes?.panel?.entry === "index.html",
    "contributes.panel.entry must be 'index.html'",
  );

  const summary = manifest.agent?.summary ?? "";
  assert(
    summary.length >= 1 && summary.length <= 200 && !/[\r\n]/.test(summary),
    `agent.summary must be 1..200 chars single-line (got ${summary.length})`,
  );

  const actions = manifest.agent?.actions ?? [];
  assert(
    actions.length >= 4 && actions.length <= 16,
    `Expected 4..16 agent.actions, got ${actions.length}`,
  );

  const expectedKinds: Record<string, "read" | "write"> = {
    get_next_dose: "read",
    get_daily_schedule: "read",
    check_drug_interactions: "read",
    inspect_paper_photo: "read",
    mark_dose_taken: "write",
    record_weekly_paper_summary: "write",
  };

  for (const [name, kind] of Object.entries(expectedKinds)) {
    const action = actions.find((a) => a.name === name);
    assert(action, `Missing required MCP action: ${name}`);
    assert(
      /^[a-z][a-z0-9_]{0,39}$/.test(action.name),
      `Invalid action name '${action.name}'`,
    );
    assert(
      action.description.length >= 1 &&
        action.description.length <= 300 &&
        !/[\r\n]/.test(action.description),
      `Action '${name}' description must be 1..300 chars single-line (got ${action.description.length})`,
    );
    assert(action.kind === kind, `Action '${name}' must have kind '${kind}'`);
    assert(action.input?.type === "object", `Action '${name}' input must be type 'object'`);
    validateSchemaNode(action.input, `${name}.input`, 1);

    if (kind === "read") {
      assert(action.output?.type === "object", `Read action '${name}' MUST declare output object`);
      validateSchemaNode(action.output, `${name}.output`, 1);
    } else {
      assert(!("output" in action), `Write action '${name}' MUST NOT declare output`);
    }
  }

  const requiredFiles = ["panel.json", "core.bundle.js", "app.js", "actions.js"];
  for (const rel of requiredFiles) {
    assert(
      await fileExistsNonEmpty(path.join(panelDir, rel)),
      `Required panel file missing or empty: panels/kairos/${rel}`,
    );
  }

  const bundleSource = await fs.readFile(path.join(panelDir, "core.bundle.js"), "utf8");
  assert(bundleSource.includes("KairosCore"), "core.bundle.js must expose KairosCore global");
  const core = runInNewContext(
    `${bundleSource}\nKairosCore`,
    { TextEncoder, TextDecoder },
    { timeout: 2000 },
  ) as Record<string, unknown>;
  for (const name of [
    "getPaperPlanRef",
    "currentPaperWeek",
    "isPaperWeek",
    "createPaperSheet",
    "parseWeeklyPaperRecord",
    "verifyWeeklyPaperRecord",
    "countPaperMarks",
    "findDueNotificationTriggers",
    "buildUpcomingNotifications",
  ]) {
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
  const actionsIdx = indexHtml.indexOf("./actions.js");
  const appIdx = indexHtml.indexOf("./app.js");
  assert(
    actionsIdx !== -1 && appIdx !== -1 && actionsIdx < appIdx,
    "panels/kairos/index.html must load ./actions.js before ./app.js so agent.action registers prior to deska.ready()",
  );

  const stylesCss = await fs.readFile(path.join(panelDir, "styles.css"), "utf8");
  assert(
    stylesCss.includes(".dose-item") && stylesCss.includes(".dose-check-btn"),
    "panels/kairos/styles.css must define .dose-item and .dose-check-btn to match app.js DOM",
  );

  console.log(
    `[OK] panels/kairos Deska 2.9.0 MCP manifest, schemas, load order & bundle verified (sdk=8, network=[], actions=${actions.length}, bundle=${Math.round(bundleSource.length / 1024)} KB)`,
  );
  console.log(`[OK] All panel UI assets present: ${uiFiles.join(", ")}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
