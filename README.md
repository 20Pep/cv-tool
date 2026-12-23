# cv-tool

Herramienta **local-first** para adaptar tu CV y tu carta de presentación a cada
oferta de trabajo, generar PDFs compatibles con filtros ATS y llevar el
seguimiento de tus postulaciones.

- En la app podés **buscar ofertas** en Computrabajo, LinkedIn e Indeed desde
  la pantalla **Ofertas** y revisar un listado con link directo ordenado por
  afinidad con tu perfil. Opcionalmente podés iniciar sesión a mano en un
  Chrome dedicado de cv-tool (pensado para una cuenta secundaria) y usar esa
  sesión en la búsqueda. Vos decidís qué descartar y qué adaptar; la app nunca
  postula por vos ni te pide la contraseña.
- Tus datos viven en tu computadora.
- La IA que elijas recibe solo el contenido que le mandás para generar el perfil,
  el CV o la carta.
- Sin cuentas, sin nube, sin telemetría.
- Inicio guiado: primero conectás tu IA, después cargás tu perfil una vez y al
  final adaptás cada oferta.
- Una sola caja para pegar la oferta y todo el contexto; la empresa y el puesto
  se detectan del texto.
- Modo claro y oscuro.

## Requisitos

- **Node.js 24 o superior**.
- **OpenCode** instalado y con un proveedor de IA configurado (por ejemplo,
  OpenCode Go).
- Un navegador moderno (para usar la app).
- **Google Chrome, Chromium o Edge** instalado (para la búsqueda automática de
  ofertas). En Linux, Indeed necesita una sesión gráfica; si un portal bloquea la
  consulta, la app muestra el error y un link de búsqueda manual.

## Instalación rápida

Cuando el paquete esté publicado en npm:

```bash
npx cv-tool
```

Eso inicia el servidor local, abre el navegador y te deja la app en
`http://127.0.0.1:3000`.

### Desde el código fuente

```bash
npm install
npm run dev
```

`npm run dev` levanta Fastify y Vite, y abre el navegador. Para ejecutar la
versión compilada:

```bash
npm run build
npm start
```

## Configurar OpenCode

1. Instalá OpenCode y configurá tu proveedor. Si usás **OpenCode Go**, verificá
   que tu suscripción esté activa.
2. Comprobá que OpenCode responde:

   ```bash
   opencode models
   opencode service status
   ```

3. Abrí **Ajustes** en cv-tool, elegí un modelo de OpenCode Go y usá
   **Probar conexión**.
4. Guardá los ajustes.

cv-tool no guarda API keys. Las credenciales las administra OpenCode. El
adaptador descubre el servicio local en este orden:

1. `CVTOOL_OPENCODE_URL` (o `OPENCODE_SERVER_URL`) +
   `OPENCODE_SERVER_PASSWORD`.
2. `~/.local/state/opencode/service.json` (OpenCode 2.6+; o
   `$XDG_STATE_HOME/opencode/service.json`).
3. `~/.config/opencode/service.json` (versiones anteriores; o
   `$XDG_CONFIG_HOME/opencode/service.json`).
4. `http://127.0.0.1:4096`.

## Primer uso

1. **Inicio**: seguí los tres pasos. Si todavía no conectaste una IA, el botón
   principal te lleva a **Ajustes**. Si no hay perfil, te lleva a **Perfil**.
   Cuando todo está listo, el inicio es directamente la caja para pegar la
   oferta: no hay un click extra.
2. **Perfil**: subí tu CV (PDF, DOCX, TXT o MD), generá el perfil con IA,
   revisalo y guardalo. Podés agregar un **esquema de carta** opcional.
3. **Ofertas**: elegí texto de búsqueda, palabras clave (por ejemplo
   Programador, JR, Semi senior), ubicación (CABA y GBA por defecto), modalidad y
   portales. La búsqueda corre sola al iniciar si pasaron 24 h o con **Buscar
   ofertas ahora**; podés descartar, ver la descripción o **Adaptar CV** (te
   lleva a Nueva con la oferta precargada). En LinkedIn conviene consultar como
   visitante (con sesión LinkedIn muestra muchos menos resultados); la sesión
   iniciada a mano en **Sesión en LinkedIn e Indeed** queda como respaldo si el
   portal bloquea la consulta y es la que usa Indeed. Para iniciar sesión elegí
   el perfil de Chrome (dedicado de cv-tool o tu Chrome personal), abrí la
   ventana, iniciá sesión a mano y cerrala. Con tu Chrome personal tenés que
   cerrar Chrome por completo antes de iniciar sesión o buscar; la sesión queda
   guardada localmente. En la lista podés filtrar por portal con checkboxes y
   usar **Agregar al tracker** para guardar una oferta como borrador sin generar
   CV.
