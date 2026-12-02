"use server";
import { refreshTag } from "@/lib/cache";
import { friendlyError } from "./errors";
import { generateText, Output } from "ai";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import { reasoner } from "./deepseek";
import { scrubObject } from "./scrub";
import { db } from "@/db/client";
import {
  calls,
  coachingOpportunities,
  coachingScores,
  coachingWins,
} from "@/db/schema";
import { graderSchema, normalizeImpact, type GraderOutput } from "@/lib/schemas/grade-calls";
import { stageLabel } from "@/lib/constants/labels";

const SYSTEM = `You are a sales-coaching reviewer. Given the transcripts of
recent CLOSING calls, return:
  - 3-5 scoring dimensions (0-100) you would coach to most. Examples:
    "Discovery depth", "Active listening", "Objection handling",
    "Pricing setup", "Next-step clarity".
  - 0-4 specific improvement opportunities with detail and an impact tag:
    exactly "high impact", "medium impact" or "low impact".
  - 0-5 short "what's working" wins (each split into prefix / num / suffix
    so the UI can highlight a number). Use null for num/suffix when not
    relevant.

Be specific to the transcripts provided. Do NOT make up facts. If there is
little to go on, return fewer items rather than inventing any.`;


export async function gradeRecentClosingCalls(limit = 20): Promise<{
  ok: true;
  data: { graded: number };
} | { ok: false; error: string }> {
  // Recent calls that have been reviewed (notes + AI review).
  const targetCalls = await db
    .select()
    .from(calls)
    .where(and(eq(calls.status, "completed"), isNotNull(calls.debrief)))
    .orderBy(desc(calls.analyzedAt))
    .limit(limit);

  // Coaching is built from reviewed calls. With none, say so instead of
  // letting the AI invent scores.
  if (targetCalls.length === 0) {
    return {
      ok: false,
      error: "No reviewed calls yet. Review at least one call, then refresh the coaching.",
    };
  }

  const callsWithTurns = targetCalls.map((c) =>
    scrubObject({
      title: c.title,
      stage: stageLabel(c.debrief?.suggestedStage ?? c.stageHint),
      summary: c.debrief?.summary ?? c.summary,
      outcome: c.debrief?.outcome,
      objections: c.debrief?.objectionsRaised?.map((o) => o.verbatim) ?? [],
      commitments: c.debrief?.commitments?.map((k) => `${k.who}: ${k.what}`) ?? [],
      coachingNote: c.debrief?.coachingNote,
      notes: c.notes,
    }),
  );

  let output: GraderOutput;
  try {
    const res = await generateText({
      model: reasoner,
      output: Output.object({ schema: graderSchema }),
      system: SYSTEM,
      prompt: `Recent closing calls (${callsWithTurns.length}):\n${JSON.stringify(callsWithTurns)}`,
      maxOutputTokens: 8000,
    });
    output = graderSchema.parse(res.output);
  } catch (e) {
    return { ok: false, error: friendlyError(e, "refresh the coaching") };
  }

  // Append a new run instead of replacing. The dashboard panel reads only
  // rows belonging to the latest runId; the Training Trends view reads
  // historical runs to chart progress over time.
  const runId = createId();

  if (output.scores.length) {
    await db.insert(coachingScores).values(
      output.scores.map((s, idx) => ({
        runId,
        label: s.label,
        score: s.score,
        sortIdx: idx,
      })),
    );
  }

  if (output.opportunities.length) {
    await db.insert(coachingOpportunities).values(
      output.opportunities.map((o, idx) => {
        const impact = normalizeImpact(o.impact);
        return {
          runId,
          title: o.title,
          detail: o.detail,
          impactText: impact,
          impactTone:
            impact === "high impact" ? ("bad" as const) :
            impact === "medium impact" ? ("warn" as const) :
            ("good" as const),
          sortIdx: idx,
        };
      }),
    );
  }

  if (output.wins.length) {
    await db.insert(coachingWins).values(
      output.wins.map((w, idx) => ({
        runId,
        prefix: w.prefix,
        num: w.num ?? null,
        suffix: w.suffix ?? null,
        sortIdx: idx,
      })),
    );
  }

  refreshTag("dashboard-kpis");
  refreshTag("coaching-panel");
  refreshTag("training-trends");

  return { ok: true, data: { graded: callsWithTurns.length } };
}
