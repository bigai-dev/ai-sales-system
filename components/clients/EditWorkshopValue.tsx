"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateClient } from "@/app/(dashboard)/clients/actions";
import { Button, ErrorText, Input } from "@/components/ui";
import { BTN } from "@/lib/constants/copy";

/** The "Workshop value" figure on a client's page, with a small Edit link. */
export default function EditWorkshopValue({
  clientId,
  cents,
  display,
}: {
  clientId: string;
  cents: number;
  display: string;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  function open() {
    setValue(cents > 0 ? String(Math.round(cents / 100)) : "");
    setError(null);
    setEditing(true);
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await updateClient(clientId, { arr: value });
      if (!r.ok) setError(r.error);
      else {
        setEditing(false);
        router.refresh();
      }
    });
  }

  if (!editing) {
    return (
      <div className="mt-1 flex items-baseline gap-3">
        <div className="v">{display}</div>
        <button type="button" onClick={open} className="text-xs text-muted underline hover:text-foreground">
          Edit
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={save} className="mt-2 space-y-2">
      <Input
        autoFocus
        aria-label="Workshop value before SST"
        placeholder="RM 70K or 70000"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        disabled={pending}
      />
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={pending}>
          {BTN.cancel}
        </Button>
      </div>
      <ErrorText className="text-xs">{error}</ErrorText>
    </form>
  );
}