4. **Nueva**: pegá la oferta completa y todo el contexto en una sola caja.
   cv-tool detecta empresa y puesto del texto, genera la vista previa y guarda
   la postulación como borrador en el tracker. Cuando envíes el CV, tocá
   **Ya tiré el CV** para que cuente como enviada.
5. **Tracker**: seguí los estados e historial, mirá los CVs enviados y exportá
   el historial a Excel.
6. **Ajustes**: cambiá el modelo o volvé a probar la conexión cuando quieras.

La app siempre te deja revisar antes de guardar. Ninguna postulación se marca
como enviada automáticamente.

## Qué genera

- CV adaptado en PDF, una columna, sin tablas ni imágenes, con texto
  seleccionable.
- Carta de presentación **opcional** en PDF, a partir de tu perfil y de la
  oferta (o de tu borrador). Si no la necesitás, se genera solo el CV.
- Podés darle **indicaciones a la IA** (opcional): un título, una tecnología,
  un énfasis o cualquier ajuste. Solo puede usar datos de tu perfil.
- Archivos con nombre `Nombre_Apellido_Puesto_CV.pdf` y
  `..._Carta.pdf`.
- Keywords cubiertas y faltantes, y un **match %** calculado por código, no por
  la IA.
- Una fila en el tracker con estado, historial, días transcurridos, notas y
  enlaces a los PDFs.

## Usar la interfaz desplegada (Vercel/Netlify)

La app también funciona con el **frontend en un dominio público** y el backend
en tu computadora. La web no guarda tus datos: pide todo a tu cv-tool local con
un token.

1. Desplegá el repo (incluye `vercel.json`; en Netlify usá `dist/web` como
   directorio de publicación).
2. En tu computadora, iniciá cv-tool permitiendo ese dominio:

   ```bash
   # macOS / Linux
   CVTOOL_ALLOWED_ORIGINS=https://tu-app.vercel.app npm start

   # Windows (PowerShell)
   $env:CVTOOL_ALLOWED_ORIGINS="https://tu-app.vercel.app"; npm start
   ```

3. La terminal imprime el **token de conexión** (también aparece en
   **Ajustes → Conexión con la web pública**).
4. Abrí el sitio desplegado, cargá el token y presioná **Conectar**.

Reglas del modo remoto:

- El servidor sigue escuchando solo en `127.0.0.1`; no se abre a Internet.
- Solo se aceptan los orígenes exactos de `CVTOOL_ALLOWED_ORIGINS`. Nunca uses
  `*`.
- El token se guarda en `data/pair-token` y sobrevive a los reinicios. Podés
  fijarlo con `CVTOOL_PAIR_TOKEN` (mínimo 32 caracteres).
- Si cambiás el puerto con `CVTOOL_PORT`, ajustá también la URL del servidor en
  la pantalla de conexión.
- El navegador exige que el sitio sea HTTPS y que cv-tool responda CORS. Si la
  página dice que no encuentra el servidor, revisá que cv-tool esté corriendo y
  que el origen esté permitido.

## Privacidad

- Los datos, la base SQLite, los uploads y los PDFs quedan en tu máquina.
- En desarrollo se usa `./data`. En producción, la carpeta de datos del sistema
  (`env-paths`). Podés forzar otra ubicación con `CVTOOL_DATA_DIR`.
- Si usás OpenCode Go, el contenido del CV y de la oferta se envía al servicio
  de inferencia de OpenCode. **Local-first aplica al almacenamiento, no
  necesariamente a la inferencia.**
- No hay telemetría ni llamadas de red propias más allá de OpenCode y de los
  portales que consulta la búsqueda de ofertas (Computrabajo, LinkedIn, Indeed).
  A esos portales solo se envían los criterios de búsqueda; nunca tu perfil ni tu
  CV.
- La búsqueda no intenta resolver captchas. Por defecto consulta como visitante.
  Si iniciás sesión manualmente en LinkedIn/Indeed, las cookies quedan en un
  perfil de Chrome dedicado bajo `data/browser-profiles/<portal>` (permisos
  privados), o en tu perfil personal de Chrome si elegís esa opción (D-051;
  requiere cerrar Chrome y mezcla tu sesión personal con la automatización).
  cv-tool nunca ve ni guarda tu contraseña y no loguea cookies. No compartas ni
  subas la carpeta `data/` ni tu perfil de Chrome a ningún lado.
- Los logs no incluyen contenido de CVs, ofertas ni tokens.

## Seguridad

- El servidor escucha solo en `127.0.0.1`.
- Valida `Host` y `Origin`, exige una cookie de sesión y usa un token de
  lanzamiento de un solo uso.
- El frontend público se autentica con un bearer token de 32 bytes, solo desde
  los orígenes declarados en `CVTOOL_ALLOWED_ORIGINS`, con preflight CORS y
  `Access-Control-Allow-Private-Network`.
