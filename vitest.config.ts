import { defineConfig } from "vitest/config";

// Unit tests cover the pure logic (time grid, postcode areas, diary parsing,
// slot states, access rules). They run in Node, without the Cloudflare plugin.
export default defineConfig({
  test: { include: ["src/**/*.test.ts"], environment: "node" },
});
