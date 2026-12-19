/**
 * Persistent family care account store backed by AES-256-GCM encrypted snapshots
 * in Upstash Redis (when UPSTASH_REDIS_REST_* / KV_REST_API_* env vars exist) or .kairos-data/db.enc.
 * Wrapped in CareStoreAdapter; migrates legacy plaintext db.json into db.enc on first local read.
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  buildDonRobertoCarePlan,
  buildStarDemoCarePlan,
  getPaperPlanRef,
} from "@/core";
import {
  syncAllergiesFromAttributes,
  type AccountStateResponse,
  type CarePlan,
  type ChatMessage,
  type ChatTokenStats,
  type ClinicalAttribute,
  type ClinicalDocument,
  type ContingencyDecisionRecord,
  type DailyDoseLogEntry,
  type FamilyMemoryNote,
  type MemoryAudience,
  type MedicationStock,
  type SavedFamilyPlan,
  type UserProfile,
} from "@/public";
import { getKairosDataDir, hashPassword, verifyPassword } from "./auth";
import {
  decryptEnvelope,
  deriveStorageKey,
  encryptEnvelope,
  writeRestrictedFile,
} from "./crypto-store";
import {
  getUpstashRedisConfig,
  redisGetEnvelope,
  redisSetEnvelope,
} from "./redis-store";

export const DEMO_EMAIL = "familia.martinez@kairosby.demo";
export const DEFAULT_CUSTOM_CATEGORIES: readonly string[] = [
  "Síntomas",
  "Ajuste horario",
  "Preferencias",
  "Estudios y citas",
  "Farmacia",
];

interface StoredUserRecord {
  profile: UserProfile;
  passwordHash: string;
  activePlanId: string | null;
  plans: SavedFamilyPlan[];
  doseLogs: Record<string, DailyDoseLogEntry[]>;
  contingencyLog: Record<string, ContingencyDecisionRecord[]>;
}

interface CareDatabaseFile {
  version: 1;
  users: Record<string, StoredUserRecord>;
  emailIndex: Record<string, string>;
}

export interface CareStoreAdapter {
  registerUser(input: {
    email: string;
    password: string;
    displayName: string;
  }): Promise<AccountStateResponse>;
  authenticateUser(input: { email: string; password: string }): Promise<AccountStateResponse>;
  getOrCreateDemoUser(): Promise<AccountStateResponse>;
  getAccountState(userId: string): Promise<AccountStateResponse | null>;
  savePlanForUser(
    userId: string,
    input: {
      savedPlanId?: string;
      plan: CarePlan;
      planRef: string;
      label?: string;
      setActive?: boolean;
      clinicalDocuments?: ClinicalDocument[];
    },
  ): Promise<AccountStateResponse>;
  setActivePlan(userId: string, savedPlanId: string): Promise<AccountStateResponse>;
  toggleDoseLog(
    userId: string,
    input: {
      savedPlanId: string;
      dateKey: string;
      doseId: string;
      status: "taken" | "skipped";
      note?: string;
    },
  ): Promise<AccountStateResponse>;
  updateMedicationStock(
    userId: string,
    input: { savedPlanId: string; medicationId: string; pillsRemaining: number },
  ): Promise<AccountStateResponse>;
  appendContingencyDecision(
    userId: string,
    savedPlanId: string,
    record: ContingencyDecisionRecord,
  ): Promise<AccountStateResponse>;
  updateSavedPlan(
    userId: string,
    savedPlanId: string,
    updater: (saved: SavedFamilyPlan) => SavedFamilyPlan,
  ): Promise<AccountStateResponse>;
  setDoseStatus(
    userId: string,
    input: {
      savedPlanId: string;
      dateKey: string;
      doseId: string;
      status: "taken" | "skipped";
      note?: string;
    },
  ): Promise<AccountStateResponse>;
  deletePlan(userId: string, savedPlanId: string): Promise<AccountStateResponse>;
  renamePlan(userId: string, savedPlanId: string, newLabel: string): Promise<AccountStateResponse>;
  deleteContingencyDecision(
    userId: string,
    savedPlanId: string,
    decisionId: string,
  ): Promise<AccountStateResponse>;
  saveCustomCategories(
    userId: string,
    savedPlanId: string,
    categories: string[],
  ): Promise<AccountStateResponse>;
  addMemoryNote(
    userId: string,
    savedPlanId: string,
    note: FamilyMemoryNote,
  ): Promise<AccountStateResponse>;
  deleteMemoryNote(
    userId: string,
    savedPlanId: string,
    noteId: string,
  ): Promise<AccountStateResponse>;
  updateMemoryNote(
    userId: string,
    savedPlanId: string,
    noteId: string,
    patch: {
      text?: string;
      category?: string;
      audience?: MemoryAudience;
      doctorRelevant?: boolean;
    },
  ): Promise<AccountStateResponse>;
  upsertClinicalAttribute(
    userId: string,
    savedPlanId: string,
    attribute: ClinicalAttribute,
  ): Promise<AccountStateResponse>;
  deleteClinicalAttribute(
    userId: string,
    savedPlanId: string,
    attributeId: string,
  ): Promise<AccountStateResponse>;
  addClinicalDocument(
    userId: string,
    savedPlanId: string,
    doc: ClinicalDocument,
  ): Promise<AccountStateResponse>;
  deleteClinicalDocument(
    userId: string,
    savedPlanId: string,
    docId: string,
  ): Promise<AccountStateResponse>;
  appendChatMessages(
    userId: string,
    savedPlanId: string,
    messages: readonly ChatMessage[],
  ): Promise<AccountStateResponse>;
  clearChatHistory(userId: string, savedPlanId: string): Promise<AccountStateResponse>;
  rolloverChatThread(
    userId: string,
    savedPlanId: string,
    compactedSummary: string,
    seedMessages?: readonly ChatMessage[],
  ): Promise<AccountStateResponse>;
  updateThreadTokenStats(
    userId: string,
    savedPlanId: string,
    stats: ChatTokenStats,
  ): Promise<AccountStateResponse>;
  commitChatTurn(
    userId: string,
    savedPlanId: string,
    input: {
      documentsToAdd?: readonly ClinicalDocument[];
      mutatedPlan?: CarePlan | null;
      syncLabelFromPlanName?: boolean;
      mutatedStock?: Record<string, MedicationStock> | null;
      mutatedMemoryNotes?: FamilyMemoryNote[] | null;
      doseStatusUpdates?: ReadonlyArray<{
        doseId: string;
        status: "taken" | "skipped";
        note?: string;
      }>;
      dateKey: string;
      contingencyDecision?: ContingencyDecisionRecord;
      appendMessages?: readonly ChatMessage[];
      rollover?: { compactedSummary: string; seedMessages: readonly ChatMessage[] };
      tokenStats?: ChatTokenStats;
    },
  ): Promise<AccountStateResponse>;
  commitContingencyTurn(
    userId: string,
    savedPlanId: string,
    input: {
      mutatedPlan?: CarePlan | null;
      skippedDoseIdsToday?: readonly string[];
      dateKey: string;
      memoryNote?: FamilyMemoryNote;
      contingencyDecision?: ContingencyDecisionRecord;
    },
  ): Promise<AccountStateResponse>;
}

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDaysLocal(base: Date, deltaDays: number): Date {
  const copy = new Date(base.getTime());
  copy.setDate(copy.getDate() + deltaDays);
  return copy;
}

function buildInitialStock(
  plan: CarePlan,
  overrides?: Record<string, number>,
): Record<string, MedicationStock> {
  const now = new Date().toISOString();
  const stock: Record<string, MedicationStock> = {};
  const scheduledCounts = new Map<string, number>();

  for (const dose of plan.schedule) {
    for (const entry of dose.medications) {
      scheduledCounts.set(entry.medicationId, (scheduledCounts.get(entry.medicationId) ?? 0) + 1);
    }
  }

  for (const med of plan.medications) {
    const perDay = scheduledCounts.get(med.id) ?? (med.timesPerDay > 0 ? med.timesPerDay : 0);
    const defaultPills = Math.max(perDay * 30, 14);
    const directOverride = overrides?.[med.id];
    const customKey =
      directOverride === undefined
        ? Object.keys(overrides ?? {}).find(
            (k) =>
              med.activeIngredientEn.toLowerCase().includes(k) ||
              med.brandName.toLowerCase().includes(k),
          )
        : undefined;
    stock[med.id] = {
      medicationId: med.id,
      pillsRemaining: directOverride ?? (customKey ? overrides![customKey]! : defaultPills),
      pillsPerDay: perDay,
      updatedAt: now,
    };
  }
  return stock;
}

function toPublicState(record: StoredUserRecord): AccountStateResponse {
  return {
    authenticated: true,
    user: record.profile,
    plans: record.plans,
    activePlanId: record.activePlanId,
    doseLogs: record.doseLogs,
    contingencyLog: record.contingencyLog,
  };
}

let writeQueue: Promise<unknown> = Promise.resolve();

interface CachedDbEntry {
  mtimeMs: number;
  size: number;
  db: CareDatabaseFile;
}

const MAX_DOSE_LOGS_PER_PLAN = 600;
const dbCacheByDir = new Map<string, CachedDbEntry>();

function pruneDoseLogs(logs: DailyDoseLogEntry[]): DailyDoseLogEntry[] {
  if (logs.length <= MAX_DOSE_LOGS_PER_PLAN) return logs;
  return logs.slice(-MAX_DOSE_LOGS_PER_PLAN);
}

function applyDoseStatusToRecord(
  record: StoredUserRecord,
  targetPlan: SavedFamilyPlan,
  input: {
    dateKey: string;
    doseId: string;
    status: "taken" | "skipped";
    note?: string;
  },
): void {
  const currentLogs = record.doseLogs[targetPlan.id] ?? [];
  const existingIdx = currentLogs.findIndex(
    (entry) => entry.dateKey === input.dateKey && entry.doseId === input.doseId,
  );
  const scheduledDose = targetPlan.plan.schedule.find((d) => d.id === input.doseId);
  const nowIso = new Date().toISOString();

  let stockDelta = 0;
  if (existingIdx >= 0) {
    const prev = currentLogs[existingIdx]!;
    if (prev.status === "taken" && input.status === "skipped") stockDelta += 1;
    if (prev.status !== "taken" && input.status === "taken") stockDelta -= 1;
    currentLogs[existingIdx] = {
      dateKey: input.dateKey,
      doseId: input.doseId,
      status: input.status,
      takenAt: nowIso,
      note: input.note?.trim() || prev.note,
    };
  } else {
    currentLogs.push({
      dateKey: input.dateKey,
      doseId: input.doseId,
      status: input.status,
      takenAt: nowIso,
      note: input.note?.trim() || undefined,
    });
    if (input.status === "taken") stockDelta -= 1;
  }

  if (stockDelta !== 0 && scheduledDose) {
    for (const entry of scheduledDose.medications) {
      const item = targetPlan.medStock[entry.medicationId];
      if (item) {
        item.pillsRemaining = Math.max(0, Math.min(999, item.pillsRemaining + stockDelta));
        item.updatedAt = nowIso;
      }
    }
    targetPlan.updatedAt = nowIso;
  }

  record.doseLogs[targetPlan.id] = pruneDoseLogs(currentLogs);
}

function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function readDb(): Promise<CareDatabaseFile> {
  const dir = path.resolve(getKairosDataDir());
  const key = await deriveStorageKey(dir);
  const redisCfg = getUpstashRedisConfig();

  if (redisCfg) {
    const rawEnc = await redisGetEnvelope(redisCfg);
    if (!rawEnc) {
      return { version: 1, users: {}, emailIndex: {} };
    }
    try {
      const decrypted = decryptEnvelope(rawEnc, key);
      const parsed = JSON.parse(decrypted) as CareDatabaseFile;
      if (parsed && parsed.version === 1 && parsed.users && parsed.emailIndex) {
        return parsed;
      }
    } catch {
      throw new Error("Integridad de almacenamiento cifrado comprometida.");
    }
    throw new Error("Integridad de almacenamiento cifrado comprometida.");
  }

  const encPath = path.join(dir, "db.enc");
  const legacyPath = path.join(dir, "db.json");

  try {
    const st = await fs.stat(encPath);
    const cached = dbCacheByDir.get(dir);
    if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
      return structuredClone(cached.db);
    }

    const rawEnc = await fs.readFile(encPath, "utf8");
    const decrypted = decryptEnvelope(rawEnc, key);
    const parsed = JSON.parse(decrypted) as CareDatabaseFile;
    if (parsed && parsed.version === 1 && parsed.users && parsed.emailIndex) {
      dbCacheByDir.set(dir, { mtimeMs: st.mtimeMs, size: st.size, db: structuredClone(parsed) });
      return parsed;
    }
  } catch (err) {
    // Only fall back to legacy db.json or empty DB when db.enc does not exist yet.
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code && code !== "ENOENT") {
      dbCacheByDir.delete(dir);
      throw new Error("No se pudo leer la base cifrada de KairosBy.");
    }
    if (!code && (await fs.stat(encPath).catch(() => null))) {
      dbCacheByDir.delete(dir);
      throw new Error("Integridad de almacenamiento cifrado comprometida.");
    }
    dbCacheByDir.delete(dir);
  }

  try {
    const legacyRaw = await fs.readFile(legacyPath, "utf8");
    const parsed = JSON.parse(legacyRaw) as CareDatabaseFile;
    if (parsed && parsed.version === 1 && parsed.users && parsed.emailIndex) {
      await writeDb(parsed);
      await fs.unlink(legacyPath).catch((err) => {
        console.warn("[kairos:store] No se pudo eliminar db.json legado:", err instanceof Error ? err.message : String(err));
      });
      return parsed;
    }
  } catch {
    // Initialize clean database on first read.
  }
  return { version: 1, users: {}, emailIndex: {} };
}

async function writeDb(db: CareDatabaseFile): Promise<void> {
  const dir = path.resolve(getKairosDataDir());
  const key = await deriveStorageKey(dir);
  const ciphertext = encryptEnvelope(JSON.stringify(db), key);
  const redisCfg = getUpstashRedisConfig();
  if (redisCfg) {
    await redisSetEnvelope(redisCfg, ciphertext);
    return;
  }

  const encPath = path.join(dir, "db.enc");
  await writeRestrictedFile(encPath, ciphertext);
  const st = await fs.stat(encPath).catch(() => null);
  if (st) {
    dbCacheByDir.set(dir, { mtimeMs: st.mtimeMs, size: st.size, db: structuredClone(db) });
  } else {
    dbCacheByDir.delete(dir);
  }
}

async function createSeedDemoRecord(): Promise<StoredUserRecord> {
  const now = new Date();
  const nowIso = now.toISOString();
  const elenaPlan = buildStarDemoCarePlan();
  const robertoPlan = buildDonRobertoCarePlan();
  const [elenaRef, robertoRef] = await Promise.all([
    getPaperPlanRef(elenaPlan),
    getPaperPlanRef(robertoPlan),
  ]);

  const elenaId = "plan-demo-elena";
  const robertoId = "plan-demo-roberto";

  const elenaSaved: SavedFamilyPlan = {
    id: elenaId,
    label: "Mamá · Doña Elena",
    planRef: elenaRef,
    plan: elenaPlan,
    medStock: buildInitialStock(elenaPlan, {
      losartan: 2,
      ibuprofen: 4,
      omeprazole: 12,
      levothyroxine: 18,
      metformin: 22,
    }),
    customCategories: [...DEFAULT_CUSTOM_CATEGORIES],
    memoryNotes: [
      {
        id: "mem-demo-1",
        createdAt: addDaysLocal(now, -1).toISOString(),
        dateKey: toLocalDateKey(addDaysLocal(now, -1)),
        text: "Prefiere tomar Eutirox con agua tibia al despertar; evita jugos cítricos en la mañana.",
        category: "Preferencias",
        audience: "both",
        source: "user",
        doctorRelevant: false,
      },
    ],
    planStartedAt: addDaysLocal(now, -3).toISOString(),
    clinicalDocuments: [],
    chatHistory: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const robertoSaved: SavedFamilyPlan = {
    id: robertoId,
    label: "Papá · Don Roberto",
    planRef: robertoRef,
    plan: robertoPlan,
    medStock: buildInitialStock(robertoPlan, {
      furosemide: 14,
      simvastatin: 20,
      metformin: 26,
    }),
    customCategories: [...DEFAULT_CUSTOM_CATEGORIES],
    memoryNotes: [],
    planStartedAt: nowIso,
    clinicalDocuments: [],
    chatHistory: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const elenaLogs: DailyDoseLogEntry[] = [];
  for (const offset of [-3, -2, -1]) {
    const dayDate = addDaysLocal(now, offset);
    const dateKey = toLocalDateKey(dayDate);
    for (let i = 0; i < elenaPlan.schedule.length; i += 1) {
      const dose = elenaPlan.schedule[i]!;
      // Realistic history: leave one evening dose unmarked 2 days ago to reflect real life.
      if (offset === -2 && i === elenaPlan.schedule.length - 1) continue;
      elenaLogs.push({
        dateKey,
        doseId: dose.id,
        status: "taken",
        takenAt: new Date(dayDate.setHours(Number(dose.time.slice(0, 2)), Number(dose.time.slice(3, 5)), 0, 0)).toISOString(),
        note: offset === -1 && i === 0 ? "Con medio vaso de agua tibia" : undefined,
      });
    }
  }

  const todayKey = toLocalDateKey(now);
  if (elenaPlan.schedule[0]) {
    elenaLogs.push({
      dateKey: todayKey,
      doseId: elenaPlan.schedule[0].id,
      status: "taken",
      takenAt: new Date(now.getTime() - 45 * 60_000).toISOString(),
      note: "Tomada en ayunas sin molestias",
    });
  }

  const initialContingency: ContingencyDecisionRecord = {
    id: "cont-demo-1",
    createdAt: addDaysLocal(now, -1).toISOString(),
    dateKey: toLocalDateKey(addDaysLocal(now, -1)),
    kind: "missed_dose",
    userInput: "Ayer se retrasó la toma de Metformina de la cena 45 minutos.",
    headline: "Toma recuperada con cena ligera sin duplicar",
    riskLevel: "bajo",
    actionTaken: "Se recorrió Metformina 850 mg a las 20:45 con la cena sin afectar la dosis de hoy.",
    adjustedSlots: [],
    doctorQuestion: "Preguntar al médico: Confirmar tolerancia gástrica de Metformina en la cena.",
    appliedToToday: false,
  };

  return {
    profile: {
      id: "user-demo-martinez",
      email: DEMO_EMAIL,
      displayName: "Familia Martínez",
      isDemo: true,
      createdAt: nowIso,
    },
    passwordHash: hashPassword("kairos-demo-2026"),
    activePlanId: elenaId,
    plans: [elenaSaved, robertoSaved],
    doseLogs: {
      [elenaId]: elenaLogs,
      [robertoId]: [],
    },
    contingencyLog: {
      [elenaId]: [initialContingency],
      [robertoId]: [],
    },
  };
}

const DUMMY_PASSWORD_HASH = hashPassword("kairosby-timing-equalizer-never-used");

function seedLegacyAllergies(
  existingAttrs: readonly ClinicalAttribute[],
  legacyAllergies: readonly string[],
): ClinicalAttribute[] {
  const out = [...existingAttrs];
  const seen = new Set(
    out.filter((a) => a.category === "allergy").map((a) => a.label.trim().toLowerCase()),
  );
  const nowIso = new Date().toISOString();
  for (const label of legacyAllergies) {
    const clean = label.trim();
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    out.push({
      id: `attr-legacy-${crypto.randomUUID().slice(0, 8)}`,
      label: clean,
      category: "allergy",
      source: "user",
      updatedAt: nowIso,
    });
  }
  return out;
}

export const fileCareStore: CareStoreAdapter = {
  registerUser({ email, password, displayName }) {
    return serialize(async () => {
      const normalizedEmail = email.trim().toLowerCase();
      const db = await readDb();
      if (db.emailIndex[normalizedEmail]) {
        throw new Error("Ya existe una cuenta registrada con ese correo.");
      }
      const userId = `user-${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const record: StoredUserRecord = {
        profile: {
          id: userId,
          email: normalizedEmail,
          displayName: displayName.trim(),
          createdAt: nowIso,
        },
        passwordHash: hashPassword(password),
        activePlanId: null,
        plans: [],
        doseLogs: {},
        contingencyLog: {},
      };
      db.users[userId] = record;
      db.emailIndex[normalizedEmail] = userId;
      await writeDb(db);
      return toPublicState(record);
    });
  },

  authenticateUser({ email, password }) {
    return serialize(async () => {
      const normalizedEmail = email.trim().toLowerCase();
      const db = await readDb();
      const userId = db.emailIndex[normalizedEmail];
      const record = userId ? db.users[userId] : undefined;
      const hashToCheck = record?.passwordHash ?? DUMMY_PASSWORD_HASH;
      const passwordOk = verifyPassword(password, hashToCheck);
      if (!record || !passwordOk) {
        throw new Error("Correo o contraseña incorrectos.");
      }
      return toPublicState(record);
    });
  },

  getOrCreateDemoUser() {
    return serialize(async () => {
      const db = await readDb();
      const existingId = db.emailIndex[DEMO_EMAIL];
      if (existingId && db.users[existingId]) {
        return toPublicState(db.users[existingId]!);
      }
      const seeded = await createSeedDemoRecord();
      db.users[seeded.profile.id] = seeded;
      db.emailIndex[DEMO_EMAIL] = seeded.profile.id;
      await writeDb(db);
      return toPublicState(seeded);
    });
  },

  getAccountState(userId) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      return record ? toPublicState(record) : null;
    });
  },

  savePlanForUser(
    userId,
    { savedPlanId, plan, planRef, label, setActive = true, clinicalDocuments },
  ) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");

      const nowIso = new Date().toISOString();
      const targetLabel = (label?.trim() || plan.patient.name).trim();
      const normalizedLabel = targetLabel.toLowerCase();
      const existingIndex =
        (savedPlanId ? record.plans.findIndex((p) => p.id === savedPlanId) : -1) >= 0
          ? record.plans.findIndex((p) => p.id === savedPlanId)
          : record.plans.findIndex(
              (p) => p.planRef === planRef || p.label.trim().toLowerCase() === normalizedLabel,
            );
      let savedId: string;

      if (existingIndex >= 0) {
        const existing = record.plans[existingIndex]!;
        savedId = existing.id;
        const resolvedLabel =
          savedPlanId && !label?.trim() ? existing.label : label?.trim() || existing.label;
        const mergedDocs =
          clinicalDocuments && clinicalDocuments.length > 0
            ? [
                ...clinicalDocuments,
                ...(existing.clinicalDocuments ?? []).filter(
                  (d) => !clinicalDocuments.some((incoming) => incoming.sha256Prefix === d.sha256Prefix),
                ),
              ].slice(0, 20)
            : existing.clinicalDocuments;
        record.plans[existingIndex] = {
          ...existing,
          planRef,
          label: resolvedLabel,
          plan,
          planStartedAt: existing.planStartedAt ?? plan.generatedAt ?? nowIso,
          ...(mergedDocs ? { clinicalDocuments: mergedDocs } : {}),
          medStock: buildInitialStock(
            plan,
            Object.fromEntries(
              Object.entries(existing.medStock).map(([id, s]) => [id, s.pillsRemaining]),
            ),
          ),
          updatedAt: nowIso,
        };
      } else {
        savedId = `plan-${crypto.randomUUID().slice(0, 8)}`;
        record.plans.unshift({
          id: savedId,
          label: targetLabel,
          planRef,
          plan,
          medStock: buildInitialStock(plan),
          customCategories: [...DEFAULT_CUSTOM_CATEGORIES],
          memoryNotes: [],
          planStartedAt: plan.generatedAt ?? nowIso,
          clinicalDocuments: clinicalDocuments ?? [],
          chatHistory: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        record.doseLogs[savedId] = [];
        record.contingencyLog[savedId] = [];
      }

      if (setActive || !record.activePlanId) {
        record.activePlanId = savedId;
      }

      await writeDb(db);
      return toPublicState(record);
    });
  },

  setActivePlan(userId, savedPlanId) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      if (!record.plans.some((p) => p.id === savedPlanId)) {
        throw new Error("Perfil familiar no encontrado.");
      }
      record.activePlanId = savedPlanId;
      await writeDb(db);
      return toPublicState(record);
    });
  },

  toggleDoseLog(userId, { savedPlanId, dateKey, doseId, status, note }) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const targetPlan = record.plans.find((p) => p.id === savedPlanId);
      if (!targetPlan) throw new Error("Plan familiar no encontrado.");

      const currentLogs = record.doseLogs[savedPlanId] ?? [];
      const existingIdx = currentLogs.findIndex(
        (entry) => entry.dateKey === dateKey && entry.doseId === doseId,
      );
      const scheduledDose = targetPlan.plan.schedule.find((d) => d.id === doseId);
      const nowIso = new Date().toISOString();

      let stockDelta = 0;
      if (existingIdx >= 0) {
        const previous = currentLogs[existingIdx]!;
        if (note !== undefined && previous.status === status) {
          currentLogs[existingIdx] = { ...previous, note: note.trim() || undefined };
        } else {
          if (previous.status === "taken") stockDelta += 1;
          currentLogs.splice(existingIdx, 1);
        }
      } else {
        currentLogs.push({
          dateKey,
          doseId,
          status,
          takenAt: nowIso,
          note: note?.trim() || undefined,
        });
        if (status === "taken") stockDelta -= 1;
      }

      if (stockDelta !== 0 && scheduledDose) {
        for (const entry of scheduledDose.medications) {
          const item = targetPlan.medStock[entry.medicationId];
          if (item) {
            item.pillsRemaining = Math.max(0, Math.min(999, item.pillsRemaining + stockDelta));
            item.updatedAt = nowIso;
          }
        }
        targetPlan.updatedAt = nowIso;
      }

      record.doseLogs[savedPlanId] = pruneDoseLogs(currentLogs);
      await writeDb(db);
      return toPublicState(record);
    });
  },

  updateMedicationStock(userId, { savedPlanId, medicationId, pillsRemaining }) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const targetPlan = record.plans.find((p) => p.id === savedPlanId);
      if (!targetPlan) throw new Error("Plan familiar no encontrado.");
      const nowIso = new Date().toISOString();
      const prev = targetPlan.medStock[medicationId];
      targetPlan.medStock[medicationId] = {
        medicationId,
        pillsRemaining: Math.max(0, Math.min(999, Math.round(pillsRemaining))),
        pillsPerDay: prev?.pillsPerDay ?? 1,
        updatedAt: nowIso,
      };
      targetPlan.updatedAt = nowIso;
      await writeDb(db);
      return toPublicState(record);
    });
  },

  appendContingencyDecision(userId, savedPlanId, decision) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      if (!record.plans.some((p) => p.id === savedPlanId)) {
        throw new Error("Plan familiar no encontrado.");
      }
      const list = record.contingencyLog[savedPlanId] ?? [];
      record.contingencyLog[savedPlanId] = [decision, ...list].slice(0, 40);
      await writeDb(db);
      return toPublicState(record);
    });
  },

  updateSavedPlan(userId, savedPlanId, updater) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const idx = record.plans.findIndex((p) => p.id === savedPlanId);
      if (idx < 0) throw new Error("Plan familiar no encontrado.");
      const nextSaved = updater(record.plans[idx]!);
      const nextPlanRef = await getPaperPlanRef(nextSaved.plan);
      record.plans[idx] = {
        ...nextSaved,
        planRef: nextPlanRef,
        updatedAt: new Date().toISOString(),
      };
      await writeDb(db);
      return toPublicState(record);
    });
  },

  setDoseStatus(userId, input) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const targetPlan = record.plans.find((p) => p.id === input.savedPlanId);
      if (!targetPlan) throw new Error("Plan familiar no encontrado.");
      applyDoseStatusToRecord(record, targetPlan, input);
      await writeDb(db);
      return toPublicState(record);
    });
  },

  deletePlan(userId, savedPlanId) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const idx = record.plans.findIndex((p) => p.id === savedPlanId);
      if (idx < 0) throw new Error("Perfil familiar no encontrado.");
      record.plans.splice(idx, 1);
      delete record.doseLogs[savedPlanId];
      delete record.contingencyLog[savedPlanId];
      if (record.activePlanId === savedPlanId) {
        record.activePlanId = record.plans[0]?.id ?? null;
      }
      await writeDb(db);
      return toPublicState(record);
    });
  },

  renamePlan(userId, savedPlanId, newLabel) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const target = record.plans.find((p) => p.id === savedPlanId);
      if (!target) throw new Error("Perfil familiar no encontrado.");
      const cleaned = newLabel.trim();
      if (!cleaned) throw new Error("Escribe un nombre válido.");
      target.label = cleaned;
      target.plan = {
        ...target.plan,
        patient: { ...target.plan.patient, name: cleaned },
      };
      target.planRef = await getPaperPlanRef(target.plan);
      target.updatedAt = new Date().toISOString();
      await writeDb(db);
      return toPublicState(record);
    });
  },

  deleteContingencyDecision(userId, savedPlanId, decisionId) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const target = record.plans.find((p) => p.id === savedPlanId);
      if (!target) throw new Error("Perfil familiar no encontrado.");
      const list = record.contingencyLog[savedPlanId] ?? [];
      record.contingencyLog[savedPlanId] = list.filter((item) => item.id !== decisionId);
      await writeDb(db);
      return toPublicState(record);
    });
  },

  saveCustomCategories(userId, savedPlanId, categories) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const target = record.plans.find((p) => p.id === savedPlanId);
      if (!target) throw new Error("Perfil familiar no encontrado.");
      const cleaned = Array.from(
        new Set(categories.map((c) => c.trim()).filter((c) => c.length >= 1 && c.length <= 40)),
      ).slice(0, 15);
      target.customCategories = cleaned;
      target.updatedAt = new Date().toISOString();
      await writeDb(db);
      return toPublicState(record);
    });
  },

  addMemoryNote(userId, savedPlanId, note) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const target = record.plans.find((p) => p.id === savedPlanId);
      if (!target) throw new Error("Perfil familiar no encontrado.");
      const prev = target.memoryNotes ?? [];
      target.memoryNotes = [note, ...prev].slice(0, 60);
      if (!target.customCategories) {
        target.customCategories = [...DEFAULT_CUSTOM_CATEGORIES];
      }
      target.updatedAt = new Date().toISOString();
      await writeDb(db);
      return toPublicState(record);
    });
  },

  deleteMemoryNote(userId, savedPlanId, noteId) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const target = record.plans.find((p) => p.id === savedPlanId);
      if (!target) throw new Error("Perfil familiar no encontrado.");
      target.memoryNotes = (target.memoryNotes ?? []).filter((n) => n.id !== noteId);
      target.updatedAt = new Date().toISOString();
      await writeDb(db);
      return toPublicState(record);
    });
  },

  updateMemoryNote(userId, savedPlanId, noteId, patch) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const target = record.plans.find((p) => p.id === savedPlanId);
      if (!target) throw new Error("Perfil familiar no encontrado.");
      const notes = target.memoryNotes ?? [];
      const idx = notes.findIndex((n) => n.id === noteId);
      if (idx < 0) throw new Error("Nota de memoria no encontrada.");
      const current = notes[idx]!;
      notes[idx] = {
        ...current,
        ...(patch.text !== undefined ? { text: patch.text.trim() } : {}),
        ...(patch.category !== undefined ? { category: patch.category.trim() } : {}),
        ...(patch.audience !== undefined ? { audience: patch.audience } : {}),
        ...(patch.doctorRelevant !== undefined ? { doctorRelevant: patch.doctorRelevant } : {}),
        updatedAt: new Date().toISOString(),
      };
      target.memoryNotes = notes;
      target.updatedAt = new Date().toISOString();
      await writeDb(db);
      return toPublicState(record);
    });
  },

  upsertClinicalAttribute(userId, savedPlanId, attribute) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const target = record.plans.find((p) => p.id === savedPlanId);
      if (!target) throw new Error("Perfil familiar no encontrado.");

      const existing = seedLegacyAllergies(
        target.plan.patient.clinicalAttributes ?? [],
        target.plan.patient.allergies,
      );
      const idx = existing.findIndex((a) => a.id === attribute.id);
      const nextAttrs =
        idx >= 0
          ? existing.map((a, i) => (i === idx ? attribute : a))
          : [...existing, attribute].slice(0, 40);

      const syncedAllergies = syncAllergiesFromAttributes(
        nextAttrs,
        target.plan.patient.allergies,
      );
      target.plan = {
        ...target.plan,
        patient: {
          ...target.plan.patient,
          clinicalAttributes: nextAttrs,
          allergies: syncedAllergies,
        },
      };
      target.planRef = await getPaperPlanRef(target.plan);
      target.updatedAt = new Date().toISOString();
      await writeDb(db);
      return toPublicState(record);
    });
  },

  deleteClinicalAttribute(userId, savedPlanId, attributeId) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const target = record.plans.find((p) => p.id === savedPlanId);
      if (!target) throw new Error("Perfil familiar no encontrado.");

      const existing = target.plan.patient.clinicalAttributes ?? [];
      const nextAttrs = existing.filter((a) => a.id !== attributeId);
      const removed = existing.find((a) => a.id === attributeId);
      const remainingAllergies =
        nextAttrs.some((a) => a.category === "allergy")
          ? syncAllergiesFromAttributes(nextAttrs)
          : removed?.category === "allergy"
            ? target.plan.patient.allergies.filter(
                (item) => item.toLowerCase() !== removed.label.toLowerCase(),
              )
            : target.plan.patient.allergies;

      target.plan = {
        ...target.plan,
        patient: {
          ...target.plan.patient,
          clinicalAttributes: nextAttrs,
          allergies: remainingAllergies,
        },
      };
      target.planRef = await getPaperPlanRef(target.plan);
      target.updatedAt = new Date().toISOString();
      await writeDb(db);
      return toPublicState(record);
    });
  },

  addClinicalDocument(userId, savedPlanId, doc) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const target = record.plans.find((p) => p.id === savedPlanId);
      if (!target) throw new Error("Perfil familiar no encontrado.");
      const prev = target.clinicalDocuments ?? [];
      const deduped = prev.filter((d) => d.sha256Prefix !== doc.sha256Prefix);
      target.clinicalDocuments = [doc, ...deduped].slice(0, 20);
      target.updatedAt = new Date().toISOString();
      await writeDb(db);
      return toPublicState(record);
    });
  },

  deleteClinicalDocument(userId, savedPlanId, docId) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const target = record.plans.find((p) => p.id === savedPlanId);
      if (!target) throw new Error("Perfil familiar no encontrado.");
      target.clinicalDocuments = (target.clinicalDocuments ?? []).filter((d) => d.id !== docId);
      target.updatedAt = new Date().toISOString();
      await writeDb(db);
      return toPublicState(record);
    });
  },

  appendChatMessages(userId, savedPlanId, messages) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const target = record.plans.find((p) => p.id === savedPlanId);
      if (!target) throw new Error("Perfil familiar no encontrado.");
      const prev = target.chatHistory ?? [];
      target.chatHistory = [...prev, ...messages].slice(-80);
      target.updatedAt = new Date().toISOString();
      await writeDb(db);
      return toPublicState(record);
    });
  },

  clearChatHistory(userId, savedPlanId) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const target = record.plans.find((p) => p.id === savedPlanId);
      if (!target) throw new Error("Perfil familiar no encontrado.");
      target.chatHistory = [];
      target.threadTokenStats = undefined;
      target.updatedAt = new Date().toISOString();
      await writeDb(db);
      return toPublicState(record);
    });
  },

  rolloverChatThread(userId, savedPlanId, compactedSummary, seedMessages = []) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const target = record.plans.find((p) => p.id === savedPlanId);
      if (!target) throw new Error("Perfil familiar no encontrado.");

      const currentThread = target.activeThreadNumber ?? 1;
      const closedCount = (target.chatHistory ?? []).length;
      const cleanSummary = compactedSummary.trim().slice(0, 2500);
      const prevArchived = target.archivedThreads ?? [];
      target.archivedThreads = [
        {
          threadNumber: currentThread,
          closedAt: new Date().toISOString(),
          messageCount: closedCount,
          summary: cleanSummary.slice(0, 2000) || "Conversación archivada sin resumen.",
        },
        ...prevArchived,
      ].slice(0, 20);
      target.compactedContextSummary = cleanSummary;
      target.activeThreadNumber = Math.min(999, currentThread + 1);
      target.chatHistory = [...seedMessages].slice(-80);
      target.threadTokenStats = {
        estimatedContextTokens: Math.ceil(cleanSummary.length / 4),
        totalTokensSavedByCache: target.threadTokenStats?.totalTokensSavedByCache ?? 0,
        updatedAt: new Date().toISOString(),
      };
      target.updatedAt = new Date().toISOString();
      await writeDb(db);
      return toPublicState(record);
    });
  },

  updateThreadTokenStats(userId, savedPlanId, stats) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const target = record.plans.find((p) => p.id === savedPlanId);
      if (!target) throw new Error("Perfil familiar no encontrado.");
      const prevSaved = target.threadTokenStats?.totalTokensSavedByCache ?? 0;
      target.threadTokenStats = {
        ...stats,
        totalTokensSavedByCache:
          stats.totalTokensSavedByCache ?? prevSaved + (stats.lastCachedTokens ?? 0),
      };
      target.updatedAt = new Date().toISOString();
      await writeDb(db);
      return toPublicState(record);
    });
  },

  commitChatTurn(userId, savedPlanId, input) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const idx = record.plans.findIndex((p) => p.id === savedPlanId);
      if (idx < 0) throw new Error("Perfil familiar no encontrado.");

      let target = record.plans[idx]!;
      const nowIso = new Date().toISOString();

      if (input.documentsToAdd && input.documentsToAdd.length > 0) {
        let docs = target.clinicalDocuments ?? [];
        for (const doc of input.documentsToAdd) {
          docs = [doc, ...docs.filter((d) => d.sha256Prefix !== doc.sha256Prefix)].slice(0, 20);
        }
        target = { ...target, clinicalDocuments: docs };
      }

      if (input.mutatedPlan) {
        const prevLabelLower = target.label.trim().toLowerCase();
        const prevPatientLower = target.plan.patient.name.trim().toLowerCase();
        const nextPatientName = input.mutatedPlan.patient.name.trim();
        const shouldSyncLabel =
          Boolean(input.syncLabelFromPlanName) &&
          Boolean(nextPatientName) &&
          nextPatientName.toLowerCase() !== prevPatientLower &&
          (prevLabelLower === prevPatientLower ||
            prevLabelLower === "mi familiar" ||
            prevLabelLower === "paciente");
        const nextPlanRef = await getPaperPlanRef(input.mutatedPlan);
        target = {
          ...target,
          plan: input.mutatedPlan,
          planRef: nextPlanRef,
          ...(shouldSyncLabel ? { label: nextPatientName } : {}),
        };
      }

      if (input.mutatedStock) {
        target = { ...target, medStock: input.mutatedStock };
      }
      if (input.mutatedMemoryNotes) {
        target = { ...target, memoryNotes: input.mutatedMemoryNotes };
      }

      record.plans[idx] = target;

      if (input.doseStatusUpdates) {
        for (const upd of input.doseStatusUpdates) {
          applyDoseStatusToRecord(record, target, {
            dateKey: input.dateKey,
            doseId: upd.doseId,
            status: upd.status,
            note: upd.note,
          });
        }
      }

      if (input.contingencyDecision) {
        const list = record.contingencyLog[savedPlanId] ?? [];
        record.contingencyLog[savedPlanId] = [input.contingencyDecision, ...list].slice(0, 40);
      }

      if (input.rollover) {
        const currentThread = target.activeThreadNumber ?? 1;
        const closedCount = (target.chatHistory ?? []).length;
        const cleanSummary = input.rollover.compactedSummary.trim().slice(0, 2500);
        const prevArchived = target.archivedThreads ?? [];
        target.archivedThreads = [
          {
            threadNumber: currentThread,
            closedAt: nowIso,
            messageCount: closedCount,
            summary: cleanSummary.slice(0, 2000) || "Conversación archivada sin resumen.",
          },
          ...prevArchived,
        ].slice(0, 20);
        target.compactedContextSummary = cleanSummary;
        target.activeThreadNumber = Math.min(999, currentThread + 1);
        target.chatHistory = [...input.rollover.seedMessages].slice(-80);
        target.threadTokenStats = {
          estimatedContextTokens: Math.ceil(cleanSummary.length / 4),
          totalTokensSavedByCache: target.threadTokenStats?.totalTokensSavedByCache ?? 0,
          updatedAt: nowIso,
        };
      } else if (input.appendMessages && input.appendMessages.length > 0) {
        target.chatHistory = [...(target.chatHistory ?? []), ...input.appendMessages].slice(-80);
      }

      if (input.tokenStats) {
        const prevSaved = target.threadTokenStats?.totalTokensSavedByCache ?? 0;
        const addedCached = input.tokenStats.lastCachedTokens ?? 0;
        target.threadTokenStats = input.rollover
          ? {
              estimatedContextTokens:
                target.threadTokenStats?.estimatedContextTokens ??
                Math.ceil(input.rollover.compactedSummary.length / 4),
              ...(input.tokenStats.lastCachedTokens !== undefined
                ? { lastCachedTokens: input.tokenStats.lastCachedTokens }
                : {}),
              ...(input.tokenStats.lastOutputTokens !== undefined
                ? { lastOutputTokens: input.tokenStats.lastOutputTokens }
                : {}),
              totalTokensSavedByCache: prevSaved + addedCached,
              updatedAt: input.tokenStats.updatedAt,
            }
          : {
              ...input.tokenStats,
              totalTokensSavedByCache:
                input.tokenStats.totalTokensSavedByCache ?? prevSaved + addedCached,
            };
      }

      target.updatedAt = nowIso;
      record.plans[idx] = target;
      await writeDb(db);
      return toPublicState(record);
    });
  },

  commitContingencyTurn(userId, savedPlanId, input) {
    return serialize(async () => {
      const db = await readDb();
      const record = db.users[userId];
      if (!record) throw new Error("Sesión no encontrada.");
      const idx = record.plans.findIndex((p) => p.id === savedPlanId);
      if (idx < 0) throw new Error("Perfil familiar no encontrado.");

      let target = record.plans[idx]!;
      const nowIso = new Date().toISOString();

      if (input.mutatedPlan) {
        const nextPlanRef = await getPaperPlanRef(input.mutatedPlan);
        target = { ...target, plan: input.mutatedPlan, planRef: nextPlanRef };
      }

      if (input.memoryNote) {
        target = {
          ...target,
          memoryNotes: [input.memoryNote, ...(target.memoryNotes ?? [])].slice(0, 60),
          customCategories: target.customCategories ?? [...DEFAULT_CUSTOM_CATEGORIES],
        };
      }

      target.updatedAt = nowIso;
      record.plans[idx] = target;

      if (input.skippedDoseIdsToday) {
        for (const skipDoseId of input.skippedDoseIdsToday) {
          applyDoseStatusToRecord(record, target, {
            dateKey: input.dateKey,
            doseId: skipDoseId,
            status: "skipped",
            note: "Omitida hoy por el Agente de Imprevistos para evitar dosis doble.",
          });
        }
      }

      if (input.contingencyDecision) {
        const list = record.contingencyLog[savedPlanId] ?? [];
        record.contingencyLog[savedPlanId] = [input.contingencyDecision, ...list].slice(0, 40);
      }

      await writeDb(db);
      return toPublicState(record);
    });
  },
};
