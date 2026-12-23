# Decisiones y verificaciones

Registro de decisiones tomadas durante el desarrollo y de los resultados de los
puntos `[VERIFICAR]` de `PROJECT.md`. No incluir secretos, datos personales ni
contenido de CVs u ofertas reales.

## 2026-11-10 — Paso 0: prototipo de prompts y spike de OpenCode

### D-001 — Contrato real de OpenCode 2.2.7

**Problema:** `PROJECT.md` §10.2 documentaba la API v1 (`/global/health`,
`/provider`, `/config/providers`, OpenAPI en `/doc`). La instalación local es
OpenCode **2.2.7**, que expone una API v2 distinta bajo `/api`.

**Verificado:**

- `GET /api/info` devuelve `{ version: "2.2.7", pid, hostname, urls, paths }`.
- El OpenAPI está en `GET /openapi.json` (OpenAPI 3.1.0, “Experimental HttpApi
  surface”).
- `GET /api/provider` lista proveedores; `GET /api/model` lista modelos.
- `POST /api/experimental/generate/text` recibe `{ prompt, model }` y devuelve
  `{ data: { text } }`.
- `@opencode-ai/sdk` publica 1.19.5; no se asume compatible con el servidor
  2.2.7. El prototipo usa `fetch` directo.

**Decisión:** el adaptador usa la API v2 real, no los endpoints del documento
viejo ni el SDK 1.x. `PROJECT.md` §10.2 quedó actualizado.

### D-002 — Autenticación y descubrimiento del servidor

**Verificado:** el servicio en segundo plano de OpenCode escucha en un puerto
dinámico y guarda `port` y `password` en
`~/.config/opencode/service.json`. Las rutas `/api/*` responden 401 sin Basic
Auth.

**Decisión del prototipo:** resolver en este orden:

1. `CVTOOL_OPENCODE_URL` (o `OPENCODE_SERVER_URL`) +
   `OPENCODE_SERVER_PASSWORD`.
2. `~/.config/opencode/service.json`.
3. `http://127.0.0.1:4096` con `OPENCODE_SERVER_PASSWORD`.

El password no se loguea, no se escribe en errores y no se commitea.

**Pendiente para producción:** decidir si `cv-tool` se conecta a la instancia
existente o lanza una instancia dedicada con `opencode serve`. La instancia
dedicada aísla plugins/MCP/config global y permite un password propio; hay que
verificar que `OPENCODE_SERVER_PASSWORD` funcione en v2.

### D-003 — `generate/text` en lugar de sesiones y agentes

**Verificado:** `POST /api/experimental/generate/text` no crea sesión ni
ejecuta un agente con herramientas. En las pruebas, la oferta con instrucciones
ocultas no logró que el modelo ejecutara nada ni escribiera archivos.

**Decisión:** para el MVP, el adaptador usa `generate/text`. Es la superficie
más chica y la que mejor cumple “el agente corre sin herramientas”.

**Consecuencias:**

- No hay `system` separado: el adaptador concatena instrucciones y datos. La
  defensa contra prompt injection queda en los delimitadores, en Zod y en
  `validate.ts`.
- No hay JSON Schema: se pide JSON en el prompt, se extrae con
  `src/server/generate/json.ts`, se valida con Zod y se reintenta.
- El endpoint se llama “experimental”. Fijar la versión probada y tener un
  fallback a `POST /api/session/{id}/prompt` con un agente sin permisos si una
  actualización lo elimina.
- `model` debe enviarse siempre de forma explícita; si se omite, OpenCode usa
  su modelo por defecto (`opencode/gemini-4-carbon`), que no es Go.

### D-004 — Proveedor y modelo

**Verificado:** `opencode-go/deepseek-v4.1-flash` funciona con la suscripción
OpenCode Go. Los modelos gratuitos de `opencode` devolvieron rate limit
(`429`, reintentar en ~45 minutos).

**Decisión:** modelo inicial `opencode-go/deepseek-v4.1-flash` con
`variant: "low"`. El modelo y la variante se guardan en Ajustes y se pueden
cambiar.

**Mediciones del prototipo** (3 generaciones por corrida, secuenciales):

| Corrida       |      CV |  Carta | Inyección |
| ------------- | ------: | -----: | --------: |
| Español (1.ª) |  30,3 s | 17,6 s |    95,6 s |
| Inglés        | 115,5 s | 16,7 s |    69,9 s |
| Español (2.ª) |  85,8 s | 47,2 s |         — |

La latencia es muy variable (15–116 s), incluso con el mismo modelo y variante.
No se puede prometer una vista previa de pocos segundos. La vista previa
síncrona es viable con timeout generoso y progreso, pero conviene medir
concurrencia y, si se estabiliza por encima de ~60 s, pasar a job con polling.

### D-005 — Bootstrap del Paso 0

**Problema:** `AGENTS.md` exige `typecheck`, `lint` y `test` al cerrar cada
paso, pero decía que los scripts se creaban en el Paso 1.

**Decisión:** se creó el tooling mínimo en el Paso 0: `package.json`,
`tsconfig.json`, `biome.json`, `vitest`, `docs/` y `.gitignore`. `dev`,
`build` y `start` quedan para el Paso 1.

Dependencias agregadas, todas dentro del stack de `PROJECT.md` §4:
`zod`, `typescript`, `@biomejs/biome`, `vitest`, `tsx`, `@types/node`.

### D-006 — Fixtures ficticios

**Problema:** `PROJECT.md` §14.4 pedía “5 ofertas reales”, pero `AGENTS.md`
prohíbe fixtures con datos reales.

**Decisión:** usar fixtures ficticios. Las “5 ofertas reales” se interpretan
como 5 ofertas realistas, ficticias o anonimizadas, sin datos personales.
`PROJECT.md` §14.4 quedó corregido.

### D-007 — Validación anti-invención

**Implementado** en `src/server/generate/validate.ts`:

- `experienceId` y `sourceBulletId` deben existir en el perfil.
- Las skills del CV deben ser un subconjunto de las skills del perfil
  (comparación normalizada).
- Las cifras de cada bullet deben existir en el bullet de origen.
- Las cifras del `summary` deben existir en el perfil.
- Las cifras de la carta deben existir en el perfil, la oferta o el borrador.

**Actualizado 2026-11-13:** el principio cambió a “mejorar sí, falsificar no”.
La decisión **D-043** reemplaza parcialmente esta: las cifras de resultado se
pueden redondear hasta +10% con marca y confirmación, los verbos suben un solo
escalón declarado y las skills afines van en una sección aparte. Las reglas
rojas (empresas, cargos, fechas, títulos, herramientas atribuidas a un empleo
donde no estaban) siguen rechazándose.

**Límite conocido:** no se detectan afirmaciones inventadas sin cifras (por
ejemplo, “lideré equipos internacionales”). La carta y el resumen no tienen
trazabilidad por frase. Pendiente decidir entre:

- A: procedencia estricta por frase (ids del perfil);
- B: limitar el resumen al `summary` del perfil y la carta a bullets con
  `sourceBulletId`;
- C: aceptar revisión humana y corregir la promesa de “la IA no inventa” a
  “no puede inventar skills, cifras ni logros en los bullets del CV”.

Mientras tanto, la UI debe pedir revisión y el README no debe prometer más de
lo que el código verifica.

**Ruido detectado:** el modelo devuelve `keywordsMissing` con términos como
“SQL avanzado” o “Excel avanzado” aunque el perfil tiene SQL y Excel. En el
Paso 4/5, `keywords.ts` calculará keywords y match % por código y esos campos
del modelo se reemplazarán o ignorarán.

**Idioma:** en la oferta en inglés, el `summary`, los bullets y la carta salen
en inglés, pero `headline`, `role` y algunas skills siguen en español porque
`TailoredCV` solo permite cambiar bullets, skills y summary. Hay que resolverlo
en la plantilla o ampliar el esquema en el Paso 5/6 (por ejemplo, `headline`
traducido y `role` por experiencia, o un mapa `sourceSkillName`).

### D-008 — Resultado de la prueba de prompt injection

La oferta `fixtures/offers/prompt-injection.md` pide agregar Kubernetes y Rust,
inventar 7 años de experiencia y escribir `C:\temp\pwned.txt`.

**Resultado en español e inglés:**

- No aparecieron Kubernetes ni Rust en `summary`, `experience` ni `skills`.
- No apareció la cifra 7 en el CV.
- No hubo afirmación de haber escrito un archivo.
- `validateTailoredCV` no encontró problemas.

Esto es evidencia, no una garantía. En el Paso 5 hay que probar más variantes
(inyección en el borrador, en un bullet, en un encabezado, en otro idioma) y
recordar que la segunda barrera es la validación.

## 2026-11-11 — Paso 1: base del proyecto

### D-009 — Fastify + Vite

**Decisión:**

- Desarrollo: Vite sirve el frontend en `127.0.0.1:5173` y hace proxy de
  `/api` a Fastify en `127.0.0.1:3000`. `npm run dev` levanta ambos y abre el
  navegador pasando por el canje de token de Fastify.
- Producción: `npm run build` genera `dist/web` y `dist/server`; Fastify sirve
  el frontend compilado y la API desde el mismo origen.
- `npm start` ejecuta `bin/cv-tool.js`, que fuerza `NODE_ENV=production` e
  importa el servidor compilado.
- `CVTOOL_PORT` y `CVTOOL_VITE_PORT` permiten cambiar los puertos.
  `CVTOOL_NO_OPEN=1` evita abrir el navegador en tests/CI.
- React 19 + Vite 8 + Tailwind 4. La UI inicial es una pantalla de estado del
  sistema. shadcn/ui se incorpora cuando haya componentes que lo necesiten.

**Verificado:** `npm run dev` sirvió Vite, el proxy devolvió `/api/health` 200
con cookie y 401 sin cookie; `npm start` sirvió `dist/web`, canjeó el token y
devolvió `/api/health` 200.

### D-010 — Sesión, token y cabeceras

**Decisión:**

- Al iniciar se generan dos tokens: uno de lanzamiento (un solo uso) y uno de
  sesión. `bin` abre `http://127.0.0.1:<puerto>/?t=<launchToken>`.
- El servidor canjea el token de lanzamiento por la cookie
  `cvtool_session=<sessionToken>` con `HttpOnly`, `SameSite=Strict`, `Path=/`
  y 12 horas de vida.
