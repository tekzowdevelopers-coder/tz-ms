"use client";

import { useState } from "react";
import type { ClientFormState } from "@/components/forms/action-form";
import { Field, Select } from "@/components/forms/field";
import { RELATIONSHIPS } from "@/lib/leads/constants";

export type ParentMatch = { id: string; parentName: string; phone: string; children: string[]; otherChildren: number };

/**
 * Parent section shared by conversion, new student and "add parent" forms.
 * When parents with the same phone exist, the user chooses to link one or create a new record.
 */
export function ParentFields({
  state,
  matches: initialMatches = [],
  defaults = {},
  showPrimary,
}: {
  state: ClientFormState;
  matches?: ParentMatch[];
  defaults?: { parentName?: string | null; parentPhone?: string | null; parentEmail?: string | null };
  showPrimary?: boolean;
}) {
  const conflict = state?.conflict as { kind?: string; items?: ParentMatch[] } | undefined;
  const matches = conflict?.kind === "parent-matches" ? conflict.items ?? [] : initialMatches;
  const [choice, setChoice] = useState<string>(""); // "" = not chosen, "new", or a parent id
  const effective = matches.length ? choice || matches[0].id : "auto";
  const existing = matches.find((m) => m.id === effective);

  return (
    <div className="space-y-4">
      {matches.length > 0 && (
        <fieldset className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm">
          <legend className="px-1 font-medium text-amber-900">A parent with this phone number already exists</legend>
          <div className="space-y-2">
            {matches.map((m) => (
              <label key={m.id} className="flex items-start gap-2">
                <input type="radio" name="parentChoice" value={m.id} checked={effective === m.id} onChange={() => setChoice(m.id)} className="mt-1 accent-cyan" />
                <span>
                  Link <strong>{m.parentName}</strong> ({m.phone})
                  {m.children.length > 0 && <span className="text-slate-600"> · parent of {m.children.join(", ")}</span>}
                  {m.otherChildren > 0 && <span className="text-slate-500"> · +{m.otherChildren} other</span>}
                </span>
              </label>
            ))}
            <label className="flex items-center gap-2">
              <input type="radio" name="parentChoice" value="new" checked={effective === "new"} onChange={() => setChoice("new")} className="accent-cyan" />
              Create a new parent record instead
            </label>
          </div>
        </fieldset>
      )}

      <input type="hidden" name="parentMode" value={existing ? "EXISTING" : effective === "new" ? "NEW" : ""} />
      {existing && <input type="hidden" name="existingParentId" value={existing.id} />}
      {existing && <input type="hidden" name="parentPhone" value={existing.phone} />}

      {!existing && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Parent name" name="parentName" state={state}>
            <input name="parentName" required defaultValue={defaults.parentName ?? ""} className="input" />
          </Field>
          <Field label="Phone" name="parentPhone" state={state}>
            <input name="parentPhone" type="tel" required defaultValue={defaults.parentPhone ?? ""} className="input" />
          </Field>
          <Field label="Email" name="parentEmail" state={state}>
            <input name="parentEmail" type="email" defaultValue={defaults.parentEmail ?? ""} className="input" />
          </Field>
          <Field label="Address" name="parentAddress" className="sm:col-span-3" state={state}>
            <input name="parentAddress" className="input" />
          </Field>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Relationship" name="relationship" state={state}>
          <Select name="relationship" required options={RELATIONSHIPS} placeholder="Choose…" />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700">
          <input type="checkbox" name="canViewFinance" defaultChecked className="h-4 w-4 accent-cyan" />
          Can see fees and receipts
        </label>
        {showPrimary && (
          <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700">
            <input type="checkbox" name="isPrimary" className="h-4 w-4 accent-cyan" />
            Make primary contact
          </label>
        )}
      </div>
    </div>
  );
}
