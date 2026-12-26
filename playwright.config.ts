import { defineConfig, devices } from "@playwright/test";

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const baseURL = "http://127.0.0.1:3100";

export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    baseURL,
    launchOptions: executablePath ? { executablePath } : {},
    trace: "retain-on-failure",
  },
  // Las pruebas *.fallas.spec.ts alteran permisos o bloquean tablas de la base
  // local: corren solas, cuando terminan las demás.
  projects: [
    { name: "escritorio", use: { ...devices["Desktop Chrome"] }, testIgnore: /\.fallas\.spec\.ts$/ },
    { name: "móvil", use: { ...devices["Pixel 7"] }, testIgnore: /\.fallas\.spec\.ts$/ },
    { name: "fallas", use: { ...devices["Desktop Chrome"] }, testMatch: /\.fallas\.spec\.ts$/, dependencies: ["escritorio", "móvil"], fullyParallel: false },
  ],
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3100",
    url: baseURL,
  },
});
