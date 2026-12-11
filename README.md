# Kairos — Kit Operativo de Medicación para Familias

> **Deskathon 2026 — relevo entre cuidadores.** Una persona marca la hoja del refrigerador. La siguiente revisa qué quedó marcado, qué está en blanco y qué no se pudo leer. El paciente no necesita usar una pantalla. Una marca no demuestra que haya tomado un medicamento.

---

## Prueba para el jurado: una marca más

**Para imprimir ya:** [hoja ficticia en blanco, lunes 7 de diciembre de 2026 (PDF de una página)](docs/demo/hoja-ficticia-2026-12-07.pdf). Usa esa misma semana en la web y el panel. El PDF es una plantilla, no una fotografía ni evidencia de reconocimiento.

1. Abre [**Probar con una hoja impresa**](http://localhost:3000/ejemplo-papel). Si usas la plantilla de arriba, selecciona el lunes **2026-12-07**; si imprimes un nuevo **PDF Horario de Refrigerador**, usa el lunes que figure en esa hoja. Importa en el panel **el código de ese mismo plan** y selecciona allí el mismo lunes. Son tres filas y siete días: **21 casilleros**, aunque una fila contenga varios medicamentos. No necesitas receta ni clave de Gemini.
2. Marca las dos primeras filas completas y de lunes a viernes en la tercera. Fotografía la **hoja ficticia** con la referencia, el lunes y las filas visibles. En **De la hoja a la visita**, señala la primera y la última casilla de cada fila, transcribe la referencia y el lunes y revisa las casillas dudosas. Confirma solo lo que puedas leer. [Instrucciones del lector asistido](docs/paper-reader.md).
3. Antes de añadir otra marca, descarga la primera nota y copia el resumen confirmado. Pide a Dex que lo guarde y reabre el panel: tanto la nota como el panel deben mostrar **19 de 21 casilleros marcados**. Si una marca resulta ilegible, registra la duda en vez de ajustar el resultado al ejemplo.
4. Marca el **sábado de la tercera fila** a bolígrafo. Toma otra foto y repite el recorrido sin cambiar de plan ni de semana: la nueva nota y el panel deben indicar **20 de 21**. Vuelve a enviar el segundo resumen sin modificarlo: al reabrir, el total debe seguir en **20**.

El ejemplo interactivo de la portada **no lee una foto** y no escribe en Deska. El ensayo físico anterior sí necesita bolígrafo, cámara y papel. Las pruebas con píxeles generados o almacenamiento simulado no sustituyen esa comprobación ni una ejecución en Deska.

**Video de menos de dos minutos:** abre con el cambio de cuidador; muestra la hoja real, la foto y la nota de 19; añade la marca a la vista y enseña la segunda lectura; termina reabriendo el panel con 20. Si falta una de esas pruebas, di cuál falta en vez de sustituirla por la animación de portada. No muestres pacientes, recetas reales ni cuentas personales.

## Qué problema resuelve

Cuando una familia se turna, una foto enviada por chat puede dejar dudas sobre la semana, la fila o una marca poco clara. Kairos conserva el papel y permite preparar la conversación con el siguiente cuidador. No evalúa adherencia clínica ni recomienda cambiar tratamientos.

1. **Entrada opcional con material ficticio:** El cuidador carga el caso de ejemplo o selecciona entre una y seis fotos ficticias de cajas o recetas. Nunca use recetas reales ni información identificable en este prototipo.
2. **Cómo se prepara el plan:**
   - **Extracción (`POST /api/extract`):** Las imágenes integradas se reconocen por su contenido y se etiquetan como lectura guardada. Una imagen desconocida no se sustituye por medicamentos de ejemplo: requiere consentimiento explícito y un servicio disponible. [Contrato, errores y límites](docs/ocr-samples.md).
   - **Verificación farmacológica openFDA (`POST /api/interactions`):** Consulta etiquetas **mono-ingrediente** reales (`limit=10`, filtrando medicamentos combinados) y cruza tanto principios activos como **clases farmacológicas EPC** (por ejemplo, *Losartán + Ibuprofeno* detectado vía sección `7.3 NSAIDs`), con post-guard clínico determinista que exige el formato **"Preguntar al médico:"** y bloquea cualquier imperativo de suspensión o cambio de dosis.
   - **Planificador determinista (`src/core/scheduler.ts`):** Alinea ayunas, comidas, sueño e intervalos de 6/8/12/24 h en 4 bloques diarios (**Mañana**, **Mediodía**, **Tarde**, **Noche**).
3. **Entregables físicos y digitales inmediatos:**
   - **PDF 1 — Horario de Refrigerador:** Carta horizontal, tipografía **Atkinson Hyperlegible**, vista en blanco y negro, casillas de lunes a domingo por fila y recuadro **"Preguntar al médico:"**.
   - **PDF 2 — Tarjeta de Emergencia:** Formato billetera plegable (`171.2 × 54 mm`) con alergias, contacto destacado y tabla de medicamentos activos.
   - **Calendario `.ics` (RFC 5545):** Recordatorios diarios recurrentes con alarma `-10 min` (`VALARM`).
   - **Transferencia a Deska (`KRS1:`):** Código autocontenido o exportación `kairos-plan.json`. Ambos contienen el plan; no son enlaces anónimos. No los publiques con información real.
4. **Community Panel en Deska + Acciones MCP para Dex (`panels/kairos/`):**
   - Cuenta regresiva en vivo hacia la próxima toma y registro diario persistido en `deska.storage`.
   - Cuatro acciones declaradas en el manifiesto, sin añadir permisos de red: `check_drug_interactions`, `get_next_dose`, `mark_dose_taken` y **`record_weekly_paper_summary`**. La última registra observaciones de papel para un plan y una semana, sin marcar tomas digitales. [Contrato y prueba del panel](docs/deska-paper.md).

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
| `GEMINI_API_KEY` | Solo para el servicio en vivo | Permite la lectura de fotos ficticias autorizadas. No hace falta para imprimir el ensayo de 21 casilleros ni para la lectura guardada del caso integrado. |
| `GEMINI_MODEL` | Opcional | Selecciona el modelo del servidor. Consulta el valor por defecto y los errores documentados en [la guía de OCR](docs/ocr-samples.md). |
| `OPENFDA_API_KEY` | Opcional | Se aplica a las consultas de etiquetas, no al retorno de la hoja de papel. |

---

## Instalar el Community Panel en Deska y Probar con Dex

1. Compila (o verifica) el bundle estático del panel:
   ```bash
   pnpm build:panel
   pnpm check:panel
   ```
2. Abre **Deska** → **Panel Library** (`Ctrl/Cmd + Shift + E`) → **Community** → **Build a panel** → **Load a folder**.
3. Selecciona la carpeta **`panels/kairos`** dentro de este repositorio.
4. Pega el código **`KRS1:...`** copiado desde `/ejemplo-papel` o importa el `kairos-plan.json` de ese mismo plan. El botón **Cargar caso de ejemplo** del panel carga un plan distinto, de cuatro filas.
5. En **Marcas de la hoja de papel**, elige el lunes impreso. Después de confirmar la lectura en la web, abre **Pasar el registro revisado a Dex** y pulsa **Copiar para Dex**. Dile a Dex *«Guarda este resumen de papel en Kairos sin cambiarlo»* y pega el texto copiado tal cual: ya contiene `summary_json` para `record_weekly_paper_summary`. No adjuntes la foto ni el plan. Reabre el panel para leer el resultado.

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

### Fuentes y alcance

- [OMS: 5 momentos para la seguridad de la medicación](https://www.who.int/publications/i/item/WHO-HIS-SDS-2019.4): fundamenta la participación de pacientes y cuidadores. No demuestra que Kairos reduzca errores clínicos.
- [openFDA: etiquetas de medicamentos](https://open.fda.gov/apis/drug/label/) y [condiciones de Gemini](https://ai.google.dev/gemini-api/terms): límites de uso de los servicios. Un resultado vacío no descarta interacciones.
- [Deska: paneles y Dex](https://deska.dev/docs/panel-mcp#dex): la demostración usa una **escritura** de Dex y después lee el resultado en el panel.
- [Consigna](https://deskathon.deska.dev/en-vivo) y [rúbrica oficial](https://deskathon.deska.dev/premios): el jurado puede comprobar el recorrido; una portada por sí sola no demuestra el resultado.
