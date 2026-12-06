# Corazón de Coco — sitio web

Sitio de la repostería **Corazón de Coco** (Cosamaloapan, Veracruz), publicado en Vercel en
<https://www.corazondcoco.com>.

Es un sitio estático generado por un script de build en Node (`scripts/build.mjs`): las páginas se
arman desde plantillas y parciales, y el resultado optimizado queda en `dist/`, que es lo que publica Vercel.

## Requisitos (Windows)

1. Instala **Node.js 22** (LTS) desde <https://nodejs.org>: es la versión que usa Vercel (`engines` en `package.json` y `.nvmrc`). Comprueba en PowerShell:
   ```powershell
   node -v
   npm -v
   ```
2. Instala las dependencias una sola vez (y cada vez que cambie `package.json`):
   ```powershell
   cd C:\ruta\a\WebCorazonDeCoco
   npm install
   ```

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Compila y abre un servidor local en <http://localhost:3000> (si el puerto está ocupado usa el siguiente: 3001, 3002…). Recompila solo al guardar cualquier archivo de `src/`, `data/`, `public/`, `images/` o `productos.json`. Recarga el navegador para ver el cambio. |
| `npm run build` | Build de producción en `dist/` (HTML/CSS/JS minificados, CSS purgado, nombres con hash). Al final revisa los enlaces y **falla si alguno da 404 o pasa por una redirección**. |
| `npm run check:links` | Solo la revisión de enlaces sobre el `dist/` actual. |
| `npm run check:vercel` | Valida `vercel.mjs` igual que Vercel: lo empaqueta y ejecuta como Vercel (límite de 10 s) y revisa el resultado contra el esquema oficial de `vercel.json` (`scripts/vercel.schema.json`; `-- --actualizar-esquema` lo descarga de nuevo). También corre al inicio de `npm run build`. |
| `npm run preview` | Sirve `dist/` tal cual en <http://localhost:4173> para revisar el build de producción. |
| `npm run test:e2e` | Pruebas de navegador a 390 px (sitio y panel) con el Chrome del equipo, contra el `dist/` de dev. Corre antes `npm run build`. `npm run test:e2e -- panel` corre solo las del panel. Para el flujo de fotos en WebKit con perfil de iPhone: `npx playwright-core install webkit` (una vez) y `node tests/e2e/referencias.mjs dist --webkit`. |
| `node scripts/capturas-guia.mjs` | Vuelve a generar las capturas de `GUIA_PANEL.md` (`docs/guia/`) con datos de ejemplo en dev, que se borran al final. |

> No abras los `.html` de `src/` directamente en el navegador ni con Live Server: son plantillas.
> Usa siempre `npm run dev`.

## Estructura

```text
src/
  pages/        contenido propio de cada página (index, product, disenar, about, contact)
  partials/     bloques compartidos: head, topbar, header, footer, whatsapp-float, dock, drawer…
  css/          hojas de estilo (se concatenan, se purgan y se minifican en un solo archivo)
  js/           scripts del sitio
  admin/        panel de administración (/admin): app.js, pantallas/, lib/, panel.css y panel.html
  fonts/        fuentes
public/         se copia tal cual a dist/ (robots.txt, favicon, imagen para redes sociales)
images/fuentes/ fotos originales de productos (PNG/JPG); el build genera AVIF y WebP en varios tamaños
images/_sin_usar/ archivo histórico de fotos (no se publica)
productos.json  catálogo (también lo usa la función /api/chat)
scripts/        build.mjs, dev.mjs, serve.mjs y site.config.mjs (títulos, descripciones y scripts por página)
api/            funciones serverless de Vercel (/api/chat)
dist/           salida del build (no se sube a git)
```

- **Cambiar un texto de una página**: edita `src/pages/<página>.html`.
- **Rebanadas del día y catálogo**: ver las dos secciones siguientes.

## De dónde sale el contenido

Todo el contenido que cambia (rebanadas, catálogo, ajustes, promociones) vive en **Supabase** y se edita desde
el panel `/admin`. El build lo lee con la clave pública (solo ve lo publicado) y genera las páginas estáticas:

