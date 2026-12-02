"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { reloadToday } from "./reload";
import { completeScratch } from "@/app/(dashboard)/today/actions";

/** Ticks a note off the Today list, then re-reads the list so it disappears. */
export default function DoneButton({ id }: { id: string }) {
  const [pending, setPending] = useState(false);

  async function done() {
    const fd = new FormData();
    fd.set("id", id);
    setPending(true);
    try {
      await completeScratch(fd);
    } catch {
      setPending(false);
      return;
    }
    reloadToday();
  }

  return (
    <button type="button" onClick={done} disabled={pending} className="btn-ghost btn-sm" aria-label="Mark done">
      <Check size={13} aria-hidden />
      {pending ? "Saving…" : "Done"}
    </button>
  );
}
