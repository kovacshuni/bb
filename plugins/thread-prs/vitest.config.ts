import { defineConfig } from "vitest/config";

// Domain tests are pure and need none of bb's test setup.
export default defineConfig({
  test: {
    silent: "passed-only",
    name: "bb-plugin-thread-prs",
    include: ["domain/**/*.test.ts"],
    exclude: ["node_modules/**"],
  },
});
