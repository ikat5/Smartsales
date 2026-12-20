"use client";
import { Drawer } from "@base-ui/react/drawer";
import { MotionConfig } from "motion/react";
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
      <MotionConfig reducedMotion="user">
        <Drawer.Provider>
          <Drawer.IndentBackground className="sg-indent-bg" />
          <Drawer.Indent className="sg-indent">{children}</Drawer.Indent>
        </Drawer.Provider>
      </MotionConfig>
      <Toaster
        position="top-center"
        closeButton
        theme={theme}
        toastOptions={{
          classNames: {
            toast: "!rounded-2xl !border !border-hairline !bg-raised !text-ink !shadow-[var(--shadow-raised)] font-sans",
            description: "!text-ink-2",
          },
        }}
      />
    </>
  );
}
