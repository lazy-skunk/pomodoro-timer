import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "pomodoro-timer",
    compatibilityDate: "2026-10-31",
  },
});
