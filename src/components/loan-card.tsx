import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";

type Loan = FunctionReturnType<typeof api.loans.myRequests>[number];

const STATUS_STYLE: Record<Loan["status"], string> = {
  pending: "bg-amber-100 text-amber-900",
  approved: "bg-accent-soft text-accent",
  declined: "bg-stone-200 text-stone-700",
  returned: "bg-stone-100 text-stone-600",
};

const ACTIVITY_LABEL: Record<Loan["activity"][number]["kind"], string> = {
  notification_sent: "Notification sent",
  notification_failed: "Notification failed",
  reminder_sent: "Reminder sent",
  reminder_failed: "Reminder failed",
};

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function ago(at: number): string {
  const minutes = Math.round((at - Date.now()) / 60_000);
  if (Math.abs(minutes) < 60) return rtf.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return rtf.format(hours, "hour");
  return rtf.format(Math.round(hours / 24), "day");
}

export function LoanCard({ loan, children }: { loan: Loan; children?: React.ReactNode }) {
  const who = [loan.borrowerName && `Borrower: ${loan.borrowerName}`, loan.ownerName && `Lender: ${loan.ownerName}`]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="rounded-lg border border-line bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium">{loan.toolName}</p>
          <p className="mt-0.5 text-sm text-muted">
            {loan.startDate} to {loan.endDate}
            {who && ` · ${who}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {loan.overdue && <span className="rounded px-2 py-0.5 text-xs font-medium text-warn ring-1 ring-warn/40">Overdue</span>}
          <span className={`rounded px-2 py-0.5 text-xs font-medium capitalize ${STATUS_STYLE[loan.status]}`}>{loan.status}</span>
        </div>
      </div>
      {loan.activity.length > 0 && (
        <ul className="mt-3 space-y-0.5 text-xs text-muted">
          {loan.activity.map((a, i) => (
            <li key={i} className={a.kind.endsWith("failed") ? "text-warn" : undefined}>
              {ACTIVITY_LABEL[a.kind]} {ago(a.at)}
            </li>
          ))}
        </ul>
      )}
      {children && <div className="mt-3 flex gap-2">{children}</div>}
    </li>
  );
}
