import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:18741";

export default defineConfig({
  testDir: "./e2e",
  use: {
    baseURL,
    channel: process.env.CHROME_CHANNEL || undefined,
    locale: "ru-RU",
    timezoneId: "Europe/Moscow",
    hasTouch: true,
    viewport: { width: 360, height: 800 },
  },
  webServer: {
    command:
      "python -m uvicorn backend.main:app --host 127.0.0.1 --port 18741 --no-access-log",
    cwd: "..",
    url: baseURL,
  },
});
