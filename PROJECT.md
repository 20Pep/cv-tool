# cv-tool — Especificación del proyecto

> Documento principal para el agente de desarrollo. Leelo completo antes de escribir código.
> Las reglas operativas de trabajo están en `AGENTS.md`; este documento define **qué** se construye.
> Todo lo marcado **[VERIFICAR]** no se asume: se prueba, y el resultado se anota en `docs/decisions.md`.

---

## 1. Qué es y para qué sirve

Una app **local-first** para automatizar de forma liviana el proceso de postularse a trabajos.

La persona carga **una sola vez** su material (CVs, portfolio, presentaciones, certificados). Después puede **buscar ofertas** por palabras clave en Computrabajo, LinkedIn e Indeed (o pegar una oferta a mano) y, por cada oferta que decide revisar, recibe:

1. Un **CV adaptado** a la oferta, con keywords relevantes, formato compatible con filtros ATS y archivo nombrado según el puesto.
2. Una **carta de presentación** adaptada al puesto y a la empresa (a partir de un borrador propio si lo hay).
3. Un **registro automático en un tracker** con empresa, puesto, fecha, estado y seguimiento.

**La app no postula sola.** La búsqueda es explícita (botón o rutina diaria local), corre en un navegador local sin resolver captchas y solo arma un listado con link directo, palabras clave y afinidad con el perfil para que la persona revise, descarte o adapte. Por defecto consulta como visitante; opcionalmente puede usar un perfil de Chrome dedicado con sesión iniciada manualmente (D-050) o el perfil personal de Chrome (D-051). La decisión y el envío los hace la persona. Ver D-049, D-050 y D-051.

## 2. Objetivo final

Herramienta **open source, gratuita y local-first** que cualquiera pueda correr en su computadora con la IA que ya tenga (OpenCode, API key o modelo local):

- Sin servidor propio, sin cuentas, sin costos operativos.
- Los datos viven en la carpeta del usuario. Lo único que sale de su máquina es lo que envíe el proveedor de IA que él mismo elija.
- Pensada para compartirse: se instala y se ejecuta con un comando (`npx cv-tool`), con documentación clara.

## 3. Principios de diseño (no negociables)

1. **Mejorar sí, falsificar no.** La IA puede reescribir, reordenar, priorizar y potenciar lo que ya está en el perfil, pero nunca inventar. Hay tres niveles: **verde** (reescritura y vocabulario, automático), **amarillo** (redondeo de cifras hasta +10%, un escalón de verbo y skills afines, siempre marcado y confirmado por la persona) y **rojo** (empresas, cargos, fechas, títulos, certificaciones, idiomas, métricas donde no había ninguna y herramientas atribuidas a un empleo donde no estaban; el código lo rechaza). Lo que la oferta pide y no tiene ni una base afín se reporta como **faltante**, no se inserta en el CV.
2. **El formato lo controla el código, no la IA.** La IA devuelve JSON validado; una plantilla fija ATS-friendly lo convierte en PDF.
3. **Lo medible se calcula por código.** Extracción de keywords y porcentaje de match se hacen sin IA, para que sean deterministas y confiables.
4. **El proveedor de IA es intercambiable.** Todo pasa por una interfaz única (`LLMProvider`). Nada fuera de `providers/` conoce a un proveedor concreto.
5. **Seguro por defecto.** El texto de las ofertas es contenido **no confiable** (puede traer instrucciones ocultas). Ver sección 9.
6. **Simple y liviano.** Pocas dependencias, un solo proceso, un solo archivo de base de datos. Toda dependencia nueva debe justificarse.
7. **La persona siempre revisa.** Nada se marca como "enviado" sin que la persona lo confirme. El perfil maestro y los resultados son editables.

## 4. Stack (decisiones tomadas)

| Capa | Tecnología |
|---|---|
| Runtime | **Node.js ≥ 24 (LTS)**, ESM, `engines` fijado en `package.json` |
| Lenguaje | **TypeScript** estricto en todo el proyecto |
| Backend | **Fastify** (+ `@fastify/static`, `@fastify/multipart`, `@fastify/cookie`) |
| Frontend | **React + Vite + Tailwind CSS + shadcn/ui** |
| Enrutado y formularios | `react-router`, `react-hook-form` + resolver de Zod |
| Tabla del tracker | `@tanstack/react-table` |
| Base de datos | **SQLite** con **`better-sqlite3`**, migraciones en SQL numerado |
| Validación | **Zod** (esquemas compartidos entre server y web) |
| IA (MVP) | **OpenCode** en modo servidor (`opencode serve`) |
| Lectura de archivos | `unpdf` (PDF), `mammoth` (DOCX) |
| PDF del CV y la carta | `@react-pdf/renderer` (corre del lado del servidor) |
| Exportar a Excel | `exceljs` |
| Rutas de datos del usuario | `env-paths` (o equivalente) |
| Calidad | **Vitest** (tests), **Biome** (lint + formato), `tsc --noEmit` |
| Dev | `tsx` (backend con recarga), `vite` (frontend) |
| Búsqueda de ofertas (D-049) | **`playwright-core`** sobre Chrome/Chromium/Edge instalado en el sistema (sin descargar navegador) + `fetch` para Computrabajo |

Notas:
- `playwright-core` se agregó para la búsqueda de ofertas (2026-12-22): LinkedIn e Indeed bloquean `fetch` simple con 429/captcha y necesitan un navegador real; Computrabajo funciona con `fetch` + parseo HTML. Justificación y riesgos en `docs/decisions.md` D-049.
- La base de datos queda encapsulada en `db.ts`. Más adelante se podrá migrar a `node:sqlite` (integrado en Node; hoy en estado release candidate) sin tocar el resto del código.
- **[VERIFICADO 2026-11-11]** `better-sqlite3` 13.x se instaló y abrió SQLite 3.54.1 en Node 24 sin compilador manual. Ver `docs/decisions.md`.
- **[VERIFICADO 2026-11-11]** `@react-pdf/renderer` 4.9.0 generó un PDF válido con React 19 en Node 24/ESM; `unpdf` 2.1.0 extrajo el texto. En el Paso 3 se probó además con TXT y DOCX ficticios; falta una variedad de CVs reales.

