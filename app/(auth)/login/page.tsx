import { Suspense } from "react";
import { redirect } from "next/navigation";
import { BookOpen, CalendarCheck, LineChart } from "lucide-react";
import { Logo } from "@/components/shared/portal-shell";
import { getCurrentUser, homePathFor } from "@/lib/permissions";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in · Tekzow STEMHub" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-navy p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -top-32 -right-32 h-96 w-96 rounded-full bg-cyan/20 blur-3xl" />
        <div className="absolute -bottom-40 -left-20 h-96 w-96 rounded-full bg-cyan/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <Logo />
          <span className="text-lg font-semibold">Tekzow STEMHub</span>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-4xl leading-tight font-semibold tracking-tight">
            Every learner&apos;s journey, <span className="text-cyan">from enquiry to graduation.</span>
          </h2>
          <ul className="mt-10 space-y-5 text-slate-300">
            {[
              { icon: BookOpen, text: "Admissions, courses and grade-based pricing across all branches" },
              { icon: CalendarCheck, text: "Batch attendance, class reports and 90-minute session tracking" },
              { icon: LineChart, text: "Fees, receipts and branch-wise financial insight" },
            ].map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-cyan"><Icon size={16} /></span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-slate-500">Head Office · RR Nagar · Hosur</p>
      </section>

      <section className="flex items-center justify-center bg-slate-50 px-4 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden"><Logo /></div>
          <h1 className="text-2xl font-semibold tracking-tight text-navy">Welcome back</h1>
          <p className="mt-1 mb-8 text-sm text-slate-500">Sign in to the STEMHub management platform</p>
          <div className="card p-6">
            <Suspense fallback={<div className="h-52" />}>
              <LoginGate searchParams={searchParams} />
            </Suspense>
          </div>
          <p className="mt-6 text-center text-xs text-slate-400">Forgot your password? Ask your branch admin to reset it.</p>
        </div>
      </section>
    </main>
  );
}

async function LoginGate({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const user = await getCurrentUser();
  if (user) redirect(homePathFor(user));
  const { next } = await searchParams;
  return <LoginForm next={typeof next === "string" ? next : undefined} />;
}
