# CuidaBien — Mega Plan de Diseño Técnico e Implementación (EGM v2 — Refinado por Goldfish)

*   **Author:** NastaFour & xWickz
*   **Status:** Refined v2 (Post-Goldfish Adversarial Review — Ready for Final Author Confirmation)
*   **Date:** 2026-12-10
*   **Source Spec:** [`../../SPEC.md`](../../SPEC.md)
*   **Goldfish Audit Report:** [`./goldfish_review_report.md`](./goldfish_review_report.md)
*   **Target Window:** 42 horas calendario (~26 horas netas de código por desarrollador — entrega sábado 12:00 p.m.)

--------------------------------------------------------------------------------

## Overview

CuidaBien es un sistema de dos entregables acoplados por un único núcleo TypeScript compartido sin monorepo complejo:

1. **Aplicación Web (raíz del repositorio — Next.js 15 App Router + React 19 + TypeScript + Tailwind CSS 4, desplegada en Vercel):** Flujo lineal sin registro ni cuentas que transforma 1–6 fotografías de cajas/recetas y horarios de comida en un **Kit Operativo de Medicación** editable y descargable: **PDF 1 Horario Imprimible de Refrigerador** (Letter Landscape, 18–22 pt, legible en blanco y negro a 1 m con vista previa B/N en pantalla), **PDF 2 Tarjeta de Emergencia** plegable formato billetera, calendario **`.ics` RFC 5545** con alarmas -10 min, y un código comprimido autocontenido (`CB1:...`) + JSON para llevar el plan a Deska en 1 clic sin almacenar datos médicos en servidores externos.
2. **Community Panel de Deska (`panels/cuidabien/` — paquete nativo HTML/JS/CSS bajo `panel.json` `schema: 1`, `sdk: 8`):** Instalable en Deska mediante *Load a folder* sin build runtime. Comparte el 100% de la lógica pura desde `src/lib/core/` mediante un bundle estático precompilado (`core.bundle.js` generado con `esbuild`). Muestra cuenta regresiva en vivo hacia la próxima toma, checklist diario persistido en `deska.storage`, badge de alertas openFDA y expone 3 acciones MCP (`check_drug_interactions`, `get_next_dose`, `mark_dose_taken`) invocables desde Dex.

### Hallazgos Empíricos Críticos Verificados Antes de Escribir Código

1. **Contaminación de medicamentos combinados en openFDA (`limit=1` falla):** Probado en vivo contra `api.fda.gov`: `openfda.generic_name:"aspirin"&limit=1` devuelve `BUTALBITAL, ASPIRIN, AND CAFFEINE` (barbitúrico) y `metformin&limit=1` devuelve `SITAGLIPTIN AND METFORMIN`. **Solución:** consultar `limit=10` con `+AND+_exists_:drug_interactions` y priorizar etiquetas mono-ingrediente (`openfda.substance_name.length === 1` y sin `" AND "` ni `","`).
2. **Falsos negativos por clase farmacológica en openFDA:** La etiqueta real de `losartan` no contiene la palabra `"ibuprofen"`; cita **"7.3 Non-Steroidal Anti-Inflammatory Drugs (NSAIDs)"**, mientras `ibuprofen` declara `"Nonsteroidal Anti-inflammatory Drug [EPC]"` en `openfda.pharm_class_epc`. **Solución:** cruce en 2 etapas (nombre genérico + `substance_name` + expansión de clase farmacológica EPC).
3. **Política de sandbox de Deska (`permissions: ["agent"]` + `network: []`):** Los paneles de Deska con permisos de agente restringen tráfico externo para evitar exfiltración, bloquean `localStorage`/`indexedDB`, usan `deska.storage`, manejan MCP vía `deska.on('agent.action', ...)` + `deska.agent.respond(callId, result)` y heredan variables CSS `--deska-*`. **Solución:** `panels/cuidabien` opera con `"network": []` (cero rechazos de manifiesto), recibe el plan vía pegado instantáneo de token comprimido `CB1:` / archivo JSON, y ejecuta el motor de 2 etapas sobre un snapshot verificado de etiquetas reales openFDA (`openfda-snapshot.json`) cosechado en tiempo de compilación desde `api.fda.gov` con `set_id` y URLs reales de DailyMed.

--------------------------------------------------------------------------------

## The Problem

Las familias que cuidan adultos mayores polimedicados reciben recetas manuscritas, cajas con letra pequeña e indicaciones abstractas ("cada 8 horas", "en ayunas") que no encajan en sus horarios reales de comida. Las herramientas genéricas de chat obligan al cuidador a saber qué preguntar y suelen producir respuestas no auditables.

En una hackathon de 42 horas, tres riesgos técnicos determinan si el proyecto gana o se rompe frente al jurado:
*   **Alucinación clínica o falsos negativos:** Inventar interacciones sin fuente oficial destruye confianza; hacer búsqueda literal por nombre en openFDA falla el caso demo principal (*Losartán + Ibuprofeno*).
*   **Fragilidad en vivo:** Exceder el límite de 4.5 MB de Vercel con fotos grandes, agotar cuota del LLM en clics repetidos del botón Demo, o estrellarse con `@react-pdf/renderer` en Next.js 15 / React 19.
*   **Bloqueo de manifiesto en Deska:** Declarar `network` + `agent` en `panel.json` o duplicar lógica manualmente en JS plano causa fallos de carga y respuestas divergentes entre la web y Dex.

--------------------------------------------------------------------------------

## Goals

