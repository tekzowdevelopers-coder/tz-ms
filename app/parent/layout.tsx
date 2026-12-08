import { PortalShell, RoleNav, UserBadge } from "@/components/shared/portal-shell";
import { TopBarActions } from "@/components/shared/top-bar";
import { PARENT_NAV } from "@/lib/navigation";
import { requirePortal } from "@/lib/permissions";

export default function Layout({ children }: LayoutProps<"/parent">) {
  return (
    <PortalShell title="Parent portal" nav={<RoleNav items={PARENT_NAV} />} userBadge={<Badge />} topRight={<TopBarActions portal="parent" />}>
      {children}
    </PortalShell>
  );
}

async function Badge() {
  const user = await requirePortal("parent");
  const branches = [...new Set(user.roles.filter((r) => r.role === "PARENT").map((r) => r.branchName))].join(", ");
  return <UserBadge fullName={user.fullName} subtitle={branches} />;
}