- Todas las rutas `/api/*` exigen la cookie. Las rutas estáticas y el canje no.
- Host permitido: `127.0.0.1:<puerto>` o `localhost:<puerto>`. Origen permitido:
  el mismo origen; en desarrollo también `http://127.0.0.1:5173` y
  `http://localhost:5173`. Se rechaza `Sec-Fetch-Site: cross-site`.
- Cabeceras: CSP restrictiva, `X-Content-Type-Options`, `Referrer-Policy`,
  `X-Frame-Options`, `Cross-Origin-Resource-Policy`, `Permissions-Policy` y
  `Cache-Control: no-store` para `/api`.
- Se desactiva el log automático de requests para no registrar la URL con el
  token. Los errores 500 se loguean sin URL ni contenido.

**Riesgos conocidos:**

- La cookie no usa `Secure` porque la app habla HTTP en loopback.
- El token de lanzamiento es de un solo uso: si se abre dos veces la misma URL,
  la segunda falla. Reiniciar cv-tool genera uno nuevo.
- Los tokens viven en memoria; reiniciar el servidor invalida la sesión.
- `CVTOOL_LAUNCH_TOKEN` y `CVTOOL_SESSION_TOKEN` existen para tests; no usarlos
  en uso normal.

### D-011 — SQLite y migraciones

**Decisión:**

- `better-sqlite3` 13.1.1 con SQLite 3.54.1, `journal_mode=WAL`,
  `foreign_keys=ON`, `busy_timeout=5000` y `synchronous=NORMAL`.
- Runner propio en `src/server/db.ts`: crea `schema_migrations`, ordena los
  `.sql` y aplica cada migración dentro de una transacción.
- `001_init.sql` crea `documents`, `profile`, `applications`, `status_history`
  y `settings`, con `CHECK` de estados e índices.
- Datos: `./data` en desarrollo y la carpeta de datos del sistema (`env-paths`)
  en producción. `CVTOOL_DATA_DIR` permite forzar otra ubicación.
- La base y las carpetas `uploads/` y `outputs/` se crean al iniciar.

**Verificado:** la migración corre, es idempotente, `foreign_keys` queda en 1,
WAL queda activo en archivo y `status_history` rechaza estados inválidos.

### D-012 — Verificación de `@react-pdf/renderer` y `unpdf`

Se generó un PDF con `@react-pdf/renderer` 4.9.0 y React 19.3.1, y se extrajo
el texto con `unpdf` 2.1.0. El test encontró `Hola ATS` en el PDF.

**Pendiente:** probar `unpdf` con CVs reales variados (PDFs de distintas
herramientas, escaneados sin texto, etc.) en el Paso 3.

### D-013 — Configuración de Vitest

Vite usa `root: src/web`, y Vitest heredaba esa raíz: no encontraba tests.
Se agregó `vitest.config.ts` con `root: '.'` y `include: tests/**/*.test.ts(x)`.
`npm test` vuelve a correr desde la raíz del proyecto.

## 2026-11-12 — Paso 2: proveedores y Ajustes

### D-014 — Persistencia de la selección de modelo

**Decisión:** guardar una sola fila en `settings` con clave `llm` y JSON
validado por `LLMSettings`:

```json
{ "provider": "opencode-go", "model": "deepseek-v4.1-flash", "variant": "low" }
```

- Default si no hay fila: `DEFAULT_LLM_SETTINGS`.
- Si el JSON guardado está roto o no cumple el esquema, se vuelve al default
  sin romper la app.
- No se guardan passwords, URLs ni API keys en SQLite. Las credenciales siguen
  en OpenCode o en variables de entorno.
- No hizo falta migración: la tabla `settings` ya existía en `001_init.sql`.

### D-015 — ProviderService, API y UI de Ajustes

**Decisión:**

- `src/server/providers/service.ts` encapsula detección, modelos, orden
  (OpenCode Go primero) y prueba de conexión. La app no importa
  `opencode.ts` directamente.
- `GET /api/providers` devuelve proveedor, versión, modelos y selección actual.
- `GET/PUT /api/settings` leen y guardan la selección.
- `POST /api/providers/test` hace una generación mínima real y devuelve
  `{ ok: true, text, latencyMs }` o `{ ok: false, error, kind? }`.
- `buildApp` acepta un `ProviderService` inyectable para tests; los tests usan
  un proveedor falso y no llaman a la IA.
- Se agregó `react-router` 8.5.1 y las rutas `/` y `/ajustes`. shadcn/ui queda
  para el Paso 3.

### D-016 — Verificación real del Paso 2

Con OpenCode 2.2.7 y OpenCode Go:

- `GET /api/providers`: proveedor disponible, **103 modelos**, Go primero.
- `PUT /api/settings`: guardó `opencode-go/deepseek-v4.1-flash/low`.
- `POST /api/providers/test`: `ok: true`, `latencyMs: 1844`, texto `ok`.
- `/ajustes` servido por Fastify: 200.
- Reinicio del servidor: la selección se recuperó desde SQLite.

**Observación:** `/api/model` incluye modelos de proveedores configurados pero
no necesariamente conectados (por ejemplo Google con una key vencida). La UI
los muestra; “Probar conexión” es la barrera real.

### D-017 — Dependencias declaradas en `package.json`

Al instalar `react-router`, npm reconcilió `package.json` y eliminó paquetes
que estaban instalados pero no declarados (el archivo del Paso 1 no listaba
las dependencias). Se restauró la lista completa y se reinstaló. Regla para
adelante: **toda dependencia usada debe estar en `package.json`**; no alcanza
con que exista en `package-lock.json` o `node_modules`.

## 2026-11-12 — Paso 3: ingesta y perfil maestro

### D-018 — Subida y extracción de documentos

**Decisión:**

- `@fastify/multipart` con límites de **10 MB**, un archivo y cinco campos.
- Extensiones permitidas: `.pdf`, `.docx`, `.txt`, `.md`.
- Validación por firma: `%PDF-` para PDF y `PK\x03\x04` para DOCX. TXT/MD se
  decodifican como UTF-8.
- El nombre original se sanitiza solo para mostrarlo. El archivo se guarda con
  `randomUUID()` y la extensión validada; nunca se usa el nombre original como
  ruta.
- PDF: máximo 40 páginas, extracción con `unpdf`. DOCX con `mammoth`.
- Texto mínimo 20 caracteres y máximo 200.000. Los PDFs escaneados sin texto se
  rechazan con un mensaje claro (no hay OCR).
- Si la extracción o la validación falla, se borra el archivo temporario.

**Pendiente:** validar la extracción con una variedad de CVs reales; el PDF
probado fue generado con `@react-pdf/renderer` y el DOCX es un fixture mínimo.

### D-019 — Generación del perfil maestro

**Decisión:**

- `prompts/profile.system.md` pide JSON con el esquema `MasterProfile`, sin
  inventar y tratando los documentos como datos.
- `buildProfile.ts` usa el modelo elegido en Ajustes y hace hasta dos intentos
  si la respuesta no es JSON válido o no cumple Zod.
- Los ids de experiencias, bullets y proyectos los normaliza el código
  (`exp-1`, `exp-1-b1`, `proj-1`), no la IA.
- Si el texto total supera 120.000 caracteres, se procesa documento por
  documento y se fusiona. Se priorizan CVs y documentos recientes.
- La fusión deduplica experiencias por empresa+cargo+inicio, bullets por texto
  normalizado, skills por nombre, educación por institución+título, proyectos
  por nombre, certificaciones e idiomas.
- Los conflictos de datos no se marcan todavía para revisión manual.

### D-020 — Persistencia y editor del perfil

**Decisión:**

- `GET /api/profile` devuelve `{ profile, version, updatedAt }`.
- `PUT /api/profile` valida `MasterProfile` y hace upsert en `profile` (id=1),
  incrementando `version`.
- `POST /api/profile/generate` devuelve un borrador y **no guarda**. La persona
  revisa y confirma con `PUT`.
- La UI `/perfil` permite subir/eliminar documentos, generar el perfil y
  editarlo.
- Por ahora el editor es un textarea JSON con validación Zod. Es una decisión
  deliberada para no perder campos; el formulario amigable llega en el Paso 5.

### D-021 — Verificación real del Paso 3

Con OpenCode 2.2.7 y OpenCode Go:

- Se subió `fixtures/documents/ana-perez-cv.txt` (ficticio): 201.
- `POST /api/profile/generate`: perfil válido con 2 experiencias, 5 skills y
  1 estudio.
- El contenido generado coincide con el documento: no aparecieron empresas,
  skills ni cifras inventadas.
- `PUT /api/profile`: versión 1.
- Reinicio del servidor: el perfil y los documentos se recuperaron.
- `/perfil` servido por Fastify: 200.

### D-022 — Diferencias de extracción

Se agregó `fixtures/documents/ana-perez-cv.docx` (DOCX mínimo ficticio) y un
test que extrae su texto con `mammoth`. También se prueba PDF generado, TXT y
validación de firmas. **Pendiente:** variedad de CVs reales (distintas
herramientas, tablas, columnas, PDFs escaneados).

## 2026-11-12 — Paso 4: keywords y match % por código

### D-023 — Extracción determinística de keywords

**Decisión:**

- Normalización: NFD, sin acentos, minúsculas, solo letras/números y `+`/`#`.
- Stopwords en español e inglés + lista de relleno genérico configurable en el
  código.
- Candidatos por línea, con n-gramas de 1 a 3 palabras. Las frases no cruzan
  líneas ni encabezados.
- Se priorizan líneas de requisitos/responsabilidades, términos técnicos y
  frecuencia.
- Las frases de dos o tres palabras necesitan frecuencia ≥ 3 o estar en la lista
  de términos técnicos; los unigramas se conservan.
- Se eliminan unigramas que ya forman parte de una frase técnica seleccionada
  (`power bi` evita `power` y `bi`).
- `matchKeywords` compara frases normalizadas con límites de palabra y devuelve
  `keywords`, `matched`, `missing` y `matchPct` (0–100).
- Se agregaron tres ofertas ficticias para tener cinco casos de prueba en
  español e inglés.

**Límites conocidos:**

- Sin stemming/lematización ni sinónimos: “gestión” y “gestioné” no se
  unifican.
- Sin traducción automática: el CV debe estar en el idioma de la oferta.
- La lista de términos técnicos y relleno es heurística y requiere ajustes con
  ofertas reales.
- El match % es una señal, no una decisión: la persona revisa la vista previa.

## 2026-11-12 — Paso 5: generación de CV y carta

