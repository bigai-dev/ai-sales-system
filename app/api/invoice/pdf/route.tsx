import { renderToBuffer } from "@react-pdf/renderer";
import { safeSlug } from "@/lib/format/filename";
import { eq, desc } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { clients, deals, proposals } from "@/db/schema";
import { sstSen } from "@/db/lib/money";
import { InvoicePdf, type InvoiceData } from "@/lib/pdf/invoice-pdf";
import { nextInvoiceNumber } from "@/lib/invoice/numbering";

export const runtime = "nodejs";
export const maxDuration = 30;

const PER_PAX_SEN = 350_000; // RM 3,500

/**
 * How many people the invoice is for. The deal that was won is the source of
 * truth; a proposal written earlier (possibly for a different headcount) is
 * only a fallback when the deal itself carries no headcount.
 */
async function resolveCohortSize(
  clientId: string,
  dealHeadcount: number | null,
  dealValueCents: number,
): Promise<number> {
  if (dealHeadcount && dealHeadcount > 0) return dealHeadcount;
  if (dealValueCents > 0) {
    return Math.max(1, Math.round(dealValueCents / PER_PAX_SEN));
  }
  const [latest] = await db
    .select({ cohortSize: proposals.cohortSize })
    .from(proposals)
    .where(eq(proposals.clientId, clientId))
    .orderBy(desc(proposals.generatedAt))
    .limit(1);
  return latest?.cohortSize || 1;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const dealId = url.searchParams.get("dealId");
  if (!dealId) return new Response("Missing dealId", { status: 400 });

  const [deal] = await db.select().from(deals).where(eq(deals.id, dealId));
  if (!deal) return new Response("Deal not found", { status: 404 });
  if (deal.stage !== "O") {
    return new Response(
      "Invoice can only be issued for deals in stage O (Order)",
      { status: 400 },
    );
  }

  const [client] = await db
    .select()
    .from(clients)
    .where(eq(clients.id, deal.clientId));
  if (!client) return new Response("Client not found", { status: 404 });

  // Issue an invoice number on first generation; reuse it forever after.
  let invoiceNumber = deal.invoiceNumber;
  let issuedAt = deal.invoiceIssuedAt;
  if (!invoiceNumber || !issuedAt) {
    invoiceNumber = await nextInvoiceNumber();
    issuedAt = Date.now();
    await db
      .update(deals)
      .set({ invoiceNumber, invoiceIssuedAt: issuedAt })
      .where(eq(deals.id, deal.id));
    revalidatePath(`/clients/${deal.clientId}`);
  }

  const cohortSize = await resolveCohortSize(deal.clientId, deal.headcount, deal.valueCents);
  // Bill the deal's own value, so the invoice always matches the amount shown
  // on the client page. Only fall back to headcount x list price when the deal
  // has no value recorded.
  const subtotalCents = deal.valueCents > 0 ? deal.valueCents : cohortSize * PER_PAX_SEN;
  const unitPriceCents = Math.round(subtotalCents / cohortSize);
  const sst = sstSen(subtotalCents);

  const data: InvoiceData = {
    invoiceNumber,
    issuedAt,
    client: {
      name: client.name,
      contactName: client.contactName,
      contactRole: client.contactRole,
    },
    lineItem: {
      description: `2-day vibe-coding workshop · ${cohortSize} pax`,
      quantity: cohortSize,
      unitPriceCents,
    },
    subtotalCents,
    sstCents: sst,
    totalCents: subtotalCents + sst,
  };

  let buffer: Buffer;
  try {
    buffer = await renderToBuffer(<InvoicePdf data={data} />);
  } catch (e) {
    return new Response(`PDF render failed: ${(e as Error).message}`, {
      status: 500,
    });
  }

  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${safeSlug(invoiceNumber) || "invoice"}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
