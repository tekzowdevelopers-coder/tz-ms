import "server-only";
import type { NavItem } from "@/components/shared/nav-links";
import { hasRole, type CurrentUser } from "@/lib/permissions";

/** Admin portal menu, filtered to what the user's roles can open. */
export function adminNav(user: CurrentUser): NavItem[] {
  const admin = hasRole(user, "BRANCH_ADMIN");
  const finance = hasRole(user, "BRANCH_ADMIN", "ACCOUNTANT");
  const items: (NavItem & { show: boolean })[] = [
    { href: "/admin/dashboard", label: "Dashboard", icon: "dashboard", section: "Overview", show: true },
    { href: "/admin/enquiries", label: "Enquiries", icon: "enquiries", section: "Admissions", show: admin },
    { href: "/admin/demos", label: "Demo classes", icon: "demos", section: "Admissions", show: admin },
    { href: "/admin/students", label: "Students", icon: "students", section: "Admissions", show: finance },
    { href: "/admin/enrolments", label: "Enrolments", icon: "enrolments", section: "Admissions", show: finance },
    { href: "/admin/batches", label: "Batches", icon: "batches", section: "Academics", show: admin },
    { href: "/admin/timetable", label: "Timetable", icon: "timetable", section: "Academics", show: admin },
    { href: "/admin/attendance", label: "Attendance", icon: "attendance", section: "Academics", show: admin },
    { href: "/admin/payments", label: "Fees & payments", icon: "payments", section: "Finance", show: finance },
    { href: "/admin/expenses", label: "Expenses", icon: "expenses", section: "Finance", show: finance },
    { href: "/admin/reports", label: "Reports", icon: "reports", section: "Finance", show: finance },
    { href: "/admin/courses", label: "Courses & pricing", icon: "courses", section: "Setup", show: admin },
    { href: "/admin/branches", label: "Branches", icon: "branches", section: "Setup", show: admin },
    { href: "/admin/staff", label: "Staff & logins", icon: "staff", section: "Setup", show: admin },
    { href: "/admin/audit", label: "Audit log", icon: "audit", section: "Setup", show: admin },
  ];
  return items.filter((i) => i.show).map(({ show: _s, ...i }) => (void _s, i));
}

export const INSTRUCTOR_NAV: NavItem[] = [
  { href: "/instructor/dashboard", label: "Today", icon: "dashboard" },
  { href: "/instructor/batches", label: "My batches", icon: "batches" },
  { href: "/instructor/timetable", label: "Timetable", icon: "timetable" },
  { href: "/instructor/students", label: "Student progress", icon: "students" },
];

export const PARENT_NAV: NavItem[] = [
  { href: "/parent/dashboard", label: "Home", icon: "home" },
  { href: "/parent/children", label: "My children", icon: "children" },
  { href: "/parent/fees", label: "Fees & receipts", icon: "receipts" },
  { href: "/parent/timetable", label: "Timetable", icon: "timetable" },
];
