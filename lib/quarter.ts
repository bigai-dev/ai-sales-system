export type Range = "week" | "month" | "quarter";

export function parseRange(v: string | string[] | undefined): Range {
  const s = Array.isArray(v) ? v[0] : v;
  return s === "week" || s === "month" ? s : "quarter";
}

// Week / month / quarter boundaries are worked out on the Malaysia calendar
// (UTC+8), so a deal won at 7am on the 1st counts in the new month.
const KL_OFFSET_MS = 8 * 60 * 60 * 1000;

export function rangeStartMs(range: Range, d = new Date()): number {
  const kl = new Date(d.getTime() + KL_OFFSET_MS); // read with getUTC* = Malaysia wall clock
  const y = kl.getUTCFullYear();
  const m = kl.getUTCMonth();
  const day = kl.getUTCDate();
  switch (range) {
    case "week": {
      // ISO week: Monday as first day
      const dow = kl.getUTCDay();
      const monday = day - ((dow + 6) % 7);
      return Date.UTC(y, m, monday) - KL_OFFSET_MS;
    }
    case "month":
      return Date.UTC(y, m, 1) - KL_OFFSET_MS;
    case "quarter":
      return Date.UTC(y, Math.floor(m / 3) * 3, 1) - KL_OFFSET_MS;
  }
}

export function rangeLabel(range: Range, d = new Date()): string {
  const tz = { timeZone: "Asia/Kuala_Lumpur" } as const;
  const kl = new Date(d.getTime() + KL_OFFSET_MS);
  switch (range) {
    case "week":
      return `week of ${d.toLocaleDateString("en-MY", { month: "short", day: "numeric", ...tz })}`;
    case "month":
      return d.toLocaleDateString("en-MY", { month: "long", year: "numeric", ...tz });
    case "quarter":
      return `Q${Math.floor(kl.getUTCMonth() / 3) + 1} ${kl.getUTCFullYear()}`;
  }
}

export function rangeCaption(range: Range): string {
  return `this ${range}`;
}

// Quarterly pipeline target in sen (1/100 RM). RM 1,000,000.
// Only meaningful when the active range is "quarter".
export const QUARTER_TARGET_CENTS = 1_000_000_00;