- **Catálogo** (`/catalogo`), **una página por categoría** (`/catalogo/<categoria>`) y **una por producto**
  (`/catalogo/<categoria>/<producto>`), con su título, descripción, imagen para redes y datos estructurados, además
  de `sitemap.xml`. Las fotos se descargan del bucket `fotos` y se convierten a AVIF/WebP (con caché).
- **Rebanadas del día, aviso de la barra superior y horario**: se pre-renderizan en el build como respaldo y el
  sitio los actualiza en vivo al cargar la página.
- **Redirecciones** de la tabla `redirecciones` (slug cambiado, producto borrado u oculto): el build escribe en la
  URL vieja una página mínima con `meta refresh` inmediato y `canonical` al destino (no aparece en el sitemap).

¿Qué proyecto de Supabase usa el build?

| Dónde | Proyecto |
|---|---|
| Vercel (producción y previews) | El de `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` del proyecto de Vercel. |
| Tu computadora (`npm run dev`, `npm run build`) | **dev** por defecto (`SUPABASE_DEV_*` de `.env`). Para ver los datos de producción: `$env:CDC_DATOS="prod"; npm run build` en PowerShell. |

Si Supabase no responde, el build se detiene con un error: Vercel mantiene publicada la versión anterior y nunca
se publica un catálogo vacío.

- `productos.json` y `data/antojos.json` quedan en el repo solo como **semilla de respaldo** (se usaron para la
  migración inicial); el build ya no los lee. `/api/chat` leerá de Supabase cuando se reactive CocoBot.
- Los textos SEO de cada categoría se editan en el panel. Si alguno está vacío se usa el de `CATEGORIAS`
  (`scripts/site.config.mjs`) o uno genérico.
- Las fotos de diseño de las páginas (las de inicio y del cotizador) siguen en `images/fuentes/`.
- **Cambiar header, footer, menú o dock**: edita el parcial correspondiente en `src/partials/` (se aplica a todas las páginas).
- **Cambiar título o descripción SEO de una página fija**: `scripts/site.config.mjs`.

## Publicar (deploy)

Vercel ejecuta `npm run build` y publica `dist/` (configurado en `vercel.mjs`, que reemplaza a `vercel.json`). La carpeta `api/`
sigue funcionando como funciones serverless.

```powershell
npm run build                 # comprueba que el build pasa sin errores
git add -A
git commit -m "describe el cambio"
git push origin main          # Vercel publica automáticamente al recibir el push
```

### Caché

- Los archivos de `/assets/` llevan un hash en el nombre (por ejemplo `site.3f9a1c2b7e.css`) y se cachean
  1 año: al cambiar el contenido cambia el nombre, así que no hay que invalidar nada a mano.
- `/images/` tiene nombres estables y se cachea 1 semana. Ahí vive también el logo de los correos,
  `/images/logo-correo.png` (lo genera el build desde `images/Logo.png`: PNG de 240×240 que los correos muestran a
  120×120). Su ruta **no debe cambiar**: los correos ya enviados la siguen pidiendo.

### Íconos

Font Awesome 4.7 se sirve como sprite SVG con solo los íconos usados (`scripts/lib/iconos.mjs`). Cada ícono se escribe
literal, `<i class="fa fa-truck"></i>`: si depende de un dato, se elige la etiqueta completa
(`${a ? '<i class="fa fa-truck"></i>' : '<i class="fa fa-shopping-bag"></i>'}`), nunca `class="fa ${…}"`, y no se
ponen clases `fa` desde JS. **El build falla** (con archivo y línea) si un ícono no existe en Font Awesome 4.7 o no se
puede convertir al sprite, porque se vería como un espacio vacío. Pruebas: `tests/iconos.test.mjs`.

## Analítica

- **Google Analytics 4** (`G-621TZX65NL`): la configuración está en `src/partials/head.html`. Para no
  frenar la carga en teléfonos lentos, la librería se descarga en la primera interacción (scroll, toque,
  tecla) o a los 4 segundos; los eventos ocurridos antes quedan en cola y se envían igual.
- Cada clic a WhatsApp envía el evento `click_whatsapp` con el parámetro `origen`
  (flotante, footer, menu, bandeja, cotizador, catalogo, producto, contacto). En GA4 hay que registrar
  `origen` como dimensión personalizada de evento para verlo en los informes.
