# DOCUMENTO DE REQUERIMIENTOS TÉCNICOS Y FUNCIONALES

## CuidaBien — Kit Operativo de Medicación para Familias

---

## 1. Objetivo General y Alcance

Desarrollar un sistema web y un *Community Panel* integrado en Deska que transforme fotografías de cajas de medicamentos, recetas médicas y horarios cotidianos de alimentación en un **Kit Operativo de Medicación** listo para usar. El sistema evita interfaces conversacionales genéricas (chats) y ejecuta un pipeline autónomo de agentes para entregar archivos físicos y digitales de aplicación inmediata: un **Horario Imprimible de Refrigerador en PDF** (alto contraste y letra grande), una **Tarjeta de Emergencia**, un reporte de **alertas de interacciones documentadas vía openFDA** y un archivo de calendario **`.ics`** con recordatorios recurrentes.

---

## 2. Actores del Sistema

* **Cuidador / Familiar (Usuario Principal):** Persona no técnica encargada de subir las fotografías de los medicamentos/recetas, configurar los horarios de comida del paciente, revisar el plan generado y descargar o imprimir el kit.
* **Adulto Mayor (Beneficiario Final):** Consumidor del horario físico impreso en el refrigerador y portador de la tarjeta de emergencia. No interactúa necesariamente con la web.
* **Pipeline de Agentes CuidaBien (Sistema Autónomo):** Conjunto de agentes especializados (Visión OCR, Verificador Farmacológico openFDA y Planificador de Tomas) que deciden, normalizan datos, consultan APIs externas y resuelven conflictos horarios sin intervención manual.
* **Agentes Externos vía MCP (Dex / Deska):** Agentes dentro del ecosistema Deska que consumen las acciones expuestas por el panel de CuidaBien para consultar próximas tomas o verificar interacciones farmacológicas bajo demanda.

---

## 3. Requerimientos Funcionales por Módulo

### Módulo 1: Ingesta de Datos y Perfil del Paciente (`INGESTA`)

Interfaz web minimalista de un solo flujo orientada a consumidores sin conocimientos técnicos.

* **Datos del Paciente (Campos Requeridos):**
  * Nombre completo o apodo del adulto mayor.
  * Alergias conocidas (texto libre o etiquetas rápidas).
  * Contacto de emergencia (nombre, parentesco y teléfono).
  * Horarios base de alimentación: Desayuno (ej. `08:00`), Comida/Almuerzo (ej. `14:00`), Cena (ej. `20:00`) y hora habitual de dormir (ej. `22:00`).
* **Carga de Evidencia (Fotografías):**
  * Soporte para subir múltiples imágenes simultáneas (`.jpg`, `.png`, `.webp`) de cajas de medicamentos, blísteres o recetas médicas.
* **Modo Demo de 1 Clic (Requisito de Evaluación):**
  * Botón visible **"Cargar caso de ejemplo"** que precarga un perfil realista con 4 medicamentos comunes (incluyendo al menos una interacción documentada en openFDA, como *Losartán + Ibuprofeno* o *Warfarina + Ácido Acetilsalicílico*) para permitir pruebas inmediatas por parte del jurado.

### Módulo 2: Pipeline Autónomo de Agentes (`AGENTES`)

El sistema debe mostrar un indicador visual en tiempo real del progreso de cada agente (sin exponer prompts ni jerga de desarrollador).

1. **Agente Extractor y Normalizador (Visión OCR):**
   * Analiza cada imagen subida y extrae: nombre comercial, sustancia activa en español, **sustancia activa normalizada en inglés (INN/USAN)** para compatibilidad con openFDA, concentración/dosis (mg/ml), frecuencia (cada X horas o veces al día), condición de ingesta (`ayunas`, `con_alimentos`, `antes_de_dormir`, `indistinto`) y duración del tratamiento.
   * Detecta y consolida duplicados si el usuario sube tanto la receta como la caja del mismo medicamento.
2. **Agente Verificador Farmacológico (API openFDA):**
   * Consulta en vivo el endpoint oficial público de openFDA (`https://api.fda.gov/drug/label.json?search=openfda.generic_name:"<sustancia_en>"&limit=1`).
   * Cruza los campos `drug_interactions` y `warnings` de cada medicamento contra el resto de sustancias activas detectadas en el perfil.
   * Clasifica los hallazgos por nivel de atención (`alta`, `moderada`, `informativa`) y redacta cada alerta en español claro bajo el encabezado obligatorio **"Preguntar al médico:"**, citando la fuente oficial (openFDA Drug Label).
