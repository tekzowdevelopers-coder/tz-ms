"use client";

import { createContext, useActionState, useContext, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";

export type ClientFormState =
  | { ok?: boolean; message?: string; error?: string; fieldErrors?: Record<string, string[] | undefined>; conflict?: unknown; data?: unknown }
  | undefined;

type Action = (state: ClientFormState, formData: FormData) => Promise<ClientFormState>;

const FormStateContext = createContext<ClientFormState>(undefined);

/** Puts the submitted values back into the form's fields. */
function restoreValues(form: HTMLFormElement, data: FormData) {
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) || !el.name) continue;
    if (el instanceof HTMLInputElement) {
      if (el.type === "hidden" || el.type === "submit" || el.type === "file") continue;
      if (el.type === "checkbox") {
        el.checked = data.getAll(el.name).includes(el.value || "on");
        continue;
      }
      if (el.type === "radio") {
        el.checked = data.get(el.name) === el.value;
        continue;
      }
    }
    const v = data.get(el.name);
    if (typeof v === "string") el.value = v;
  }
}

/**
 * <form> for a server action. React 19 resets a form after its action finishes, which would wipe
 * what the user typed when the server rejects it; this restores the submitted values on error.
 * After a success the reset stands, so fields show the freshly saved data (or clear, for "add" forms).
 */
export function ManagedForm({
  state,
  action,
  className,
  children,
}: {
  state: ClientFormState;
  action: (formData: FormData) => void;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const submitted = useRef<FormData | null>(null);
  useEffect(() => {
    if (state && !state.ok && ref.current && submitted.current) restoreValues(ref.current, submitted.current);
  }, [state]);
  return (
    <form ref={ref} action={action} className={className} onSubmit={(e) => (submitted.current = new FormData(e.currentTarget))}>
      {children}
    </form>
  );
}

/**
 * Form bound to a server action. Shows the action's error/success message and
 * makes field errors available to <FieldError>.
 */
export function ActionForm({
  action,
  children,
  className,
}: {
  action: Action;
  children: React.ReactNode;
  className?: string;
  /** Kept for call sites; successful submissions always reset to the saved data. */
  resetOnSuccess?: boolean;
}) {
  const [state, formAction] = useActionState(action, undefined);
  return (
    <FormStateContext value={state}>
      <ManagedForm state={state} action={formAction} className={className}>
        {children}
        <FormMessage state={state} />
      </ManagedForm>
    </FormStateContext>
  );
}

export function FormMessage({ state }: { state: ClientFormState }) {
  if (state?.error)
    return (
      <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
        {state.error}
      </p>
    );
  if (state?.ok && state.message)
    return (
      <p role="status" className="mt-3 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
        {state.message}
      </p>
    );
  return null;
}

export function FieldError({ name, state }: { name: string; state?: ClientFormState }) {
  const ctx = useContext(FormStateContext);
  const msg = (state ?? ctx)?.fieldErrors?.[name]?.[0];
  return msg ? <span className="mt-1 block text-xs text-red-600">{msg}</span> : null;
}

export function SubmitButton({
  children,
  pendingText = "Saving…",
  variant = "primary",
  className = "",
}: {
  children: React.ReactNode;
  pendingText?: string;
  variant?: "primary" | "secondary" | "danger";
  className?: string;
}) {
  const { pending } = useFormStatus();
  const cls = variant === "primary" ? "btn-primary" : variant === "danger" ? "btn-danger" : "btn-secondary";
  return (
    <button type="submit" disabled={pending} className={`${cls} ${className}`}>
      {pending ? pendingText : children}
    </button>
  );
}
