/**
 * Native Google/Apple Calendar-style interactive weekly & daily care calendar for KairosBy.
 * Supports Semana (7-day circadian time-slot matrix) and Día (detailed hourly agenda),
 * week navigation, event inspector drawer, 1-click dose completion, and direct .ics export.
 */
"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
} from "lucide-react";
import { BLOCK_LABELS, type CarePlan, type ScheduledDose } from "@/public";
import { downloadCarePlanIcs } from "@/print/download";
import { cn } from "./cn";
import { BLOCK_STYLES, BlockCircadianIcon } from "./icons";

const WEEKDAY_NAMES_SHORT = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"] as const;

function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function parseDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1);
}

function getMondayOfWeek(base: Date): Date {
  const copy = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const offset = (copy.getDay() + 6) % 7;
  copy.setDate(copy.getDate() - offset);
  return copy;
}

function addDays(base: Date, days: number): Date {
  const copy = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

function shiftDateKey(key: string, deltaDays: number): string {
  return toDateKey(addDays(parseDateKey(key), deltaDays));
}

function getWeekOffsetForDateKey(key: string, today: Date): number {
  const targetMonday = getMondayOfWeek(parseDateKey(key));
  const currentMonday = getMondayOfWeek(today);
  return Math.round((targetMonday.getTime() - currentMonday.getTime()) / (7 * 86_400_000));
}

export interface CalendarDoseMark {
  dateKey: string;
  doseId: string;
  status: "taken" | "skipped";
  note?: string;
}

export function InteractiveCareCalendar({
  plan,
  planStartedAt,
  takenMapToday,
  doseLogs = [],
  onToggleDose,
  leadMinutes = 10,
}: {
  plan: CarePlan;
  planStartedAt?: string;
  takenMapToday?: Record<string, string>;
  doseLogs?: readonly CalendarDoseMark[];
  onToggleDose?: (dateKey: string, doseId: string) => void;
  leadMinutes?: number;
}) {
  const [nowDate, setNowDate] = useState(() => new Date());
  useEffect(() => {
    const refreshIfNewDay = () => setNowDate(new Date());
    const id = window.setInterval(refreshIfNewDay, 60_000);
    window.addEventListener("focus", refreshIfNewDay);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", refreshIfNewDay);
    };
  }, []);

  const today = nowDate;
  const todayKey = useMemo(() => toDateKey(today), [today]);

  const [weekOffset, setWeekOffset] = useState(0);
  const [viewMode, setViewMode] = useState<"week" | "day">("week");
  const [selectedDayKey, setSelectedDayKey] = useState(todayKey);
  const [selectedSlot, setSelectedSlot] = useState<{
    dateKey: string;
    dose: ScheduledDose;
  } | null>(() =>
    plan.schedule[0] ? { dateKey: todayKey, dose: plan.schedule[0] } : null,
  );

  useEffect(() => {
    setSelectedSlot((prev) => {
      if (!plan.schedule.length) return null;
      if (prev) {
        const refreshed = plan.schedule.find((d) => d.id === prev.dose.id);
        if (refreshed) return { dateKey: prev.dateKey, dose: refreshed };
      }
      return { dateKey: todayKey, dose: plan.schedule[0]! };
    });
  }, [plan.schedule, todayKey]);

  const weekDays = useMemo(() => {
    const monday = addDays(getMondayOfWeek(today), weekOffset * 7);
    return Array.from({ length: 7 }, (_, i) => {
      const date = addDays(monday, i);
      return {
        date,
        dateKey: toDateKey(date),
        shortName: WEEKDAY_NAMES_SHORT[i]!,
        dayNumber: date.getDate(),
        isToday: toDateKey(date) === todayKey,
      };
    });
  }, [today, todayKey, weekOffset]);

  const monthHeading = useMemo(() => {
    const anchor = viewMode === "day" ? parseDateKey(selectedDayKey) : (weekDays[3]?.date ?? today);
    const formatted = new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric" }).format(anchor);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }, [viewMode, selectedDayKey, weekDays, today]);

  const weekRangeLabel = useMemo(() => {
    const first = weekDays[0]!.date;
    const last = weekDays[6]!.date;
    const fmt = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short" });
    return `${fmt.format(first)} – ${fmt.format(last)}`;
  }, [weekDays]);

  const selectedDayLabel = useMemo(() => {
    const formatted = new Intl.DateTimeFormat("es-MX", {
      weekday: "long",
      day: "numeric",
      month: "short",
    }).format(parseDateKey(selectedDayKey));
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }, [selectedDayKey]);

  const isViewingCurrent = viewMode === "week" ? weekOffset === 0 : selectedDayKey === todayKey;

  const planStartMs = useMemo(() => {
    const base = new Date(planStartedAt ?? plan.generatedAt);
    const d = Number.isNaN(base.getTime()) ? today : base;
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }, [planStartedAt, plan.generatedAt, today]);

  const medDurationById = useMemo(
    () => new Map(plan.medications.map((m) => [m.id, m.durationDays ?? null])),
    [plan.medications],
  );

  const activeMedsOnDate = (dose: ScheduledDose, dateKey: string) => {
    const [y, m, d] = dateKey.split("-").map(Number);
    const cellMs = new Date(y!, (m ?? 1) - 1, d ?? 1).getTime();
    const dayOffset = Math.floor((cellMs - planStartMs) / 86_400_000);
    return dose.medications.filter((entry) => {
      const dur = medDurationById.get(entry.medicationId);
      if (!dur || dur <= 0) return true;
      return dayOffset >= 0 && dayOffset < dur;
    });
  };

  const sortedSchedule = useMemo(() => {
    const toLogical = (hhmm: string) => {
      const [h, m] = hhmm.split(":").map(Number);
      const mins = (h ?? 0) * 60 + (m ?? 0);
      return mins < 300 ? mins + 1440 : mins;
    };
    return [...plan.schedule].sort((a, b) => toLogical(a.time) - toLogical(b.time));
  }, [plan.schedule]);

  const takenSet = useMemo(() => {
    const set = new Set<string>();
    for (const log of doseLogs) {
      if (log.status === "taken") set.add(`${log.dateKey}::${log.doseId}`);
    }
    if (takenMapToday) {
      for (const [doseId, val] of Object.entries(takenMapToday)) {
        if (val) set.add(`${todayKey}::${doseId}`);
      }
    }
    return set;
  }, [doseLogs, takenMapToday, todayKey]);

  const isSlotTaken = (dateKey: string, doseId: string) => takenSet.has(`${dateKey}::${doseId}`);

  return (
    <section
      aria-labelledby="kairos-calendar-heading"
      className="flex flex-col gap-4 rounded-3xl border border-border-subtle bg-surface-card p-5 shadow-[var(--shadow-card)] sm:p-6"
    >
      {/* Calendar Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-xl bg-accent-soft text-accent-primary">
            <CalendarDays className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h3
              id="kairos-calendar-heading"
              className="kairos-display text-xl font-bold text-fg-primary"
            >
              {monthHeading}
            </h3>
            <p className="text-xs text-fg-secondary">
              {viewMode === "day" ? selectedDayLabel : weekRangeLabel} · {plan.patient.name}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-xl border border-border-subtle bg-surface-canvas p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                if (viewMode === "week") {
                  setWeekOffset((w) => w - 1);
                  return;
                }
                const nextKey = shiftDateKey(selectedDayKey, -1);
                setSelectedDayKey(nextKey);
                setWeekOffset(getWeekOffsetForDateKey(nextKey, today));
              }}
              aria-label={viewMode === "week" ? "Semana anterior" : "Día anterior"}
              className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-fg-secondary hover:bg-surface-card hover:text-fg-primary"
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setWeekOffset(0);
                setSelectedDayKey(todayKey);
              }}
              className={cn(
                "cursor-pointer rounded-lg px-2.5 py-1 transition-colors",
                isViewingCurrent
                  ? "text-fg-secondary hover:bg-surface-card hover:text-fg-primary"
                  : "bg-accent-primary text-accent-foreground shadow-xs hover:bg-accent-hover",
              )}
            >
              {viewMode === "week"
                ? isViewingCurrent
                  ? "Semana actual"
                  : "Volver a semana actual"
                : isViewingCurrent
                  ? "Día actual"
                  : "Volver al día actual"}
            </button>
            <button
              type="button"
              onClick={() => {
                if (viewMode === "week") {
                  setWeekOffset((w) => w + 1);
                  return;
                }
                const nextKey = shiftDateKey(selectedDayKey, 1);
                setSelectedDayKey(nextKey);
                setWeekOffset(getWeekOffsetForDateKey(nextKey, today));
              }}
              aria-label={viewMode === "week" ? "Semana siguiente" : "Día siguiente"}
              className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-fg-secondary hover:bg-surface-card hover:text-fg-primary"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>

          <div className="inline-flex rounded-xl border border-border-subtle bg-surface-canvas p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setViewMode("week")}
              className={cn(
                "min-h-8 cursor-pointer rounded-lg px-3 transition-colors",
                viewMode === "week"
                  ? "bg-accent-primary text-accent-foreground"
                  : "text-fg-secondary hover:text-fg-primary",
              )}
            >
              Semana
            </button>
            <button
              type="button"
              onClick={() => {
                if (!weekDays.some((d) => d.dateKey === selectedDayKey)) {
                  setSelectedDayKey(weekOffset === 0 ? todayKey : weekDays[0]!.dateKey);
                }
                setViewMode("day");
              }}
              className={cn(
                "min-h-8 cursor-pointer rounded-lg px-3 transition-colors",
                viewMode === "day"
                  ? "bg-accent-primary text-accent-foreground"
                  : "text-fg-secondary hover:text-fg-primary",
              )}
            >
              Día
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              downloadCarePlanIcs(plan, { leadMinutes, includeExactAlarm: true })
            }
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-border-strong bg-surface-elevated px-3 text-xs font-bold text-fg-primary hover:border-accent-primary hover:text-accent-primary"
          >
            <CalendarPlus className="size-3.5 text-accent-primary" aria-hidden="true" />
            Calendario (.ics)
          </button>
        </div>
      </div>

      {viewMode === "week" ? (
        <div className="overflow-x-auto">
          <div className="min-w-[680px]">
            {/* 7-day header */}
            <div className="grid grid-cols-[72px_repeat(7,minmax(0,1fr))] border-b border-border-subtle pb-2 text-center">
              <div className="flex items-center justify-center text-[11px] font-bold text-fg-muted">
                Hora
              </div>
              {weekDays.map((day) => (
                <button
                  key={day.dateKey}
                  type="button"
                  onClick={() => {
                    setSelectedDayKey(day.dateKey);
                    setViewMode("day");
                  }}
                  className="flex cursor-pointer flex-col items-center gap-0.5 rounded-xl py-1 hover:bg-surface-canvas"
                >
                  <span className="text-[11px] font-bold uppercase text-fg-secondary">
                    {day.shortName}
                  </span>
                  <span
                    className={cn(
                      "kairos-tabular flex size-7 items-center justify-center rounded-full text-xs font-bold",
                      day.isToday
                        ? "bg-accent-primary text-accent-foreground"
                        : "text-fg-primary",
                    )}
                  >
                    {day.dayNumber}
                  </span>
                </button>
              ))}
            </div>

            {/* Time-slot rows */}
            <div className="divide-y divide-border-subtle/70">
              {sortedSchedule.map((dose) => {
                const style = BLOCK_STYLES[dose.block];
                return (
                  <div
                    key={dose.id}
                    className="grid grid-cols-[72px_repeat(7,minmax(0,1fr))] items-stretch"
                  >
                    <div className="flex flex-col items-center justify-center border-r border-border-subtle/70 py-2.5 pr-2">
                      <span className="kairos-clinical-sans kairos-tabular text-xs font-bold text-fg-primary">
                        {dose.time}
                      </span>
                      <span className="text-[10px] font-bold text-fg-muted">
                        {BLOCK_LABELS[dose.block]}
                      </span>
                    </div>

                    {weekDays.map((day) => {
                      const activeMeds = activeMedsOnDate(dose, day.dateKey);
                      const taken = isSlotTaken(day.dateKey, dose.id);
                      const isSelected =
                        selectedSlot?.dateKey === day.dateKey &&
                        selectedSlot.dose.id === dose.id;
                      const primaryMed = activeMeds[0];
                      const extraCount = Math.max(0, activeMeds.length - 1);

                      if (!primaryMed) {
                        return (
                          <div
                            key={`${dose.id}-${day.dateKey}`}
                            className={cn("p-1", day.isToday && "bg-accent-soft/20")}
                          >
                            <div className="flex h-full w-full items-center justify-center rounded-xl border border-dashed border-border-subtle/70 bg-surface-canvas/40 p-2 text-center text-[10px] text-fg-muted">
                              Concluido
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={`${dose.id}-${day.dateKey}`}
                          className={cn(
                            "p-1",
                            day.isToday && "bg-accent-soft/20",
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedSlot({ dateKey: day.dateKey, dose })}
                            className={cn(
                              "flex h-full w-full cursor-pointer flex-col justify-between gap-1 rounded-xl border p-2 text-left text-[11px] transition-colors",
                              taken
                                ? "border-status-verified/45 bg-status-verified-soft/75 text-fg-primary"
                                : cn(style.headerBg, "border-border-subtle text-fg-primary hover:border-border-strong"),
                              isSelected && "ring-2 ring-accent-primary",
                            )}
                          >
                            <div className="flex items-start justify-between gap-1 overflow-hidden">
                              <span
                                title={primaryMed.name}
                                className="min-w-0 truncate font-bold leading-tight"
                              >
                                {primaryMed.name.split(" (")[0]}
                              </span>
                              {taken && (
                                <Check className="size-3.5 shrink-0 text-status-verified" aria-hidden="true" />
                              )}
                            </div>
                            <span className="text-[10px] text-fg-secondary">
                              {extraCount > 0 ? `+${extraCount} más` : primaryMed.dosage}
                            </span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* Detailed Day Agenda View */
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {weekDays.map((day) => {
              const active = selectedDayKey === day.dateKey;
              return (
                <button
                  key={day.dateKey}
                  type="button"
                  onClick={() => setSelectedDayKey(day.dateKey)}
                  className={cn(
                    "min-h-9 cursor-pointer rounded-full border px-3 text-xs font-bold transition-colors",
                    active
                      ? "border-accent-primary bg-accent-primary text-accent-foreground"
                      : "border-border-subtle bg-surface-canvas text-fg-primary hover:border-border-strong",
                  )}
                >
                  {day.shortName} {day.dayNumber}
                  {day.isToday ? " · Hoy" : ""}
                </button>
              );
            })}
          </div>

          <ul className="flex flex-col gap-2.5">
            {sortedSchedule.map((dose) => {
              const activeMeds = activeMedsOnDate(dose, selectedDayKey);
              if (activeMeds.length === 0) return null;
              const taken = isSlotTaken(selectedDayKey, dose.id);
              const style = BLOCK_STYLES[dose.block];
              return (
                <li
                  key={`${selectedDayKey}-${dose.id}`}
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4",
                    taken
                      ? "border-status-verified/40 bg-status-verified-soft/45"
                      : "border-border-subtle bg-surface-canvas",
                  )}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={cn(
                        "flex size-10 shrink-0 items-center justify-center rounded-xl",
                        style.headerBg,
                        style.accentText,
                      )}
                    >
                      <BlockCircadianIcon block={dose.block} className="size-5" />
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="kairos-clinical-sans kairos-tabular text-base font-bold text-fg-primary">
                          {dose.time}
                        </span>
                        <span className="text-xs font-bold text-fg-secondary">
                          {BLOCK_LABELS[dose.block]}
                        </span>
                      </div>
                      <ul className="mt-1 flex flex-col gap-1 text-sm">
                        {activeMeds.map((m) => (
                          <li key={m.medicationId}>
                            <strong>{m.name}</strong> ({m.dosage}) ·{" "}
                            <span className="text-fg-secondary">{m.instruction}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {onToggleDose && (
                    <button
                      type="button"
                      onClick={() => onToggleDose(selectedDayKey, dose.id)}
                      className={cn(
                        "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition-colors",
                        taken
                          ? "bg-status-verified text-white"
                          : "border border-accent-primary/40 bg-accent-soft text-accent-primary hover:bg-accent-primary hover:text-accent-foreground",
                      )}
                    >
                      <Check className="size-3.5" aria-hidden="true" />
                      {taken ? "Tomada" : "Marcar tomada"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Selected Event Inspector */}
      {viewMode === "week" && selectedSlot && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-surface-canvas px-4 py-3 text-xs">
          <div className="flex items-start gap-2.5">
            <Clock className="mt-0.5 size-4 shrink-0 text-accent-primary" aria-hidden="true" />
            <div>
              <p className="font-bold text-fg-primary">
                {selectedSlot.dateKey} · {selectedSlot.dose.time} ({BLOCK_LABELS[selectedSlot.dose.block]})
              </p>
              <p className="mt-0.5 text-fg-secondary">
                {selectedSlot.dose.medications
                  .map((m) => `${m.name} ${m.dosage} — ${m.instruction}`)
                  .join(" · ")}
              </p>
            </div>
          </div>

          {onToggleDose && (
            <button
              type="button"
              onClick={() => onToggleDose(selectedSlot.dateKey, selectedSlot.dose.id)}
              className={cn(
                "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition-colors",
                isSlotTaken(selectedSlot.dateKey, selectedSlot.dose.id)
                  ? "bg-status-verified text-white"
                  : "bg-accent-primary text-accent-foreground hover:bg-accent-hover",
              )}
            >
              <Check className="size-3.5" aria-hidden="true" />
              {isSlotTaken(selectedSlot.dateKey, selectedSlot.dose.id)
                ? "Tomada registrada"
                : "Marcar tomada"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
