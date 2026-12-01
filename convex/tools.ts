import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { category, condition } from "./schema";
import { requireUser } from "./lib/auth";
import { scheduleNotification } from "./lib/notifications";

// Public landing page. No auth, so the return shape is deliberately tiny:
// name and category of tools that can be borrowed right now. No ids, no
// owner, no description.
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db.query("tools").collect();
    return tools.filter((t) => !t.onLoan).map((t) => ({ name: t.name, category: t.category }));
  },
});

export const list = query({
  args: { category: v.optional(category) },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const tools = args.category
      ? await ctx.db.query("tools").withIndex("by_category", (q) => q.eq("category", args.category!)).collect()
      : await ctx.db.query("tools").collect();
    const owners = new Map<Id<"users">, Doc<"users"> | null>();
    for (const t of tools) if (!owners.has(t.ownerId)) owners.set(t.ownerId, await ctx.db.get(t.ownerId));
    return tools.map((t) => {
      const owner = owners.get(t.ownerId);
      return {
        _id: t._id,
        name: t.name,
        category: t.category,
        condition: t.condition,
        description: t.description,
        onLoan: t.onLoan,
        isMine: t.ownerId === me._id,
        // First name level detail only; signed-in neighbours see who lends.
        ownerName: owner?.name ?? "Unknown",
        ownerTrusted: owner?.trustedLender ?? false,
      };
    });
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    return await ctx.db.query("tools").withIndex("by_owner", (q) => q.eq("ownerId", me._id)).collect();
  },
});

const toolFields = {
  name: v.string(),
  category,
  condition,
  description: v.string(),
};

function cleanToolInput(input: { name: string; description: string }) {
  const name = input.name.trim();
  const description = input.description.trim();
  if (name.length < 2 || name.length > 80) throw new ConvexError("Name must be 2 to 80 characters.");
  if (description.length > 500) throw new ConvexError("Description must be at most 500 characters.");
  return { name, description };
}

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    return await ctx.db.insert("tools", {
      ...args,
      ...cleanToolInput(args),
      ownerId: me._id,
      onLoan: false,
    });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...fields }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new ConvexError("Listing not found.");
    // Editing is owner-only. Admins moderate by removing, not by rewriting
    // someone else's listing.
    if (tool.ownerId !== me._id) throw new ConvexError("You can only edit your own listings.");
    await ctx.db.patch(toolId, { ...fields, ...cleanToolInput(fields) });
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new ConvexError("Listing not found.");
    const isOwner = tool.ownerId === me._id;
    if (!isOwner && me.role !== "admin") throw new ConvexError("You can only delete your own listings.");
    // An owner cannot pull a tool out from under an active borrower. An admin
    // can (moderation), and the loan history keeps the tool name snapshot.
    if (isOwner && tool.onLoan && me.role !== "admin") {
      throw new ConvexError("This tool is on loan. Mark it returned before deleting.");
    }
    await declineOpenRequests(ctx, toolId);
    await ctx.db.delete(toolId);
  },
});

async function declineOpenRequests(ctx: MutationCtx, toolId: Id<"tools">) {
  const loans = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", toolId)).collect();
  for (const loan of loans) {
    if (loan.status !== "pending") continue;
    await ctx.db.patch(loan._id, { status: "declined" });
    await scheduleNotification(ctx, loan._id, "declined");
  }
}
