"use client";

import { useEffect, useState } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";

// Creates the Convex user row on first visit (and re-syncs the role), then
// renders the app. Queries that need a user would throw before this runs.
export function EnsureUser({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const ensureMe = useMutation(api.users.ensureMe);
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isAuthenticated) ensureMe().catch((e: Error) => setError(e.message));
  }, [isAuthenticated, ensureMe]);

  if (error) return <p className="mt-8 text-warn">Could not set up your account: {error}</p>;
  if (isLoading || (isAuthenticated && !me)) return <p className="mt-8 text-sm text-muted">Loading…</p>;
  if (!isAuthenticated) {
    return (
      <p className="mt-8 text-sm text-warn">
        Signed in, but the backend did not accept the session. Check the Clerk &quot;convex&quot; token setup in the README.
      </p>
    );
  }
  return <>{children}</>;
}
