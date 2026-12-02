# Corazón de Coco — sitio web

Sitio de la repostería **Corazón de Coco** (Cosamaloapan, Veracruz), publicado en Vercel en
<https://www.corazondcoco.com>.

Es un sitio estático generado por un script de build en Node (`scripts/build.mjs`): las páginas se
arman desde plantillas y parciales, y el resultado optimizado queda en `dist/`, que es lo que publica Vercel.

## Requisitos (Windows)

1. Instala **Node.js 20 o superior** desde <https://nodejs.org> (versión LTS). Comprueba en PowerShell:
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
| `npm run preview` | Sirve `dist/` tal cual en <http://localhost:4173> para revisar el build de producción. |

> No abras los `.html` de `src/` directamente en el navegador ni con Live Server: son plantillas.
> Usa siempre `npm run dev`.

## Estructura

```text
src/
  pages/        contenido propio de cada página (index, product, disenar, about, contact)
  partials/     bloques compartidos: head, topbar, header, footer, whatsapp-float, dock, drawer…
  css/          hojas de estilo (se concatenan, se purgan y se minifican en un solo archivo)
  js/           scripts del sitio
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

## Actualizar las "Rebanadas del Día" (`data/antojos.json`)

Las rebanadas se generan en el HTML durante el build a partir de `data/antojos.json`
(Google y las vistas previas de WhatsApp las ven aunque no haya JavaScript). Cada rebanada es un objeto:

```json
{
  "id": "red-velvet",
  "nombre": "Rebanada Red Velvet",
  "descripcion": "Bizcocho de terciopelo rojo con frosting tradicional de queso crema.",
  "precio": 60,
  "imagen": "images/clasico_red_velvet.webp",
  "badge": "Clásico",
  "esHot": true,
  "disponible": true
}
```

| Campo | Para qué sirve |
|---|---|
| `id` | Identificador único, sin espacios ni acentos (se usa en la bandeja del cliente). No lo cambies en una rebanada existente. |
| `nombre`, `descripcion` | Textos de la tarjeta. |
| `precio` | Precio en MXN, solo el número. |
| `imagen` | `images/<nombre>.webp`, donde `<nombre>` es una foto de `images/fuentes/` (por ejemplo `images/fuentes/brownie.png`). |
| `badge` | Etiqueta pequeña ("Más vendido", "Nuevo"…). |
| `esHot` | `true` resalta la etiqueta. |
| `disponible` | `false` muestra la tarjeta como "Agotado por hoy" y desactiva el botón. |

Pasos para cambiar precios o disponibilidad:

1. Abre `data/antojos.json` en VS Code y edita los valores (respeta comas y comillas: VS Code marca en rojo si el JSON queda mal).
2. `npm run dev` y revisa <http://localhost:3000>.
3. Publica con `git add -A`, `git commit -m "Rebanadas del día"` y `git push origin main`. Vercel publica en 1–2 minutos.

## Catálogo y páginas de producto (`productos.json`)

`productos.json` agrupa los productos por categoría (`nombre`, `imagen`, `descripcion`, `etiqueta` opcional).
El build genera con él el catálogo completo (`/catalogo`), **una página por categoría**
(`/catalogo/<categoria>`) y **una página por producto** (`/catalogo/<categoria>/<producto>`), cada una con su
título, descripción, imagen para redes y datos estructurados, además de `sitemap.xml`.

- Los textos SEO de cada categoría (H1, título, descripción e introducción) están en `CATEGORIAS`, en
  `scripts/site.config.mjs`. **Si agregas una categoría nueva a `productos.json`, agrégala también ahí**
  (el build se detiene con un aviso si falta).

- La dirección de cada página sale del nombre (por ejemplo "Pastel Dragon Ball" → `/catalogo/pasteles/pastel-dragon-ball`).
  Si dos productos de la misma categoría tienen el mismo nombre, al segundo se le añade `-2`.
- **Cambiar el nombre de un producto cambia su URL.** Si la página ya estaba publicada, agrega una redirección
  de la URL vieja a la nueva en `vercel.json` (sección `redirects`) para no perder visitas de Google.
- La función `/api/chat` también lee `productos.json`.

### Agregar una foto nueva

1. Copia la foto original (PNG o JPG, idealmente de 800 px o más por lado, cuadrada) a `images/fuentes/`, con un nombre sin espacios: `pastel_unicornio.png`.
2. En `productos.json` o `data/antojos.json` escribe `"imagen": "images/pastel_unicornio.webp"`.
3. El build genera las versiones AVIF/WebP (400 y 800 px) y la de redes sociales. La primera vez tarda un poco más; después usa caché.
- **Cambiar header, footer, menú o dock**: edita el parcial correspondiente en `src/partials/` (se aplica a todas las páginas).
- **Cambiar título o descripción SEO**: `scripts/site.config.mjs`.

## Publicar (deploy)

Vercel ejecuta `npm run build` y publica `dist/` (configurado en `vercel.json`). La carpeta `api/`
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
- `/images/` tiene nombres estables y se cachea 1 semana.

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
(`vercel.json` → `redirects`). Los enlaces internos deben apuntar siempre a la URL final, sin `.html` ni barra al
final: `npm run build` lo comprueba con `scripts/check-links.mjs`.

## Base de datos (Supabase)

Hay dos proyectos: **dev** (`corazon-de-coco-dev`, para pruebas) y **producción**. Las credenciales están en `.env`
(nunca se suben a git). Los scripts las leen de ahí y no las muestran en pantalla.

| Comando | Qué hace |
|---|---|
| `node scripts/supabase.mjs dev db push --yes` | Aplica las migraciones de `supabase/migrations/` al proyecto **dev**. |
| `node scripts/supabase.mjs prod db push --yes --confirmar-produccion` | Las aplica a **producción** (hazlo solo después de probar en dev). |
| `node scripts/supabase.mjs <dev\|prod> migration list` | Muestra qué migraciones tiene aplicadas cada proyecto. |
| `npm run test:db` | Pruebas de seguridad (RLS), slugs y redirecciones. **Siempre contra dev**; los datos de prueba llevan `[PRUEBA]` y se borran al terminar. |
| `node scripts/crear-admin.mjs prod --confirmar-produccion` | Da de alta la cuenta de la dueña (`ADMIN_EMAIL`) como administradora. Si no existe, pide la contraseña (no se guarda). |
| `node scripts/crear-admin.mjs dev --prueba` | Crea la cuenta de pruebas (`TEST_ADMIN_EMAIL`) en dev. |

Reglas de la base de datos:

- **Público** (clave publishable): solo lee categorías y productos visibles, rebanadas publicadas (también las agotadas),
  ajustes, promociones vigentes y redirecciones; no puede escribir nada. Las fechas no disponibles se consultan con la
  función `fechas_no_disponibles(desde, hasta)`, que devuelve solo fechas.
- **Administradoras** (tabla `admins`): leen y escriben todo, incluidos pedidos y fechas bloqueadas.
- **Slugs**: se generan solos al crear una categoría, producto o rebanada y no cambian al editar el nombre. Si se cambia
  un slug a mano, se borra o se oculta un producto, la base de datos registra la redirección en `redirecciones`
  (308 si es permanente, 307 si el producto solo está oculto).

### Migración inicial del contenido

`node scripts/migrar-a-supabase.mjs <dev|prod> [--simular] [--confirmar-produccion]` copia a Supabase el contenido
que antes vivía en el repo: `productos.json` (categorías y productos, con los mismos slugs que las URLs publicadas),
los textos SEO de `CATEGORIAS`, `data/antojos.json` (rebanadas) y las fotos de `images/fuentes/` (al bucket `fotos`,
en WebP). Se puede ejecutar varias veces sin duplicar nada. Ya se ejecutó en dev y en producción; `productos.json`
queda como respaldo y ya no lo usa el build.
