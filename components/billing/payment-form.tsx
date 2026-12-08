"use client";

import { useActionState, useState } from "react";
import { FieldError, FormMessage, ManagedForm, SubmitButton, type ClientFormState } from "@/components/forms/action-form";

type Row = { id: string; number: number; dueLabel: string; outstanding: number; overdue: boolean };
const METHODS = [
  { id: "CASH", label: "Cash" },
  { id: "UPI", label: "UPI" },
  { id: "CARD", label: "Card" },
  { id: "BANK_TRANSFER", label: "Bank transfer" },
  { id: "CHEQUE", label: "Cheque" },
];
const inr = (p: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(p / 100);

/** Records a payment; auto-allocates oldest first unless the cashier splits it by hand. */
export function PaymentForm({
  action,
  rows,
  balance,
  today,
}: {
  action: (s: ClientFormState, fd: FormData) => Promise<ClientFormState>;
  rows: Row[];
  balance: number;
  today: string;
}) {
  const [state, formAction] = useActionState(action, undefined);
  const [method, setMethod] = useState("UPI");
  const [mode, setMode] = useState<"AUTO" | "MANUAL">("AUTO");
  const receiptId = state?.ok ? (state.conflict as { receiptId?: string } | undefined)?.receiptId : undefined;
  const open = rows.filter((r) => r.outstanding > 0);

  return (
    <ManagedForm state={state} action={formAction} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">Amount (₹)</span>
          <input name="amount" inputMode="decimal" required className="input text-lg font-semibold" placeholder={(balance / 100).toString()} />
          <span className="mt-1 block text-xs text-slate-400">Balance due {inr(balance)}</span>
          <FieldError state={state} name="amount" />
        </label>
        <label className="block">
          <span className="label">Payment date</span>
          <input name="paymentDate" type="date" defaultValue={today} max={today} required className="input" />
          <FieldError state={state} name="paymentDate" />
        </label>
      </div>
      <fieldset>
        <legend className="label">Method</legend>
        <div className="flex flex-wrap gap-2">
          {METHODS.map((m) => (
            <label key={m.id} className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm transition ${method === m.id ? "border-cyan bg-cyan/10 font-medium text-navy" : "border-slate-200 text-slate-600 hover:border-slate-300"}`}>
              <input type="radio" name="paymentMethod" value={m.id} checked={method === m.id} onChange={() => setMethod(m.id)} className="sr-only" />
              {m.label}
            </label>
          ))}
        </div>
        <FieldError state={state} name="paymentMethod" />
      </fieldset>
      {method !== "CASH" && (
        <label className="block">
          <span className="label">{method === "CHEQUE" ? "Cheque number" : method === "UPI" ? "UPI transaction ID" : "Transaction reference"}</span>
          <input name="transactionReference" required className="input" />
          <FieldError state={state} name="transactionReference" />
        </label>
      )}
      <fieldset>
        <legend className="label">Apply to instalments</legend>
        <div className="flex gap-2">
          {(["AUTO", "MANUAL"] as const).map((m) => (
            <label key={m} className={`flex-1 cursor-pointer rounded-lg border px-3 py-2 text-sm transition ${mode === m ? "border-cyan bg-cyan/10 font-medium text-navy" : "border-slate-200 text-slate-600"}`}>
              <input type="radio" name="allocation" value={m} checked={mode === m} onChange={() => setMode(m)} className="sr-only" />
              {m === "AUTO" ? "Oldest due first" : "Choose amounts"}
            </label>
          ))}
        </div>
        <FieldError state={state} name="allocation" />
        {mode === "MANUAL" && (
          <ul className="mt-3 space-y-2">
            {open.map((r) => (
              <li key={r.id} className="flex items-center gap-3">
                <span className="flex-1 text-sm text-slate-600">
                  #{r.number} · due {r.dueLabel} · <span className={r.overdue ? "text-rose-600" : ""}>{inr(r.outstanding)}</span>
                </span>
                <span className="w-32">
                  <input name={`alloc_${r.id}`} inputMode="decimal" aria-label={`Amount for instalment ${r.number}`} className="input py-1! text-right" placeholder="0" />
                  <FieldError state={state} name={`alloc_${r.id}`} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </fieldset>
      <label className="block">
        <span className="label">Notes</span>
        <input name="notes" className="input" />
      </label>
      <SubmitButton pendingText="Recording…" className="w-full justify-center">Record payment &amp; issue receipt</SubmitButton>
      <FormMessage state={state} />
      {receiptId && (
        <a href={`/api/receipts/${receiptId}/pdf`} target="_blank" rel="noopener" className="btn-secondary w-full justify-center">
          Open receipt (PDF)
        </a>
      )}
    </ManagedForm>
  );
}
