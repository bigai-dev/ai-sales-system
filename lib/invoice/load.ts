import { desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { clients, deals, proposals } from "@/db/schema";
import { buildInvoiceContent, type InvoiceContent } from "@/lib/invoice/edits";

export type LoadedInvoice = {
  dealId: string;
  clientId: string;
  clientName: string;
  invoiceNumber: string | null;
  issuedAt: number | null;
  hasEdits: boolean;
  dealValueCents: number;
  /** What the invoice says now (deal figures plus any hand edits). */
  content: InvoiceContent;
  /** What it would say with no hand edits at all. */
  defaults: InvoiceContent;
};

/**
 * Everything needed to show or print the invoice for a won deal: the deal's
 * own figures, with any hand edits laid on top. Null when the deal does not
 * exist or is not Won.
 */
export async function loadInvoice(dealId: string): Promise<LoadedInvoice | null> {
  const [deal] = await db.select().from(deals).where(eq(deals.id, dealId));
  if (!deal || deal.stage !== "O") return null;
  const [client] = await db.select().from(clients).where(eq(clients.id, deal.clientId));
  if (!client) return null;

  // Only used when the deal carries neither a headcount nor a value.
  const [latest] = await db
    .select({ cohortSize: proposals.cohortSize })
    .from(proposals)
    .where(eq(proposals.clientId, deal.clientId))
    .orderBy(desc(proposals.generatedAt))
    .limit(1);

  const base = {
    deal: { valueCents: deal.valueCents, headcount: deal.headcount },
    client: {
      name: client.name,
      contactName: client.contactName,
      contactRole: client.contactRole,
    },
    fallbackCohortSize: latest?.cohortSize || 1,
    invoiceNumber: deal.invoiceNumber,
    issuedAt: deal.invoiceIssuedAt,
  };

  return {
    dealId: deal.id,
    clientId: deal.clientId,
    clientName: client.name,
    invoiceNumber: deal.invoiceNumber,
    issuedAt: deal.invoiceIssuedAt,
    hasEdits: !!deal.invoiceEdits,
    dealValueCents: deal.valueCents,
    content: buildInvoiceContent({ ...base, edits: deal.invoiceEdits }),
    defaults: buildInvoiceContent({ ...base, edits: null }),
  };
}
