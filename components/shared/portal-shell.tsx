import Link from "next/link";
import Image from "next/image";
import { InstallAppButton } from "@/components/shared/pwa";
import { Suspense } from "react";
import { LogOut } from "lucide-react";
import { logout } from "@/lib/auth/actions";
import { NavLinks, type NavItem } from "./nav-links";

/**
 * App frame: navy sidebar, top bar and content area. The shell itself is static;
 * anything that reads the session (nav for the user's roles, badge, notifications)
 * is passed in as nodes and streamed behind Suspense.
 */
export function PortalShell({
  title,
  nav,
  userBadge,
  topRight,
  children,
}: {
  title: string;
  nav: React.ReactNode;
  userBadge: React.ReactNode;
  topRight?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-navy text-slate-200 lg:flex">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-cyan/10 to-transparent" />
        <Link href="/" className="relative flex items-center gap-3 px-5 py-5">
          <span className="flex flex-col gap-2">
            <Logo onDark height={44} priority />
            <span className="block text-xs font-medium tracking-wide text-cyan/80 uppercase">{title}</span>
          </span>
        </Link>
        <Suspense fallback={<div className="flex-1" />}>{nav}</Suspense>
        <div className="border-t border-white/10 p-4">
          <div className="flex items-center gap-3">
            <Suspense fallback={<div className="h-9 flex-1 animate-pulse rounded bg-white/10" />}>{userBadge}</Suspense>
            <form action={logout}>
              <button title="Sign out" aria-label="Sign out" className="rounded-md p-2 text-slate-400 transition hover:bg-white/10 hover:text-cyan">
                <LogOut size={17} />
              </button>
            </form>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/80 px-4 backdrop-blur md:px-8">
          <Link href="/" className="flex items-center gap-2 lg:hidden">
            <Logo height={30} />
          </Link>
          <div className="hidden text-sm text-slate-400 lg:block">{title}</div>
          <div className="flex items-center gap-2">
            <InstallAppButton />
            {topRight && <Suspense fallback={null}>{topRight}</Suspense>}
            <form action={logout} className="lg:hidden">
              <button aria-label="Sign out" className="rounded-md p-2 text-slate-500 hover:bg-slate-100"><LogOut size={17} /></button>
            </form>
          </div>
        </header>
        <div className="overflow-x-auto border-b border-white/10 bg-navy lg:hidden">
          <Suspense fallback={<div className="h-11" />}>{mobileNav(nav)}</Suspense>
        </div>
        <main className="flex-1 px-4 py-6 md:px-8 md:py-8">
          <div className="mx-auto max-w-7xl">
            <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
          </div>
        </main>
      </div>
    </div>
  );
}

// The same nav node renders vertically in the sidebar; on small screens we show a horizontal strip.
function mobileNav(nav: React.ReactNode) {
  return <div className="[&_nav]:flex [&_nav]:gap-1 [&_nav]:space-y-0 [&_nav]:overflow-x-auto [&_nav]:px-2 [&_nav]:py-2 [&_nav_div]:shrink-0 [&_nav_p]:hidden [&_nav_a]:whitespace-nowrap [&_nav_a]:py-1.5 [&_nav_svg]:hidden">{nav}</div>;
}

/** Tekzow StemHub wordmark. `onDark` swaps the navy parts to white for navy backgrounds. */
export function Logo({ height = 40, onDark = false, priority = false }: { height?: number; onDark?: boolean; priority?: boolean }) {
  return (
    <Image
      src={onDark ? "/brand/logo-white.png" : "/brand/logo.png"}
      alt="Tekzow StemHub"
      width={Math.round(height * LOGO_RATIO)}
      height={height}
      priority={priority}
      className="block h-auto w-auto select-none"
      style={{ height }}
    />
  );
}

/** Robot mark on its own, for tight spaces. */
export function LogoMark({ size = 32, onDark = false }: { size?: number; onDark?: boolean }) {
  return (
    <Image
      src={onDark ? "/brand/mark-white.png" : "/brand/mark.png"}
      alt="Tekzow StemHub"
      width={Math.round(size * MARK_RATIO)}
      height={size}
      className="block h-auto w-auto select-none"
      style={{ height: size }}
    />
  );
}

const LOGO_RATIO = 915 / 278;
const MARK_RATIO = 330 / 278;

export function RoleNav({ items }: { items: NavItem[] }) {
  return <NavLinks items={items} />;
}

export function UserBadge({ fullName, subtitle }: { fullName: string; subtitle: string }) {
  const initials = fullName.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-cyan ring-1 ring-white/15">{initials}</span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-white">{fullName}</span>
        <span className="block truncate text-xs text-slate-400">{subtitle}</span>
      </span>
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-xs font-semibold tracking-wider text-cyan-dark uppercase">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight text-navy">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="animate-pulse space-y-4">
      <div className="h-7 w-64 rounded bg-slate-200" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-28 rounded-2xl bg-slate-200/70" />)}
      </div>
      <div className="h-64 rounded-2xl bg-slate-200/70" />
    </div>
  );
}
