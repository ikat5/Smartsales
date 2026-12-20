/** The Salesgate mark: a lintel over two pillars; the opening is 10 × 16 (1:1.6). currentColor only. */
export function GateMark({ className = "h-7 w-7", title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={`sg-gate ${className}`} fill="currentColor" role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <rect x="4" y="5" width="24" height="5" rx="1.5" />
      <rect className="sg-gate-l" x="6" y="11" width="5" height="16" rx="1.5" />
      <rect className="sg-gate-r" x="21" y="11" width="5" height="16" rx="1.5" />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return <span className={`font-display text-[19px] font-extrabold tracking-[-0.03em] ${className}`}>Salesgate</span>;
}
