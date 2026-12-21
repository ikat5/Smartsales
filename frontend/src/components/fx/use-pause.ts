"use client";
import { useEffect, useState, type RefObject } from "react";

/** True while the element is off screen or the tab is hidden: continuous animations pause on it. */
export function usePaused(ref: RefObject<Element | null>): boolean {
  const [off, setOff] = useState(false);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const el = ref.current;
    const io = el && new IntersectionObserver(([e]) => setOff(!e.isIntersecting)); // slop-ok: pauses animation off screen, never reveals content
    if (el && io) io.observe(el);
    const vis = () => setHidden(document.hidden);
    vis();
    document.addEventListener("visibilitychange", vis);
    return () => { io?.disconnect(); document.removeEventListener("visibilitychange", vis); };
  }, [ref]);
  return off || hidden;
}
