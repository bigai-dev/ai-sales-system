"use server";
import { refreshTag } from "@/lib/cache";
import { routes } from "@/lib/constants/routes";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { proposals } from "@/db/schema";
import type { Result } from "@/lib/types";
import { editedProposalSchema, type StoredProposal } from "@/lib/schemas/proposal";
import { pricingFor } from "@/lib/exporters/proposal";

export async function deleteProposal(id: string): Promise<Result> {
  const [row] = await db
    .select({ clientId: proposals.clientId })
    .from(proposals)
    .where(eq(proposals.id, id));
  if (!row) return { ok: false, error: "Proposal not found" };

  await db.delete(proposals).where(eq(proposals.id, id));
  refreshTag("proposals");
  revalidatePath(`/clients/${row.clientId}`);
  revalidatePath(routes.today());
  return { ok: true };
}

/**
 * Save hand edits to a proposal. The PDF is always built from what is saved,
 * so this is what "Make PDF" prints.
 */
export async function updateProposal(
  id: string,
  input: { output: unknown; perPaxCents: number },
): Promise<Result> {
  const parsed = editedProposalSchema.safeParse(input.output);
  if (!parsed.success) {
    const where = parsed.error.issues[0]?.path.join(" › ") || "the proposal";
    return { ok: false, error: `Something in ${where} is too long or not filled in properly. Please check it.` };
  }
  const perPax = Math.round(input.perPaxCents);
  if (!Number.isFinite(perPax) || perPax < 0 || perPax > 100_000_000) {
    return { ok: false, error: "Please enter a valid price per person." };
  }

  const [row] = await db
    .select({ clientId: proposals.clientId })
    .from(proposals)
    .where(eq(proposals.id, id));
  if (!row) return { ok: false, error: "Proposal not found" };

  const data = parsed.data;
  // Drop rows left completely blank so they don't print as empty bullets.
  const tidyModules = (ms: { title: string; rationale: string }[]) =>
    ms.filter((m) => m.title || m.rationale);
  const output: StoredProposal = {
    ...data,
    docTitle: data.docTitle || undefined,
    contentSplit: {
      ...data.contentSplit,
      day1Modules: tidyModules(data.contentSplit.day1Modules),
      day2Modules: tidyModules(data.contentSplit.day2Modules),
    },
    proposedDates: data.proposedDates.filter(Boolean),
    followUps: data.followUps.filter(Boolean),
    nextSteps: data.nextSteps.filter(Boolean),
    extraSections: (data.extraSections ?? []).filter((s) => s.heading || s.body),
  };
  const pricing = pricingFor(output.cohortRecommendation.size, perPax);

  await db
    .update(proposals)
    .set({
      output,
      cohortSize: pricing.cohortSize,
      perPaxCents: pricing.perPaxCents,
      subtotalCents: pricing.subtotalCents,
      sstCents: pricing.sstCents,
      totalCents: pricing.totalCents,
      venue: output.logistics.venueRecommendation,
    })
    .where(eq(proposals.id, id));

  refreshTag("proposals");
  refreshTag("pipeline");
  refreshTag("dashboard-kpis");
  revalidatePath(`/clients/${row.clientId}`);
  revalidatePath(`/clients/${row.clientId}/proposals/${id}`);
  return { ok: true };
}
