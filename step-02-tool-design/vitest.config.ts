import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

/**
 * Run the tests inside the real Workers runtime (workerd), not Node.
 * That way the test exercises the same code that will be deployed.
 * The Worker's settings come from wrangler.jsonc, and the local KV
 * namespace comes from the same file.
 */
export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
    }),
  ],
  test: {
    // The first request in workerd has a cold start. On a slow machine that
    // start can pass the default 5 second limit. 30 seconds is enough.
    testTimeout: 30_000,
  },
});
