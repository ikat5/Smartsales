"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { homeFor, session, type Me } from "@/lib/api";
import { clearCache, useApi } from "@/lib/useApi";
import { Icon } from "./Icon";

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
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-teal-700 text-white"><Icon name="chart" /></span>
      <span className="leading-tight">
        <span className="block font-bold tracking-tight text-teal-800">Sylhet SmartSales</span>
        <span className="block text-xs text-slate-500">{sub}</span>
      </span>
    </div>
  );
}

function UserBox({ me }: { me: Me }) {
  return (
    <div className="flex items-center gap-3">
      <div className="hidden text-right text-xs 2xl:block">
        <div className="font-medium text-slate-800">{me.email}</div>
        <div className="text-slate-500">{me.role === "admin" ? "Administrator" : "Company user"}</div>
      </div>
      <button onClick={signOut} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50" data-testid="sign-out">
        <Icon name="logout" className="h-4 w-4" /> Sign out
      </button>
    </div>
  );
}

const COMPANY_NAV = [
  { href: "/company", label: "Dashboard" },
  { href: "/company/forecast", label: "Forecast" },
  { href: "/company/hotspots", label: "Hotspots" },
  { href: "/company/distribution", label: "Distribution", sales: true },
  { href: "/company/targets", label: "Targets", sales: true },
  { href: "/company/routes", label: "Routes", sales: true },
  { href: "/company/inventory", label: "Stock", sales: true },
  { href: "/company/upload", label: "Data" },
];

export function CompanyShell({ children }: { children: React.ReactNode }) {
  const me = useGuard("company_user");
  const path = usePathname();
  const { data: company, reload } = useApi<Company>(me ? "/company" : null);
  const noSales = company?.has_sales === false; // a new company: only the pages that work without sales
  useEffect(() => { if (noSales) reload(); }, [path, noSales, reload]); // sales may have been loaded since
  if (!me) return null;
  const nav = COMPANY_NAV.filter((n) => !(noSales && n.sales));
  return (
    <C.Provider value={{ me, company, readOnly: false, reloadCompany: reload }}>
      <div className="min-h-screen">
        <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <Link href="/company"><Brand sub={company?.name ?? "Your company"} /></Link>
            <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
              {nav.map((n) => {
                const on = n.href === "/company" ? path === "/company" : path.startsWith(n.href);
                return <Link key={n.href} href={n.href} aria-current={on ? "page" : undefined} className={`rounded-md px-3 py-2 text-sm font-medium ${on ? "text-teal-800 underline decoration-2 underline-offset-[10px]" : "text-slate-700 hover:text-teal-700"}`}>{n.label}</Link>;
              })}
            </nav>
            <div className="flex items-center gap-2">
              <Link href="/company/weekly" className="hidden items-center gap-1.5 rounded-md bg-yellow-400 px-3.5 py-2 text-sm font-semibold text-slate-900 hover:bg-yellow-300 md:inline-flex"><Icon name="plus" className="h-4 w-4" /> Data update</Link>
              <UserBox me={me} />
            </div>
          </div>
          <nav className="flex gap-1 overflow-x-auto border-t border-slate-100 px-3 py-1.5 lg:hidden" aria-label="Main (small screens)">
            {nav.map((n) => {
              const on = n.href === "/company" ? path === "/company" : path.startsWith(n.href);
              return <Link key={n.href} href={n.href} className={`whitespace-nowrap rounded-md px-2.5 py-1 text-sm ${on ? "bg-teal-50 font-medium text-teal-800" : "text-slate-600"}`}>{n.label}</Link>;
            })}
          </nav>
        </header>
        <main>{children}</main>
        <footer className="mx-auto max-w-7xl px-4 pb-8 pt-4 text-xs text-slate-500 sm:px-6">
          Every number has a source badge: hover or tap it to see where it comes from. See <Link className="underline" href="/company/about">About the data</Link>.
        </footer>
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
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-400 text-slate-900"><Icon name="shield" /></span>
              <span className="leading-tight"><span className="block font-semibold">Sylhet SmartSales</span><span className="block text-xs text-slate-300">Admin console</span></span>
            </Link>
            <div className="flex items-center gap-3">
              <span className="hidden text-xs text-slate-300 sm:block">{me.email}</span>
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
