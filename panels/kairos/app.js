/**
 * Deska Community Panel controller for Kairos (SDK v8, network: []).
 * Daily completions and weekly paper observations have independent plan-scoped storage keys.
 * Only the current selection may publish an asynchronous read or write into the panel.
 */
(function initKairosPanel() {
  const PLAN_STORAGE_KEY = "kairos:carePlan";
  const memoryFallback = new Map();
  const pending = new Map();
  let planChange = 0;
  let appliedPlanChange = -1;

  const state = {
    plan: null,
    planRef: null,
    paper: null,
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

  function withStorageKey(key, operation) {
    const next = (pending.get(key) || Promise.resolve()).catch(() => {}).then(operation);
    pending.set(key, next);
    return next.finally(() => { if (pending.get(key) === next) pending.delete(key); });
  }

  async function storageGet(key) {
    if (window.deska && window.deska.storage && typeof window.deska.storage.get === "function") {
      return window.deska.storage.get(key);
    }
    return memoryFallback.has(key) ? memoryFallback.get(key) : null;
  }

  async function storageSet(key, value, requireHost = false) {
    if (window.deska && window.deska.storage && typeof window.deska.storage.set === "function") {
      await window.deska.storage.set(key, value);
      return;
    }
    if (requireHost) throw new Error("El almacenamiento de Deska no está disponible.");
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

  function parseTakenMap(saved) {
    if (typeof saved === "string") {
      try { saved = JSON.parse(saved); } catch { return {}; }
    }
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  }

  async function syncToday(doseId) {
    const { plan, planRef } = state, takenDateKey = getLocalDateKey();
    if (!plan) return { plan, takenDateKey, takenMap: {} };
    const key = `kairos:taken:v2:${planRef}:${takenDateKey}`;
    return withStorageKey(key, async () => {
      let takenMap = parseTakenMap(await storageGet(key));
      const alreadyTaken = doseId && Object.hasOwn(takenMap, doseId) && Boolean(takenMap[doseId]);
      if (doseId && !alreadyTaken) {
        takenMap = { ...takenMap, [doseId]: new Date().toISOString() };
        await storageSet(key, takenMap);
      }
      if (plan === state.plan && takenDateKey === getLocalDateKey()) Object.assign(state, { takenMap, takenDateKey });
      return { plan, takenDateKey, takenMap, alreadyTaken };
    });
  }

  function hasPaperStorage() {
    const storage = window.deska?.storage;
    return typeof storage?.get === "function" && typeof storage.set === "function";
  }

  function showPaper(view, message) {
    if (state.paper !== view) return;
    if ($("paper-week")) $("paper-week").value = view.week;
    if ($("paper-summary")) $("paper-summary").textContent = message;
  }

  async function accessPaper(view, candidate) {
    const sheet = await view.sheet, writing = candidate !== undefined;
    const key = `kairos:paper:v1:${sheet.planRef}:${sheet.weekStart}`;
    return withStorageKey(key, async () => {
      if (state.paper !== view) throw new Error("El plan o la semana seleccionados han cambiado.");
      const value = writing ? candidate : await storageGet(key);
      if (!writing && value == null) {
        showPaper(view, "Sin registro de papel para esta semana.");
        return;
      }
      const record = getCore().verifyWeeklyPaperRecord(sheet, !writing && typeof value === "string" ? JSON.parse(value) : value);
      if (writing) {
        try { await storageSet(key, record, true); } catch { throw new Error("No se pudo guardar el resumen en Deska."); }
      }
      const counts = getCore().countPaperMarks(record);
      showPaper(view, `${counts.marked} de ${counts.total} casilleros marcados. En blanco: ${counts.blank}. Sin determinar: ${counts.unknown}. Las marcas no confirman una toma.`);
      return { ok: true, planRef: sheet.planRef, weekStart: sheet.weekStart, ...counts };
    });
  }

  async function readPaper(view) {
    if (!view?.sheet) return;
    try { await accessPaper(view); } catch { showPaper(view, "No se pudo leer el resumen de esta semana."); }
  }

  function selectPaperWeek(week) {
    const { plan, planRef } = state, core = getCore();
    if (!plan) return;
    if (week !== undefined && !core.isPaperWeek(week)) {
      $("paper-week").value = state.paper.week;
      showToast("Selecciona el lunes de la semana de la hoja.");
      return;
    }
    const view = { week: week || core.currentPaperWeek() };
    state.paper = view;
    if (!hasPaperStorage()) return showPaper(view, "Abre el panel en Deska para consultar o guardar un resumen.");
    showPaper(view, "Buscando el resumen de la semana…");
    const key = `kairos:paper-week:v1:${planRef}`;
    view.sheet = withStorageKey(key, async () => {
      if (week) await storageSet(key, week, true);
      else {
        const saved = await storageGet(key);
        if (core.isPaperWeek(saved)) {
          view.week = saved;
          showPaper(view, "Buscando el resumen de la semana…");
        }
      }
      return core.createPaperSheet(plan, view.week);
    });
    return readPaper(view);
  }

  async function recordWeeklyPaperSummary(text) {
    if (!state.paper) await booted;
    if (!state.paper) throw new Error("Carga primero el plan de la hoja.");
    if (!hasPaperStorage() || !state.paper.sheet) throw new Error("Se necesita el almacenamiento de Deska para guardar el resumen.");
    let value;
    try {
      if (typeof text !== "string") throw new Error();
      value = JSON.parse(text);
    } catch { throw new Error("El resumen de papel no tiene el formato esperado."); }
    return accessPaper(state.paper, value);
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

  async function activatePlan(plan, persist, sourceMessage, change = ++planChange) {
    const planRef = plan && await getCore().getPaperPlanRef(plan);
    const reads = await withStorageKey(PLAN_STORAGE_KEY, async () => {
      if (change < appliedPlanChange) return null;
      if (persist) {
        if (plan) await storageSet(PLAN_STORAGE_KEY, plan);
        else await storageDelete(PLAN_STORAGE_KEY);
      }
      appliedPlanChange = change;
      Object.assign(state, { plan, planRef, takenMap: {}, takenDateKey: "", paper: null });
      const paperRead = selectPaperWeek();
      renderFullView();
      return [syncToday(), paperRead];
    });
    if (reads) await Promise.all(reads);
    if (change === appliedPlanChange) {
      renderFullView();
      if (sourceMessage && change === planChange) showToast(sourceMessage);
    }
    return plan;
  }

  async function setPlan(plan, sourceMessage) {
    return activatePlan(getCore().CarePlanSchema.parse(plan), true, sourceMessage);
  }

  async function markDoseTaken(doseId) {
    if (!state.plan) {
      return { ok: false, error: "no_active_plan" };
    }
    const dose = state.plan.schedule.find((d) => d.id === doseId);
    if (!dose) {
      return { ok: false, error: "unknown_dose_id" };
    }

    const { plan, takenMap, alreadyTaken, takenDateKey } = await syncToday(doseId);
    if (!alreadyTaken && plan === state.plan && takenDateKey === getLocalDateKey()) {
      renderFullView();
      showToast(`Toma de las ${dose.time} marcada como completada.`);
    }
    return {
      ok: true, alreadyTaken, doseId, takenAt: takenMap[doseId],
      nextInfo: getCore().getNextDose(plan, takenMap, new Date()),
    };
  }

  async function importRawText(rawText) {
    const change = ++planChange;
    const core = getCore();
    const plan = await core.decodePlanToken(await rawText);
    await activatePlan(plan, true, `Plan de ${plan.patient.name} cargado en Kairos.`, change);
    const tokenInput = $("input-paste-token");
    if (tokenInput && change === planChange) tokenInput.value = "";
  }

  function bindDomEvents() {
    const week = $("paper-week");
    if (week) week.addEventListener("change", () => selectPaperWeek(week.value));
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
          await importRawText(file.text());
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
        void activatePlan(null, true, "Plan eliminado del panel.");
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
      if (!state.plan) await booted;
      let snapshot;
      do { snapshot = await syncToday(); } while (snapshot.plan !== state.plan || snapshot.takenDateKey !== getLocalDateKey());
      return { plan: snapshot.plan, takenMap: { ...snapshot.takenMap }, takenDateKey: snapshot.takenDateKey };
    },
    setPlan,
    markDoseTaken,
    recordWeeklyPaperSummary,
    refresh: async () => { await Promise.all([syncToday(), readPaper(state.paper)]); renderFullView(); },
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

    try {
      const saved = await storageGet(PLAN_STORAGE_KEY);
      if (saved && appliedPlanChange < 0) {
        const plan = typeof saved === "string" ? await getCore().decodePlanToken(saved) : getCore().CarePlanSchema.parse(saved);
        await activatePlan(plan, false, undefined, 0);
      }
    } catch {
      showToast("No se pudo abrir el plan guardado.");
    }
    renderFullView();

    state.tickTimer = setInterval(async () => {
      const todayKey = getLocalDateKey(new Date());
      if (state.plan && state.takenDateKey !== todayKey) {
        await syncToday();
        renderFullView();
      } else {
        renderCountdownOnly();
      }
    }, 1000);
  }

  const booted = document.readyState === "loading"
    ? new Promise(resolve => document.addEventListener("DOMContentLoaded", resolve)).then(bootstrap)
    : bootstrap();
})();
