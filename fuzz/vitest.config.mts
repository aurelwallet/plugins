import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Every plugin's recipes on messages made from their fixtures.
export default defineConfig({
  test: {
    root: path.dirname(fileURLToPath(import.meta.url)),
    include: ["*.fuzz.ts"],
    testTimeout: 0,
  },
});
