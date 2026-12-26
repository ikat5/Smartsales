"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { photoUrl } from "@/lib/api";
import { translate, type Lang } from "@/lib/i18n";
import { shrinkPhoto } from "@/lib/photo";
import type { Photo } from "@/lib/shop";

const BOX = "block h-24 w-24 shrink-0 rounded-xl border border-hairline bg-subtle object-cover";

/** A stored photo. The file needs the sign-in, so it is fetched and shown from memory. */
function Stored({ path, lang }: { path: string; lang: Lang }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true, made: string | null = null;
    photoUrl(path).then((u) => { if (live) { made = u; setUrl(u); } else URL.revokeObjectURL(u); }).catch(() => live && setFailed(true));
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [path]);
  if (failed) return <span className={`${BOX} !grid place-items-center text-problem-700`} role="img" aria-label={translate(lang, "photoBad")}><Icon name="alert" /></span>;
  if (!url) return <span className={`${BOX} animate-pulse motion-reduce:animate-none`} aria-hidden />;
  // eslint-disable-next-line @next/next/no-img-element -- a blob address, nothing for the image service to do
  return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={translate(lang, "photoAlt")} className={BOX} /></a>;
}

/** Stored photos; `base` is the address they are read from. */
export function PhotoRow({ base, photos, lang, onRemove }: { base: string; photos: Photo[]; lang: Lang; onRemove?: (id: string) => void }) {
  if (!photos.length) return null;
  return (
    <ul className="flex flex-wrap gap-3" data-testid="photos">
      {photos.map((p) => (
        <li key={p.id} className="relative">
          <Stored path={`${base}/${p.id}`} lang={lang} />
          {onRemove && <Remove lang={lang} onClick={() => onRemove(p.id)} />}
        </li>
      ))}
    </ul>
  );
}

const Remove = ({ lang, onClick }: { lang: Lang; onClick: () => void }) => (
  <button type="button" onClick={onClick} aria-label={translate(lang, "photoRemove")} className="absolute -right-3 -top-3 grid h-11 w-11 place-items-center rounded-full border border-hairline bg-surface text-ink shadow-card">
    <Icon name="close" className="h-4 w-4" />
  </button>
);

/** A phone's camera or gallery. Each picture is made small before `onAdd` gets it. */
export function AddPhoto({ lang, onAdd, disabled }: { lang: Lang; onAdd: (b: Blob) => void | Promise<void>; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [bad, setBad] = useState(false);
  async function take(f: File | undefined) {
    if (!f) return;
    setBad(false);
    const small = await shrinkPhoto(f).catch(() => null);
    if (input.current) input.current.value = ""; // the same picture can be chosen again
    if (small) await onAdd(small);
    else setBad(true);
  }
  return (
    <div>
      <label className={`inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-full border border-hairline-strong bg-surface px-5 text-base font-medium text-ink focus-within:ring-2 focus-within:ring-ring ${disabled ? "pointer-events-none opacity-50" : ""}`}>
        <Icon name="plus" /> {translate(lang, "photoAdd")}
        <input ref={input} type="file" accept="image/*" disabled={disabled} className="sr-only" data-testid="photo-input" onChange={(e) => void take(e.target.files?.[0])} />
      </label>
      {bad && <p role="alert" className="mt-2 text-base text-problem-700">{translate(lang, "photoBad")}</p>}
    </div>
  );
}

/** Photos kept on the page until the form is sent. */
export function PhotoPicker({ lang, photos, onChange, max }: { lang: Lang; photos: Blob[]; onChange: (p: Blob[]) => void; max: number }) {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const made = photos.map((p) => URL.createObjectURL(p));
    setUrls(made);
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, [photos]);
  return (
    <div className="space-y-4">
      {urls.length > 0 && (
        <ul className="flex flex-wrap gap-3" data-testid="photos">
          {urls.map((u, i) => (
            <li key={u} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- a blob address */}
              <img src={u} alt={translate(lang, "photoAlt")} className={BOX} />
              <Remove lang={lang} onClick={() => onChange(photos.filter((_, j) => j !== i))} />
            </li>
          ))}
        </ul>
      )}
      <AddPhoto lang={lang} disabled={photos.length >= max} onAdd={(b) => onChange([...photos, b])} />
    </div>
  );
}