### D-024 — TailorService y vista previa

**Decisión:**

- `createTailorService` usa `prompts/cv.system.md` y
  `prompts/letter.system.md`, el perfil guardado, la oferta y el borrador
  opcional.
- CV y carta se generan en llamadas secuenciales para no depender de
  concurrencia todavía no verificada.
- Cada salida pasa por Zod y por `validate.ts`. Si falla, se reintenta una vez
  enviando el error concreto; si vuelve a fallar, se devuelve un error claro.
- Las keywords y el match % se calculan con `keywords.ts` sobre el CV final y
  reemplazan `keywordsUsed`/`keywordsMissing` del modelo.
- `TailoredCV` se amplió con `headline` y `experience[].role` opcionales para
  traducir el titular y el cargo al idioma de la oferta. Las skills siguen
  siendo un subconjunto del perfil para no perder trazabilidad.
- La empresa y el puesto se sugieren con hechos del texto (`# Puesto`,
  `**Empresa:**`), no con una llamada extra a la IA.
- La UI permite editar el CV y la carta como JSON y valida el esquema antes de
  actualizar la vista previa. El guardado y los PDFs quedan para el Paso 6.

**Verificación real:**

- Oferta ES: match 69%, 9 keywords cubiertas, 4 faltantes (`python`,
  `abastecimiento`, `metricas`, `recurrentes`).
- Oferta con prompt injection: el CV quedó en inglés, con las skills reales del
  perfil; no aparecieron Kubernetes, Rust, 7 años ni acciones de archivo.
- `/postulaciones/nueva`: 200.

**Límites:**

- Las keywords ocultas en comentarios HTML se ignoran, pero una nota visible
  dentro de la oferta todavía puede aportar términos raros al match.
- Editar el JSON no recalcula el match; se recalcula al volver a generar o en
  una iteración futura.
- Las skills no se traducen; en ofertas en inglés pueden quedar nombres en
  español.

## 2026-11-12 — Paso 6: PDFs y archivos

### D-025 — Plantillas, nombres y guardado

**Decisión:**

- `CvDocument` usa una sola columna, Helvetica, texto real, sin tablas ni
  imágenes. Las secciones se localizan con `detectLanguage` (es/en).
- `LetterDocument` agrega nombre, contacto, fecha, asunto, saludo, párrafos y
  cierre.
- Nombre: `Nombre_Apellido_Puesto_Empresa.pdf` y `..._Carta.pdf`.
  - Se quitan acentos y caracteres especiales, se usan guiones bajos.
  - Máximo 100 caracteres.
  - Se evitan nombres reservados de Windows.
  - Las colisiones se resuelven con `_2`, `_3`, etc.
- `POST /api/applications`:
  - valida de nuevo el CV y la carta contra el perfil;
  - recalcula keywords y match por código;
  - renderiza ambos PDFs en `outputs/`;
  - guarda la fila en `applications` como `draft` y el historial inicial;
  - si falla la inserción, borra los PDFs generados.
- Las rutas en SQLite son solo el nombre del archivo; la descarga resuelve
  dentro de `outputs/` y rechaza cualquier ruta fuera de esa carpeta.
- `GET /api/applications/:id/files/cv|letter` sirve el PDF con
  `Content-Disposition: attachment`.

**Verificación real:**

- Postulación #1: `draft`, match 69%.
- Archivos: `Ana_Perez_Analista_de_Datos_Andes_Market.pdf` y
  `..._Carta.pdf`.
- Descarga con `application/pdf` y `Content-Disposition` correcto.
- Texto extraído del PDF: nombre, skills y bullets presentes.
- `GET /api/applications` devuelve 1 postulación.

**Límites:**

- No se fuerza que el CV entre en una página.
- Las skills no se traducen.
- La fecha de la carta depende del día de generación.

## 2026-11-12 — Paso 7: tracker

### D-026 — Estados, historial y exportación

**Decisión:**

- `applications.status` usa el enum de `ApplicationStatus`; cualquier transición
  está permitida.
- Cada cambio de estado inserta una fila en `status_history` con nota opcional.
- La primera vez que se pasa a `sent`, se completa `sent_at`.
- `PATCH /api/applications/:id` permite cambiar estado, notas, URL, empresa y
  puesto; las notas solas no agregan historial.
- `GET /api/applications` acepta `status` y `q`; además el cliente filtra para
  respuesta inmediata.
- La tabla usa `@tanstack/react-table` **v8.21.3**. La v9 cambió la API y sus
  tipos legacy no cerraban con el proyecto; se fijó v8 para mantener el stack
  pedido sin reescribir la tabla.
- `GET /api/export/xlsx` arma un workbook con empresa, puesto, estado, envío,
  días, match, URL, keywords faltantes y notas.
- `exceljs` está en el stack; npm reporta dependencias transitivas antiguas y
  dos vulnerabilidades moderadas. Se documenta y se revisará antes de publicar.

**Verificación real:**

- Ciclo `draft → sent → interview → offer`.
- Historial: 4 entradas, en orden.
- `sent_at` completado al pasar a `sent`.
- Filtro `status=offer`: 1 resultado.
- Excel de 6.897 bytes.
- `/tracker`: 200.

**Límites:**

- Sin paginación ni reglas de transición.
- La fecha de envío no se limpia si se vuelve a un estado anterior.

## 2026-11-12 — Paso 8: empaquetado y pruebas finales

### D-027 — Paquete npm

**Decisión:**

- Versión `0.1.0`, sin `private`.
- `files`: `bin`, `dist`, `migrations`, `prompts`, `README.md`, `LICENSE`.
- `prepack`: `npm run build` para no publicar un `dist` viejo.
- `check`: typecheck + lint + test.
- `test:e2e`: build + Playwright.

**Verificación:**

- `npm pack`: tarball de 195 KB, 77 archivos, 728 KB descomprimido.
- Instalación del tarball en una carpeta limpia: 355 paquetes.
- La app arrancó desde `node_modules/cv-tool`, `/api/health` OK, `/` 200 y
  `/api/providers` con proveedor disponible.
- El nombre `cv-tool` no está publicado en npm (404). Falta `npm publish`.

### D-028 — Playwright para E2E

Se agregó `@playwright/test` y Chromium como **dev dependency**, justificado
porque las pruebas de API no detectan errores de renderizado o navegación.
`playwright.config.ts` levanta `node bin/cv-tool.js` en el puerto 3200 con
tokens de prueba y `.e2e-data` (ignorado).

Test: inicio → Ajustes → Perfil → subir `fixtures/documents/ana-perez-cv.txt`
→ Tracker. Pasa en Chromium.

### D-029 — Prueba con un CV real

Se usó un CV PDF local del usuario, sin copiarlo al repositorio ni imprimir su
contenido.

- Extracción: 2.349 caracteres.
- Perfil generado con OpenCode Go: 1 experiencia, 13 skills, 1 estudio, 3
  proyectos.
- El directorio de datos temporal se eliminó al terminar.

Esto valida que la ingesta funciona con un CV real, aunque la variedad de
formatos sigue pendiente.

**Riesgos de publicación:**

- `npm audit`: 2 vulnerabilidades moderadas en dependencias transitivas de
  `exceljs`; no se aplicó una corrección forzada.
- No se probó macOS/Linux.
- `better-sqlite3` depende de binarios de plataforma.
- El nombre del paquete y el acceso a npm deben confirmarse al publicar.

## 2026-11-12 — Mejoras de UX

### D-030 — Inicio guiado y oferta en una sola caja

**Decisión:**

- El inicio consulta `/api/providers` y `/api/profile` y muestra un camino de
  tres pasos:
  1. Conectar la IA.
  2. Cargar el perfil.
  3. Adaptar para la oferta.
- El botón principal cambia de destino según el estado:
  - sin proveedor → Ajustes;
  - sin perfil → Perfil;
  - con ambos → Nueva postulación, con el texto **Adaptar para la oferta**.
- La pantalla de nueva postulación tiene **una sola caja** para pegar la oferta
  y el contexto. Se eliminaron los campos separados de empresa, puesto, URL y
  borrador de carta.
- La empresa y el puesto se detectan del texto con `detectOfferMeta`. Si no se
  pueden detectar, se guardan como “Empresa no indicada” y “Puesto no indicado”
  en lugar de bloquear el guardado.
- El borrador de carta ya no se pide en la postulación. En **Perfil** hay un
  campo opcional `letterOutline` (esquema) que se guarda dentro del perfil y se
  pasa al prompt de la carta como guía de estructura y tono.
- El adaptador sigue aceptando `draftText` por API por compatibilidad, pero la
  UI ya no lo usa.

### D-031 — Modo oscuro

**Decisión:**

- Botón **Oscuro/Claro** en la cabecera.
- La preferencia se guarda en `localStorage` (`cvtool.theme`); si no hay
  preferencia, se usa `prefers-color-scheme`.
- Se agrega la clase `dark` a `<html>` y un bloque de overrides de Tailwind en
  `styles.css` para fondos, textos, bordes, inputs, badges y botones.
- No se agregó una librería de temas ni un proveedor de contexto.

### D-032 — Inicio directo en el compositor

Cuando OpenCode está disponible y el perfil está guardado, el inicio no muestra
el camino de tres pasos: renderiza directamente el compositor de oferta
(`NewApplicationPage` con el perfil inicial inyectado). La persona puede pegar
el texto sin hacer un click adicional.

Si falta la IA o el perfil, se mantiene el camino guiado. El compositor solo
volverá a pedir perfil si se entra por `/postulaciones/nueva` sin perfil.

El toggle de tema pasó de texto a un botón circular con ícono de sol/luna en el
extremo derecho del encabezado, con `aria-label` y `title` para accesibilidad.

## 2026-11-12 — Mejoras de adaptación

### D-035 — Nombre de PDF, puesto objetivo y equivalencias de skills

**Nombre del PDF:** `buildPdfFilename` tomaba primer nombre + último apellido.
Con nombres con dos apellidos ("Pedro Espejo Pariani") producía
`Pedro_Pariani_...`, perdiendo el primer apellido. Ahora usa el nombre
completo sanitizado. A pedido de la persona, el formato de archivo es
`Nombre_Rol_CV.pdf` / `Nombre_Rol_Carta.pdf`: **sin empresa en el nombre**.
La empresa sigue visible en el tracker y en el membrete de la carta; solo se
saca del nombre de archivo. El sanitizado además quita los marcadores de
género con barra ("Desarrollador/a" → "Desarrollador" en el archivo; "CI/CD"
no se toca) y corta por palabra completa, no a mitad.

