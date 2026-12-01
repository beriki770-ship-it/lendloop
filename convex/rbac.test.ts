import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";
import { sign } from "./lib/hmac";

const modules = import.meta.glob("./**/*.ts");

// Three people: an admin, a lender (Olivia) and a borrower (Ben), plus a
// stranger (Sam) who has nothing to do with the loan.
async function setup() {
  process.env.ADMIN_CLERK_USER_IDS = "user_admin";
  const t = convexTest(schema, modules);
  const as = (subject: string, name: string) => t.withIdentity({ subject, name, email: `${subject}@example.test` });
  const admin = as("user_admin", "Ada Admin");
  const olivia = as("user_olivia", "Olivia");
  const ben = as("user_ben", "Ben");
  const sam = as("user_sam", "Sam");
  for (const u of [admin, olivia, ben, sam]) await u.mutation(api.users.ensureMe, {});
  const toolId = await olivia.mutation(api.tools.create, {
    name: "Cordless drill",
    category: "power_tools",
    condition: "good",
    description: "Two batteries",
  });
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const loanId = await ben.mutation(api.loans.request, { toolId, startDate: tomorrow, endDate: tomorrow });
  return { t, admin, olivia, ben, sam, toolId, loanId };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("ownership is enforced in Convex", () => {
  test("only the tool owner can approve, decline or mark returned", async () => {
    const { olivia, ben, sam, loanId } = await setup();
    await expect(sam.mutation(api.loans.decide, { loanId, approve: true })).rejects.toThrow(/Only the owner/);
    // The borrower cannot approve their own request either.
    await expect(ben.mutation(api.loans.decide, { loanId, approve: true })).rejects.toThrow(/Only the owner/);
    await olivia.mutation(api.loans.decide, { loanId, approve: true });
    await expect(ben.mutation(api.loans.markReturned, { loanId })).rejects.toThrow(/Only the owner/);
    await expect(sam.mutation(api.loans.markReturned, { loanId })).rejects.toThrow(/Only the owner/);
    await olivia.mutation(api.loans.markReturned, { loanId });
  });

  test("non-owners cannot edit or delete a listing", async () => {
    const { ben, toolId } = await setup();
    await expect(
      ben.mutation(api.tools.update, { toolId, name: "Mine now", category: "garden", condition: "worn", description: "" }),
    ).rejects.toThrow(/your own listings/);
    await expect(ben.mutation(api.tools.remove, { toolId })).rejects.toThrow(/your own listings/);
  });

  test("an admin cannot rewrite someone else's listing", async () => {
    const { admin, toolId } = await setup();
    await expect(
      admin.mutation(api.tools.update, { toolId, name: "Edited", category: "garden", condition: "worn", description: "" }),
    ).rejects.toThrow(/your own listings/);
  });

  test("signed-out callers are rejected", async () => {
    const { t, toolId } = await setup();
    await expect(
      t.mutation(api.tools.create, { name: "Saw", category: "hand_tools", condition: "good", description: "" }),
    ).rejects.toThrow(/signed in/);
    await expect(t.query(api.tools.list, {})).rejects.toThrow(/signed in/);
    await expect(t.mutation(api.tools.remove, { toolId })).rejects.toThrow(/signed in/);
  });

  test("impossible calendar dates are rejected", async () => {
    const { ben, toolId } = await setup();
    await expect(ben.mutation(api.loans.request, { toolId, startDate: "2099-01-01", endDate: "2099-99-99" })).rejects.toThrow(/YYYY-MM-DD/);
  });

  test("you cannot borrow your own tool", async () => {
    const { olivia, toolId } = await setup();
    const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    await expect(olivia.mutation(api.loans.request, { toolId, startDate: day, endDate: day })).rejects.toThrow(/own tool/);
  });
});

describe("admin-only actions", () => {
  test("a non-admin cannot remove another user's listing", async () => {
    const { sam, toolId } = await setup();
    await expect(sam.mutation(api.tools.remove, { toolId })).rejects.toThrow(/your own listings/);
  });

  test("a non-admin cannot set Trusted Lender, list users or see all loans", async () => {
    const { olivia, ben } = await setup();
    const me = await olivia.query(api.users.me, {});
    await expect(ben.mutation(api.users.setTrustedLender, { userId: me!._id, trusted: true })).rejects.toThrow(/Admins only/);
    // Not even for themselves.
    await expect(olivia.mutation(api.users.setTrustedLender, { userId: me!._id, trusted: true })).rejects.toThrow(/Admins only/);
    await expect(ben.query(api.users.listForAdmin, {})).rejects.toThrow(/Admins only/);
    await expect(ben.query(api.loans.all, {})).rejects.toThrow(/Admins only/);
  });

  test("an admin can set Trusted Lender and remove any listing", async () => {
    const { admin, olivia, ben, toolId, loanId } = await setup();
    const me = await olivia.query(api.users.me, {});
    await admin.mutation(api.users.setTrustedLender, { userId: me!._id, trusted: true });
    expect((await olivia.query(api.users.me, {}))!.trustedLender).toBe(true);
    await admin.mutation(api.tools.remove, { toolId });
    expect(await olivia.query(api.tools.mine, {})).toHaveLength(0);
    // The pending request was declined, not left dangling.
    const [req] = await ben.query(api.loans.myRequests, {});
    expect(req._id).toBe(loanId);
    expect(req.status).toBe("declined");
  });

  test("the admin role comes from the server allowlist, not the caller", async () => {
    const { ben } = await setup();
    expect((await ben.query(api.users.me, {}))!.role).toBe("user");
  });
});

describe("data minimisation", () => {
  test("the public list returns only name and category", async () => {
    const { t } = await setup();
    const tools = await t.query(api.tools.listPublic, {});
    expect(tools).toEqual([{ name: "Cordless drill", category: "power_tools" }]);
  });

  test("borrowers see the lender's name but no email", async () => {
    const { ben } = await setup();
    const [req] = await ben.query(api.loans.myRequests, {});
    expect(JSON.stringify(req)).not.toContain("@");
  });
});

describe("n8n write-back", () => {
  test("reminder write-back is idempotent per loan and day", async () => {
    const { t, loanId } = await setup();
    const args = { loanId, reminderDate: "2026-12-01" };
    expect(await t.mutation(internal.automation.recordReminder, { ...args, status: "failed", detail: "smtp down" })).toEqual({ result: "created" });
    expect(await t.mutation(internal.automation.recordReminder, { ...args, status: "failed" })).toEqual({ result: "duplicate" });
    expect(await t.mutation(internal.automation.recordReminder, { ...args, status: "sent" })).toEqual({ result: "updated" });
    expect(await t.mutation(internal.automation.recordReminder, { ...args, status: "sent" })).toEqual({ result: "duplicate" });
    const events = await t.run((ctx) => ctx.db.query("automationEvents").collect());
    expect(events.filter((e) => e.idempotencyKey)).toHaveLength(1);
  });

  test("the HTTP endpoint rejects unsigned, tampered and stale calls", async () => {
    const { t, loanId } = await setup();
    process.env.N8N_TO_CONVEX_SECRET = "test-secret";
    const body = JSON.stringify({ loanId, reminderDate: "2026-12-01", status: "sent" });
    const now = Math.floor(Date.now() / 1000).toString();
    const signed = async (ts: string, b: string) => ({
      "x-lendloop-timestamp": ts,
      "x-lendloop-signature": await sign("test-secret", ts, "POST", "/n8n/reminders", b),
    });

    expect((await t.fetch("/n8n/reminders", { method: "POST", body })).status).toBe(401);
    const tampered = body.replace("sent", "failed");
    expect((await t.fetch("/n8n/reminders", { method: "POST", body: tampered, headers: await signed(now, body) })).status).toBe(401);
    const stale = (Number(now) - 600).toString();
    expect((await t.fetch("/n8n/reminders", { method: "POST", body, headers: await signed(stale, body) })).status).toBe(401);

    const ok = await t.fetch("/n8n/reminders", { method: "POST", body, headers: await signed(now, body) });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ result: "created" });
    // A retry of the exact same request is accepted but changes nothing.
    const retry = await t.fetch("/n8n/reminders", { method: "POST", body, headers: await signed(now, body) });
    expect(await retry.json()).toEqual({ result: "duplicate" });
  });
});
