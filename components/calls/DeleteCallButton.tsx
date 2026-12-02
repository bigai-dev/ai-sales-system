"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteCall } from "@/app/(dashboard)/calls/actions";
import { Button, ErrorText } from "@/components/ui";

/** Removes a planned call that never happened. Shown only before the call is reviewed. */
export default function DeleteCallButton({ callId, backHref }: { callId: string; backHref: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  function remove() {
    if (!confirm("Delete this call? Its call plan and notes will be removed. This can't be undone.")) return;
    setError(null);
    start(async () => {
      const r = await deleteCall(callId);
      if (!r.ok) setError(r.error);
      else router.replace(backHref);
    });
  }

  return (
    <>
      <ErrorText className="text-xs">{error}</ErrorText>
      <Button variant="textDanger" size="sm" onClick={remove} disabled={pending}>
        {pending ? "Deleting…" : "Delete call"}
      </Button>
    </>
  );
}
