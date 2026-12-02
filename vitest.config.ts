import { defineConfig } from "vitest/config";

// Unit tests run in plain Node: no Tauri window. Data modules run against a
// temporary in-memory database (src/test/memoryDb.ts), never the real notes.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // `npm run coverage` measures which lines of the logic code the tests run.
    // Only .ts files count: the screen components (.tsx) need a window and are
    // not unit tested, so they are left out of the number (decision 2026-12-02).
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/test/**", "src/**/*.d.ts"],
      // text: table in the terminal · html: browsable report in coverage/index.html
      // json-summary: the totals, read by the Checks workflow for the README badge
      reporter: ["text", "html", "json-summary"],
      reportsDirectory: "coverage",
    },
  },
});