3. **Agente Planificador de Tomas (Resolución de Horarios):**
   * Cruza las frecuencias y condiciones de ingesta con los horarios de comida del paciente.
   * Aplica reglas de resolución de conflictos (ej. medicamentos en ayunas se programan 30–60 min antes del desayuno; medicamentos con alimentos se alinean a desayuno/comida/cena; tomas cada 8h o 12h se distribuyen evitando la madrugada cuando es posible).
   * Agrupa todas las tomas en 4 bloques visuales: **Mañana**, **Mediodía**, **Tarde** y **Noche**.

### Módulo 3: Generación de Entregables Operativos (`SALIDAS`)

Al finalizar el pipeline, el usuario visualiza un resumen editable rápido y puede descargar cada archivo o un paquete completo:

* **PDF 1 — Horario Imprimible de Refrigerador:**
  * Formato carta horizontal (Landscape), optimizado para impresión a color y legible en blanco y negro.
  * Tipografía grande (mínimo 16–22 pt para nombres y horas), código de colores por bloque horario (Mañana: amarillo/ámbar, Mediodía: naranja, Tarde: azul, Noche: morado), íconos de comida/ayunas, casillas de verificación de Lunes a Domingo y un recuadro inferior con las alertas de **"Preguntar al médico"**.
* **PDF 2 — Tarjeta de Emergencia (Formato Billetera):**
  * Diseño compacto recortable/plegable con nombre del paciente, alergias, contacto de emergencia destacado y tabla resumida de medicamentos activos con sus dosis.
* **Archivo de Calendario (`.ics`):**
  * Generado bajo estándar RFC 5545 con eventos diarios recurrentes (`RRULE:FREQ=DAILY`) para cada toma programada, descripción con dosis e indicación de comida, y alarma (`VALARM`) 10 minutos antes.

### Módulo 4: Integración con Deska (`DESKA_PANEL` + `MCP`)

* **Community Panel en Deska (Barra Extras):**
  * Lee el plan activo de medicación del paciente.
  * Muestra una **cuenta regresiva en vivo** hacia la próxima toma, la lista de medicamentos que corresponden a ese bloque y un botón de acción rápida para **marcar la toma como completada** (actualizando el estado del día).
  * Muestra un indicador compacto si existen alertas activas de openFDA.
* **Acciones Expuestas para Otros Agentes (Dex / MCP):**
  * `check_drug_interactions(medications: string[])`: Recibe una lista de medicamentos (en español o inglés), los normaliza, consulta openFDA y devuelve las interacciones documentadas con el texto sugerido para consultar al médico.
  * `get_next_dose(patient_id?: string)`: Devuelve la próxima toma programada, tiempo restante, lista de pastillas e instrucciones de alimentación.
  * `mark_dose_taken(dose_id: string)`: Registra la toma como administrada y devuelve el estado actualizado del día.

---

## 4. Arquitectura Técnica y Contratos de Datos

### Stack Recomendado (Optimizado para 42 horas)

* **Frontend & API:** Next.js (App Router) + TypeScript + Tailwind CSS (desplegado en Vercel para el enlace de prueba).
* **Visión y Orquestación de Agentes:** SDK de LLM multimodal con salida estructurada estricta (JSON Schema / Zod) para el Agente Extractor y el Planificador.
* **API Externa:** openFDA Drug Label API (gratuita, sin API key requerida para volúmenes bajos, CORS abierto).
* **Generación de Documentos:** `@react-pdf/renderer` o `jsPDF` (PDFs) + generador nativo de strings RFC 5545 (`.ics`).
* **Persistencia Compartida:** Archivo JSON local / SQLite o endpoint REST ligero que sincroniza la web con el Community Panel de Deska.

### Contratos de Datos (TypeScript)

```typescript
export interface PatientProfile {
  id: string;
  name: string;
  allergies: string[];
  emergencyContact: {
    name: string;
    relation: string;
    phone: string;
  };
  mealSchedule: {
    breakfast: string; // "08:00"
    lunch: string;     // "14:00"
    dinner: string;    // "20:00"
    bedtime: string;   // "22:00"
  };
}

export interface MedicationItem {
  id: string;
  brandName: string;
  activeIngredientEs: string;
  activeIngredientEn: string; // Requerido para openFDA
  dosage: string;             // ej. "50 mg"
  frequencyHours: number | null;
  timesPerDay: number;
  intakeCondition: "ayunas" | "con_alimentos" | "antes_de_dormir" | "indistinto";
  notes?: string;
}

export interface InteractionAlert {
  id: string;
  drugsInvolved: [string, string];
  severity: "alta" | "moderada" | "informativa";
  summaryForDoctor: string; // Redactado bajo "Preguntar al médico:"
  sourceUrl: string;
  rawExcerpt?: string;
}

export interface ScheduledDose {
  id: string;
  time: string; // "08:00"
  block: "manana" | "mediodia" | "tarde" | "noche";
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
  generatedAt: string;
}
```

