/**
 * Proactive Reminders & Family Alarms Studio Tab.
 * Shows live ticking countdown to next dose, browser notification permission + 1-click test,
 * customizable .ics calendar export, WhatsApp/family routine sharing, and PWA mobile readiness.
 */
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  BellRing,
  CalendarPlus,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  MessageSquareShare,
  Smartphone,
} from "lucide-react";
import {
  buildFamilyShareMessage,
  buildUpcomingNotifications,
  getNextDose,
  type NotificationPermissionState,
  type ReminderLeadMinutes,
  type ReminderPreference,
  type ScheduledNotificationPayload,
} from "@/core";
import { downloadCarePlanIcs } from "@/print/download";
import { BLOCK_LABELS, type CarePlan } from "@/public";
import { InteractiveCareCalendar } from "./InteractiveCareCalendar";
import { cn } from "./cn";
import {
  createWhatsAppShareUrl,
  sendTestDoseNotification,
  WebNotificationAdapter,
} from "./web-notifications";

interface RemindersStudioTabProps {
  plan: CarePlan;
  planRef: string;
  takenMap: Record<string, string>;
  preference: ReminderPreference;
  onPreferenceChange: (next: ReminderPreference) => void;
  onMarkDoseTaken: (doseId: string) => void;
  latestToast: ScheduledNotificationPayload | null;
  onShowFallbackToast: (payload: ScheduledNotificationPayload) => void;
}

const LEAD_OPTIONS: ReadonlyArray<{ value: ReminderLeadMinutes; label: string }> = [
  { value: 0, label: "A la hora exacta" },
  { value: 10, label: "10 min antes" },
  { value: 15, label: "15 min antes" },
  { value: 30, label: "30 min antes" },
];