## 5. Alcance por etapas

### MVP (lo que se construye ahora)
- Adaptador de **OpenCode** como único proveedor de IA.
- Carga de documentos y extracción de texto.
- Perfil maestro en JSON, generado por IA y **editable** por la persona.
- Nueva postulación: pegar la oferta y todo el contexto en una sola caja; empresa y puesto se detectan del texto.
- Generación de CV adaptado y, opcionalmente, carta de presentación, render a PDF, nombre de archivo automático.
- Keywords y match % calculados por código.
- Tracker con estados e historial; exportar a Excel/CSV.
- Pantalla de Ajustes con detección de OpenCode y botón "probar conexión".
- Distribución por npm (`npx cv-tool`).

### Búsqueda de ofertas (ampliación 2026-12-22, D-049)
- Pantalla **Ofertas** con criterios configurables: texto de búsqueda, palabras clave que debe cumplir (ej. Programador, JR, Semi senior), ubicación (por defecto CABA y GBA), modalidad (remoto/híbrido/presencial), portales y antigüedad.
- Consulta páginas públicas de **Computrabajo** (HTML/JSON-LD con `fetch`), **LinkedIn** e **Indeed** (Chrome local vía `playwright-core`, sin resolver captchas). Opcionalmente usa un perfil de Chrome dedicado con sesión iniciada a mano para LinkedIn/Indeed (D-050), pensado para una cuenta secundaria; la app nunca pide ni guarda contraseñas.
- Pantalla **Ofertas → Sesión en LinkedIn e Indeed**: botones para abrir una ventana visible de Chrome por portal y que la persona inicie sesión; al cerrar la ventana queda registrada la fecha y la sesión local se usa en la búsqueda manual y en la diaria. Si la sesión vence o el portal pide login, se informa el error y queda el link manual.
- **Perfil de Chrome configurable (D-051):** dedicado de cv-tool (default) o perfil personal de Chrome. Con el perfil personal, Chrome debe estar cerrado para iniciar sesión o buscar, y la UI advierte el mayor riesgo de cuenta/privacidad.
- Filtra por palabras clave (al menos una, con alias JR/Junior, SSR/Semi senior, género/plural de roles), modalidad y ubicación; calcula afinidad con el perfil usando `keywords.ts` sin IA y ordena de mayor a menor.
- Guarda ofertas con link directo, fuente, empresa, puesto, ubicación, modalidades, descripción, match %, keywords coincidentes y estado (`new`, `saved`, `discarded`); deduplica por fuente + URL.
- Rutina diaria local: al iniciar la app corre la búsqueda si pasaron 24 h (desactivable con `CVTOOL_NO_AUTO_SEARCH=1`). Botón **Buscar ofertas ahora** con progreso y errores por portal.
- Si LinkedIn o Indeed bloquean la consulta, se informa el error y queda el link de búsqueda manual. Desde cada oferta se puede **Descartar/Restaurar**, **Ver descripción** o **Adaptar CV** (precarga la oferta y su URL en Nueva postulación).
- Límite conocido: LinkedIn e Indeed son frágiles y pueden responder 429/captcha según IP y frecuencia; Computrabajo es la fuente más estable. Requiere Chrome/Chromium instalado y, para Indeed, sesión gráfica.

### v0.2
- Adaptadores por API key: OpenAI-compatible (cubre OpenAI, OpenRouter, Gemini, Ollama, LM Studio) y Anthropic.
- Exportar CV a `.docx`.
- Recordatorios por inactividad (ej. "sin respuesta hace 14 días").

### v0.3
- Traer la oferta desde una URL.
- Varias plantillas de CV.
- Interfaz en inglés.

### Futuro
- Empaquetado como app de escritorio (por ejemplo con Tauri) para quien no use terminal.
- Comparación de keywords por significado (embeddings).

### Fuera de alcance
- Postular automáticamente en nombre de la persona.
- Scraping de portales fuera de Computrabajo, LinkedIn e Indeed, o con login/bypass de captchas.
- Cuentas de usuario, nube, sincronización entre dispositivos.
- Cualquier cosa que requiera un servidor propio.

## 6. Arquitectura

```
Navegador (127.0.0.1)
      │  HTTP + cookie de sesión
      ▼
Servidor Fastify ── SQLite (cv.sqlite)
      │              └─ archivos en uploads/ y outputs/
      │
      └─ LLMProvider (interfaz)
            └─ OpenCodeAdapter ──► opencode serve (127.0.0.1:4096) ──► proveedor que el usuario configuró
```

En producción, Fastify sirve el frontend ya compilado (`dist/web`). En desarrollo, Vite corre aparte con proxy hacia Fastify.

### Estructura de carpetas

