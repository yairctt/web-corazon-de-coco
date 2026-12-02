// Ejecuta el CLI de Supabase contra un proyecto, tomando las credenciales de .env sin mostrarlas.
//
//   node scripts/supabase.mjs dev db push
//   node scripts/supabase.mjs dev migration list
//   node scripts/supabase.mjs prod db push --confirmar-produccion
//
// A los comandos "db" y "migration" se les agrega --remote=<ref del proyecto> (el CLI v3 apunta a una
// base local por defecto). Contra producción exige --confirmar-produccion.
import { spawn } from "node:child_process";
import { proyecto, tapador } from "./lib/entorno.mjs";

const [nombre, ...resto] = process.argv.slice(2);
if (!nombre || !resto.length) {
  console.error("Uso: node scripts/supabase.mjs <dev|prod> <comando del CLI…> [--confirmar-produccion]");
  process.exit(2);
}
const confirmado = resto.includes("--confirmar-produccion");
const args = resto.filter((a) => a !== "--confirmar-produccion");
if (nombre === "prod" && !confirmado) {
  console.error("Para ejecutar contra PRODUCCIÓN agrega --confirmar-produccion.");
  process.exit(2);
}

const p = proyecto(nombre);
const tapar = tapador();
if (["db", "migration"].includes(args[0]) && !args.some((a) => a.startsWith("--remote") || a === "--local")) {
  args.push(`--remote=${p.ref}`);
}
const env = { ...process.env, SUPABASE_ACCESS_TOKEN: p.accessToken, SUPABASE_DB_PASSWORD: p.dbPassword };
// Los argumentos se citan para la línea de comandos (npx es un .cmd en Windows y necesita shell)
const comando = ["npx", "supabase", ...args].map((a) => (/^[\w./:=@-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`)).join(" ");

console.log(`→ Proyecto: ${nombre === "prod" ? "PRODUCCIÓN" : "dev (pruebas)"}`);
const hijo = spawn(comando, { env, shell: true, stdio: ["inherit", "pipe", "pipe"] });
hijo.stdout.on("data", (d) => process.stdout.write(tapar(d)));
hijo.stderr.on("data", (d) => process.stderr.write(tapar(d)));
hijo.on("close", (codigo) => process.exit(codigo));