- **Vercel Web Analytics** usa `/_vercel/insights/script.js`: debe estar activado en el proyecto de Vercel
  (pestaña *Analytics*). En local esa ruta responde vacía.

## URLs del sitio

| Página | URL |
|---|---|
| Inicio | `/` |
| Catálogo completo | `/catalogo` |
| Categoría | `/catalogo/<categoria>` (pasteles, mesas-de-postres, cupcakes, postres-enteros, fresas) |
| Producto | `/catalogo/<categoria>/<producto>` |
| Cotizador | `/disenar` |
| Nosotros | `/nosotros` |
| Contacto | `/contacto` |

Las direcciones antiguas (`/product`, `/about`, `/contact` y sus versiones `.html`) redirigen con 308 a las nuevas
(`vercel.mjs` → `redirects`). Los enlaces internos deben apuntar siempre a la URL final, sin `.html` ni barra al
final: `npm run build` lo comprueba con `scripts/check-links.mjs`.

Las redirecciones que guarda la base de datos (slug cambiado, producto borrado u oculto) también son reales:
`vercel.mjs` las lee de Supabase en cada despliegue (`scripts/redirecciones-vercel.mjs`) y las agrega a `redirects`
(308, o 307 si el producto solo está oculto). Si Supabase no respondiera, el despliegue sigue con las fijas y el build
deja para esas URLs una página mínima con redirección inmediata. Para comprobarlo en un Preview:
`node scripts/verificar-redirecciones.mjs https://<url-del-preview> --prod`.

## Panel de administración (`/admin`)

App de una sola página para la dueña (pensada para iPhone). Se genera en el mismo build
(`scripts/lib/panel.mjs`) como `dist/admin/index.html` y `dist/admin/nueva-contrasena.html`, con su propio JS
(supabase-js y SortableJS), su propio CSS y su propia CSP. El sitio público no carga nada del panel y el panel no carga
Analytics. Está fuera del sitemap, con `Disallow: /admin` en `robots.txt` y `X-Robots-Tag: noindex` en `vercel.mjs`.

- **Probar en local**: `npm run dev` y abre `http://localhost:3000/admin`. En local usa el proyecto **dev** de Supabase;
  entra con la cuenta de prueba (`TEST_ADMIN_EMAIL` / `TEST_ADMIN_PASSWORD` de `.env`).
- **Pantallas** (rutas después del `#`): `hoy` (pedidos nuevos e inventario), `pedidos` (lista, `calendario`, `nuevo`),
  `rebanadas`, `catalogo` (productos y `categorias`), `mas`, `promos`, `ajustes`, `zonas`, `mensajes`, `avisos`.
- **App instalable (PWA):** el build genera `manifest.webmanifest`, los íconos (`icono-180/192/512/maskable-512.png`)
  y `sw.js` (de `src/admin/sw.js`, alcance `/admin/`; solo recibe notificaciones, no guarda caché). En iPhone, las
  notificaciones requieren el panel agregado a la pantalla de inicio (iOS 16.4+). La clave pública VAPID va en
  `<meta name="cdc-vapid">`.
- **Qué se ve al instante y qué se publica**: rebanadas, promociones y ajustes se leen en vivo en el sitio. Los cambios de
  productos y categorías necesitan volver a generar el sitio, y eso es **manual**: la dueña toca “Publicar cambios” y
  el panel llama a `/api/publicar` (Deploy Hook; exige 201 con `job.id` y lo guarda en `publicaciones.job_id`).
  Para confirmar sin claves de Vercel, cada build escribe `dist/version.json` (uuid, `no-store`): el panel lo lee
  antes de publicar y cada 6 s después, y solo dice “Publicado en el sitio” cuando cambia (a los 4 min, “Sigue tardando”).
- **Fotos**: se recortan en cuadrado y se comprimen en el teléfono (WebP de máximo 1600 px; en Safari, que no sabe
  generar WebP, JPEG). Se suben al bucket `fotos` en `rebanadas/`, `productos/` o `promos/`. Las fotos reemplazadas no se
  borran del bucket.