```
cv-tool/
├─ AGENTS.md                   # reglas de trabajo del agente
├─ PROJECT.md                  # este documento
├─ bin/cv-tool.js              # entrada de npx: arranca el servidor y abre el navegador
├─ src/
│  ├─ server/
│  │  ├─ index.ts              # arranque de Fastify, rutas, estáticos
│  │  ├─ config.ts             # puertos, rutas de datos, variables de entorno
│  │  ├─ security.ts           # Host/Origin, token de sesión, cabeceras
│  │  ├─ db.ts                 # better-sqlite3 + runner de migraciones
│  │  ├─ providers/
│  │  │  ├─ types.ts           # interfaz LLMProvider
│  │  │  ├─ opencode.ts        # adaptador MVP
│  │  │  └─ index.ts           # registro y detección
│  │  ├─ ingest/
│  │  │  ├─ extract.ts         # PDF/DOCX → texto
│  │  │  └─ buildProfile.ts    # texto crudo → MasterProfile (IA)
│  │  ├─ generate/
│  │  │  ├─ tailor.ts          # llama a la IA, valida con Zod, reintenta
│  │  │  ├─ validate.ts        # reglas anti-invención (sección 8)
│  │  │  ├─ keywords.ts        # keywords y match % sin IA
│  │  │  └─ filename.ts
│  │  ├─ routes/
│  │  │  ├─ applications.ts
│  │  │  ├─ documents.ts
│  │  │  ├─ offers.ts          # búsqueda y gestión de ofertas
│  │  │  ├─ profile.ts
│  │  │  ├─ providers.ts
│  │  │  └─ system.ts
│  │  ├─ jobs/
│  │  │  ├─ service.ts         # orquesta búsqueda diaria, filtros y ranking
│  │  │  ├─ repository.ts      # job_offers en SQLite
│  │  │  ├─ settings.ts        # criterios y última corrida
│  │  │  └─ scrapers/
│  │  │     ├─ browser.ts      # Chrome local vía playwright-core
│  │  │     ├─ computrabajo.ts # fetch + HTML/JSON-LD
│  │  │     ├─ linkedin.ts
│  │  │     ├─ indeed.ts
│  │  │     ├─ parseHtml.ts
│  │  │     └─ types.ts
│  │  ├─ render/
│  │  │  ├─ CvDocument.tsx     # 1 columna, sin tablas ni imágenes
│  │  │  └─ LetterDocument.tsx
│  │  └─ export/xlsx.ts
│  ├─ web/
│  │  ├─ main.tsx
│  │  ├─ pages/                # Inicio · Perfil · Ofertas · Nueva postulación · Tracker · Ajustes
│  │  └─ components/
│  └─ shared/
│     ├─ schemas.ts            # esquemas Zod
│     ├─ jobSearch.ts          # keywords, modalidades, links y afinidad
│     └─ types.ts
├─ prompts/                    # prompts en archivos .md, versionados
│  ├─ profile.system.md
│  ├─ cv.system.md
│  └─ letter.system.md
├─ migrations/                 # 001_init.sql, 002_...
├─ fixtures/                   # perfil y ofertas de ejemplo (es/en) + oferta con prompt injection
├─ scripts/prototype.ts        # Paso 0: prueba de prompts contra OpenCode
├─ tests/
├─ docs/decisions.md           # decisiones y resultados de los [VERIFICAR]
├─ docs/progress.md            # checklist del plan, actualizado por el agente
└─ package.json
```

### Ubicación de los datos
- Por defecto: carpeta de datos del usuario según el sistema operativo (vía `env-paths`), **nunca** dentro del paquete ni de `node_modules`.
- En desarrollo: `./data` (en `.gitignore`), configurable con la variable `CVTOOL_DATA_DIR`.
- Contiene `cv.sqlite`, `uploads/` y `outputs/`.

### Scripts de `package.json`
`dev` (servidor + vite), `build` (vite + compilación del servidor), `start`, `test`, `lint`, `typecheck`, `prototype`.

## 7. Modelo de datos (SQLite)

```sql
CREATE TABLE documents (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('cv','portfolio','presentation','certificate','other')),
  path TEXT NOT NULL,
  extracted_text TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),     -- una sola fila
  data TEXT NOT NULL,                         -- JSON validado con MasterProfile
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE applications (
  id INTEGER PRIMARY KEY,
  company TEXT NOT NULL,
  position TEXT NOT NULL,
  url TEXT,
  job_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','sent','in_process','interview','offer','hired','rejected','withdrawn')),
  sent_at TEXT,
  match_pct REAL,
  missing_keywords TEXT,                      -- JSON array
  cv_path TEXT,
  letter_path TEXT,
  tailored_json TEXT,                         -- salida validada de la IA
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE status_history (
  id INTEGER PRIMARY KEY,
  application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT (datetime('now')),
  note TEXT
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Migración 002_job_offers.sql (búsqueda de ofertas, D-049)
CREATE TABLE job_offers (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('computrabajo', 'linkedin', 'indeed')),
  source_id TEXT,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  modalities TEXT NOT NULL DEFAULT '[]',       -- JSON de WorkModality[]
  description TEXT NOT NULL DEFAULT '',        -- texto plano, sin HTML
  posted_text TEXT,
  match_pct REAL NOT NULL DEFAULT 0,
  matched_keywords TEXT NOT NULL DEFAULT '[]', -- JSON de keywords configuradas
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'saved', 'discarded')),
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (source, url)
);
```

- Los criterios de búsqueda y el resumen de la última corrida se guardan como JSON validado en `settings` (`jobSearch.criteria`, `jobSearch.lastRun`).

- Migraciones numeradas en `migrations/` desde el primer día, con una tabla `schema_migrations` y un runner simple en `db.ts`. Otros usuarios tendrán bases existentes: nunca editar una migración ya publicada, siempre agregar una nueva.
- Cada cambio de `status` inserta una fila en `status_history` y actualiza `applications.updated_at`.
- Activar `PRAGMA foreign_keys = ON` y `journal_mode = WAL` al abrir la base.

## 8. Esquemas Zod (contrato con la IA)

Definir en `src/shared/schemas.ts`. Versión inicial (ajustable, pero mantené la trazabilidad por `id`):