*   **G1 — Flujo operativo lineal y rápido (`< 15 s` real, `< 4 s` demo):** Transformar 1–6 fotos + perfil/comidas en un `CarePlan` editable con progreso visual en 3 etapas sin jerga de desarrollador.
*   **G2 — Cero alertas inventadas (Grounded openFDA + Post-Guard determinista):** El 100% de las alertas cita un `set_id` real de openFDA, enlace oficial a DailyMed y extracto textual verificable, encabezadas obligatoriamente por `"Preguntar al médico: "` y validadas por un filtro determinista que bloquea imperativos médicos.
*   **G3 — Entregables físicos y digitales listos para imprimir/importar:** PDF 1 Horario de Refrigerador (Letter Landscape, 18–22 pt, contraste WCAG AAA, legible en B/N con toggle en pantalla), PDF 2 Tarjeta de Emergencia plegable formato billetera (`171.2 × 54 mm`), y `.ics` RFC 5545 válido en Google Calendar y Apple Calendar.
*   **G4 — Modo Demo infalible con Human-in-the-Loop real:** Botón **"Cargar caso de ejemplo"** ("Doña Elena", alergia a Penicilina, 4 fotos limpias en `public/demo/`) con caché OCR por hash SHA-256 (cero gasto de cuota LLM en clics repetidos, incluye 1 ítem intencional con `confidence: 0.68` para demostrar confirmación visual foto-vs-dosis) + **openFDA y planificador siempre en vivo**.
*   **G5 — Community Panel Deska nativo + Dex context-aware:** Panel `panels/cuidabien` cargable con *Load a folder* (`network: []`), transferencia 1-clic vía token `CB1:` (`Ctrl+V`) o archivo JSON, persistencia diaria en `deska.storage`, y 3 acciones MCP incluyendo consultas naturales de 1 solo medicamento contra el plan activo (*"¿Le puedo dar Naproxeno a Doña Elena?"*) con notificación nativa `deska.notify` en alertas altas.
*   **G6 — Ejecución paralela 50/50 para NastaFour y xWickz:** Fronteras de archivo disjuntas después de un Hito 0 conjunto de 90 minutos.

--------------------------------------------------------------------------------

## Non-Goals

*   **NG1 — Sin login, sin base de datos ni almacenamiento de PHI en la nube:** Cero cuentas de usuario, cero PostgreSQL/Prisma, cero Upstash Redis ni `/api/sync`. Los datos médicos del paciente nunca se persisten en servidores externos.
*   **NG2 — Sin diagnóstico ni modificación de tratamientos:** Nunca diagnostica, nunca sugiere cambiar dosis ni suspender medicación.
*   **NG3 — Sin chatbot en la web:** La web es un pipeline operativo de formulario → progreso → vista editable → descargas/Deska.
*   **NG4 — Sin app móvil nativa ni SMS/WhatsApp:** Recordatorios fuera de Deska vía `.ics` estándar.
*   **NG5 — Sin publicación previa en el Marketplace de Deska:** Se entrega listo para *Load a folder* con guía paso a paso en `README.md`.

--------------------------------------------------------------------------------

## Open Questions (Única Confirmación Humana Pendiente)

Todas las decisiones técnicas de arquitectura (`OQ2` sincronización y `OQ3` sandbox Deska) quedaron cerradas tras la revisión Goldfish. Solo quedan **2 definiciones operativas del equipo** antes de ejecutar el Hito 0:

1. **Clave de LLM para Visión OCR (`GEMINI_API_KEY`):** El diseño adopta `@google/genai` (`gemini-2.5-flash`) como único proveedor (velocidad, bajo costo, JSON Schema nativo con `z.toJSONSchema()`). Confirmar si ya cuentan con `GEMINI_API_KEY` activa para local y Vercel (alternativa de respaldo único: `OPENAI_API_KEY` con `gpt-4o-mini` si no tienen clave de Gemini).
2. **Asignación de carriles:** Confirmar quién toma **Carril A** (Core TS + APIs + openFDA + Panel Deska/MCP) y quién toma **Carril B** (UI Web + PDFs + `.ics` UX + Video 2 min) entre **NastaFour** y **xWickz**.

--------------------------------------------------------------------------------

## Critical User Journeys (CUJs)

### CUJ 1: Cuidador genera el Kit Operativo (Demo 1-Clic o Fotos Reales)

*   **Given**: El cuidador abre la web de CuidaBien en Vercel sin iniciar sesión.
*   **When**: Hace clic en **"Cargar caso de ejemplo"** (o sube 1–6 fotos `.jpg/.png/.webp`, ingresa paciente, alergias, contacto de emergencia y horarios de comida) y presiona **"Generar Kit Operativo"**.
*   **Then**:
    1. El cliente comprime las fotos (`<= 960 px`, JPEG `0.72`) y ejecuta 3 pasos visibles:
       * Paso 1 (`POST /api/extract`): *"Leyendo medicamentos..."*
       * Paso 2 (`POST /api/interactions`): *"Verificando interacciones en openFDA..."*
       * Paso 3 (local `< 5 ms`): *"Organizando horarios..."*
    2. Si algún medicamento tiene `confidence < 0.75` (como Ibuprofeno en el caso demo), aparece una tarjeta ámbar junto a la miniatura de su foto con botón 1-clic **"Confirmar dosis"** o edición rápida (las descargas muestran aviso si aún hay ítems sin confirmar, pero no bloquean de forma rígida tras confirmación o descarte).
    3. El cuidador puede editar dosis/horarios, agregar un medicamento manual o eliminar uno erróneo; el horario se recalcula al instante y si cambia un principio activo se muestra un botón/disparo controlado **"Re-verificar en openFDA"** marcando alertas previas como desactualizadas hasta completar la consulta.
    4. Descarga **PDF Refrigerador**, **PDF Tarjeta de Emergencia**, **Calendario `.ics`** y pulsa **"Copiar para Deska"** (copia el token `CB1:...` + ofrece descargar `cuidabien-plan.json`).

### CUJ 2: Adulto Mayor utiliza los entregables físicos (Color y Blanco/Negro)

*   **Given**: El cuidador descargó e imprimió los dos PDFs (o alterna el botón **"Vista Impresora B/N (1 m)"** en pantalla durante la demo).
*   **When**: Revisa o pega el Horario de Refrigerador y recorta la Tarjeta de Emergencia.
*   **Then**:
    1. PDF 1 (Letter Landscape) muestra bloques **Mañana**, **Mediodía**, **Tarde**, **Noche** con tipografía `18–22 pt` (paso automático a `16 pt` si hay `> 6` medicamentos), contraste `>= 7:1`, íconos SVG vectoriales (sol, mediodía, tarde, luna; cubiertos / ayunas) y bordes diferenciados para lectura en B/N a 1 metro, casillas `Lu Ma Mi Ju Vi Sa Do`, recuadro **"Preguntar al médico:"** y aviso clínico obligatorio.
    2. PDF 2 muestra tarjeta plegable (`171.2 × 54 mm`, dos caras de `85.6 × 54 mm`) con guías de corte y doblez, alergias destacadas, contacto de emergencia y tabla de medicamentos activos.

