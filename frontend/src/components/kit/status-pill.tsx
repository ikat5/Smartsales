import { Icon } from "@/components/Icon";
import type { Status } from "@/lib/status";

// Colour, icon shape and word all say the same thing, so it reads in greyscale and for colour-blind users.
const LOOK = {
  good: { icon: "check", word: "On track", cls: "bg-good-50 text-good-700 ring-good-700/25" },
  watch: { icon: "clock", word: "Watch", cls: "bg-watch-50 text-watch-700 ring-watch-700/25" },
  problem: { icon: "alert", word: "Problem", cls: "bg-problem-50 text-problem-700 ring-problem-700/25" },
} as const;

export function StatusPill({ status, label, testId }: { status: Status; label?: string; testId?: string }) {
  const look = LOOK[status];
  return (
    <span data-status={status} data-testid={testId} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[13px] font-medium leading-5 ring-1 ring-inset ${look.cls}`}>
      <Icon name={look.icon} className="h-3.5 w-3.5 shrink-0" />
      {label ?? look.word}
    </span>
  );
}
