import { PageHeader } from "./portal-shell";

export function NoAccess({ title, message }: { title: string; message: string }) {
  return (
    <>
      <PageHeader title={title} />
      <div className="card p-6 text-sm text-slate-600">{message}</div>
    </>
  );
}

export function firstParam(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
