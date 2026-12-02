"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import Modal from "@/components/Modal";
import DocToolbar from "./DocToolbar";
import EditableText from "./EditableText";
import { updateProposal } from "@/lib/ai/proposal";
import { pricingFor } from "@/lib/exporters/proposal";
import { VENUE_LABEL, type StoredProposal } from "@/lib/schemas/proposal";
import { formatMoneyExact } from "@/db/lib/money";
import { safeFilename } from "@/lib/format/filename";
import { Button } from "@/components/ui";
import { BTN } from "@/lib/constants/copy";

type Venue = StoredProposal["logistics"]["venueRecommendation"];
type Module = { title: string; rationale: string };

/** Everything on the page that can change, in one object. */
type Draft = {
  docTitle: string;
  size: string; // kept as typed text so the box can be cleared while typing
  rationale: string;
  day1Theme: string;
  day1Modules: Module[];
  day2Theme: string;
  day2Modules: Module[];
  dates: string[];
  venue: Venue;
  venueRationale: string;
  perPax: string; // ringgit, as typed
  followUps: string[];
  nextSteps: string[];
  extra: { heading: string; body: string }[];
};

function toDraft(output: StoredProposal, clientName: string, cohortSize: number, perPaxCents: number): Draft {
  return {
    docTitle: output.docTitle ?? clientName,
    size: String(cohortSize),
    rationale: output.cohortRecommendation.rationale,
    day1Theme: output.contentSplit.day1Theme,
    day1Modules: output.contentSplit.day1Modules.map((m) => ({ ...m })),
    day2Theme: output.contentSplit.day2Theme,
    day2Modules: output.contentSplit.day2Modules.map((m) => ({ ...m })),
    dates: [...output.proposedDates],
    venue: output.logistics.venueRecommendation,
    venueRationale: output.logistics.venueRationale,
    perPax: String(perPaxCents / 100),
    followUps: [...output.followUps],
    nextSteps: [...output.nextSteps],
    extra: (output.extraSections ?? []).map((s) => ({ ...s })),
  };
}

function parseSize(s: string): number | null {
  const n = Number(s.trim());
  return Number.isInteger(n) && n >= 1 && n <= 1000 ? n : null;
}