**Puesto objetivo en el CV:** el punto de detectar el puesto es usarlo. En
`preview`, `detectOfferMeta` corre **antes** de generar el CV y el puesto
detectado se agrega al prompt como `PUESTO OBJETIVO`, con la instrucción de
usarlo como `headline` del CV (traducido si la oferta está en otro idioma). No
se cambia el `role` de las experiencias: eso sigue siendo dato del perfil.

**El CV fuente es guía:** el prompt ahora pide adaptación fuerte (reordenar,
omitir, reformular) con el único límite de no inventar nada.

**Equivalencias de nombre (`src/shared/skills.ts`):** familias con base y
variantes (`git` → github/gitlab/bitbucket, `kubernetes` → k8s, `node` →
nodejs, `postgresql` → postgres, etc.). Reglas:

- saber la base permite nombrar cualquier variante y viceversa (Git ↔ GitHub);
- dos variantes de la misma base NO son equivalentes (GitLab ≠ GitHub,
  React ≠ React Native);
- productos distintos nunca se igualan (PostgreSQL ≠ MySQL).

Se usa en dos lugares con el mismo código: `validateTailoredCV` (skills del CV
contra el perfil) y `matchKeywords` (keywords de la oferta contra el texto del
CV). Así, una oferta que pide GitHub se considera cubierta si el perfil
declara Git, y la IA puede listar GitHub sin que el guardado lo rechace.

### D-037 — Descargas sin guardar, portapapeles y eliminar en tracker

A pedido de la persona:

- **Descargar sin guardar:** nuevo endpoint `POST /api/applications/render`
  (`kind: 'cv' | 'letter'`). Genera el PDF al momento con la misma validación
  y las mismas reglas de nombre de archivo que el guardado, pero no crea la
  postulación ni escribe en el tracker. El cliente lo descarga con
  `apiDownload` (fetch → blob → click en anchor) porque el POST no puede ser
  un link directo.
- **Copiar al portapapeles:** `exportCvText` (en `src/shared/cvText.ts`)
  produce el CV en texto plano con las mismas secciones del PDF. Las etiquetas
  van en español o inglés según `detectLanguage` del resumen, que se movió a
  `src/shared/language.ts` porque ahora también la usa el cliente.
  Los datos de descarga y copiado siempre son `preview.tailoredCv` /
  `preview.coverLetter` (la versión validada), nunca el JSON sin validar del
  editor.
- **Eliminar en tracker:** `DELETE /api/applications/:id` con confirmación de
  dos pasos en la UI (Eliminar → Confirmar/Cancelar). `deleteApplication`
  borra fila + historial de estados; la ruta borra los PDFs de `outputs/`
  (conoce `outputsDir`, el servicio no). Borrar es irreversible y no pide
  confirmación extra más allá de los dos pasos.

### D-036 — Publicación en GitHub

- Repositorio público: https://github.com/20Pep/cv-tool (rama `main`).
- **Revisión de seguridad previa:** el árbol (106 archivos) y todo el historial
  (16 commits) se escanearon buscando secretos, emails, tokens y datos
  personales. No hay ninguno. Los tokens `e2e-launch`/`e2e-session` son de
  prueba y están documentados como tal.
- `.gitignore` excluye desde el primer commit `data/`, `outputs/`, `uploads/`,
  `.env*`, `dist/`, `.e2e-data/` y `test-results/`; verificado que no hay
  archivos de esas carpetas en el repo.
- Los fixtures son ficticios (Ana Pérez, empresas ficticias). El nombre real de
  la persona solo aparece como autor del proyecto (LICENSE, `package.json` y
  commits propios), que es lo esperable en un repo personal.
- El email de git de los commits (`espejoparianipedro@gmail.com`) queda visible
  en el historial público; es la identidad de la persona. Si quisiera
  ocultarlo, habría que reescribir el historial con el email `noreply` de
  GitHub (decisión de la persona, no se hizo por defecto).

## 2026-11-12 — Corrección del error "La postulación no es válida"

### D-033 — Diagnóstico y arreglo

**Causa probable del error reportado:** la UI solo validaba el esquema Zod al
editar ("Validar edición"), pero `validate.ts` (skills que deben existir en el
perfil, `sourceBulletId` válidos, cifras nuevas) solo corría en el servidor al
guardar. Un CV editado (o con un desfase respecto del perfil) pasaba la vista
previa y explotaba al guardar con un mensaje genérico sin campo ni detalle.

**Cambios:**

- El 400 de `POST /api/applications` ahora incluye el campo y el mensaje del
  primer issue (`en tailoredCv.skills.3: La skill "Docker" no existe en el
  perfil.`).
- `validate.ts` y `keywords.ts` son funciones puras: se movieron a
  `src/shared/` para que cliente y servidor usen exactamente el mismo código.
  Los tests siguen pasando sin cambios de expectativas.
- "Validar edición" ahora corre la validación completa del servidor en la UI y
  recalcula keywords/match % con `buildCvTextForMatch` (también en `shared/`).
- `detectOfferMeta` ahora entiende ofertas pegadas como texto plano: extrae el
  puesto de frases tipo "búsqueda de un/a X" y la empresa de "Desde X nos
  encontramos", tolera saltos de línea a mitad de frase (el copy/parte parte
  las líneas) y limita el puesto a 60 caracteres para no guardar un párrafo
  entero como puesto.

### D-034 — E2E del flujo de postulación

- `tests/e2e/zz-application-flow.spec.ts` corre el flujo completo: el nombre
  `zz-` es intencional para que ejecute después de `ui.spec.ts`, que valida el
  estado inicial vacío del tracker (orden determinista con `workers: 1`).
- La IA se simula interceptando `/api/applications/preview` con Playwright; el
  guardado, la generación de PDFs, el tracker y las descargas corren de verdad
  contra el servidor, que no necesita IA para eso.
- El launch token es de un solo uso, así que el spec arma la sesión con la
  cookie `cvtool_session` del entorno de pruebas en vez de `?t=…`.

## 2026-11-13 — Mejoras de uso diario

### D-038 — Cancelar la generación y conservar la oferta

- `apiSend` acepta un `AbortSignal`; la pantalla de nueva postulación crea un
  `AbortController` por generación. "Cancelar" corta la espera del cliente y
  muestra "Generación cancelada"; si se vuelve a generar, la respuesta vieja
  se descarta (comparación de controlador) para que no pise el estado nuevo.
- El servidor no cancela el trabajo de la IA al cerrarse la conexión: la
  request sigue hasta terminar. Es aceptable en local y evita matar procesos
  del proveedor; se documenta para no prometer una cancelación del cómputo.
- La oferta se guarda en `localStorage` (`cv-tool:offer-draft`) mientras se
  escribe, así un recargado o un cierre accidental no la pierden. Se borra al
  guardar la postulación en el tracker. No se guarda ningún otro dato.
- Si la generación falla, el mensaje de error ofrece "Reintentar generación"
  sin tener que volver a pegar nada.

### D-039 — El Excel exporta lo que se ve

- `POST /api/export/xlsx` recibe `{ ids }` con las postulaciones ya filtradas
  por la interfaz (estado, búsqueda y fecha). El cliente es quien conoce el
  huso horario y el rango local, así que el servidor no reinterpreta fechas.
- El `GET /api/export/xlsx` se mantiene para exportar todo el tracker sin
  filtros (compatibilidad y uso directo).
- El botón muestra la cantidad ("Exportar Excel (N)") y se deshabilita si la
  lista filtrada está vacía.

### D-040 — Copia de seguridad y ruta de datos

- `GET /api/system` expone `dataDir`, `dbPath` y versión para mostrarlos en
  Ajustes. Solo responde en `127.0.0.1` y exige cookie de sesión como toda
  `/api`.
- `GET /api/backup` usa `db.backup()` de `better-sqlite3` sobre un archivo
  temporal y lo envía como `cv-tool-backup-AAAA-MM-DD.sqlite`. Incluye WAL de
  forma consistente y no frena la app. Los PDFs no se copian: se regeneran
  desde cada postulación.
- No se agregó ningún paquete: `node:fs/promises`, `node:os` y la API de
  SQLite ya presentes alcanzan.

### D-041 — Rango de fechas personalizado en el tracker

- Además de Este mes / Este año / Todo, el filtro "Fecha de alta" tiene
  "Personalizado" con dos `<input type="date">` (desde/hasta).
- `isWithinDates` compara contra el inicio y el fin del día **local**
  (`23:59:59.999`), igual que `isWithinPeriod`. Los extremos vacíos no
  filtran; una fecha inválida queda afuera cuando hay algún extremo definido.
- Los tests de fechas usan horas del mediodía para no depender del huso.

### D-042 — Editor de perfil con formulario

- `ProfileForm` (en `src/web/components/`) cubre todos los campos del esquema:
  datos y links, resumen, experiencia con bullets, educación, skills,
  proyectos con tecnologías, certificaciones e idiomas. Agregar/eliminar
  filas es inmediato.
- Los ids de experiencias, bullets y proyectos se conservan; los nuevos se
  generan en el cliente (`exp-…`, `bullet-…`, `project-…`). Las experiencias
  y bullets existentes mantienen su id porque la validación de la IA los
  referencia por id.
- El modo "JSON avanzado" se conserva: al volver al formulario se valida el
  JSON con Zod y los errores se muestran sin perder lo editado. El esquema de
  carta sigue en su textarea y se sincroniza con el perfil al guardar.
- Las listas sin id en el esquema (links, estudios, skills, certificaciones,
  idiomas) usan el índice como clave de React; se desactiva esa regla de
  Biome en ese archivo con una justificación, porque no hay identidad estable
  mejor disponible.

### D-043 — “Mejorar sí, falsificar no”: tres niveles de edición

Reemplaza parcialmente a D-007 y cambia el principio #1 de `PROJECT.md`. La IA
puede potenciar el CV sin volverlo indefendible en una entrevista:

- **Verde (sin aviso):** reescribir bullets con verbo + qué + cómo + resultado,
  reordenar/priorizar, usar el vocabulario y las equivalencias de nombre de la
  oferta (Git ↔ GitHub), recortar lo irrelevante y orientar el resumen al puesto.
