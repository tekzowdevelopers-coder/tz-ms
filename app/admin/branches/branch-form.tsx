"use client";

import Link from "next/link";
import { useActionState } from "react";
import { saveBranch, type BranchFormState } from "./actions";

type Branch = {
  id: string;
  branchCode: string;
  branchName: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  isActive: boolean;
};

export function BranchForm({ branch, canEditOrgFields }: { branch?: Branch; canEditOrgFields: boolean }) {
  const [state, action, pending] = useActionState<BranchFormState, FormData>(
    saveBranch.bind(null, branch?.id ?? null),
    undefined,
  );
  const err = (f: string) => state?.fieldErrors?.[f]?.[0];

  return (
    <form action={action} className="card max-w-2xl space-y-5 p-6">
      <div className="grid gap-5 sm:grid-cols-3">
        <Field label="Branch code" error={err("branchCode")}>
          <input
            name="branchCode"
            required
            defaultValue={branch?.branchCode}
            readOnly={!canEditOrgFields}
            className="input uppercase read-only:bg-slate-100"
            placeholder="RRN"
          />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Branch name" error={err("branchName")}>
            <input name="branchName" required defaultValue={branch?.branchName} className="input" placeholder="Bengaluru – RR Nagar" />
          </Field>
        </div>
      </div>
      <Field label="Address" error={err("address")}>
        <textarea name="address" rows={3} defaultValue={branch?.address ?? ""} className="input" />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Phone" error={err("phone")}>
          <input name="phone" type="tel" defaultValue={branch?.phone ?? ""} className="input" />
        </Field>
        <Field label="Email" error={err("email")}>
          <input name="email" type="email" defaultValue={branch?.email ?? ""} className="input" />
        </Field>
      </div>
      {canEditOrgFields ? (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" name="isActive" defaultChecked={branch?.isActive ?? true} className="h-4 w-4 accent-cyan" />
          Branch is active
        </label>
      ) : (
        // Branch admins can't change status; the server ignores this value for them.
        branch?.isActive && <input type="hidden" name="isActive" value="on" />
      )}

      {state?.error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
      <div className="flex gap-3">
        <button type="submit" disabled={pending} className="btn-primary">
          {pending ? "Saving…" : branch ? "Save changes" : "Create branch"}
        </button>
        <Link href="/admin/branches" className="btn-secondary">
          Cancel
        </Link>
      </div>
    </form>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  );
}
