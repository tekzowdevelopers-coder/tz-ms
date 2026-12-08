import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ArrowLeft, KeyRound, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/shared/portal-shell";
import { logout } from "@/lib/auth/actions";
import { prisma } from "@/lib/database/prisma";
import { formatDateTime } from "@/lib/dates";
import { getCurrentUser, homePathFor } from "@/lib/permissions";
import { ROLE_LABELS } from "@/lib/staff/service";
import { PasswordForm } from "./password-form";

export const metadata = { title: "Account · STEMHub" };

export default function AccountPage({ searchParams }: PageProps<"/account">) {
  return (
    <main className="min-h-screen bg-slate-50">
      <header className="bg-navy">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-4 text-white">
          <Logo small />
          <span className="font-semibold">Tekzow STEMHub</span>
        </div>
      </header>
      <div className="mx-auto max-w-3xl px-4 py-8">
        <Suspense fallback={<div className="card h-96 animate-pulse" />}>
          <Account searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

async function Account({ searchParams }: Pick<PageProps<"/account">, "searchParams">) {
  const me = await getCurrentUser();
  if (!me) redirect("/login?next=/account");
  const required = me.mustChangePassword || (await searchParams).required === "1";
  const user = await prisma.user.findUniqueOrThrow({ where: { id: me.id }, select: { phone: true, lastLoginAt: true } });
  const roles = [...new Set(me.roles.map((r) => (r.role === "SUPER_ADMIN" ? "Super Admin" : `${ROLE_LABELS[r.role] ?? r.role} · ${r.branchName}`)))];

  return (
    <>
      {!me.mustChangePassword && (
        <Link href={homePathFor(me)} className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-navy">
          <ArrowLeft size={15} /> Back to dashboard
        </Link>
      )}
      <h1 className="text-2xl font-semibold tracking-tight text-navy">Your account</h1>
      {required && me.mustChangePassword && (
        <div role="alert" className="mt-4 flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          <KeyRound size={18} className="mt-0.5 shrink-0" />
          <p>You signed in with a temporary password. Choose your own password to continue.</p>
        </div>
      )}
      <div className="mt-6 grid gap-6 md:grid-cols-5">
        <section className="card p-5 md:col-span-2">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-cyan/15 text-lg font-semibold text-navy">
            {me.fullName.split(" ").map((p) => p[0]).slice(0, 2).join("")}
          </span>
          <p className="mt-3 font-semibold text-slate-800">{me.fullName}</p>
          <dl className="mt-3 space-y-2 text-sm">
            <div><dt className="text-xs text-slate-400">Email</dt><dd className="text-slate-700">{me.email ?? "—"}</dd></div>
            <div><dt className="text-xs text-slate-400">Phone</dt><dd className="text-slate-700">{user.phone ?? "—"}</dd></div>
            <div><dt className="text-xs text-slate-400">Access</dt><dd className="text-slate-700">{roles.map((r) => <span key={r} className="block">{r}</span>)}</dd></div>
            <div><dt className="text-xs text-slate-400">Last sign-in</dt><dd className="text-slate-700">{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "—"}</dd></div>
          </dl>
          <form action={logout} className="mt-5">
            <button className="btn-secondary w-full">Sign out</button>
          </form>
        </section>
        <section className="card p-5 md:col-span-3">
          <h2 className="card-title flex items-center gap-2"><ShieldCheck size={18} className="text-cyan-dark" /> Change password</h2>
          <p className="mb-5 mt-1 text-sm text-slate-500">Changing your password signs you out on every other device.</p>
          <PasswordForm />
        </section>
      </div>
    </>
  );
}
