/**
 * Deska SDK v8 Dex MCP action handler for Kairos (network: [], offline verified openFDA snapshot).
 * Handles check_drug_interactions (with include_active_plan + deska.notify on high severity),
 * get_next_dose, mark_dose_taken and a separate verified weekly paper observation write.
 */
(function initKairosActions() {
  function getCore() {
    if (!window.KairosCore) {
      throw new Error("KairosCore bundle no disponible.");
    }
    return window.KairosCore;
  }

  async function notifyHighSeverity(alerts) {
    if (!window.deska || typeof window.deska.notify !== "function") return;
    const top = alerts[0];
    if (!top) return;
    const title = `Kairos · Alerta openFDA (${top.drugsInvolved.join(" + ")})`;
    const body = top.summaryForDoctor;
    try {
      await window.deska.notify({ title, body });
    } catch {
      try {
        await window.deska.notify(`${title}: ${body}`);
      } catch {
        // Permission denied or notification channel unavailable: degrade silently.
      }
    }
  }

  async function handleCheckDrugInteractions(input) {
    const core = getCore();
    const rawList = Array.isArray(input && input.medications) ? input.medications : [];
    const includeActivePlan = input && input.include_active_plan !== false;

    const mergedByKey = new Map();

    if (includeActivePlan && window.KairosPanel) {
      const { plan } = await window.KairosPanel.getState();
      if (plan && Array.isArray(plan.medications)) {
        for (const med of plan.medications) {
          const key = core.normalizeIngredientName(
            med.activeIngredientEn || med.activeIngredientEs || med.brandName,
          );
          if (key && !mergedByKey.has(key)) {
            mergedByKey.set(key, {
              brandName: med.brandName,
              activeIngredientEs: med.activeIngredientEs,
              activeIngredientEn: key,
              dosage: med.dosage,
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
          brandName: cleaned,
          activeIngredientEs: cleaned,
          activeIngredientEn: key,
          dosage: "por confirmar",
        });
      }
    }

    const drugsToCheck = Array.from(mergedByKey.values());
    if (drugsToCheck.length < 2) {
      return {
        ok: false,
        error: "needs_at_least_two_or_active_plan",
        message:
          "Se requieren al menos dos medicamentos o un plan activo en Kairos para comparar interacciones.",
        disclaimer: core.CLINICAL_DISCLAIMER,
      };
    }

    const report = await core.checkInteractionsCore(drugsToCheck, { offlineOnly: true });
    const highAlerts = report.interactions.filter((a) => a.severity === "alta");
    if (highAlerts.length > 0) {
      await notifyHighSeverity(highAlerts);
    }

    return {
      ok: true,
      checkedMedications: drugsToCheck.map((d) => d.activeIngredientEs),
      interactions: report.interactions,
      highSeverityCount: highAlerts.length,
      unverifiedMedications: report.unverifiedMedications,
      sourceMode: report.sourceMode,
      disclaimer: core.CLINICAL_DISCLAIMER,
    };
  }

  async function handleGetNextDose(input) {
    const core = getCore();
    if (!window.KairosPanel) {
      return {
        hasActivePlan: false,
        reason: "panel_not_ready",
        disclaimer: core.CLINICAL_DISCLAIMER,
      };
    }

    const { plan, takenMap } = await window.KairosPanel.getState();
    if (!plan) {
      return {
        hasActivePlan: false,
        reason: "no_active_plan",
        disclaimer: core.CLINICAL_DISCLAIMER,
      };
    }

    const requestedPatientId =
      input && typeof input.patient_id === "string" ? input.patient_id.trim() : "";
    if (requestedPatientId && requestedPatientId !== plan.patient.id) {
      return {
        hasActivePlan: false,
        reason: "patient_not_found",
        activePatientId: plan.patient.id,
        disclaimer: core.CLINICAL_DISCLAIMER,
      };
    }

    const nextInfo = core.getNextDose(plan, takenMap, new Date());
    return {
      hasActivePlan: true,
      patientId: plan.patient.id,
      patientName: plan.patient.name,
      nextDose: nextInfo.nextDose,
      minutesUntil: nextInfo.minutesUntil,
      isTomorrow: nextInfo.isTomorrow,
      completedToday: nextInfo.completedToday,
      totalToday: nextInfo.totalToday,
      activeAlertCount: (plan.interactions || []).length,
      disclaimer: core.CLINICAL_DISCLAIMER,
    };
  }

  async function handleMarkDoseTaken(input) {
    const core = getCore();
    if (!window.KairosPanel) {
      return { ok: false, error: "panel_not_ready", disclaimer: core.CLINICAL_DISCLAIMER };
    }

    const doseId = input && typeof input.dose_id === "string" ? input.dose_id.trim() : "";
    if (!doseId) {
      return { ok: false, error: "missing_dose_id", disclaimer: core.CLINICAL_DISCLAIMER };
    }

    const result = await window.KairosPanel.markDoseTaken(doseId);
    if (!result.ok) {
      const { plan } = await window.KairosPanel.getState();
      return {
        ok: false,
        error: result.error,
        validDoseIds: plan ? plan.schedule.map((d) => d.id) : [],
        disclaimer: core.CLINICAL_DISCLAIMER,
      };
    }

    return {
      ok: true,
      alreadyTaken: Boolean(result.alreadyTaken),
      doseId: result.doseId,
      takenAt: result.takenAt,
      completedToday: result.nextInfo ? result.nextInfo.completedToday : 0,
      totalToday: result.nextInfo ? result.nextInfo.totalToday : 0,
      nextDose: result.nextInfo ? result.nextInfo.nextDose : null,
      minutesUntilNext: result.nextInfo ? result.nextInfo.minutesUntil : null,
      isTomorrow: result.nextInfo ? result.nextInfo.isTomorrow : false,
      disclaimer: core.CLINICAL_DISCLAIMER,
    };
  }

  async function dispatchAgentAction(event) {
    const callId = event && (event.callId || event.id);
    const actionName = event && (event.action || event.name);
    const input = (event && (event.input || event.args)) || {};

    let result;
    try {
      if (actionName === "check_drug_interactions") {
        result = await handleCheckDrugInteractions(input);
      } else if (actionName === "get_next_dose") {
        result = await handleGetNextDose(input);
      } else if (actionName === "mark_dose_taken") {
        result = await handleMarkDoseTaken(input);
      } else if (actionName === "record_weekly_paper_summary") {
        if (!window.KairosPanel) throw new Error("El panel no está disponible.");
        if (Object.keys(input).length !== 1) throw new Error("Envía solo el resumen de papel verificado.");
        result = await window.KairosPanel.recordWeeklyPaperSummary(input.summary_json);
      } else {
        result = {
          ok: false,
          error: "unknown_action",
          action: actionName,
          disclaimer: window.KairosCore ? window.KairosCore.CLINICAL_DISCLAIMER : "",
        };
      }
    } catch (error) {
      result = {
        ok: false,
        error: "action_execution_error",
        message: error instanceof Error ? error.message : String(error),
        disclaimer: window.KairosCore ? window.KairosCore.CLINICAL_DISCLAIMER : "",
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

  if (window.deska && typeof window.deska.on === "function") {
    window.deska.on("agent.action", (event) => {
      void dispatchAgentAction(event);
    });
  }
})();
