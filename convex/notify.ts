import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { sign } from "./lib/hmac";

const MAX_ATTEMPTS = 5;
const loanEvent = v.union(v.literal("requested"), v.literal("approved"), v.literal("declined"), v.literal("returned"));

// Builds the smallest payload n8n needs to send one message. The lender gets
// "someone asked for your drill", the borrower gets the decision. No ids of
// users, no phone numbers, no descriptions.
export const payloadFor = internalQuery({
  args: { loanId: v.id("loans"), event: loanEvent },
  handler: async (ctx, { loanId, event }) => {
    const loan = await ctx.db.get(loanId);
    if (!loan) return null;
    const recipientId = event === "requested" ? loan.ownerId : loan.borrowerId;
    const otherId = event === "requested" ? loan.borrowerId : loan.ownerId;
    const recipient = await ctx.db.get(recipientId);
    const other = await ctx.db.get(otherId);
    if (!recipient) return null;
    return {
      event,
      loanId,
      recipient: { name: recipient.name, email: recipient.email ?? null },
      otherPartyName: other?.name ?? "A neighbour",
      toolName: loan.toolName,
      startDate: loan.startDate,
      endDate: loan.endDate,
      status: loan.status,
    };
  },
});

export const recordEvent = internalMutation({
  args: {
    loanId: v.id("loans"),
    kind: v.union(v.literal("notification_sent"), v.literal("notification_failed")),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("automationEvents", { ...args, at: Date.now() });
  },
});

export const sendLoanEvent = internalAction({
  args: { loanId: v.id("loans"), event: loanEvent, attempt: v.number(), eventId: v.optional(v.string()) },
  handler: async (ctx, { loanId, event, attempt, eventId }) => {
    const url = process.env.N8N_REQUEST_WEBHOOK_URL;
    const secret = process.env.CONVEX_TO_N8N_SECRET;
    if (!url || !secret) {
      // Misconfiguration is not retryable; make it visible on the loan.
      await ctx.runMutation(internal.notify.recordEvent, { loanId, kind: "notification_failed", detail: "n8n webhook not configured" });
      return;
    }
    const payload = await ctx.runQuery(internal.notify.payloadFor, { loanId, event });
    if (!payload) return;
    if (!payload.recipient.email) {
      await ctx.runMutation(internal.notify.recordEvent, { loanId, kind: "notification_failed", detail: "recipient has no email" });
      return;
    }

    // Stable across retries so n8n can de-duplicate if a response got lost
    // after the email was already sent.
    const id = eventId ?? crypto.randomUUID();
    const body = JSON.stringify({ eventId: id, ...payload });
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const path = new URL(url).pathname;

    let error: string | null = null;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lendloop-timestamp": timestamp,
          "x-lendloop-signature": await sign(secret, timestamp, "POST", path, body),
        },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) error = `n8n responded ${res.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }

    if (!error) {
      await ctx.runMutation(internal.notify.recordEvent, { loanId, kind: "notification_sent", detail: event });
      return;
    }
    if (attempt < MAX_ATTEMPTS) {
      // Exponential backoff: 2s, 4s, 8s, 16s.
      await ctx.scheduler.runAfter(1000 * 2 ** attempt, internal.notify.sendLoanEvent, {
        loanId,
        event,
        attempt: attempt + 1,
        eventId: id,
      });
      return;
    }
    console.error(`Notification for loan ${loanId} (${event}) failed after ${attempt} attempts: ${error}`);
    await ctx.runMutation(internal.notify.recordEvent, { loanId, kind: "notification_failed", detail: `${event}: ${error}` });
  },
});