### CUJ 3: Seguimiento en Deska Community Panel + Consultas Naturales a Dex (MCP)

*   **Given**: `panels/cuidabien` está cargado en Deska (*Load a folder*).
*   **When**:
    1. El cuidador pega el token `CB1:...` con `Ctrl+V` (o importa el `.json` / pulsa **"Cargar Caso Demo"** en el panel), ve la cuenta regresiva en vivo al próximo bloque y hace clic en **"Marcar toma completada"**.
    2. El usuario pregunta a Dex: *"¿Le puedo dar Naproxeno a Doña Elena para el dolor de rodilla?"* o *"¿Qué le toca tomar ahora?"*.
*   **Then**:
    1. `deska.storage` persiste el plan (`cuidabien:carePlan`) y el registro del día (`cuidabien:taken:YYYY-MM-DD`); la cuenta regresiva avanza al siguiente bloque pendiente y sobrevive recargas del panel.
    2. Dex invoca `check_drug_interactions({ medications: ["Naproxeno"], include_active_plan: true })`, `get_next_dose({})` o `mark_dose_taken({ dose_id })`. El panel responde mediante `deska.agent.respond(callId, result)` con citas reales de openFDA (`set_id` + URL DailyMed) bajo `"Preguntar al médico:"` y dispara `deska.notify(...)` si detecta una interacción `severity: "alta"`.

--------------------------------------------------------------------------------

## Technical Plan (Architecture)

### 1. Topología del Repositorio (Next.js 15 Único + Panel Deska Estático)

```text
deskaton Nastafour Wickz/
├── SPEC.md                                 # Requerimientos originales
├── README.md                               # Guía limpia de instalación + pasos Deska
├── .env.example                            # GEMINI_API_KEY, OPENFDA_API_KEY (opcional)
├── package.json                            # Next.js 15, Zod v4, Vitest, esbuild, @react-pdf/renderer
├── next.config.ts                          # serverExternalPackages + alias canvas:false
├── vitest.config.ts                        # Tests unitarios y de integración opt-in
├── scripts/
│   ├── harvest-fda.ts                      # Cosecha en vivo ~30 fármacos reales -> openfda-snapshot.json
│   └── check-panel.ts                      # Valida panel.json, existencia de core.bundle.js y schemas
├── public/
│   ├── demo/                               # 4 PNGs limpios (Losartán, Ibuprofeno, Omeprazol, Metformina)
│   └── fonts/                              # Inter-Regular.ttf, Inter-Bold.ttf (acentos ES offline)
├── src/
│   ├── lib/
│   │   ├── core/                           # Lógica pura compartida (Web + Tests + esbuild -> Deska)
│   │   │   ├── schemas.ts                  # Contratos Zod v4 + tipos TS canónicos
│   │   │   ├── normalize.ts                # Mapa ES->EN (~30 divergentes) + deduplicador
│   │   │   ├── openfda-snapshot.json       # Snapshot cosechado de api.fda.gov (~30 fármacos reales)
│   │   │   ├── openfda.ts                  # Motor 2-etapas (live -> verified_snapshot) + EPC
│   │   │   ├── scheduler.ts                # Planificador determinista + getNextDose + rollover
│   │   │   ├── ics.ts                      # Generador RFC 5545 (X-WR-TIMEZONE, COUNT, 75-byte fold)
│   │   │   ├── codec.ts                    # Token CB1: (deflate-raw + Base64URL) sin dependencias
│   │   │   ├── demo-fixture.ts             # Perfil "Doña Elena" + hashes SHA-256 + 4 MedicationItem
│   │   │   └── panel-bridge.ts             # Entrypoint browser-safe para esbuild -> core.bundle.js
│   │   ├── ocr-agent.ts                    # Agente 1: Gemini 2.5 Flash OCR + SHA-256 demo cache
│   │   └── alert-writer.ts                 # Redactor español acotado + regex post-guard clínico
│   ├── app/
│   │   ├── layout.tsx                      # Fuente, metadatos, idioma es
│   │   ├── globals.css                     # Tailwind CSS 4 tokens (design-driven)
│   │   ├── page.tsx                        # Flujo único: Ingesta -> 3 Pasos -> Kit Editable
│   │   └── api/
│   │       ├── extract/route.ts            # POST JSON: OCR + dedup (maxDuration=60)
│   │       └── interactions/route.ts       # POST JSON: openFDA 2-etapas + alert-writer (maxDuration=60)
│   └── components/
│       ├── IntakeForm.tsx                  # Datos paciente + compresor <=960px + botón Demo
│       ├── PipelineProgress.tsx            # Barra de 3 pasos en tiempo real sin jerga
│       ├── CarePlanPreview.tsx             # Edición inline + Photo-Crop confirm + Toggle B/N 1m
│       ├── DeskaExportBar.tsx              # Copiar token CB1:, descargar JSON, guía rápida
│       └── pdf/
│           ├── FridgeSchedulePdf.tsx       # PDF 1 Letter Landscape (18-22pt, SVG, B/N)
│           ├── EmergencyCardPdf.tsx        # PDF 2 Tarjeta Billetera plegable (171.2x54mm)
│           └── downloadPdf.ts              # Importación dinámica cliente pdf(<Doc/>).toBlob()
├── test/
│   ├── normalize.test.ts
│   ├── openfda.test.ts                     # Fixtures reales + integración LIVE_FDA=1
│   ├── scheduler.test.ts
│   ├── ics.test.ts
│   ├── codec.test.ts
│   └── alert-writer.test.ts                # Pruebas del regex post-guard clínico
└── panels/
    └── cuidabien/                          # Community Panel Deska (Load a folder, cero build runtime)
        ├── panel.json                      # schema:1, sdk:8, permissions:["agent","notify"], network:[]
        ├── icon.svg                        # Ícono SVG limpio
        ├── index.html                      # Carga /__deska/sdk.js + ./core.bundle.js + app/actions
        ├── styles.css                      # Variables nativas --deska-* (dark/light automático)
        ├── core.bundle.js                  # Artefacto generado por `pnpm build:panel` (~55 KB)
        ├── app.js                          # Countdown, deska.storage, paste CB1:/JSON, demo loader
        └── actions.js                      # deska.on('agent.action') -> 3 acciones MCP + deska.notify
```

### 2. Flujo de Datos (2 Endpoints JSON + Planificador Local + Puente `CB1:`)

