import { notFound } from "next/navigation";
import { SessionView } from "@/components/academics/session-view";
import { UUID_RE } from "@/components/shared/no-access";
import { getSession } from "@/lib/academics/service";
import { AppError } from "@/lib/errors";
import { requirePortal } from "@/lib/permissions";

export const metadata = { title: "Class · STEMHub" };

export default async function InstructorSessionPage({ params }: PageProps<"/instructor/sessions/[id]">) {
  const user = await requirePortal("instructor");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const s = await getSession(user, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  return <SessionView s={s} batchHref={`/instructor/batches/${s.batchId}`} />;
}
