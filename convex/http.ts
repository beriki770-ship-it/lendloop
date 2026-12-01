import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { verify } from "./lib/hmac";
import { ISO_DATE, todayUtc } from "./lib/dates";

// Endpoints called by n8n. Both require an HMAC signature made with
// N8N_TO_CONVEX_SECRET (see lib/hmac.ts for the format).

const http = httpRouter();

async function checkSignature(request: Request, body: string): Promise<Response | null> {
  const secret = process.env.N8N_TO_CONVEX_SECRET;
  if (!secret) return new Response("Not configured", { status: 503 });
  const result = await verify({
    secret,
    timestamp: request.headers.get("x-lendloop-timestamp"),
    signature: request.headers.get("x-lendloop-signature"),
    method: request.method,
    path: new URL(request.url).pathname,
    body,
  });
  // Same 401 for every failure reason; the reason only goes to the log.
  if (!result.ok) {
    console.warn(`Rejected n8n call to ${new URL(request.url).pathname}: ${result.reason}`);
    return new Response("Unauthorized", { status: 401 });
  }
  return null;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

http.route({
  path: "/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const denied = await checkSignature(request, "");
    if (denied) return denied;
    const loans = await ctx.runQuery(internal.automation.overdueLoans, { today: todayUtc() });
    return json({ loans });
  }),
});

http.route({
  path: "/n8n/reminders",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = await request.text();
    const denied = await checkSignature(request, body);
    if (denied) return denied;

    let input: { loanId?: unknown; reminderDate?: unknown; status?: unknown; detail?: unknown };
    try {
      input = JSON.parse(body);
    } catch {
      return json({ error: "invalid JSON" }, 400);
    }
    const { loanId, reminderDate, status, detail } = input;
    if (
      typeof loanId !== "string" ||
      typeof reminderDate !== "string" ||
      !ISO_DATE.test(reminderDate) ||
      (status !== "sent" && status !== "failed")
    ) {
      return json({ error: "expected { loanId, reminderDate: YYYY-MM-DD, status: sent|failed }" }, 400);
    }
    const outcome = await ctx.runMutation(internal.automation.recordReminder, {
      loanId,
      reminderDate,
      status,
      detail: typeof detail === "string" ? detail.slice(0, 300) : undefined,
    });
    if (outcome.result === "unknown_loan") return json({ error: "unknown loan" }, 404);
    return json(outcome);
  }),
});

export default http;
