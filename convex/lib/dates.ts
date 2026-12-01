// Dates are plain YYYY-MM-DD strings in UTC. Good enough for a
// neighbourhood board, and they sort and compare as strings.
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// The regex alone accepts "2026-13-45"; a round trip through Date rejects
// anything that is not a real calendar day.
export function isIsoDate(s: string): boolean {
  if (!ISO_DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function todayUtc(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}
