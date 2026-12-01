"use client";

import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { CATEGORIES } from "@/lib/labels";

// Read-only. tools.listPublic returns only name + category, so there is
// nothing about the owner here to leak even if this component changed.
export function PublicToolList() {
  const tools = useQuery(api.tools.listPublic);
  if (tools === undefined) return <p className="mt-4 text-sm text-muted">Loading tools…</p>;
  if (tools.length === 0) return <p className="mt-4 text-sm text-muted">Nothing listed yet. Be the first to lend something.</p>;
  return (
    <ul className="mt-4 divide-y divide-line border-y border-line">
      {tools.map((tool, i) => (
        <li key={i} className="flex items-baseline justify-between py-3">
          <span>{tool.name}</span>
          <span className="text-sm text-muted">{CATEGORIES[tool.category]}</span>
        </li>
      ))}
    </ul>
  );
}
