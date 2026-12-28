"use client";
import Link from "next/link";
import { useState } from "react";
import { useLang } from "@/lib/i18n";
import { digits } from "@/lib/order";
import { Glyph, type GlyphName } from "./Glyph";

export type Tile = { href: string; icon: GlyphName; label: string; tone?: "green" | "navy" | "sun" | "rose"; count?: number };

/** The functions of an app as boxes, four in a row; after two rows "See more" opens the rest. */
export function Tiles({ items, label, first = 8 }: { items: Tile[]; label: string; first?: number }) {
  const { t, lang } = useLang();
  const [all, setAll] = useState(false);
  return (
    <nav aria-label={label}>
      <ul className="ap-tiles">
        {(all ? items : items.slice(0, first)).map((x) => (
          <li key={x.href}><Link href={x.href} className="ap-tile" data-testid="tile"><span className="ap-tile-icon" data-tone={x.tone ?? "green"}><Glyph name={x.icon} size={28} />{!!x.count && <b>{digits(String(x.count), lang)}</b>}</span><span className="ap-tile-name">{x.label}</span></Link></li>
        ))}
      </ul>
      {items.length > first && <button type="button" className="ap-link mx-auto !flex" aria-expanded={all} onClick={() => setAll(!all)} data-testid="tiles-more">{t(all ? "showLess" : "showMore")}<span className={all ? "rotate-180" : ""}><Glyph name="down" size={16} /></span></button>}
    </nav>
  );
}
