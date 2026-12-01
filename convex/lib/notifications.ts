import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";

export type LoanEvent = "requested" | "approved" | "declined" | "returned";

// Notifications run after the mutation commits, in an action, so a slow or
// down n8n never blocks or rolls back the user's request.
export async function scheduleNotification(ctx: MutationCtx, loanId: Id<"loans">, event: LoanEvent) {
  await ctx.scheduler.runAfter(0, internal.notify.sendLoanEvent, { loanId, event, attempt: 1 });
}
