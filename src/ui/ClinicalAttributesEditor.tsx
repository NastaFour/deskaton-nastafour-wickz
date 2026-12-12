/**
 * 100% modular Clinical Attributes & Allergies Editor for KairosBy.
 * Replaces hardcoded preset allergy buttons with user- and agent-managed modular records
 * supporting free labels, clinical categories, severity, reactions, notes, and inline editing.
 */
"use client";

import { useState, type FormEvent } from "react";
import { Pencil, Plus, ShieldAlert, Trash2, X } from "lucide-react";
import type {
  ClinicalAttribute,
  ClinicalAttributeCategory,
  ClinicalAttributeSeverity,
} from "@/public";
import { cn } from "./cn";

const CATEGORY_LABELS: Record<ClinicalAttributeCategory, string> = {
  allergy: "Alergia",
  condition: "Condición",
  intolerance: "Intolerancia",
  preference: "Preferencia",
  restriction: "Restricción",
  custom: "Personalizado",
};

const SEVERITY_LABELS: Record<ClinicalAttributeSeverity, string> = {
  alta: "Alta",
  moderada: "Moderada",
  leve: "Leve",
};

interface ClinicalAttributesEditorProps {
  attributes: readonly ClinicalAttribute[];
  onUpsert: (attr: ClinicalAttribute) => Promise<void> | void;
  onDelete: (attributeId: string) => Promise<void> | void;
  compact?: boolean;
  title?: string;
}