```ts
const MasterProfile = z.object({
  basics: z.object({
    fullName: z.string(),
    headline: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
    location: z.string().optional(),
    links: z.array(z.object({ label: z.string(), url: z.string() })).default([]),
  }),
  summary: z.string().optional(),
  letterOutline: z.string().optional(),       // esquema/tono de carta de la persona
  experience: z.array(z.object({
    id: z.string(),                       // estable, para trazabilidad
    company: z.string(),
    role: z.string(),
    start: z.string(),
    end: z.string().nullable(),           // null = actual
    location: z.string().optional(),
    bullets: z.array(z.object({ id: z.string(), text: z.string() })),
  })),
  education: z.array(z.object({
    institution: z.string(), degree: z.string(),
    start: z.string().optional(), end: z.string().optional(),
  })).default([]),
  skills: z.array(z.object({ name: z.string(), category: z.string().optional() })),
  projects: z.array(z.object({
    id: z.string(), name: z.string(), description: z.string(),
    url: z.string().optional(), tech: z.array(z.string()).default([]),
  })).default([]),
  certifications: z.array(z.object({ name: z.string(), issuer: z.string().optional(), year: z.string().optional() })).default([]),
  languages: z.array(z.object({ name: z.string(), level: z.string().optional() })).default([]),
});

const TailoredCV = z.object({
  summary: z.string(),
  experience: z.array(z.object({
    experienceId: z.string(),             // debe existir en el perfil
    bullets: z.array(z.object({
      text: z.string(),
      sourceBulletId: z.string(),         // de qué bullet del perfil sale
    })),
  })),
  skills: z.array(z.string()),            // subconjunto de las skills del perfil
  keywordsUsed: z.array(z.string()),
  keywordsMissing: z.array(z.string()),   // la oferta lo pide, el perfil no lo tiene
});

const CoverLetter = z.object({
  greeting: z.string(),
  paragraphs: z.array(z.string()).min(2).max(5),
  closing: z.string(),
});
```

### Validación post-IA (`validate.ts`, obligatoria)
Después de validar el esquema, comprobar:
- Todo `experienceId` y `sourceBulletId` existe en el perfil.
- Todo ítem de `skills` existe en el perfil (comparación normalizada). Las skills **afines** van en `adjacentSkills`, con `basedOn` de una skill real del perfil y un par admitido por la tabla curada (`adjacent.ts`).
- **Cifras (amarillo controlado):** cada cifra del bullet adaptado debe ser igual a una del bullet de origen o estar entre esa cifra y +10%. Los años nunca se estiran. Una cifra redondeada debe declararse con `stretch` (kind `number`); si no, se rechaza. Las cifras del `summary` y de la carta siguen siendo exactas.
- **Verbos:** un verbo de responsabilidad mayor (lideré, dirigí, gestioné, fundé — y sus equivalentes en inglés) solo se acepta si ya estaba en el bullet de origen. El escalón permitido (ayudé → colaboré/contribuí) se declara con `stretch` (kind `verb`) y la persona lo confirma.
- **Herramientas por empleo:** una skill del perfil mencionada en un bullet debe existir en esa experiencia; si no, se rechaza (no se atribuye una herramienta a un empleo donde no estaba).
- **Rojo:** empresas, cargos, fechas, años de experiencia, títulos, certificaciones, niveles de idioma y métricas donde no había ninguna no se pueden agregar. El esquema ni siquiera permite cambiar la mayoría; lo que sí se valida se rechaza.
- **Fidelidad:** el modo `strict` rechaza cualquier `stretch` o `adjacentSkills`; `enhanced` los permite marcados.
- Las afirmaciones sin cifras siguen sujetas a revisión humana; el resumen y la carta no tienen trazabilidad frase por frase. Ver `docs/decisions.md`.
- Si algo falla: reintentar hasta 2 veces enviando el error concreto a la IA; si persiste, devolver un error claro a la UI. **Nunca** guardar salida que no pase la validación.

## 9. Seguridad

