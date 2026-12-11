# Kairos — Design System Specification (`DESIGN_SYSTEM.md`)

> **Artefacto Canónico**: `DESIGN_SYSTEM.md`
> **Producto**: Kairos — Kit Operativo de Medicación para Familias (Web + PDF Imprimible + Deska Community Panel)
> **Estado**: Aprobado
> **Versión**: 4.0.0 (`design-driven`)

---

## 3-Line Design Read

```text
Design Read:
1. Direction/Chassis: Archetype F + E Hybrid (Humanist Companion × Precision Health-Instrument) — designed for non-technical family caregivers and older adults who need calm, zero-jargon medication clarity at 7:00 AM and 10:00 PM.
2. Hierarchy & Tokens: Warm ceramic-ivory canvas (--surface-canvas), crisp paper cards (--surface-card), deep charcoal-espresso ink (--text-primary, >12:1 WCAG AAA), apothecary teal primary action (--accent-primary), and 4 monochrome-distinct circadian block tokens (Mañana amber, Mediodía terracotta-orange, Tarde deep cobalt, Noche deep plum) paired with Atkinson Hyperlegible (KairosSans) and tabular-nums clocks.
3. Craft Signature: 3 mechanical rules (single-column editorial spine with generous breathing room, tonal elevation without wireframe box-walls, 1:1 screen-to-paper Atkinson Hyperlegible continuity) + focal zone signature [Beyond-Baseline: Live 1-Click "Vista Impresora B/N (1 m)" optical proofing filter over the 4-block Refrigerator Schedule grid with simultaneous Photo-Crop Human-in-the-Loop verification].
```

---

## Runtime Contract

**Caregiver handoff on the home page.** The first screen pairs a single action, “Crear una hoja”, with a fictional three-row sheet. Its Saturday-night toggle changes the same visible cell and its live text count together. This is a paper metaphor for a change of caregiver, not a photograph, a dose tracker or evidence of image recognition. Keep the real workspace reachable without interacting with the example.

```yaml
tier: Tier-1
builder_model: inherit
critic_model: inherit
dispatch_receipt: "[ModelDispatch: role=kairos-designer requested=inherit resolved=active level=L4]"
allowed_edit_surfaces:
  phase2a_core:
    - "DESIGN_SYSTEM.md"
    - "public/demo/**"
    - "src/app/{layout.tsx,globals.css,page.tsx}"
    - "src/ui/**"
    - "src/print/**"
    - "panels/kairos/{icon.svg,index.html,styles.css}"
  phase2b_kinetic: []
  phase3_critics: []
api_contract_paths:
  - "src/public/care-plan.ts"
  - "src/public/api-contracts.ts"
```

---

## Craft Budget

```yaml
craft_budget:
  signature_skill: "none"
  focal_zone: "src/ui/CarePlanPreview.tsx (Refrigerator 4-Block Schedule Grid + Live 1-Click Vista Impresora B/N 1 m)"
  kinetic_anchors:
    root: "[data-kinetic-root='fridge-schedule-stage']"
    items: "[data-kinetic-item='dose-block']"
  quiet_zones: "IntakeForm, PipelineProgress, InteractionAlertsPanel, and DeskaExportBar (80% calm readable ceramic-paper canvas with CSS transitions <= 180ms)"
  guards:
    gpu_only_props: ["transform", "opacity", "filter"]
    max_canvases: 0
    reduced_motion: "instant-final-frame"
```

---

## Capability & Skill Manifest

```yaml
chassis: F-E
phase1_discovery_skills: ["design-driven", "frontend-design"]
phase2a_core_skills: ["tailwind-4", "react-19", "frontend-design"]
phase2b_signature_skills: []
phase3a_craft_critic_skills: ["impeccable", "taste-skill", "refactoring-ui"]
phase3b_ux_critic_skills: ["web-design-guidelines", "ux-auditor-agent", "motion-accessibility"]
gates: ["verify-frontend-gates", "tsc --noEmit", "next build"]
```

---

## 1. Aesthetic Direction & Mechanical Laws

