"use client";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/kit/alert-dialog";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";

type Props = { kind: "dealer" | "salesman" | "shop" | "request"; id: number; name: string; onRemoved: () => void };

/** The company removes a dealer, a salesman or a shop. The server says first what that changes. */
export function RemovePerson({ kind, id, name, onRemoved }: Props) {
  const [effects, setEffects] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const path = `/trade/people/${kind}/${id}`;
  async function ask() {
    setBusy(true);
    try { setEffects((await api<{ effects: string[] }>(path)).effects); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  async function remove() {
    try {
      await api(path, { method: "DELETE" });
      toast.success(`${name} was removed.`);
      onRemoved();
    } catch (e) { toast.error((e as Error).message); }
  }
  return (
    <>
      <Button kind="secondary" onClick={ask} loading={busy} testId={`remove-${kind}-${id}`}><span className="relative">Remove<span className="sr-only"> {name}</span></span></Button>
      <ConfirmDialog open={!!effects} onOpenChange={(o) => { if (!o) setEffects(null); }} title={`Remove ${name}?`} description="This cannot be undone here." consequences={effects ?? []} confirmLabel="Remove" onConfirm={remove} testId="remove-dialog" />
    </>
  );
}
