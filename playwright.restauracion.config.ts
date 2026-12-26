import { defineConfig, devices } from "@playwright/test";

// Ensayo de restauración (T014): solo lo lanza scripts/ensayo-restauracion.mjs,
// porque vacía y restaura la base local entre sus dos fases.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const baseURL = "http://127.0.0.1:3100";

export default defineConfig({
  testDir: "./tests/restauracion",
  use: { baseURL, launchOptions: executablePath ? { executablePath } : {}, trace: "off" },
  projects: [{ name: "restauracion", use: { ...devices["Desktop Chrome"] } }],
  webServer: { command: "npm run start -- --hostname 127.0.0.1 --port 3100", url: baseURL },
});
