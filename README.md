# Kairos — Kit Operativo de Medicación para Familias

> **Deskathon 2026 ("Agentes para todos")** — De fotografías de cajas y recetas a un horario imprimible de heladera (letra grande + alto contraste B/N), tarjeta de emergencia formato billetera, calendario `.ics` y un **Community Panel nativo de Deska** con acciones MCP para **Dex**.

---

## Qué problema resuelve

Millones de adultos mayores polimedicados no usan apps ni chats, mientras sus familiares trabajan frente a la computadora. **Kairos** cierra esa brecha sin requerir cuentas ni registro:

1. **Web operativa (`Next.js 15`):** El cuidador sube 1–6 fotos de medicamentos/recetas (o pulsa **"Cargar caso de ejemplo"**) y carga los horarios de comida del paciente.
2. **Pipeline autónomo con verificación real:**
   - **Extracción multimodal (`POST /api/extract`):** Gemini 2.5 Flash con salida estructurada Zod v4 + detección de baja confianza con confirmación visual foto-vs-dosis + deduplicación determinista receta/caja.
   - **Verificación farmacológica openFDA (`POST /api/interactions`):** Consulta etiquetas **mono-ingrediente** reales (`limit=10`, filtrando medicamentos combinados) y cruza tanto principios activos como **clases farmacológicas EPC** (por ejemplo, *Losartán + Ibuprofeno* detectado vía sección `7.3 NSAIDs`), con post-guard clínico determinista que exige el formato **"Preguntar al médico:"** y bloquea cualquier imperativo de suspensión o cambio de dosis.
   - **Planificador determinista (`src/core/scheduler.ts`):** Alinea ayunas, comidas, sueño e intervalos de 6/8/12/24 h en 4 bloques diarios (**Mañana**, **Mediodía**, **Tarde**, **Noche**).
3. **Entregables físicos y digitales inmediatos:**
   - **PDF 1 — Horario de Refrigerador:** Carta horizontal (Landscape), tipografía **Atkinson Hyperlegible** (Braille Institute, 18–22 pt), contraste WCAG AAA verificable con el botón **"Vista Impresora B/N (1 m)"**, íconos vectoriales, casillas `Lu Ma Mi Ju Vi Sa Do` y recuadro **"Preguntar al médico:"**.
   - **PDF 2 — Tarjeta de Emergencia:** Formato billetera plegable (`171.2 × 54 mm`) con alergias, contacto destacado y tabla de medicamentos activos.
   - **Calendario `.ics` (RFC 5545):** Recordatorios diarios recurrentes con alarma `-10 min` (`VALARM`).
   - **Transferencia sin servidor a Deska (`KRS1:`):** Token comprimido autocontenido (`deflate-raw` + Base64URL) o exportación `kairos-plan.json` — cero datos médicos almacenados en bases de datos externas.
4. **Community Panel en Deska + Acciones MCP para Dex (`panels/kairos/`):**
   - Cuenta regresiva en vivo hacia la próxima toma y registro diario persistido en `deska.storage`.
   - Acciones MCP (`panel.json` `schema: 1`, `sdk: 8`, `network: []`): `check_drug_interactions` (cruza automáticamente contra el plan activo cuando `include_active_plan: true` y dispara `deska.notify` en alertas altas), `get_next_dose` y `mark_dose_taken`.

---

## Arquitectura Modular

```text
src/
├── public/      # Contratos públicos puros (tipos TS + esquemas Zod v4, cero I/O)
├── core/        # Motor de dominio puro (openFDA 2-etapas, scheduler, ICS, codec KRS1:, snapshot FDA)
├── server/      # Adaptadores server-only (Gemini OCR + redactor clínico con regex post-guard)
├── print/       # Generación cliente de PDFs (@react-pdf/renderer) y descargas .ics/.json
├── ui/          # Componentes React 19 (Tailwind CSS 4, tokens OKLCH en DESIGN_SYSTEM.md)
└── app/         # Entrypoints Next.js 15 App Router + rutas /api/extract y /api/interactions
panels/
└── kairos/      # Community Panel nativo de Deska (Load a folder, core.bundle.js vía esbuild)
```

---

## Instalación Rápida

Requisitos: **Node.js 20+** y **pnpm 10+**.

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

Abre `http://localhost:3000`.

### Variables de Entorno (`.env.local`)

| Variable | Requerida | Propósito |
| --- | --- | --- |
| `GEMINI_API_KEY` | Opcional para Demo / Requerida para fotos propias | OCR multimodal (`gemini-2.5-flash`) y redacción en español de alertas FDA. Sin esta clave, el botón **"Cargar caso de ejemplo"** funciona de extremo a extremo con openFDA real. |
| `OPENFDA_API_KEY` | Opcional | Amplía el límite gratuito de openFDA de 1,000 a 120,000 req/día. |

---

## Instalar el Community Panel en Deska y Probar con Dex

1. Compila (o verifica) el bundle estático del panel:
   ```bash
   pnpm build:panel
   pnpm check:panel
   ```
2. Abre **Deska** → **Panel Library** (`Ctrl/Cmd + Shift + E`) → **Community** → **Build a panel** → **Load a folder**.
3. Selecciona la carpeta **`panels/kairos`** dentro de este repositorio.
4. En el panel de Kairos:
   - Pega con `Ctrl+V` el código **`KRS1:...`** copiado desde la web (o importa `kairos-plan.json`), **o** pulsa **"Cargar caso de ejemplo"** directo en el panel.
5. Prueba las acciones MCP hablando con **Dex** en Deska:
   - *"¿Le puedo dar Naproxeno a Doña Elena para el dolor de rodilla?"* → ejecuta `check_drug_interactions` contra el plan activo y dispara alerta `Preguntar al médico:` + notificación.
   - *"¿Qué toma le toca ahora?"* → ejecuta `get_next_dose`.
   - *"Marca la próxima toma como completada"* → ejecuta `mark_dose_taken` y actualiza `deska.storage`.

---

## Comandos de Verificación

```bash
pnpm typecheck      # Verificación TypeScript estricta
pnpm test           # Suite unitaria Vitest (normalize, openfda, scheduler, ics, codec, post-guard)
pnpm test:live-fda  # Prueba en vivo contra api.fda.gov (Losartán+Ibuprofeno, Warfarina+Aspirina)
pnpm build:panel    # Genera panels/kairos/core.bundle.js desde src/core/panel-bridge.ts
pnpm check:panel    # Valida manifiesto panel.json (sdk:8, network:[], acciones MCP) y bundle
pnpm build          # Build de producción Next.js 15
```

---

## Aviso Clínico

Kairos organiza horarios e información pública de etiquetas oficiales de la FDA (`openFDA`) como herramienta de apoyo familiar. **No emite diagnósticos, no modifica dosis prescritas ni indica suspender ningún medicamento.** Toda alerta se presenta exclusivamente como punto de verificación bajo el encabezado **"Preguntar al médico:"**.
