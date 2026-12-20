import { Icon } from "@/components/Icon";

export type Step = { label: string; state: "done" | "current" | "next" };

/** A real sequence the user follows (upload, first-time setup). Not for decoration. */
export function Stepper({ steps, label = "Steps" }: { steps: Step[]; label?: string }) {
  return (
    <ol aria-label={label} className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm">
      {steps.map((s, i) => (
        <li key={s.label} aria-current={s.state === "current" ? "step" : undefined} className="flex items-center gap-2">
          <span
            className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums ${
              s.state === "done" ? "bg-good-700 text-white" : s.state === "current" ? "bg-brand-700 text-white" : "bg-white text-slate-600 ring-1 ring-inset ring-slate-300"
            }`}
          >
            {s.state === "done" ? <Icon name="check" className="h-3.5 w-3.5" /> : i + 1}
          </span>
          <span className={s.state === "next" ? "text-slate-600" : "font-medium text-slate-900"}>
            {s.label}
            <span className="sr-only">{s.state === "done" ? " (done)" : s.state === "current" ? " (current step)" : ""}</span>
          </span>
          {i < steps.length - 1 && <span aria-hidden className="h-px w-6 bg-slate-300" />}
        </li>
      ))}
    </ol>
  );
}
