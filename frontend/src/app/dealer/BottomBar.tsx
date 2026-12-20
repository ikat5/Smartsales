"use client";

// The dealer's sticky action bar, in the thumb zone, sitting above RoleShell's shared bottom tab bar.
export function BottomBar({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="h-20 print:hidden" aria-hidden />
      <div
        className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-line bg-white px-4 py-2.5 shadow-overlay print:hidden"
        data-testid="dealer-bar"
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">{children}</div>
      </div>
    </>
  );
}