```mermaid
flowchart LR
    U["Cuidador: 1-6 Fotos (<=960px) + Perfil + Comidas"] --> E1["POST /api/extract (JSON)"]
    E1 -->|"SHA-256 hit (Demo) o Gemini 2.5 Flash + Dedup"| M["MedicationItem[] + confidence"]
    M --> E2["POST /api/interactions (JSON)"]
    E2 -->|"openFDA live (limit=10 single-ingredient + EPC) -> verified_snapshot fallback + alert-writer post-guard"| A["InteractionAlert[] + unverified/failed"]
    A --> S["buildSchedule() en navegador (<5ms)"]
    S --> PLAN["CarePlan Validado (Editable)"]
    PLAN --> P1["PDF 1 Refrigerador"]
    PLAN --> P2["PDF 2 Tarjeta Emergencia"]
    PLAN --> ICS["Calendario .ics"]
    PLAN --> CB["Token CB1: (deflate-raw) / JSON"]
    CB -->|"Ctrl+V o Importar"| DESKA["Deska Panel (network:[], deska.storage)"]
    DESKA <-->|"deska.on('agent.action') + core.bundle.js"| DEX["Dex / Agentes MCP"]
```

### 3. Contratos de Datos Canónicos (`src/lib/core/schemas.ts`)

Contratos autocontenidos (preservan el 100% de las interfaces de `SPEC.md` con extensiones opcionales documentadas):

```typescript
export type IntakeCondition = "ayunas" | "con_alimentos" | "antes_de_dormir" | "indistinto";
export type AlertSeverity = "alta" | "moderada" | "informativa";
export type DoseBlock = "manana" | "mediodia" | "tarde" | "noche";
export type DataSourceMode = "openfda_live" | "openfda_verified_snapshot" | "mixed";

export interface PatientProfile {
  id: string; // Determinista: slug(name) + hash corto de nombre+teléfono
  name: string;
  allergies: string[];
  emergencyContact: {
    name: string;
    relation: string;
    phone: string;
  };
  mealSchedule: {
    breakfast: string; // "HH:MM", ej. "08:00"
    lunch: string;     // "HH:MM", ej. "14:00"
    dinner: string;    // "HH:MM", ej. "20:00"
    bedtime: string;   // "HH:MM", ej. "22:00"
  };
}

export interface MedicationItem {
  id: string;                 // Determinista: slug(activeIngredientEn + "-" + dosage)
  brandName: string;
  activeIngredientEs: string;
  activeIngredientEn: string; // INN/USAN en minúsculas para openFDA
  dosage: string;             // ej. "50 mg"
  frequencyHours: number | null;
  timesPerDay: number;        // 0 = PRN ("según necesidad"), 1..4 = diario
  intakeCondition: IntakeCondition;
  notes?: string;
  // Extensiones opcionales retrocompatibles:
  confidence?: number;        // 0..1 del Agente Extractor
  needsReview?: boolean;      // true si confidence < 0.75
  durationDays?: number | null;
  sourceImageIndices?: number[];
  pharmClassEpc?: string[];
}

export interface InteractionAlert {
  id: string;                 // Determinista: "int-" + sortedPair.join("-")
  drugsInvolved: [string, string];
  severity: AlertSeverity;
  summaryForDoctor: string;   // Siempre inicia con "Preguntar al médico: "
  sourceUrl: string;          // URL oficial DailyMed (setid) o openFDA
  rawExcerpt?: string;        // Extracto textual real FDA (<= 600 chars)
  setId?: string;
  matchedBy?: "generic_name" | "pharm_class" | "warning_text";
  sourceMode?: "openfda_live" | "openfda_verified_snapshot";
}

export interface ScheduledDose {
  id: string;                 // Determinista: `dose-${block}-${time.replace(":", "")}`
  time: string;               // "HH:MM"
  block: DoseBlock;
  medications: {
    medicationId: string;
    name: string;
    dosage: string;
    instruction: string;
  }[];
  takenToday?: boolean;
}

export interface CarePlan {
  patient: PatientProfile;
  medications: MedicationItem[];
  interactions: InteractionAlert[];
  schedule: ScheduledDose[];
  prnMedications?: MedicationItem[]; // Medicamentos con timesPerDay === 0
  unverifiedMedications?: string[];  // HTTP 404 real en openFDA
  failedMedications?: string[];      // Error transitorio de red/429/5xx
  disclaimer: string;
  generatedAt: string;               // ISO 8601
}
```

### 4. Contratos HTTP Exactos (Carril A ↔ Carril B)

Ambas rutas exportan `export const runtime = "nodejs"`, `export const maxDuration = 60`, `export const dynamic = "force-dynamic"`. Validación Zod previa responde `400 { error: string, details?: unknown }`.

1. **`POST /api/extract`**
   * **Request JSON:**
     ```typescript
     {
       images: Array<{ mimeType: "image/jpeg" | "image/png" | "image/webp"; base64: string }>; // min 1, max 6; base64 SIN prefijo data:
       liveOcr?: boolean; // default false; true salta el caché SHA-256 demo para QA
     }
     ```
   * **Response `200` JSON:**
     ```typescript
     {
       medications: MedicationItem[];
       deduplicatedCount: number;
       ocrMode: "gemini_live" | "demo_cached_capture" | "demo_fallback";
       warnings: string[]; // ej. "Imagen 2 sin texto legible de medicamento"
     }
     ```
2. **`POST /api/interactions`**
   * **Request JSON:**
     ```typescript
     {
       medications: Array<Pick<MedicationItem, "brandName" | "activeIngredientEs" | "activeIngredientEn" | "dosage">>;
     }
     ```
   * **Response `200` JSON:**
     ```typescript
     {
       interactions: InteractionAlert[];
       unverifiedMedications: string[]; // Sin etiqueta en openFDA (404)
       failedMedications: string[];     // Falla temporal openFDA (timeout/429/5xx)
       sourceMode: DataSourceMode;
       disclaimer: string;
     }
     ```

### 5. Motor openFDA de 2 Etapas + Seguridad Clínica (`openfda.ts` + `alert-writer.ts`)

1. **Tipo de retorno discriminado (cumple `SPEC.md` CU-02):**
   ```typescript
   export type OpenFdaLookupResult =
     | { status: "found"; label: SingleIngredientLabel; sourceMode: "openfda_live" | "openfda_verified_snapshot" }
     | { status: "not_found" }
     | { status: "error"; httpStatus?: number; reason: string };
   ```
