import { defineConfig } from "vitest/config";

/** Evals call Claude for real, so they cost money and never run with the tests. */
export default defineConfig({
  test: {
    environment: "node",
    include: ["evals/**/*.eval.ts"],
    maxConcurrency: 20,
    testTimeout: 300_000,
    hookTimeout: 600_000,
    retry: 1,
    reporters: ["dot"],
  },
});
