# KairosBy — De Receta Caótica a Horario Seguro, Alertas y Hoja de Papel (Deskathon 2026)

> **Sin otro chat: entregas fotos, texto de WhatsApp o dictado por voz y recibes el resultado terminado.** Un comité de 4 agentes concilia medicamentos, consulta etiquetas reales **openFDA**, veta choques horarios automáticamente y entrega recordatorios proactivos (Web, `.ics`, WhatsApp y **Deska Community Panel**) junto con un ciclo bidireccional de papel imprimible (`Papel ↔ Nota Médica`).

---

## Cómo funciona de punta a punta

1. **Entrada de esfuerzo mínimo (`POST /api/orchestrate`):**
   - Sube **fotografías** de cajas/recetas, pega una **nota libre o de WhatsApp**, **dicta con voz** en español (Web Speech API) o lanza uno de los **3 casos curados en 1 clic** (*Doña Elena · Receta completa*, *Don Roberto · Riesgo nocturno y alergias* u *Hoja rápida de 3 filas*).
   - **Agente Lector y Conciliador:** extrae fármacos con Gemini (`gemini-4-hydrogen` / `gemini-3.5-flash-lite`) o parser determinista en español, unifica duplicados y marca indicaciones dudosas (`confidence < 0.75`) para confirmación humana.
   - **Agente Farmacovigilancia:** consulta etiquetas mono-ingrediente en **openFDA / DailyMed** y cruza alergias (`Penicilina`, `AINEs/Aspirina`, `Sulfas`, `Metamizol`), siempre bajo el post-guard clínico `"Preguntar al médico:"`.
   - **Planificador + Auditor Clínico Determinista:** detecta choques de absorción (`Levotiroxina + Omeprazol/Calcio/Hierro`, `Bisfosfonatos + Cationes`, `Quinolonas + Minerales`), diuréticos nocturnos, estatinas de acción corta matutinas y corticoides nocturnos; **veta la Ronda 1** y replanifica automáticamente en **Ronda 2** con comparador *Antes vs. Después*.
2. **Deliverable Studio en 4 pestañas (`/`):**
   - **Horario y Seguridad:** comparador Ronda 1 vs. Ronda 2, grilla circadiana con prueba óptica **B/N (1 m)**, edición en vivo y alertas openFDA.
   - **Recordatorios y Alarmas:** cuenta regresiva en vivo, notificaciones nativas del navegador configurables (`0/10/15/30` min antes) + botón de prueba en 1 clic, calendario **`.ics`** con `VALARM`, resumen listo para **WhatsApp** y manifiesto **PWA** listo para móvil.
   - **Papel y Visita Médica:** **PDF Horario de Refrigerador** (carta horizontal, *Atkinson Hyperlegible*, 4 marcas fiduciarias de esquina, referencia `KP1`), **PDF Tarjeta de Emergencia** y lector de foto de hoja marcada (`4 esquinas` + doble verificación opcional vía `POST /api/paper-read`) que genera la **Nota semanal de 1 página para el médico**.
   - **Panel Deska:** código `KRS1:...` copiable en 1 clic y respaldo `kairos-plan.json`.

---

## Probar el Community Panel en Deska Desktop (`SDK v8`, `network: []`)

1. Compila y valida el paquete MCP (`6` acciones cumpliendo esquemas Deska 2.9.0):
   ```bash
   pnpm build:panel
   pnpm check:panel
   ```
2. En **Deska Desktop**:
   - **En español:** **Marketplace (`Ctrl/Cmd + Shift + E`) → Tuyos → Mis paneles → Crear un panel → Cargar una carpeta**, selecciona `panels/kairos` y confirma **0 errores**. *(Nota para jurado Deskathon: funciona directo como carpeta local sin requerir aprobación previa en el Marketplace).*
   - **En inglés:** **Panel Library → Community → Build a panel → Load a folder**, selecciona `panels/kairos`.
3. Pega el código `KRS1:...` copiado de la web (`Ctrl+V`) o pulsa **"Cargar caso de ejemplo (Doña Elena)"**. El panel activa cuenta regresiva y notificaciones proactivas `deska.notify` 10 min antes y a la hora exacta:
   - Lectura (`read` con `output`): `get_next_dose`, `get_daily_schedule`, `check_drug_interactions`, `inspect_paper_photo` (`deska-image` → verificación ciega de `KP1` y semana + muestreo + imagen anotada `deska-file`).
   - Escritura (`write` `{ ok, revision }`, también invocables por **Dex**): `mark_dose_taken` y `record_weekly_paper_summary`.
   - **Prompts de ejemplo para probar con Dex (+3 pts extra):**
     - *«¿Cuál es mi próxima dosis en KairosBy?»* (`get_next_dose`)
     - *«Revisa interacciones entre ibuprofeno y losartán en KairosBy»* (`check_drug_interactions`)
     - *«Marca la toma actual como completada en KairosBy»* (`mark_dose_taken`)

---

## Instalación local y Verificación

```bash
pnpm install
cp .env.example .env.local   # Opcional: GEMINI_API_KEY y GEMINI_MODEL=gemini-4-hydrogen
pnpm dev                     # http://localhost:3000 y /ejemplo-papel
```

| Comando | Qué verifica |
| :--- | :--- |
| `pnpm typecheck` | Compilación estricta TypeScript (`tsc --noEmit`) |
| `pnpm test` | Suite Vitest: parser de texto, notificaciones, auditor/veto, 4 esquinas, OCR, openFDA, Prompt-Shield, contratos Deska 2.9.0 y PDFs |
| `pnpm build:panel && pnpm check:panel` | Bundle esbuild (`panels/kairos/core.bundle.js`) y reglas oficiales de esquemas Deska MCP (`6` acciones) |
| `pnpm build` | Build de producción Next.js 15 App Router |

**Límites honestos:** Prototipo de demostración para material ficticio (no usar datos ni recetas de pacientes reales; no sustituye valoración médica ni modifica dosis). Las lecturas de papel registran casillas marcadas, no ingesta clínica confirmada.
