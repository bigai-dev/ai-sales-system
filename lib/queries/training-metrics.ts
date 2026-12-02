import { unstable_cache } from "next/cache";
import { and, desc, eq, gte, isNotNull } from "drizzle-orm";
import { db } from "@/db/client";
import { calls, callMetrics } from "@/db/schema";

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 30;
const RECENT_DAYS = 7;

export type MetricKey =
  | "stageProgression"
  | "briefingAdherence"
  | "discoveryCoverage"
  | "objectionPreparedness"
  | "talkPct";

export type MetricSeries = {
  key: MetricKey;
  label: string;
  shortHelp: string;
  // 'higher' = bigger is better. 'band' = target range (talkPct).
  scale: "higher" | "band";
  band?: { min: number; max: number };
  current: number | null; // 0-100, last 7 days; null when no calls were reviewed this week
  average30: number | null; // 0-100 across the whole 30-day window; null when no data at all
  delta30: number | null; // pct-point change vs days 8-30
  points: { ts: number; value: number }[]; // sparkline, ascending by ts
};

export type TrainingMetrics = {
  series: MetricSeries[];
  weakest: MetricSeries | null;
  totalAnalyzedCalls: number;
};

const META: Record<
  MetricKey,
  { label: string; help: string; scale: "higher" | "band"; band?: { min: number; max: number } }
> = {
  stageProgression: {
    label: "Deal moved forward",
    help: "Share of calls after which the deal moved to the next stage.",
    scale: "higher",
  },
  briefingAdherence: {
    label: "Goal landed",
    help: "Share of calls where you got the commitment the call plan aimed for.",
    scale: "higher",
  },
  discoveryCoverage: {
    label: "Questions covered",
    help: "Average share of the call plan's questions you got answered.",
    scale: "higher",
  },
  objectionPreparedness: {
    label: "Objections handled",
    help: "Of the objections expected, the share you pre-empted or handled on the call.",
    scale: "higher",
  },
  talkPct: {
    label: "Talk balance",
    help: "Your share of the talking. Aim for 30–40%.",
    scale: "band",
    band: { min: 30, max: 40 },
  },
};

const KEYS: MetricKey[] = [
  "stageProgression",
  "briefingAdherence",
  "discoveryCoverage",
  "objectionPreparedness",
  // "talkPct" (Talk balance) is left out on purpose: nothing measures who
  // talked on a real call yet, so the card was always empty. Add it back
  // here once calls record a talk share.
];

// stageProgression and briefingAdherence are stored as 0/1 ints; expand to
// 0/100 so all five series share one percentage visualization scale.
const IS_BOOLEAN: Record<MetricKey, boolean> = {
  stageProgression: true,
  briefingAdherence: true,
  discoveryCoverage: false,
  objectionPreparedness: false,
  talkPct: false,
};

function avg(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
}

async function fetchTrainingMetrics(): Promise<TrainingMetrics> {
  const now = Date.now();
  const windowStart = now - WINDOW_DAYS * DAY_MS;
  const recentStart = now - RECENT_DAYS * DAY_MS;

  const rows = await db
    .select({
      ts: calls.analyzedAt,
      stageProgression: callMetrics.stageProgression,
      briefingAdherence: callMetrics.briefingAdherence,
      discoveryCoverage: callMetrics.discoveryCoverage,
      objectionPreparedness: callMetrics.objectionPreparedness,
      talkPct: callMetrics.talkPct,
    })
    .from(callMetrics)
    .innerJoin(calls, eq(calls.id, callMetrics.callId))
    .where(and(isNotNull(calls.analyzedAt), gte(calls.analyzedAt, windowStart)))
    .orderBy(desc(calls.analyzedAt));

  const series: MetricSeries[] = KEYS.map((key) => {
    const points: { ts: number; value: number }[] = [];
    const recentValues: number[] = [];
    const priorValues: number[] = [];

    for (const r of rows) {
      const ts = r.ts ?? 0;
      const raw = r[key];
      if (raw === null || raw === undefined) continue;
      const val = IS_BOOLEAN[key] ? raw * 100 : raw;
      points.push({ ts, value: val });
      if (ts >= recentStart) recentValues.push(val);
      else if (ts >= windowStart) priorValues.push(val);
    }

    points.sort((a, b) => a.ts - b.ts);

    // Draw the trend, not every single call: each dot is the average of that
    // call and the two before it. A yes/no score would otherwise zig-zag
    // between 0 and 100 and look broken.
    const trend = points.map((p, i) => {
      const window = points.slice(Math.max(0, i - 2), i + 1);
      return { ts: p.ts, value: Math.round(window.reduce((a, b) => a + b.value, 0) / window.length) };
    });

    const current = avg(recentValues);
    const prior = avg(priorValues);
    const delta30 = current !== null && prior !== null ? current - prior : null;

    return {
      key,
      label: META[key].label,
      shortHelp: META[key].help,
      scale: META[key].scale,
      band: META[key].band,
      current,
      average30: avg(points.map((p) => p.value)),
      delta30,
      points: trend,
    };
  });

  // Weakest score: this week's figure if there is one, otherwise the 30-day
  // average, so a quiet week doesn't hide the advice.
  const level = (s: MetricSeries) => s.current ?? s.average30;
  const candidates = series.filter((s) => s.scale === "higher" && level(s) !== null);
  const weakest = candidates.length
    ? candidates.reduce((min, s) => ((level(s) as number) < (level(min) as number) ? s : min))
    : null;

  return {
    series,
    weakest,
    totalAnalyzedCalls: rows.length,
  };
}

// Key bumped to v2 when Talk balance was dropped, so no saved copy of the old
// five-card list is served after the update.
export const getTrainingMetrics = unstable_cache(fetchTrainingMetrics, ["training-metrics-v3"], {
  tags: ["training-trends"],
  revalidate: 300,
});
