# Corazón de Coco — guía para trabajar en este repo

Sitio de una repostería de Cosamaloapan, Veracruz (www.corazondcoco.com), en Vercel. Es estático: lo genera
`scripts/build.mjs` desde Supabase. Incluye un panel de administración en `/admin` para la dueña, pensado para iPhone.
Todo el contenido y los mensajes están en español (México).

## Mapa del repo

```text
src/pages/        contenido de cada página (plantillas {{var}}, {{{html}}}, {{> parcial}})
src/partials/     head, topbar, header, footer, dock, drawer…
src/css/          estilos del sitio (se concatenan, purgan y minifican)
src/js/           JS del sitio; src/js/comun/ = módulos compartidos build ↔ navegador (sitio.mjs, fechas.mjs…)
src/admin/        panel: app.js (rutas en el #), pantallas/, lib/ (sb, ui, fotos, ordenar, publicar, borradores)
scripts/          build.mjs, dev.mjs, serve.mjs, check-links.mjs, check-vercel.mjs, supabase.mjs, crear-admin.mjs…
scripts/lib/      datos.mjs (lee Supabase), contenido.mjs, imagenes.mjs, iconos.mjs, panel.mjs, entorno.mjs
api/              funciones de Vercel: publicar, keepalive, respaldo, chat (_lib/ = compartido, no son rutas)
supabase/         migrations/ (SQL versionado), templates/ (correos de Auth)
tests/            *.test.mjs (node:test contra Supabase dev) y e2e/ (Playwright a 390 px)
vercel.mjs        configuración de Vercel (reemplaza a vercel.json; agrega redirecciones de Supabase)
docs/guia/        capturas de GUIA_PANEL.md (guía para la dueña)
```

## Comandos

| Comando | Para qué |
|---|---|
| `npm run dev` | Build rápido + servidor en http://localhost:3000 (si está ocupado, 3001…); recompila al guardar; ejecuta `/api/*` contra Supabase dev |
| `npm run build` | `check:vercel` → build de producción en `dist/` → revisión de enlaces (falla con 404 o redirecciones) |
| `npm run preview` | Sirve `dist/` en http://localhost:4173 |
| `npm run check:vercel` | Ejecuta `vercel.mjs` como Vercel (esbuild, proceso hijo, 10 s) y lo valida contra el esquema oficial |
| `npm run check:links` | Solo la revisión de enlaces de `dist/` |
| `npm run test:db` | RLS, Storage y funciones `/api` contra **dev** (node:test) |
| `npm run test:e2e [-- filtro]` | Navegador a 390 px (sitio + panel) contra el `dist/` de dev; antes `npm run build` |
| `node scripts/supabase.mjs dev db push --yes` | Aplica migraciones a dev |
| `node scripts/supabase.mjs prod db push --yes --confirmar-produccion` | Aplica migraciones a producción (después de dev) |
| `node scripts/crear-admin.mjs dev --prueba` | Cuenta de prueba en dev (`TEST_ADMIN_*`) |
| `node scripts/verificar-redirecciones.mjs <url> [--prod]` | Comprueba 308/307 reales en un despliegue (solo GET) |
| `node scripts/capturas-guia.mjs` | Regenera las capturas de la guía con datos de ejemplo en dev |

En local, el build usa Supabase **dev**; en Vercel, las variables del entorno (producción).

## Reglas fijas

- **No cambiar el diseño del sitio público sin aprobación.** Antes de terminar, comparar capturas con las de antes.
- **Production nunca usa dev:** en Vercel el build lee solo `SUPABASE_URL`/`SUPABASE_PUBLISHABLE_KEY` del entorno del
  despliegue (nunca `*_DEV_*`) y se detiene si Production no apunta al proyecto de producción (`SUPABASE_REF`).
- **Pruebas y datos de prueba solo en dev.** Producción solo se toca con `--confirmar-produccion` y nunca para probar.
  Migraciones: primero dev (con pruebas), luego producción.
- **Secretos:** el repo es público. Nunca imprimir, registrar ni commitear claves, tokens ni correos reales
  (`.env` está en `.gitignore`; las herramientas los leen con `scripts/lib/entorno.mjs`). Lo privado del equipo va en
  `CLAUDE.local.md` (ignorado por git).
- **Git:** una rama por fase (desde `main`), commits por tema en español, **sin push ni merge sin permiso**.
- **Por bloques:** al terminar cada bloque grande, parar con un resumen corto (hecho / pendiente / qué se necesita).
- **Auditorías:** Lighthouse con `--runs=1` y solo en las páginas afectadas.
- **Ahorro de tokens:** sin capturas ni Lighthouse salvo que se pidan; pruebas solo de lo que cambió y suite completa
  una vez al final; resúmenes cortos.
- **Si una herramienta falla dos veces, avisar** en vez de seguir intentando.
- **GA4 bloqueado en pruebas:** abortar `google-analytics.com`, `analytics.google.com`, `google.com/(g|ccm)/collect`
  y `googletagmanager.com/(g|td)/` en Playwright y Lighthouse (una vez se colaron visitas reales).

