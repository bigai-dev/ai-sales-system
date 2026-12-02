"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import Modal from "@/components/Modal";
import DocToolbar from "./DocToolbar";
import EditableText from "./EditableText";
import { resetInvoiceEdits, saveInvoiceEdits } from "@/lib/invoice/actions";
import { COMPANY } from "@/lib/invoice/company";
import { invoiceTotals, type InvoiceContent, type InvoiceEdits, type InvoiceLine } from "@/lib/invoice/edits";
import { formatMoneyExact } from "@/db/lib/money";
import { Button } from "@/components/ui";
import { BTN } from "@/lib/constants/copy";

type LineDraft = { description: string; quantity: string; unitPrice: string };

type Draft = {
  billToName: string;
  billToDetails: string;
  lines: LineDraft[];
  issueDate: string;
  dueDate: string;
  note: string;
};

function toDraft(c: InvoiceContent): Draft {
  return {
    billToName: c.billToName,
    billToDetails: c.billToDetails,
    lines: c.lines.map((l) => ({
      description: l.description,
      quantity: String(l.quantity),
      unitPrice: String(l.unitPriceCents / 100),
    })),
    issueDate: c.issueDate,
    dueDate: c.dueDate,
    note: c.note,
  };
}

function num(s: string): number | null {
  const n = Number(s.replace(/rm/i, "").replace(/,/g, "").trim());
  return Number.isFinite(n) && s.trim() !== "" ? n : null;
}

/** Typed lines → real numbers, or null if any amount can't be read. */
function parseLines(lines: LineDraft[]): InvoiceLine[] | null {
  const out: InvoiceLine[] = [];
  for (const l of lines) {
    const q = num(l.quantity);
    const p = num(l.unitPrice);
    if (q === null || q < 0 || p === null) return null;
    out.push({ description: l.description.trim(), quantity: q, unitPriceCents: Math.round(p * 100) });
  }
  return out;
}

