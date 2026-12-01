import type { AuthConfig } from "convex/server";

// Convex verifies the Clerk-issued JWT (signature, issuer and the "convex"
// audience) before any function runs; ctx.auth only ever holds a verified
// identity. CLERK_JWT_ISSUER_DOMAIN is the Clerk Frontend API URL, set as a
// Convex env var.
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
