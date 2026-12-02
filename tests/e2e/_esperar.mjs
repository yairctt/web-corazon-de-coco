// Espera a que una condición sea verdadera sondeando con page.evaluate (compatible con CSP estricta:
// page.waitForFunction usa eval y la CSP del sitio lo bloquea).
export async function esperar(p, fn, arg, { timeout = 15000, cada = 100 } = {}) {
  const fin = Date.now() + timeout;
  while (Date.now() < fin) {
    if (await p.evaluate(fn, arg).catch(() => false)) return true;
    await new Promise((r) => setTimeout(r, cada));
  }
  throw new Error(`Tiempo agotado esperando: ${fn.toString().slice(0, 80)}`);
}
