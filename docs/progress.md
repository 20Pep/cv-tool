# Progreso

## Filtro por portal y “Agregar al tracker” en Ofertas (2026-12-22)

- [x] Checkboxes **“Filtrar lista por portal”** (Computrabajo, LinkedIn e
      Indeed) en Ofertas; filtran solo la lista visible y actualizan los
      contadores de las pestañas sin cambiar los criterios de búsqueda.
- [x] Botón **“Agregar al tracker”** en cada oferta: crea una postulación
      `draft` con empresa, puesto, URL, texto completo, match % y keywords
      faltantes recalculados; sin PDFs (`cvPath`/`letterPath` null). La oferta
      pasa a `saved` y si ya hay una postulación con la misma URL no se duplica
      (muestra **“En el tracker”** y enlaza al tracker).
- [x] Al entrar por **Adaptar CV** a una oferta que ya está en el tracker,
      Nueva postulación toma esa fila como borrador previo para reemplazarla al
      generar la vista previa.
- [x] `POST /api/offers/:id/tracker` con `TrackOfferResponse`; 236 tests
      unitarios + 9 E2E pasan (`typecheck`, `lint` y `build` limpios).
- [ ] El alta manual queda como borrador; marcarla enviada sigue siendo una
      acción explícita en el tracker.

## LinkedIn: búsqueda de visitante con más resultados (2026-12-22)

- [x] Diagnóstico: con sesión iniciada, LinkedIn 2026 usa una búsqueda
      semántica nueva que ignora la ubicación del link (mostraba “Belén de
      Escobar (40 km)”) y devolvió **6** resultados para “Programador” en la
      última semana; como visitante respeta “Buenos Aires, Argentina” y devuelve
      la búsqueda clásica con **277 vacantes y 60 tarjetas**.
- [x] `createLinkedinScraper` consulta primero como visitante en un contexto
      limpio (headless) y usa el perfil con sesión solo como respaldo si el
      portal bloquea la consulta (429/403/authwall).
- [x] Alias de keywords: Programador ↔ Programmer y Desarrollador ↔
      Developer/Developers/Dev.
- [x] Verificación real: **60 ofertas encontradas y 26 listadas** con los
      criterios por defecto (antes 6 encontradas / 2 listadas); detalles de
      1.320 y 3.061 caracteres extraídos. 235 tests unitarios + 8 E2E pasan.
- [ ] Indeed sigue bloqueado (403/Security Check); no se evade captcha.

## LinkedIn con sesión iniciada (2026-12-22)

- [x] Scraper de LinkedIn adaptado al DOM 2026 con sesión: tarjetas
      `componentkey="job-card-component-ref-<id>"` (ya no son `<a>` a
      `/jobs/view/`) y detalle en `[data-testid="expandable-text-box"]` con
      botón “… more”. El camino visitante anterior se mantiene.
- [x] El filtro de ubicación CABA y GBA acepta localidades del conurbano y
      barrios (Pilar, San Miguel, Palermo…) aunque la tarjeta no diga “Buenos
      Aires”.
- [x] Verificación real con el perfil dedicado logueado: 6 ofertas encontradas
      (antes 0), 2 listadas según las keywords configuradas, descripciones de
      1.228 y 2.343 caracteres extraídas. 235 tests unitarios + 8 E2E pasan.
- [ ] Indeed sigue respondiendo 403/Security Check; no se evade captcha (regla
      del proyecto). Usar Computrabajo, LinkedIn con sesión o el link manual.

## Botón “Ya tiré el CV” (2026-12-22)

- [x] En la vista previa de la postulación, botón **“Ya tiré el CV”**: marca la
      postulación como `sent` (`PATCH /api/applications/:id`), le asigna
      `sent_at`, registra el historial y la suma a los **CVs enviados** del
      tracker. Cuando ya está enviada muestra el estado **✓ CV tirado**.
- [x] Textos actualizados en la vista previa, el tracker y el README; no se
      inventa nada nuevo ni se marca como enviada automáticamente.
- [x] `npm run build`, `npm run test:e2e` (8 E2E, incluido el botón nuevo),
      `typecheck`, `lint` y 234 tests unitarios pasan.

## OpenCode 2.6.4: descubrimiento del servicio (2026-12-22)

- [x] `discoverOpenCodeConfig` lee el `service.json` nuevo de OpenCode 2.6+ en
      `~/.local/state/opencode/` (`url` + `password`) y mantiene el anterior en
      `~/.config/opencode/` (`port` + `password`), con soporte de
      `XDG_STATE_HOME`/`XDG_CONFIG_HOME`.
- [x] Verificado contra OpenCode 2.6.4 real: disponible, 43 modelos y
      generación de prueba `ok`. 7 tests nuevos de descubrimiento; 234 tests
      pasan (`typecheck` y `lint` limpios).
- [ ] Probar en la UI: Ajustes → Probar conexión, Perfil → Generar perfil con
      IA y guardar, y recién después Ofertas → Buscar ofertas ahora.

## Búsqueda de ofertas en portales (2026-12-22)

- [x] Cambio de alcance documentado en `AGENTS.md`, `PROJECT.md`, `README.md` y
      D-049: la app puede buscar en Computrabajo, LinkedIn e Indeed con acción
      explícita o rutina diaria local, sobre páginas públicas, sin login, sin
      captcha bypass y sin postular.
- [x] Migración `002_job_offers.sql` (`job_offers`, estados `new`/`saved`/
      `discarded`, URL única por portal, afinidad y keywords coincidentes).
