/**
 * Deska SDK v8 Community Panel MCP action handler for KairosBy (network: []).
 * Registers deska.on("agent.action") before app.js calls deska.ready(), enforces strict
 * Deska 2.9.0 read output schemas, strict write { ok, revision?, error? } replies,
 * deska.notify 80/240 character limits, and blind paper-photo inspection.
 */
(function initKairosActions() {
  const ALLOWED_WRITE_ERRORS = new Set(["invalid", "conflict", "not_found", "failed"]);

  function getCore() {
    if (!window.KairosCore) {
      throw new Error("KairosCore bundle no disponible.");
    }
    return window.KairosCore;
  }

  function clampText(text, maxLen) {
    const cleaned = String(text || "").replace(/\s+/g, " ").trim();
    if (cleaned.length <= maxLen) return cleaned;
    return maxLen <= 1 ? cleaned.slice(0, maxLen) : `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
  }

  function mapWriteErrorCode(rawError, fallback) {
    if (typeof rawError === "string" && ALLOWED_WRITE_ERRORS.has(rawError)) {
      return rawError;
    }
    if (rawError === "no_active_plan" || rawError === "unknown_dose_id" || rawError === "patient_not_found") {
      return "not_found";
    }
    if (rawError === "mismatch" || rawError === "plan_changed") {
      return "conflict";
    }
    if (rawError === "missing_dose_id" || rawError === "invalid_json" || rawError === "invalid_record") {
      return "invalid";
    }
    return fallback || "failed";
  }

  async function notifyHighSeverity(alerts) {
    if (!window.deska || typeof window.deska.notify !== "function") return;
    const top = alerts[0];
    if (!top) return;
    const title = clampText(`KairosBy · Alerta (${top.drugsInvolved.join(" + ")})`, 80);
    const body = clampText(top.summaryForDoctor, 240);
    try {
      await window.deska.notify({ title, body });
    } catch {
      try {
        await window.deska.notify(clampText(`${title}: ${body}`, 240));
      } catch {
        // Notification channel denied or unavailable inside standalone test context.
      }
    }
  }

  async function handleCheckDrugInteractions(input) {
    const core = getCore();
    const rawList = Array.isArray(input && input.medications) ? input.medications : [];
    const includeActivePlan = input && input.include_active_plan !== false;

    const mergedByKey = new Map();
    let activeAllergies = [];

    if (includeActivePlan && window.KairosPanel) {
      const { plan } = await window.KairosPanel.getState();
      if (plan && Array.isArray(plan.patient?.allergies)) {
        activeAllergies = plan.patient.allergies;
      }
      if (plan && Array.isArray(plan.medications)) {
        for (const med of plan.medications) {
          const key = core.normalizeIngredientName(
            med.activeIngredientEn || med.activeIngredientEs || med.brandName,
          );
          if (key && !mergedByKey.has(key)) {
            mergedByKey.set(key, {
              id: med.id || `med-${key}`,
              brandName: med.brandName,
              activeIngredientEs: med.activeIngredientEs,
              activeIngredientEn: key,
              dosage: med.dosage,
              frequencyHours: med.frequencyHours ?? 24,
              timesPerDay: med.timesPerDay ?? 1,
              intakeCondition: med.intakeCondition || "indistinto",
            });
          }
        }
      }
    }

    for (const rawName of rawList) {
      const cleaned = String(rawName || "").trim();
      if (!cleaned) continue;
      const key = core.normalizeIngredientName(cleaned) || cleaned.toLowerCase();
      if (!mergedByKey.has(key)) {
        mergedByKey.set(key, {
          id: `query-${key}`,
          brandName: cleaned,
          activeIngredientEs: cleaned,
          activeIngredientEn: key,
          dosage: "por confirmar",
          frequencyHours: 24,
          timesPerDay: 1,
          intakeCondition: "indistinto",
        });
      }
    }

    const drugsToCheck = Array.from(mergedByKey.values());
    if (drugsToCheck.length < 2) {
      return {
        ok: false,
        interactions: [],
        allergy_alerts: [],
        high_severity_count: 0,
        unverified_count: drugsToCheck.length,
        source_mode: "insufficient_input",
        disclaimer: clampText(core.CLINICAL_DISCLAIMER, 300),
      };
    }

    const report = await core.checkInteractionsCore(drugsToCheck, { offlineOnly: true });
    const allergyConflicts =
      typeof core.checkAllergyConflicts === "function" && activeAllergies.length > 0
        ? core.checkAllergyConflicts(activeAllergies, drugsToCheck)
        : [];
    const highAlerts = report.interactions.filter((a) => a.severity === "alta");

    if (highAlerts.length > 0) {
      await notifyHighSeverity(highAlerts);
    } else if (allergyConflicts.length > 0) {
      await notifyHighSeverity([
        {
          drugsInvolved: [allergyConflicts[0].allergy, allergyConflicts[0].medicationName],
          summaryForDoctor: allergyConflicts[0].summaryForDoctor,
        },
      ]);
    }

    return {
      ok: true,
      interactions: report.interactions.slice(0, 20).map((item) => ({
        pair: clampText(item.drugsInvolved.join(" + "), 120),
        severity: item.severity,
        summary: clampText(item.summaryForDoctor, 300),
      })),
      allergy_alerts: allergyConflicts.slice(0, 10).map((c) => clampText(c.summaryForDoctor, 240)),
      high_severity_count:
        highAlerts.length + allergyConflicts.filter((c) => c.severity === "alta").length,
      unverified_count: report.unverifiedMedications.length,
      source_mode: report.sourceMode || "openfda_verified_snapshot",
      disclaimer: clampText(core.CLINICAL_DISCLAIMER, 300),
    };
  }

  async function handleGetNextDose(input) {
    const core = getCore();
    const baseEmpty = {
      has_active_plan: false,
      completed_today: 0,
      total_today: 0,
      active_alert_count: 0,
      disclaimer: clampText(core.CLINICAL_DISCLAIMER, 300),
    };
    if (!window.KairosPanel) return baseEmpty;

    const state = await window.KairosPanel.getState();
    const { plan, takenMap } = state;
    if (!plan) return baseEmpty;

    const requestedPatientId =
      input && typeof input.patient_id === "string" ? input.patient_id.trim() : "";
    if (requestedPatientId && requestedPatientId !== plan.patient.id) {
      return baseEmpty;
    }

    const nextInfo = core.getNextDose(plan, takenMap, new Date());
    const paperState = state.paperCounts
      ? {
          paper_week: clampText(state.paperWeek || "", 16),
          paper_marked: state.paperCounts.marked,
          paper_total: state.paperCounts.total,
        }
      : {};

    return {
      has_active_plan: true,
      patient_id: clampText(plan.patient.id, 80),
      patient_name: clampText(plan.patient.name, 120),
      plan_ref: clampText(state.planRef || "", 32),
      ...(nextInfo.nextDose
        ? {
            next_dose_id: clampText(nextInfo.nextDose.id, 80),
            next_time: clampText(nextInfo.nextDose.time, 16),
            next_block: clampText(nextInfo.nextDose.block, 24),
            next_medications: clampText(
              nextInfo.nextDose.medications.map((m) => `${m.name} ${m.dosage}`).join(" · "),
              300,
            ),
          }
        : {}),
      ...(nextInfo.minutesUntil !== null && nextInfo.minutesUntil !== undefined
        ? { minutes_until: Math.max(0, Math.min(1440, Math.round(nextInfo.minutesUntil))) }
        : {}),
      is_tomorrow: Boolean(nextInfo.isTomorrow),
      completed_today: nextInfo.completedToday,
      total_today: nextInfo.totalToday,
      active_alert_count: (plan.interactions || []).length,
      ...paperState,
      disclaimer: clampText(core.CLINICAL_DISCLAIMER, 300),
    };
  }

  async function handleInspectPaperPhoto(input) {
    const core = getCore();
    if (!window.KairosPanel) {
      return {
        status: "no_active_plan",
        fiducials_found: false,
        reconciled_rows: [],
        discrepancies: ["El panel no está listo."],
        marked: 0,
        blank: 0,
        unknown: 0,
      };
    }

    const { plan } = await window.KairosPanel.getState();
    if (!plan || !plan.schedule || plan.schedule.length === 0) {
      return {
        status: "no_active_plan",
        fiducials_found: false,
        reconciled_rows: [],
        discrepancies: ["No hay un plan activo cargado en el panel."],
        marked: 0,
        blank: 0,
        unknown: 0,
      };
    }

    const safeInput = input && typeof input === "object" ? input : {};
    const claimedRef = String(safeInput.claimed_plan_ref || "").trim().toUpperCase();
    const claimedWeek = String(safeInput.claimed_week_start || "").trim();
    const activeWeek = window.KairosPanel.getSelectedPaperWeek
      ? window.KairosPanel.getSelectedPaperWeek()
      : core.currentPaperWeek();

    if (!core.isPaperWeek(claimedWeek)) {
      return {
        status: "mismatch",
        plan_ref: clampText(claimedRef, 32),
        week_start: clampText(claimedWeek, 16),
        fiducials_found: false,
        reconciled_rows: [],
        discrepancies: ["La fecha de lunes leída de la foto no es válida."],
        marked: 0,
        blank: 0,
        unknown: 0,
      };
    }

    const expectedSheet = await core.createPaperSheet(plan, activeWeek);
    if (claimedRef !== expectedSheet.planRef || claimedWeek !== expectedSheet.weekStart) {
      return {
        status: "mismatch",
        plan_ref: clampText(expectedSheet.planRef, 32),
        week_start: clampText(expectedSheet.weekStart, 16),
        fiducials_found: false,
        reconciled_rows: [],
        discrepancies: [
          clampText(
            `La foto (${claimedRef || "sin ref"} / ${claimedWeek}) no coincide con el plan o semana activos.`,
            120,
          ),
        ],
        marked: 0,
        blank: 0,
        unknown: 0,
      };
    }

    if (typeof core.inspectDeskaPaperBlob === "function") {
      return core.inspectDeskaPaperBlob({
        sheet: expectedSheet,
        photoBlob: input.photo,
        agentRows: Array.isArray(input.agent_rows) ? input.agent_rows : [],
        rowAnchors: Array.isArray(input.row_anchors) ? input.row_anchors : [],
        deskaFiles: window.deska && window.deska.files ? window.deska.files : null,
      });
    }

    return {
      status: "needs_rephoto",
      plan_ref: expectedSheet.planRef,
      week_start: expectedSheet.weekStart,
      fiducials_found: false,
      reconciled_rows: [],
      discrepancies: ["Muestreador de imagen aún inicializándose."],
      marked: 0,
      blank: 0,
      unknown: 0,
    };
  }

  async function handleMarkDoseTaken(input) {
    if (!window.KairosPanel) {
      return { ok: false, error: "failed" };
    }
    const doseId = input && typeof input.dose_id === "string" ? input.dose_id.trim() : "";
    if (!doseId) {
      return { ok: false, error: "invalid" };
    }

    const result = await window.KairosPanel.markDoseTaken(doseId);
    if (!result.ok) {
      return { ok: false, error: mapWriteErrorCode(result.error, "not_found") };
    }

    const revision = clampText(result.revision || `d-${doseId}`, 64).replace(/[^A-Za-z0-9._-]/g, "_");
    return {
      ok: true,
      revision,
    };
  }

  async function handleRecordWeeklyPaperSummary(input) {
    if (!window.KairosPanel) {
      return { ok: false, error: "failed" };
    }
    if (!input || typeof input.summary_json !== "string" || Object.keys(input).length !== 1) {
      return { ok: false, error: "invalid" };
    }
    try {
      const saved = await window.KairosPanel.recordWeeklyPaperSummary(input.summary_json);
      const revision = clampText(saved && saved.revision ? saved.revision : "p-1", 64).replace(
        /[^A-Za-z0-9._-]/g,
        "_",
      );
      return { ok: true, revision };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("no corresponde") || msg.includes("cambiado")) {
        return { ok: false, error: "conflict" };
      }
      if (msg.includes("Carga primero")) {
        return { ok: false, error: "not_found" };
      }
      if (msg.includes("formato") || msg.includes("resumen")) {
        return { ok: false, error: "invalid" };
      }
      return { ok: false, error: "failed" };
    }
  }

  async function handleGetDailySchedule(input) {
    const core = getCore();
    const emptyReply = {
      has_active_plan: false,
      completed_today: 0,
      total_today: 0,
      doses: [],
      veto_count: 0,
      active_alert_count: 0,
      disclaimer: clampText(core.CLINICAL_DISCLAIMER, 300),
    };
    if (!window.KairosPanel) return emptyReply;

    const state = await window.KairosPanel.getState();
    const { plan, takenMap } = state;
    if (!plan) return emptyReply;

    const requestedPatientId =
      input && typeof input.patient_id === "string" ? input.patient_id.trim() : "";
    if (requestedPatientId && requestedPatientId !== plan.patient.id) {
      return emptyReply;
    }

    const schedule = Array.isArray(plan.schedule) ? plan.schedule : [];
    const doses = schedule.slice(0, 12).map((dose) => ({
      dose_id: clampText(dose.id, 80),
      time: clampText(dose.time, 16),
      block: clampText((core.BLOCK_LABELS && core.BLOCK_LABELS[dose.block]) || dose.block, 24),
      medications: clampText(
        (dose.medications || []).map((m) => `${m.name} ${m.dosage}`).join(" · "),
        240,
      ),
      taken: Boolean(takenMap && takenMap[dose.id]),
    }));

    return {
      has_active_plan: true,
      patient_name: clampText(plan.patient.name, 120),
      plan_ref: clampText(state.planRef || "", 32),
      completed_today: doses.filter((d) => d.taken).length,
      total_today: doses.length,
      doses,
      veto_count: Array.isArray(plan.scheduleVetoes) ? plan.scheduleVetoes.length : 0,
      active_alert_count: Array.isArray(plan.interactions) ? plan.interactions.length : 0,
      disclaimer: clampText(core.CLINICAL_DISCLAIMER, 300),
    };
  }

  async function dispatchAgentAction(event) {
    const callId = event && (event.callId || event.id);
    const actionName = event && (event.action || event.name);
    const input = (event && (event.input || event.args)) || {};
    const isWriteAction =
      actionName === "mark_dose_taken" || actionName === "record_weekly_paper_summary";

    let result;
    try {
      if (actionName === "check_drug_interactions") {
        result = await handleCheckDrugInteractions(input);
      } else if (actionName === "get_next_dose") {
        result = await handleGetNextDose(input);
      } else if (actionName === "get_daily_schedule") {
        result = await handleGetDailySchedule(input);
      } else if (actionName === "inspect_paper_photo") {
        result = await handleInspectPaperPhoto(input);
      } else if (actionName === "mark_dose_taken") {
        result = await handleMarkDoseTaken(input);
      } else if (actionName === "record_weekly_paper_summary") {
        result = await handleRecordWeeklyPaperSummary(input);
      } else {
        result = isWriteAction
          ? { ok: false, error: "invalid" }
          : {
              ok: false,
              error: "unknown_action",
              action: actionName,
            };
      }
    } catch (error) {
      result = isWriteAction
        ? { ok: false, error: "failed" }
        : {
            ok: false,
            error: "action_execution_error",
            message: error instanceof Error ? error.message : String(error),
          };
    }

    if (
      callId &&
      window.deska &&
      window.deska.agent &&
      typeof window.deska.agent.respond === "function"
    ) {
      await window.deska.agent.respond(callId, result);
    }

    return result;
  }

  window.KairosActions = { dispatchAgentAction };

  // Register listener synchronously before app.js invokes deska.ready().
  if (window.deska && typeof window.deska.on === "function") {
    window.deska.on("agent.action", (event) => {
      void dispatchAgentAction(event);
    });
  }
})();
