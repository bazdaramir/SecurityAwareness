import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "domain", root: "packages/domain", include: ["test/**/*.test.ts"] } },
      { test: { name: "content", root: "packages/content", include: ["test/**/*.test.ts"] } },
    ],
  },
});
