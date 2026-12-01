// Dates are plain YYYY-MM-DD strings in UTC. Good enough for a
// neighbourhood board, and they sort and compare as strings.
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function todayUtc(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}
