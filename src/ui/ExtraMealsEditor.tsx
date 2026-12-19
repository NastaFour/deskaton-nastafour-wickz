/**
 * Reusable editor for optional off-schedule meals ("comidas fuera de horario").
 * Omits `extraMeals` from MealSchedule when empty to keep KP1 hashes backward-compatible.
 */
"use client";

import { useState } from "react";
import { Plus, Trash2, UtensilsCrossed } from "lucide-react";
import type { ExtraMeal, MealSchedule } from "@/public";
import { cn } from "./cn";

function openTimePicker(el: HTMLInputElement | null) {
  if (!el || typeof el.showPicker !== "function") return;
  try {
    el.showPicker();
  } catch {
    // Fallback to native browser focus behavior when showPicker is restricted.
  }
}

function buildUpdatedMeals(prev: MealSchedule, nextExtra: ExtraMeal[]): MealSchedule {
  const { extraMeals: _ignored, ...base } = prev;
  if (nextExtra.length === 0) return base;
  return {
    ...base,
    extraMeals: [...nextExtra].sort((a, b) => a.time.localeCompare(b.time)).slice(0, 6),
  };
}

export function ExtraMealsEditor({
  meals,
  onChange,
  compact = false,
}: {
  meals: MealSchedule;
  onChange: (nextMeals: MealSchedule) => void;
  compact?: boolean;
}) {
  const extraMeals = meals.extraMeals ?? [];
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState("");
  const [time, setTime] = useState("17:00");
  const [error, setError] = useState<string | null>(null);

  const handleAdd = () => {
    const cleanLabel = label.trim().slice(0, 60);
    if (!cleanLabel) {
      setError("Escribe un nombre (ej. Merienda o Colación).");
      return;
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      setError("Elige una hora válida.");
      return;
    }
    if (extraMeals.length >= 6) {
      setError("Puedes registrar hasta 6 comidas fuera de horario.");
      return;
    }
    const id = `extra-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    onChange(buildUpdatedMeals(meals, [...extraMeals, { id, label: cleanLabel, time }]));
    setLabel("");
    setTime("17:00");
    setError(null);
    setAdding(false);
  };

  const handleUpdate = (id: string, patch: Partial<Pick<ExtraMeal, "label" | "time">>) => {
    const next = extraMeals.map((item) => (item.id === id ? { ...item, ...patch } : item));
    onChange(buildUpdatedMeals(meals, next));
  };

  const handleRemove = (id: string) => {
    onChange(buildUpdatedMeals(meals, extraMeals.filter((item) => item.id !== id)));
  };

  return (
    <div className={cn("flex flex-col gap-2", compact ? "pt-1" : "pt-2")}>
      {extraMeals.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Comidas fuera de horario registradas">
          {extraMeals.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border-strong/70 bg-surface-card px-2 py-1"
            >
              <UtensilsCrossed className="size-3.5 shrink-0 text-accent-primary" aria-hidden="true" />
              <input
                type="text"
                aria-label={`Nombre de comida extra ${item.label}`}
                value={item.label}
                maxLength={60}
                onChange={(e) => {
                  const val = e.target.value.slice(0, 60);
                  if (val.trim().length > 0) handleUpdate(item.id, { label: val });
                }}
                className="w-28 bg-transparent text-xs font-bold text-fg-primary focus:outline-none sm:w-32"
              />
              <input
                type="time"
                aria-label={`Hora de ${item.label}`}
                value={item.time}
                onClick={(e) => openTimePicker(e.currentTarget)}
                onChange={(e) => {
                  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(e.target.value)) {
                    handleUpdate(item.id, { time: e.target.value });
                  }
                }}
                className="kairos-tabular min-h-8 cursor-pointer rounded-lg border border-border-subtle bg-surface-canvas px-1.5 text-xs font-bold text-fg-primary"
              />
              <button
                type="button"
                onClick={() => handleRemove(item.id)}
                aria-label={`Quitar ${item.label}`}
                title="Quitar comida fuera de horario"
                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-severity-high-bg hover:text-severity-high"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {!adding ? (
        extraMeals.length < 6 && (
          <div>
            <button
              type="button"
              onClick={() => {
                setAdding(true);
                setError(null);
              }}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-dashed border-accent-primary/50 bg-accent-soft/50 px-3 text-xs font-bold text-accent-primary transition-colors hover:bg-accent-soft"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              Añadir comida fuera de horario
            </button>
          </div>
        )
      ) : (
        <div
          role="group"
          aria-label="Nueva comida fuera de horario"
          className="flex flex-col gap-2 rounded-xl border border-border-strong/70 bg-surface-card p-2.5 sm:flex-row sm:items-end"
        >
          <label className="grid flex-1 gap-0.5 text-[11px] font-bold text-fg-secondary">
            Comida extra
            <input
              type="text"
              value={label}
              maxLength={60}
              onChange={(e) => {
                setLabel(e.target.value);
                if (error) setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAdd();
                } else if (e.key === "Escape") {
                  setAdding(false);
                  setError(null);
                }
              }}
              placeholder="Ej. Merienda, Colación, Snack"
              className="min-h-9 rounded-lg border border-border-strong bg-surface-canvas px-2.5 text-xs font-normal text-fg-primary placeholder:text-fg-muted"
            />
          </label>
          <label className="grid gap-0.5 text-[11px] font-bold text-fg-secondary">
            Hora
            <input
              type="time"
              value={time}
              onClick={(e) => openTimePicker(e.currentTarget)}
              onChange={(e) => setTime(e.target.value)}
              className="kairos-tabular min-h-9 cursor-pointer rounded-lg border border-border-strong bg-surface-canvas px-2 text-xs font-bold text-fg-primary"
            />
          </label>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleAdd}
              className="inline-flex min-h-9 cursor-pointer items-center justify-center rounded-lg bg-accent-primary px-3 text-xs font-bold text-accent-foreground transition-colors hover:opacity-90"
            >
              Guardar
            </button>
            <button
              type="button"
              onClick={() => {
                setAdding(false);
                setError(null);
              }}
              className="inline-flex min-h-9 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-surface-elevated px-2.5 text-xs font-bold text-fg-secondary transition-colors hover:text-fg-primary"
            >
              Cancelar
            </button>
          </div>
          {error && (
            <p className="text-[11px] font-medium text-severity-high sm:hidden" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
      {adding && error && (
        <p className="hidden text-[11px] font-medium text-severity-high sm:block" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