---

## 5. Casos de Uso Críticos y Flujos Alternativos

| ID | Caso de Uso | Flujo Principal | Cursos Alternativos / Manejo de Errores |
| --- | --- | --- | --- |
| **CU-01** | **Generar Kit Operativo** | 1. El cuidador sube fotos y horarios de comida.<br>2. El Agente Extractor devuelve los medicamentos normalizados.<br>3. El Agente openFDA verifica interacciones.<br>4. El Planificador asigna bloques horarios.<br>5. Se habilitan los 3 descargables (PDFs + `.ics`). | **Foto borrosa o ilegible:** El sistema marca el ítem con baja confianza y permite edición manual rápida antes de generar el PDF.<br>**Sustancia no hallada en openFDA:** Se registra como *"Sin etiqueta hallada en openFDA; verificar manualmente con el médico"* sin detener el pipeline. |
| **CU-02** | **Consultar Interacciones vía MCP (Dex)** | 1. El usuario pregunta a Dex en Deska si puede combinar dos medicamentos.<br>2. Dex invoca `check_drug_interactions`.<br>3. La acción consulta openFDA y retorna el resumen estructurado. | **Error de red o límite de openFDA:** La acción devuelve un mensaje controlado indicando que la consulta externa no estuvo disponible y sugiere reintentar. |
| **CU-03** | **Seguimiento en Panel Deska** | 1. El cuidador abre la barra Extras en Deska.<br>2. El panel muestra el conteo regresivo a la próxima toma.<br>3. El cuidador marca la toma como realizada y el contador avanza a la siguiente. | **Sin plan activo:** El panel muestra un estado vacío con enlace directo para cargar el plan desde la app web o importar el JSON. |

---

## 6. Requerimientos No Funcionales y Restricciones

* **Seguridad Clínica (Disclaimer Operativo):** El sistema **nunca** debe emitir diagnósticos, cambiar dosis prescritas ni indicar suspender un medicamento. Toda alerta de interacción debe presentarse estrictamente como punto de verificación para el médico tratante.
* **Usabilidad y Accesibilidad:** Interfaz web minimalista, sin registros ni inicios de sesión obligatorios. El PDF de refrigerador debe cumplir alto contraste y legibilidad a 1 metro de distancia.
* **Transparencia y Reproducibilidad:** Repositorio público en GitHub con `README.md` que incluya variables de entorno mínimas e instrucciones paso a paso para instalar el Community Panel en Deska.

---

## 7. Plan de Ejecución Ajustado (Sprint de ~42 horas)

| Fase | Ventana Estimada | Entregables Concretos |
| --- | --- | --- |
| **Fase 1: Base y Pipeline de Agentes** | Jueves noche (Hoy, 4–5 h) | Setup de Next.js + Zod + rutas API. Implementar Agente Extractor (OCR multimodal) y cliente real de openFDA con pruebas de 3 combinaciones reales. |
| **Fase 2: Planificador y Generadores** | Viernes mañana (5–6 h) | Agente Planificador de bloques horarios + generador de PDF Refrigerador (letra grande/colores) + PDF Tarjeta de Emergencia + generador `.ics`. |
| **Fase 3: UI Minimalista + Caso Demo** | Viernes tarde (4 h) | Pantalla única de carga, barra de estado de agentes en vivo, vista previa editable y botón **"Cargar caso de ejemplo"** con fotos reales. Despliegue en Vercel. |
| **Fase 4: Panel Deska + Acciones MCP** | Viernes noche (5–6 h) | Community Panel en Deska con cuenta regresiva y estado de tomas + exposición y prueba de `check_drug_interactions` y `get_next_dose` invocadas desde Dex. |
| **Fase 5: Pulido, Video y Entrega** | Sábado 8:00 a.m. – 11:30 a.m. | Pruebas de instalación limpia, `README.md` final, grabación y edición del video de 2 minutos (sin cuenta requerida) y envío antes de las 12:00 p.m. |