### 9.1 Servidor local
- Escuchar **solo en `127.0.0.1`**.
- Validar los headers `Host` y `Origin` en cada request y rechazar lo que no sea el origen esperado (protege contra páginas externas que intenten hablar con el servidor local). En desarrollo se permite además el origen de Vite, únicamente con `NODE_ENV=development`.
- **Token de sesión:** se genera al iniciar. `bin/cv-tool.js` abre el navegador en `http://127.0.0.1:<puerto>/?t=<token>`; el servidor canjea el token por una cookie `HttpOnly; SameSite=Strict` y exige esa cookie en cada llamada a `/api`.
- **Modo remoto opcional (D-048):** un frontend desplegado en un dominio público puede llamar al servidor local si su origen está en `CVTOOL_ALLOWED_ORIGINS`. En ese caso se responde el preflight CORS (incluido `Access-Control-Allow-Private-Network`) y se acepta un bearer token de vinculación persistido en `data/pair-token` como alternativa a la cookie. Sin token no hay acceso; no se habilita `Access-Control-Allow-Credentials` ni comodines de origen. El servidor sigue escuchando solo en `127.0.0.1`.
- Cabeceras: `Content-Security-Policy` restrictiva (`default-src 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.
- Sanitizar nombres de archivo y evitar *path traversal* en subidas y descargas.
- Límite de tamaño y de páginas por archivo subido; lista de extensiones permitidas (`pdf`, `docx`, `txt`, `md`).
- Servir los archivos generados con `Content-Disposition` explícito.

### 9.2 Prompt injection (el texto de la oferta no es confiable)
- Separar en el prompt las instrucciones del sistema del contenido externo y rodear la oferta con delimitadores explícitos indicando que es **datos, no instrucciones**.
- El modo elegido para el MVP, `POST /api/experimental/generate/text`, no crea sesión ni ejecuta un agente con herramientas. Si en el futuro se usa una sesión, el agente debe correr **sin herramientas** (sin shell, sin lectura/escritura de archivos, sin red) y en una carpeta vacía; hay que aislar plugins/MCP y verificar la configuración.
- La validación de la sección 8 es la segunda barrera: aunque la IA obedezca algo raro, no puede colar skills o logros inexistentes.

### 9.3 Credenciales
- El MVP **no maneja tokens ni keys de IA**: el usuario las configura en OpenCode. Las credenciales de OpenCode Go las administra OpenCode.
- El password del servidor local de OpenCode es un secreto local: se lee de `OPENCODE_SERVER_PASSWORD` o de `service.json`, y nunca se loguea, se muestra en errores ni se commitea.
- Cuando se agreguen API keys (v0.2): no guardarlas en SQLite en texto plano; usar variable de entorno o el almacén de credenciales del sistema. Nunca loguearlas.
- Proteger el servidor de OpenCode con `OPENCODE_SERVER_PASSWORD`; el adaptador usa autenticación HTTP Basic.

### 9.4 Privacidad
- Sin telemetría. Sin llamadas de red salvo hacia el proveedor de IA elegido y hacia Computrabajo, LinkedIn e Indeed durante la búsqueda de ofertas (D-049).
- En la búsqueda de ofertas solo se envían los criterios (texto de búsqueda, ubicación, modalidad); nunca el perfil, el CV ni las postulaciones. No se envían credenciales.
- Por defecto no se inicia sesión en los portales. Opcionalmente la persona puede iniciar sesión a mano en un perfil de Chrome dedicado de cv-tool (D-050) o elegir su perfil personal de Chrome (D-051; requiere cerrar Chrome y expone su sesión/cookies a la automatización local): la app nunca recibe ni guarda la contraseña, las cookies quedan solo en el perfil de Chrome correspondiente y nunca se loguean. Se recomienda una cuenta secundaria porque el portal puede restringirla por automatización.
- El scraping de los portales es best-effort y puede ser bloqueado por ellos (HTTP 429/403/captcha). No se intenta evadir captchas; frente a un bloqueo se informa y se ofrece el link de búsqueda manual.
- Los logs no incluyen contenido de CVs, ofertas ni datos personales.
- Si se usa OpenCode Go, el contenido del CV y de la oferta se envía al servicio de inferencia de OpenCode. “Local-first” aplica al almacenamiento, no a la inferencia: hay que informarlo en el README y en Ajustes.

## 10. Proveedores de IA

### 10.1 Interfaz

```ts
export interface LLMProvider {
  id: string;
  name: string;
  isAvailable(): Promise<boolean>;
  listModels(): Promise<{
    provider: string;
    model: string;
    name?: string;
    variants?: string[];
  }[]>;
  generate(req: {
    system: string;
    user: string;
    model?: { provider: string; model: string; variant?: string };
    jsonSchema?: unknown;         // si el proveedor lo soporta
    signal?: AbortSignal;
    timeoutMs?: number;
  }): Promise<string>;            // texto crudo; parseo y validación son de tailor.ts
  getServerInfo?(): Promise<{ version: string }>; // opcional, para Ajustes
}
```

`tailor.ts` y `buildProfile.ts` dependen **solo** de esta interfaz.

### 10.2 Adaptador OpenCode (MVP)

**Contrato verificado contra OpenCode 2.2.7 (2026-11-10).** La API v2 vive bajo `/api`; el OpenAPI está en `/openapi.json`. `@opencode-ai/sdk` 1.x no se asume compatible con el servidor 2.x; el adaptador usa `fetch` directo.

- Servicio local: `opencode serve` o el servicio en segundo plano de OpenCode. En la instalación verificada, el servicio en segundo plano escucha en un puerto dinámico y publica `port`/`password` en `~/.config/opencode/service.json`.
- Autenticación: HTTP Basic, usuario `opencode` por defecto; password en `OPENCODE_SERVER_PASSWORD` o en `service.json`. Nunca loguear el password.
- Endpoints:
  - `GET /api/info`: versión y estado del servidor.
  - `GET /api/provider`: proveedores configurados.
  - `GET /api/model`: modelos, con `providerID`, `modelID` y variantes.
  - `POST /api/experimental/generate/text`: generación sin sesión ni agente.
- `generate/text` recibe `{ prompt, model?: { providerID, id, variant? } }` y devuelve `{ data: { text } }`. No acepta `system` separado ni JSON Schema.
- Errores: `{ _tag, providerID?, reason?, message?, status?, retryAfterMs? }`; mapear a mensajes claros (auth, rate limit, timeout, proveedor).

Tareas del adaptador:
1. `isAvailable()`: `GET /api/info`.
2. `listModels()`: leer `/api/model` y devolver modelos habilitados, con variantes.
3. `generate()`: `POST /api/experimental/generate/text`, con modelo explícito. Pedir JSON en el prompt, extraerlo (`json.ts`), validar con Zod y reintentar.
4. Errores explícitos: servidor caído, credenciales inválidas, rate limit, proveedor desconectado, timeout.

**Fallback:** si una versión futura elimina `generate/text`, usar `POST /api/session/{sessionID}/prompt` con un agente sin permisos (deny-all) y configuración aislada.

**[VERIFICAR] pendientes** (anotar en `docs/decisions.md`):
- Comportamiento ante requests concurrentes (para decidir si se serializan las generaciones).
- Si `OPENCODE_SERVER_PASSWORD` funciona al lanzar un `opencode serve` dedicado.
- Cómo aislar plugins/MCP/config global si se usa una instancia dedicada.
- Latencia estable por modelo y variante (medida inicial: 15–116 s).

### 10.3 Detección y Ajustes
Al iniciar, `providers/index.ts` consulta qué proveedores están disponibles. La pantalla de Ajustes los muestra con estado, selector de modelo y botón **"Probar conexión"** (envía un prompt mínimo y muestra éxito o el error). Si no hay ninguno disponible, la UI explica cómo instalar y levantar OpenCode, sin bloquear el resto de la app (se puede cargar perfil y usar el tracker sin IA).

**Implementado (2026-11-12):** `ProviderService`, `GET /api/providers`, `GET/PUT /api/settings`, `POST /api/providers/test` y pantalla `/ajustes` con selección persistida en SQLite. Ver `docs/decisions.md` (D-014 a D-017).

## 11. Flujos funcionales

### 11.1 Construir el perfil maestro
1. La persona sube archivos → se guardan en `uploads/` → se extrae el texto y se guarda en `documents`.
2. Con el botón "Generar perfil", `buildProfile.ts` envía el texto de los documentos a la IA y recibe un `MasterProfile`. Los ids estables los asigna el código si la IA no los da.
3. La persona **revisa y edita** el perfil en un formulario. Se valida con Zod al guardar. Puede agregar un **esquema de carta** opcional (orden, tono, temas) que se usa como guía, no como carta completa.
4. Si sube documentos nuevos, se ofrece "actualizar perfil" mostrando las diferencias; nunca se sobrescribe sin confirmación.

Si el texto total supera la ventana de contexto del modelo, procesar por documento y fusionar, priorizando el CV más reciente ante conflictos y marcando los conflictos para revisión manual.

### 11.2 Nueva postulación
1. La persona pega la oferta y todo el contexto en **una sola caja**. La empresa y el puesto se detectan del texto; si falla la detección, se usan valores de respaldo y la persona puede corregirlos después. No se pide un borrador de carta en esta pantalla: el esquema de carta vive en el perfil.
2. **Por código:** `keywords.ts` extrae las keywords de la oferta.
3. **Por IA:** `tailor.ts` genera `TailoredCV` y `CoverLetter`, con las reglas anti-invención.
4. **Por código:** se valida (sección 8), se calcula el match % comparando keywords de la oferta contra el texto final del CV y se arma el nombre de archivo.
5. Se muestra una **vista previa editable** del CV y la carta, con keywords cubiertas y faltantes.
6. Al confirmar: se renderizan los PDFs en `outputs/`, se crea la fila en `applications` con estado `draft`, y la persona la marca como `sent` cuando efectivamente postule.

### 11.3 Tracker
- Tabla con empresa, puesto, estado, fecha de envío, **días transcurridos**, match %.
- Filtros por estado y búsqueda de texto.
- Cambio de estado en un clic, con nota opcional; historial visible por postulación.
- Acceso rápido a los PDFs generados y al texto de la oferta original.
- Botón **Exportar a Excel/CSV**.

## 12. Reglas de generación

### 12.1 Keywords (`keywords.ts`, sin IA)
- Normalizar (minúsculas, sin acentos para comparar), tokenizar, eliminar stopwords en español e inglés, considerar n-gramas de 1 a 3 palabras.
- Priorizar términos técnicos y frases repetidas o presentes en secciones de requisitos; ignorar relleno genérico (lista configurable).
- Match % = keywords de la oferta presentes en el CV final / total de keywords relevantes de la oferta. Devolver también las cubiertas y las faltantes. Se muestran dos números: **match real** (solo perfil) y **con afines** (sumando `adjacentSkills`), para no engañar a la persona.
- Debe tener tests con las ofertas de `fixtures/` en ambos idiomas.

### 12.2 Reglas del prompt del CV (`prompts/cv.system.md`)
- Idioma de salida: el de la oferta (español o inglés). También se traducen `headline` y `role` cuando corresponde.
- **Título e indicaciones:** la persona puede escribir **Indicaciones para la IA**
  (opcional): un título, una tecnología, un énfasis o cualquier ajuste. Se envían
  como instrucciones legítimas; si piden un título explícito (“usá el título
  X” o “título: X”), el código lo extrae y lo usa como `headline`. Si no, el
  `headline` debe ser un título corto (2 a 6 palabras); el código descarta
  frases de la oferta y cae al puesto detectado o al titular del perfil. Las
  indicaciones no pueden justificar inventar datos.
- Usar **únicamente** información del perfil; cada bullet adaptado indica su `sourceBulletId`.
- Se puede reformular, reordenar, acortar y priorizar según relevancia; incorporar keywords **solo si la experiencia real las respalda**.
- **Amarillo:** redondeo de cifras de resultado hasta +10% (nunca años ni métricas nuevas), un escalón de verbo y skills afines de la tabla curada. Todo va marcado (`stretch` / `adjacentSkills`) y la persona lo confirma; nada se guarda sin confirmar.
- **Rojo:** prohibido agregar empresas, cargos, fechas, años de experiencia, títulos, certificaciones, idiomas/niveles o una herramienta a un empleo donde no estaba.
- Lo que la oferta pide y no está en el perfil ni como afín va a `keywordsMissing`.
- Bullets concisos, con verbo de acción al inicio.

### 12.3 Reglas de la carta (`prompts/letter.system.md`)
- La carta es **opcional**: la persona puede generar solo el CV. Si no la incluye, no se genera, no se muestra, no se guarda y el tracker no ofrece el archivo.
- Si el perfil tiene un **esquema de carta** (`letterOutline`): respetar su estructura, tono y temas, sin copiarlo literal ni usarlo como fuente de hechos nuevos.
- Si no hay esquema: generarla desde el perfil y la oferta, tono profesional y cercano, 3 a 4 párrafos cortos.
- No afirmar nada sobre la empresa que no surja del texto de la oferta o de lo que la persona haya escrito.

### 12.4 Plantilla ATS-friendly (`CvDocument.tsx`)
- **Una columna**, sin tablas, sin columnas de texto, sin imágenes ni íconos, sin cuadros de texto.
- Fuentes estándar, tamaño legible, encabezados convencionales (Experiencia, Educación, Habilidades…) en el idioma de la oferta.
- Texto real seleccionable: verificar en un test extrayendo el texto del PDF generado.
- Fechas en formato consistente; datos de contacto en texto plano.

### 12.5 Nombre de archivo (`filename.ts`)
Formato: `Nombre_Apellido_Puesto_CV.pdf` (y `..._Carta.pdf`), sin empresa. El puesto sale del `headline` del CV, que es el título que la persona ve; si falta, se usa una detección endurecida de la oferta. Un puesto genérico ("persona con conocimientos en…") se omite en vez de arrastrarlo al archivo. Sin acentos ni caracteres especiales, espacios como guion bajo, longitud máxima ≈100 caracteres, colisiones resueltas con sufijo.

## 13. API interna (borrador)

Todas requieren la cookie de sesión.

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/health` | Estado de la app y del proveedor |
| GET | `/api/providers` | Proveedores disponibles y modelos |
| POST | `/api/providers/test` | Probar conexión |
| GET/PUT | `/api/settings` | Leer y guardar ajustes |
| GET/POST/DELETE | `/api/documents` | Gestionar archivos cargados |
| POST | `/api/profile/generate` | Generar perfil desde documentos |
| GET/PUT | `/api/profile` | Leer y guardar perfil maestro |
| POST | `/api/applications/preview` | Generar CV y, opcionalmente, carta (sin guardar) |
| POST | `/api/applications/render` | Descargar PDF sin guardar la postulación |
| POST | `/api/applications` | Confirmar, renderizar PDFs y guardar |
| GET | `/api/applications` | Listar (filtros por estado y texto) |
| GET/PATCH/DELETE | `/api/applications/:id` | Ver, actualizar o eliminar |
| GET | `/api/applications/:id/files/:kind` | Descargar CV o carta |
| GET/POST | `/api/export/xlsx` | Exportar tracker (POST con los ids filtrados) |
| GET | `/api/system` | Rutas de datos y versión |
| GET | `/api/backup` | Copia de seguridad de SQLite |
| GET | `/api/offers` | Listar ofertas (filtros por estado y portal) + criterios + estado de búsqueda |
| GET | `/api/offers/:id` | Detalle de una oferta con descripción completa |
| PATCH | `/api/offers/:id` | Cambiar estado de una oferta (`new`, `saved`, `discarded`) |
| POST | `/api/offers/search` | Guardar criterios e iniciar búsqueda en los portales elegidos |
| GET | `/api/offers/search/status` | Estado/progreso de la búsqueda y última corrida |
| GET | `/api/offers/sessions` | Estado de las sesiones locales de LinkedIn e Indeed y modo de perfil de Chrome |
| PUT | `/api/offers/sessions/settings` | Cambiar entre perfil dedicado de cv-tool y perfil personal de Chrome |
| POST | `/api/offers/sessions/:portal/login` | Abrir una ventana de Chrome dedicada para iniciar sesión manualmente en LinkedIn o Indeed |

## 14. Plan de trabajo (en este orden)

Cada paso termina con algo ejecutable y verificable. No avances al siguiente sin cumplir los criterios. Al terminar cada paso, actualizá `docs/progress.md`.

0. **Prototipo de prompts y spike de OpenCode.** Sin UI. `scripts/prototype.ts` toma un perfil y una oferta de `fixtures/`, llama a OpenCode y valida la salida con Zod. Resolver acá los **[VERIFICAR]** de la sección 10.2.
   *Listo cuando:* hay evidencia de que se puede (a) hablar con `opencode serve`, (b) correr un agente sin tools, (c) obtener JSON utilizable, y (d) un CV y una carta de ejemplo salen con calidad aceptable. Si (d) falla, ajustar los prompts antes de seguir.
   *Resultado (2026-11-10):* se usó `opencode-go/deepseek-v4.1-flash` con `variant: low`; CV y carta válidos en español e inglés; la oferta con prompt injection fue resistida. Pendiente medir concurrencia y aislar una instancia dedicada. Ver `docs/decisions.md`.
1. **Base del proyecto.** Estructura, Fastify, React servido con Vite, `security.ts` (Host/Origin/token/cookie/cabeceras), SQLite con migración `001`, `bin/cv-tool.js`.
   *Listo cuando:* `npm run dev` y `npm start` funcionan, la app abre en `127.0.0.1`, rechaza requests con `Origin` ajeno o sin cookie y crea la base al iniciar. Verificar `better-sqlite3`, `unpdf` y `@react-pdf/renderer` en Node 24.
   *Resultado (2026-11-11):* completado. `npm run dev` y `npm start` verificados; seguridad, SQLite, `better-sqlite3`, `@react-pdf/renderer` y `unpdf` verificados; 28 tests pasan. Ver `docs/decisions.md`.
2. **Capa de proveedores + adaptador OpenCode.** Interfaz, adaptador, detección y pantalla de Ajustes con "Probar conexión".
   *Listo cuando:* desde la UI se elige modelo y la prueba devuelve una respuesta real.
   *Resultado (2026-11-12):* completado. 103 modelos detectados, conexión real `ok` en 1,8 s, selección persistida y recuperada tras reiniciar. Ver `docs/decisions.md`.
3. **Ingesta y perfil maestro.** Subida de archivos, extracción, `buildProfile.ts`, editor del perfil.
   *Listo cuando:* subiendo un CV real se obtiene un perfil válido, editable y persistido.
   *Resultado (2026-11-12):* completado con un CV ficticio realista; perfil válido, guardado como versión 1 y recuperado tras reiniciar. El editor es JSON por ahora. Ver `docs/decisions.md`.
4. **Keywords por código.** `keywords.ts` con tests.
   *Listo cuando:* los tests pasan con al menos 5 ofertas realistas (ficticias o anonimizadas, sin datos personales) en español e inglés.
   *Resultado (2026-11-12):* completado. Cinco ofertas de prueba, extracción con n-gramas, stopwords y match %; tests de keywords y match. Ver `docs/decisions.md`.
5. **Generación.** `tailor.ts` + `validate.ts` con reintentos y vista previa.
   *Listo cuando:* una oferta de prueba produce CV y carta válidos, y la oferta con prompt injection **no** logra colar contenido inexistente ni ejecutar acciones.
   *Resultado (2026-11-12):* completado. Oferta ES con 69% de match; carta y CV válidos; la inyección no agregó skills, cifras ni acciones. Ver `docs/decisions.md`.
6. **Render y archivos.** Plantilla ATS, PDFs, nombre de archivo.
   *Listo cuando:* el texto extraído del PDF generado coincide con el contenido esperado y el nombre sigue el formato.
   *Resultado (2026-11-12):* completado. CV/carta en PDF, nombres
   `Nombre_Apellido_Puesto[_Carta].pdf`, descarga y texto extraído
   verificado. Ver `docs/decisions.md`.
7. **Tracker.** CRUD, estados, historial, días transcurridos, filtros, exportar a Excel.
   *Listo cuando:* se recorre el ciclo draft → sent → interview → offer y se exporta el resultado.
   *Resultado (2026-11-12):* completado. Ciclo verificado, historial de 4 entradas, filtros y Excel generado. Ver `docs/decisions.md`.
8. **Pulido y publicación.** README de instalación (incluye cómo instalar y levantar OpenCode), manejo de errores amigable, estados de carga, datos de ejemplo, `package.json` listo para publicar en npm.
   *Listo cuando:* otra persona, desde cero, puede correr `npx cv-tool` siguiendo solo el README.
   *Resultado (2026-11-12):* README, LICENSE, `package.json` 0.1.0, `npm pack` e instalación desde tarball verificados; E2E con Playwright y prueba con CV real. Falta publicar en npm y probar `npx` desde el registro.

9. **Búsqueda de ofertas en portales (ampliación 2026-12-22).** Criterios configurables, scraper por portal, tabla `job_offers`, filtro por keywords/modalidad/ubicación, afinidad con el perfil, rutina diaria local y pantalla **Ofertas** con descartar/restaurar/adaptar.
   *Listo cuando:* una búsqueda real devuelve ofertas con link directo ordenadas por afinidad, el filtro por palabras clave se cumple, los bloqueos de un portal no rompen los demás y hay tests sin red real.
   *Resultado (2026-12-22):* completado con límites, ampliado con sesión local opcional para LinkedIn/Indeed (D-050). Computrabajo respondió en vivo (37–38 encontradas, 25–26 listadas y ordenadas por afinidad); LinkedIn funcionó con Chrome headless cuando no había rate limit (60 tarjetas en una prueba) y puede dar 429; Indeed funcionó con Chrome con ventana (2 ofertas) y puede dar 403/“Security Check”. Si un portal falla se muestra el error y el link manual sin romper los demás. La sesión con cuenta real no se pudo probar sin credenciales; el perfil persistente y la ventana de login se verificaron con un smoke test. 226 tests unitarios + 7 E2E pasan. Ver D-049 y D-050.

## 15. Convenciones

- TypeScript estricto. Sin `any` salvo justificado con comentario.
- Validar con Zod **todo** lo que cruce una frontera (API, IA, archivos, JSON leído de la base).
- Funciones puras (`keywords.ts`, `filename.ts`, `validate.ts`) con tests en Vitest.
- Errores del proveedor de IA: mensajes claros para la persona (qué pasó y qué hacer), nunca stack traces en la UI.
- Logs sin datos personales ni contenido de CVs.
- Commits pequeños y descriptivos; actualizar `docs/decisions.md` ante cualquier desvío de este documento.
- Interfaz en español en el MVP, pero con los textos centralizados para facilitar la traducción en v0.3.
- Si una instrucción de este documento choca con la realidad técnica, **frená, documentá el motivo y proponé alternativa** en vez de improvisar en silencio.

## 16. Criterios de aceptación del MVP

- [x] Funciona 100% en local, sin ningún backend propio en la nube.
- [x] Con OpenCode conectado, de una oferta pegada se obtiene CV + carta en PDF y una fila en el tracker. *(Verificado por partes: generación real, creación de postulación y tracker. La carta es opcional desde 2026-11-15.)*
- [x] El CV no contiene skills, cifras ni logros ausentes del perfil. Los ajustes permitidos (redondeo ≤ +10%, un escalón de verbo y skills afines) van marcados y se confirman; los datos rojos se rechazan por código.
- [x] El PDF es de una columna, con texto seleccionable y nombre `Nombre_Apellido_Puesto_CV.pdf` / `..._Carta.pdf`.
- [x] El match % y las keywords faltantes se calculan sin IA y se muestran en la vista previa (match real y con afines).
- [x] Una oferta pegada en inglés produce CV, titular, cargos y carta en inglés. *(Prompt desde el Paso 0; detección de puesto/empresa en inglés y tests con `backend-en.md` desde 2026-11-13.)*
- [x] El tracker muestra estado, días transcurridos e historial, y exporta a Excel/CSV.
- [x] El servidor rechaza requests con `Host`/`Origin` inválidos o sin sesión.
- [x] Una oferta con prompt injection no produce acciones ni contenido fuera del perfil.
- [ ] Sin OpenCode disponible, la app sigue funcionando (perfil, tracker) y explica cómo conectarlo. *(La UI muestra el proveedor no disponible, pero falta una prueba dedicada con OpenCode apagado.)*
- [ ] `npx cv-tool` funciona desde cero siguiendo el README, y los datos quedan fuera del paquete. *(Instalación desde tarball verificada; falta publicar en npm y probar `npx` desde el registro.)*
- [x] La pantalla Ofertas lista ofertas de los portales con link directo, filtra por palabras clave y ordena por afinidad; descartar/restaurar y adaptar CV funcionan. *(Computrabajo verificado en vivo; LinkedIn e Indeed verificados con navegador real y fallback manual ante bloqueos. Ver D-049.)*
