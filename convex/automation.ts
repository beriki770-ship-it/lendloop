import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";

// Loans still out after their end date, minus the ones already reminded
// today. Only what the reminder email needs leaves Convex.
export const overdueLoans = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", today))
      .collect();
    const result = [];
    for (const loan of loans) {
      const done = await ctx.db
        .query("automationEvents")
        .withIndex("by_key", (q) => q.eq("idempotencyKey", `${loan._id}:${today}`))
        .unique();
      if (done?.kind === "reminder_sent") continue;
      const borrower = await ctx.db.get(loan.borrowerId);
      if (!borrower?.email) continue;
      result.push({
        loanId: loan._id,
        reminderDate: today,
        borrowerName: borrower.name,
        borrowerEmail: borrower.email,
        toolName: loan.toolName,
        endDate: loan.endDate,
        daysOverdue: Math.round((Date.parse(today) - Date.parse(loan.endDate)) / 86_400_000),
      });
    }
    return result;
  },
});

// Write-back from n8n. Idempotent on `${loanId}:${reminderDate}`: a retried
// or replayed call never creates a second record. A later "sent" upgrades an
// earlier "failed" for the same day (n8n retried and it worked).
export const recordReminder = internalMutation({
  args: { loanId: v.string(), reminderDate: v.string(), status: v.union(v.literal("sent"), v.literal("failed")), detail: v.optional(v.string()) },
  handler: async (ctx, { loanId, reminderDate, status, detail }) => {
    const id = ctx.db.normalizeId("loans", loanId);
    if (!id || !(await ctx.db.get(id))) return { result: "unknown_loan" as const };
    const idempotencyKey = `${id}:${reminderDate}`;
    const kind = status === "sent" ? "reminder_sent" : "reminder_failed";
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", idempotencyKey))
      .unique();
    if (existing) {
      if (existing.kind === "reminder_failed" && kind === "reminder_sent") {
        await ctx.db.patch(existing._id, { kind, detail, at: Date.now() });
        return { result: "updated" as const };
      }
      return { result: "duplicate" as const };
    }
    await ctx.db.insert("automationEvents", { loanId: id, kind, idempotencyKey, detail, at: Date.now() });
    return { result: "created" as const };
  },
});
