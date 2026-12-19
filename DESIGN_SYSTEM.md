# KairosBy — Design System Specification (`DESIGN_SYSTEM.md`)

> **Artefacto Canónico**: `DESIGN_SYSTEM.md`
> **Producto**: KairosBy — Kit Operativo de Medicación y Recordatorios para Familias (Web + PDF Imprimible + Deska Community Panel)
> **Estado**: Aprobado
> **Versión**: 4.1.0 (`design-driven`)

---

## 3-Line Design Read

```text
Design Read:
1. Direction/Chassis: Archetype F + E Hybrid (Warm Editorial Humanist Health-Instrument) — warm ceramic-ivory paper surfaces (--surface-canvas), crisp apothecary cards (--surface-card), deep charcoal-espresso ink (--text-primary, >12:1 WCAG AAA), apothecary teal primary action (--accent-primary), and 4 monochrome-distinct circadian block tokens paired with Atkinson Hyperlegible and tabular-nums clocks.
2. Hierarchy & Tokens: Semantic OKLCH tokens + named shadow tokens (--shadow-card, --shadow-elevated), z-index tokens (--z-sticky, --z-toast), and motion tokens (--duration-fast/base/slow, --ease-out-quint) under MotionConfig reducedMotion="user".
3. Craft Signature: Interactive Before/After Prescription-to-Schedule Stage in the Hero + 4-Station Scroll-Storytelling Showcase + 4-Tab Deliverable Studio with layoutId indicator & live 1-Click "Vista en blanco y negro (1 m)" optical proofing filter.
```

---

## Runtime Contract

**Caregiver handoff on the home page.** The landing page presents the consumer thesis ("De receta caótica a horario exacto y recordatorios seguros") alongside an interactive Before/After prescription stage, followed by the 4-station scroll showcase containing the fictional three-row sheet (`HandoffPreview`, whose Saturday-night toggle changes the visible cell and live text count together) and the zero-friction 4-Tab Deliverable Studio (`#crear-hoja`).

```yaml
tier: Tier-1
builder_model: inherit
critic_model: inherit
dispatch_receipt: "[ModelDispatch: role=kairos-designer requested=inherit resolved=active level=L4]"
allowed_edit_surfaces:
  phase2a_core:
    - "DESIGN_SYSTEM.md"
    - "public/{demo/**,icon.svg,manifest.webmanifest}"
    - "src/app/{layout.tsx,globals.css,page.tsx}"
    - "src/ui/**"
    - "src/print/**"
    - "panels/kairos/{icon.svg,index.html,styles.css}"
  phase2b_kinetic:
    - "src/ui/{MotionProvider.tsx,InteractiveHeroBackdrop.tsx,ScrollStoryShowcase.tsx,ScrollProgressBar.tsx,KairosWorkspace.tsx}"
  phase3_critics: []
api_contract_paths:
  - "src/public/care-plan.ts"
  - "src/public/api-contracts.ts"
```

---

## Craft Budget

```yaml
craft_budget:
  signature_skill: "scroll-animations + motion-accessibility"
  focal_zone: "src/ui/InteractiveHeroBackdrop.tsx + src/ui/ScrollStoryShowcase.tsx + src/ui/CarePlanPreview.tsx (3-Zone Torn-Paper Parallax with CSS 3D Circadian Dial + Refrigerator 4-Block Schedule Grid)"
  kinetic_anchors:
    root: "[data-kinetic-root='fridge-schedule-stage']"
    items: "[data-kinetic-item='dose-block']"
  quiet_zones: "IntakeForm, InteractionAlertsPanel, and RemindersStudioTab (calm ceramic-paper canvas with GPU transform/opacity transitions)"
  guards:
    gpu_only_props: ["transform", "opacity", "filter"]
    max_canvases: 0
    reduced_motion: "MotionConfig reducedMotion='user' + instant-final-frame"
```

---

## Capability & Skill Manifest

```yaml
chassis: F-E
phase1_discovery_skills: ["design-driven", "frontend-design"]
phase2a_core_skills: ["tailwind-4", "react-19", "frontend-design", "interface-design", "design-system-tokens"]
phase2b_signature_skills: ["scroll-animations", "motion-accessibility"]
phase3a_craft_critic_skills: ["impeccable", "taste-skill", "refactoring-ui"]
phase3b_ux_critic_skills: ["web-design-guidelines", "ux-auditor-agent", "motion-accessibility"]
gates: ["typecheck", "vitest", "check:panel", "next build"]
```