2. **Selección anti-combos (`limit=10`):**
   * Query primaria en servidor: `https://api.fda.gov/drug/label.json?search=openfda.generic_name:"<drug>"+AND+_exists_:drug_interactions&limit=10` usando `fetch(url, { next: { revalidate: 86400 }, signal: AbortSignal.timeout(6000) })` (y `&api_key=${process.env.OPENFDA_API_KEY}` si existe).
   * Filtrar etiquetas donde `openfda.substance_name?.length > 1` o `generic_name` incluya `" AND "` / `","` (salvo que el insumo sea explícitamente combinado).
   * Si las 10 etiquetas son descartadas o la primaria devuelve 404, ejecutar fallback `openfda.substance_name:"<drug>"&limit=10` leyendo `drug_interactions` o `warnings`.
   * Si la consulta de red falla (`timeout`/`429`/`5xx`), caer automáticamente al Tier 2 (`openfda-snapshot.json`, cosechado de `api.fda.gov` con `pnpm harvest:fda` para ~30 fármacos geriátricos: *losartan, ibuprofen, naproxen, aspirin, warfarin, metformin, omeprazole, clopidogrel, atorvastatin, simvastatin, amlodipine, enalapril, lisinopril, levothyroxine, furosemide, hydrochlorothiazide, digoxin, sertraline, fluoxetine, metoprolol, atenolol, acetaminophen, diclofenac, celecoxib, spironolactone, apixaban, rivaroxaban, glibenclamide/glyburide, insulin glargine, gabapentin*).
3. **Cruce bidireccional deduplicado + Expansión EPC:**
   * Para cada par desordenado `{A, B}` (`pairKey = [aEn, bEn].sort().join("::")`), buscar términos de `B` (nombre genérico, `substance_name` y sinónimos de su `pharm_class_epc`) dentro de `A.drug_interactions`/`A.warnings` y viceversa.
   * Consolidar coincidencias recíprocas `(A→B)` y `(B→A)` en **una sola** `InteractionAlert`, reteniendo la severidad más alta (`alta > moderada > informativa`) y la cita más específica.
4. **Post-Guard determinista clínico (`alert-writer.ts`):**
   * Redacción en español vía Gemini 2.5 Flash estrictamente sobre `rawExcerpt` + plantilla determinista si falla el LLM.
   * **Verificador obligatorio posterior al LLM:**
     1. Garantiza prefijo exacto `"Preguntar al médico: "`.
     2. Ejecuta regex bloqueante `/\b(suspend[ae]s?|deje de tomar|dejá de tomar|reduzc[ae]|aument[ae]|cambi[ae] la dosis|reemplac[ae]|tome en su lugar)\b/i`; si dispara, descarta la salida del LLM y aplica la plantilla determinista segura citando el extracto FDA.

### 6. Planificador Determinista (`scheduler.ts`) y Calendario `.ics` (`ics.ts`)

*   **Precedencia estricta de reglas en `buildSchedule`:**
    1. Si `timesPerDay === 0` (PRN / según necesidad): no crea horario fijo; devuelve el medicamento en `CarePlan.prnMedications`.
    2. `intakeCondition === "ayunas"`: `breakfast - 45 min` (y si `timesPerDay === 2`, segunda toma a `dinner - 60 min`). Nunca se fusiona con medicamentos `con_alimentos`.
    3. `intakeCondition === "antes_de_dormir"`: `bedtime - 15 min`.
    4. `intakeCondition === "con_alimentos"`: `1/día -> breakfast`; `2/día -> [breakfast, dinner]`; `3/día -> [breakfast, lunch, dinner]`; `4/día -> [breakfast, lunch, dinner, bedtime]`.
    5. `intakeCondition === "indistinto"`: `24h/1 -> breakfast`; `12h/2 -> [breakfast, clamp(breakfast+12h, dinner, bedtime)]`; `8h/3 -> [breakfast, breakfast+8h, min(breakfast+16h, bedtime)]`; `6h/4 -> [breakfast, breakfast+6h, breakfast+12h, bedtime]`.
*   **Consolidación y ordenamiento:** Tomas con diferencia `<= 15 min` y condición compatible se agrupan en un solo `ScheduledDose` con `id = dose-${block}-${time.replace(":", "")}`. El orden diario usa clave lógica iniciando en `05:00` (`(mins < 300 ? mins + 1440 : mins)`) para que tomas de medianoche (`00:00–04:59`) aparezcan al final de `noche` y nunca antes del desayuno.
*   **Calendario `.ics` (`ics.ts`):** Emite `X-WR-TIMEZONE:<tz>` (obtenida del navegador), `UID:cuidabien-<patientId>-<doseId>@cuidabien.app`, `RRULE:FREQ=DAILY` (añadiendo `;COUNT=<maxDurationDays>` si todos los fármacos de ese bloque tienen `durationDays` finito), `VALARM` `-PT10M`, escape RFC 5545 (`\n`, `\,`, `\;`) y line folding estricto a `<= 75` **octetos UTF-8** vía `TextEncoder` + CRLF (`\r\n`).

### 7. Caso Demo Determinista (`src/lib/core/demo-fixture.ts`)

Perfil **"Doña Elena Martínez"** (Alergias: `["Penicilina"]`; Emergencia: `Carlos Martínez`, `Hijo`, `+52 55 4123 8890`; Comidas: `08:00 / 14:00 / 20:00 / 22:00`):
1. **Omeprazol 20 mg** (`omeprazole`) — `1/día`, `ayunas`, `confidence: 0.96` → **`07:15` (Mañana)**
2. **Losartán 50 mg** (`losartan`) — `1/día`, `indistinto`, `confidence: 0.95` → **`08:00` (Mañana)**
3. **Metformina 850 mg** (`metformin`) — `2/día`, `con_alimentos`, `confidence: 0.94` → **`08:00` (Mañana)** y **`20:00` (Noche)**
4. **Ibuprofeno 400 mg** (`ibuprofen`) — `cada 8h` (`3/día`), `con_alimentos`, `durationDays: 5`, **`confidence: 0.68, needsReview: true`** (nota manuscrita simulada para demostrar confirmación visual foto-vs-dosis) → **`08:00`, `14:00` (Mediodía), `20:00`**

