const MARKS = [25, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900] as const;

export function Ruler() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute right-6 top-24 bottom-0 hidden select-none flex-col overflow-hidden font-mono text-[12px] leading-none text-ink-3 lg:flex"
    >
      {MARKS.map((mark) => (
        <div key={mark} className="flex h-[72px] shrink-0 items-start gap-1.5">
          <span className="mt-[5px] h-px w-1.5 bg-hairline" />
          <span className="tabular-nums">{mark}</span>
        </div>
      ))}
    </div>
  );
}