- **Archetype**: Warm Editorial Humanist Health-Instrument (`DESIGN_VARIANCE: 6`, `MOTION_INTENSITY: 3`, `VISUAL_DENSITY: 5`).
- **Anti-Slop Invariants**:
  - Zero AI purple/indigo gradients or neon glows.
  - Zero `0–2px` wireframe box-walls: cards rest on generous padding (`20–32px`), subtle tonal separation, and crisp `1px` warm-stone hairlines (`--border-subtle`) only where semantic structure demands it.
  - Zero `" / "` label clutter: every label uses natural Spanish prose or clean typographic grouping.
  - Zero developer jargon in any caregiver-facing UI (never expose JSON, API routes, Zod, SHA-256, or LLM terms to caregivers).
- **3 Mechanical Laws**:
  1. *Editorial Spine*: Centered `max-w-5xl` linear workspace progressing naturally from Patient Intake → 3-Step Live Reading → Editable Care Plan & Refrigerator Proof → Print & Deska Export.
  2. *Circadian Encoding Beyond Color*: Every daily time block (`manana`, `mediodia`, `tarde`, `noche`) is triple-encoded by (a) distinct semantic OKLCH hue & luminance, (b) bespoke geometric SVG celestial icon (Rising Sun, High Sun, Late Afternoon Sun, Crescent Moon), and (c) distinct top accent bar weight/pattern so grayscale printing preserves 100% hierarchy.
  3. *1:1 Screen-to-Paper Typographic Continuity*: Both the Web Care Plan and the `@react-pdf/renderer` printouts share **Atkinson Hyperlegible** (`KairosSans-Regular.ttf` / `KairosSans-Bold.ttf`, Braille Institute) for unmistakable `1/I/l` and `0/O` legibility in medication dosages (`50 mg`, `850 mg`, `07:15`).

---

## 2. OKLCH Runtime Color Tokens (`src/app/globals.css`)

All component classes consume semantic Tailwind CSS 4 `@theme inline` tokens (`bg-surface-canvas`, `text-text-primary`, `bg-accent-primary`, etc.) — zero hex literals or raw palette classes in TSX.

```css
:root {
  /* Ceramic Paper Surfaces */
  --surface-canvas: oklch(0.976 0.008 78);      /* Warm ceramic ivory canvas */
  --surface-card: oklch(0.996 0.003 80);        /* Crisp apothecary paper card */
  --surface-elevated: oklch(0.952 0.012 75);    /* Soft warm linen recessed/hover */

  /* Ink & Typography (WCAG AAA on canvas/card) */
  --text-primary: oklch(0.205 0.014 58);        /* Deep charcoal-espresso ink (>12:1) */
  --text-secondary: oklch(0.435 0.016 62);      /* Warm slate secondary ink (>6.2:1) */
  --text-muted: oklch(0.555 0.014 64);          /* Captions & helper metadata */

  /* Structural Hairlines */
  --border-subtle: oklch(0.875 0.014 75);       /* Warm stone hairline */
  --border-strong: oklch(0.68 0.018 68);        /* Emphasized control border */

  /* Primary Action — Calm Apothecary Teal */
  --accent-primary: oklch(0.43 0.095 186);      /* Primary CTA & active indicator */
  --accent-hover: oklch(0.37 0.095 186);        /* Pressed/hover state */
  --accent-soft: oklch(0.935 0.025 186);        /* Soft teal tint for highlights */
  --accent-foreground: oklch(0.99 0.004 85);    /* Crisp ivory on teal */

  /* 4 Circadian Time Blocks (Color + Luminance Distinct for B&W Print) */
  --block-manana: oklch(0.58 0.145 72);         /* Warm Amber — Mañana */
  --block-manana-soft: oklch(0.955 0.042 82);
  --block-mediodia: oklch(0.54 0.155 42);       /* Terracotta-Orange — Mediodía */
  --block-mediodia-soft: oklch(0.948 0.040 48);
  --block-tarde: oklch(0.44 0.135 252);         /* Deep Cobalt — Tarde */
  --block-tarde-soft: oklch(0.942 0.028 248);
  --block-noche: oklch(0.38 0.115 316);         /* Deep Plum — Noche */
  --block-noche-soft: oklch(0.938 0.028 314);

  /* Clinical Alert Severities (Grounded openFDA) */
  --severity-high: oklch(0.48 0.185 26);        /* Clinical crimson — Alta */
  --severity-high-soft: oklch(0.952 0.036 24);
  --severity-moderate: oklch(0.56 0.148 68);    /* Review amber — Moderada / NeedsReview */
  --severity-moderate-soft: oklch(0.96 0.046 80);
  --severity-info: oklch(0.45 0.095 232);       /* Calm clinical steel — Informativa */
  --severity-info-soft: oklch(0.948 0.022 232);

  /* Positive Adherence */
  --status-verified: oklch(0.46 0.115 152);
  --status-verified-soft: oklch(0.945 0.032 152);
}
```

