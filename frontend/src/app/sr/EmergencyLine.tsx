"use client";
import Link from "next/link";
import { Glyph } from "@/components/app/Glyph";
import type { MyEmergencies } from "@/lib/emergency";
import { useLang } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

/** What cannot wait: goods to count, or an open report. */
export function EmergencyLine() {
  const { t } = useLang();
  const d = useApi<MyEmergencies>("/field/sr/emergencies").data; // without an answer the button on top still opens the page
  const give = d?.transfers?.[0], open = d?.reports?.find((r) => r.status !== "resolved");
  if (!give && !open) return null;
  return (
    <Link href="/sr/emergency" className="ap-row" data-testid="emergency-line">
      <span className="text-watch-700"><Glyph name="warn" /></span>
      <span className="min-w-0 flex-1 break-words">{give ? t("emGives", { name: give.giver }) : `${t(`emt_${open!.type}`)}: ${t(`ems_${open!.status}`)}`}</span><Glyph name="right" size={18} />
    </Link>
  );
}
