"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { LoanCard } from "@/components/loan-card";
import { errorMessage } from "@/lib/errors";

export default function IncomingRequestsPage() {
  const loans = useQuery(api.loans.incoming);
  const decide = useMutation(api.loans.decide);
  const markReturned = useMutation(api.loans.markReturned);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  const approve = (loanId: Id<"loans">, yes: boolean) => run(() => decide({ loanId, approve: yes }));

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold">Incoming requests</h1>
      <p className="mt-1 text-sm text-muted">Neighbours asking to borrow your tools.</p>
      {error && <p className="mt-3 text-sm text-warn">{error}</p>}
      {loans === undefined ? (
        <p className="mt-6 text-sm text-muted">Loading…</p>
      ) : loans.length === 0 ? (
        <p className="mt-6 text-sm text-muted">No requests for your tools yet.</p>
      ) : (
        <ul className="mt-6 space-y-3">
          {loans.map((loan) => (
            <LoanCard key={loan._id} loan={loan}>
              {loan.status === "pending" && (
                <>
                  <button className="btn-primary" onClick={() => approve(loan._id, true)}>
                    Approve
                  </button>
                  <button className="btn-quiet" onClick={() => approve(loan._id, false)}>
                    Decline
                  </button>
                </>
              )}
              {loan.status === "approved" && (
                <button className="btn-quiet" onClick={() => run(() => markReturned({ loanId: loan._id }))}>
                  Mark returned
                </button>
              )}
            </LoanCard>
          ))}
        </ul>
      )}
    </div>
  );
}
