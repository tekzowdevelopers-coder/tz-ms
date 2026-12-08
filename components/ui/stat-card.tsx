import Link from "next/link";
import { NavIcon, type IconName } from "@/components/shared/nav-links";

const TONES = {
  cyan: "bg-cyan/12 text-cyan-dark",
  navy: "bg-navy/8 text-navy",
  emerald: "bg-emerald-50 text-emerald-600",
  amber: "bg-amber-50 text-amber-600",
  rose: "bg-rose-50 text-rose-600",
  violet: "bg-violet-50 text-violet-600",
} as const;

export type Tone = keyof typeof TONES;

/** KPI tile: label, big value, optional hint, icon chip; becomes a link when href is set. */
export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "cyan",
  href,
  alert,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: IconName;
  tone?: Tone;
  href?: string;
  alert?: boolean;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        {icon && (
          <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${TONES[tone]}`}>
            <NavIcon name={icon} size={18} />
          </span>
        )}
      </div>
      <p className={`mt-2 text-3xl font-semibold tracking-tight tabular-nums ${alert ? "text-rose-600" : "text-navy"}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
    </>
  );
  const cls = "card block p-5 transition";
  return href ? (
    <Link href={href} className={`${cls} hover:-translate-y-0.5 hover:border-cyan/50 hover:shadow-md`}>{body}</Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function EmptyState({ icon = "home", title, children }: { icon?: IconName; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
        <NavIcon name={icon} size={22} />
      </span>
      <p className="font-medium text-slate-700">{title}</p>
      {children && <div className="mt-1 max-w-sm text-sm text-slate-500">{children}</div>}
    </div>
  );
}

/** Thin horizontal progress bar with an accessible label. */
export function ProgressBar({ value, label, tone = "cyan" }: { value: number; label?: string; tone?: "cyan" | "emerald" | "amber" }) {
  const pct = Math.max(0, Math.min(100, value));
  const color = tone === "emerald" ? "bg-emerald-500" : tone === "amber" ? "bg-amber-500" : "bg-cyan";
  return (
    <div role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={label} className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
      <div className={`h-full rounded-full ${color} transition-all`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Circular progress indicator for headline progress (e.g. course completion). */
export function ProgressRing({ value, size = 96, label }: { value: number; size?: number; label?: string }) {
  const pct = Math.max(0, Math.min(100, value));
  const r = (size - 10) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }} role="img" aria-label={`${label ?? "Progress"} ${Math.round(pct)}%`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={8} className="stroke-slate-100" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={8} strokeLinecap="round" className="stroke-cyan" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} />
      </svg>
      <span className="absolute text-lg font-semibold text-navy tabular-nums">{Math.round(pct)}%</span>
    </div>
  );
}