- **Sesión**: queda guardada en el teléfono y se renueva sola. Lo que se escribe en un formulario se guarda como
  borrador mientras se escribe; si la sesión vence, el panel pide la contraseña en una capa encima y guarda sin perder nada.

## Base de datos (Supabase)

Hay dos proyectos: **dev** (`corazon-de-coco-dev`, para pruebas) y **producción**. Las credenciales están en `.env`
(nunca se suben a git). Los scripts las leen de ahí y no las muestran en pantalla.

| Comando | Qué hace |
|---|---|
| `node scripts/supabase.mjs dev db push --yes` | Aplica las migraciones de `supabase/migrations/` al proyecto **dev**. |
| `node scripts/supabase.mjs prod db push --yes --confirmar-produccion` | Las aplica a **producción** (hazlo solo después de probar en dev). |
| `node scripts/supabase.mjs <dev\|prod> migration list` | Muestra qué migraciones tiene aplicadas cada proyecto. |
| `npm run test:unit` | Pruebas de las reglas de validación (`src/js/comun/validacion.mjs`); no usan la red. |
| `npm run test:db` | Reglas de validación (también contra SQL), pruebas de seguridad (RLS), slugs, redirecciones, Storage y de las funciones `/api` (con un Deploy Hook simulado). **Siempre contra dev**; los datos de prueba se borran al terminar. |
| `node scripts/crear-admin.mjs prod --confirmar-produccion` | Da de alta la cuenta de la dueña (`ADMIN_EMAIL`) como administradora. Si no existe, pide la contraseña (no se guarda). |
| `node scripts/crear-admin.mjs dev --prueba` | Crea la cuenta de pruebas (`TEST_ADMIN_EMAIL`) en dev. |

Reglas de la base de datos:

- **Público** (clave publishable): solo lee categorías y productos visibles, rebanadas activas y “En el menú hoy” (las agotadas también, salvo con “Ocultar rebanadas agotadas”; ver `rebanada_visible()`),
  ajustes, promociones vigentes y redirecciones; no puede escribir nada. Las fechas no disponibles se consultan con la
  función `fechas_no_disponibles(desde, hasta)`, que devuelve solo fechas.
- **Administradoras** (tabla `admins`): leen y escriben todo, incluidos pedidos y fechas bloqueadas.
- **Slugs**: se generan solos al crear una categoría, producto o rebanada y no cambian al editar el nombre. Si se cambia
  un slug a mano, se borra o se oculta un producto, la base de datos registra la redirección en `redirecciones`
  (308 si es permanente, 307 si el producto solo está oculto).

### Funciones del servidor, crons y respaldos

