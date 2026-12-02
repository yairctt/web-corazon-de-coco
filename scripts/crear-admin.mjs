// Crea (si hace falta) una cuenta de Supabase Auth y la da de alta como administradora del panel.
//
//   node scripts/crear-admin.mjs prod --confirmar-produccion
//        Cuenta de la dueña (ADMIN_EMAIL). Si no existe, pide la contraseña (no se guarda en ningún archivo).
//   node scripts/crear-admin.mjs dev --prueba
//        Cuenta de pruebas (TEST_ADMIN_EMAIL / TEST_ADMIN_PASSWORD). Solo se permite en dev.
import readline from "node:readline";
import { createClient } from "@supabase/supabase-js";
import { proyecto, tapador } from "./lib/entorno.mjs";

const args = process.argv.slice(2);
const nombre = args[0];
const prueba = args.includes("--prueba");
const tapar = tapador();

if (!["dev", "prod"].includes(nombre)) {
  console.error("Uso: node scripts/crear-admin.mjs <dev|prod> [--prueba] [--confirmar-produccion]");
  process.exit(2);
}
if (nombre === "prod" && prueba) {
  console.error("La cuenta de pruebas solo se crea en dev.");
  process.exit(2);
}
if (nombre === "prod" && !args.includes("--confirmar-produccion")) {
  console.error("Para PRODUCCIÓN agrega --confirmar-produccion.");
  process.exit(2);
}

const p = proyecto(nombre);
const email = (prueba ? p.env.TEST_ADMIN_EMAIL : p.env.ADMIN_EMAIL || "").trim().toLowerCase();
if (!email) {
  console.error(`Falta ${prueba ? "TEST_ADMIN_EMAIL" : "ADMIN_EMAIL"} en .env`);
  process.exit(2);
}
const sb = createClient(p.url, p.secret, { auth: { persistSession: false, autoRefreshToken: false } });

/** Pregunta una contraseña sin mostrarla en pantalla. */
function pedirContrasena(pregunta) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(pregunta)) process.stdout.write(s); };
    rl.question(pregunta, (r) => { rl.close(); process.stdout.write("\n"); resolve(r); });
  });
}

async function buscarUsuario() {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const u = data.users.find((x) => (x.email || "").toLowerCase() === email);
    if (u) return u;
    if (data.users.length < 200) return null;
  }
  return null;
}

try {
  console.log(`→ Proyecto: ${nombre === "prod" ? "PRODUCCIÓN" : "dev (pruebas)"} · cuenta: ${prueba ? "de pruebas" : "administradora"}`);
  let usuario = await buscarUsuario();

  if (usuario) {
    console.log("La cuenta ya existe en Supabase Auth.");
  } else {
    let contrasena;
    if (prueba) {
      contrasena = p.env.TEST_ADMIN_PASSWORD;
      if (!contrasena) throw new Error("Falta TEST_ADMIN_PASSWORD en .env");
    } else {
      contrasena = await pedirContrasena("Contraseña para la cuenta (mínimo 8 caracteres): ");
      const repetida = await pedirContrasena("Repite la contraseña: ");
      if (contrasena !== repetida) throw new Error("Las contraseñas no coinciden. No se creó nada.");
      if (contrasena.length < 8) throw new Error("La contraseña debe tener al menos 8 caracteres. No se creó nada.");
    }
    const { data, error } = await sb.auth.admin.createUser({ email, password: contrasena, email_confirm: true });
    if (error) throw error;
    usuario = data.user;
    console.log("Cuenta creada.");
  }

  const { error } = await sb.from("admins").upsert({ user_id: usuario.id }, { onConflict: "user_id", ignoreDuplicates: true });
  if (error) throw error;
  console.log("Listo: la cuenta es administradora del panel.");
} catch (e) {
  console.error("Error:", tapar(e.message || e));
  process.exit(1);
}