Interacción garantizada en vivo contra openFDA: **Losartán + Ibuprofeno** (`severity: "alta"`, `matchedBy: "pharm_class"`, cita real sección `7.3 NSAIDs` + enlace DailyMed).

### 8. Community Panel de Deska (`panels/cuidabien/`)

#### Manifiesto Exacto (`panels/cuidabien/panel.json`)

```json
{
  "schema": 1,
  "id": "cuidabien-med-tracker",
  "name": "CuidaBien",
  "version": "0.1.0",
  "description": "Seguimiento diario de medicación familiar con cuenta regresiva y verificación openFDA para Dex.",
  "author": "NastaFour & xWickz",
  "icon": "icon.svg",
  "category": "productivity",
  "sdk": 8,
  "permissions": ["agent", "notify"],
  "network": [],
  "contributes": {
    "panel": {
      "entry": "index.html",
      "scope": "workspace",
      "size": {
        "width": 380,
        "height": 500
      }
    }
  },
  "agent": {
    "summary": "Tracks an active family medication care plan, live countdown to the next dose, daily adherence state, and checks drug interactions against verified openFDA labels.",
    "actions": [
      {
        "name": "check_drug_interactions",
        "description": "Checks drug interactions against verified openFDA labels (including pharmacologic class matches like NSAID + ARB). When include_active_plan is true (default), merges the queried drugs with the active patient's medication list.",
        "kind": "read",
        "input": {
          "type": "object",
          "properties": {
            "medications": {
              "type": "array",
              "minItems": 1,
              "maxItems": 15,
              "items": { "type": "string", "maxLength": 100 }
            },
            "include_active_plan": {
              "type": "boolean"
            }
          },
          "required": ["medications"]
        }
      },
      {
        "name": "get_next_dose",
        "description": "Returns the next pending scheduled dose, minutes remaining, medication list, food instructions, and active openFDA alert count for the current care plan.",
        "kind": "read",
        "input": {
          "type": "object",
          "properties": {
            "patient_id": { "type": "string", "maxLength": 80 }
          }
        }
      },
      {
        "name": "mark_dose_taken",
        "description": "Marks a scheduled dose as taken for today in deska.storage and returns updated daily adherence status and the next upcoming dose.",
        "kind": "write",
        "input": {
          "type": "object",
          "properties": {
            "dose_id": { "type": "string", "maxLength": 80 }
          },
          "required": ["dose_id"]
        }
      }
    ]
  }
}
```

#### Runtime Deska, Persistencia y Tokens CSS
*   **SDK Handshake:** `<script src="/__deska/sdk.js"></script>` + `<script src="./core.bundle.js"></script>`, inicializado con `const init = await deska.ready();`.
*   **Claves `deska.storage`:**
    *   `"cuidabien:carePlan"` → objeto `CarePlan` serializado.
    *   `"cuidabien:taken:YYYY-MM-DD"` → `Record<string, string>` (`{ [doseId]: ISO8601 }`), reinicio automático por fecha local cada mañana.
*   **Handler MCP (`actions.js`):**
    *   Registra `deska.on('agent.action', async ({ callId, action, input }) => { ... await deska.agent.respond(callId, result); })`.
    *   `check_drug_interactions`: si `include_active_plan !== false` y existe plan activo, une `input.medications` con `plan.medications`; si resulta `< 2` medicamentos sin plan activo, devuelve `{ ok: false, error: "needs_at_least_two_or_active_plan" }`. Al hallar `severity: "alta"`, dispara `try { await deska.notify(...) } catch {}` degradando silenciosamente si el permiso fue rechazado.
    *   `get_next_dose`: si `patient_id` se especifica y no coincide con el plan activo, retorna `{ hasActivePlan: false, reason: "patient_not_found", activePatientId }`. Si ya se completaron todas las tomas de hoy, retorna la primera toma de mañana con `isTomorrow: true` y `minutesUntil` cruzando medianoche.
    *   `mark_dose_taken`: valida que `dose_id` exista en `plan.schedule` (si no existe devuelve `{ ok: false, error: "unknown_dose_id" }`), es idempotente si ya estaba marcada (`alreadyTaken: true`), actualiza `deska.storage` y re-renderiza la UI inmediatamente.
*   **Estilos nativos (`styles.css`):** Usa exclusivamente los tokens verificados de Deska: `--deska-bg`, `--deska-surface`, `--deska-surface-raised`, `--deska-text`, `--deska-text-secondary`, `--deska-border`, `--deska-accent`, `--deska-on-accent`, `--deska-focus`, `--deska-danger`, `--deska-radius`, `--deska-radius-small`, `--deska-font-ui`, `--deska-font-mono`.

--------------------------------------------------------------------------------

## Alternatives Considered

### Alternative A: Monorepo pnpm (`packages/core` + `apps/web`) vs. App Next.js Única + `esbuild` Bridge
*   **Pros del monorepo:** Separación física de paquetes.
*   **Cons del monorepo:** Config extra de `pnpm-workspace.yaml`, `transpilePackages`, raíz de deploy en Vercel, y aun así no resuelve la importación desde `panels/cuidabien` sin bundler.
*   **Decisión (adoptada tras Goldfish):** App Next.js 15 única en raíz + `src/lib/core/` + script de 1 línea `pnpm build:panel` (`esbuild src/lib/core/panel-bridge.ts --bundle --format=iife --global-name=CuidaBienCore --outfile=panels/cuidabien/core.bundle.js`). Cero fricción de deploy en Vercel y cero duplicación con Deska.

### Alternative B: SSE `POST /api/pipeline` vs. 2 Endpoints JSON Secuenciales
*   **Pros de SSE:** Un único request HTTP.
*   **Cons de SSE:** `EventSource` no soporta `POST`, requiere parser manual de chunks, sufre buffering en proxies/Vercel, duplica lógica con `/api/interactions` y pierde el resultado del OCR si falla openFDA.
*   **Decisión (adoptada tras Goldfish):** Dos endpoints JSON (`POST /api/extract` → `POST /api/interactions`) + `buildSchedule()` local. Exactamente la misma barra de progreso de 3 pasos en UI, recuperación parcial y reutilización total en edición manual.

