"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion } from "motion/react";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { session, type Me, stopPush } from "@/lib/api";
import { setLang, useLang } from "@/lib/i18n";
import { SPRING_PILL } from "@/lib/motion";
import { followEdges } from "@/lib/phoneApp";
import { useAppWork } from "@/lib/useAppWork";
import { NAV, activeItem, groupNav, homeFor, jumpTargets, visible, type NavItem } from "@/lib/nav";
import { RAIL_KEY, parseRail, railValue } from "@/lib/rail";
import { initials } from "@/lib/supply";
import { clearCache, useApi } from "@/lib/useApi";
import { AlertBell } from "./AlertBell";
import { Icon } from "./Icon";
import { NewsBell, usePushNews } from "./NewsBell";
import { useWide } from "@/lib/useWide";
import { ThemeToggle } from "./ThemeToggle";
import { LangSwitch } from "./kit/bottom-bar";
import { AppCtx, type AppRole } from "./app/AppContext";
import { Glyph, type GlyphName } from "./app/Glyph";
import { Drawer, DrawerClose, DrawerContent, DrawerTitle } from "./kit/drawer";
import { GateMark, Wordmark } from "./kit/gate-mark";
import { JumpTo } from "./kit/jump-to";
import { Popover, PopoverContent, PopoverTrigger } from "./kit/popover";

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