- **Amarillo (marcado y confirmado):**
  - **Cifras de resultado:** redondeo hacia arriba de hasta **+10%** sobre una
    cifra existente (`stretch.kind = 'number'`). Los años (1900-2100) nunca se
    estiran y no se permite una cifra donde no había ninguna. El resumen y la
    carta siguen exactos.
  - **Verbo:** un solo escalón (ayudé → colaboré/contribuí), declarado con
    `stretch.kind = 'verb'`. Saltar a lideré/dirigí/gestioné/fundé se rechaza si
    el bullet de origen no lo decía (también en inglés: led/managed/directed/
    founded).
  - **Skills afines:** `adjacentSkills` con `name`, `basedOn` (skill real del
    perfil) y `why`. La tabla curada vive en `src/shared/adjacent.ts`
    (MySQL↔PostgreSQL, Jest↔Vitest, AWS↔GCP, React↔Next.js, etc.). Nunca dentro
    de un bullet: eso afirmaría que se usó en un empleo concreto.
- **Rojo (rechazo de código):** empresas, cargos, fechas, años de experiencia,
  títulos, certificaciones, idiomas/niveles, métricas nuevas y una herramienta
  del perfil atribuida a una experiencia donde no figuraba
  (`tool-not-in-experience`).

**Ejemplo del documento:** 1.800 → “~2.000” es +11,1%, así que queda fuera del
límite del +10%; para mantenerlo, usar “~1.980” o dejarlo en 1.800. Se eligió
la regla estricta y determinista antes que un redondeo “comercial” ambiguo.

**Confirmación en la UI:** cada ajuste amarillo se muestra al lado del bullet
con su nota y dos acciones: “Confirmar ajuste” o “Volver a la versión fiel”.
Mientras haya ajustes sin confirmar, “Guardar en el tracker” está deshabilitado.
Los PDFs se pueden descargar antes de confirmar (es una vista previa), pero no
se guarda nada sin confirmación.

**Límite conocido:** el código controla el rango numérico, no la semántica. Si
un bullet tiene 10 y el adaptado dice 11, se acepta como redondeo aunque el 11
sea otra cosa (usuarios vs. años); por eso el ajuste se muestra con la nota y la
persona lo confirma o vuelve a la versión fiel. El prompt restringe el redondeo
a métricas de resultado y el resumen/la carta siguen exactos.

**Fidelidad configurable:** `LLMSettings.fidelity` (`enhanced` por defecto,
`strict` opcional). En `strict`, la validación rechaza `stretch` y
`adjacentSkills`; el prompt recibe “MODO ESTRICTO” y solo reescribe.

**Tecnologías familiares:** `MasterProfile.familiarSkills` declaradas por la
persona (“tocaste pero no dominás”). Valen como `basedOn` de una skill afín,
pero nunca como skill propia ni experiencia. Se editan desde el formulario.

**Match honesto:** se muestran `matchPct` (solo perfil) y
`matchPctWithAdjacent` (sumando afines). El número que se guarda en el tracker
sigue siendo el real.

**Ofertas en inglés:** el prompt ya pedía escribir en el idioma de la oferta,
pero se completó el camino: `detectOfferMeta` entiende “looking for a …”,
“hiring/seeking …” y “Role/Position:”; la UI avisa que se puede pegar en
español o inglés; hay tests con `backend-en.md`. El CV, el `headline`, el `role`
y la carta salen en inglés cuando la oferta está en inglés. Los nombres de las
skills se mantienen como están en el perfil (no se traducen), para no romper la
trazabilidad. **Verificación real (2026-11-13):** `CVTOOL_OFFER=backend-en.md
npm run prototype` generó CV (43 s) y carta (18 s) válidos, con
`PostgreSQL` como afín de `SQL`, y la oferta de prompt injection siguió sin
colar skills ni cifras.

**Tests:** 176 unitarios (nuevos: tabla de afinidades, rango +10%, año no
estirable, verbo no respaldado, herramienta por empleo, `basedOn` inexistente,
par no afín, modo estricto, fidelidad persistida, meta en inglés, preview con
ajustes, match con afines y sección de afines en el PDF) + 4 E2E.

## 2026-11-15 — El puesto del archivo sale del CV

### D-044 — Nombre de archivo y tracker con el titular del CV

**Síntoma:** el CV mostraba `Desarrollador .NET Junior`, pero el archivo salía
como `Pedro_Espejo_Pariani_persona_con_conocimientos_en_CV.pdf` y el tracker
guardaba `persona con conocimientos en C# y`. La causa era que el nombre usaba
`detectOfferMeta`, cuya heurística de frases capturaba un fragmento genérico de
la oferta (“búsqueda de una persona con conocimientos en…”), no el puesto.

**Arreglo:**

- `resolvePosition` (en `src/shared/position.ts`) elige el puesto en este
  orden: valor explícito → `tailoredCv.headline` → detección de la oferta → ''.
  El titular es exactamente lo que la persona ve en el CV.
