"use client";

import { useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { LoanCard } from "@/components/loan-card";

export default function MyRequestsPage() {
  const loans = useQuery(api.loans.myRequests);
  return (
    <div>
      <h1 className="font-display text-2xl font-semibold">My requests</h1>
      <p className="mt-1 text-sm text-muted">Things you asked to borrow.</p>
      {loans === undefined ? (
        <p className="mt-6 text-sm text-muted">Loading…</p>
      ) : loans.length === 0 ? (
        <p className="mt-6 text-sm text-muted">No requests yet. Find something under All tools.</p>
      ) : (
        <ul className="mt-6 space-y-3">
          {loans.map((loan) => (
            <LoanCard key={loan._id} loan={loan} />
          ))}
        </ul>
      )}
    </div>
  );
}
