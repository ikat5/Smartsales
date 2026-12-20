"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { session, type Me } from "@/lib/api";
import { setLang, useLang } from "@/lib/i18n";
import { NAV, activeItem, groupNav, homeFor, jumpTargets, visible, type NavItem } from "@/lib/nav";
import { clearCache, useApi } from "@/lib/useApi";
import { AlertBell } from "./AlertBell";
import { Icon, type IconName } from "./Icon";
import { ThemeToggle } from "./ThemeToggle";
import { LangSwitch, TabBar } from "./kit/bottom-bar";
import { Drawer, DrawerClose, DrawerContent, DrawerTitle } from "./kit/drawer";
import { GateMark, Wordmark } from "./kit/gate-mark";
import { JumpTo } from "./kit/jump-to";

type Company = { id: string; slug: string; name: string; source_tag: string; has_sales: boolean; profile: Record<string, unknown> };
type Ctx = { me: Me; company?: Company; readOnly: boolean; reloadCompany: () => void };
const C = createContext<Ctx | null>(null);
export const useSession = () => useContext(C)!;

/** The signed-in user if they have `role`; otherwise sends them to sign-in or to their own area. */
function useGuard(role: Me["role"]) {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    const m = session.me();
    if (!session.token() || !m) router.replace("/signin");
    else if (m.role !== role) router.replace(homeFor(m));
    else setMe(m);
  }, [router, role]);
  return me;
}

function signOut() {
  session.clear();
  clearCache();
  window.location.href = "/";
}

function Brand({ sub }: { sub: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <GateMark className="h-7 w-7 shrink-0" />
      <span className="leading-tight">
        <Wordmark className="block" />
        <span className="block text-[13px] text-ink-3">{sub}</span>
      </span>
    </div>
  );
}

const ROLE_LABEL: Record<Me["role"], string> = { admin: "Administrator", company_user: "Company user", production: "Production", dealer: "Dealer", sr: "Sales representative" };

function UserBox({ me, signOutLabel = "Sign out" }: { me: Me; signOutLabel?: string }) {
  return (
    <div className="flex items-center gap-3">
      <div className="hidden text-right text-xs 2xl:block">
        <div className="font-medium text-slate-800">{me.email ?? me.phone}</div>
        <div className="text-slate-500">{ROLE_LABEL[me.role]}</div>
      </div>
      <button onClick={signOut} className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-sm text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50" data-testid="sign-out">
        <Icon name="logout" className="h-4 w-4" /> <span className="sr-only sm:not-sr-only">{signOutLabel}</span>
      </button>
    </div>
  );
}

/** One row of links that scrolls on small screens: a main menu, or the tabs of a section. */
function NavRow({ items, active, label, className = "" }: { items: NavItem[]; active?: NavItem; label: string; className?: string }) {
  return (
    <nav className={`flex gap-1 overflow-x-auto px-3 py-1.5 ${className}`} aria-label={label}>
      {items.map((n) => (
        <Link key={n.href} href={n.href} aria-current={n === active ? "page" : undefined} className={`whitespace-nowrap rounded-md px-2.5 py-1 text-sm ${n === active ? "bg-teal-50 font-medium text-teal-800" : "text-slate-600 hover:text-teal-700"}`}>{n.label}</Link>
      ))}
    </nav>
  );
}

const MenuIcon = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M4 7h16M4 12h16M4 17h16" /></svg>
);

function CompanyBrand({ sub, compact = false }: { sub: string; compact?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <GateMark className="h-7 w-7 shrink-0" />
      <span className={`min-w-0 leading-tight ${compact ? "max-sm:sr-only" : ""}`}>
        <Wordmark className="block" />
        <span className="block truncate text-[13px] text-ink-3">{sub}</span>
      </span>
    </span>
  );
}

