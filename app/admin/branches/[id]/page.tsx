import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/portal-shell";
import { prisma } from "@/lib/database/prisma";
import { AuthorizationError, assertBranchAccess, requirePortal } from "@/lib/permissions";
import { BranchForm } from "../branch-form";

export const metadata = { title: "Edit branch · STEMHub" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditBranchPage({ params }: PageProps<"/admin/branches/[id]">) {
  const user = await requirePortal("admin");
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  try {
    await assertBranchAccess(user, id, ["BRANCH_ADMIN"]);
  } catch (e) {
    if (e instanceof AuthorizationError) notFound();
    throw e;
  }
  const branch = await prisma.branch.findUnique({ where: { id } });
  if (!branch) notFound();

  return (
    <>
      <PageHeader title={`Edit ${branch.branchName}`} description={`Branch code ${branch.branchCode}`} />
      <BranchForm branch={branch} canEditOrgFields={user.isSuperAdmin} />
    </>
  );
}
