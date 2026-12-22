import { defineConfig } from "vitest/config";

// vmThreads runs each test file in a VM context of a shared worker, which skips most of the per-file
// module loading: the suite went from ~16 s to ~4 s with the same tests. Every test here is
// node-environment (no jsdom), so nothing relies on a fresh process per file.
export default defineConfig({
  test: { pool: "vmThreads" },
});