## Particularidades del entorno

- Windows + Git Bash: usar `MSYS_NO_PATHCONV=1` al pasar rutas como `/disenar` a scripts (si no, se convierten en
  `C:/Program Files/Git/...`). El `.env` se lee desde la carpeta del proyecto: correr los scripts desde la raíz.
- El repo está en OneDrive: bloquea borrados en `.git` (avisos `failed to delete .git/worktrees/...`, inofensivos) y
  archivos recién escritos en `dist/` (el build escribe solo lo que cambió y borra lo sobrante al final).
- El servidor de desarrollo puede quedar en el puerto 3001 si el 3000 está ocupado; Auth de dev acepta ambos.
- Si `npm run dev` está abierto, recompila `dist/` en modo rápido al guardar: para pruebas y auditorías, correr
  `npm run build` justo antes (y tener en cuenta que dos builds a la vez pueden pisarse).
- Safari (iPhone) no codifica WebP desde canvas: el panel sube JPEG en ese caso (el bucket `fotos` acepta ambos).
- Los Previews de Vercel están protegidos con login: para probarlos hay que abrirlos con sesión de Vercel.
- `vercel.mjs` se ejecuta empaquetado en `.vercel/`: rutas con `process.cwd()`, nunca `import.meta.url`;
  máximo 10 s en total.

## Convenciones del código

- **Slugs inmutables:** se generan al crear y no cambian al renombrar. Si cambian a mano o se borra/oculta un
  producto, un trigger guarda la redirección en `redirecciones` y `vercel.mjs` la publica como 308/307.
- **RLS en todo:** el público solo lee lo publicado; escribir y leer datos privados requiere `es_admin()`.
  Las acciones públicas sensibles pasan por funciones `security definer` o por `/api`, nunca por inserts directos
  con la clave pública. Probar cada política en `tests/rls.test.mjs`.
- **Contenido en vivo con respaldo:** rebanadas, ajustes y promociones se pre-renderizan en el build y el navegador
  los actualiza desde Supabase (`src/js/en-vivo.js`, después de `load`). Las plantillas compartidas viven en
  `src/js/comun/` para que el HTML estático y el vivo sean idénticos.
- **CSP sin scripts en línea:** nada de `onclick=""` ni `<script>` en el HTML; usar `data-accion` + listeners.
  La CSP del sitio se genera en el build (meta) y la del panel en `scripts/lib/panel.mjs`.
- **Panel:** orden solo con “Cambiar orden → Guardar orden”; borradores en el teléfono; mensajes sin tecnicismos;
  botones de 44 px como mínimo; “Ocultar” antes que “Borrar”.
- **Botones según el estado del formulario:** apagados con `aria-disabled` (nunca `disabled`, salvo mientras envían)
  y se pueden tocar: enfocan lo pendiente. Sitio: `src/js/comun/boton-estado.mjs` (“Completa: …”, spinner).
  Panel: `vincularBorrador(form, clave, { validar })` / `controlarBoton()` (Guardar solo con cambios válidos; aviso de
  cambios sin guardar al cambiar de pantalla). En Playwright, tocar un botón apagado requiere `{ force: true }`.
- **Validación:** las reglas de lo que escribe el cliente viven en `src/js/comun/validacion.mjs` (sitio, panel y `/api`)
  y se repiten en SQL (funciones `*_valido()` / `*_valida()` en CHECK y en `crear_pedido_web()`); cambiar las dos.
- **Íconos:** `<i class="fa fa-x"></i>` siempre literal (nunca `class="fa ${…}"` ni clases `fa` desde JS); el build
  falla si un ícono no existe o no se puede convertir al sprite.
- **Correos al cliente:** solo Production envía (`api/_lib/correos-cliente.js`); Preview y local quedan en modo prueba
  y el log no lleva datos del cliente. Nunca imágenes en los correos; el estado se guarda antes de mandar el correo.
- **Publicar (`/api/publicar`) según el entorno:** Production llama al Deploy Hook (`VERCEL_DEPLOY_HOOK_URL`; si
  falta, 500 y el panel dice “La publicación no está configurada…”). Preview (`VERCEL_ENV=preview`) no publica: 200
  `{ estado: "vista-previa" }` y el panel lo muestra como aviso. Local con `npm run dev`: `scripts/dev.mjs` deja una
  función en `globalThis[Symbol.for("corazondcoco.reconstruirLocal")]` (señal en memoria, no variable de entorno);
  la API verifica `es_admin()`, responde 202 y reconstruye `dist/` con Supabase dev (una en curso + una en cola);
  el `/version.json` nuevo hace que el panel pase a “Publicado”. En Vercel (`VERCEL*` definidas) la señal se ignora
  siempre (`tests/api.test.mjs`). Tras cambiar `dev.mjs` o `api/`, reiniciar `npm run dev` (cachea los módulos).
- **Horas:** “hoy” y las fechas se calculan en `America/Mexico_City` (`hoy_mx()` en SQL, `hoyMx()` en JS).
