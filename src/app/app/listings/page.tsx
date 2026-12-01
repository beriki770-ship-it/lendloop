"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Doc } from "../../../../convex/_generated/dataModel";
import { CATEGORIES, CONDITIONS, type Category, type Condition } from "@/lib/labels";
import { errorMessage } from "@/lib/errors";

type Draft = { name: string; category: Category; condition: Condition; description: string };
const EMPTY: Draft = { name: "", category: "power_tools", condition: "good", description: "" };

export default function MyListingsPage() {
  const tools = useQuery(api.tools.mine);
  const remove = useMutation(api.tools.remove);
  const [editing, setEditing] = useState<Doc<"tools"> | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onDelete(tool: Doc<"tools">) {
    if (!confirm(`Delete "${tool.name}"? Open requests for it will be declined.`)) return;
    setError(null);
    try {
      await remove({ toolId: tool._id });
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="grid gap-10 md:grid-cols-[1fr_18rem]">
      <section>
        <h1 className="font-display text-2xl font-semibold">My listings</h1>
        {error && <p className="mt-3 text-sm text-warn">{error}</p>}
        {tools === undefined ? (
          <p className="mt-6 text-sm text-muted">Loading…</p>
        ) : tools.length === 0 ? (
          <p className="mt-6 text-sm text-muted">You have not listed anything yet. Add your first tool with the form.</p>
        ) : (
          <ul className="mt-6 space-y-3">
            {tools.map((tool) => (
              <li key={tool._id} className="flex items-start justify-between gap-3 rounded-lg border border-line bg-card p-4">
                <div>
                  <p className="font-medium">{tool.name}</p>
                  <p className="mt-0.5 text-sm text-muted">
                    {CATEGORIES[tool.category]} · {CONDITIONS[tool.condition]} · {tool.onLoan ? "On loan" : "Available"}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button className="btn-quiet" onClick={() => setEditing(tool)}>
                    Edit
                  </button>
                  <button className="btn-quiet text-warn" onClick={() => onDelete(tool)}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <aside>
        {/* key resets the form state when switching between new and edit */}
        <ToolForm key={editing?._id ?? "new"} tool={editing} onDone={() => setEditing(null)} />
      </aside>
    </div>
  );
}

function ToolForm({ tool, onDone }: { tool: Doc<"tools"> | null; onDone: () => void }) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const [draft, setDraft] = useState<Draft>(tool ? { name: tool.name, category: tool.category, condition: tool.condition, description: tool.description } : EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (tool) await update({ toolId: tool._id, ...draft });
      else await create(draft);
      setDraft(EMPTY);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg border border-line bg-card p-4">
      <h2 className="font-medium">{tool ? "Edit listing" : "Lend something"}</h2>
      <label className="block text-sm">
        Name
        <input className="field mt-1" value={draft.name} onChange={(e) => set("name", e.target.value)} required minLength={2} maxLength={80} placeholder="Cordless drill" />
      </label>
      <label className="block text-sm">
        Category
        <select className="field mt-1" value={draft.category} onChange={(e) => set("category", e.target.value as Category)}>
          {Object.entries(CATEGORIES).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        Condition
        <select className="field mt-1" value={draft.condition} onChange={(e) => set("condition", e.target.value as Condition)}>
          {Object.entries(CONDITIONS).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        Short description
        <textarea className="field mt-1" rows={3} maxLength={500} value={draft.description} onChange={(e) => set("description", e.target.value)} placeholder="Two batteries, bits included." />
      </label>
      {error && <p className="text-sm text-warn">{error}</p>}
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy}>
          {tool ? "Save changes" : "Add listing"}
        </button>
        {tool && (
          <button type="button" className="btn-quiet" onClick={onDone}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