- [x] Criterios configurables en la UI `/ofertas`: texto de búsqueda, palabras
      clave (Programador, Desarrollador, JR, Junior, Semi senior, SSR por
      defecto), ubicación CABA y GBA, modalidades remoto/híbrido/presencial,
      portales y antigüedad.
- [x] Scrapers: Computrabajo con `fetch` + HTML/JSON-LD; LinkedIn con Chrome
      headless; Indeed con Chrome con ventana y fallback headless; `playwright-core`
      agregado como dependencia justificada.
- [x] Filtro por al menos una palabra clave (con alias JR↔Junior, SSR↔Semi
      senior y variantes de rol/género), modalidad y ubicación (remotas se
      aceptan desde cualquier lugar); afinidad calculada sin IA y orden
      descendente.
- [x] Rutina diaria al iniciar si pasaron 24 h (`CVTOOL_NO_AUTO_SEARCH=1` la
      desactiva), botón **Buscar ofertas ahora**, progreso y errores por portal
      con links de búsqueda manual.
- [x] Pantalla Ofertas con pestañas Para revisar / Guardadas / Descartadas,
      ver descripción, descartar/restaurar y **Adaptar CV** (precarga oferta,
      URL, empresa y puesto en Nueva postulación y la marca como guardada).
- [x] URLs de ofertas validadas (solo http(s) de los dominios de los portales);
      HTML convertido a texto plano; no se envían perfil ni CV a los portales.
- [x] 225 tests unitarios + 7 E2E pasan (`typecheck`, `lint` y `build` limpios).
      E2E repetible: `scripts/e2e-server.mjs` limpia `.e2e-data` antes de correr.
- [x] Sesión local opcional para LinkedIn e Indeed (D-050): perfil de Chrome
      dedicado por portal (`browser-profiles/<portal>`, `0700`), login manual en
      ventana visible desde **Ofertas**, sin contraseñas ni cookies en la app;
      la búsqueda manual y la diaria usan ese perfil. Endpoints
      `GET /api/offers/sessions` y `POST /api/offers/sessions/:portal/login`.
      Mensajes específicos si la sesión venció o el portal pide login.
- [x] 226 tests unitarios + 7 E2E pasan; smoke test real del perfil persistente
      y de la ventana de login (abrir/cerrar) OK; carpeta con permisos `700`.
- [x] Modo opcional **Chrome personal** (D-051): radio en Ofertas, endpoint
      `PUT /api/offers/sessions/settings`, detección multiplataforma del perfil
      de Chrome (o `CVTOOL_CHROME_PROFILE_DIR`), advertencia y bloqueo claro si
      Chrome está abierto. 227 tests unitarios + 7 E2E pasan; falta probar el
      login real con Chrome cerrado y ajustar el DOM logueado de LinkedIn si hace
      falta.
- [ ] Falta probar el login con la cuenta real de la persona y confirmar que el
      scraping del DOM logueado de LinkedIn devuelve las ofertas esperadas; si
      el portal bloquea la cuenta, usar una secundaria o volver a modo visitante.
      No hay botón de logout (borrar `browser-profiles/<portal>` con la app
      cerrada).
- [x] Verificación real: Computrabajo 38 encontradas / 26 listadas con
      descripciones y orden por afinidad; LinkedIn 60 tarjetas cuando no hubo
      rate limit; Indeed 2 ofertas con Chrome con ventana. Los bloqueos
      (429/403/Security Check) se informan sin romper los demás portales.
- [ ] LinkedIn e Indeed son intermitentes según IP/frecuencia y pueden violar
      sus ToS; no hay login ni bypass de captchas. Solo se lee la primera página
      de resultados. No probado en Windows/macOS.

## Frontend público con backend local (2026-11-30)

- [x] El servidor local acepta pedidos de un frontend desplegado solo desde los
      orígenes exactos de `CVTOOL_ALLOWED_ORIGINS`.
- [x] Preflight CORS con `Authorization`, `Access-Control-Allow-Private-Network`
      y `Vary: Origin`; sin `Access-Control-Allow-Credentials`.
- [x] Vinculación con bearer token de 32 bytes, persistido en
      `data/pair-token` (`0600`) y aceptado además de la cookie local.
- [x] `GET /api/pairing` autenticado con token, puerto y orígenes permitidos.
- [x] Pantalla de conexión cuando la interfaz corre fuera de loopback: detecta
      servidor apagado, token inválido y muestra el comando con el origen actual.
- [x] Base de la API configurable (`VITE_API_BASE` + override en `localStorage`).
- [x] Descargas de PDFs y copia de seguridad con `fetch` + bearer (los `<a href>`
      no llevan el token).
- [x] `vercel.json` para publicar `dist/web` como SPA.
- [x] 209 tests + 6 E2E pasan. Probado en Chromium con dos orígenes reales:
      conexión válida, token inválido y servidor apagado.
- [ ] Falta probar el modo remoto contra un dominio HTTPS real (mixed content,
      PNA y Safari) antes de dar el deploy por cerrado.
- [ ] El paquete no está publicado en npm: hoy las instrucciones para levantar
      el backend local son `npm run build && npm start` desde el repo.

## Guardado automático de la oferta (2026-11-30)

- [x] Al generar la vista previa, la postulación se guarda sola como borrador
      en el tracker (con sus PDFs), sin un paso manual.
