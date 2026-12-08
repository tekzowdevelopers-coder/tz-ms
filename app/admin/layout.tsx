import { PortalShell, RoleNav, UserBadge } from "@/components/shared/portal-shell";
import { TopBarActions } from "@/components/shared/top-bar";
import { adminNav } from "@/lib/navigation";
import { requirePortal } from "@/lib/permissions";

// The shell is static; nav, badge and bell stream in. Every page also calls requirePortal("admin") itself.
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <PortalShell title="Administration" nav={<AdminNav />} userBadge={<AdminBadge />} topRight={<TopBarActions portal="admin" />}>
      {children}
    </PortalShell>
  );
}

async function AdminNav() {
  return <RoleNav items={adminNav(await requirePortal("admin"))} />;
}

async function AdminBadge() {
  const user = await requirePortal("admin");
  const subtitle = user.isSuperAdmin
    ? "Super Admin · All branches"
    : [...new Set(user.roles.map((r) => `${r.role.replace("_", " ").toLowerCase()} · ${r.branchName}`))].join(", ");
  return <UserBadge fullName={user.fullName} subtitle={subtitle} />;
}
