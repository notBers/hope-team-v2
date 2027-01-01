import { defineConfig, devices } from "@playwright/test";
import { archivoCorreos } from "./tests/e2e/correos-archivo";

// Se lanza con `npm run test:e2e` (scripts/e2e.sh), que prepara la base, el entorno y la compilación.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const baseURL = "http://127.0.0.1:3200";

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/preparar.ts",
  // Todas comparten una base y mueven dinero: van una por una.
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1366, height: 900 },
    baseURL,
    locale: "es-MX",
    timezoneId: "America/Mexico_City",
    launchOptions: executablePath ? { executablePath } : {},
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  // El segundo servidor tiene activado el envío de correos, que escribe en un archivo (tests/e2e/correos.spec.ts).
  webServer: [
    { command: "npx next start --hostname 127.0.0.1 --port 3200", url: `${baseURL}/acceso`, reuseExistingServer: false },
    {
      command: "npx next start --hostname 127.0.0.1 --port 3201",
      url: "http://127.0.0.1:3201/acceso",
      reuseExistingServer: false,
      env: { CORREO_ARCHIVO_PRUEBA: archivoCorreos, URL_APLICACION: "http://127.0.0.1:3201" },
    },
  ],
});