---

## 3. Typography, Spacing & Motion

- **Display Font (`--font-display`)**: Warm editorial serif stack (`"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Georgia, serif`) for the masthead and patient plan header, communicating calm human authority.
- **Instrument & Body Font (`--font-sans`)**: **Atkinson Hyperlegible** (`public/fonts/KairosSans-Regular.ttf` & `KairosSans-Bold.ttf` loaded via `next/font/local`) across all interactive controls, dosage labels, instructions, and PDFs.
- **Numerals**: `font-variant-numeric: tabular-nums` enforced on all medication times (`07:15`, `08:00`, `14:00`, `20:00`), dosages (`50 mg`, `850 mg`), and countdown timers.
- **Touch & Readability Floor**: Minimum `44px` interactive target height (`min-h-11`) for all primary caregiver buttons and inputs; minimum `14px` body metadata, `16px` primary copy, `18–22px` medication names and times in the Refrigerator Schedule Preview.
- **Motion**: Calm `160ms cubic-bezier(0.23, 1, 0.32, 1)` transitions on buttons, progress bars, and B/N preview mode; `@media (prefers-reduced-motion: reduce)` collapses all transforms to instant opacity fades.

---

## 4. Print Legibility Contract (`src/print/*`)

### PDF 1 — Horario de Refrigerador (`FridgeSchedulePdf.tsx`)
- **Format**: US Letter Landscape (`792 × 612 pt`), `24 pt` safe print margins.
- **Typography**: Registered `KairosSans` (Atkinson Hyperlegible `.ttf`) with Spanish diacritics (`á, é, í, ó, ú, ñ, ¿, ¡`).
  - Default size (`<= 6` medications): `18–20 pt` medication names & times, `13–14 pt` food/fasting instructions.
  - Automatic density step-down (`> 6` medications): `16 pt` medication names & times, `11.5 pt` instructions so the entire day fits on 1 single refrigerator sheet without overflow.
- **B&W 1-Meter Proof**: Contrast `>= 7:1` (`#111111` ink on `#FFFFFF` paper); pure `<Svg>` circadian & food icons (zero emojis); strong `1.5 pt` black `18 × 18 pt` weekly checkboxes (`Lu Ma Mi Ju Vi Sa Do`).
- **Safety Framing**: Prominent top banner with Patient Name, Allergies, and Emergency Contact phone; bottom **"Preguntar al médico:"** box listing up to 3 priority openFDA alerts + mandatory clinical disclaimer.

### PDF 2 — Tarjeta de Emergencia Plegable (`EmergencyCardPdf.tsx`)
- **Format**: US Letter Portrait (`612 × 792 pt`) with a centered foldable wallet card (`171.2 mm × 54 mm` = `485.3 × 153.1 pt`), divided into two `85.6 mm × 54 mm` (`242.65 × 153.1 pt`) credit-card faces with outer dashed cut guides and center fold line.
- **Face A (Exterior / Identificación)**: Kairos emblem, Patient Full Name, high-contrast **ALERGIAS** callout box, and large Emergency Contact name, relation, and phone.
- **Face B (Interior / Medicación Activa)**: Compact active medication table (Name, Active Ingredient, Dosage, Daily Frequency), update date, and short clinical disclaimer.

---

## 5. Deska Community Panel Theme Contract (`panels/kairos/styles.css`)

- Strictly inherits native Deska CSS custom properties (`--deska-bg`, `--deska-surface`, `--deska-surface-raised`, `--deska-text`, `--deska-text-secondary`, `--deska-border`, `--deska-accent`, `--deska-on-accent`, `--deska-focus`, `--deska-danger`, `--deska-radius`, `--deska-radius-small`, `--deska-font-ui`, `--deska-font-mono`) so the `380 × 500 px` workspace widget adapts automatically to Deska Light and Dark themes with zero hardcoded surfaces.