export function signOut() {
  stopPush();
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

const ROLE_LABEL: Record<Me["role"], string> = { admin: "Administrator", company_user: "Company user", production: "Production", dealer: "Dealer", sr: "Sales representative", shop: "Shop owner" };

function UserMenu({ me }: { me: Me }) {
  const who = me.email ?? me.phone ?? "";
  return (
    <Popover>
      <PopoverTrigger aria-label="Account" data-testid="user-menu" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-subtle text-[13px] font-semibold text-ink ring-1 ring-hairline">{initials(who)}</PopoverTrigger>
      <PopoverContent align="end" className="w-64 gap-0 p-2">
        <div className="px-2 py-1.5"><div className="truncate text-sm font-medium text-ink">{who}</div><div className="text-[13px] text-ink-3">{ROLE_LABEL[me.role]}</div></div>
        <button type="button" onClick={signOut} data-testid="sign-out" className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2 text-sm text-ink hover:bg-subtle"><Icon name="logout" className="h-4 w-4" /> Sign out</button>
      </PopoverContent>
    </Popover>
  );
}

const DATA_UPDATE = "inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-sm font-medium text-ink ring-1 ring-inset ring-hairline-strong hover:bg-subtle";
const TOP_BAR = "sticky top-0 z-40 h-14 border-b border-hairline bg-surface/90 backdrop-blur-sm print:hidden";

/** The row of links that scrolls on small screens; the active one gets a pill that slides (`id` keeps the pills of different rows apart). */
function NavRow({ items, active, label, id, className = "" }: { items: NavItem[]; active?: NavItem; label: string; id: string; className?: string }) {
  return (
    <nav className={`flex gap-1 overflow-x-auto px-3 py-1.5 ${className}`} aria-label={label}>
      {items.map((n) => (
        <Link key={n.href} href={n.href} aria-current={n === active ? "page" : undefined} className={`relative whitespace-nowrap rounded-xl px-3 py-1.5 text-sm ${n === active ? "font-medium text-ink" : "text-ink-2 hover:text-ink"}`}>
          {n === active && <motion.span layoutId={id} transition={SPRING_PILL} className="absolute inset-0 rounded-xl bg-subtle ring-1 ring-inset ring-hairline" />}
          <span className="relative z-[1]">{n.label}</span>
        </Link>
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

/** The management menu in groups: Plan, Operate, Data. Used by the sidebar and by the phone drawer; `collapsed` shows icons only. */
function SideNav({ nav, active, onGo, collapsed = false }: { nav: NavItem[]; active?: NavItem; onGo?: () => void; collapsed?: boolean }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-4">
      {groupNav(nav).map((g) => (
        <div key={g.title ?? "top"} role="group" aria-label={g.title ?? "Overview"} className="flex flex-col gap-0.5">
          {g.title && !collapsed && <div className="px-3 pb-1 text-[13px] font-medium text-ink-3">{g.title}</div>}
          {g.items.map((n) => (
            <Link key={n.href} href={n.href} onClick={onGo} aria-current={n === active ? "page" : undefined} aria-label={collapsed ? n.label : undefined} title={collapsed ? n.label : undefined} className={`relative flex min-h-10 items-center gap-3 rounded-xl px-3 text-[15px] ${n === active ? "font-medium text-ink" : "text-ink-2 hover:text-ink"}`}>
              {n === active && <motion.span layoutId="nav-pill" transition={SPRING_PILL} className="absolute inset-0 rounded-xl bg-subtle ring-1 ring-inset ring-hairline" />}
              {n.icon && <Icon name={n.icon} className="relative z-[1] h-5 w-5 shrink-0" />}
              {!collapsed && <span className="relative z-[1]">{n.label}</span>}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** The tabs of a section. They scroll on a phone, never wrap, and keep the current one in view. */
function SectionTabs({ pages, path, label }: { pages: NavItem[]; path: string; label: string }) {
  const row = useRef<HTMLElement>(null);
  const current = activeItem(pages, path);
  useEffect(() => { row.current?.querySelector("[aria-current]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [path]);
  return (
    <nav ref={row} aria-label={label} className="flex gap-1 overflow-x-auto border-b border-hairline bg-surface px-3 sm:px-5">
      {pages.map((n) => (
        <Link key={n.href} href={n.href} aria-current={n === current ? "page" : undefined} className={`relative inline-flex min-h-11 items-center whitespace-nowrap px-3 text-[15px] ${n === current ? "font-medium text-ink" : "text-ink-2 hover:text-ink"}`}>
          {n.label}
          {n === current && <motion.span layoutId="section-underline" transition={SPRING_PILL} className="absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-ink" />}
        </Link>
      ))}
    </nav>
  );
}

export function CompanyShell({ children }: { children: React.ReactNode }) {
  const me = useGuard("company_user");
  const path = usePathname();
  const [menu, setMenu] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const { data: company, reload } = useApi<Company>(me ? "/company" : null);
  const noSales = company?.has_sales === false; // a new company: only the pages that work without sales
  useEffect(() => { if (noSales) reload(); }, [path, noSales, reload]); // sales may have been loaded since
  useEffect(() => setMenu(false), [path]);
  useEffect(() => setCollapsed(parseRail(localStorage.getItem(RAIL_KEY))), []); // in an effect: no localStorage on the server
  const toggleRail = () => { localStorage.setItem(RAIL_KEY, railValue(!collapsed)); setCollapsed(!collapsed); };
  const nav = useMemo(() => visible(NAV.company_user, !noSales), [noSales]);
  const targets = useMemo(() => jumpTargets(nav), [nav]);
  if (!me) return null;
  const active = activeItem(nav, path);
  const sub = company?.name ?? "Your company";
  const toggleLabel = collapsed ? "Expand menu" : "Collapse menu";
  return (
    <C.Provider value={{ me, company, readOnly: false, reloadCompany: reload }}>
      <div className="min-h-screen">
        <aside className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-hairline bg-surface transition-[width] duration-200 lg:flex print:hidden ${collapsed ? "w-16" : "w-60"}`}>
          <Link href="/company" aria-label={collapsed ? "Salesgate" : undefined} className="px-4 pb-4 pt-4">
            {collapsed ? <GateMark className="h-7 w-7" /> : <CompanyBrand sub={sub} />}
          </Link>
          <div className="min-h-0 flex-1 overflow-y-auto px-2"><SideNav nav={nav} active={active} collapsed={collapsed} /></div>
          <button type="button" onClick={toggleRail} aria-label={toggleLabel} title={toggleLabel} aria-expanded={!collapsed} className="m-2 grid h-10 place-items-center rounded-xl text-ink-2 hover:bg-subtle hover:text-ink">
            <Icon name="chevron" className={`h-5 w-5 ${collapsed ? "-rotate-90" : "rotate-90"}`} />
          </button>
        </aside>
        <div className={`print:pl-0 ${collapsed ? "lg:pl-16" : "lg:pl-60"}`}>
          <header className={TOP_BAR}>
            <div className="flex h-full items-center justify-between gap-2 px-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-2 lg:hidden">
                <button ref={menuBtn} type="button" onClick={() => setMenu(true)} aria-label="Menu" aria-expanded={menu} data-testid="menu" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-2 ring-1 ring-hairline hover:text-ink"><MenuIcon /></button>
                <Link href="/company" aria-label="Dashboard"><CompanyBrand sub={sub} compact /></Link>
              </div>
              <div className="ml-auto flex items-center gap-2">
                <JumpTo targets={targets} actions={{ dataUpdate: true, onSignOut: signOut }} />
                <Link href="/company/weekly" className={`${DATA_UPDATE} max-md:hidden`}><Icon name="plus" className="h-4 w-4" /> Data update</Link>
                <AlertBell />
                <ThemeToggle />
                <UserMenu me={me} />
              </div>
            </div>
          </header>
          {active && (
            <nav aria-label="You are here" className="flex items-center gap-1.5 border-b border-hairline px-4 py-2 text-sm text-ink-3 lg:hidden">
              {active.group && <><span>{active.group}</span><span aria-hidden>/</span></>}
              <Link href={active.href} aria-current="page" className="font-medium text-ink">{active.label}</Link>
            </nav>
          )}
          {active?.pages && <SectionTabs pages={active.pages} path={path} label={active.label} />}
          <main>{children}</main>
          <footer className="px-4 pb-8 pt-4 text-[13px] text-ink-3 sm:px-6">
            Every number has a source badge: hover or tap it to see where it comes from. See <Link className="text-ink-2 underline" href="/company/about">About the data</Link>.
          </footer>
        </div>
        <Drawer open={menu} onOpenChange={setMenu} swipeDirection="left">
          <DrawerContent finalFocus={menuBtn}>
            <div className="flex items-center justify-between gap-2 border-b border-hairline p-3">
              <DrawerTitle className="sr-only">Menu</DrawerTitle>
              <CompanyBrand sub={sub} />
              <DrawerClose aria-label="Close menu" className="grid h-10 w-10 place-items-center rounded-full text-ink-2 ring-1 ring-hairline hover:text-ink"><Icon name="close" className="h-5 w-5" /></DrawerClose>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3"><SideNav nav={nav} active={active} onGo={() => setMenu(false)} /></div>
            <div className="flex items-center gap-2 border-t border-hairline p-3">
              <Link href="/company/weekly" onClick={() => setMenu(false)} className={`${DATA_UPDATE} flex-1 justify-center md:hidden`}><Icon name="plus" className="h-4 w-4" /> Data update</Link>
              <ThemeToggle />
            </div>
          </DrawerContent>
        </Drawer>
      </div>
    </C.Provider>
  );
}

const TAB_ICON: Record<string, GlyphName> = {
  "/sr": "home", "/sr/shops": "route", "/sr/orders": "receipt", "/sr/closing": "box", "/sr/me": "me",
  "/dealer": "home", "/dealer/orders": "receipt", "/dealer/live": "team", "/dealer/stock": "box", "/dealer/dues": "wallet", "/dealer/settings": "me",
  "/shop": "home", "/shop/goods": "box", "/shop/orders": "receipt", "/shop/account": "book", "/shop/me": "me",
};
const ROLE_KEY = { sr: "roleSr", dealer: "roleDealer", shop: "roleShop", production: "roleDealer" } as const;

/** The pages of a dealer or an SR as a list down the left side of a wide screen. */
function RoleSideNav({ nav, active, sub }: { nav: NavItem[]; active?: string; sub: string }) {
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col gap-5 overflow-y-auto border-r border-hairline bg-surface p-3 lg:flex print:hidden" data-testid="role-sidenav">
      <Link href={nav[0].href} className="flex items-center gap-2.5 px-1 pt-1">
        <GateMark className="h-7 w-7 shrink-0" />
        <span className="leading-tight"><Wordmark className="block" /><span className="block text-[13px] text-ink-3">{sub}</span></span>
      </Link>
      <nav aria-label={sub} className="flex flex-col gap-1">
        {nav.map((n) => {
          const on = n.href === active;
          return (
            <Link key={n.href} href={n.href} aria-current={on ? "page" : undefined}
              className={`flex min-h-12 items-center gap-3 rounded-xl px-3 ${on ? "bg-subtle font-semibold text-ink ring-1 ring-inset ring-hairline" : "text-ink-2 hover:text-ink"}`}>
              {TAB_ICON[n.href] && <Glyph name={TAB_ICON[n.href]} />} {n.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}

/** The three phone apps: the page fills the screen above the bottom menu. On a wide screen the menu is on the left, with a bar on top. */
function AppShell({ role, nav, active, children }: { role: AppRole; nav: NavItem[]; active?: NavItem; children: React.ReactNode }) {
  const { lang, t } = useLang();
  const path = usePathname();
  const wide = useWide();
  usePushNews(role);
  useAppWork(); // the Android app hides its own Start work bar once a page has asked it
  useLayoutEffect(() => { // on <html>, so that drawers and messages outside the page have the look too
    document.documentElement.dataset.app = role;
    const stop = followEdges();
    return () => { stop(); delete document.documentElement.dataset.app; };
  }, [role]);
  const tab = nav.some((n) => n.href === path);
  useLayoutEffect(() => { // inside a task there is no menu: one job, one way back
    document.documentElement.style.setProperty("--menu", tab ? "64px" : "0px");
    return () => { document.documentElement.style.removeProperty("--menu"); };
  }, [tab]);
  return (
    <AppCtx.Provider value={{ role, tab, wide }}>
      <div className="min-h-dvh lg:pl-60" lang={lang}>
        <RoleSideNav nav={nav} active={active?.href} sub={t(ROLE_KEY[role])} />
        {wide && (
          <header className="sticky top-0 z-40 h-14 border-b border-hairline bg-surface print:hidden">
            <div className="flex h-14 items-center justify-between gap-2 px-6">
              <h2 className="text-lg font-semibold text-ink" data-testid="role-page-title">{active?.label}</h2>
              <div className="flex items-center gap-2">
                <NewsBell role={role} />
                <LangSwitch value={lang} onChange={setLang} label={t("language")} />
                <ThemeToggle size="lg" label={{ toLight: t("themeToLight"), toDark: t("themeToDark") }} />
                <button type="button" onClick={signOut} aria-label={t("signOut")} className="inline-flex h-12 w-12 items-center justify-center rounded-full text-ink-2 active:bg-subtle" data-testid="sign-out"><Icon name="logout" /></button>
              </div>
            </div>
          </header>
        )}
        <main>{children}</main>
        {tab && <nav aria-label={t("tabs")} className="ap-menu lg:hidden print:hidden"><div>
          {nav.map((n) => <Link key={n.href} href={n.href} aria-current={n.href === active?.href ? "page" : undefined}><Glyph name={TAB_ICON[n.href]} size={26} />{n.label}</Link>)}
        </div></nav>}
      </div>
    </AppCtx.Provider>
  );
}

export function RoleShell({ role, children }: { role: keyof typeof ROLE_KEY; children: React.ReactNode }) {
  const me = useGuard(role);
  const path = usePathname();
  const { t } = useLang();
  if (!me) return null;
  const nav = NAV[role].map((n) => (n.tr ? { ...n, label: t(n.tr) } : n));
  const active = activeItem(nav, path);
  return (
    <C.Provider value={{ me, company: undefined, readOnly: false, reloadCompany: () => {} }}>
      {role !== "production" ? <AppShell role={role} nav={nav} active={active}>{children}</AppShell> : ( // production works in English, like management
        <div className="min-h-screen">
          <header className="sticky top-0 z-40 border-b border-hairline bg-surface/90 backdrop-blur-sm print:hidden">
            <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
              <Link href={nav[0].href}><Brand sub={ROLE_LABEL[role]} /></Link>
              <div className="flex items-center gap-2">
                <ThemeToggle />
                <UserMenu me={me} />
              </div>
            </div>
            {nav.length > 1 && <NavRow items={nav} active={active} label="Main" id="role-nav-pill" className="mx-auto max-w-7xl sm:px-5" />}
          </header>
          <main>{children}</main>
        </div>
      )}
    </C.Provider>
  );
}

const ADMIN_NAV = [
  { href: "/admin", label: "Companies" },
  { href: "/admin/data", label: "Data & licences" },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const me = useGuard("admin");
  const path = usePathname();
  if (!me) return null;
  const active = ADMIN_NAV.find((n) => (n.href === "/admin" ? path === "/admin" || path.startsWith("/admin/companies") : path.startsWith(n.href)));
  return (
    <C.Provider value={{ me, company: undefined, readOnly: true, reloadCompany: () => {} }}>
      <div className="min-h-screen">
        <header className="sticky top-0 z-40 border-b border-hairline bg-surface/90 backdrop-blur-sm">
          <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
            <Link href="/admin"><Brand sub="Admin console" /></Link>
            <div className="flex items-center gap-2">
              <ThemeToggle />
              <UserMenu me={me} />
            </div>
          </div>
          <NavRow items={ADMIN_NAV} active={active} label="Admin" id="admin-nav-pill" className="mx-auto max-w-7xl sm:px-5" />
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