### Alternative C: Sincronización Web ↔ Deska (Upstash Redis `/api/sync` vs. Token Comprimido `CB1:` + JSON)
*   **Pros de Redis:** Código de 6 dígitos corto.
*   **Cons de Redis:** Contradice `NG1`, exige infraestructura externa, almacena datos médicos (PHI) en terceros y falla bajo `network: []` en paneles Deska con `permissions: ["agent"]`.
*   **Decisión (adoptada tras Goldfish):** Token autocontenido `CB1:<deflate-raw+base64url>` copiado en 1 clic y pegado con `Ctrl+V` en Deska + descarga/importación `cuidabien-plan.json` + botón demo en panel.

### Alternative D: Motor de PDF (`@react-pdf/renderer@4.9.2` vs. `pdfmake@0.3.16`)
*   **Verificación empírica:** `@react-pdf/renderer@4.9.2` declara soporte oficial para React 19 (`peerDependencies.react: "^19.0.0"`).
*   **Mitigación obligatoria:** Ejecutar un **spike de 30 minutos en Hito 0** con `serverExternalPackages: ['@react-pdf/renderer']`, alias `canvas: false`, importación dinámica en cliente (`await import('@react-pdf/renderer')`) y fuentes locales `.ttf` en `public/fonts/`. Si el build de producción (`pnpm build`) falla en ese spike, conmutar de inmediato a `pdfmake@0.3.16` antes de construir el resto de la UI.

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Seguridad Clínica:** Disclaimer visible en Web, PDF 1, PDF 2, `.ics`, Panel Deska y respuestas MCP. Post-guard determinista en `alert-writer.ts` bloquea cualquier verbo imperativo de suspensión/cambio de dosis y exige el prefijo `"Preguntar al médico: "`.
*   **Privacidad:** Fotos comprimidas en navegador (`<= 960 px`, JPEG `0.72`, máx. 6 fotos, `< 3 MB` Base64 total para respetar el límite de 4.5 MB de Vercel), procesadas en RAM y descartadas al terminar el request. Prohibido imprimir nombres, alergias o medicamentos en `console.log`.
*   **Compatibilidad Zod v4 + Gemini:** Usar `z.toJSONSchema(schema)` nativo de Zod v4 (eliminando la clave raíz `$schema` antes de pasarla a `responseJsonSchema` en `@google/genai`). Nunca instalar `zod-to-json-schema`.
*   **Accesibilidad e Impresión:** Web WCAG AA sin login (`>= 44 px` touch targets) siguiendo `design-driven`; PDF 1 Letter Landscape con tipografía `18–22 pt` (step-down automático a `16 pt` si `> 6` medicamentos), contraste `>= 7:1` y verificación en pantalla mediante toggle **"Vista Impresora B/N (1 m)"**.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Propiedad de Archivos (División 50/50 — Cero Conflictos de Merge)

*   **Hito 0 Conjunto (H0 – H1.5):** Ambos fijan e instalan TODAS las dependencias en `package.json` y `pnpm-lock.yaml`, configuran `next.config.ts`, `vitest.config.ts`, `public/fonts/*`, `public/demo/*.png`, `src/lib/core/schemas.ts`, `demo-fixture.ts`, ejecutan el spike de 30 min de `@react-pdf/renderer` + `pnpm build` y validan que un `panels/cuidabien/panel.json` mínimo carga en Deska (*Load a folder*) y responde a Dex.
*   **Carril A (Core + Backend + Deska Panel/MCP):**
    *   Dueño exclusivo de: `src/lib/core/*`, `src/lib/ocr-agent.ts`, `src/lib/alert-writer.ts`, `src/app/api/*`, `scripts/harvest-fda.ts`, `scripts/check-panel.ts`, `test/*`, `panels/cuidabien/*`.
*   **Carril B (Frontend Web + PDFs + `.ics` UX + Docs/Video):**
    *   Dueño exclusivo de: `src/app/{layout.tsx,globals.css,page.tsx}`, `src/components/*`, `README.md`, `.env.example`, guion y video de 2 minutos.

### Target Files & Rationale

1. **`package.json`, `next.config.ts`, `vitest.config.ts`, `tsconfig.json`, `.env.example` (Hito 0):** Setup Next.js 15 + React 19 + Tailwind CSS 4 + Zod v4 + `@google/genai@^1` + `@react-pdf/renderer@^4.9.2` + `esbuild` + `vitest`; scripts `dev`, `build`, `test`, `typecheck`, `harvest:fda`, `build:panel`, `check:panel`.
2. **`public/fonts/Inter-Regular.ttf`, `Inter-Bold.ttf` y `public/demo/{losartan,ibuprofeno,omeprazol,metformina}.png` (Hito 0):** Fuentes locales para PDF con diacritícos en español + 4 imágenes de muestra limpias y sin copyright (incluyendo una nota de dosis manuscrita en Ibuprofeno para disparar el checkpoint visual de confianza).
3. **`src/lib/core/schemas.ts` y `demo-fixture.ts` (Hito 0):** Contratos canónicos Zod v4 + fixture de Doña Elena con hashes SHA-256 reales de las 4 imágenes demo.
4. **`src/lib/core/normalize.ts` (Carril A):** Mapa de ~30 principios activos ES→EN de alta divergencia + deduplicador determinista receta+caja.
5. **`scripts/harvest-fda.ts` → `src/lib/core/openfda-snapshot.json` (Carril A):** Cosecha etiquetas reales mono-ingrediente de ~30 fármacos geriátricos desde `api.fda.gov` (`set_id`, `effective_time`, DailyMed URL, `pharm_class_epc`, extractos reales).
6. **`src/lib/core/openfda.ts` (Carril A):** Cliente `limit=10` anti-combos, unión discriminada `found | not_found | error`, expansión EPC, cruce bidireccional deduplicado y fallback automático `openfda_live → openfda_verified_snapshot`.
7. **`src/lib/core/scheduler.ts`, `ics.ts`, `codec.ts`, `panel-bridge.ts` (Carril A):** Planificador determinista con precedencia/PRN/orden `05:00` + `getNextDose` con rollover nocturno; generador `.ics` RFC 5545 con `X-WR-TIMEZONE`, `COUNT` y folding UTF-8 de 75 bytes; codec `CB1:` con `CompressionStream('deflate-raw')`; entrypoint de bundle `esbuild`.
8. **`src/lib/ocr-agent.ts`, `alert-writer.ts`, `src/app/api/{extract,interactions}/route.ts` (Carril A):** OCR Gemini 2.5 Flash con `z.toJSONSchema()` + caché SHA-256 demo; redactor español con regex post-guard clínico; endpoints JSON `maxDuration = 60`.
9. **`panels/cuidabien/{panel.json,icon.svg,index.html,styles.css,core.bundle.js,app.js,actions.js}` + `scripts/check-panel.ts` (Carril A):** Community Panel nativo `network: []`, tokens `--deska-*`, cuenta regresiva, `deska.storage`, pegado `Ctrl+V` de `CB1:` / JSON, demo 1-clic, y las 3 acciones MCP con `include_active_plan` + `deska.notify`.
10. **`src/app/{layout.tsx,globals.css,page.tsx}` + `src/components/{IntakeForm,PipelineProgress,CarePlanPreview,DeskaExportBar}.tsx` (Carril B):** UI minimalista accesible (pasando flujo `design-driven`), compresor `<canvas>` `<= 960px`, barra de 3 pasos, confirmación foto-vs-dosis para ítems `needsReview`, edición inline + re-verificación openFDA, toggle **"Vista Impresora B/N (1 m)"**, y barra de exportación `CB1:` / JSON.
11. **`src/components/pdf/{FridgeSchedulePdf,EmergencyCardPdf,downloadPdf}.ts(x)` (Carril B):** PDF 1 Landscape 18–22 pt con SVG y casillas `Lu Ma Mi Ju Vi Sa Do`, PDF 2 Tarjeta Billetera plegable `171.2 × 54 mm`, descarga cliente vía `await import('@react-pdf/renderer')`.
12. **`test/*.test.ts` (Carril A) y `README.md` (Carril B):** Suite Vitest completa + documentación limpia reproducible.

