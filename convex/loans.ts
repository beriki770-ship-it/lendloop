import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { requireAdmin, requireUser } from "./lib/auth";
import { isIsoDate, todayUtc } from "./lib/dates";
import { scheduleNotification } from "./lib/notifications";

const MAX_LOAN_DAYS = 30;

function overlaps(a: { startDate: string; endDate: string }, b: { startDate: string; endDate: string }) {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new ConvexError("Listing not found.");
    if (tool.ownerId === me._id) throw new ConvexError("You cannot borrow your own tool.");
    if (!isIsoDate(startDate) || !isIsoDate(endDate)) throw new ConvexError("Dates must be YYYY-MM-DD.");
    if (startDate < todayUtc()) throw new ConvexError("Start date cannot be in the past.");
    if (endDate < startDate) throw new ConvexError("End date must be on or after the start date.");
    const days = (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000 + 1;
    if (days > MAX_LOAN_DAYS) throw new ConvexError(`Loans are limited to ${MAX_LOAN_DAYS} days.`);

    const existing = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", toolId)).collect();
    if (existing.some((l) => l.borrowerId === me._id && l.status === "pending")) {
      throw new ConvexError("You already have an open request for this tool.");
    }
    if (existing.some((l) => l.status === "approved" && overlaps(l, { startDate, endDate }))) {
      throw new ConvexError("The tool is already lent out for some of those dates.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      toolName: tool.name,
      ownerId: tool.ownerId,
      borrowerId: me._id,
      startDate,
      endDate,
      status: "pending",
    });
    await scheduleNotification(ctx, loanId, "requested");
    return loanId;
  },
});

// Approve and decline are lender actions: only the owner of the tool.
export const decide = mutation({
  args: { loanId: v.id("loans"), approve: v.boolean() },
  handler: async (ctx, { loanId, approve }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) throw new ConvexError("Request not found.");
    if (loan.ownerId !== me._id) throw new ConvexError("Only the owner of the tool can decide on this request.");
    if (loan.status !== "pending") throw new ConvexError("This request has already been handled.");

    if (approve) {
      const tool = await ctx.db.get(loan.toolId);
      if (!tool) throw new ConvexError("The listing was removed.");
      const others = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", loan.toolId)).collect();
      if (others.some((l) => l.status === "approved" && overlaps(l, loan))) {
        throw new ConvexError("You already approved another loan for those dates.");
      }
      await ctx.db.patch(loanId, { status: "approved" });
      await ctx.db.patch(loan.toolId, { onLoan: true });
    } else {
      await ctx.db.patch(loanId, { status: "declined" });
    }
    await scheduleNotification(ctx, loanId, approve ? "approved" : "declined");
  },
});

// The lender confirms the tool is back. The borrower cannot, otherwise a
// borrower could close a loan for a tool that never came back.
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) throw new ConvexError("Loan not found.");
    if (loan.ownerId !== me._id) throw new ConvexError("Only the owner of the tool can mark it returned.");
    if (loan.status !== "approved") throw new ConvexError("Only an active loan can be marked returned.");
    await ctx.db.patch(loanId, { status: "returned" });
    if (await ctx.db.get(loan.toolId)) {
      // Another approved loan for the same tool keeps it "on loan".
      const others = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", loan.toolId)).collect();
      const stillOut = others.some((l) => l._id !== loanId && l.status === "approved");
      await ctx.db.patch(loan.toolId, { onLoan: stillOut });
    }
    await scheduleNotification(ctx, loanId, "returned");
  },
});

// Shapes a loan for the UI: the counterpart's name, never their email, plus
// the latest automation activity.
async function present(ctx: QueryCtx, loan: Doc<"loans">, counterpart: "owner" | "borrower" | "both") {
  const owner = counterpart !== "borrower" ? await ctx.db.get(loan.ownerId) : null;
  const borrower = counterpart !== "owner" ? await ctx.db.get(loan.borrowerId) : null;
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
    .order("desc")
    .take(3);
  return {
    _id: loan._id,
    toolName: loan.toolName,
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    overdue: loan.status === "approved" && loan.endDate < todayUtc(),
    ownerName: owner?.name,
    borrowerName: borrower?.name,
    activity: events.map((e) => ({ kind: e.kind, at: e.at })),
  };
}

export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db.query("loans").withIndex("by_borrower", (q) => q.eq("borrowerId", me._id)).order("desc").collect();
    return Promise.all(loans.map((l) => present(ctx, l, "owner")));
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db.query("loans").withIndex("by_owner", (q) => q.eq("ownerId", me._id)).order("desc").collect();
    return Promise.all(loans.map((l) => present(ctx, l, "borrower")));
  },
});

export const all = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(200);
    return Promise.all(loans.map((l) => present(ctx, l, "both")));
  },
});
