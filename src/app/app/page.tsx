"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { CATEGORIES, CONDITIONS, type Category } from "@/lib/labels";
import { errorMessage } from "@/lib/errors";

export default function AllToolsPage() {
  const [category, setCategory] = useState<Category | "">("");
  const tools = useQuery(api.tools.list, category ? { category } : {});

  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-display text-2xl font-semibold">All tools</h1>
        <label className="flex items-center gap-2 text-sm text-muted">
          Category
          <select className="field w-auto" value={category} onChange={(e) => setCategory(e.target.value as Category | "")}>
            <option value="">All</option>
            {Object.entries(CATEGORIES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {tools === undefined ? (
        <p className="mt-6 text-sm text-muted">Loading…</p>
      ) : tools.length === 0 ? (
        <p className="mt-6 text-sm text-muted">No tools in this category yet.</p>
      ) : (
        <ul className="mt-6 space-y-3">
          {tools.map((tool) => (
            <li key={tool._id} className="rounded-lg border border-line bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{tool.name}</p>
                  <p className="mt-0.5 text-sm text-muted">
                    {CATEGORIES[tool.category]} · {CONDITIONS[tool.condition]} · {tool.isMine ? "Your listing" : tool.ownerName}
                    {tool.ownerTrusted && <span className="ml-2 rounded bg-accent-soft px-1.5 py-0.5 text-xs text-accent">Trusted Lender</span>}
                  </p>
                  {tool.description && <p className="mt-2 text-sm">{tool.description}</p>}
                </div>
                <span className={`rounded px-2 py-0.5 text-xs font-medium ${tool.onLoan ? "bg-stone-200 text-stone-700" : "bg-accent-soft text-accent"}`}>
                  {tool.onLoan ? "On loan" : "Available"}
                </span>
              </div>
              {!tool.isMine && <RequestForm toolId={tool._id} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RequestForm({ toolId }: { toolId: Id<"tools"> }) {
  const request = useMutation(api.loans.request);
  const today = new Date().toISOString().slice(0, 10);
  const [startDate, setStart] = useState(today);
  const [endDate, setEnd] = useState(today);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await request({ toolId, startDate, endDate });
      setMessage({ ok: true, text: "Request sent. The owner gets a notification." });
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-3">
      <label className="text-xs text-muted">
        From
        <input type="date" className="field mt-1" min={today} value={startDate} onChange={(e) => setStart(e.target.value)} required />
      </label>
      <label className="text-xs text-muted">
        To
        <input type="date" className="field mt-1" min={startDate} value={endDate} onChange={(e) => setEnd(e.target.value)} required />
      </label>
      <button className="btn-quiet" disabled={busy}>
        Request to borrow
      </button>
      {message && (
        <p role="status" className={`w-full text-sm ${message.ok ? "text-accent" : "text-warn"}`}>
          {message.text}
        </p>
      )}
    </form>
  );
}