- [x] El botón junto a las descargas ya no dice “Guardar en el tracker”: ahora
      es **“Borrar del tracker”**, con confirmación inline. Sirve para el caso
      en que la persona no termina enviando el CV.
- [x] Si se regenera la vista previa, el borrador anterior se reemplaza para no
      duplicar la misma oferta. Al validar una edición, el borrador guardado se
      actualiza con la versión editada.
- [x] La confirmación de ajustes (`stretch`) sigue visible como revisión
      humana, pero ya no bloquea el guardado: el borrador existe y se puede
      confirmar o volver a la versión fiel después.
- [x] 200 tests + 6 E2E pasan. El E2E nuevo verifica el guardado automático y
      el borrado; `/api/providers` se mockea para no depender de un OpenCode
      vivo.
- [ ] El deploy público sigue pendiente y requiere una decisión de seguridad
      (ver `docs/decisions.md`).

## Indicaciones para la IA (2026-11-16)

- [x] Campo **“Indicaciones para la IA (opcional)”** (texto libre, 500
      caracteres): puede pedir un título, una tecnología, un énfasis o
      cualquier ajuste. Se manda como instrucción a la IA.
- [x] Si las indicaciones piden un título explícito (“usá el título X” o
      “título: X”), se extrae y gana sobre lo que devuelva la IA. Si no, la IA
      propone uno; las frases genéricas se descartan.
- [x] Las indicaciones no pueden inventar datos: si piden una tecnología que no
      está en el perfil, la validación la rechaza y hay que agregarla primero.
- [x] Se corrige el contraste del texto “Incluir carta de presentación” en modo
      oscuro.
- [x] 200 tests + 5 E2E pasan. Descarga verificada:
      `Ana_Perez_Desarrollador_NET_Junior_CV.pdf`.
- [ ] Las postulaciones ya guardadas conservan su título viejo; hay que
      regenerarlas para corregirlo.

## Carta de presentación opcional (2026-11-15)

- [x] Checkbox **“Incluir carta de presentación”** antes de generar, activado
      por defecto y recordado en el navegador.
- [x] Sin carta: no se llama al modelo para redactarla (menos tiempo y
      tokens), no aparece en la vista previa, no se ofrece descarga/copiado y
      no se guarda (`letterPath: null`). El tracker no muestra el link “Carta”.
- [x] Desmarcarla después de generar la oculta y no la guarda; volver a
      marcarla la recupera. Si la preview se generó sin carta, la UI avisa que
      hay que volver a generar para incluirla.
- [x] 193 tests + 5 E2E pasan.

## Nombres de archivo y puesto del tracker (2026-11-15)

- [x] El nombre del PDF y el puesto del tracker salen del **titular del CV**,
      no de la heurística de la oferta. Fallback: detección endurecida.
