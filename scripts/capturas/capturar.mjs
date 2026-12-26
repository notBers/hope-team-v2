// Capturas por rol y ancho para la revisión visual. Solo contra la base de demostración local.
// node --env-file=.env.demo scripts/capturas/capturar.mjs <url> <carpeta> <anchos> rol:/ruta ...
import { chromium } from "@playwright/test";
const [url, carpeta, anchos, ...vistas] = process.argv.slice(2);
const altos = { 1920: 1080, 1366: 768, 820: 1180, 390: 844 };
const navegador = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome" });
const porRol = Map.groupBy(vistas, (v) => v.split(":")[0]);
for (const [rol, lista] of porRol) {
  const contexto = await navegador.newContext({ locale: "es-MX", timezoneId: "America/Mexico_City", reducedMotion: "reduce" });
  const pagina = await contexto.newPage();
  pagina.on("pageerror", (e) => console.log(`[${rol}] error: ${e.message.slice(0, 200)}`));
  if (rol !== "publico") {
    await pagina.goto(`${url}/acceso`);
    await pagina.getByLabel("Correo").fill(`${rol}@hope.test`);
    await pagina.getByLabel("Contraseña", { exact: true }).fill(process.env.DEMO_CLAVE);
    await pagina.getByRole("button", { name: "Entrar" }).click();
    await pagina.waitForURL((u) => !u.pathname.startsWith("/acceso"), { timeout: 60000 });
  }
  for (const vista of lista) {
    const ruta = vista.slice(rol.length + 1);
    for (const ancho of anchos.split(",").map(Number)) {
      await pagina.setViewportSize({ width: ancho, height: altos[ancho] ?? 900 });
      const r = await pagina.goto(url + ruta, { waitUntil: "networkidle", timeout: 90000 }).catch((e) => console.log(`${ruta}: ${e.message.split("\n")[0]}`));
      const desborde = await pagina.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const nombre = `${rol}${ruta.replace(/[/?=&]/g, "_")}-${ancho}.png`;
      await pagina.screenshot({ path: `${carpeta}/${nombre}`, fullPage: true });
      if (await pagina.getByText(/No se pudo cargar|Application error/).count()) console.log(`[${rol}] error visible en ${ruta}`);
      console.log(r?.status(), pagina.url().replace(url, ""), ancho, desborde > 0 ? `DESBORDE ${desborde}` : "");
    }
  }
  await contexto.close();
}
await navegador.close();
