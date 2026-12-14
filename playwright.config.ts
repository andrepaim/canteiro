import { defineConfig } from "@playwright/test";

const port = process.env.CANTEIRO_TEST_PORT ?? "4367";
const baseURL = "http://127.0.0.1:" + port;
export default defineConfig({
  testDir: "e2e",
  timeout: 60000,
  workers: 1,
  use: { baseURL, viewport: { width: 1440, height: 960 }, trace: "retain-on-failure" },
  webServer: {
    command: "node src/server/start.ts --demo",
    env: { PORT: port },
    url: baseURL + "/api/session",
  },
});
