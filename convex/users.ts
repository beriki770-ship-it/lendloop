import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getCurrentUser, isAllowlistedAdmin, requireAdmin } from "./lib/auth";

// Called by the client right after sign-in. Creates the user row on first
// visit and re-syncs the role from the admin allowlist on every visit, so
// removing someone from ADMIN_CLERK_USER_IDS takes effect on their next load.
export const ensureMe = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("You need to be signed in.");
    const role = isAllowlistedAdmin(identity.subject) ? "admin" : "user";
    const name = identity.name ?? identity.givenName ?? "Neighbour";
    const existing = await getCurrentUser(ctx);
    if (existing) {
      await ctx.db.patch(existing._id, { role, name, email: identity.email });
      return existing._id;
    }
    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      name,
      email: identity.email,
      role,
      trustedLender: false,
    });
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    return { _id: user._id, name: user.name, role: user.role, trustedLender: user.trustedLender };
  },
});

export const listForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").collect();
    // Emails stay out of the UI on purpose: the admin needs names and the
    // trust flag to moderate, not contact details.
    return users.map((u) => ({ _id: u._id, name: u.name, role: u.role, trustedLender: u.trustedLender }));
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    const target = await ctx.db.get(userId);
    if (!target) throw new ConvexError("User not found.");
    await ctx.db.patch(userId, { trustedLender: trusted });
  },
});
