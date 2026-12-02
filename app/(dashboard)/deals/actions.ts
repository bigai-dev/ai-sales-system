"use server";
import { refreshTag } from "@/lib/cache";
import { routes } from "@/lib/constants/routes";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { deals } from "@/db/schema";
import { parseMoney } from "@/db/lib/money";
import type { Result } from "@/lib/types";
import { STAGE, type SpancoCode } from "@/lib/constants/labels";
import { ERR } from "@/lib/constants/copy";
import { getCurrentRepId } from "@/lib/queries/reps";

// NOTE: do not re-export `SpancoCode` from this file. Next.js's server-actions
// loader treats every export in a `"use server"` file as a runtime action and
// will generate `export { SpancoCode }` which crashes at load time because
// types don't exist at runtime. Importers should pull the type directly from
// `@/lib/constants/labels`.

const MONEY_HINT = 'Could not read that amount. Type it like "70000" or "RM 70K".';

function revalidateDealRoutes(): void {
  // Tag-based covers cached queries (pipeline board, dashboard KPIs).
  // Path-based covers client-router cache for the routes that read deal
  // data directly (today queue, clients list, pipeline page).
  refreshTag("pipeline");
  refreshTag("dashboard-kpis");
  revalidatePath(routes.deals());
  revalidatePath(routes.today());
  // Every screen under the dashboard shows deal data somewhere (clients list,
  // client pages, readiness list) — refresh them all.
  revalidatePath("/", "layout");
}

export async function moveDealStage(
  dealId: string,
  fromStage: SpancoCode,
  toStage: SpancoCode,
): Promise<Result> {
  if (fromStage === toStage) return { ok: true };

  const now = Date.now();
  const patch: Partial<typeof deals.$inferInsert> = {
    stage: toStage,
    // Keep the "% chance" in step with the stage the deal was dragged to.
    probability: STAGE[toStage].chance,
    daysInStageStartsAt: now,
    lastActivityAt: now,
  };
  if (toStage === "O") patch.closedAt = now;
  if (fromStage === "O" && toStage !== "O") patch.closedAt = null;

  const updated = await db
    .update(deals)
    .set(patch)
    .where(and(eq(deals.id, dealId), eq(deals.stage, fromStage)))
    .returning({ id: deals.id });

  if (updated.length === 0) {
    return { ok: false, error: ERR.dealMoved };
  }

  revalidateDealRoutes();
  return { ok: true };
}

export type NewDealInput = {
  clientId: string;
  valueCents?: number;
  value?: string; // alt: "RM 70K" — workshop value (excl. SST)
  stage?: SpancoCode;
  hot?: boolean;
  insight?: string;
  tags?: string[];
  nextStep?: string;
  lastActivity?: string;
  headcount?: number;
  deliveryDate?: number; // unix-ms
};

export async function createDeal(input: NewDealInput): Promise<Result<{ id: string }>> {
  if (!input.clientId) return { ok: false, error: "Client is required" };
  const stage = input.stage ?? "S";
  const valueCents = input.valueCents ?? (input.value ? parseMoney(input.value) : 0);
  // Something was typed but couldn't be read as an amount — say so instead of
  // quietly saving RM 0.
  if (input.valueCents === undefined && input.value?.trim() && valueCents <= 0) {
    return { ok: false, error: MONEY_HINT };
  }
  const repId = await getCurrentRepId();
  const now = Date.now();

  const [row] = await db
    .insert(deals)
    .values({
      clientId: input.clientId,
      ownerRepId: repId,
      stage,
      valueCents,
      probability: STAGE[stage].chance,
      hot: !!input.hot,
      insight: input.insight ?? null,
      tags: input.tags ?? [],
      nextStep: input.nextStep ?? null,
      headcount: input.headcount ?? null,
      deliveryDate: input.deliveryDate ?? null,
      lastActivity: input.lastActivity ?? "Just added",
      lastActivityAt: now,
      daysInStageStartsAt: now,
      closedAt: stage === "O" ? now : null,
    })
    .returning({ id: deals.id });

  revalidateDealRoutes();
  return { ok: true, data: { id: row.id } };
}

export type DealPatch = Partial<NewDealInput>;

export async function updateDeal(id: string, patch: DealPatch): Promise<Result> {
  const set: Partial<typeof deals.$inferInsert> = { lastActivityAt: Date.now() };
  if (patch.stage !== undefined) {
    set.stage = patch.stage;
    set.probability = STAGE[patch.stage].chance;
    set.daysInStageStartsAt = Date.now();
    if (patch.stage === "O") set.closedAt = Date.now();
    else set.closedAt = null;
  }
  if (patch.valueCents !== undefined) set.valueCents = patch.valueCents;
  else if (patch.value !== undefined) {
    const cents = parseMoney(patch.value);
    if (patch.value.trim() && cents <= 0) return { ok: false, error: MONEY_HINT };
    set.valueCents = cents;
  }
  if (patch.hot !== undefined) set.hot = patch.hot;
  if (patch.insight !== undefined) set.insight = patch.insight;
  if (patch.tags !== undefined) set.tags = patch.tags;
  if (patch.nextStep !== undefined) set.nextStep = patch.nextStep;
  if (patch.lastActivity !== undefined) set.lastActivity = patch.lastActivity;

  await db.update(deals).set(set).where(eq(deals.id, id));
  revalidateDealRoutes();
  return { ok: true };
}

export async function deleteDeal(id: string): Promise<Result> {
  await db.delete(deals).where(eq(deals.id, id));
  revalidateDealRoutes();
  return { ok: true };
}
