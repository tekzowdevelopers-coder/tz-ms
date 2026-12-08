import { PortalShell, RoleNav, UserBadge } from "@/components/shared/portal-shell";
import { TopBarActions } from "@/components/shared/top-bar";
import { INSTRUCTOR_NAV } from "@/lib/navigation";
import { requirePortal } from "@/lib/permissions";

export default function Layout({ children }: LayoutProps<"/instructor">) {
  return (
    <PortalShell title="Instructor portal" nav={<RoleNav items={INSTRUCTOR_NAV} />} userBadge={<Badge />} topRight={<TopBarActions portal="instructor" />}>
      {children}
    </PortalShell>
  );
}

async function Badge() {
  const user = await requirePortal("instructor");
  const branches = [...new Set(user.roles.filter((r) => r.role === "INSTRUCTOR").map((r) => r.branchName))].join(", ");
  return <UserBadge fullName={user.fullName} subtitle={branches} />;
}
