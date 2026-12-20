"use client";
import { Button, ErrorBox } from "@/components/ui";
import { useLang } from "@/lib/i18n";

/** What failed, and a Try again button in the SR's language (ErrorBox's own button is English only). */
export function LoadFailed({ error, onRetry }: { error: string; onRetry: () => void }) {
  const { t } = useLang();
  return (
    <div className="mx-auto max-w-7xl space-y-3 px-4 py-6 sm:px-6">
      <ErrorBox error={error} />
      <Button kind="secondary" size="lg" onClick={onRetry}>{t("retry")}</Button>
    </div>
  );
}