| Ruta | Qué hace | Variables (Vercel) |
|---|---|---|
| `POST /api/publicar` | La llama el panel. Verifica la sesión y que sea administradora con `solicitar_publicacion()` (una publicación cada 2 min) y llama al Deploy Hook. | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `VERCEL_DEPLOY_HOOK_URL` |
| `GET /api/keepalive` | Cron diario: una consulta mínima para que el proyecto gratuito de Supabase no se pause. | `CRON_SECRET`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` |
| `GET /api/respaldo` | Cron semanal (lunes): JSON con todas las tablas (sin cuentas) en el bucket privado `respaldos/semanal/`; conserva los últimos 8. | `CRON_SECRET`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (solo Production) |
| `POST /api/avisos-prueba` | Botón “Probar aviso” del panel: verifica que sea administradora y manda una notificación solo a sus teléfonos. | `SUPABASE_*`, `VAPID_*` |
| `POST /api/correo` | Casilla “Avisar por correo” del panel: verifica que sea administradora (`es_admin()`) y manda al correo del pedido el aviso de su estado actual (409 si el estado ya no es el que se guardó). Solo envía en Production. | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `RESEND_API_KEY` |
| `POST /api/recordatorios` | Lo llama **pg_cron** cada 15 min (`llamar_recordatorios()` con `pg_net`): recuerda una sola vez los pedidos “Nuevo” sin abrir de hace más de 2 h. | `RECORDATORIOS_SECRET`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `VAPID_*`, `RESEND_API_KEY`, `AVISOS_EMAIL` |
| `POST /api/referencias` | La llama el formulario de pedido (pastel con fotos): origen, Turnstile, máx. 3 fotos JPEG/WebP de 3 MB y límites (`registrar_subida_referencias()`); devuelve una URL firmada de subida por foto al bucket privado `referencias` y un “pase” para `/api/pedido`. | `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `TURNSTILE_SECRET_KEY`, `HASH_SALT` |
| `POST /api/limpiar-referencias` | Lo llama **pg_cron** cada hora (`llamar_limpieza_referencias()` con `pg_net`, misma URL base y secreto que los recordatorios): borra con la API de Storage las fotos sin pedido de más de 24 h y las de pedidos anonimizados. | `RECORDATORIOS_SECRET`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` |

Los crons están en `vercel.mjs` y Vercel los ejecuta solo en producción, con `Authorization: Bearer <CRON_SECRET>`.
Las administradoras pueden listar y descargar los respaldos desde el panel (Más → Respaldos y fotos), pero no
subirlos ni borrarlos.

### Pedidos desde la web

- **Cliente:** “Hacer pedido” (bandeja) y “Enviar pedido” (cotizador) abren el formulario (`src/js/pedido.js` y
  `src/css/pedido.css`, que se descargan solo al usarse). Envía a `POST /api/pedido`, que valida el origen, Cloudflare
  Turnstile y los límites, y llama a `crear_pedido_web()` con la clave secreta.
- **Validación de lo que escribe el cliente** (mismas reglas en el navegador, en `/api/pedido` y en el panel):
  `src/js/comun/validacion.mjs`. Nombre 2–60 (letras con acentos y ñ, espacios, `.`, `-`, `'`), WhatsApp de 10 dígitos
  de México (acepta espacios, guiones o +52 al escribir y se guarda con 10), cantidades enteras de 1 a 20 (o lo que haya
  en inventario), correo opcional (≤ 254, se guarda en minúsculas), dirección 5–200, colonia de la lista u “otra” de 2–60, dedicatoria ≤ 40 sin emojis, cambios ≤ 500 y
  notas ≤ 300; todo texto se recorta, se le quitan etiquetas HTML y caracteres de control, y se colapsan espacios.
  La base de datos repite las reglas (`nombre_valido()`, `telefono_valido()`, `direccion_valida()`, `dedicatoria_valida()`…
  en `20261206000100_validacion_campos.sql`): las usan `crear_pedido_web()` y los CHECK de `pedidos` y `pedido_items`.
  Si cambias una regla, cámbiala en los dos lados (`tests/validacion-db.test.mjs` compara JS contra SQL).
- **Reglas** (en la base de datos, `evaluar_fecha`): franjas de 2 h del horario; rebanadas para hoy (hasta
  `rebanadas_limite_minutos` antes del cierre) o mañana; pasteles con anticipación y capacidad por día (solo pasteles);
  días bloqueados o sin domicilio; zonas de entrega con costo.
- **Variables:** `TURNSTILE_SITE_KEY` (pública, va en el HTML), `TURNSTILE_SECRET_KEY` y `HASH_SALT` (solo servidor).
  En local y en Preview se usan las claves de prueba de Turnstile.
- **Seguimiento:** `/pedido/<token>` (reescritura en `vercel.mjs` a la página `/pedido`; `src/js/seguimiento.js`). Usa
  `seguimiento_pedido()`, que no devuelve teléfono, dirección ni notas. Es una página privada (`privada: true` en
  `site.config.mjs`): sin Analytics ni Vercel Insights, `noindex`, `Referrer-Policy: no-referrer`, sin caché y
  fuera del sitemap.
- **Avisos a la dueña** (`api/_lib/avisos.js`): cada pedido nuevo manda una notificación push (Web Push con VAPID, a
  las suscripciones de `suscripciones_push`; sin nombre ni teléfono del cliente) y un correo por Resend
  (`no-reply@corazondcoco.com` → `AVISOS_EMAIL`). Si un aviso falla, el pedido igual se guarda.
  Variables: `VAPID_PUBLIC_KEY` (también en Preview: va en el HTML del panel), `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`,
  `RESEND_API_KEY`, `AVISOS_EMAIL`, `RECORDATORIOS_SECRET`.
