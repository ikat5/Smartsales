"use client";
import { useSyncExternalStore } from "react";

const WIDE = "(min-width: 1024px)";
/** True at 1024 px and up, where the menu is on the left; false on the server. */
export function useWide(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(WIDE);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}