---

## 1. Aesthetic Direction & Mechanical Laws

- **Archetype**: Warm Editorial Humanist Health-Instrument (`DESIGN_VARIANCE: 6`, `MOTION_INTENSITY: 4`, `VISUAL_DENSITY: 5`).
- **Anti-Slop Invariants**:
  - Zero AI purple/indigo gradients or neon glows.
  - Zero `0–2px` wireframe box-walls: cards rest on generous padding (`20–32px`), subtle tonal separation (`--shadow-card`), and crisp `1px` warm-stone hairlines (`--border-subtle`).
  - Zero `" / "` label clutter: every label uses natural Spanish prose or clean typographic grouping.
  - Zero developer jargon in primary caregiver-facing UI (technical tool inspection stays optional inside `AgentWorkbench`).
- **3 Mechanical Laws**:
  1. *Editorial Spine*: Centered `max-w-5xl` workspace flowing from Interactive Hero → 4-Station Scroll Showcase → Multimodal Intake (Foto / Texto / Voz) → 4-Tab Deliverable Studio (`Horario y Seguridad` | `Recordatorios y Alarmas` | `Papel y Visita Médica` | `Panel Deska`).
  2. *Circadian Encoding Beyond Color*: Every daily time block (`manana`, `mediodia`, `tarde`, `noche`) is triple-encoded by (a) distinct semantic OKLCH hue & luminance, (b) bespoke geometric SVG celestial icon, and (c) distinct top accent bar weight/pattern so grayscale printing preserves 100% hierarchy.
  3. *Editorial Craft & Clinical Print Continuity*: Headlines use **Fraunces** (`--font-fraunces`), UI body uses **Plus Jakarta Sans** (`--font-jakarta`), and both clinical clocks/badges (`.kairos-clinical-sans`) and `@react-pdf/renderer` printouts share **Atkinson Hyperlegible** (`KairosSans-Regular.ttf` / `KairosSans-Bold.ttf`, Braille Institute) alongside the custom `K`-time circadian emblem.

---

## 2. OKLCH Runtime Color Tokens (`src/app/globals.css`)

All component classes consume semantic Tailwind CSS 4 `@theme inline` tokens (`bg-surface-canvas`, `text-fg-primary`, `bg-accent-primary`, `shadow-[var(--shadow-card)]`, etc.) — zero hex literals or `transition-all` in TSX.

```css
:root {
  --surface-canvas: oklch(0.976 0.008 78);
  --surface-card: oklch(0.996 0.003 80);
  --surface-elevated: oklch(0.952 0.012 75);
  --text-primary: oklch(0.205 0.014 58);
  --text-secondary: oklch(0.435 0.016 62);
  --text-muted: oklch(0.49 0.014 64);
  --border-subtle: oklch(0.875 0.014 75);
  --border-strong: oklch(0.60 0.018 68);
  --accent-primary: oklch(0.43 0.095 186);
  --accent-hover: oklch(0.37 0.095 186);
  --accent-soft: oklch(0.935 0.025 186);
  --accent-foreground: oklch(0.99 0.004 85);
}
```

---

## 3. Print Legibility & Deska Panel Theme Contracts

- **PDF 1 (`FridgeSchedulePdf.tsx`)**: US Letter Landscape (`792 × 612 pt`), `24 pt` safe margins, 4 corner bullseye fiducials `(16,16)`, `(760,16)`, `(16,580)`, `(760,580)`, B&W ≥7:1 contrast, weekly checkboxes (`Lu Ma Mi Ju Vi Sa Do`).
- **PDF 2 (`EmergencyCardPdf.tsx`)**: US Letter Portrait foldable wallet card (`171.2 × 54 mm`).
- **PDF 3 (`WeeklyVisitNotePdf.tsx`)**: 1-page physician summary with marked/blank/unknown counts, suggested doctor questions, and automatic schedule adjustment summary when present.
- **Deska Community Panel (`panels/kairos/styles.css`)**: Strictly inherits native `--deska-*` CSS custom properties for automatic Light/Dark adaptation.