- **Correos al cliente** (`api/_lib/correos-cliente.js`; solo si dejó su correo, que es opcional): por Resend desde
  `no-reply@corazondcoco.com`, con plantillas en español con la marca (estilo de `supabase/templates/`) y el logo
  en PNG (`api/_lib/logo-correo.js`, el mismo `<img>` en el aviso a la dueña y en la plantilla de Supabase). Solo cuatro:
  **recibido** (lo manda `/api/pedido` al crear el pedido: folio, resumen y enlace de seguimiento), **confirmado**
  (rebanadas: total; pastel aceptado: total, anticipo y datos de pago de `ajustes_privados`; pastel con anticipo
  recibido: total, anticipo y lo que resta), **listo** (pasar por él o va en camino) y **cancelado / no aceptado**
  (con el motivo, que se guarda en `pedidos.motivo_rechazo`). Los de cambio de estado los pide el panel a
  `/api/correo` con la casilla “Avisar por correo” (marcada por defecto); el estado se guarda primero y, si el correo
  falla, el panel lo indica. Nunca llevan imágenes (ni fotos del cliente ni del catálogo) y todo el texto se escapa.
  **Solo Production envía:** en Preview y en local es modo prueba (el log registra el tipo de correo y el folio, sin
  datos del cliente). `pedidos.correo` se valida igual en todas partes (`validarCorreo()` y `correo_valido()` en
  `20261207000100_correos_cliente.sql`), `seguimiento_pedido()` no lo devuelve y se borra al anonimizar (12 meses).
- **Recordatorios:** el cron `recordatorios-pedidos` de pg_cron lee de Vault `cdc_recordatorios_url` y
  `cdc_recordatorios_secret` (si faltan, no hace nada) y llama a `/api/recordatorios`. En dev no se configuran.
- **Diseño del catálogo y fotos del cliente** (solo pasteles; categorías en `CATEGORIAS_PEDIR_DISENO` de
  `scripts/lib/contenido.mjs`):
  - “Pedir este diseño” (modal y página de producto) lleva a `/disenar?diseno=<categoria>/<slug>`; `/disenar` toma
    nombre e imagen de `/datos/disenos.json` (lo genera el build). “Cargar este estilo” hace lo mismo y además elige
    tamaño, sabor y relleno.
  - Fotos: hasta 3, comprimidas en el navegador (`src/js/comun/comprimir.mjs`: máx. 1600 px y ~1 MB; WebP o JPEG en
    Safari). Se suben al enviar: `/api/referencias` → subida firmada → `/api/pedido` con el pase, que llama a
    `crear_pedido_con_referencias()` (envuelve a `crear_pedido_web()`; comprueba que las fotos existan en Storage, sean
    de esa subida y no estén usadas). El pedido guarda `diseno` (copia) y `fotos_cliente` (rutas).
  - Bucket `referencias` **privado**: el público no lee, lista ni sube; las administradoras ven las fotos con URLs
    firmadas de 10 min (`src/admin/lib/referencias.js`). El seguimiento muestra el diseño pero nunca las fotos.
  - Limpieza: Storage no permite borrar archivos desde SQL, así que el cron `limpiar-referencias` llama a
    `/api/limpiar-referencias`. `anonimizar_pedidos_viejos()` (12 meses) marca las fotos del pedido para borrar.
- **En local:** `npm run dev` ejecuta `/api/*` contra Supabase **dev** (nunca producción).
- **Aviso de privacidad:** `src/pages/aviso-de-privacidad.html`. Mientras tenga la marca `TODO-CONTADOR`, el build
  recuerda revisarlo con el contador.

### Migración inicial del contenido

`node scripts/migrar-a-supabase.mjs <dev|prod> [--simular] [--confirmar-produccion]` copia a Supabase el contenido
que antes vivía en el repo: `productos.json` (categorías y productos, con los mismos slugs que las URLs publicadas),
los textos SEO de `CATEGORIAS`, `data/antojos.json` (rebanadas) y las fotos de `images/fuentes/` (al bucket `fotos`,
en WebP). Se puede ejecutar varias veces sin duplicar nada. Ya se ejecutó en dev y en producción; `productos.json`
queda como respaldo y ya no lo usa el build.
