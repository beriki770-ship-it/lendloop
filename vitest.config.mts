import { defineConfig } from "vitest/config";

// convex-test runs Convex functions in-process; edge-runtime matches the
// Convex runtime (Web Crypto, fetch) closely enough.
export default defineConfig({
  test: {
    environment: "edge-runtime",
    server: { deps: { inline: ["convex-test"] } },
  },
});
