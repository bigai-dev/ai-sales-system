"use client";
import type { ReactNode } from "react";
import { BackLink, Button, ErrorText } from "@/components/ui";

/** The bar above a document editor: back link, save state, Save and Make PDF. */
export default function DocToolbar({
  back,
  title,
  dirty,
  saving,
  savedOnce,
  error,
  onSave,
  onMakePdf,
  extra,
}: {
  back: { href: string; label: string };
  title: string;
  dirty: boolean;
  saving: boolean;
  savedOnce: boolean;
  error: string | null;
  onSave: () => void;
  onMakePdf: () => void;
  extra?: ReactNode;
}) {
  const status = saving ? "Saving…" : dirty ? "Changes not saved yet" : savedOnce ? "All changes saved" : "No changes";
  return (
    <div className="sticky top-0 z-20 -mx-2 mb-5 border-b border-border-subtle bg-background/95 px-2 py-3 backdrop-blur">
      <div className="mb-2">
        <BackLink href={back.href} label={back.label} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold tracking-tight text-foreground">{title}</h1>
          <p className="mt-0.5 text-xs text-muted">
            Click any text on the page to change it. {status}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {extra}
          <Button variant="ghost" onClick={onSave} disabled={saving || !dirty}>
            {saving ? "Saving…" : "Save"}
          </Button>
          <Button onClick={onMakePdf} disabled={saving}>
            Make PDF
          </Button>
        </div>
      </div>
      <ErrorText className="mt-2 text-xs">{error}</ErrorText>
    </div>
  );
}
