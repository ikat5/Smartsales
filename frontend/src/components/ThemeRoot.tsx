"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { Toaster } from "sonner";
import { currentTheme, isThemeShortcut, setThemeChoice, syncThemeForPath, useTheme } from "@/lib/theme";

export function ThemeRoot({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const theme = useTheme();

  useEffect(() => {
    syncThemeForPath(path);
  }, [path]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as { tagName?: string; isContentEditable?: boolean } | null;
      if (!isThemeShortcut({ key: e.key, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, target })) return;
      e.preventDefault();
      setThemeChoice(currentTheme() === "dark" ? "light" : "dark");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      {children}
      <Toaster position="top-center" closeButton theme={theme} />
    </>
  );
}
