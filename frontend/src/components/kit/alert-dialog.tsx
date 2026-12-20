"use client";
import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useId, useRef, useState } from "react";
import { Button, inputCls } from "@/components/ui";
import { confirmMatches } from "@/lib/admin";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** Plain list of exactly what will be deleted or changed. */
  consequences?: string[];
  /** Unlocks the confirm button only when this exact text (a company name) is typed. */
  typed?: { expected: string; label: string };
  confirmLabel: string;
  /** Red button for deleting; a plain one for a change that can be redone. */
  danger?: boolean;
  onConfirm: () => Promise<unknown> | void;
  testId?: string;
};

const CANCEL = "inline-flex min-h-11 items-center justify-center rounded-full bg-surface px-4 py-2 text-sm font-medium text-ink ring-1 ring-inset ring-hairline-strong transition-[transform,background-color,box-shadow] duration-[120ms] ease-(--ease-out) hover:bg-subtle active:scale-[0.97] sm:min-h-10";

/** Base UI AlertDialog: traps focus, Escape and Cancel close it. Focus starts on Cancel unless a name must be typed. */
export function ConfirmDialog({ open, onOpenChange, title, description, consequences, typed, confirmLabel, danger = true, onConfirm, testId }: Props) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const field = useId();
  const unlocked = !typed || confirmMatches(text, typed.expected);
  const run = async () => {
    if (busy || !unlocked) return; // a second press while the request runs does nothing
    setBusy(true);
    try { await onConfirm(); } finally { setBusy(false); setText(""); onOpenChange(false); }
  };
  return (
    <AlertDialog.Root open={open} onOpenChange={(o) => { if (!busy) { onOpenChange(o); if (!o) setText(""); } }}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-[color:var(--sg-canvas)]/60 transition-opacity duration-150 ease-(--ease-out) data-starting-style:opacity-0 data-ending-style:opacity-0 dark:bg-[color:var(--sg-canvas)]/70" />
        <AlertDialog.Popup
          data-testid={testId}
          initialFocus={typed ? undefined : cancel}
          className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-hairline bg-raised p-5 text-ink shadow-[var(--shadow-overlay)] transition-[opacity,scale] duration-150 ease-(--ease-out) data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0"
        >
          <AlertDialog.Title className="font-display text-balance text-lg font-bold text-ink">{title}</AlertDialog.Title>
          {description && <AlertDialog.Description className="mt-1.5 text-[15px] text-ink-2">{description}</AlertDialog.Description>}
          {consequences && (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-[15px] text-ink" data-testid="consequences">
              {consequences.map((c) => <li key={c}>{c}</li>)}
            </ul>
          )}
          {typed && (
            <div className="mt-4">
              <label htmlFor={field} className="block text-sm font-medium text-ink-2">{typed.label}</label>
              <input id={field} className={`${inputCls} mt-1`} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" spellCheck={false} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void run(); } }} />
            </div>
          )}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <AlertDialog.Close ref={cancel} className={CANCEL} disabled={busy}>Cancel</AlertDialog.Close>
            <Button kind={danger ? "danger" : "primary"} disabled={!unlocked} loading={busy} onClick={run} testId="confirm-action">{confirmLabel}</Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
