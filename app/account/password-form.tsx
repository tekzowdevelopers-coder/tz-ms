"use client";

import { useActionState, useRef, useEffect } from "react";
import { changePassword } from "@/lib/auth/actions";

function Field({ name, label, autoComplete, errors, hint }: { name: string; label: string; autoComplete: string; errors?: string[]; hint?: string }) {
  return (
    <div>
      <label htmlFor={name} className="label">{label}</label>
      <input
        id={name}
        name={name}
        type="password"
        autoComplete={autoComplete}
        required
        aria-invalid={!!errors?.length}
        aria-describedby={errors?.length ? `${name}-error` : hint ? `${name}-hint` : undefined}
        className="input"
      />
      {errors?.length ? (
        <p id={`${name}-error`} className="mt-1 text-xs text-rose-600">{errors[0]}</p>
      ) : hint ? (
        <p id={`${name}-hint`} className="mt-1 text-xs text-slate-400">{hint}</p>
      ) : null}
    </div>
  );
}

export function PasswordForm() {
  const [state, action, pending] = useActionState(changePassword, undefined);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) form.current?.reset();
  }, [state]);
  const fe = state?.fieldErrors ?? {};
  return (
    <form ref={form} action={action} className="space-y-4">
      <Field name="currentPassword" label="Current password" autoComplete="current-password" errors={fe.currentPassword} />
      <Field name="newPassword" label="New password" autoComplete="new-password" errors={fe.newPassword} hint="At least 10 characters, with a letter and a number." />
      <Field name="confirmPassword" label="Confirm new password" autoComplete="new-password" errors={fe.confirmPassword} />
      {state?.error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">Password changed. Other devices have been signed out.</p>}
      <button type="submit" disabled={pending} className="btn-primary w-full">{pending ? "Saving…" : "Change password"}</button>
    </form>
  );
}
