import { z } from "zod";
import { sstSen } from "@/db/lib/money";
import { COMPANY } from "@/lib/invoice/company";
import { DAY_MS, BUSINESS_TZ } from "@/lib/format/time";

const PER_PAX_SEN = 350_000; // RM 3,500

const text = (max: number) => z.string().trim().max(max);

export const invoiceLineSchema = z.object({
  description: text(500),
  quantity: z.number().min(0).max(100_000),
  /** In sen. May be negative for a discount line. */
  unitPriceCents: z.number().int().min(-100_000_000).max(100_000_000),
});
export type InvoiceLine = z.infer<typeof invoiceLineSchema>;

/** Everything a person can change on an invoice. All optional. */
export const invoiceEditsSchema = z.object({
  billToName: text(200).optional(),
  /** Free lines under the company name: contact, address, etc. */
  billToDetails: text(1000).optional(),
  lines: z.array(invoiceLineSchema).min(1).max(20).optional(),
  /** "YYYY-MM-DD" */
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: text(1000).optional(),
  /**
   * The deal's value before the invoice lines were first edited. Kept by the
   * app (not typed by anyone) so "Undo all edits" can put the deal back.
   */
  valueBeforeEdits: z.number().int().min(0).optional(),
});
export type InvoiceEdits = z.infer<typeof invoiceEditsSchema>;

/** The invoice as it will be printed. */
export type InvoiceContent = {
  billToName: string;
  billToDetails: string;
  lines: InvoiceLine[];
  issueDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  note: string;
  subtotalCents: number;
  sstCents: number;
  totalCents: number;
};

/** A moment as a calendar date in Malaysia, "YYYY-MM-DD". */
export function toDateInput(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

/** "YYYY-MM-DD" → "3 Dec 2026". */
export function formatDateInput(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, day || 1)).toLocaleDateString("en-MY", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function lineAmountCents(line: InvoiceLine): number {
  return Math.round(line.quantity * line.unitPriceCents);
}

export function invoiceTotals(lines: InvoiceLine[]) {
  const subtotalCents = lines.reduce((sum, l) => sum + lineAmountCents(l), 0);
  const sstCents = sstSen(Math.max(0, subtotalCents));
  return { subtotalCents, sstCents, totalCents: subtotalCents + sstCents };
}

export function defaultNote(invoiceNumber: string | null): string {
  return invoiceNumber
    ? `Thank you for your business. Please reference ${invoiceNumber} on your transfer.`
    : "Thank you for your business. Please reference the invoice number on your transfer.";
}

/**
 * Work out what the invoice says: start from the deal (the default), then
 * lay any hand edits on top.
 */
export function buildInvoiceContent(input: {
  deal: { valueCents: number; headcount: number | null };
  client: { name: string; contactName: string; contactRole: string | null };
  fallbackCohortSize: number;
  invoiceNumber: string | null;
  issuedAt: number | null;
  edits: InvoiceEdits | null | undefined;
  now?: number;
}): InvoiceContent {
  const { deal, client, edits } = input;
  const e = edits ?? {};

  const cohortSize =
    deal.headcount && deal.headcount > 0
      ? deal.headcount
      : deal.valueCents > 0
        ? Math.max(1, Math.round(deal.valueCents / PER_PAX_SEN))
        : Math.max(1, input.fallbackCohortSize);
  const subtotal = deal.valueCents > 0 ? deal.valueCents : cohortSize * PER_PAX_SEN;
  const defaultLines: InvoiceLine[] = [
    {
      description: `2-day vibe-coding workshop · ${cohortSize} pax`,
      quantity: cohortSize,
      unitPriceCents: Math.round(subtotal / cohortSize),
    },
  ];
  const lines = e.lines && e.lines.length > 0 ? e.lines : defaultLines;

  const issueDate = e.issueDate ?? toDateInput(input.issuedAt ?? input.now ?? Date.now());
  const [y, m, d] = issueDate.split("-").map(Number);
  const dueDate =
    e.dueDate ?? toDateInput(Date.UTC(y, m - 1, d, 12) + COMPANY.paymentTermsDays * DAY_MS);

  return {
    billToName: e.billToName?.trim() || client.name,
    billToDetails:
      e.billToDetails !== undefined
        ? e.billToDetails
        : `${client.contactName}${client.contactRole ? ` · ${client.contactRole}` : ""}`,
    lines,
    issueDate,
    dueDate,
    note: e.note !== undefined ? e.note : defaultNote(input.invoiceNumber),
    ...invoiceTotals(lines),
  };
}
