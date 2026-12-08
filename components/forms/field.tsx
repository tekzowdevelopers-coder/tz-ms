import { FieldError, type ClientFormState } from "./action-form";

/** Label + control + field error. The label wraps the control, so they are linked for screen readers. */
export function Field({
  label,
  name,
  hint,
  className,
  state,
  children,
}: {
  label: string;
  name: string;
  hint?: string;
  className?: string;
  state?: ClientFormState;
  children: React.ReactNode;
}) {
  return (
    <label className={`block ${className ?? ""}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-400">{hint}</span>}
      <FieldError name={name} state={state} />
    </label>
  );
}

export function Select({
  name,
  options,
  defaultValue,
  placeholder,
  required,
}: {
  name: string;
  options: readonly { id: string; label: string }[] | readonly string[];
  defaultValue?: string | null;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <select name={name} defaultValue={defaultValue ?? ""} required={required} className="input">
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) =>
        typeof o === "string" ? (
          <option key={o} value={o}>
            {o}
          </option>
        ) : (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ),
      )}
    </select>
  );
}
