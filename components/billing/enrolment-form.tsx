"use client";

import { useActionState, useState } from "react";
import { FieldError, FormMessage, ManagedForm, SubmitButton, type ClientFormState } from "@/components/forms/action-form";

type Pkg = { id: string; label: string; durationMonths: number; totalSessions: number; dueMonths: number[] };
type Price = { packageId: string; gradeGroupId: string; fee: number; from: string; until: string | null };
type Opt = { id: string; label: string };

const inr = (p: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(p / 100);
const toPaise = (s: string) => {
  const t = s.replace(/[,\s₹]/g, "");
  return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : NaN;
};

function addMonths(iso: string, months: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t;
}
const fmt = (d: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", dateStyle: "medium" }).format(d);

/** Enrolment form with a live fee and instalment preview (the server recomputes everything). */
export function EnrolmentForm({
  action,
  student,
  packages,
  grades,
  prices,
  today,
}: {
  action: (s: ClientFormState, fd: FormData) => Promise<ClientFormState>;
  student: { id: string; name: string; gradeGroupId: string | null };
  packages: Pkg[];
  grades: Opt[];
  prices: Price[];
  today: string;
}) {
  const [state, formAction] = useActionState(action, undefined);
  const [packageId, setPackageId] = useState(packages[0]?.id ?? "");
  const [gradeGroupId, setGrade] = useState(student.gradeGroupId ?? grades[0]?.id ?? "");
  const [startDate, setStart] = useState(today);
  const [discount, setDiscount] = useState("");
  const [mode, setMode] = useState<"EQUAL" | "CUSTOM">("EQUAL");
  const [custom, setCustom] = useState<Record<number, string>>({});

  const pkg = packages.find((p) => p.id === packageId);
  const price = prices
    .filter((p) => p.packageId === packageId && p.gradeGroupId === gradeGroupId && p.from <= startDate && (!p.until || p.until >= startDate))
    .sort((a, b) => b.from.localeCompare(a.from))[0];
  const disc = discount ? toPaise(discount) : 0;
  const final = price && !Number.isNaN(disc) ? Math.max(price.fee - disc, 0) : null;
  const n = pkg?.dueMonths.length ?? 1;
  const base = final === null ? 0 : Math.floor(final / n / 100) * 100;
  const equal: number[] = final === null ? [] : n <= 1 ? [final] : [final - base * (n - 1), ...Array(n - 1).fill(base)];
  const customSum = (pkg?.dueMonths ?? []).reduce((s, _m, i) => s + (toPaise(custom[i + 1] ?? "") || 0), 0);
  const end = pkg && startDate ? new Date(addMonths(startDate, pkg.durationMonths).getTime() - 86_400_000) : null;

  return (
    <ManagedForm state={state} action={formAction} className="grid gap-6 lg:grid-cols-5">
      <input type="hidden" name="studentId" value={student.id} />
      <div className="card space-y-4 p-6 lg:col-span-3">
        <h2 className="card-title">Course and fee</h2>
        <label className="block">
          <span className="label">Package</span>
          <select name="packageId" value={packageId} onChange={(e) => setPackageId(e.target.value)} className="input" required>
            {packages.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <FieldError state={state} name="packageId" />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="label">Grade group</span>
            <select name="gradeGroupId" value={gradeGroupId} onChange={(e) => setGrade(e.target.value)} className="input" required>
              {grades.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
            </select>
            <FieldError state={state} name="gradeGroupId" />
          </label>
          <label className="block">
            <span className="label">Start date</span>
            <input type="date" name="startDate" value={startDate} onChange={(e) => setStart(e.target.value)} className="input" required />
            <FieldError state={state} name="startDate" />
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="label">Discount (₹)</span>
            <input name="discountAmount" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} className="input" placeholder="0" />
            <FieldError state={state} name="discountAmount" />
          </label>
          <label className="block">
            <span className="label">Discount reason</span>
            <input name="discountReason" className="input" placeholder={disc > 0 ? "Required for a discount" : "Optional"} required={disc > 0} />
            <FieldError state={state} name="discountReason" />
          </label>
        </div>

        <fieldset>
          <legend className="label">Instalment amounts</legend>
          <div className="flex gap-2">
            {(["EQUAL", "CUSTOM"] as const).map((m) => (
              <label key={m} className={`flex-1 cursor-pointer rounded-lg border px-3 py-2 text-sm transition ${mode === m ? "border-cyan bg-cyan/10 font-medium text-navy" : "border-slate-200 text-slate-600 hover:border-slate-300"}`}>
                <input type="radio" name="installmentMode" value={m} checked={mode === m} onChange={() => setMode(m)} className="sr-only" />
                {m === "EQUAL" ? "Equal split" : "Custom amounts"}
              </label>
            ))}
          </div>
          <FieldError state={state} name="installmentMode" />
        </fieldset>

        <label className="block">
          <span className="label">Notes</span>
          <textarea name="notes" rows={2} className="input" />
        </label>
      </div>

      <aside className="lg:col-span-2">
        <div className="card sticky top-24 overflow-hidden">
          <div className="bg-gradient-to-br from-navy to-navy-light p-5 text-white">
            <p className="text-xs tracking-wider text-cyan uppercase">Fee summary</p>
            <p className="mt-1 text-sm text-slate-300">{student.name}</p>
            <p className="mt-3 text-3xl font-semibold tabular-nums">{final !== null ? inr(final) : "—"}</p>
            {price ? (
              <p className="mt-1 text-xs text-slate-300">
                Course fee {inr(price.fee)}{disc > 0 && !Number.isNaN(disc) ? ` − discount ${inr(disc)}` : ""}
              </p>
            ) : (
              <p className="mt-1 text-xs text-amber-300">No fee set for this package, grade group and date.</p>
            )}
          </div>
          {pkg && (
            <div className="space-y-4 p-5">
              <dl className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-lg bg-slate-50 py-2"><dd className="text-base font-semibold text-navy">{pkg.durationMonths}</dd><dt className="text-slate-500">months</dt></div>
                <div className="rounded-lg bg-slate-50 py-2"><dd className="text-base font-semibold text-navy">{pkg.totalSessions}</dd><dt className="text-slate-500">sessions</dt></div>
                <div className="rounded-lg bg-slate-50 py-2"><dd className="text-sm font-semibold text-navy">{end ? fmt(end) : "—"}</dd><dt className="text-slate-500">ends</dt></div>
              </dl>
              {final !== null && final > 0 && (
                <ol className="space-y-2">
                  {pkg.dueMonths.map((m, i) => (
                    <li key={i} className="flex items-center gap-3 rounded-lg border border-slate-100 px-3 py-2">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-cyan/15 text-xs font-semibold text-navy">{i + 1}</span>
                      <span className="flex-1 text-sm text-slate-600">Due {startDate ? fmt(addMonths(startDate, m - 1)) : "—"}</span>
                      {mode === "EQUAL" ? (
                        <span className="font-medium text-navy tabular-nums">{inr(equal[i] ?? 0)}</span>
                      ) : (
                        <span className="w-28">
                          <input
                            name={`amount_${i + 1}`}
                            inputMode="decimal"
                            aria-label={`Instalment ${i + 1} amount`}
                            value={custom[i + 1] ?? ""}
                            onChange={(e) => setCustom({ ...custom, [i + 1]: e.target.value })}
                            className="input py-1! text-right"
                            required
                          />
                          <FieldError state={state} name={`amount_${i + 1}`} />
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              )}
              {mode === "CUSTOM" && final !== null && (
                <p className={`text-xs ${customSum === final ? "text-emerald-600" : "text-amber-600"}`}>
                  Entered {inr(customSum)} of {inr(final)}
                </p>
              )}
              <SubmitButton pendingText="Enrolling…" className="w-full justify-center">Confirm enrolment</SubmitButton>
              <FormMessage state={state} />
            </div>
          )}
        </div>
      </aside>
    </ManagedForm>
  );
}
