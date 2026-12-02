"use client";
import { useState } from "react";
import Modal from "./Modal";
import Link from "next/link";
import { Button, buttonClass } from "@/components/ui";
import { BTN } from "@/lib/constants/copy";

export default function InvoiceButton({
  dealId,
  clientId,
  invoiceNumber,
}: {
  dealId: string;
  clientId: string;
  invoiceNumber: string | null;
}) {
  const [open, setOpen] = useState(false);
  const pdfUrl = `/api/invoice/pdf?dealId=${encodeURIComponent(dealId)}`;
  const downloadName = invoiceNumber ? `${invoiceNumber}.pdf` : "invoice.pdf";
  const titleSuffix = invoiceNumber ?? "new";

  return (
    <>
      <Link href={`/clients/${clientId}/invoices/${dealId}`} className={buttonClass("ghost", "sm")}>
        {invoiceNumber ? "Edit invoice" : "Prepare invoice"}
      </Link>
      {invoiceNumber && (
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
          View PDF
        </Button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={invoiceNumber ? `Tax invoice · ${invoiceNumber}` : "Tax invoice"} size="lg">
        <div className="space-y-4">
          <iframe
            src={pdfUrl}
            className="h-[70vh] w-full rounded-md border border-border bg-white"
            title={`Tax invoice ${titleSuffix}`}
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {BTN.close}
            </Button>
            <Link href={`/clients/${clientId}/invoices/${dealId}`} className={buttonClass("ghost")}>
              Edit invoice
            </Link>
            <a href={pdfUrl} download={downloadName} className="btn">
              {BTN.downloadPdf}
            </a>
          </div>
        </div>
      </Modal>
    </>
  );
}
