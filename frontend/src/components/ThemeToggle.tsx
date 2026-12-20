"use client";
import { useId, useRef } from "react";
import { setThemeChoice, useTheme, wipeOrigin } from "@/lib/theme";

const DEFAULT_LABEL = { toLight: "Switch to light theme", toDark: "Switch to dark theme" };

export function ThemeToggle({
  size = "md",
  label = DEFAULT_LABEL,
}: {
  size?: "md" | "lg";
  label?: { toLight: string; toDark: string };
}) {
  const theme = useTheme();
  const ref = useRef<HTMLButtonElement>(null);
  const maskId = useId();
  const dark = theme === "dark";

  function onClick() {
    const next = dark ? "light" : "dark";
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
    if (!doc.startViewTransition || reduce || !ref.current) {
      setThemeChoice(next);
      return;
    }
    const { x, y, r } = wipeOrigin(ref.current.getBoundingClientRect(), window.innerWidth, window.innerHeight);
    const vt = doc.startViewTransition(() => setThemeChoice(next));
    vt.ready
      .then(() => {
        document.documentElement.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
          { duration: 400, easing: "cubic-bezier(0.32, 0.72, 0, 1)", pseudoElement: "::view-transition-new(root)" },
        );
      })
      .catch(() => {});
  }

  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-pressed={!dark}
      aria-label={dark ? label.toLight : label.toDark}
      data-testid="theme-toggle"
      className={`${size === "lg" ? "h-12 w-12" : "h-10 w-10"} grid shrink-0 place-items-center rounded-full ring-1 ring-hairline text-ink-2 hover:text-ink active:scale-[0.95] transition-transform duration-[120ms] ease-(--ease-out)`}
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" fill="none" aria-hidden="true">
        <mask id={maskId}>
          <rect width="24" height="24" fill="white" />
          <circle cx="17" cy="7" r="6" fill="black" />
        </mask>
        <circle
          cx="12"
          cy="12"
          r={dark ? 8 : 4.5}
          fill={dark ? "currentColor" : "none"}
          mask={dark ? `url(#${maskId})` : undefined}
          style={{ transition: "r 200ms var(--ease-out)" }}
        />
        <g
          style={{
            transformOrigin: "center",
            opacity: dark ? 0 : 1,
            transform: dark ? "scale(0.5) rotate(-45deg)" : "scale(1) rotate(0deg)",
            transition: "transform 200ms var(--ease-out), opacity 200ms var(--ease-out)",
          }}
        >
          <path d="M12 2v2 M12 20v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M2 12h2 M20 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4" />
        </g>
      </svg>
    </button>
  );
}