function parsePerPaxCents(s: string): number | null {
  const n = Number(s.replace(/rm/i, "").replace(/,/g, "").trim());
  return Number.isFinite(n) && n >= 0 && s.trim() !== "" ? Math.round(n * 100) : null;
}

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export default function ProposalEditor({
  proposalId,
  clientId,
  clientName,
  generatedAt,
  output,
  cohortSize,
  perPaxCents,
}: {
  proposalId: string;
  clientId: string;
  clientName: string;
  generatedAt: number;
  output: StoredProposal;
  cohortSize: number;
  perPaxCents: number;
}) {
  const initial = useMemo(
    () => toDraft(output, clientName, cohortSize, perPaxCents),
    [output, clientName, cohortSize, perPaxCents],
  );
  const [draft, setDraft] = useState<Draft>(initial);
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(initial));
  const [saving, setSaving] = useState(false);
  const [savedOnce, setSavedOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const pdfCount = useRef(0);

  const dirty = JSON.stringify(draft) !== savedJson;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  // Warn before leaving the page with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const size = parseSize(draft.size);
  const perPax = parsePerPaxCents(draft.perPax);
  const pricing = size !== null && perPax !== null ? pricingFor(size, perPax) : null;

  async function save(): Promise<boolean> {
    if (size === null) {
      setError("Please enter the number of attendees (a whole number, 1 or more).");
      return false;
    }
    if (perPax === null) {
      setError("Please enter the price per person as a number, for example 3500.");
      return false;
    }
    setError(null);
    setSaving(true);
    const snapshot = JSON.stringify(draft);
    try {
      const r = await updateProposal(proposalId, {
        perPaxCents: perPax,
        output: {
          docTitle: draft.docTitle.trim() === clientName ? "" : draft.docTitle,
          cohortRecommendation: { size, rationale: draft.rationale },
          contentSplit: {
            day1Theme: draft.day1Theme,
            day1Modules: draft.day1Modules,
            day2Theme: draft.day2Theme,
            day2Modules: draft.day2Modules,
          },
          proposedDates: draft.dates,
          logistics: { venueRecommendation: draft.venue, venueRationale: draft.venueRationale },
          followUps: draft.followUps,
          nextSteps: draft.nextSteps,
          extraSections: draft.extra,
        },
      });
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
    // The PDF is built fresh from what was just saved. The counter makes the
    // address new each time, so the browser never shows an older copy.
    pdfCount.current += 1;
    setPdfUrl(`/api/proposal/pdf?id=${encodeURIComponent(proposalId)}&v=${pdfCount.current}`);
  }

  const dateStr = new Date(generatedAt).toLocaleDateString("en-MY", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

  return (
    <section>
      <DocToolbar
        back={{ href: `/clients/${clientId}`, label: clientName }}
        title="Edit proposal"
        dirty={dirty}
        saving={saving}
        savedOnce={savedOnce}
        error={error}
        onSave={save}
        onMakePdf={makePdf}
      />

      <div className="doc-paper">
        {/* Cover */}
        <div style={{ borderBottom: "2px solid #F97316", paddingBottom: 14, marginBottom: 26 }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.14em", color: "#F97316", marginBottom: 8 }}>
            2-DAY VIBE-CODING WORKSHOP PROPOSAL
          </div>
          <EditableText
            singleLine
            ariaLabel="Proposal title"
            placeholder={clientName}
            value={draft.docTitle}
            onChange={(v) => set("docTitle", v)}
            style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.2 }}
          />
          <div style={{ fontSize: 12.5, color: "#6B6660", marginTop: 4 }}>Prepared {dateStr}</div>
        </div>

        {/* Group size */}
        <DocSection title="Recommended cohort">
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <input
              type="number"
              min={1}
              max={1000}
              aria-label="Number of attendees"
              className="doc-input"
              style={{ width: 76, fontSize: 16, fontWeight: 700 }}
              value={draft.size}
              onChange={(e) => set("size", e.target.value)}
            />
            <span style={{ fontSize: 16, fontWeight: 700 }}>attendees</span>
          </div>
          <EditableText
            ariaLabel="Why this group size"
            placeholder="Why this group size…"
            value={draft.rationale}
            onChange={(v) => set("rationale", v)}
          />
        </DocSection>

        <DaySection
          day={1}
          theme={draft.day1Theme}
          modules={draft.day1Modules}
          onTheme={(v) => set("day1Theme", v)}
          onModules={(v) => set("day1Modules", v)}
        />
        <DaySection
          day={2}
          theme={draft.day2Theme}
          modules={draft.day2Modules}
          onTheme={(v) => set("day2Theme", v)}
          onModules={(v) => set("day2Modules", v)}
        />

        <DocSection title="Proposed dates">
          <BulletList
            items={draft.dates}
            onChange={(v) => set("dates", v)}
            label="Proposed date"
            placeholder="e.g. Mon–Tue, 16–17 June 2026"
            addLabel="Add a date"
          />
        </DocSection>

        <DocSection title="Venue">
          <select
            aria-label="Venue"
            className="doc-input"
            style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}
            value={draft.venue}
            onChange={(e) => set("venue", e.target.value as Venue)}
          >
            {(Object.keys(VENUE_LABEL) as Venue[]).map((v) => (
              <option key={v} value={v}>
                {VENUE_LABEL[v]}
              </option>
            ))}
          </select>
          <EditableText
            ariaLabel="Why this venue"
            placeholder="Why this venue…"
            value={draft.venueRationale}
            onChange={(v) => set("venueRationale", v)}
          />
        </DocSection>

        <DocSection title="Investment">
          <div style={{ background: "#F8F6F2", border: "1px solid #E5E1DA", borderRadius: 4, padding: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "3px 0" }}>
              <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                {size ?? "?"} pax × RM
                <input
                  inputMode="decimal"
                  aria-label="Price per person in ringgit, before SST"
                  className="doc-input"
                  style={{ width: 96 }}
                  value={draft.perPax}
                  onChange={(e) => set("perPax", e.target.value)}
                />
                /pax
              </span>
              <span className="tabular-nums">{pricing ? formatMoneyExact(pricing.subtotalCents) : "—"}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "#6B6660" }}>
              <span>+ 8% SST</span>
              <span className="tabular-nums">{pricing ? formatMoneyExact(pricing.sstCents) : "—"}</span>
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
              <span>Total incl. 8% SST</span>
              <span className="tabular-nums" style={{ color: "#F97316" }}>
                {pricing ? formatMoneyExact(pricing.totalCents) : "—"}
              </span>
            </div>
          </div>
          <p style={{ fontSize: 12, color: "#8A847B", marginTop: 6 }}>
            The number of people comes from “attendees” at the top. Totals work themselves out.
          </p>
        </DocSection>

        <DocSection title="Suggested follow-ups">
          <BulletList
            items={draft.followUps}
            onChange={(v) => set("followUps", v)}
            label="Follow-up"
            placeholder="A follow-up after the workshop…"
            addLabel="Add a follow-up"
          />
        </DocSection>

        <DocSection title="Next steps">
          <BulletList
            items={draft.nextSteps}
            onChange={(v) => set("nextSteps", v)}
            label="Next step"
            placeholder="What the client should do next…"
            addLabel="Add a next step"
          />
        </DocSection>

        {/* Free sections the person adds themselves */}
        {draft.extra.map((sec, i) => (
          <div key={i} style={{ marginBottom: 22 }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
              <div className="doc-h2" style={{ flex: 1, marginBottom: 4 }}>
                <EditableText
                  singleLine
                  ariaLabel={`Extra section ${i + 1} heading`}
                  placeholder="Section heading"
                  value={sec.heading}
                  onChange={(v) => set("extra", draft.extra.map((s, k) => (k === i ? { ...s, heading: v } : s)))}
                />
              </div>
              <RowTools
                onUp={i > 0 ? () => set("extra", move(draft.extra, i, i - 1)) : undefined}
                onDown={i < draft.extra.length - 1 ? () => set("extra", move(draft.extra, i, i + 1)) : undefined}
                onRemove={() => set("extra", draft.extra.filter((_, k) => k !== i))}
                what="section"
              />
            </div>
            <EditableText
              ariaLabel={`Extra section ${i + 1} text`}
              placeholder="Write anything here: terms, what's included, a personal note…"
              value={sec.body}
              onChange={(v) => set("extra", draft.extra.map((s, k) => (k === i ? { ...s, body: v } : s)))}
            />
          </div>
        ))}
        <button
          type="button"
          className="doc-add"
          disabled={draft.extra.length >= 12}
          onClick={() => set("extra", [...draft.extra, { heading: "", body: "" }])}
        >
          <Plus size={13} aria-hidden /> Add a new section
        </button>
      </div>

      <p className="mx-auto mt-4 max-w-[820px] text-center text-xs text-muted">
        Emptied sections and blank lines are left out of the PDF.
      </p>

      <Modal open={pdfUrl !== null} onClose={() => setPdfUrl(null)} title={`Proposal · ${clientName}`} size="lg">
        {pdfUrl && (
          <div className="space-y-4">
            <iframe
              src={pdfUrl}
              className="h-[70vh] w-full rounded-md border border-border bg-white"
              title={`Proposal for ${clientName}`}
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="ghost" onClick={() => setPdfUrl(null)}>
                Keep editing
              </Button>
              <a href={pdfUrl} download={safeFilename(clientName)} className="btn">
                {BTN.downloadPdf}
              </a>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}

function DocSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 22 }}>
      <div className="doc-h2">{title}</div>
      {children}
    </div>
  );
}

