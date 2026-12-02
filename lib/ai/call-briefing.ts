"use server";
import { businessDate } from "@/lib/format/time";
import { formatMoneyExact } from "@/db/lib/money";
import { KnownError, friendlyError } from "./errors";
import { routes } from "@/lib/constants/routes";
import { generateText, Output } from "ai";
import { eq, desc } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { chat } from "./deepseek";
import { scrubObject } from "./scrub";
import { deriveClientStage, stageForPrompt, stageLegend } from "@/lib/constants/labels";
import { extractDiscovery, DISCOVERY_PRIMER } from "./client-discovery";
import { db } from "@/db/client";
import { clients, deals, calls } from "@/db/schema";
import { getLatestHealthCheck } from "@/lib/queries/health";
import {
  callBriefingSchema,
  type CallBriefing,
} from "@/lib/schemas/call-briefing";
import type { Result } from "@/lib/types";

const SYSTEM_PROMPT = `You are prepping a Malaysian solo founder for a sales call
about a 2-day vibe-coding workshop (RM 3,500/pax + 8% SST).

Workshop SOP — the rep MUST cover three discovery questions:
1. How many people will attend?
2. What is their AI knowledge level?
3. What is their budget?

Deal stages, in order (use the plain-English name in prose, the code only in
schema fields): ${stageLegend()}.

Common objections fall into four buckets: content, budget, venue, time.

Given the client's metadata, latest readiness audit (if any), and current open
deal context, produce a tight pre-call briefing. The rep has ~2 minutes to read
this before dialling — be specific and short, no filler.

Tailor the discovery questions to THIS client (e.g. if employees=200 and
devCount=15, ask about expansion to non-engineers; if audit shows low Adoption,
probe whether they want intensive Day-1 weighting).

If callSchedule.hoursUntilCall is small (under 24), favor watchouts about
short-notice risks (decision-makers may not be on the call, prep time limited
for the prospect, etc.). If it's large, more strategic watchouts apply.

For expectedObjections, predict 1-3 most likely from the audit + stage:
- New lead / Qualified → mostly content/time objections
- Discovery → mostly budget objections
- Proposal → mostly venue/time logistics

The nextStageMove must be one stage ahead of the client's current stage
(or same stage if it's stuck). 'what' is the verbatim commitment to extract.

Length limits — shorter answers arrive faster and are easier to read:
- context: 1-2 sentences, under 40 words.
- discoveryQuestions: exactly 3. Each question under 25 words; each "why"
  under 20 words.
- expectedObjections: 1-3. Each objection under 20 words; each response
  under 40 words.
- nextStageMove.what: one sentence, under 25 words.
- watchouts: 0-3 items, never more than 3, each under 20 words.

Money rules — figures must never be wrong:
- Every price is BEFORE SST. SST (8%) is added on top; a price never
  "covers" or "includes" SST.
- If context.pricing is present, quote ONLY its figures, exactly as written,
  and use its headcount. Never do your own multiplication or rounding.
- If context.pricing is null, quote only the list price (RM 3,500 per person
  before SST). Do not state a total or guess a number of seats.
- A budget the client mentioned is their budget, not our price. Do not turn
  it into a seat count.

${DISCOVERY_PRIMER}

Respond ONLY with JSON conforming to the schema. No code fences. No commentary.`;

/**
 * Exact money figures for the open deal, worked out here so the AI only has
 * to repeat them. Null when there is no open deal with a headcount.
 */
function buildPricing(deal: { valueCents: number; headcount: number | null } | undefined) {
  if (!deal || !deal.headcount || deal.headcount <= 0) return null;
  const LIST_PER_PAX_CENTS = 350_000; // RM 3,500
  const subtotal = deal.valueCents > 0 ? deal.valueCents : deal.headcount * LIST_PER_PAX_CENTS;
  const sst = Math.round(subtotal * 0.08);
  return {
    headcount: deal.headcount,
    pricePerPersonBeforeSst: formatMoneyExact(Math.round(subtotal / deal.headcount)),
    totalBeforeSst: formatMoneyExact(subtotal),
    sst8Percent: formatMoneyExact(sst),
    totalWithSst: formatMoneyExact(subtotal + sst),
  };
}

