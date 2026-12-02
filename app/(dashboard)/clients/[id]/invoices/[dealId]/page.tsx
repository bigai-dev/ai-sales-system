import type { Metadata } from "next";
import { notFound } from "next/navigation";
import InvoiceEditor from "@/components/editor/InvoiceEditor";
import { loadInvoice } from "@/lib/invoice/load";

export const metadata: Metadata = { title: "Edit tax invoice" };

// Always read the saved invoice fresh; a remembered copy would show old text.
export const dynamic = "force-dynamic";

export default async function EditInvoicePage({
  params,
}: {
  params: Promise<{ id: string; dealId: string }>;
}) {
  const { id, dealId } = await params;
  const invoice = await loadInvoice(dealId);
  if (!invoice || invoice.clientId !== id) notFound();

  return (
    <InvoiceEditor
      // Getting its number is the one moment the page starts over.
      key={invoice.invoiceNumber ?? "new"}
      dealId={invoice.dealId}
      clientId={invoice.clientId}
      clientName={invoice.clientName}
      invoiceNumber={invoice.invoiceNumber}
      hasEdits={invoice.hasEdits}
      content={invoice.content}
      defaults={invoice.defaults}
    />
  );
}
