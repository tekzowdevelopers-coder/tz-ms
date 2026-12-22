import { redirect } from "next/navigation";
import { PageHeader } from "@/components/shared/portal-shell";
import { requirePortal } from "@/lib/permissions";
import { BranchForm } from "../branch-form";

export const metadata = { title: "New branch · StemHub" };

export default async function NewBranchPage() {
  const user = await requirePortal("admin");
  if (!user.isSuperAdmin) redirect("/admin/branches");
  return (
    <>
      <PageHeader title="New branch" description="Add a StemHub branch to the organization" />
      <BranchForm canEditOrgFields />
    </>
  );
}
