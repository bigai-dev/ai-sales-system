"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Modal from "./Modal";
import type { ProposalDoc } from "@/lib/exporters/proposal";
import type { Result } from "@/lib/types";
import { Button, ErrorText } from "@/components/ui";
import { BTN } from "@/lib/constants/copy";

type GenerateResult = Result<{
  id: string;
  doc: ProposalDoc;
  markdown: string;
  pricing: { totalCents: number; cohortSize: number };
}>;

type Phase = { kind: "idle" } | { kind: "loading" } | { kind: "opening" } | { kind: "error"; message: string };

export default function GenerateProposalButton({
  clientId,
  disabled = false,
  disabledHint,
}: {
  clientId: string;
  /** When no readiness check exists yet the button is shown but can't run. */
  disabled?: boolean;
  disabledHint?: string;
}) {
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const abortRef = useRef<AbortController | null>(null);
  const router = useRouter();

  async function run() {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setPhase({ kind: "loading" });
    setOpen(true);

    let generation: GenerateResult;
    try {
      const res = await fetch("/api/proposal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId }),
        signal: ac.signal,
      });
      generation = (await res.json()) as GenerateResult;
    } catch (e) {
      if (ac.signal.aborted) return;
      setPhase({ kind: "error", message: (e as Error).message });
      return;
    }

    if (!generation.ok) {
      setPhase({ kind: "error", message: generation.error });
      return;
    }
    if (!generation.data) {
      setPhase({ kind: "error", message: "The AI returned nothing. Try again." });
      return;
    }

    // The draft is saved. Open it in the editor so it can be read and
    // changed first; the PDF is only made from there.
    setPhase({ kind: "opening" });
    router.push(`/clients/${clientId}/proposals/${generation.data.id}`);
  }

  function cancel() {
    abortRef.current?.abort();
    abortRef.current = null;
    setPhase({ kind: "idle" });
    setOpen(false);
  }

  function close() {
    if (phase.kind === "loading") {
      cancel();
      return;
    }
    setOpen(false);
  }

  return (
    <>
      <Button onClick={run} disabled={disabled} title={disabled ? disabledHint : undefined}>
        {BTN.generateProposal}
      </Button>
      <Modal open={open} onClose={close} title="Workshop proposal" size="lg">
        {(phase.kind === "loading" || phase.kind === "opening") && (
          <div className="flex flex-col items-center gap-4 py-12 text-center">
            <div className="text-sm">
              {phase.kind === "loading"
                ? "Writing the proposal from the readiness check…"
                : "Draft ready. Opening it for you to edit…"}
            </div>
            <div className="max-w-sm text-xs text-muted">
              {phase.kind === "loading"
                ? "The AI matches each gap it found to a Day 1 or Day 2 module. About 20 seconds."
                : "You can change anything before making the PDF."}
            </div>
            <div className="bar-track w-32">
              <div
                className="bar-fill"
                style={{ transform: `scaleX(${phase.kind === "loading" ? 0.55 : 0.95})` }}
              />
            </div>
            {phase.kind === "loading" && (
              <Button variant="ghost" onClick={cancel} className="mt-2">
                {BTN.cancel}
              </Button>
            )}
          </div>
        )}

        {phase.kind === "error" && (
          <div className="space-y-4 py-6">
            <ErrorText>{phase.message}</ErrorText>
            <p className="text-xs text-muted">
              A proposal needs a readiness check first. If one exists, just try again.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={close}>
                {BTN.close}
              </Button>
              <Button onClick={run}>{BTN.tryAgain}</Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
