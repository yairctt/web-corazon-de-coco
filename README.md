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
| `npm run build` | Build de producción en `dist/` (HTML/CSS/JS minificados, CSS purgado, nombres con hash). |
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
images/         fotos de productos (images/_sin_usar/ es archivo histórico y no se publica)
productos.json  catálogo (también lo usa la función /api/chat)
scripts/        build.mjs, dev.mjs, serve.mjs y site.config.mjs (títulos, descripciones y scripts por página)
api/            funciones serverless de Vercel (/api/chat)
dist/           salida del build (no se sube a git)
```

- **Cambiar un texto de una página**: edita `src/pages/<página>.html`.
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
