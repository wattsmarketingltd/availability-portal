import { COMPANY } from "../shared/config";
import { CalendarDays, Code2, LogOut, Map as MapIcon, MapPin, ShieldCheck, Users, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import type { Session } from "../shared/api";
import { useSignOut } from "./api";
import { MAX_AGE_MS } from "../shared/protocol";
import { useLive } from "./live";
import { Alert, cn, IconButton, PAGE_X } from "./ui";

interface NavItem {
  href: string;
  label: string;
  short: string;
  icon: LucideIcon;
  admin: boolean;
  group: "Availability" | "Admin";
}

const NAV: NavItem[] = [
  { href: "/", label: "Check postcode", short: "Postcode", icon: MapPin, admin: false, group: "Availability" },
  { href: "/week", label: "Team week", short: "Week", icon: CalendarDays, admin: false, group: "Availability" },
  { href: "/map", label: "Availability map", short: "Map", icon: MapIcon, admin: false, group: "Availability" },
  { href: "/reps", label: "Sales reps", short: "Reps", icon: Users, admin: true, group: "Admin" },
  { href: "/access", label: "Access", short: "Access", icon: ShieldCheck, admin: true, group: "Admin" },
  { href: "/developer", label: "API", short: "API", icon: Code2, admin: true, group: "Admin" },
];

/** The app shell: sidebar on large screens, a bottom app bar on phones. */
export function Shell({ session, children }: { session: Session; children: ReactNode }) {
  const [location] = useLocation();
  const signOut = useSignOut();
  const items = NAV.filter((item) => session.role === "admin" || !item.admin);
  const groups = [...new Set(items.map((item) => item.group))];

  return (
    <div className="flex min-h-dvh flex-col bg-bg text-ink lg:flex-row">
      <aside aria-label="Sidebar" className="hidden w-60 shrink-0 flex-col gap-3 border-r border-border bg-surface p-3 lg:flex">
        <div className="flex items-center gap-2.5 px-1.5 pt-1.5 pb-2.5">
          <img src="/mark.svg" alt="" className="h-7 w-7" />
          <div className="leading-tight">
            <p className="text-sm font-semibold">{COMPANY}</p>
            <p className="text-xs text-ink-muted">Availability portal</p>
          </div>
        </div>
        <nav aria-label="Main" className="flex flex-col gap-0.5">
          {groups.map((group) => (
            <div key={group} className="flex flex-col gap-0.5">
              <p className="px-2.5 pt-3 pb-1 text-xs font-medium uppercase tracking-wide text-ink-muted first:pt-1">{group}</p>
              {items.filter((item) => item.group === group).map((item) => {
                const active = location === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
                      active
                        ? "bg-brand-subtle font-medium text-brand-dark before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-brand"
                        : "text-ink-muted hover:bg-ink/8 hover:text-ink",
                    )}
                  >
                    <item.icon aria-hidden className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="mt-auto flex items-center gap-2.5 border-t border-border px-1.5 pt-3">
          <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-bg text-xs font-semibold">
            {session.email.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-medium">{session.email}</p>
            <p className="text-xs text-ink-muted">{session.role === "admin" ? "Administrator" : "Availability only"}</p>
          </div>
          <IconButton aria-label="Sign out" onClick={() => void signOut()}>
            <LogOut aria-hidden className="h-4 w-4" />
          </IconButton>
        </div>
      </aside>

      <header className="flex items-center justify-between gap-3 border-b border-border bg-surface px-4 py-3 lg:hidden">
        <div className="flex items-center gap-2.5">
          <img src="/mark.svg" alt="" className="h-7 w-7" />
          <p className="text-sm font-semibold">{COMPANY}</p>
        </div>
        <IconButton size="md" aria-label="Sign out" onClick={() => void signOut()}>
          <LogOut aria-hidden className="h-4 w-4" />
        </IconButton>
      </header>

      {/* On large screens the page scrolls inside this column, so the sidebar stays put and a wide page can fill the window. */}
      <div className="flex min-w-0 flex-1 flex-col lg:h-dvh lg:overflow-y-auto">
        <ConnectionNotices />
        {children}
      </div>

      <nav aria-label="Main" className="sticky bottom-0 flex h-14 shrink-0 justify-center border-t border-border bg-surface lg:hidden">
        {items.map((item) => {
          const active = location === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex max-w-28 flex-1 flex-col items-center justify-center gap-0.5 text-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand",
                active ? "font-medium text-brand-dark before:absolute before:inset-x-3 before:-top-px before:h-0.5 before:bg-brand" : "text-ink-muted",
              )}
            >
              <item.icon aria-hidden className="h-5 w-5" />
              {item.short}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function ConnectionNotices() {
  const { state } = useLive();
  const limited = state.source.limitedUntil !== null && state.source.limitedUntil > Date.now() + state.offset;
  if (state.connection !== "closed" && !limited && !state.source.problem) return null;
  return (
    <div className={cn("space-y-2 pt-6", PAGE_X)}>
      {state.connection === "closed" ? <Alert tone="warning">Reconnecting. Slots are hidden until the live connection is back.</Alert> : null}
      {limited ? <Alert tone="warning">The diary system is slowing down our requests. Slots older than {MAX_AGE_MS / 1000} seconds show as checking until fresh data arrives.</Alert> : null}
      {state.source.problem ? <Alert tone="error">{state.source.problem}. An administrator must fix this.</Alert> : null}
    </div>
  );
}