export default function InvoiceEditor({
  dealId,
  clientId,
  clientName,
  invoiceNumber,
  hasEdits,
  content,
  defaults,
}: {
  dealId: string;
  clientId: string;
  clientName: string;
  invoiceNumber: string | null;
  hasEdits: boolean;
  content: InvoiceContent;
  defaults: InvoiceContent;
}) {
  const initial = useMemo(() => toDraft(content), [content]);
  const base = useMemo(() => toDraft(defaults), [defaults]);
  const [draft, setDraft] = useState<Draft>(initial);
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(initial));
  const [saving, setSaving] = useState(false);
  const [savedOnce, setSavedOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const pdfCount = useRef(0);

  const dirty = JSON.stringify(draft) !== savedJson;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setLine = (i: number, patch: Partial<LineDraft>) =>
    set("lines", draft.lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const parsed = parseLines(draft.lines);
  const totals = parsed ? invoiceTotals(parsed) : null;

  async function save(): Promise<boolean> {
    if (!parsed) {
      setError("Please check the quantities and prices: each needs a number, for example 18 and 3500.");
      return false;
    }
    if (!draft.issueDate || !draft.dueDate) {
      setError("Please choose both the invoice date and the due date.");
      return false;
    }
    setError(null);
    setSaving(true);
    const snapshot = JSON.stringify(draft);
    // Only what differs from the automatic version is kept as an edit, so
    // untouched parts keep following the deal and client records.
    const edits: InvoiceEdits = {};
    if (draft.billToName.trim() !== base.billToName) edits.billToName = draft.billToName;
    if (draft.billToDetails.trim() !== base.billToDetails.trim()) edits.billToDetails = draft.billToDetails;
    if (JSON.stringify(draft.lines) !== JSON.stringify(base.lines)) edits.lines = parsed;
    if (draft.issueDate !== base.issueDate) edits.issueDate = draft.issueDate;
    if (draft.dueDate !== base.dueDate) edits.dueDate = draft.dueDate;
    if (draft.note.trim() !== base.note.trim()) edits.note = draft.note;
    try {
      const r = await saveInvoiceEdits(dealId, edits);
      if (!r.ok) {
        setError(r.error);
        return false;
      }
      setSavedJson(snapshot);
      setSavedOnce(true);
      return true;
    } catch {
      setError("Could not save. Please check your connection and try again.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function makePdf() {
    if (dirty && !(await save())) return;
    pdfCount.current += 1;
    setPdfUrl(`/api/invoice/pdf?dealId=${encodeURIComponent(dealId)}&v=${pdfCount.current}`);
  }

  function closePdf() {
    setPdfUrl(null);
    // Making the first PDF gives the invoice its number; show it on the page.
    if (!invoiceNumber) window.location.reload();
  }

  async function undoAll() {
    if (!confirm("Undo all your edits to this invoice? It goes back to the automatic version from the deal.")) return;
    setSaving(true);
    const r = await resetInvoiceEdits(dealId);
    setSaving(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    window.location.reload();
  }

  const grey = "#6B6660";

  return (
    <section>
      <DocToolbar
        back={{ href: `/clients/${clientId}`, label: clientName }}
        title={invoiceNumber ? `Edit tax invoice · ${invoiceNumber}` : "Edit tax invoice"}
        dirty={dirty}
        saving={saving}
        savedOnce={savedOnce}
        error={error}
        onSave={save}
        onMakePdf={makePdf}
        extra={
          hasEdits ? (
            <Button variant="text" onClick={undoAll} disabled={saving}>
              Undo all edits
            </Button>
          ) : null
        }
      />

      <div className="doc-paper">
        {/* Header */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            gap: 20,
            borderBottom: "2px solid #F97316",
            paddingBottom: 14,
            marginBottom: 26,
          }}
        >
          <div style={{ maxWidth: 320 }}>
            <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>{COMPANY.legalName}</div>
            <div style={{ fontSize: 12, color: grey, lineHeight: 1.5 }}>
              <div>SSM: {COMPANY.ssm}</div>
              {COMPANY.sstNumber ? <div>SST: {COMPANY.sstNumber}</div> : null}
              {COMPANY.address.map((line) => (
                <div key={line}>{line}</div>
              ))}
              <div>
                {COMPANY.email} · {COMPANY.phone}
              </div>
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: "#F97316", letterSpacing: "0.14em", marginBottom: 6 }}>
              TAX INVOICE
            </div>
            <div style={{ fontSize: invoiceNumber ? 20 : 12, fontWeight: invoiceNumber ? 700 : 400, color: invoiceNumber ? undefined : grey, marginBottom: 6 }}>
              {invoiceNumber ?? "Number is given when you make the PDF"}
            </div>
            <label style={{ display: "block", fontSize: 12, color: grey, marginBottom: 4 }}>
              Issued{" "}
              <input
                type="date"
                className="doc-input"
                aria-label="Invoice date"
                value={draft.issueDate}
                onChange={(e) => set("issueDate", e.target.value)}
              />
            </label>
            <label style={{ display: "block", fontSize: 12, color: grey }}>
              Due{" "}
              <input
                type="date"
                className="doc-input"
                aria-label="Due date"
                value={draft.dueDate}
                onChange={(e) => set("dueDate", e.target.value)}
              />
            </label>
          </div>
        </div>

        {/* Bill to */}
        <div style={{ marginBottom: 22, maxWidth: 420 }}>
          <div className="doc-h2">Bill to</div>
          <EditableText
            singleLine
            ariaLabel="Bill to: company name"
            placeholder="Client company name"
            value={draft.billToName}
            onChange={(v) => set("billToName", v)}
            style={{ fontWeight: 700 }}
          />
          <EditableText
            ariaLabel="Bill to: contact and address"
            placeholder="Contact person, address, registration number…"
            value={draft.billToDetails}
            onChange={(v) => set("billToDetails", v)}
          />
        </div>

        {/* Lines */}
        <div style={{ border: "1px solid #E5E1DA", borderRadius: 4, marginBottom: 6, overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 520, borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ background: "#F8F6F2", fontSize: 11, color: grey, textTransform: "uppercase", letterSpacing: "0.08em" }}>
                <th style={{ textAlign: "left", padding: "8px 10px" }}>Description</th>
                <th style={{ textAlign: "right", padding: "8px 6px", width: 76 }}>Qty</th>
                <th style={{ textAlign: "right", padding: "8px 6px", width: 120 }}>Unit price (RM)</th>
                <th style={{ textAlign: "right", padding: "8px 10px", width: 120 }}>Amount</th>
                <th style={{ width: 30 }} />
              </tr>
            </thead>
            <tbody>
              {draft.lines.map((l, i) => {
                const q = num(l.quantity);
                const p = num(l.unitPrice);
                const amount = q !== null && p !== null ? Math.round(q * Math.round(p * 100)) : null;
                return (
                  <tr key={i} style={{ borderTop: "1px solid #E5E1DA", verticalAlign: "top" }}>
                    <td style={{ padding: "6px 10px" }}>
                      <EditableText
                        ariaLabel={`Line ${i + 1} description`}
                        placeholder="What you're charging for"
                        value={l.description}
                        onChange={(v) => setLine(i, { description: v })}
                      />
                    </td>
                    <td style={{ padding: "6px", textAlign: "right" }}>
                      <input
                        inputMode="decimal"
                        aria-label={`Line ${i + 1} quantity`}
                        className="doc-input"
                        style={{ width: 62, textAlign: "right" }}
                        value={l.quantity}
                        onChange={(e) => setLine(i, { quantity: e.target.value })}
                      />
                    </td>
                    <td style={{ padding: "6px", textAlign: "right" }}>
                      <input
                        inputMode="decimal"
                        aria-label={`Line ${i + 1} unit price in ringgit`}
                        className="doc-input"
                        style={{ width: 104, textAlign: "right" }}
                        value={l.unitPrice}
                        onChange={(e) => setLine(i, { unitPrice: e.target.value })}
                      />
                    </td>
                    <td className="tabular-nums" style={{ padding: "9px 10px", textAlign: "right" }}>
                      {amount !== null ? formatMoneyExact(amount) : "—"}
                    </td>
                    <td style={{ padding: "7px 4px" }}>
                      <button
                        type="button"
                        className="doc-tool"
                        disabled={draft.lines.length <= 1}
                        onClick={() => set("lines", draft.lines.filter((_, k) => k !== i))}
                        aria-label={`Remove line ${i + 1}`}
                        title="Remove line"
                      >
                        <X size={13} aria-hidden />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <button
          type="button"
          className="doc-add"
          disabled={draft.lines.length >= 20}
          onClick={() => set("lines", [...draft.lines, { description: "", quantity: "1", unitPrice: "0" }])}
        >
          <Plus size={13} aria-hidden /> Add a line
        </button>
        <span style={{ fontSize: 12, color: "#8A847B", marginLeft: 8 }}>
          For a discount, add a line with a minus price, e.g. -500.
        </span>

        {/* Totals */}
        <div style={{ display: "flex", justifyContent: "flex-end", margin: "18px 0 26px" }}>
          <div style={{ width: 300 }}>
            <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: grey }}>
              <span>Subtotal (excl. SST)</span>
              <span className="tabular-nums" style={{ color: "#1A1A1A" }}>
                {totals ? formatMoneyExact(totals.subtotalCents) : "—"}
              </span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: grey }}>
              <span>SST 8%</span>
              <span className="tabular-nums" style={{ color: "#1A1A1A" }}>
                {totals ? formatMoneyExact(totals.sstCents) : "—"}
              </span>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                paddingTop: 8,
                marginTop: 4,
                borderTop: "1px solid #E5E1DA",
                fontWeight: 700,
                fontSize: 15,
              }}
            >
              <span>Total payable</span>
              <span className="tabular-nums" style={{ color: "#F97316" }}>
                {totals ? formatMoneyExact(totals.totalCents) : "—"}
              </span>
            </div>
          </div>
        </div>

        {/* Payment instructions (your own company details) */}
        <div style={{ background: "#F8F6F2", border: "1px solid #E5E1DA", borderRadius: 4, padding: 12, marginBottom: 14 }}>
          <div className="doc-h2">Payment instructions</div>
          <div style={{ display: "grid", gridTemplateColumns: "130px 1fr", rowGap: 2, fontSize: 13 }}>
            <span style={{ color: grey }}>Bank</span>
            <span>{COMPANY.bank.name}</span>
            <span style={{ color: grey }}>Account name</span>
            <span>{COMPANY.bank.accountName}</span>
            <span style={{ color: grey }}>Account number</span>
            <span>{COMPANY.bank.accountNumber}</span>
            <span style={{ color: grey }}>SWIFT</span>
            <span>{COMPANY.bank.swift}</span>
            <span style={{ color: grey }}>Reference</span>
            <span>{invoiceNumber ?? "The invoice number"}</span>
          </div>
        </div>

        <div style={{ textAlign: "center", color: grey, fontSize: 12.5 }}>
          <EditableText
            ariaLabel="Note at the bottom of the invoice"
            placeholder="A closing note (optional)"
            value={draft.note}
            onChange={(v) => set("note", v)}
            style={{ textAlign: "center" }}
          />
        </div>
      </div>

      <p className="mx-auto mt-4 max-w-[820px] text-center text-xs text-muted">
        Saving changed amounts also updates this deal&apos;s value, so the client page and dashboard always match the
        invoice. Your own company and bank details are the same on every invoice and aren&apos;t edited here.
      </p>

      <Modal
        open={pdfUrl !== null}
        onClose={closePdf}
        title={invoiceNumber ? `Tax invoice · ${invoiceNumber}` : "Tax invoice"}
        size="lg"
      >
        {pdfUrl && (
          <div className="space-y-4">
            <iframe
              src={pdfUrl}
              className="h-[70vh] w-full rounded-md border border-border bg-white"
              title="Tax invoice"
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="ghost" onClick={closePdf}>
                Keep editing
              </Button>
              <a href={pdfUrl} download={invoiceNumber ? `${invoiceNumber}.pdf` : "invoice.pdf"} className="btn">
                {BTN.downloadPdf}
              </a>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}