export function ClinicalAttributesEditor({
  attributes,
  onUpsert,
  onDelete,
  compact = false,
  title = "Alergias y datos clínicos",
}: ClinicalAttributesEditorProps) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [category, setCategory] = useState<ClinicalAttributeCategory>("allergy");
  const [customCategory, setCustomCategory] = useState("");
  const [severity, setSeverity] = useState<ClinicalAttributeSeverity | "">("");
  const [reaction, setReaction] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const resetForm = () => {
    setEditingId(null);
    setLabel("");
    setCategory("allergy");
    setCustomCategory("");
    setSeverity("");
    setReaction("");
    setNotes("");
    setComposerOpen(false);
  };

  const startEdit = (attr: ClinicalAttribute) => {
    setEditingId(attr.id);
    setLabel(attr.label);
    setCategory(attr.category);
    setCustomCategory(attr.customCategory ?? "");
    setSeverity(attr.severity ?? "");
    setReaction(attr.reaction ?? "");
    setNotes(attr.notes ?? "");
    setComposerOpen(true);
  };

  const handleSave = async (e?: FormEvent) => {
    e?.preventDefault();
    const cleanLabel = label.trim();
    if (!cleanLabel) return;
    setBusy(true);
    try {
      const next: ClinicalAttribute = {
        id: editingId ?? `attr-${crypto.randomUUID().slice(0, 8)}`,
        label: cleanLabel,
        category,
        ...(category === "custom" && customCategory.trim()
          ? { customCategory: customCategory.trim() }
          : {}),
        ...(severity ? { severity } : {}),
        ...(reaction.trim() ? { reaction: reaction.trim() } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        source: "user",
        updatedAt: new Date().toISOString(),
      };
      await onUpsert(next);
      resetForm();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-fg-secondary">{title}</span>
        {!composerOpen && (
          <button
            type="button"
            onClick={() => setComposerOpen(true)}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full border border-accent-primary/40 bg-accent-soft px-3 text-xs font-bold text-accent-primary transition-colors hover:bg-accent-primary hover:text-accent-foreground"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            Agregar alergia o dato
          </button>
        )}
      </div>

      {attributes.length === 0 && !composerOpen && (
        <p className="rounded-xl border border-dashed border-border-subtle bg-surface-canvas/70 px-3 py-2 text-xs text-fg-muted">
          Sin alergias o condiciones registradas. Agrega cualquier alergia, diagnóstico o preferencia cuando lo necesites.
        </p>
      )}

      {attributes.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {attributes.map((attr) => {
            const isAllergy = attr.category === "allergy";
            const catName =
              attr.category === "custom" && attr.customCategory
                ? attr.customCategory
                : CATEGORY_LABELS[attr.category];
            return (
              <li
                key={attr.id}
                className={cn(
                  "flex items-start gap-2 rounded-xl border px-3 py-2 text-xs",
                  isAllergy
                    ? "border-severity-high/35 bg-severity-high-soft/75 text-fg-primary"
                    : "border-border-subtle bg-surface-canvas text-fg-primary",
                )}
              >
                {isAllergy && (
                  <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-severity-high" aria-hidden="true" />
                )}
                <div className="flex flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold">{attr.label}</span>
                    <span className="rounded-full bg-surface-card px-2 py-0.5 text-[10px] font-bold text-fg-secondary">
                      {catName}
                    </span>
                    {attr.severity && (
                      <span className="rounded-full bg-surface-elevated px-2 py-0.5 text-[10px] font-bold text-fg-secondary">
                        {SEVERITY_LABELS[attr.severity]}
                      </span>
                    )}
                    {attr.source === "agent" && (
                      <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-accent-primary">
                        Por IA
                      </span>
                    )}
                  </div>
                  {(attr.reaction || attr.notes) && (
                    <p className="text-[11px] text-fg-secondary">
                      {[attr.reaction, attr.notes].filter(Boolean).join(" · ")}
                    </p>
                  )}
                </div>

                <div className="ml-1 flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => startEdit(attr)}
                    aria-label={`Editar ${attr.label}`}
                    className="flex size-6 cursor-pointer items-center justify-center rounded-md text-fg-secondary hover:bg-surface-card hover:text-fg-primary"
                  >
                    <Pencil className="size-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDelete(attr.id)}
                    aria-label={`Quitar ${attr.label}`}
                    className="flex size-6 cursor-pointer items-center justify-center rounded-md text-fg-secondary hover:bg-surface-card hover:text-severity-high"
                  >
                    <Trash2 className="size-3" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {composerOpen && (
        <div
          className={cn(
            "flex flex-col gap-2.5 rounded-2xl border border-accent-primary/35 bg-surface-card p-3.5",
            compact && "p-3",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-fg-primary">
              {editingId ? "Editar dato clínico" : "Nuevo dato clínico o alergia"}
            </span>
            <button
              type="button"
              onClick={resetForm}
              aria-label="Cancelar"
              className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-fg-secondary hover:bg-surface-elevated"
            >
              <X className="size-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleSave();
                }
              }}
              placeholder="Ej: Alergia a mariscos, Gastritis, Marcapasos..."
              className="min-h-9 rounded-xl border border-border-strong bg-surface-canvas px-3 text-xs text-fg-primary"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ClinicalAttributeCategory)}
              aria-label="Categoría clínica"
              className="min-h-9 rounded-xl border border-border-strong bg-surface-canvas px-2.5 text-xs font-bold text-fg-primary"
            >
              {(Object.keys(CATEGORY_LABELS) as ClinicalAttributeCategory[]).map((key) => (
                <option key={key} value={key}>
                  {CATEGORY_LABELS[key]}
                </option>
              ))}
            </select>
          </div>

          {category === "custom" && (
            <input
              type="text"
              value={customCategory}
              onChange={(e) => setCustomCategory(e.target.value)}
              placeholder="Nombre de categoría personalizada (ej: Cirugía)"
              className="min-h-9 rounded-xl border border-border-strong bg-surface-canvas px-3 text-xs text-fg-primary"
            />
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as ClinicalAttributeSeverity | "")}
              aria-label="Intensidad"
              className="min-h-9 rounded-xl border border-border-subtle bg-surface-canvas px-2.5 text-xs text-fg-primary"
            >
              <option value="">Intensidad (opcional)</option>
              <option value="alta">Alta</option>
              <option value="moderada">Moderada</option>
              <option value="leve">Leve</option>
            </select>
            <input
              type="text"
              value={reaction}
              onChange={(e) => setReaction(e.target.value)}
              placeholder="Reacción (ej: sarpullido)"
              className="min-h-9 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-xs text-fg-primary"
            />
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Nota breve (opcional)"
              className="min-h-9 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-xs text-fg-primary"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={resetForm}
              className="min-h-8 cursor-pointer rounded-lg px-3 text-xs font-bold text-fg-secondary hover:bg-surface-elevated"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy || !label.trim()}
              onClick={() => void handleSave()}
              className="min-h-8 cursor-pointer rounded-lg bg-accent-primary px-3.5 text-xs font-bold text-accent-foreground hover:bg-accent-hover disabled:opacity-60"
            >
              {busy ? "Guardando..." : editingId ? "Actualizar" : "Agregar"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
