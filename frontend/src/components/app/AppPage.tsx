"use client";
import { useRouter } from "next/navigation";
import { useApp } from "./AppContext";
import { AppBar } from "./patterns";

/** The frame of an app page on a phone: title, a way back unless it is in the bottom menu, one column. */
export function AppPage({ title, sub, intro, children, ready = true, back, action }: { title: React.ReactNode; sub?: React.ReactNode; intro?: React.ReactNode; children: React.ReactNode; ready?: boolean; back?: string | (() => void); action?: React.ReactNode }) {
  const app = useApp();
  const router = useRouter();
  return (
    <div data-ready={ready ? "1" : undefined}>
      {app?.tab ? <div className="flex min-h-[60px] items-center justify-between gap-3 px-5 pt-3"><h1 className="ap-title min-w-0">{title}</h1>{action}</div>
        : <AppBar title={title} sub={sub} back={back ?? (() => router.back())} right={action} />}
      <div className="ap-screen space-y-6">{intro && <p className="ap-text text-ink-2">{intro}</p>}{children}</div>
    </div>
  );
}