### Cronograma Realista (~26 h netas / dev en ventana de 42 h)

| Bloque | Horas Netas | Carril A (Core + API + Deska/MCP) | Carril B (Web UI + PDFs + Video) | Gate de Salida |
| --- | --- | --- | --- | --- |
| **0. Contratos & Spikes** | 0–1.5 h | Monorepo-free setup, `schemas.ts`, `demo-fixture.ts`, prueba `panel.json` en Deska | `public/demo/*.png`, `public/fonts/*.ttf`, spike 30 min `@react-pdf/renderer` + `pnpm build` | `pnpm build` verde + panel mínimo responde a Dex |
| **1. Core + Ingesta** | 1.5–8 h | `normalize`, `harvest-fda`, `openfda` (tests reales), `scheduler`, `ics`, `codec`, `ocr-agent`, `alert-writer`, `/api/{extract,interactions}` | `globals.css` (`design-driven`), `IntakeForm` (compresor `<=960px`, Demo), `PipelineProgress` | `pnpm test` + `LIVE_FDA=1 pnpm test` verdes (*Losartán+Ibuprofeno* y *Warfarina+Aspirina* detectados) |
| **2. Entregables + Preview** | 8–15 h | `panel-bridge.ts` + `pnpm build:panel` → `panels/cuidabien/` completo (UI `--deska-*`, countdown, `deska.storage`, `CB1:` paste, 3 acciones MCP) | `CarePlanPreview` (edición, photo-crop confirm, toggle B/N 1m), `FridgeSchedulePdf`, `EmergencyCardPdf`, descarga `.ics`, `DeskaExportBar` | PDFs inspeccionados en color y B/N + `.ics` importado en calendario real + Dex ejecuta las 3 acciones en vivo |
| **3. Integración & Pulido** | 15–21 h | Pruebas E2E con fotos reales/borrosas, `pnpm check:panel`, auditoría clínica post-guard, deploy Vercel | Pulido visual (`verify-frontend-gates`), prueba extremo a extremo Web → `CB1:` → Deska → Dex | Flujo completo `< 4 s` demo / `< 15 s` foto real en URL pública Vercel |
| **4. Entrega & Video** | 21–26 h | Instalación limpia en carpeta nueva + revisión `README.md` + `live-cve-security-intel` | Grabación y edición del video de 2 min (Web + Toggle B/N + PDFs + `CB1:` → Deska + Dex *"¿Le puedo dar Naproxeno a Doña Elena?"*) | Repo público limpio + envío antes del sábado 12:00 p.m. |

### Verification Plan

*   **Build & Typecheck:** `pnpm typecheck`, `pnpm build:panel`, `pnpm check:panel`, `pnpm build` (cero errores).
*   **Unit Tests (`pnpm test`):**
    *   `normalize.test.ts`: deduplicación receta+caja y mapa ES→EN (`ácido acetilsalicílico -> aspirin`, `paracetamol -> acetaminophen`).
    *   `openfda.test.ts`: rechazo de combos (`Butalbital/Aspirin`, `Sitagliptin/Metformin`), coincidencia por clase EPC (`Losartan + Ibuprofen` sección 7.3 NSAIDs, `Warfarin + Aspirin`, `Omeprazole + Clopidogrel`), unión discriminada `not_found` vs `error`, deduplicación de pares recíprocos.
    *   `scheduler.test.ts`: Doña Elena produce exactamente `07:15` (Omeprazol), `08:00` (Losartán + Metformina + Ibuprofeno), `14:00` (Ibuprofeno), `20:00` (Metformina + Ibuprofeno); PRN no lanza error; orden nocturno `00:30` posterior a `22:00`; `getNextDose` rollover a mañana.
    *   `ics.test.ts`: `X-WR-TIMEZONE`, `COUNT` con `durationDays`, `VALARM -PT10M`, y todas las líneas `<= 75` octetos UTF-8 con acentos españoles.
    *   `codec.test.ts`: round-trip `encodePlanToken` → `decodePlanToken` con `CB1:` y validación Zod.
    *   `alert-writer.test.ts`: el post-guard rechaza `"suspenda el ibuprofeno"` y fuerza plantilla segura `"Preguntar al médico: "`.
*   **Live Verification:** `LIVE_FDA=1 pnpm test` + carga real de `panels/cuidabien` en Deska desktop (*Load a folder*) + invocación real desde Dex de `check_drug_interactions`, `get_next_dose` y `mark_dose_taken`.

--------------------------------------------------------------------------------

*Drafted & Adversarially Hardened with Google EGM (Elephant-Goldfish Model)*
