# Correo de "recuperar contraseña" (Supabase)

Se configura **a mano, en los dos proyectos**: `corazon-de-coco-dev` y el de producción.

## 1. Plantilla del correo

1. Entra a <https://supabase.com/dashboard> y abre el proyecto.
2. Menú **Authentication → Emails** (en algunas versiones: *Email Templates*).
3. Elige la plantilla **Reset Password** (*Restablecer contraseña*).
4. En **Subject** (asunto) escribe:

   ```
   Crea tu contraseña nueva · Corazón de Coco
   ```

5. En **Message body** (cuerpo) borra todo y pega el contenido completo de
   [`recuperar-contrasena.html`](recuperar-contrasena.html) (ábrelo en VS Code, `Ctrl+A`, `Ctrl+C`).
   No cambies lo que está entre llaves dobles: `{{ .ConfirmationURL }}` y `{{ .Email }}` los llena Supabase.
   El logo es una imagen del sitio (`https://www.corazondcoco.com/images/logo-correo.png`): en *Preview* se ve solo
   cuando el sitio ya está publicado con esa imagen.
6. Pulsa **Save**. La pestaña *Preview* muestra cómo se verá.
7. Repite en el otro proyecto.

## 2. Direcciones permitidas para volver al panel

En **Authentication → URL Configuration** de cada proyecto:

| Proyecto | Site URL | Redirect URLs (agrega cada una) |
|---|---|---|
| Producción | `https://www.corazondcoco.com` | `https://www.corazondcoco.com/admin/**` |
| Dev | `http://localhost:3000` | `http://localhost:3000/admin/**` y `http://localhost:3001/admin/**` |

Sin esto, el enlace del correo no podría regresar a la pantalla del panel para escribir la contraseña nueva.

## 3. Importante: quién puede recibir estos correos

El servicio de correo que trae Supabase por defecto **solo envía a los correos de los miembros del equipo
de la organización** de Supabase y tiene un límite de pocos correos por hora. Si la dueña no es miembro, el
correo de recuperación no le llegará. Hay dos opciones:

- **Rápida:** invitar el correo de la dueña como miembro de la organización en Supabase
  (*Organization → Team → Invite*), con el rol más bajo disponible.
- **Recomendada a mediano plazo:** configurar un servicio de correo propio en
  **Authentication → Emails → SMTP Settings** (por ejemplo Resend o Brevo, ambos con plan gratuito) usando un
  remitente como `no-responder@corazondcoco.com`. Así los correos llegan a cualquier dirección y con menos
  probabilidad de caer en spam.
