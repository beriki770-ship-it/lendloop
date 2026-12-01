"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { LoanCard } from "@/components/loan-card";
import { CATEGORIES } from "@/lib/labels";
import { errorMessage } from "@/lib/errors";

// Every query and mutation used here checks the admin role in Convex. A
// non-admin who opens this URL gets errors from the server, not data.
export default function AdminPage() {
  const me = useQuery(api.users.me);
  if (me === undefined) return <p className="text-sm text-muted">Loading…</p>;
  if (me?.role !== "admin") return <p className="text-sm text-muted">This page is for admins.</p>;
  return <AdminPanels />;
}

function AdminPanels() {
  const users = useQuery(api.users.listForAdmin);
  const tools = useQuery(api.tools.list, {});
  const loans = useQuery(api.loans.all);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const remove = useMutation(api.tools.remove);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="space-y-12">
      {error && <p className="text-sm text-warn">{error}</p>}

      <section>
        <h1 className="font-display text-2xl font-semibold">Members</h1>
        <ul className="mt-4 divide-y divide-line border-y border-line">
          {users?.map((u) => (
            <li key={u._id} className="flex items-center justify-between py-2.5">
              <span>
                {u.name} {u.role === "admin" && <span className="text-xs text-muted">(admin)</span>}
              </span>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={u.trustedLender} onChange={(e) => run(() => setTrusted({ userId: u._id, trusted: e.target.checked }))} />
                Trusted Lender
              </label>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="font-display text-xl font-semibold">All listings</h2>
        <ul className="mt-4 divide-y divide-line border-y border-line">
          {tools?.map((t) => (
            <li key={t._id} className="flex items-center justify-between py-2.5">
              <span>
                {t.name} <span className="text-sm text-muted">· {CATEGORIES[t.category]} · {t.ownerName}</span>
              </span>
              <button
                className="btn-quiet text-warn"
                onClick={() => confirm(`Remove "${t.name}" from the board?`) && run(() => remove({ toolId: t._id }))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="font-display text-xl font-semibold">All loans</h2>
        <ul className="mt-4 space-y-3">
          {loans?.map((loan) => (
            <LoanCard key={loan._id} loan={loan} />
          ))}
        </ul>
      </section>
    </div>
  );
}