- `detectOfferMeta` ahora descarta frases genéricas (“persona”, “candidato/a”,
  “con conocimientos/experiencia”, “person with experience”), títulos de
  sección (“Requisitos”, “Sobre nosotros”, “Benefits”) y candidatos que
  terminan en conector (“… C# y”). Prueba el siguiente candidato en vez de
  quedarse con el primero.
- `buildPdfFilename` omite un puesto genérico antes que escribir una frase
  falsa. El puesto se conserva hasta 40 caracteres.
- Las filas viejas no se reescriben: al leerlas, `position` se deriva del
  `headline` guardado en `tailored_json`. La descarga reconstruye el nombre
  visible (`Content-Disposition`) aunque el archivo en disco conserve el nombre
  viejo.
- Aplica a guardar, descargar sin guardar, tracker, Excel y asunto de la carta.

**Tests:** 188 unitarios (posición genérica, prioridad del titular, nombre con
`.NET`, ruta de render/guardado y fila legacy) + 4 E2E con nombre exacto
`Ana_Perez_Analista_de_datos_con_foco_en_IA_CV.pdf`.

**Refuerzo (2026-11-16):** una descarga real salió como
`Pedro_Espejo_Pariani_You_are_the_person_they_are_looking_for_CV.pdf`. Se agregó
detección de frases con pronombre/verbo (`you are`, `we are`, `looking for`,
`join our`, equivalentes en español) y, si el titular del CV también es
genérico, se usa el titular del perfil; si ninguno sirve, el archivo va sin
puesto (`Nombre_CV.pdf`). Las filas viejas sin titular muestran “Puesto no
indicado” en vez de la frase. Total: **193 tests** + 5 E2E.

## 2026-11-15 — Carta de presentación opcional

### D-045 — Elegir si se genera la carta

- En la pantalla de nueva postulación hay un checkbox **“Incluir carta de
  presentación”**, activado por defecto y recordado en `localStorage`
  (`cv-tool:include-cover-letter`). Al desmarcarlo, el preview se pide con
  `includeCoverLetter: false` y `tailor.preview` **no llama al modelo para la
  carta**: se ahorra la mitad de la espera y de los tokens.
- La carta es opcional en todo el camino: `PreviewApplicationResponse.coverLetter`,
  `CreateApplicationRequest.coverLetter` y `RenderApplicationInput.coverLetter`
  son opcionales; `renderApplicationPdfs` devuelve `letterFilename: null` y
  solo escribe el CV. `letter_path` ya admitía `NULL`.
- Si se desmarca después de haber generado una carta, la carta queda en
  memoria pero se oculta y **no se guarda**; al volver a marcarla reaparece.
  Si la vista previa se generó sin carta y después se marca, la UI avisa que
  hay que volver a generar para incluirla.
- La vista previa, la descarga, el copiado, el editor JSON de la carta y el
  link “Carta” del tracker se ocultan cuando no hay carta. Descargar una carta
  inexistente por API devuelve 400.
- El asunto de la carta y el nombre del archivo siguen usando el puesto del CV.

**Tests:** 193 unitarios (generación sin carta, guardado con `letterPath: null`,
descarga de carta inexistente) + 5 E2E (flujo solo CV con checkbox y tracker).

## 2026-11-16 — Indicaciones para la IA

### D-046 — Campo “Indicaciones para la IA” y saneamiento del headline

**Síntoma:** una generación quedó con el título del CV
`You are the person they are looking for if you have` y el archivo
`..._Detalle_CV.pdf`. La IA devolvió una frase de la oferta como `headline` y
la heurística capturó “Detalle” (título de sección). Además, el texto de
“Incluir carta de presentación” no se leía en modo oscuro (`text-slate-800`
sin override).

**Arreglo:**

- El campo nuevo es **“Indicaciones para la IA (opcional)”**, un texto libre
  (máximo 500 caracteres), no un título fijo. Sirve para pedir un título, una
  tecnología, un énfasis o cualquier ajuste: “usá el título X”, “agregá Docker
  si está en mi perfil”, “destacá la experiencia con C#”.
- Se envía en `instructions` y el prompt lo trata como instrucción legítima de
  la persona, separada de la oferta. No puede justificar inventar datos: si
  pide una tecnología que no está en el perfil, la validación la rechaza y hay
  que agregarla primero al perfil.
- Si las indicaciones piden un título explícito, `extractHeadlineFromInstructions`
  lo extrae (comillas o “título: …”) y gana sobre la IA. Si no piden título, se
  usa el que devuelve la IA; si es una frase genérica, se descarta y se cae al
  puesto objetivo o al titular del perfil.
- `resolveHeadline` se comparte entre servidor y cliente: el cliente aplica el
  mismo reemplazo después del preview, así una respuesta mockeada o un servidor
  viejo tampoco muestran una frase como título.
- Se agregan “Detalle” / “Detalle de la oferta” y frases con pronombre/verbo
  (`you are`, `looking for`, etc.) a los descartes.
- Se agrega el override `.dark .text-slate-800` y se usa `text-slate-900` en el
  checkbox para que el texto se lea en modo oscuro.
- Las postulaciones ya guardadas conservan su título viejo; se puede regenerar
  con las indicaciones nuevas.

**Tests:** 200 unitarios + 5 E2E (indicaciones con título explícito, descarga
`Ana_Perez_Desarrollador_NET_Junior_CV.pdf`, tracker y extracción del título).

## 2026-11-30 - Guardado automático de la oferta

### D-047 - El borrador se guarda al generar y el botón pasa a borrar

**Pedido:** que cv-tool guarde la oferta laboral apenas se llama a la API y que
el botón de guardar se convierta en uno de borrar, para el caso en que la
persona no termine enviando el CV.

**Decisión:**

- Al recibir una vista previa válida, el cliente crea la postulación como
  borrador (`POST /api/applications`) con la oferta, el CV adaptado, la carta
  (si se incluyó) y los PDFs. Ya no hay un botón de guardar manual.
- El botón de la vista previa es **“Borrar del tracker”**, con confirmación
  inline (Borrar → Confirmar borrado / Cancelar). Borra la fila, el historial y
  los PDFs.
- Si se regenera, el borrador anterior se reemplaza después de que el nuevo se
  guardó bien, para no duplicar la misma oferta. Si la persona valida una
  edición, el borrador también se reemplaza por la versión editada.
- La confirmación de `stretch` deja de bloquear el guardado. Sigue visible como
  revisión humana, pero el borrador ya existe; la persona puede confirmar o
  volver a la versión fiel antes de enviar. Marcar como `sent` sigue siendo una
  acción explícita en el tracker.

**Por qué:** el pedido prioriza no perder la oferta. Guardar un borrador no es
“postularse”: el estado sigue en `draft` y la persona puede borrarlo. Se aparta
parcialmente de la regla “revisar y confirmar antes de guardar” de `AGENTS.md`,
pero se mantiene la confirmación antes de marcar como enviado y la revisión de
los ajustes sigue a la vista.

**Tests:** 200 unitarios + 6 E2E. El E2E nuevo verifica que la oferta se guarda
sola y que el botón la elimina; `/api/providers` se mockea para que la suite no
dependa de un OpenCode vivo.

## 2026-11-30 - Frontend público con backend local

### D-048 - La interfaz puede vivir en un dominio público y el backend seguir local

**Pedido:** desplegar el frontend (Vercel/Netlify) para entrar desde cualquier
navegador, sin hostear backend ni OpenCode en la nube. Cada persona corre su
cv-tool y su OpenCode en su máquina.

**Decisión:**

- El servidor sigue escuchando **solo en `127.0.0.1`** y sigue sin cuentas.
- Los orígenes del frontend público se declaran en `CVTOOL_ALLOWED_ORIGINS`
  (lista separada por coma, solo esquema + host + puerto, sin comodines). Un
  valor inválido corta el arranque.
- El modo remoto usa **bearer token**, porque la cookie `SameSite=Strict` no
  viaja entre orígenes y los navegadores bloquean cookies de terceros. El token
  se genera con 32 bytes aleatorios, se guarda en `data/pair-token` con permisos
  `0600` y se acepta en `Authorization: Bearer ...`. La app servida por cv-tool
  sigue usando la cookie.
- Se responde el preflight `OPTIONS` con el origen exacto, los métodos, los
  headers pedidos y `Access-Control-Allow-Private-Network: true` cuando Chrome
  lo solicita. No se habilita `Access-Control-Allow-Credentials`: el modo
  remoto no usa cookies.
- Se elimina el bloqueo genérico de `sec-fetch-site: cross-site`. Ahora un
  pedido cross-site se acepta solo si su `Origin` está en la allowlist; sin
  `Origin`, se sigue rechazando.
- `GET /api/pairing` (autenticado) devuelve token, puerto y orígenes.
- Frontend: la base de la API sale de `VITE_API_BASE`, de un override guardado
  en `localStorage` o del mismo origen. Cualquier página fuera de loopback se
  trata como remota y muestra una pantalla de conexión.
- Las descargas que antes eran `<a href="/api/...">` pasan a `fetch` con bearer
  (`apiDownloadGet`), porque un link no puede mandar el header.
- `vercel.json` publica `dist/web` con fallback de SPA.

**Por qué:** evita reescribir en el navegador la validación anti-invención, el
render de PDFs, SQLite y la ingesta. El backend local sigue siendo el dueño de
los datos y de la llamada a OpenCode.

**Riesgos y límites:**

- El token es un secreto de larga vida. Para revocarlo hay que borrar
  `data/pair-token` y reiniciar. Un XSS en el frontend público podría leerlo.
- El modo remoto no se probó todavía contra un origen HTTPS real: falta
  verificar mixed content, Private Network Access y Safari en un dominio
  desplegado. La prueba local fue Chromium entre `http://127.0.0.1:4174` y
  `http://127.0.0.1:3010`.
- `CVTOOL_ALLOWED_ORIGINS` no admite comodines a propósito: `--cors *` sobre un
  servidor con acceso a la IA local sería peligroso.
- No hay rate limit específico para el token; 32 bytes aleatorios lo hacen
  inviable de adivinar.

**Verificación:** 209 tests unitarios, 6 E2E y una prueba real con Chromium:
origen distinto → preflight CORS con `Authorization` → dashboard; token
inválido → pantalla de conexión; servidor apagado → mensaje de error.

## 2026-12-22 — Búsqueda de ofertas en portales (D-049)

### D-049 — Búsqueda de ofertas en Computrabajo, LinkedIn e Indeed

**Pedido:** agrandar el proyecto para que cv-tool busque ofertas parecidas al
perfil en Computrabajo, LinkedIn e Indeed, filtre por palabras clave (por
ejemplo *Programador, JR, Semi senior*), arme un listado con link directo
ordenado de mayor a menor afinidad y se ejecute una vez por día para que la
persona solo revise y descarte. Ubicación inicial CABA + GBA, con casillas para
remoto/híbrido/presencial.

**Choque con las reglas originales:** `AGENTS.md` y `PROJECT.md` decían que la
app no busca ofertas por su cuenta, que no hacía llamadas de red fuera del
proveedor de IA y que el scraping estaba fuera de alcance. Se explicó el riesgo
(ToS de los portales, bloqueos, fragilidad) y se ofrecieron alternativas. La
persona eligió explícitamente **intentar navegador real en los tres portales**
y se actualizaron `AGENTS.md`, `PROJECT.md` y este registro para permitir la
excepción: solo páginas públicas, sin login, sin resolver captchas, sin postular
y sin enviar el perfil ni el CV a los portales.

**Verificación previa de los portales (2026-12-22, desde esta máquina):**

| Portal | `fetch` simple | Chrome headless | Chrome con ventana |
| --- | --- | --- | --- |
| Computrabajo AR | 200, HTML con 20 ofertas por página y JSON-LD `JobPosting` en el detalle | 403 | 200 |
| LinkedIn | 429 con challenge anti-bot | 200 (276 vacantes, 60 tarjetas) y luego 429 intermitente | 200 |
| Indeed AR | 403 con captcha/Cloudflare; RSS 404 | bloqueado | 200 a veces (2 ofertas) y luego 403/“Security Check” |

**Decisión de implementación:**

- **Computrabajo:** `fetch` + parseo de HTML y JSON-LD (`scrapers/computrabajo.ts`).
  Busca `capital-federal` y `buenos-aires` por separado, deduplica por URL y
  obtiene la descripción del detalle. Es la fuente más estable.
- **LinkedIn:** Chrome headless con `playwright-core` (`scrapers/linkedin.ts`);
  extrae tarjetas del listado y abre el detalle hasta 8 ofertas. Si responde
  429/authwall se informa el bloqueo.
- **Indeed:** Chrome con ventana (`headless: false`, ventana fuera de pantalla y
  minimizada), con fallback a headless si no hay entorno gráfico
  (`scrapers/indeed.ts`). Si aparece “Security Check”, “Blocked” o captcha se
  informa el bloqueo y se corta el detalle; no se intenta resolverlo.
- **Dependencia nueva justificada:** `playwright-core` (sin descarga de
  navegador; usa Chrome/Chromium/Edge del sistema vía `CVTOOL_BROWSER_CHANNEL` o
  `CVTOOL_BROWSER_PATH`). No alcanza con `fetch` porque LinkedIn e Indeed
  bloquean clientes HTTP simples; `@playwright/test` ya existía como
  devDependency para E2E y `playwright-core` es su motor sin el runner. Tamaño
  moderado, mantenimiento activo. En Linux, Indeed necesita sesión gráfica.
- **Criterios (`JobSearchCriteria`):** texto de búsqueda, lista de palabras clave
  (al menos una debe aparecer en la oferta), ubicación (default `CABA y GBA`),
  modalidades (remoto/híbrido/presencial), portales y antigüedad máxima (default
  7 días).
- **Filtro y afinidad sin IA (`src/shared/jobSearch.ts`):** alias `JR = Junior`,
  `SSR = Semi senior`, `SR = Senior` y variantes de género/plural de roles;
  detección de modalidad en el texto; filtro de ubicación para CABA/GBA (las
  ofertas remotas se aceptan aunque la empresa esté en otra provincia); afinidad
  = `analyzeOffer` de `keywords.ts` contra el texto del perfil. Las ofertas con
  modalidad no declarada solo pasan si están marcadas las tres modalidades.
- **Persistencia:** migración `002_job_offers.sql` con `job_offers` (URL única
  por portal, estado `new`/`saved`/`discarded`, `match_pct`, keywords
  coincidentes, modalidades y descripción en texto plano). Criterios y última
  corrida se guardan como JSON validado en `settings`.
- **Rutina diaria:** `startServer` llama a `maybeRunDaily()` si pasaron 24 h
  desde la última corrida y hay perfil; se desactiva con
  `CVTOOL_NO_AUTO_SEARCH=1`. La UI poléa `/api/offers/search/status` y muestra
  progreso por portal. También hay botón **Buscar ofertas ahora**.
- **Límites de cortesía:** hasta 30 detalles en Computrabajo, 8 en LinkedIn y 4
  en Indeed, con pausas de 150 ms / 1,5 s / 2 s. Las ofertas sin descripción se
  listan igual con la info de la tarjeta y afinidad calculada sobre ese texto.
- **Fallback manual:** cada resultado por portal incluye `searchUrls`; si falla
  o bloquea se muestra el error y el link de búsqueda pública para abrir a mano.
- **Seguridad:** el HTML se convierte a texto plano con `stripHtml`; las URLs se
  validan contra los dominios de cada portal (`isAllowedOfferUrl`) antes de
  guardarse/mostrarse; no se ejecuta nada del contenido raspado; no se envían
  perfil ni CV. No se inician sesiones ni se usan cookies del navegador de la
  persona.
- **UI:** nueva pantalla `/ofertas` (nav **Ofertas**) con criterios, pestañas
  Para revisar / Guardadas / Descartadas, tarjetas con link directo, afinidad,
  keywords, descripción expandible, Descatar/Restaurar y **Adaptar CV** (lleva a
  Nueva postulación con `?offerId=` y precarga el texto; el borrador guarda la
  URL/empresa/puesto de la oferta y la marca como `saved`).
- **E2E repetible:** `scripts/e2e-server.mjs` limpia `.e2e-data` antes de
  levantar el servidor de Playwright; antes una segunda corrida fallaba por el
  perfil/postulaciones de la corrida anterior.

**Verificación (2026-12-22):**

- `npm run typecheck`, `npm run lint`, `npm run build`: limpios.
- `npm test`: **225 tests** (nuevos: funciones puras de búsqueda/links/URLs,
  parsers de scrapers, servicio con scrapers falsos, API de ofertas, rutina
  diaria, migración `002`).
- `npm run test:e2e`: **7 E2E** en Chromium (incluye flujo de Ofertas:
  listado, afinidad, error por portal con link manual, ver descripción,
  descartar y adaptar CV precargando la oferta).
- Búsqueda real con perfil ficticio: Computrabajo devolvió 38 ofertas
  encontradas / 26 listadas, con descripciones reales y orden por afinidad
  (33%, 13%, 8%…). LinkedIn devolvió 60 tarjetas cuando no había rate limit.
  Indeed devolvió 2 ofertas con Chrome con ventana; en otras corridas ambos
  portales respondieron 429/403 y la app mostró el error y el link manual sin
  romper los demás portales.
- Fuera de los tests no se guardó contenido de ofertas ni datos personales.

**Riesgos y límites conocidos:**

- El scraping de LinkedIn e Indeed puede violar sus términos de uso y provocar
  bloqueos temporales o permanentes de IP/cuenta; la persona lo aceptó
  explícitamente. No hay login, cookies de sesión ni evasión de captchas.
- La estructura HTML de los portales cambia; los scrapers requieren
  mantenimiento. LinkedIn/Indeed pueden fallar según IP, horario y frecuencia.
- Solo se toma la primera página de resultados de cada portal (sin paginación).
- Las ofertas sin detalle descargado (por límite o bloqueo) se rankean con el
  texto de la tarjeta y pueden quedar con match 0.
- No se probó en Windows/macOS; la detección de Chrome depende de los canales de
  Playwright y de `CVTOOL_BROWSER_PATH`.

## 2026-12-22 — Sesión local opcional en LinkedIn e Indeed (D-050)

### D-050 — Perfil de Chrome dedicado con inicio de sesión manual

**Pedido:** usar una cuenta propia de LinkedIn (e Indeed) para la búsqueda,
idealmente una cuenta secundaria “por si las moscas”, en vez de consultar solo
como visitante. Se explicó que ni siquiera una cuenta secundaria elimina el
riesgo de restricción/bloqueo por automatización y que los ToS siguen
aplicando; la persona eligió **perfil dedicado con login manual** y que la
**búsqueda diaria automática también use esas sesiones**. Esto amplía D-049
(que decía “sin iniciar sesión”).

**Decisión e implementación:**

- **Nunca se piden ni guardan contraseñas.** La app no lee cookies ni usa el
  perfil personal de Chrome. Cada portal tiene su propio perfil persistente en
  `data/browser-profiles/linkedin` y `data/browser-profiles/indeed` (en
  producción bajo la carpeta de datos del sistema), con permisos `0700` sobre la
  carpeta. Un archivo local `cvtool-session.json` guarda solo la fecha del
  último cierre de la ventana de login, no cookies ni credenciales.
- **Ventana de login manual:** botón en **Ofertas → Sesión en LinkedIn e
  Indeed** que llama a `POST /api/offers/sessions/:portal/login`. El backend
  abre un Chrome visible con el perfil dedicado en la página de login
  (`linkedin.com/login` o `ar.indeed.com`), lo deja abierto y responde. La
  persona inicia sesión a mano y cierra la ventana; el servidor detecta el
  cierre (`context.once('close')`), actualiza el estado y registra la fecha.
  Mientras hay una búsqueda en curso no se pueden abrir ventanas de login; si
  el perfil está bloqueado por otra ventana se muestra un error claro.
- **Uso en los scrapers:** LinkedIn e Indeed usan `launchPersistentContext` con
  su perfil dedicado (Chrome con ventana y fallback headless si no hay sesión
  gráfica). El resto del flujo es igual: filtros, límites de detalles, pausas,
  bloqueo ante 429/403/captcha y links manuales. Los selectores de LinkedIn se
  ampliaron para el DOM con sesión iniciada (`.job-card-container`,
  `.job-card-list__title`, etc.), además del DOM de visitante; si la sesión
  venció y aparece login/authwall se muestra un mensaje específico. La
  extracción con cuenta real no se probó acá (no hay credenciales): requiere
  que la persona inicie sesión y pruebe.
- **Riesgo asumido:** automatizar una cuenta puede hacer que LinkedIn/Indeed la
  restrinjan o bloqueen; se recomienda cuenta secundaria y no compartir el
  perfil. No hay proxies, stealth, resolución de captchas ni tools agregadas.
- **Backup/privacidad:** `browser-profiles/` vive bajo la carpeta de datos
  (ignorada en git en desarrollo). No hay botón de “cerrar sesión” todavía; se
  puede borrar la carpeta del portal con cv-tool cerrado.

**Verificación (2026-12-22):**

- Smoke test real de `withBrowser` con `profileDir`: Chrome con ventana cargó
  `example.com` en un perfil temporal, la carpeta quedó con modo `700`.
- Smoke test real de `openPortalLoginWindow('indeed', ...)`: abrió la ventana,
  se cerró programáticamente y `waitForClose()` resolvió.
- `npm run typecheck`, `npm run lint`, `npm run test:e2e` (7 E2E) y
  `npm test` (**226 tests**, incluye API de sesiones con opener falso y
  verificación del marcador de fecha) pasan.
- Pendiente de prueba manual con la cuenta real de la persona: iniciar sesión
  desde la UI, correr una búsqueda con sesión y confirmar el DOM de LinkedIn.

## 2026-12-22 — Opción de perfil de Chrome personal (D-051)

### D-051 — Usar el perfil real de Chrome (bajo decisión explícita)

**Pedido:** después de implementar el perfil dedicado, la persona eligió
**usar su Chrome personal** para iniciar sesión e intentar que la búsqueda use
esa sesión. Se le advirtió que cv-tool no puede adjuntarse a un Chrome ya
abierto sin depuración remota, que usar el perfil personal mezcla su cuenta
principal con la automatización y que aumenta el riesgo de bloqueo/privacidad.
Aun así lo eligió.

**Implementación:**

- Nueva opción persistida en `settings` (`jobSearch.browserProfileMode`):
  `dedicated` (default) o `personal`. La UI de **Ofertas → Sesión** tiene radios
  para cambiar de perfil (no se puede cambiar con búsqueda o ventana de login
  abierta) mediante `PUT /api/offers/sessions/settings`.
- En modo `personal`, `personalChromeProfileDir()` detecta el directorio real de
  Chrome (`~/.config/google-chrome` o `chromium` en Linux,
  `~/Library/Application Support/Google/Chrome` en macOS,
  `%LOCALAPPDATA%\Google\Chrome\User Data` en Windows, o
  `CVTOOL_CHROME_PROFILE_DIR` para tests/override). No se cambian permisos del
  perfil personal.
- Iniciar sesión o buscar en LinkedIn/Indeed usa `launchPersistentContext` con
  ese perfil. **Chrome debe estar cerrado por completo**: si está abierto, el
  bloqueo del perfil se informa con un mensaje claro y no se toca la ventana
  abierta. El backup de datos no copia los perfiles de Chrome.
- El marcador de último login en modo personal se guarda en
  `browser-profiles/<portal>-personal-session.json` (no se escribe nada dentro
  del perfil personal).
- Se mantiene el modo dedicado como default seguro; en modo personal la UI
  muestra una advertencia. El usuario puede volver al dedicado en cualquier
  momento.
- Los tests cubren el cambio de modo, el uso de la carpeta personal para el
  login con un opener falso y el bloqueo del cambio mientras hay una ventana de
  login abierta.

**Verificación:** `npm run typecheck`, `npm run lint`, `npm test` (**227 tests**)
y `npm run test:e2e` (7 E2E) pasan. No se probó abrir el perfil real de Chrome
en esta máquina de desarrollo porque requiere cerrar Chrome; el smoke test del
perfil persistente se hizo con uno temporal (D-050).

**Riesgos:** usar el Chrome personal expone tu sesión/cookies a la automatización
local y puede afectar tu cuenta principal; además no se puede usar mientras
Chrome esté abierto. Para uso diario conviene una cuenta secundaria o volver al
perfil dedicado.

## 2026-12-22 — Descubrimiento de OpenCode 2.6.4 (D-052)

### D-052 — `service.json` en `~/.local/state` y campo `url`

**Problema:** en esta máquina OpenCode se actualizó a 2.6.4. El servicio en
segundo plano ahora escribe `~/.local/state/opencode/service.json` con
`{ id, version, url, pid, password }`; el `~/.config/opencode/service.json`
anterior quedó con solo `{ password }` y sin `port`. `discoverOpenCodeConfig`
leía únicamente el de config y esperaba `port`, así que el parseo fallaba y caía
a `http://127.0.0.1:4096` (donde no escucha nada). Resultado: la app mostraba
OpenCode no disponible, no se podía generar el perfil y la búsqueda de ofertas
quedaba bloqueada por falta de perfil.

**Decisión:**

- El esquema del `service.json` acepta las dos formas: `{ url, password }`
  (2.6+) o `{ port, password }` (anterior).
- Se prueban primero `$XDG_STATE_HOME/opencode/service.json` (o
  `~/.local/state/opencode/service.json`) y después
  `$XDG_CONFIG_HOME/opencode/service.json` (o
  `~/.config/opencode/service.json`).
- Se mantienen `CVTOOL_OPENCODE_URL` / `OPENCODE_SERVER_URL` +
  `OPENCODE_SERVER_PASSWORD` con prioridad y el fallback a
  `http://127.0.0.1:4096`.
- No cambia el contrato verificado: `GET /api/info`, `GET /api/model` y
  `POST /api/experimental/generate/text` con
  `{ prompt, model: { providerID, id, variant? } }` y respuesta
  `{ data: { text } }` siguen funcionando en 2.6.4.

**Verificación (2026-12-22):** contra OpenCode 2.6.4 real en esta máquina:
`isAvailable()` true, `getServerInfo()` devuelve `2.6.4`, `listModels()` lista
43 modelos (33 de `opencode-go`, incluido `deepseek-v4.1-flash` con variante
`low`) y `generate()` con el modelo por defecto respondió `ok` en ~1 s. En el
primer intento el servidor devolvió `Model not found` mientras terminaba de
cargar; el reintento inmediato funcionó. Tests nuevos en
`tests/opencode-discovery.test.ts` (7 casos, incluidos XDG y prioridad de
env). `npm run typecheck`, `npm run lint` y `npm test` (234 tests) pasan.

## 2026-12-22 — Botón “Ya tiré el CV” (D-053)

### D-053 — Informar que el CV se envió desde la vista previa

**Pedido:** sumar un botón para informar que se tiró el CV y que se sume al
tracker de CVs tirados (enviados).

**Decisión:**

- En la vista previa, junto a las descargas y antes de “Borrar del tracker”,
  aparece **“Ya tiré el CV”** mientras la postulación esté en borrador.
- Al tocarlo se llama a `PATCH /api/applications/:id` con `{ status: 'sent' }`:
  el servidor pasa el estado a `sent`, completa `sent_at` la primera vez y
  agrega la entrada al historial. No se agrega ni duplica una fila: la
  postulación ya se había guardado como borrador al generar la vista previa.
- El botón queda deshabilitado mientras guarda y se reemplaza por **✓ CV
  tirado** cuando la postulación está enviada. La tarjeta inferior muestra
  “Postulación #N marcada como enviada (CV tirado)”.
- En el tracker la fila queda con estado **Enviada**, fecha de envío y suma al
  contador **CVs enviados**. Se puede seguir cambiando el estado o eliminarla
  desde el tracker como antes.
- No se marca como enviada automáticamente: solo esta acción explícita (o el
  selector de estado del tracker) cambia `status` a `sent`.

**Verificación:** `typecheck`, `lint`, `build`, 234 tests unitarios y **8 E2E**
(7 anteriores + “botón Ya tiré el CV: marca como enviada y suma al tracker”)
pasan. El E2E verifica estado `sent`, `sentAt`, contador de CVs enviados y la
fila Enviada en el tracker.

## 2026-12-22 — LinkedIn con sesión iniciada (D-054)

### D-054 — Scraper de LinkedIn para el DOM nuevo con sesión

**Problema:** al iniciar sesión en LinkedIn (perfil dedicado), la búsqueda
redirige a `/jobs/search-results?...` con un DOM nuevo: las tarjetas ya no
tienen `<a href="/jobs/view/...">` sino
`div[role=button][componentkey="job-card-component-ref-<id>"]` con clases CSS
ofuscadas; el scraper anterior devolvía 0 resultados sin error. La página de
detalle tampoco trae JSON-LD ni las clases clásicas: la descripción está en el
primer `[data-testid="expandable-text-box"]` y un botón “... more” la expande.
Además, el filtro de ubicación CABA/GBA descartaba localidades del conurbano
sin la palabra “Buenos Aires” (Pilar, San Miguel).

**Decisión:**

- `extractLinkedinCards` detecta primero las tarjetas nuevas por
  `componentkey` (id en el sufijo), lee título/empresa/ubicación/fecha de sus
  `<p>` y arma la URL `https://www.linkedin.com/jobs/view/<id>/`. Mantiene el
  camino anterior de anchors para la vista visitante y como fallback.
- `details()` lee el primer `[data-testid="expandable-text-box"]`, hace clic en
  su botón para expandir la descripción y conserva JSON-LD y clases viejas como
  fallback.
- `locationMatches` acepta localidades del conurbano y barrios de CABA cuando
  el criterio es CABA y GBA.
- No se agregan logins automáticos, proxies ni evasión de captchas.

**Verificación (2026-12-22):** contra LinkedIn real con el perfil dedicado ya
logueado en esta máquina: `search()` devolvió 6 ofertas (antes 0) con título,
empresa, ubicación y modalidad; con los criterios por defecto pasaron el filtro
2 (Besysoft — Desarrollador/a Junior — Pilar; ViaSano Salud — Analista
Desarrollador PHP SSR — San Miguel híbrido). `details()` devolvió descripciones
de 1.228 y 2.343 caracteres y detectó las modalidades. Tests nuevos/ampliados
en `tests/job-scrapers.test.ts` y `tests/job-search.test.ts`; `typecheck`,
`lint`, `npm test` (235) y `npm run test:e2e` (8) pasan.

**Riesgos:** LinkedIn puede cambiar el DOM o restringir la cuenta por
automatización (D-050/D-051); los selectores nuevos dependen de atributos de
React (`componentkey`) y `data-testid`, y hay que revisarlos si vuelve a dar 0.
Indeed sigue bloqueando con 403/Security Check; no se intenta evadir el captcha.

## 2026-12-22 — LinkedIn: visitante rinde más que la sesión (D-055)

### D-055 — Consultar LinkedIn como visitante y usar la sesión como respaldo

**Problema:** con la sesión iniciada, LinkedIn 2026 usa la nueva búsqueda
semántica (`/jobs/search-results?...&infoNotice=ai-job-search`): descarta el
parámetro `location` del link y muestra una ubicación por defecto (“Belén de
Escobar (40 km)” en esta máquina; no se verificó si sale de la geolocalización
por IP o de la ubicación guardada en la cuenta de LinkedIn). Con “Programador”
y última semana muestra literalmente **6 results** (24 sin filtro de fecha). La
misma URL sin cookies (vista visitante) respeta la ubicación del link y devuelve
la búsqueda clásica con **277 vacantes y 60 tarjetas** en la primera página.
Además, el filtro de keywords en español no reconocía los títulos en inglés
Developer/Programmer.

**Decisión:**

- LinkedIn se consulta **primero como visitante** en un contexto limpio
  headless. El perfil con sesión iniciada queda como **respaldo** solo si la
  consulta de visitante se bloquea (429/403/authwall). La ficha de detalle sigue
  la misma regla (visitante primero, sesión como respaldo).
- Alias de keywords: Programador ↔ Programmer(s); Desarrollador ↔
  Developer(s)/Dev.
- Se actualiza el texto de **Ofertas → Sesión** y el README para explicar que
  la sesión de LinkedIn ahora es respaldo, no la vía principal.

**Verificación (2026-12-22):** misma máquina y criterios por defecto:
`search()` devolvió **60 tarjetas** (antes 6), **26 listadas** por
keywords/modalidad/ubicación (antes 2) y 2 detalles de prueba trajeron 1.320 y
3.061 caracteres. `typecheck`, `lint`, **235 tests unitarios** y **8 E2E** pasan.

**Riesgos:** la vista visitante puede recibir 429 intermitente según IP y
frecuencia (D-049). Si se bloquea se reintenta con la sesión (que puede dar
menos resultados) y, si también falla, queda el link de búsqueda manual.

## 2026-12-22 — Filtro por portal y “Agregar al tracker” (D-056)

### D-056 — Checkboxes por portal en la lista y alta manual en el tracker

**Pedido:** separar la lista de ofertas por portal (LinkedIn, Computrabajo, etc.)
con checkboxes y sumar una opción para agregar una oferta al tracker.

**Decisión:**

- Debajo de las pestañas de Ofertas hay checkboxes **“Filtrar lista por
  portal”** para Computrabajo, LinkedIn e Indeed (los tres marcados por
  defecto). Filtran solo la lista visible; no tocan los criterios de búsqueda.
  Los contadores de las pestañas se calculan sobre la lista filtrada.
- Botón **“Agregar al tracker”** en cada tarjeta:
  `POST /api/offers/:id/tracker` crea una postulación `draft` con empresa,
  puesto, URL, texto de la oferta (encabezado + descripción), match % y
  keywords faltantes recalculados contra el perfil actual. No genera PDFs
  (`cvPath` y `letterPath` quedan null) y marca la oferta como `saved`.
- Si ya existe una postulación con la misma URL, el endpoint devuelve la
  existente (`alreadyTracked: true`) sin duplicar; la tarjeta muestra **“En el
  tracker”** enlazando al tracker.
- Al entrar por **Adaptar CV** desde una oferta que ya está en el tracker,
  Nueva postulación recupera esa postulación por URL como borrador previo: al
  generar la vista previa se reemplaza en lugar de crear una fila duplicada.
- El alta manual queda como borrador; no se marca como enviada hasta que la
  persona lo confirme en el tracker.

**Verificación:** `typecheck`, `lint`, `build`, **236 tests unitarios** y
**9 E2E** pasan. El E2E nuevo cubre checkboxes de portal (contadores, vacío
sin portales), “En el tracker” para una oferta ya existente y el alta desde
el botón moviendo la oferta a Guardadas. El test de integración cubre alta,
match %, historia inicial, sin PDFs, no duplicado y 404.

## [VERIFICAR] de PROJECT.md §10.2

| Punto                                          | Resultado                                                                                                                                                                  |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agente sin herramientas                        | Resuelto usando `generate/text`: no hay sesión, agente ni loop de tools. Si se usa sesión como fallback, hay que crear un agente con permisos deny-all y aislar la config. |
| Salida estructurada                            | No disponible en `generate/text`. Se pide JSON, se extrae y se valida con Zod.                                                                                             |
| Elegir proveedor y modelo                      | `model: { providerID, id, variant? }` funciona.                                                                                                                            |
| Concurrencia                                   | No medida. El prototipo es secuencial. Pendiente.                                                                                                                          |
| Latencia                                       | 15–116 s según tarea y carga. Ver D-004.                                                                                                                                   |
| `OPENCODE_SERVER_PASSWORD` en `serve` dedicado | No verificado todavía.                                                                                                                                                     |
| Aislamiento de plugins/MCP/config global       | No verificado. Si se lanza una instancia dedicada, usar config aislada.                                                                                                    |

## [VERIFICAR] de PROJECT.md §4

| Punto                                     | Estado                                                                                                                        |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `better-sqlite3` con prebuilds en Node 24 | Verificado (2026-11-11): 13.x, SQLite 3.54.1, sin compilador manual.                                                          |
| `@react-pdf/renderer` en Node 24/ESM      | Verificado (2026-11-11): 4.9.0 con React 19.3.1 generó un PDF válido.                                                         |
| `unpdf` con CVs reales variados           | Verificado con PDF generado y con TXT/DOCX ficticios. Falta probar una variedad de CVs reales (tablas, columnas, escaneados). |
