"use server";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { deals } from "@/db/schema";
import { refreshTag } from "@/lib/cache";
import { invoiceEditsSchema, invoiceTotals } from "@/lib/invoice/edits";
import type { Result } from "@/lib/types";

/**
 * Save hand edits to an invoice. The deal's value is set to the invoice
 * subtotal at the same time, so the client page, the dashboard and the
 * invoice can never show different amounts.
 */
export async function saveInvoiceEdits(dealId: string, input: unknown): Promise<Result> {
  const parsed = invoiceEditsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Something on the invoice is too long or not filled in properly. Please check it." };
  }
  const edits = parsed.data;
  // Lines are only sent when they were changed; otherwise the invoice keeps
  // following the deal's own headcount and value.
  const lines = edits.lines;
  if (lines && lines.every((l) => !l.description.trim())) {
    return { ok: false, error: "Please keep at least one line with a description." };
  }
  if (edits.issueDate && edits.dueDate && edits.dueDate < edits.issueDate) {
    return { ok: false, error: "The due date can't be earlier than the invoice date." };
  }
  const subtotalCents = lines ? invoiceTotals(lines).subtotalCents : null;
  if (subtotalCents !== null && subtotalCents < 0) {
    return { ok: false, error: "The invoice total can't be below zero. Please check the amounts." };
  }

  const [deal] = await db
    .select({
      clientId: deals.clientId,
      stage: deals.stage,
      valueCents: deals.valueCents,
      invoiceEdits: deals.invoiceEdits,
    })
    .from(deals)
    .where(eq(deals.id, dealId));
  if (!deal) return { ok: false, error: "Deal not found" };
  if (deal.stage !== "O") return { ok: false, error: "An invoice can only be edited once the deal is Won." };

  // Remember what the deal was worth before its lines were first changed, so
  // undoing the edits can restore it. Never taken from the browser.
  delete edits.valueBeforeEdits;
  const before = deal.invoiceEdits?.valueBeforeEdits;
  if (lines) edits.valueBeforeEdits = before ?? deal.valueCents;

  await db
    .update(deals)
    .set(
      subtotalCents !== null
        ? { invoiceEdits: edits, valueCents: subtotalCents }
        : {
            invoiceEdits: Object.keys(edits).length > 0 ? edits : null,
            // Lines went back to automatic: put the deal's own value back too.
            ...(before !== undefined ? { valueCents: before } : {}),
          },
    )
    .where(eq(deals.id, dealId));

  refreshTag("pipeline");
  refreshTag("dashboard-kpis");
  refreshTag("clients");
  revalidatePath(`/clients/${deal.clientId}`);
  revalidatePath(`/clients/${deal.clientId}/invoices/${dealId}`);
  return { ok: true };
}

/** Throw away the hand edits; the invoice goes back to following the deal. */
export async function resetInvoiceEdits(dealId: string): Promise<Result> {
  const [deal] = await db
    .select({ clientId: deals.clientId, invoiceEdits: deals.invoiceEdits })
    .from(deals)
    .where(eq(deals.id, dealId));
  if (!deal) return { ok: false, error: "Deal not found" };
  const before = deal.invoiceEdits?.valueBeforeEdits;
  await db
    .update(deals)
    .set(before !== undefined ? { invoiceEdits: null, valueCents: before } : { invoiceEdits: null })
    .where(eq(deals.id, dealId));
  refreshTag("pipeline");
  refreshTag("dashboard-kpis");
  refreshTag("clients");
  revalidatePath(`/clients/${deal.clientId}`);
  revalidatePath(`/clients/${deal.clientId}/invoices/${dealId}`);
  return { ok: true };
}