async function loadCallContext(callId: string) {
  const [call] = await db.select().from(calls).where(eq(calls.id, callId));
  if (!call) throw new KnownError("Call not found.");
  if (!call.clientId) throw new KnownError("This call has no client.");

  const [client] = await db.select().from(clients).where(eq(clients.id, call.clientId));
  if (!client) throw new KnownError("Client not found.");

  const audit = await getLatestHealthCheck(call.clientId);

  const clientDeals = await db
    .select()
    .from(deals)
    .where(eq(deals.clientId, call.clientId));
  const openDeal = clientDeals
    .filter((d) => d.stage !== "O")
    .sort((a, b) => (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0))[0];

  // Most recent prior debrief on this client, for continuity.
  const priorCalls = await db
    .select({
      summary: calls.summary,
      debrief: calls.debrief,
      outcome: calls.outcome,
      analyzedAt: calls.analyzedAt,
    })
    .from(calls)
    .where(eq(calls.clientId, call.clientId))
    .orderBy(desc(calls.analyzedAt))
    .limit(3);

  return {
    clientId: call.clientId,
    context: scrubObject({
      client: {
        name: client.name,
        industry: client.industry,
        size: client.size,
        employees: client.employees,
        devCount: client.devCount,
        stage: stageForPrompt(deriveClientStage(clientDeals)),
      },
      discovery: extractDiscovery(client),
      callSchedule: {
        scheduledAt: call.scheduledAt
          ? new Date(call.scheduledAt).toISOString()
          : null,
        hoursUntilCall: call.scheduledAt
          ? Math.round((call.scheduledAt - Date.now()) / 3_600_000)
          : null,
      },
      audit: audit
        ? {
            overallScore: audit.overall.score,
            status: audit.overall.status,
            summary: audit.summary,
            dimensions: audit.dimensions.map((d) => ({
              name: d.name,
              score: d.score,
              status: d.status,
            })),
            topRisks: audit.risks.slice(0, 3).map((r) => r.title),
          }
        : null,
      openDeal: openDeal
        ? {
            stage: stageForPrompt(openDeal.stage),
            headcount: openDeal.headcount,
            tags: openDeal.tags,
            nextStep: openDeal.nextStep,
            lastActivity: openDeal.lastActivity,
          }
        : null,
      pricing: buildPricing(openDeal),
      priorCalls: priorCalls
        .filter((c) => c.analyzedAt !== null)
        .map((c) => ({
          outcome: c.outcome,
          summary: c.debrief?.summary ?? c.summary,
          nextStep: c.debrief?.nextStep,
        })),
      today: businessDate(),
    }),
  };
}

export async function generateCallBriefing(callId: string): Promise<Result<CallBriefing>> {
  let context: Awaited<ReturnType<typeof loadCallContext>>;
  try {
    context = await loadCallContext(callId);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }

  // DeepSeek reads the schema as a hint, so an answer now and then runs one
  // item or a few words over a limit. One retry (a fresh answer) clears it.
  let briefing: CallBriefing | undefined;
  let lastError: unknown;
  for (let attempt = 1; attempt <= 2 && !briefing; attempt++) {
    try {
      const result = await generateText({
        model: chat,
        output: Output.object({ schema: callBriefingSchema }),
        system: SYSTEM_PROMPT,
        prompt: `Client + audit + open deal + prior calls:\n${JSON.stringify(context.context, null, 2)}\n\nProduce the briefing now.`,
        maxOutputTokens: 3000,
      });
      briefing = callBriefingSchema.parse(result.output);
    } catch (e) {
      lastError = e;
      if (attempt === 1) console.warn("Call plan attempt 1/2 failed:", (e as Error).message);
    }
  }
  if (!briefing) return { ok: false, error: friendlyError(lastError, "plan this call") };

  await db.update(calls).set({ briefing }).where(eq(calls.id, callId));
  revalidatePath(`/calls/${callId}`);
  revalidatePath(routes.today());
  // Briefing presence affects the take_call task's suggestion ("no briefing —
  // generate one first") and the timeline on the client page.
  if (context.clientId) revalidatePath(`/clients/${context.clientId}`);
  return { ok: true, data: briefing };
}