function formatCountdownClock(minutesUntil: number | null, now: Date): string {
  if (minutesUntil === null) return "--:--";
  const remainingSeconds = Math.max(0, minutesUntil * 60 - now.getSeconds());
  const hours = Math.floor(remainingSeconds / 3600);
  const mins = Math.floor((remainingSeconds % 3600) / 60);
  const secs = remainingSeconds % 60;
  if (hours > 0) {
    return `${hours} h ${String(mins).padStart(2, "0")} m`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function RemindersStudioTab({
  plan,
  planRef,
  takenMap,
  preference,
  onPreferenceChange,
  onMarkDoseTaken,
  latestToast,
  onShowFallbackToast,
}: RemindersStudioTabProps) {
  const [now, setNow] = useState<Date | null>(null);
  const [permission, setPermission] = useState<NotificationPermissionState>("default");
  const [testNotice, setTestNotice] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  const adapter = useMemo(
    () => new WebNotificationAdapter(onShowFallbackToast),
    [onShowFallbackToast],
  );

  useEffect(() => {
    setNow(new Date());
    setPermission(adapter.getPermission());
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => {
      window.clearInterval(id);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, [adapter]);

  const effectiveNow = now ?? new Date(0);
  const nextInfo = getNextDose(plan, takenMap, effectiveNow);
  const upcomingQueue = useMemo(
    () => buildUpcomingNotifications(plan, takenMap, preference, effectiveNow),
    [plan, takenMap, preference, effectiveNow],
  );
  const shareText = useMemo(
    () => buildFamilyShareMessage(plan, { planRef, includeAlerts: true }),
    [plan, planRef],
  );

  const handleToggleBrowserAlerts = async () => {
    if (!preference.enabled) {
      const nextPerm = await adapter.requestPermission();
      setPermission(nextPerm);
      onPreferenceChange({ ...preference, enabled: true });
      return;
    }
    onPreferenceChange({ ...preference, enabled: false });
  };

  const handleTestNotification = async () => {
    let currentPerm = adapter.getPermission();
    if (currentPerm === "default") {
      currentPerm = await adapter.requestPermission();
      setPermission(currentPerm);
    }
    const { deliveredNative, payload } = await sendTestDoseNotification(
      plan,
      takenMap,
      preference.leadMinutes,
      adapter,
    );
    if (!payload) {
      setTestNotice("No hay tomas con horario fijo para simular un aviso.");
      return;
    }
    setTestNotice(
      deliveredNative
        ? `Notificación enviada al navegador: "${payload.title}".`
        : `Vista previa en pantalla lista (el navegador no concedió permiso nativo): "${payload.title}".`,
    );
  };

  const handleCopyWhatsApp = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopiedShare(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedShare(false), 3000);
    } catch {
      setTestNotice("Selecciona el texto del mensaje de abajo para copiarlo.");
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Hero Next-Dose Countdown + Quick Completion */}
      <section className="grid grid-cols-1 gap-5 rounded-2xl border border-accent-primary/30 bg-surface-card p-6 shadow-[var(--shadow-card)] lg:grid-cols-[1.2fr_1fr]">
        <div className="flex flex-col justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-xs font-bold text-accent-primary">
                <BellRing className="size-3.5" aria-hidden="true" />
                {nextInfo.nextDose
                  ? nextInfo.isTomorrow
                    ? `Mañana · ${BLOCK_LABELS[nextInfo.nextDose.block]}`
                    : `Próxima toma · ${BLOCK_LABELS[nextInfo.nextDose.block]}`
                  : "Sin tomas fijas"}
              </span>
              <span className="kairos-tabular rounded-full bg-surface-elevated px-3 py-1 text-xs font-bold text-fg-secondary">
                {nextInfo.completedToday} de {nextInfo.totalToday} completadas hoy
              </span>
            </div>

            {nextInfo.nextDose ? (
              <div className="mt-4 flex flex-wrap items-baseline gap-4">
                <p className="kairos-tabular text-4xl font-bold tracking-tight text-fg-primary sm:text-5xl">
                  {now ? formatCountdownClock(nextInfo.minutesUntil, now) : "--:--"}
                </p>
                <p className="kairos-tabular text-lg font-bold text-accent-primary">
                  para las {nextInfo.nextDose.time}
                  {nextInfo.isTomorrow ? " (mañana)" : ""}
                </p>
              </div>
            ) : (
              <p className="mt-4 text-base font-bold text-fg-primary">
                Todas las indicaciones actuales son solo si se necesitan.
              </p>
            )}

            {nextInfo.nextDose && (
              <ul className="mt-4 flex flex-col gap-1.5">
                {nextInfo.nextDose.medications.map((m) => (
                  <li key={m.medicationId} className="text-sm text-fg-primary">
                    <strong>{m.name}</strong> ({m.dosage}) —{" "}
                    <span className="text-fg-secondary">{m.instruction}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {nextInfo.nextDose && (
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                disabled={nextInfo.isTomorrow}
                onClick={() => nextInfo.nextDose && onMarkDoseTaken(nextInfo.nextDose.id)}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-accent-primary px-5 text-sm font-bold text-accent-foreground transition-colors hover:bg-accent-hover disabled:cursor-default disabled:opacity-60"
              >
                <CheckCircle2 className="size-4" aria-hidden="true" />
                {nextInfo.isTomorrow
                  ? "Tomas de hoy completadas"
                  : `Marcar toma de las ${nextInfo.nextDose.time}`}
              </button>
            </div>
          )}
        </div>

        {/* Browser Notification Preferences */}
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-border-subtle bg-surface-canvas p-5">
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-fg-primary">Avisos en este navegador</h3>
              <span className="rounded-full bg-surface-elevated px-2.5 py-0.5 text-[11px] font-bold text-fg-secondary">
                {permission === "granted"
                  ? "Permiso activo"
                  : permission === "denied"
                    ? "Bloqueado en navegador"
                    : permission === "unsupported"
                      ? "Solo aviso visual"
                      : "Sin activar aún"}
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-bold text-fg-secondary">Anticipación del recordatorio</span>
              <div className="grid grid-cols-2 gap-2">
                {LEAD_OPTIONS.map((opt) => {
                  const active = preference.leadMinutes === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onPreferenceChange({ ...preference, leadMinutes: opt.value })}
                      aria-pressed={active}
                      className={cn(
                        "min-h-10 cursor-pointer rounded-xl border px-3 text-xs font-bold transition-colors",
                        active
                          ? "border-accent-primary bg-accent-soft text-accent-primary"
                          : "border-border-subtle bg-surface-card text-fg-secondary hover:text-fg-primary",
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleToggleBrowserAlerts()}
              aria-pressed={preference.enabled}
              className={cn(
                "inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold transition-colors",
                preference.enabled
                  ? "border-status-verified bg-status-verified-soft text-status-verified"
                  : "border-border-strong bg-surface-card text-fg-primary",
              )}
            >
              <Bell className="size-4" aria-hidden="true" />
              {preference.enabled ? "Recordatorios activos" : "Activar avisos"}
            </button>

            <button
              type="button"
              onClick={() => void handleTestNotification()}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-border-strong bg-surface-card px-4 text-xs font-bold text-fg-primary hover:bg-surface-elevated"
            >
              Probar notificación ahora
            </button>
          </div>
        </div>
      </section>

      {(testNotice || latestToast) && (
        <div
          role="status"
          className="kairos-reveal flex flex-col gap-1 rounded-2xl border border-accent-primary/40 bg-accent-soft/80 px-5 py-4 text-sm text-fg-primary"
        >
          {testNotice && <p className="font-bold">{testNotice}</p>}
          {latestToast && (
            <p className="text-xs text-fg-secondary">
              <strong>{latestToast.title}:</strong> {latestToast.body}
            </p>
          )}
        </div>
      )}

      {/* Embedded Interactive Week & Day Calendar */}
      <InteractiveCareCalendar
        plan={plan}
        takenMapToday={takenMap}
        leadMinutes={preference.leadMinutes}
        onToggleDose={(dateKey, doseId) => {
          const d = new Date();
          const currentKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
          if (dateKey === currentKey) {
            onMarkDoseTaken(doseId);
            return;
          }
          try {
            const storageKey = `kairos:web:taken:v1:${planRef}:${dateKey}`;
            const raw = window.localStorage.getItem(storageKey);
            const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
            if (map[doseId]) {
              delete map[doseId];
            } else {
              map[doseId] = new Date().toISOString();
            }
            window.localStorage.setItem(storageKey, JSON.stringify(map));
          } catch {
            // Ignore restricted storage errors.
          }
        }}
      />

      {/* Calendar .ics & Family WhatsApp Share */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="flex flex-col justify-between gap-4 rounded-2xl border border-border-subtle bg-surface-card p-6">
          <div>
            <h3 className="kairos-display text-xl font-bold text-fg-primary">
              Alarmas en tu teléfono o computadora (.ics)
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-fg-secondary">
              Descarga el calendario diario compatible con Google Calendar, Apple Calendar y Outlook, configurado con tu aviso de{" "}
              <strong>{preference.leadMinutes === 0 ? "hora exacta" : `${preference.leadMinutes} min antes`}</strong>{" "}
              y alarma adicional al momento de la toma.
            </p>
            <div className="mt-4 flex flex-col gap-1.5 rounded-xl bg-surface-canvas p-3.5 text-xs">
              <p className="font-bold text-fg-primary">
                Próximos {Math.min(3, upcomingQueue.length)} avisos programados hoy:
              </p>
              {upcomingQueue.length === 0 ? (
                <p className="text-fg-secondary">No quedan avisos pendientes para el resto del día.</p>
              ) : (
                upcomingQueue.slice(0, 3).map((item) => (
                  <p key={item.key} className="kairos-tabular text-fg-secondary">
                    • {item.fireAt.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })} — {item.title}
                  </p>
                ))
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              downloadCarePlanIcs(plan, {
                leadMinutes: preference.leadMinutes,
                includeExactAlarm: preference.notifyAtExactTime,
              })
            }
            className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-accent-primary px-5 text-sm font-bold text-accent-foreground transition-colors hover:bg-accent-hover"
          >
            <CalendarPlus className="size-4" aria-hidden="true" />
            Descargar calendario .ics con alarmas
          </button>
        </section>

        <section className="flex flex-col justify-between gap-4 rounded-2xl border border-border-subtle bg-surface-card p-6">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="kairos-display text-xl font-bold text-fg-primary">
                Enviar rutina a la familia
              </h3>
              <span className="inline-flex items-center gap-1 rounded-full bg-surface-elevated px-2.5 py-1 text-[11px] font-bold text-fg-secondary">
                <Smartphone className="size-3" aria-hidden="true" />
                PWA lista para móvil
              </span>
            </div>
            <p className="mt-1.5 text-sm text-fg-secondary">
              Comparte los horarios exactos y los puntos para el médico en el grupo familiar de WhatsApp.
            </p>
            <pre className="mt-3 max-h-40 overflow-auto rounded-xl border border-border-subtle bg-surface-canvas p-3 font-sans text-xs leading-relaxed whitespace-pre-wrap text-fg-primary">
              {shareText}
            </pre>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => void handleCopyWhatsApp()}
              className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-border-strong bg-surface-elevated px-4 text-xs font-bold text-fg-primary hover:bg-border-subtle/50"
            >
              {copiedShare ? <Check className="size-4 text-status-verified" /> : <Copy className="size-4" />}
              {copiedShare ? "Rutina copiada" : "Copiar texto para grupo"}
            </button>
            <a
              href={createWhatsAppShareUrl(shareText)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-accent-primary px-4 text-xs font-bold text-accent-foreground hover:bg-accent-hover"
            >
              <MessageSquareShare className="size-4" aria-hidden="true" />
              Abrir en WhatsApp
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}
