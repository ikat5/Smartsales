"use client";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";

const TONE = { busy: ["clock", "text-slate-700"], done: ["check", "text-good-700"], failed: ["alert", "text-problem-700"] } as const;

/** One line for a job: the words say the state, the icon and colour repeat it, and a running job shows how long it has taken. No fake percentage: the server does not report one. */
export function JobProgress({ tone, children, testId }: { tone: keyof typeof TONE; children: React.ReactNode; testId?: string }) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    if (tone !== "busy") return;
    const t = setInterval(() => setSec((s) => s + 1), 1000);
    return () => { clearInterval(t); setSec(0); };
  }, [tone]);
  const [icon, cls] = TONE[tone];
  return (
    <p className={`flex items-start gap-2 text-sm ${cls}`} role={tone === "failed" ? "alert" : "status"}>
      <Icon name={icon} className="mt-0.5 h-4 w-4 shrink-0" />
      <span data-testid={testId}>{children}</span>
      {tone === "busy" && <span aria-hidden className="ml-auto shrink-0 tabular-nums text-slate-600">{Math.floor(sec / 60)}:{String(sec % 60).padStart(2, "0")}</span>}
    </p>
  );
}
