import { useId } from "react";
import { inputCls } from "@/components/ui";

/** A number field with its unit inside it. The unit sits in the label, so a screen reader hears "Used kg". A negative figure is flagged in words at once. */
export function UnitInput({ unit, className = "", ...props }: { unit: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "size">) {
  const negative = Number(props.value) < 0;
  const note = useId();
  return (
    <span className="block">
      <span className="relative block">
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          aria-invalid={negative || undefined}
          aria-describedby={negative ? note : undefined}
          onWheel={(e) => e.currentTarget.blur()} // a scroll over a focused number field must not change it
          {...props}
          className={`${inputCls.replace("sm:text-sm", "")} pr-20 text-lg font-medium tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${negative ? "border-problem-600" : ""} ${className}`}
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-600">{unit}</span>
      </span>
      {negative && <span id={note} role="alert" className="mt-1 block text-xs text-problem-700">Cannot be negative.</span>}
    </span>
  );
}
