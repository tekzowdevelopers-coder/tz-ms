"use client";

import { useActionState, useState } from "react";
import { Check, Copy, KeyRound, MessageCircle } from "lucide-react";
import { ManagedForm, type ClientFormState } from "@/components/forms/action-form";

type Share = { email: string; password: string; parentName: string; url: string; text: string; whatsapp: string };

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-slate-500 hover:bg-slate-200/70 hover:text-navy"
      aria-label={`Copy ${label}`}
    >
      {done ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
      {done ? "Copied" : "Copy"}
    </button>
  );
}

/** Creates (or resets) a parent's portal login, then offers the details to send on WhatsApp. */
export function ParentLoginForm({
  action,
  hasLogin,
  defaultEmail,
}: {
  action: (state: ClientFormState, fd: FormData) => Promise<ClientFormState>;
  hasLogin: boolean;
  defaultEmail: string;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const share = state?.ok ? (state.data as Share | undefined) : undefined;
  const fe = state?.fieldErrors ?? {};

  return (
    <div className="mt-4 rounded-lg bg-slate-50 p-3">
      <p className="mb-2 flex items-center gap-1.5 text-sm font-medium text-navy"><KeyRound size={15} /> Parent portal login</p>
      {share ? (
        <div role="status" className="space-y-3">
          <p className="text-sm text-emerald-700">{state?.message}</p>
          <dl className="divide-y divide-slate-200 rounded-md border border-slate-200 bg-white text-sm">
            {[
              ["Website", share.url],
              ["Email", share.email],
              ["Temporary password", share.password],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-3 px-3 py-2">
                <dt className="text-xs text-slate-500">{k}</dt>
                <dd className="flex min-w-0 items-center gap-2">
                  <span className={`truncate ${k === "Temporary password" ? "font-mono font-semibold tracking-wide text-navy" : "text-slate-700"}`}>{v}</span>
                  <CopyButton value={v} label={k} />
                </dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={share.whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
            >
              <MessageCircle size={16} /> Send on WhatsApp
            </a>
            <CopyButton value={share.text} label="full message" />
            <span className="text-xs text-slate-400">copies the whole message</span>
          </div>
          <p className="text-xs text-slate-500">
            This password is shown only now. If it&apos;s lost, use <em>Reset portal password</em>. {share.parentName} will choose their own password at first sign-in.
          </p>
        </div>
      ) : (
        <ManagedForm state={state} action={formAction}>
          {hasLogin ? (
            <p className="mb-2 text-xs text-slate-500">They already have a login. Issue a new temporary password if they forgot it.</p>
          ) : (
            <div>
              <label htmlFor="parent-login-email" className="label">Email for sign-in</label>
              <input id="parent-login-email" name="email" type="email" required defaultValue={defaultEmail} className="input" aria-invalid={!!fe.email?.length} />
              {fe.email?.[0] && <p className="mt-1 text-xs text-rose-600">{fe.email[0]}</p>}
            </div>
          )}
          {state?.error && <p role="alert" className="mt-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
          <button type="submit" disabled={pending} className="btn-secondary mt-2">
            {pending ? "Working…" : hasLogin ? "Reset portal password" : "Create portal login"}
          </button>
        </ManagedForm>
      )}
    </div>
  );
}