- El texto de la oferta se trata como contenido no confiable y va delimitado en
  el prompt.
- El MVP usa `generate/text` de OpenCode: no hay sesión de agente ni ejecución
  de herramientas.
- Toda salida de la IA pasa por Zod y por las reglas anti-invención (tres
  niveles: reescritura libre, ajustes marcados para confirmar y datos rojos que
  el código rechaza) antes de mostrarse o guardarse.
- Los nombres de archivo se sanitizan y las descargas se resuelven dentro de
  `outputs/`.

## Comandos

| Comando             | Qué hace                          |
| ------------------- | --------------------------------- |
| `npm run dev`       | Fastify + Vite en modo desarrollo |
| `npm run build`     | Compila el frontend y el servidor |
| `npm start`         | Ejecuta lo compilado              |
| `npm test`          | Tests unitarios y de integración  |
| `npm run test:e2e`  | Compila y corre Playwright        |
| `npm run lint`      | Biome                             |
| `npm run typecheck` | TypeScript estricto               |
| `npm run prototype` | Spike de prompts contra OpenCode  |
| `npm run check`     | typecheck + lint + test           |

Variables útiles:

- `CVTOOL_PORT` (default 3000)
- `CVTOOL_VITE_PORT` (default 5173)
- `CVTOOL_DATA_DIR`
- `CVTOOL_NO_OPEN=1` para no abrir el navegador
- `CVTOOL_NO_AUTO_SEARCH=1` para desactivar la búsqueda diaria automática de ofertas
- `CVTOOL_OPENCODE_URL`, `OPENCODE_SERVER_PASSWORD`
- `CVTOOL_BROWSER_CHANNEL` (`chrome`, `msedge`, `chromium`) o `CVTOOL_BROWSER_PATH` para elegir el navegador de la búsqueda de ofertas
- `CVTOOL_CHROME_PROFILE_DIR` para forzar la carpeta del perfil de Chrome personal
- `CVTOOL_ALLOWED_ORIGINS` (orígenes del frontend público, separados por coma)
- `CVTOOL_PAIR_TOKEN` (fuerza el token de vinculación; mínimo 32 caracteres)

## Problemas comunes

**“OpenCode no está disponible”.**
Abrí OpenCode y comprobá `opencode service status`. En Ajustes usá
**Actualizar** o **Probar conexión**.

**“Sesión no válida”.**
Volvé a ejecutar `cv-tool` y usá la URL que abre automáticamente. El token de
lanzamiento es de un solo uso.

**El puerto está ocupado.**
Cerrá la otra instancia o ejecutá con `CVTOOL_PORT=3001`.

**Un PDF no tiene texto.**
Los PDFs escaneados sin texto seleccionable no se pueden leer (no hay OCR).
Probá con una versión exportada desde tu editor.

**El modelo tarda o falla.**
Probá otro modelo en Ajustes. Los modelos gratuitos pueden tener límites de
uso. La generación puede tardar uno o dos minutos.

**`npm start` no arranca.**
Ejecutá `npm run build` antes.

## Límites actuales

- El editor amigable del perfil cubre todos los campos; el modo JSON avanzado
  queda para ediciones masivas.
- Las skills del CV no se traducen entre idiomas (solo el titular y el cargo).
- Los ajustes amarillos (redondeo de cifras, un escalón de verbo y skills
  afines) requieren tu confirmación antes de guardar; el modo Estricta los
  desactiva.
- No hay OCR para PDFs escaneados.
- La búsqueda de ofertas depende de HTML público de Computrabajo, LinkedIn e
  Indeed y puede romperse o ser bloqueada por esos portales (429/403/captcha).
  No postula automáticamente; en esos casos queda el link de búsqueda manual.
  Usar una cuenta en la búsqueda puede hacer que el portal la restrinja (incluso
  si es secundaria); no hay evasión de captchas ni proxies.
- No hay botón para borrar la sesión guardada de un portal: se puede eliminar la
  carpeta de datos `browser-profiles/<portal>` con cv-tool cerrado.
- No hay autenticación de usuarios, nube ni sincronización.
- El tracker no tiene paginación; está pensado para uso personal.

## Desarrollo

```bash
npm install
npm run dev
npm test
npm run test:e2e
```

Los `fixtures/` son **ficticios**. No uses datos reales de personas en tests ni
en commits.

Estructura principal:

```
src/server/     Fastify, SQLite, proveedores, ingesta, generación, render
src/web/        React + Vite + Tailwind
src/shared/     Esquemas Zod y tipos compartidos
migrations/     Migraciones SQL numeradas
prompts/        Prompts versionados
fixtures/       Datos ficticios de prueba
docs/           Progreso y decisiones
```

## Licencia

MIT. Ver `LICENSE`.
