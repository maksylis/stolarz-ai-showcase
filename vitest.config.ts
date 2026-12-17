import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // Nowy Node ma wlasny localStorage, ktory zaslania ten z jsdom
    // (testy padaly na "Cannot read properties of undefined (reading 'clear')").
    execArgv: ["--no-experimental-webstorage"],
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
