"use client";

import Link from "next/link";
import { Suspense } from "react";
import { usePathname } from "next/navigation";
import {
  BarChart3, BookOpen, Building2, CalendarDays, ClipboardCheck, CreditCard, FileClock, GraduationCap, Home,
  LayoutDashboard, MessageSquareText, PhoneCall, Presentation, Receipt, Settings, Users, UserCog, Wallet, Baby, NotebookPen,
  type LucideIcon,
} from "lucide-react";

/** Icon names are strings so server components can pass nav items to this client component. */
const ICONS = {
  dashboard: LayoutDashboard, home: Home, branches: Building2, enquiries: PhoneCall, demos: Presentation, students: GraduationCap,
  enrolments: ClipboardCheck, courses: BookOpen, batches: Users, timetable: CalendarDays, attendance: ClipboardCheck,
  payments: CreditCard, receipts: Receipt, expenses: Wallet, reports: BarChart3, settings: Settings, staff: UserCog,
  audit: FileClock, messages: MessageSquareText, children: Baby, reportsNote: NotebookPen,
} satisfies Record<string, LucideIcon>;
export type IconName = keyof typeof ICONS;

export type NavItem = { href: string; label: string; icon?: IconName; section?: string };

type Props = { items: NavItem[]; horizontal?: boolean };

export function NavLinks(props: Props) {
  return (
    <Suspense fallback={<NavList {...props} pathname={null} />}>
      <ActiveNavLinks {...props} />
    </Suspense>
  );
}

function ActiveNavLinks(props: Props) {
  return <NavList {...props} pathname={usePathname()} />;
}

function NavList({ items, horizontal, pathname }: Props & { pathname: string | null }) {
  // Longest matching prefix wins, so /admin/payments/x doesn't also light up /admin.
  const active = pathname
    ? items.filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`)).sort((a, b) => b.href.length - a.href.length)[0]?.href
    : undefined;

  if (horizontal) {
    return (
      <nav className="flex gap-1 px-2 py-2">
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={`rounded-md px-3 py-1.5 text-sm whitespace-nowrap ${item.href === active ? "bg-cyan font-semibold text-navy" : "text-slate-200"}`}
          >
            {item.label}
          </Link>
        ))}
      </nav>
    );
  }

  return (
    <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2">
      {items.map((item, i) => {
        const Icon = item.icon ? ICONS[item.icon] : null;
        const header = item.section && item.section !== items[i - 1]?.section ? item.section : null;
        const isActive = item.href === active;
        return (
          <div key={item.href}>
            {header && <p className="px-3 pt-4 pb-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">{header}</p>}
            <Link
              href={item.href}
              className={`group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${
                isActive ? "bg-cyan font-semibold text-navy shadow-sm shadow-cyan/30" : "text-slate-300 hover:bg-white/8 hover:text-white"
              }`}
            >
              {Icon && <Icon size={17} strokeWidth={isActive ? 2.25 : 1.75} className={isActive ? "" : "text-slate-400 group-hover:text-cyan"} />}
              {item.label}
            </Link>
          </div>
        );
      })}
    </nav>
  );
}

export function NavIcon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  const Icon = ICONS[name];
  return <Icon size={size} className={className} />;
}
