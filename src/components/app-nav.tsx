"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";

const LINKS = [
  { href: "/app", label: "All tools" },
  { href: "/app/listings", label: "My listings" },
  { href: "/app/requests", label: "My requests" },
  { href: "/app/incoming", label: "Incoming requests" },
];

export function AppNav() {
  const pathname = usePathname();
  const me = useQuery(api.users.me);
  // Hiding the link is cosmetic; users.listForAdmin and friends check the
  // role on the server.
  const links = me?.role === "admin" ? [...LINKS, { href: "/app/admin", label: "Admin" }] : LINKS;
  return (
    <nav className="mt-6 flex flex-wrap gap-1 border-b border-line">
      {links.map((l) => {
        const active = pathname === l.href;
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${active ? "border-accent font-medium text-ink" : "border-transparent text-muted hover:text-ink"}`}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