- [x] `detectOfferMeta` descarta frases genéricas ("persona con conocimientos
      en…"), títulos de sección y candidatos cortados ("… C# y").
- [x] `buildPdfFilename` omite un puesto genérico y conserva hasta 40
      caracteres del titular.
- [x] Filas viejas: el puesto se deriva del `headline` guardado y la descarga
      reconstruye el nombre correcto, sin reescribir la base.
- [x] Refuerzo: frases como *“You are the person they are looking for”* ya no
      pasan como puesto; si el titular del CV también es genérico se usa el del
      perfil, y si no hay ninguno el archivo sale `Nombre_CV.pdf`.
- [x] 193 tests + 5 E2E pasan. Nombre verificado:
      `Ana_Perez_Analista_de_datos_con_foco_en_IA_CV.pdf`.
- [ ] Los archivos ya generados conservan su nombre viejo **en disco**; las
      descargas ya salen bien. Si querés, un backfill puede renombrarlos.

## “Mejorar sí, falsificar no” y ofertas en inglés (2026-11-13)

- [x] Principio #1 y §8/§12 de `PROJECT.md` actualizados; D-043 reemplaza
      parcialmente a D-007.
- [x] **Amarillo controlado:** `stretch` por bullet (`verb` | `number`).
      Redondeo de cifras hasta +10% (años nunca), declaración obligatoria,
      confirmación o vuelta a la versión fiel en la vista previa. Guardar queda
      bloqueado mientras haya ajustes sin confirmar.
- [x] **Rojo verificado:** verbos de responsabilidad mayor no respaldados y
      herramientas del perfil atribuidas a una experiencia donde no figuraban.
- [x] **Skills afines** (`adjacent.ts`, tabla curada) fuera de los bullets, con
      `basedOn` obligatorio del perfil. Se muestran en la vista previa y en el
      PDF como “Conocimientos afines / Related skills”.
- [x] **Match honesto:** se muestran match real y con afines; el tracker guarda
      el real.
- [x] **Fidelidad** en Ajustes: Potenciada (default) o Estricta.
- [x] **Ofertas en inglés:** detección de puesto/empresa en frases inglesas,
      aviso en la UI y test con `backend-en.md`; el CV, el titular, el cargo y
      la carta salen en el idioma de la oferta. **Verificado con generación
      real:** CV 43 s y carta 18 s válidos; la inyección siguió resistida.
- [x] **Tecnologías familiares** en el perfil (`familiarSkills`): cosas que la
      persona tocó pero no domina. Se pueden usar como `basedOn` de una skill
      afín, nunca como skill propia. Campo nuevo en el formulario con lista
      separada por comas.
- [x] 176 tests unitarios + 4 E2E pasan.

## Mejoras de uso diario: cancelar, export filtrado, backup, rango y formulario (2026-11-13)

- [x] **Cancelar y reintentar la generación.** `AbortController` en la
      petición de preview; botón "Cancelar" mientras genera y "Reintentar
      generación" en el error. La oferta se guarda en `localStorage`
      (`cv-tool:offer-draft`) y sobrevive a un recargado; se borra al guardar
      la postulación. El servidor sigue procesando si se corta la conexión
      (documentado en D-038).
- [x] **Exportar Excel respeta los filtros.** Nuevo `POST /api/export/xlsx`
      con los ids filtrados; botón "Exportar Excel (N)" deshabilitado si no
      hay filas. El `GET` sigue exportando todo.
- [x] **Copia de seguridad.** `GET /api/system` (rutas + versión) y
      `GET /api/backup` (SQLite consistente con `db.backup()`); sección
      "Datos y copia de seguridad" en Ajustes.
- [x] **Rango de fechas personalizado** en el tracker ("Personalizado" con
      desde/hasta). `isWithinDates` / `parseDateInput` / `endOfDateInput` en
      `src/shared/dates.ts`, con tests.
- [x] **Editor de perfil con formulario.** `src/web/components/ProfileForm.tsx`
      cubre todos los campos (links, experiencia con bullets, educación,
      skills, proyectos, certificaciones, idiomas), conserva ids y deja
      "JSON avanzado" como alternativa validada.
- [x] 152 tests + 4 E2E pasan (`typecheck` y `lint` limpios). El E2E cubre el
      formulario de perfil, el export filtrado, el rango personalizado y
      cancelar la generación conservando la oferta.

## Tracker: fecha de alta, filtro de fecha y enviados (2026-11-13)

- [x] Columna nueva **Alta** con la fecha de creación de cada postulación.
- [x] Filtro **Fecha de alta**: "Este mes" (default) / "Este año" / "Todo".
      Función pura `isWithinPeriod` / `startOfPeriod` en `src/shared/dates.ts`
      con tests (comparación por hora local; los tests evitan límites de
      medianoche porque el huso horario los vuelve ambiguos).
- [x] Contadores arriba de la tabla: **N postulaciones en la lista**
      (según filtros activos) y **M CVs enviados** (todas las postulaciones con
      fecha de envío, independiente del filtro de fecha).
- [x] 142 tests + 3 E2E pasan.

## Portapapeles con la carta (2026-11-13)

- [x] "Copiar al portapapeles" ahora copia **la carta** (no el CV): nuevo
      `exportLetterText` en `src/shared/cvText.ts`; botón renombrado a "Copiar la
      carta" con ícono de portapapeles. El CV queda solo con descarga PDF.
- [x] Íconos: CV y carta con ícono de descarga; el ícono de documento de la
      carta se eliminó (quedaba sin uso).
- [x] E2E verifica el contenido real del portapapeles (permisos de Chromium);
      2 tests unitarios nuevos de `exportLetterText` / `buildCvTextForMatch`.
- [x] 137 tests + 3 E2E pasan.

## Ajuste tras usar la app (2026-11-13)

- [x] Al guardar en el tracker ya no se repiten las opciones de descarga:
      el box de confirmación quedó solo con el número de postulación y
      "Ir al tracker". Las descargas están una sola vez, en la barra de acciones
      (y también en la fila del tracker).
- [x] E2E actualizado: descarga CV y carta **antes** de guardar y verifica
      que después de guardar no queden links de descarga duplicados.
- [x] 135 tests + 3 E2E pasan.

## Feedback visual al generar (2026-11-12, noche)

- [x] Mientras se genera el CV y la carta: spinner en el botón, barra de
      progreso indeterminada y texto de fase con segundos transcurridos ("Leyendo
      la oferta… → Adaptando el CV… → Redactando la carta… → Afinando los
      últimos detalles…"). Animación `cv-progress` en `src/web/styles.css`.
- [x] Botones de acción con íconos SVG inline (descarga, carta, portapapeles,
      guardar) y tooltip nativo (`title`) explicando qué hace cada uno.
- [x] Orden nuevo: Descargar CV · Descargar la carta · Copiar al portapapeles
      · Guardar en el tracker. Spinner también en las descargas de PDF y al
      guardar.
- [x] 135 tests + 3 E2E pasan.

## Descargas sin guardar y eliminar en tracker (2026-11-12, noche)

- [x] Cuatro acciones apenas se genera el CV: **Descargar CV**, **Copiar al
  portapapeles**, **Descargar la carta** y **Guardar en el tracker**. Las
      descargas usan el nuevo endpoint `POST /api/applications/render` que genera
      el PDF al momento sin guardar nada; el copiado usa texto plano del CV
      (`exportCvText` en `src/shared/cvText.ts`).
- [x] **Eliminar** por fila en el tracker, con confirmación en dos pasos:
      borra la fila, el historial de estados y los PDFs del disco.
- [x] `language.ts` movido a `src/shared/` (lo usa el cliente para el texto
      del portapapeles).
- [x] Tests: 7 nuevos de Vitest (render cv/carta/errores, delete fila +
      historial + archivos/404/id inválido) y 2 escenarios E2E nuevos (descarga
      antes de guardar; eliminar en tracker). 135 tests + 3 E2E pasan.

## Publicación y UX final (2026-11-12, tarde)

- [x] Botón **Guardar en el tracker** visible apenas se genera el CV (con
      descargas de PDFs y "Ir al tracker" después de guardar); se quitó la
      sección de guardado duplicada del final.
- [x] Nombres de archivo más limpios: "Desarrollador/a" → "Desarrollador"
      (los marcadores de género con barra no se convierten en guiones bajos),
      "CI/CD" se mantiene, y los cortes por largo respetan palabras completas.
- [x] Repositorio publicado: https://github.com/20Pep/cv-tool (rama `main`).
- [x] Revisión de seguridad del árbol y del historial completo: sin secretos,
      emails ni datos personales; `.gitignore` verificado sobre lo publicado.
- [x] 128 tests de Vitest + 2 E2E pasan.

## Mejoras de adaptación (2026-11-12, tarde)

- [x] **Nombre del PDF con el nombre completo**: antes tomaba solo primer
      nombre + primer apellido (`Pedro_Pariani`); ahora usa todas las partes
      (`Pedro_Espejo_Pariani_Puesto_Empresa.pdf`).
- [x] **Formato del archivo `Nombre_Rol_CV.pdf`**: sin nombre de empresa.
      La carta es `Nombre_Rol_Carta.pdf`. La empresa sigue en el tracker y en el
      PDF de la carta, solo sale del nombre de archivo.
- [x] **El puesto detectado se usa en el CV**: `detectOfferMeta` corre antes de
      generar y el puesto objetivo viaja al prompt como `headline` obligatorio.
- [x] **El CV fuente es guía, no lista cerrada** (prompt `cv.system.md`): se
      pide adaptar lo más pegado posible a la oferta sin inventar nada.
- [x] **Equivalencias de nombre entre skills** (`src/shared/skills.ts`): saber
      Git valida/nombra GitHub (y viceversa), K8s ↔ Kubernetes, Node ↔ Node.js,
      etc. Dos variantes de la misma base NO son equivalentes (GitLab ≠ GitHub) y
      productos distintos no se igualan (PostgreSQL ≠ MySQL). Vale tanto para la
      validación del CV contra el perfil como para el match de keywords de la
      oferta.
- [x] 125 tests de Vitest + 2 E2E pasan.

## Corrección del error de guardado (2026-11-12)

- [x] El error "La postulación no es válida…" ahora muestra el campo exacto que
      falla (`en tailoredCv.skills.3: …`).
- [x] `validate.ts` y `keywords.ts` se movieron a `src/shared/`: la UI valida con
      el mismo código que el servidor al hacer "Validar edición" (skills del perfil,
      `sourceBulletId`, cifras nuevas).
- [x] "Validar edición" recalcula keywords y match % en vivo con el mismo código
      del servidor; el badge de match se actualiza antes de guardar.
- [x] Detección de empresa y puesto mejorada para ofertas sin encabezados ni
      campos `**empresa:**`: extrae el puesto de frases como "en la búsqueda de
      un/a X…" y la empresa de "Desde X nos encontramos…", tolera saltos de línea
      dentro de la frase y limita el resultado a 60 caracteres.
- [x] Nuevo E2E (`tests/e2e/zz-application-flow.spec.ts`): reproduce el flujo
      completo (oferta pegada → vista previa con IA simulada → edición inválida
      rechazada en la UI con detalle → edición válida con match recalculado →
      guardado real → descarga de CV y carta en PDF). El resto del flujo corre de
      verdad contra el servidor.
- [x] `playwright.config.ts` con `workers: 1` para que el orden de los specs sea
      determinista.
- [x] 115 tests de Vitest + 2 E2E pasan.
- [x] Oferta ficticia nueva `fixtures/offers/analista-ia-es.md` con el mismo
      estilo (introducción larga, sin campos explícitos).

## Paso 0 — Prototipo de prompts y spike de OpenCode

**Estado:** completado con observaciones (2026-11-10).

- [x] Bootstrap mínimo: `package.json`, `tsconfig.json`, `biome.json`,
      Vitest, `docs/`, `.gitignore`.
- [x] Fixtures ficticios: perfil, ofertas en español e inglés, oferta con
      prompt injection.
- [x] Prompts en `prompts/cv.system.md` y `prompts/letter.system.md`.
- [x] Adaptador mínimo de OpenCode (`src/server/providers/`), con
      `generate/text`, detección de servidor, modelos y errores.
- [x] Extracción y validación de JSON (`json.ts`, Zod).
- [x] Validación anti-invención (`validate.ts`) con tests.
- [x] Corrida en español: CV y carta válidos; inyección resistida.
- [x] Corrida en inglés: CV y carta válidos; inyección resistida.
- [x] Resultados y decisiones en `docs/decisions.md`.

**Criterios de “Listo cuando” de PROJECT.md §14.0:**

- [x] (a) Hablar con `opencode serve` / servicio local de OpenCode.
- [x] (b) Correr sin tools: se usa `generate/text`, sin sesión ni agente.
- [x] (c) Obtener JSON utilizable y validarlo con Zod.
- [x] (d) CV y carta de ejemplo con calidad aceptable (español e inglés).

**Observaciones que no bloquean el Paso 1:**

- La latencia varía entre 15 y 116 s. Medir concurrencia y decidir si la vista
  previa necesita job + polling.
- El modelo `deepseek-v4.1-flash` con `variant: low` es el default; comparar
  con otros modelos de Go en el Paso 0/2.
- En ofertas en inglés, `headline`, `role` y algunas skills siguen en español:
  resolver en la plantilla o ampliar el esquema.
- `keywordsMissing` del modelo es ruidoso; se reemplaza por `keywords.ts` en el
  Paso 4/5.
- La validación no detecta afirmaciones inventadas sin cifras. Ver D-007.

**Cómo reproducir el prototipo:**

```powershell
npm run prototype
$env:CVTOOL_OFFER='fixtures/offers/data-analyst-en.md'
$env:CVTOOL_RUN_NAME='data-analyst-en'
npm run prototype
```

Las salidas quedan en `outputs/prototype/<nombre>/` y están en `.gitignore`.
Variables opcionales: `CVTOOL_PROVIDER`, `CVTOOL_MODEL`, `CVTOOL_VARIANT`,
`CVTOOL_OPENCODE_URL`, `OPENCODE_SERVER_PASSWORD`.

**Próximo paso:** Paso 1 — base del proyecto.

## Paso 1 — Base del proyecto

**Estado:** completado (2026-11-11).

- [x] Servidor Fastify en `127.0.0.1` con `@fastify/cookie` y
      `@fastify/static`.
- [x] Frontend React 19 + Vite 8 + Tailwind 4, servido por Vite en desarrollo
      y por Fastify en producción.
- [x] `security.ts`: Host/Origin, token de lanzamiento de un solo uso, cookie
      `HttpOnly; SameSite=Strict`, CSP y cabeceras.
- [x] SQLite con `better-sqlite3`, WAL, `foreign_keys`, `busy_timeout` y
      runner de migraciones.
- [x] Migración `001_init.sql` con las tablas del modelo de datos.
- [x] `bin/cv-tool.js` y `scripts/dev.ts`.
- [x] `npm run dev` y `npm start` verificados.
- [x] `better-sqlite3` verificado en Node 24 (13.1.1, SQLite 3.54.1, sin compilador).
- [x] `@react-pdf/renderer` + `unpdf` verificados con un PDF generado y texto
      extraído.
- [x] Tests de seguridad, base de datos y PDF: 28 tests pasan.

**Cómo probar:**

```powershell
npm run dev      # Fastify + Vite, abre el navegador
npm run build    # frontend + servidor compilado
npm start        # ejecuta dist/server + dist/web
```

En desarrollo los datos van a `./data`. En producción van a la carpeta de
datos del sistema (`env-paths`). Se puede forzar otra ubicación con
`CVTOOL_DATA_DIR`.

Variables útiles: `CVTOOL_PORT` (default 3000), `CVTOOL_VITE_PORT` (default
5173), `CVTOOL_NO_OPEN=1` para no abrir el navegador.

**Observaciones:**

- El token de lanzamiento es de un solo uso. Si se abre dos veces la misma URL,
  la segunda falla; hay que reiniciar cv-tool.
- La cookie no usa `Secure` porque la app habla HTTP en loopback.
- En producción la app usa un puerto fijo; si está ocupado, muestra un error
  claro y sugiere `CVTOOL_PORT`.
- `npm start` requiere `npm run build` antes.
- shadcn/ui todavía no está instalado; la UI inicial usa Tailwind directo.
  Se incorpora cuando haya componentes que lo justifiquen.

## Paso 2 — Proveedores + Ajustes

**Estado:** completado (2026-11-12).

- [x] `ProviderService`: detección de OpenCode, listado de modelos, orden con
      OpenCode Go primero y prueba de conexión.
- [x] `settings.ts`: selección persistida en SQLite bajo la clave `llm`, con
      validación Zod y default `opencode-go/deepseek-v4.1-flash` (`low`).
- [x] `GET /api/providers`, `GET/PUT /api/settings`,
      `POST /api/providers/test`.
- [x] Pantalla `/ajustes` con estado de OpenCode, selector de modelo y
      variante, “Probar conexión” y “Guardar ajustes”.
- [x] Navegación con `react-router`: Inicio y Ajustes.
- [x] Tests con proveedor falso: 43 tests pasan.
- [x] Prueba real contra OpenCode Go: 103 modelos, conexión `ok` en 1,8 s.
- [x] La selección sobrevive a un reinicio del servidor.

**Cómo probar:**

```powershell
npm run dev
```

Abrí **Ajustes**, elegí un modelo de OpenCode Go y usá **Probar conexión**.
Después **Guardar ajustes** y reiniciá la app: la selección debe seguir ahí.

**Observaciones:**

- La lista incluye modelos de todos los proveedores que OpenCode conoce.
  “Probar conexión” es la verificación real; un modelo de Google con
  credenciales vencidas va a fallar ahí.
- shadcn/ui sigue sin instalarse; Ajustes usa Tailwind directo. Se incorpora en
  el Paso 3, cuando aparezcan formularios grandes.
- “Probar conexión” hace una llamada real de pocos tokens y puede tardar.

**Próximo paso:** Paso 3 — ingesta de documentos y perfil maestro.

## Paso 3 — Ingesta y perfil maestro

**Estado:** completado (2026-11-12).

- [x] Subida multipart de PDF, DOCX, TXT y MD, con límite de 10 MB, validación
      por extensión y firma, nombres sanitizados y almacenamiento con UUID.
- [x] Extracción de texto con `unpdf` (PDF), `mammoth` (DOCX) y UTF-8
      (TXT/MD). Límite de 40 páginas y 200.000 caracteres.
- [x] `GET/POST/DELETE /api/documents`.
- [x] `prompts/profile.system.md`.
- [x] `buildProfile.ts`: prompt, validación Zod, hasta 2 intentos, ids
      normalizados, procesamiento por documento y fusión si el texto total
      supera 120.000 caracteres.
- [x] `GET/PUT /api/profile` y `POST /api/profile/generate`.
- [x] Persistencia en la tabla `profile`, con versión y fecha de actualización.
- [x] Pantalla `/perfil`: documentos, subida, borrado, generación con IA y
      editor JSON validado.
- [x] 68 tests pasan. Se agregó un DOCX ficticio para probar `mammoth`.
- [x] Prueba real: CV ficticio subido, perfil generado con OpenCode Go,
      guardado como versión 1 y recuperado después de reiniciar.
- [x] `/perfil` servido por Fastify: 200.

**Cómo probar:**

```powershell
npm run dev
```

1. Abrí **Perfil**.
2. Subí `fixtures/documents/ana-perez-cv.txt` o un CV propio.
3. Usá **Generar perfil con IA**.
4. Revisá el JSON, corregí lo que haga falta y **Guardar perfil**.

**Observaciones:**

- El editor del perfil es JSON por ahora, para no perder campos. El formulario
  amigable y la vista previa completa llegan en el Paso 5.
- Los PDFs escaneados sin texto seleccionable se rechazan con un mensaje claro;
  no hay OCR.
- La extracción está probada con PDF generado, TXT, DOCX ficticio y MD. Falta
  probar con una variedad de CVs reales.
- La fusión por documento prioriza los CV y los documentos más recientes, y
  deduplica experiencias, bullets, skills, educación, proyectos,
  certificaciones e idiomas. Los conflictos no se marcan todavía para revisión.
- El perfil generado no se guarda hasta que la persona confirma.

**Próximo paso:** Paso 4 — keywords y match % por código.

## Paso 4 — Keywords por código

**Estado:** completado (2026-11-12).

- [x] `keywords.ts` con normalización sin acentos, tokenización, stopwords en
      español e inglés y n-gramas de 1 a 3 palabras.
- [x] Priorización de términos técnicos, frases repetidas y líneas de
      requisitos/responsabilidades.
- [x] Filtro de relleno genérico, empresas, ubicaciones y encabezados.
- [x] `matchKeywords` y `analyzeOffer`: cubiertas, faltantes y match %.
- [x] Cinco ofertas de prueba en español e inglés: analista de datos ES/EN,
      frontend ES, backend EN y marketing ES.
- [x] Tests de keywords y match: 9 tests nuevos.

**Observaciones:**

- No hay stemming ni lematización: “gestioné” y “gestión” no se unifican. La
  comparación es por token/frase normalizada.
- No hay sinónimos ni traducción entre idiomas. El CV final debe estar en el
  idioma de la oferta para que el match sea justo.
- El match % se devuelve en escala 0–100.
- Las keywords del modelo (`keywordsUsed`/`keywordsMissing`) se van a
  reemplazar por las calculadas en código en el Paso 5.

## Paso 5 — Generación de CV y carta

**Estado:** completado (2026-11-12).

- [x] `tailor.ts`: genera CV y carta con los prompts, valida con Zod y
      `validate.ts`, y reintenta hasta dos veces con el error concreto.
- [x] `TailoredCV` acepta `headline` y `role` opcionales para traducir el
      titular y el cargo al idioma de la oferta.
- [x] Las keywords y el match % se calculan por código y reemplazan las que
      devuelve el modelo.
- [x] `POST /api/applications/preview` con detección simple de empresa/puesto.
- [x] Pantalla `/postulaciones/nueva`: oferta, borrador de carta, empresa,
      puesto, URL, vista previa, keywords, match % y edición JSON validada.
- [x] Tests con proveedor falso: generación, reintentos, errores y API.
- [x] Prueba real con OpenCode Go: oferta ES con **69% de match**, 9 keywords
      cubiertas y 4 faltantes.
- [x] Oferta con prompt injection: no agregó Kubernetes/Rust, no inventó 7 años
      y no escribió archivos; `/postulaciones/nueva` responde 200.

**Observaciones:**

- El CV y la carta se generan en llamadas secuenciales; la latencia puede ser
  de uno a varios minutos.
- La edición de la vista previa es JSON y todavía no guarda la postulación ni
  recalcula el match después de editar. Eso llega en el Paso 6.
- `headline` y `role` se traducen, pero las skills se mantienen como están en
  el perfil. En ofertas en inglés puede quedar alguna skill en español.
- La empresa y el puesto se sugieren con heurísticas a partir del texto; la
  persona los confirma.
- No se ejecuta nada del texto de la oferta: el adaptador usa `generate/text`
  sin herramientas.

## Paso 6 — Plantilla ATS, PDFs y archivos

**Estado:** completado (2026-11-12).

- [x] `CvDocument.tsx` en una columna, sin tablas ni imágenes, con secciones
      localizadas según el idioma de la oferta.
- [x] `LetterDocument.tsx` con encabezado, fecha, asunto, saludo, párrafos y
      cierre.
- [x] `filename.ts` con formato
      `Nombre_Apellido_Puesto_Empresa[_Carta].pdf`, sin acentos, máximo 100
      caracteres y resolución de colisiones.
- [x] `renderApplicationPdfs` escribe ambos PDFs en `outputs/`.
- [x] `POST /api/applications` valida, recalcula keywords/match, renderiza los
      PDFs y guarda la postulación como `draft` con historial.
- [x] `GET /api/applications/:id/files/cv|letter` descarga los PDFs.
- [x] Botón **Guardar y generar PDFs** en la vista previa, con descargas.
- [x] Tests de nombre, plantillas, extracción de texto y creación/descarga:
      100 tests pasan.
- [x] Prueba real: postulación #1 creada, match 69%, PDFs de 3,5 KB y 3,3 KB,
      texto extraído con nombre, skills y bullets.

**Observaciones:**

- La plantilla usa Helvetica y no incrusta fuentes externas.
- La carta agrega la fecha actual; el CV no incluye foto ni íconos.
- Los PDFs se guardan con el nombre final en `outputs/` y las rutas relativas
  en SQLite.
- Las skills siguen sin traducirse; en ofertas en inglés puede quedar alguna
  en español.
- No hay validación de “una página” para CVs largos.

## Paso 7 — Tracker

**Estado:** completado (2026-11-12).

- [x] `GET /api/applications` con filtros por estado y texto.
- [x] `GET /api/applications/:id` con oferta original e historial.
- [x] `PATCH /api/applications/:id` para estado, notas, URL, empresa y puesto.
- [x] Cambio de estado con historial y `sent_at` automático al pasar a `sent`.
- [x] Pantalla `/tracker` con tabla TanStack, filtros, cambio de estado,
      detalle, notas, descargas y exportación.
- [x] Días transcurridos desde el envío (o desde la creación si es borrador).
- [x] `GET /api/export/xlsx` con `exceljs`.
- [x] 109 tests pasan.
- [x] Prueba real: ciclo `draft → sent → interview → offer`, historial de 4
      entradas, filtro por estado y Excel de 6,9 KB; `/tracker` responde 200.

**Observaciones:**

- No hay reglas de transición: se permite cualquier estado, incluido volver
  atrás.
- `sent_at` se setea la primera vez que la postulación pasa a `sent` y no se
  limpia.
- Los filtros se resuelven en la API y también en el cliente para la búsqueda
  inmediata.
- No hay paginación; el tracker está pensado para uso personal.
- `exceljs` trae dependencias transitivas antiguas con avisos de npm audit, pero
  está dentro del stack aprobado. No afecta la ejecución local.

## Paso 8 — Pulido y publicación

**Estado:** completado (2026-11-12).

- [x] `README.md` con instalación, configuración de OpenCode, uso, privacidad,
      seguridad, comandos, problemas comunes y límites.
- [x] `LICENSE` MIT.
- [x] `package.json` versión `0.1.0`, sin `private`, con `files`, `prepack`,
      `check` y `test:e2e`.
- [x] `npm pack` genera un tarball de 195 KB con 77 archivos: `bin`, `dist`,
      `migrations`, `prompts`, README y LICENSE.
- [x] Instalación desde el tarball en una carpeta limpia: 355 paquetes, app
      arranca, `/api/health` OK, `/` 200 y proveedor disponible.
- [x] Playwright instalado como dev dependency y Chromium descargado.
- [x] Test E2E de UI: inicio, Ajustes, Perfil, subida de un TXT y Tracker.
- [x] Prueba con un CV real: 2.349 caracteres extraídos y perfil válido
      generado con OpenCode Go. No se registró ni commiteó el contenido.
- [x] `npm run check` y `npm run test:e2e` pasan (111 tests de Vitest + 1 E2E).

**Observaciones:**

- El paquete **no está publicado en npm**. `npx cv-tool` desde el registro
  queda pendiente de `npm publish` y de confirmar la disponibilidad del nombre.
- `npm audit` reporta 2 vulnerabilidades moderadas en dependencias transitivas
  de `exceljs`. No se aplicó `audit fix --force` para no romper el stack.
- No se probó la instalación en macOS/Linux; `better-sqlite3` usa binarios
  precompilados y conviene una matriz antes de anunciar soporte universal.
- El README advierte que la inferencia con OpenCode Go no es local.
- La prueba E2E no genera contenido con IA; cubre navegación y subida. Las
  pruebas reales de generación se hicieron por API.

## Mejoras de UX posteriores (2026-11-12)

- [x] Inicio guiado por estado:
  - sin OpenCode disponible → **Conectar mi IA**;
  - sin perfil → **Cargar mi perfil**;
  - con perfil → inicio directo en la caja **Adaptar para la oferta**, sin click extra.
- [x] Nueva postulación con **una sola caja de texto** para oferta y contexto.
      Empresa y puesto se detectan del texto; no se exigen campos aparte.
- [x] Se quitó el borrador de carta de la pantalla de nueva postulación.
- [x] El perfil acepta un **esquema de carta** opcional que se usa como guía de
      estructura y tono.
- [x] Ícono de **modo oscuro/claro** en el extremo del encabezado, con
      preferencia persistida.
- [x] Tests: 111 unitarios/integración y E2E actualizado con el flujo de inicio
      y el cambio de tema.

## Estado del MVP

Los pasos 0 a 8 están completados. El flujo principal quedó verificado por
partes:

1. OpenCode Go conectado y modelos listados.
2. Perfil generado desde un CV real y persistido.
3. CV y carta generados y validados.
4. PDFs generados, descargados y con texto extraíble.
5. Postulación guardada, estados e historial, Excel exportado.
6. Paquete instalable desde tarball.

Pendiente antes de un lanzamiento público:

- Publicar en npm y probar `npx cv-tool` desde el registro.
- Revisar `npm audit` y dependencias transitivas de `exceljs`.
- Probar instalación en macOS y Linux.
- Definir política para afirmaciones sin cifras en resumen/carta.
- Mejorar el editor JSON a formulario y traducir skills en ofertas en inglés.
- Verificar concurrencia y una instancia dedicada de OpenCode.