/** Move up, move down, remove: the little buttons beside a row. */
function RowTools({
  onUp,
  onDown,
  onRemove,
  what,
}: {
  onUp?: () => void;
  onDown?: () => void;
  onRemove: () => void;
  what: string;
}) {
  return (
    <span style={{ display: "inline-flex", flexShrink: 0, gap: 1, paddingTop: 2 }}>
      <button type="button" className="doc-tool" onClick={onUp} disabled={!onUp} aria-label={`Move ${what} up`} title="Move up">
        <ArrowUp size={13} aria-hidden />
      </button>
      <button type="button" className="doc-tool" onClick={onDown} disabled={!onDown} aria-label={`Move ${what} down`} title="Move down">
        <ArrowDown size={13} aria-hidden />
      </button>
      <button type="button" className="doc-tool" onClick={onRemove} aria-label={`Remove ${what}`} title="Remove">
        <X size={13} aria-hidden />
      </button>
    </span>
  );
}

function DaySection({
  day,
  theme,
  modules,
  onTheme,
  onModules,
}: {
  day: 1 | 2;
  theme: string;
  modules: Module[];
  onTheme: (v: string) => void;
  onModules: (v: Module[]) => void;
}) {
  const update = (i: number, patch: Partial<Module>) =>
    onModules(modules.map((m, k) => (k === i ? { ...m, ...patch } : m)));
  return (
    <div style={{ marginBottom: 22 }}>
      <div className="doc-h2" style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
        <span style={{ whiteSpace: "nowrap" }}>Day {day} —</span>
        <EditableText
          singleLine
          ariaLabel={`Day ${day} theme`}
          placeholder="Theme for the day"
          value={theme}
          onChange={onTheme}
        />
      </div>
      {modules.map((m, i) => (
        <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 6, marginBottom: 6 }}>
          <span style={{ color: "#F97316", fontWeight: 700, paddingTop: 2 }}>·</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <EditableText
              singleLine
              ariaLabel={`Day ${day} module ${i + 1} title`}
              placeholder="Module title"
              value={m.title}
              onChange={(v) => update(i, { title: v })}
              style={{ fontWeight: 700 }}
            />
            <EditableText
              ariaLabel={`Day ${day} module ${i + 1} description`}
              placeholder="What it covers and why it matters to this client…"
              value={m.rationale}
              onChange={(v) => update(i, { rationale: v })}
            />
          </div>
          <RowTools
            onUp={i > 0 ? () => onModules(move(modules, i, i - 1)) : undefined}
            onDown={i < modules.length - 1 ? () => onModules(move(modules, i, i + 1)) : undefined}
            onRemove={() => onModules(modules.filter((_, k) => k !== i))}
            what="module"
          />
        </div>
      ))}
      <button
        type="button"
        className="doc-add"
        disabled={modules.length >= 15}
        onClick={() => onModules([...modules, { title: "", rationale: "" }])}
      >
        <Plus size={13} aria-hidden /> Add a module
      </button>
    </div>
  );
}

function BulletList({
  items,
  onChange,
  label,
  placeholder,
  addLabel,
}: {
  items: string[];
  onChange: (v: string[]) => void;
  label: string;
  placeholder: string;
  addLabel: string;
}) {
  return (
    <>
      {items.map((item, i) => (
        <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 6, marginBottom: 4 }}>
          <span style={{ color: "#F97316", fontWeight: 700, paddingTop: 2 }}>·</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <EditableText
              ariaLabel={`${label} ${i + 1}`}
              placeholder={placeholder}
              value={item}
              onChange={(v) => onChange(items.map((x, k) => (k === i ? v : x)))}
            />
          </div>
          <RowTools
            onUp={i > 0 ? () => onChange(move(items, i, i - 1)) : undefined}
            onDown={i < items.length - 1 ? () => onChange(move(items, i, i + 1)) : undefined}
            onRemove={() => onChange(items.filter((_, k) => k !== i))}
            what={label.toLowerCase()}
          />
        </div>
      ))}
      <button type="button" className="doc-add" disabled={items.length >= 10} onClick={() => onChange([...items, ""])}>
        <Plus size={13} aria-hidden /> {addLabel}
      </button>
    </>
  );
}
