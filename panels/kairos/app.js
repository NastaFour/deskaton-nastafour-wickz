/**
 * Deska Community Panel controller for Kairos (SDK v8, network: []).
 * Binds shared DOM contract IDs, persists CarePlan and daily adherence in deska.storage,
 * runs 1s live countdown, and handles KRS1:/JSON paste, file import, and 1-click Demo loading.
 */
(function initKairosPanel() {
  const PLAN_STORAGE_KEY = "kairos:carePlan";
  const TAKEN_PREFIX = "kairos:taken:";

  const memoryFallback = new Map();

  const state = {
    plan: null,
    takenDateKey: "",
    takenMap: {},
    toastTimer: null,
    tickTimer: null,
  };

  function getCore() {
    if (!window.KairosCore) {
      throw new Error("KairosCore bundle no cargado.");
    }
    return window.KairosCore;
  }

  function getLocalDateKey(date) {
    const d = date || new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }

  function getTakenStorageKey(dateKey) {
    return `${TAKEN_PREFIX}${dateKey}`;
  }

  async function storageGet(key) {
    if (window.deska && window.deska.storage && typeof window.deska.storage.get === "function") {
      return window.deska.storage.get(key);
    }
    return memoryFallback.has(key) ? memoryFallback.get(key) : null;
  }

  async function storageSet(key, value) {
    if (window.deska && window.deska.storage && typeof window.deska.storage.set === "function") {
      await window.deska.storage.set(key, value);
      return;
    }
    memoryFallback.set(key, value);
  }

  async function storageDelete(key) {
    if (window.deska && window.deska.storage) {
      if (typeof window.deska.storage.delete === "function") {
        await window.deska.storage.delete(key);
        return;
      }
      if (typeof window.deska.storage.remove === "function") {
        await window.deska.storage.remove(key);
        return;
      }
      if (typeof window.deska.storage.set === "function") {
        await window.deska.storage.set(key, null);
        return;
      }
    }
    memoryFallback.delete(key);
  }

  function $(id) {
    return document.getElementById(id);
  }

  function showToast(message) {
    const toast = $("status-toast");
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    toast.setAttribute("data-visible", "true");
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      toast.hidden = true;
      toast.removeAttribute("data-visible");
    }, 3600);
  }

  function formatCountdown(minutesUntil, now) {
    if (minutesUntil === null || minutesUntil === undefined) return "--:--";
    const remainingSeconds = Math.max(0, minutesUntil * 60 - now.getSeconds());
    const hours = Math.floor(remainingSeconds / 3600);
    const mins = Math.floor((remainingSeconds % 3600) / 60);
    const secs = remainingSeconds % 60;
    if (hours > 0) {
      return `${hours}h ${String(mins).padStart(2, "0")}m`;
    }
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  async function ensureTodayTakenMap() {
    const todayKey = getLocalDateKey(new Date());
    if (state.takenDateKey === todayKey) return;
    state.takenDateKey = todayKey;
    const saved = await storageGet(getTakenStorageKey(todayKey));
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      state.takenMap = saved;
    } else if (typeof saved === "string") {
      try {
        const parsed = JSON.parse(saved);
        state.takenMap = parsed && typeof parsed === "object" ? parsed : {};
      } catch {
        state.takenMap = {};
      }
    } else {
      state.takenMap = {};
    }
  }

  function renderCountdownOnly() {
    if (!state.plan) return;
    const core = getCore();
    const now = new Date();
    const info = core.getNextDose(state.plan, state.takenMap, now);

    const blockLabelEl = $("next-block-label");
    const countdownEl = $("countdown-value");
    const timeEl = $("next-dose-time");
    const medsEl = $("next-dose-meds");
    const markBtn = $("btn-mark-taken");
    const progressEl = $("today-progress");

    if (progressEl) {
      progressEl.textContent = `${info.completedToday} / ${info.totalToday} tomas hoy`;
    }

    if (!info.nextDose) {
      if (blockLabelEl) blockLabelEl.textContent = "Sin tomas programadas";
      if (countdownEl) countdownEl.textContent = "--:--";
      if (timeEl) timeEl.textContent = "";
      if (medsEl) medsEl.textContent = "No hay horarios fijos en este plan.";
      if (markBtn) {
        markBtn.disabled = true;
        markBtn.removeAttribute("data-dose-id");
      }
      return;
    }

    const blockName =
      (core.BLOCK_LABELS && core.BLOCK_LABELS[info.nextDose.block]) || info.nextDose.block;
    if (blockLabelEl) {
      blockLabelEl.textContent = info.isTomorrow ? `Mañana · ${blockName}` : `Próxima · ${blockName}`;
    }
    if (countdownEl) {
      countdownEl.textContent = formatCountdown(info.minutesUntil, now);
    }
    if (timeEl) {
      timeEl.textContent = info.isTomorrow ? `${info.nextDose.time} (mañana)` : info.nextDose.time;
    }
    if (medsEl) {
      medsEl.textContent = info.nextDose.medications
        .map((m) => `${m.name} ${m.dosage}`)
        .join(" · ");
    }
    if (markBtn) {
      markBtn.disabled = info.isTomorrow;
      markBtn.setAttribute("data-dose-id", info.nextDose.id);
      markBtn.textContent = info.isTomorrow
        ? "Tomas de hoy completadas"
        : `Marcar ${info.nextDose.time} tomada`;
    }
  }

  function renderScheduleList() {
    const listEl = $("schedule-list");
    if (!listEl || !state.plan) return;
    listEl.textContent = "";

    const core = getCore();
    for (const dose of state.plan.schedule) {
      const takenAt = state.takenMap[dose.id];
      const item = document.createElement("li");
      item.className = takenAt ? "dose-item is-taken" : "dose-item";
      item.setAttribute("data-dose-id", dose.id);

      const header = document.createElement("div");
      header.className = "dose-item-head";

      const timeSpan = document.createElement("strong");
      timeSpan.className = "dose-time";
      const blockLabel = (core.BLOCK_LABELS && core.BLOCK_LABELS[dose.block]) || dose.block;
      timeSpan.textContent = `${dose.time} · ${blockLabel}`;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dose-check-btn";
      btn.textContent = takenAt ? "Tomada" : "Marcar";
      btn.disabled = Boolean(takenAt);
      btn.addEventListener("click", () => {
        void markDoseTaken(dose.id);
      });

      header.appendChild(timeSpan);
      header.appendChild(btn);
      item.appendChild(header);

      const medsText = document.createElement("p");
      medsText.className = "dose-meds";
      medsText.textContent = dose.medications
        .map((m) => `${m.name} ${m.dosage} (${m.instruction})`)
        .join(" · ");
      item.appendChild(medsText);

      listEl.appendChild(item);
    }
  }

  function renderAlertsList() {
    const alertsEl = $("alerts-list");
    const badgeEl = $("alert-badge");
    if (!state.plan) return;

    const interactions = state.plan.interactions || [];
    const highCount = interactions.filter((i) => i.severity === "alta").length;

    if (badgeEl) {
      badgeEl.hidden = false;
      badgeEl.textContent =
        interactions.length === 0
          ? "0 alertas openFDA"
          : `${interactions.length} alerta${interactions.length === 1 ? "" : "s"} openFDA`;
      badgeEl.setAttribute("data-severity", highCount > 0 ? "alta" : interactions.length > 0 ? "moderada" : "none");
    }

    if (!alertsEl) return;
    alertsEl.textContent = "";

    if (interactions.length === 0) {
      const emptyLi = document.createElement("li");
      emptyLi.className = "alert-item is-clear";
      emptyLi.textContent = "Sin interacciones registradas en las etiquetas openFDA verificadas.";
      alertsEl.appendChild(emptyLi);
      return;
    }

    for (const alert of interactions) {
      const li = document.createElement("li");
      li.className = `alert-item severity-${alert.severity}`;

      const title = document.createElement("strong");
      title.textContent = `${alert.drugsInvolved.join(" + ")} (${alert.severity.toUpperCase()})`;

      const summary = document.createElement("p");
      summary.textContent = alert.summaryForDoctor;

      li.appendChild(title);
      li.appendChild(summary);
      alertsEl.appendChild(li);
    }
  }

  function renderFullView() {
    const emptySection = $("kairos-empty");
    const activeSection = $("kairos-active");

    if (!state.plan) {
      if (emptySection) emptySection.hidden = false;
      if (activeSection) activeSection.hidden = true;
      return;
    }

    if (emptySection) emptySection.hidden = true;
    if (activeSection) activeSection.hidden = false;

    const nameEl = $("patient-name");
    const allergiesEl = $("patient-allergies");
    if (nameEl) nameEl.textContent = state.plan.patient.name;
    if (allergiesEl) {
      const list = state.plan.patient.allergies || [];
      allergiesEl.textContent =
        list.length > 0 ? `Alergias: ${list.join(", ")}` : "Sin alergias registradas";
    }

    renderCountdownOnly();
    renderScheduleList();
    renderAlertsList();
  }

  async function setPlan(plan, sourceMessage) {
    const core = getCore();
    const validated = core.CarePlanSchema.parse(plan);
    state.plan = validated;
    await storageSet(PLAN_STORAGE_KEY, validated);
    await ensureTodayTakenMap();
    renderFullView();
    if (sourceMessage) showToast(sourceMessage);
    return validated;
  }

  async function markDoseTaken(doseId) {
    if (!state.plan) {
      return { ok: false, error: "no_active_plan" };
    }
    const dose = state.plan.schedule.find((d) => d.id === doseId);
    if (!dose) {
      return { ok: false, error: "unknown_dose_id" };
    }

    await ensureTodayTakenMap();
    const existing = state.takenMap[doseId];
    if (existing) {
      return {
        ok: true,
        alreadyTaken: true,
        doseId,
        takenAt: existing,
        nextInfo: getCore().getNextDose(state.plan, state.takenMap, new Date()),
      };
    }

    const takenAt = new Date().toISOString();
    state.takenMap = { ...state.takenMap, [doseId]: takenAt };
    await storageSet(getTakenStorageKey(state.takenDateKey), state.takenMap);
    renderFullView();
    showToast(`Toma de las ${dose.time} marcada como completada.`);

    return {
      ok: true,
      alreadyTaken: false,
      doseId,
      takenAt,
      nextInfo: getCore().getNextDose(state.plan, state.takenMap, new Date()),
    };
  }

  async function importRawText(rawText) {
    const core = getCore();
    const plan = await core.decodePlanToken(rawText);
    await setPlan(plan, `Plan de ${plan.patient.name} cargado en Kairos.`);
    const tokenInput = $("input-paste-token");
    if (tokenInput) tokenInput.value = "";
  }

  async function resetPlan() {
    state.plan = null;
    await storageDelete(PLAN_STORAGE_KEY);
    renderFullView();
    showToast("Plan eliminado del panel.");
  }

  function bindDomEvents() {
    const loadDemoBtn = $("btn-load-demo");
    if (loadDemoBtn) {
      loadDemoBtn.addEventListener("click", async () => {
        try {
          const demoPlan = getCore().buildDemoCarePlan();
          await setPlan(demoPlan, "Caso demo de Doña Elena cargado.");
        } catch (err) {
          showToast(err instanceof Error ? err.message : "No se pudo cargar el caso demo.");
        }
      });
    }

    const applyTokenBtn = $("btn-apply-token");
    const tokenInput = $("input-paste-token");
    if (applyTokenBtn && tokenInput) {
      applyTokenBtn.addEventListener("click", async () => {
        try {
          await importRawText(tokenInput.value);
        } catch (err) {
          showToast(err instanceof Error ? err.message : "Código Kairos inválido.");
        }
      });
    }

    const fileInput = $("input-import-file");
    if (fileInput) {
      fileInput.addEventListener("change", async (event) => {
        const file = event.target && event.target.files && event.target.files[0];
        if (!file) return;
        try {
          const text = await file.text();
          await importRawText(text);
        } catch (err) {
          showToast(err instanceof Error ? err.message : "Archivo JSON de Kairos inválido.");
        } finally {
          fileInput.value = "";
        }
      });
    }

    const markBtn = $("btn-mark-taken");
    if (markBtn) {
      markBtn.addEventListener("click", async () => {
        const doseId = markBtn.getAttribute("data-dose-id");
        if (!doseId) return;
        await markDoseTaken(doseId);
      });
    }

    const resetBtn = $("btn-reset-plan");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        void resetPlan();
      });
    }

    document.addEventListener("paste", async (event) => {
      const pasted = event.clipboardData ? event.clipboardData.getData("text") : "";
      const trimmed = (pasted || "").trim();
      if (!trimmed) return;
      const looksLikeKairos =
        trimmed.startsWith("KRS1:") ||
        trimmed.startsWith("KRS0:") ||
        (trimmed.startsWith("{") && trimmed.includes('"patient"') && trimmed.includes('"schedule"'));
      if (!looksLikeKairos) return;

      event.preventDefault();
      try {
        await importRawText(trimmed);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "No se pudo leer el código pegado.");
      }
    });
  }

  window.KairosPanel = {
    getState: async () => {
      await ensureTodayTakenMap();
      return {
        plan: state.plan,
        takenMap: { ...state.takenMap },
        takenDateKey: state.takenDateKey,
      };
    },
    setPlan,
    markDoseTaken,
    refresh: renderFullView,
    showToast,
  };

  async function bootstrap() {
    bindDomEvents();

    if (window.deska && typeof window.deska.ready === "function") {
      try {
        await window.deska.ready();
      } catch {
        // Allow standalone browser inspection if Deska host is absent.
      }
    }

    const savedPlan = await storageGet(PLAN_STORAGE_KEY);
    if (savedPlan) {
      try {
        const parsedPlan =
          typeof savedPlan === "string"
            ? await getCore().decodePlanToken(savedPlan)
            : getCore().CarePlanSchema.parse(savedPlan);
        state.plan = parsedPlan;
      } catch {
        state.plan = null;
      }
    }

    await ensureTodayTakenMap();
    renderFullView();

    state.tickTimer = setInterval(async () => {
      const todayKey = getLocalDateKey(new Date());
      if (state.takenDateKey !== todayKey) {
        await ensureTodayTakenMap();
        renderFullView();
      } else {
        renderCountdownOnly();
      }
    }, 1000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      void bootstrap();
    });
  } else {
    void bootstrap();
  }
})();
