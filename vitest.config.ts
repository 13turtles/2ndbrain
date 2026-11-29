import { defineConfig } from "vitest/config";

// Unit tests run in plain Node: they cover pure logic only (no Tauri, no database).
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
