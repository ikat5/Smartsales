"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { fileProblem, sizeLabel } from "@/lib/upload";

/** One file. A drop, the keyboard (Tab to it, Enter or Space) and a phone's file picker all go through the same hidden input. */
export function DropZone({ file, onFile, accept, sheets = false, hint, testId, disabled }: { file: File | null; onFile: (f: File | null) => void; accept: string; sheets?: boolean; hint: string; testId?: string; disabled?: boolean }) {
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => { if (!file && input.current) input.current.value = ""; }, [file]); // the same file can then be chosen again

  function take(f: File | undefined) {
    const p = f ? fileProblem(f, sheets) : null;
    setProblem(p);
    if (p && input.current) input.current.value = ""; // so choosing the same file again still fires
    onFile(f && !p ? f : null);
  }

  return (
    <div>
      <label
        onDragOver={(e) => e.preventDefault()}
        onDragEnter={(e) => { e.preventDefault(); if (!disabled) setOver(true); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) take(e.dataTransfer.files[0]); }}
        className={`flex min-h-44 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition-colors duration-150 focus-within:ring-2 focus-within:ring-brand-600 focus-within:ring-offset-2 ${over ? "border-brand-600 bg-brand-50" : "border-slate-300 bg-white"} ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
      >
        <input ref={input} id={id} data-testid={testId} type="file" accept={accept} disabled={disabled} className="sr-only" aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${id}-hint ${id}-error` : `${id}-hint`} onChange={(e) => take(e.target.files?.[0])} />
        <Icon name="upload" className="h-8 w-8 text-brand-700" />
        {file ? (
          <>
            <span className="max-w-full break-all text-base font-medium text-slate-900">{file.name}</span>
            <span className="text-sm text-slate-600 tabular-nums">{sizeLabel(file.size)}</span>
          </>
        ) : (
          <span className="text-base font-medium text-slate-900">Drop your file here</span>
        )}
        <span className="inline-flex min-h-11 items-center rounded-lg bg-white px-4 text-sm font-medium text-slate-800 ring-1 ring-inset ring-slate-300">{file ? "Choose a different file" : "Or choose a file"}</span>
        <span id={`${id}-hint`} className="max-w-[48ch] text-[13px] text-slate-600">{hint}</span>
      </label>
      {problem && <p id={`${id}-error`} role="alert" className="mt-2 flex items-start gap-1.5 text-sm text-problem-700"><Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />{problem}</p>}
    </div>
  );
}