/** The management menu in groups: Plan, Operate, Data. Used by the sidebar and by the phone drawer. */
function SideNav({ nav, active, onGo }: { nav: NavItem[]; active?: NavItem; onGo?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-4">
      {groupNav(nav).map((g) => (
        <div key={g.title ?? "top"} role="group" aria-label={g.title ?? "Overview"} className="flex flex-col gap-0.5">
          {g.title && <div className="px-3 pb-1 text-[13px] font-medium text-slate-600">{g.title}</div>}
          {g.items.map((n) => (
            <Link key={n.href} href={n.href} onClick={onGo} aria-current={n === active ? "page" : undefined} className={`flex min-h-11 items-center gap-3 rounded-lg px-3 text-[15px] transition-colors duration-150 ${n === active ? "bg-brand-50 font-medium text-brand-800" : "text-slate-700 hover:bg-slate-50"}`}>
              {n.icon && <Icon name={n.icon} className="h-5 w-5 shrink-0" />}
              {n.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

const DATA_UPDATE = "min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-marigold-400 px-4 text-sm font-semibold text-slate-900 transition-[transform,background-color] duration-[120ms] ease-(--ease-out) hover:bg-marigold-300 active:scale-[0.97]";

/** The tabs of a section. They scroll on a phone, never wrap, and keep the current one in view. */
function SectionTabs({ pages, path, label }: { pages: NavItem[]; path: string; label: string }) {
  const row = useRef<HTMLElement>(null);
  const current = activeItem(pages, path);
  useEffect(() => { row.current?.querySelector("[aria-current]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [path]);
  return (
    <nav ref={row} aria-label={label} className="flex gap-1 overflow-x-auto border-b border-line bg-white px-3 sm:px-5">
      {pages.map((n) => (
        <Link key={n.href} href={n.href} aria-current={n === current ? "page" : undefined} className={`inline-flex min-h-11 items-center whitespace-nowrap border-b-2 px-3 text-[15px] ${n === current ? "border-brand-700 font-medium text-brand-800" : "border-transparent text-slate-700 hover:text-brand-700"}`}>{n.label}</Link>
      ))}
    </nav>
  );
}

export function CompanyShell({ children }: { children: React.ReactNode }) {
  const me = useGuard("company_user");
  const path = usePathname();
  const [menu, setMenu] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const { data: company, reload } = useApi<Company>(me ? "/company" : null);
  const noSales = company?.has_sales === false; // a new company: only the pages that work without sales
  useEffect(() => { if (noSales) reload(); }, [path, noSales, reload]); // sales may have been loaded since
  useEffect(() => setMenu(false), [path]);
  const nav = useMemo(() => visible(NAV.company_user, !noSales), [noSales]);
  const targets = useMemo(() => jumpTargets(nav), [nav]);
  if (!me) return null;
  const active = activeItem(nav, path);
  const sub = company?.name ?? "Your company";
  return (
    <C.Provider value={{ me, company, readOnly: false, reloadCompany: reload }}>
      <div className="min-h-screen">
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col gap-5 overflow-y-auto border-r border-line bg-white p-3 lg:flex print:hidden">
          <Link href="/company" className="px-1 pt-1"><CompanyBrand sub={sub} /></Link>
          <SideNav nav={nav} active={active} />
        </aside>
        <div className="lg:pl-60 print:pl-0">
          <header className="sticky top-0 z-40 border-b border-line bg-white">
            <div className="flex items-center justify-between gap-2 px-4 py-2 sm:px-6">
              <div className="flex min-w-0 items-center gap-2 lg:hidden">
                <button ref={menuBtn} type="button" onClick={() => setMenu(true)} aria-label="Menu" aria-expanded={menu} data-testid="menu" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-700 ring-1 ring-line transition-colors duration-150 hover:bg-slate-50"><MenuIcon /></button>
                <Link href="/company" aria-label="Dashboard"><CompanyBrand sub={sub} compact /></Link>
              </div>
              <div className="ml-auto flex items-center gap-2">
                <JumpTo targets={targets} />
                <Link href="/company/weekly" className={`${DATA_UPDATE} hidden md:inline-flex`}><Icon name="plus" className="h-4 w-4" /> Data update</Link>
                <ThemeToggle />
                <AlertBell />
                <UserBox me={me} />
              </div>
            </div>
            {active && (
              <nav aria-label="You are here" className="flex items-center gap-1.5 border-t border-line px-4 py-2 text-sm text-slate-600 lg:hidden">
                {active.group && <><span>{active.group}</span><span aria-hidden>/</span></>}
                <Link href={active.href} aria-current="page" className="font-medium text-slate-900">{active.label}</Link>
              </nav>
            )}
          </header>
          {active?.pages && <SectionTabs pages={active.pages} path={path} label={active.label} />}
          <main>{children}</main>
          <footer className="px-4 pb-8 pt-4 text-xs text-slate-600 sm:px-6">
            Every number has a source badge: hover or tap it to see where it comes from. See <Link className="underline" href="/company/about">About the data</Link>.
          </footer>
        </div>
        <Drawer open={menu} onOpenChange={setMenu} swipeDirection="left">
          <DrawerContent finalFocus={menuBtn}>
            <div className="flex items-center justify-between gap-2 border-b border-line p-3">
              <DrawerTitle className="sr-only">Menu</DrawerTitle>
              <CompanyBrand sub={sub} />
              <DrawerClose aria-label="Close menu" className="grid h-11 w-11 place-items-center rounded-lg text-slate-700 ring-1 ring-line transition-colors duration-150 hover:bg-slate-50"><Icon name="close" className="h-5 w-5" /></DrawerClose>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3"><SideNav nav={nav} active={active} onGo={() => setMenu(false)} /></div>
            <div className="border-t border-line p-3 md:hidden">
              <Link href="/company/weekly" onClick={() => setMenu(false)} className={`inline-flex w-full ${DATA_UPDATE}`}><Icon name="plus" className="h-4 w-4" /> Data update</Link>
            </div>
          </DrawerContent>
        </Drawer>
      </div>
    </C.Provider>
  );
}

const TAB_ICON: Record<string, IconName> = { "/sr": "clock", "/sr/shops": "building", "/dealer": "box", "/dealer/cash": "chart", "/dealer/map": "route" };

/** The pages of a dealer or an SR as a list down the left side of a wide screen. */
function RoleSideNav({ nav, active, sub }: { nav: NavItem[]; active?: string; sub: string }) {
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col gap-5 overflow-y-auto border-r border-line bg-white p-3 lg:flex print:hidden" data-testid="role-sidenav">
      <Link href={nav[0].href} className="flex items-center gap-2.5 px-1 pt-1">
        <GateMark className="h-7 w-7 shrink-0" />
        <span className="leading-tight"><Wordmark className="block" /><span className="block text-[13px] text-ink-3">{sub}</span></span>
      </Link>
      <nav aria-label={sub} className="flex flex-col gap-1">
        {nav.map((n) => {
          const on = n.href === active;
          return (
            <Link key={n.href} href={n.href} aria-current={on ? "page" : undefined}
              className={`flex min-h-12 items-center gap-3 rounded-lg px-3 ${on ? "bg-brand-50 font-semibold text-brand-800" : "text-slate-700 hover:bg-slate-50"}`}>
              {TAB_ICON[n.href] && <Icon name={TAB_ICON[n.href]} className="h-5 w-5" />} {n.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}

/** Frame for production staff, dealers and SRs. Dealers and SRs (Bangla, phone first) get a bottom tab bar and 48 px controls;
 * on a wide screen the tabs become a list on the left and the header names the page. */
export function RoleShell({ role, children }: { role: "production" | "dealer" | "sr"; children: React.ReactNode }) {
  const me = useGuard(role);
  const path = usePathname();
  const { lang, t } = useLang();
  if (!me) return null;
  const translated = role !== "production"; // production works in English, like management
  const nav = NAV[role].map((n) => (n.tr ? { ...n, label: t(n.tr) } : n));
  const active = activeItem(nav, path);
  return (
    <C.Provider value={{ me, company: undefined, readOnly: false, reloadCompany: () => {} }}>
      <div className={`min-h-screen ${translated ? "lg:pl-60" : ""}`} lang={translated ? lang : undefined}>
        {translated && <RoleSideNav nav={nav} active={active?.href} sub={t(role === "sr" ? "roleSr" : "roleDealer")} />}
        <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur print:hidden">
          {translated ? (
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-2 sm:px-6">
              <h2 className="hidden text-lg font-semibold text-slate-900 lg:block" data-testid="role-page-title">{active?.label}</h2>
              <Link href={nav[0].href} aria-label="Salesgate" className="flex min-h-12 min-w-12 items-center justify-center gap-2.5 lg:hidden">
                <GateMark className="h-7 w-7 shrink-0" />
                <span className="hidden leading-tight sm:block"><Wordmark className="block" /><span className="block text-[13px] text-ink-3">{t(role === "sr" ? "roleSr" : "roleDealer")}</span></span>
              </Link>
              <div className="flex items-center gap-2">
                <ThemeToggle size="lg" label={{ toLight: t("themeToLight"), toDark: t("themeToDark") }} />
                <LangSwitch value={lang} onChange={setLang} label={t("language")} />
                <button type="button" onClick={signOut} aria-label={t("signOut")} className="inline-flex h-12 w-12 items-center justify-center rounded-lg text-slate-700 ring-1 ring-slate-200 active:bg-slate-100" data-testid="sign-out">
                  <Icon name="logout" />
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
                <Link href={nav[0].href}><Brand sub={ROLE_LABEL[role]} /></Link>
                <div className="flex items-center gap-2">
                  <ThemeToggle />
                  <UserBox me={me} />
                </div>
              </div>
              {nav.length > 1 && <NavRow items={nav} active={active} label="Main" className="mx-auto max-w-7xl border-t border-slate-100 sm:px-5" />}
            </>
          )}
        </header>
        <main className={translated ? "pb-[calc(3.5rem+env(safe-area-inset-bottom))] lg:pb-0" : undefined}>{children}</main>
        {translated && <div className="lg:hidden"><TabBar label={t("tabs")} tabs={nav.map((n) => ({ href: n.href, label: n.label, icon: TAB_ICON[n.href] }))} active={active?.href} /></div>}
      </div>
    </C.Provider>
  );
}

const ADMIN_NAV = [
  { href: "/admin", label: "Companies", icon: "building" as const },
  { href: "/admin/data", label: "Data & licences", icon: "database" as const },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const me = useGuard("admin");
  const path = usePathname();
  if (!me) return null;
  return (
    <C.Provider value={{ me, company: undefined, readOnly: true, reloadCompany: () => {} }}>
      <div className="min-h-screen">
        <header className="sticky top-0 z-40 bg-[#020a3f] text-white shadow-md">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <Link href="/admin" className="flex items-center gap-2.5">
              <GateMark className="h-7 w-7 shrink-0" />
              <span className="leading-tight"><Wordmark className="block" /><span className="block text-[13px] text-ink-3">Admin console</span></span>
            </Link>
            <div className="flex items-center gap-3">
              <ThemeToggle />
              <span className="hidden text-xs text-slate-300 sm:block">{me.email ?? me.phone}</span>
              <button onClick={signOut} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-slate-200 ring-1 ring-white/25 hover:bg-white/10" data-testid="sign-out">
                <Icon name="logout" className="h-4 w-4" /> Sign out
              </button>
            </div>
          </div>
          <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-3 pb-2 sm:px-5" aria-label="Admin">
            {ADMIN_NAV.map((n) => {
              const on = n.href === "/admin" ? path === "/admin" || path.startsWith("/admin/companies") : path.startsWith(n.href);
              return (
                <Link key={n.href} href={n.href} aria-current={on ? "page" : undefined} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm ${on ? "bg-white/15 font-medium text-white" : "text-slate-300 hover:bg-white/10"}`}>
                  <Icon name={n.icon} className="h-4 w-4" /> {n.label}
                </Link>
              );
            })}
          </nav>
        </header>
        <main>{children}</main>
      </div>
    </C.Provider>
  );
}

/** For pages that only need engine finish dates. */
export function useEngineDates() {
  return useApi<Record<string, { finished_at: string; tag: string } | null>>("/engines").data;
}
