"use client";
import { AnimatePresence, motion } from "motion/react";
import { Children, isValidElement, type ReactNode } from "react";
import { SPRING_MORPH } from "@/lib/motion";

/** A list whose new items spring in at the top; the bottom edge fades out. Children must be keyed. */
export function AnimatedList({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <ul className={className} style={{ maskImage: "linear-gradient(to bottom, #000 75%, transparent)" }} /* slop-ok: fade mask */>
      <AnimatePresence initial={false}>
        {Children.map(children, (c) => isValidElement(c) && (
          <motion.li key={c.key} layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={SPRING_MORPH}>{c}</motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}
