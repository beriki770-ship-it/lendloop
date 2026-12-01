// End-to-end smoke test against the real local stack: Clerk dev instance,
// local Convex backend, n8n + Mailpit in Docker.
//
// It creates two throwaway Clerk users through the Clerk Backend API, mints
// real "convex" JWTs for them, and drives the app through Convex exactly like
// the browser would. Then it checks that n8n delivered the emails.
//
//   node --env-file=.env.local scripts/e2e-smoke.mjs
//
// Needs CLERK_SECRET_KEY and NEXT_PUBLIC_CONVEX_URL (both in .env.local).
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";

const CLERK = "https://api.clerk.com/v1";
const MAILPIT = "http://localhost:8025/api/v1";
const run = Date.now().toString(36);

async function clerk(path, body) {
  const res = await fetch(`${CLERK}${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`, "content-type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Clerk ${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

async function signedInClient(firstName) {
  const user = await clerk("/users", {
    email_address: [`${firstName.toLowerCase()}-${run}@example.com`],
    first_name: firstName,
    last_name: "Test",
    skip_password_requirement: true,
  });
  const session = await clerk("/sessions", { user_id: user.id });
  const { jwt } = await clerk(`/sessions/${session.id}/tokens/convex`, {});
  const client = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL);
  client.setAuth(jwt);
  await client.mutation(api.users.ensureMe, {});
  return { client, user };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function mailTo(address) {
  for (let i = 0; i < 20; i++) {
    const { messages } = await (await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:${address}`)}`)).json();
    if (messages.length) return messages;
    await sleep(1000);
  }
  return [];
}

function check(label, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
  if (!ok) process.exitCode = 1;
}

const lender = await signedInClient("Olivia");
const borrower = await signedInClient("Ben");
const lenderEmail = lender.user.email_addresses[0].email_address;
const borrowerEmail = borrower.user.email_addresses[0].email_address;

// Unauthenticated access is rejected by Convex, not just hidden in the UI.
const anon = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL);
check("anonymous create is rejected", await anon.mutation(api.tools.create, { name: "x", category: "other", condition: "good", description: "" }).then(() => false, () => true));

const toolId = await lender.client.mutation(api.tools.create, {
  name: `Hedge trimmer ${run}`,
  category: "garden",
  condition: "good",
  description: "Electric, 60 cm blade",
});
const pub = await anon.query(api.tools.listPublic, {});
check("public list has only name + category", pub.every((t) => Object.keys(t).sort().join() === "category,name"));

const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const loanId = await borrower.client.mutation(api.loans.request, { toolId, startDate: day, endDate: day });
check("lender got the request email via n8n", (await mailTo(lenderEmail)).length === 1, lenderEmail);

check(
  "borrower cannot approve their own request",
  await borrower.client.mutation(api.loans.decide, { loanId, approve: true }).then(() => false, () => true),
);
await lender.client.mutation(api.loans.decide, { loanId, approve: true });
check("borrower got the approval email via n8n", (await mailTo(borrowerEmail)).length === 1, borrowerEmail);

await sleep(1500);
const [mine] = await borrower.client.query(api.loans.myRequests, {});
check("loan shows automation activity", mine.activity.some((a) => a.kind === "notification_sent"), JSON.stringify(mine.activity.map((a) => a.kind)));

console.log(JSON.stringify({ loanId, toolId, lenderEmail, borrowerEmail }));
