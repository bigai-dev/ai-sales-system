import { renderToBuffer } from "@react-pdf/renderer";
import { safeSlug } from "@/lib/format/filename";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { deals } from "@/db/schema";
import { InvoicePdf, type InvoiceData } from "@/lib/pdf/invoice-pdf";
import { nextInvoiceNumber } from "@/lib/invoice/numbering";
import { loadInvoice } from "@/lib/invoice/load";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const dealId = url.searchParams.get("dealId");
  if (!dealId) return new Response("Missing dealId", { status: 400 });

  let invoice = await loadInvoice(dealId);
  if (!invoice) {
    return new Response("An invoice can only be made for a deal that is Won.", { status: 400 });
  }

  // Issue an invoice number the first time the PDF is made; reuse it forever after.
  if (!invoice.invoiceNumber || !invoice.issuedAt) {
    const invoiceNumber = await nextInvoiceNumber();
    await db
      .update(deals)
      .set({ invoiceNumber, invoiceIssuedAt: Date.now() })
      .where(eq(deals.id, dealId));
    revalidatePath(`/clients/${invoice.clientId}`);
    // Read again so the note and dates pick up the new number and issue date.
    invoice = (await loadInvoice(dealId)) ?? invoice;
  }

  const data: InvoiceData = {
    invoiceNumber: invoice.invoiceNumber ?? "",
    content: invoice.content,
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
      "Content-Disposition": `inline; filename="${safeSlug(data.invoiceNumber) || "invoice"}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
