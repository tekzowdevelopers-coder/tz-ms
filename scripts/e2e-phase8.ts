/**
 * End-to-end check of brand/PWA assets and admin-only trainer remarks.
 * Needs the app running (BASE_URL, default http://localhost:3123). Creates logins tagged "E2E"
 * (remove them afterwards with scripts/cleanup-e2e.ts).
 *   npx tsx --env-file=.env scripts/e2e-phase8.ts
 */
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { SESSION_COOKIE, passwordVersion, signSession } from "../lib/auth/token";

const BASE = process.env.BASE_URL ?? "http://localhost:3123";
const prisma = new PrismaClient();
let failures = 0;

function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n      ${String(JSON.stringify(detail)).slice(0, 400)}`}`);
}

async function cookieFor(userId: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  return `${SESSION_COOKIE}=${await signSession({ userId, pwv: await passwordVersion(u.passwordHash) })}`;
}

const getHtml = async (path: string, cookie: string) => {
  const res = await fetch(BASE + path, { headers: { cookie }, redirect: "manual" });
  return { status: res.status, html: (await res.text()).replace(/<!-- -->/g, "") };
};

/** Posts the page's form that contains `marker`, the way a browser without JavaScript would. */
async function submitForm(path: string, marker: string, fields: Record<string, string>, cookie: string) {
  const html = (await getHtml(path, cookie)).html;
  const form = [...html.matchAll(/<form[^>]*>([\s\S]*?)<\/form>/g)].map((m) => m[1]).find((f) => f.includes(marker));
  if (!form) return { status: 0, text: "FORM NOT FOUND" };
  const fd = new FormData();
  for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    const name = /name="([^"]+)"/.exec(m[0])?.[1];
    const value = /value="([^"]*)"/.exec(m[0])?.[1] ?? "";
    if (name) fd.append(name, value.replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  }
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const res = await fetch(BASE + path, { method: "POST", body: fd, headers: { cookie, origin: BASE }, redirect: "manual" });
  return { status: res.status, text: await res.text() };
}

async function main() {
  // ── PWA and brand assets ──
  const manifest = await fetch(`${BASE}/manifest.webmanifest`);
  const m = (await manifest.json().catch(() => ({}))) as { name?: string; display?: string; icons?: { src: string; purpose?: string }[] };
  check("Manifest is served with name, standalone display and icons", manifest.ok && m.name === "Tekzow StemHub" && m.display === "standalone" && (m.icons?.length ?? 0) >= 3, m);
  check("Manifest includes a maskable icon", !!m.icons?.some((i) => i.purpose === "maskable"), m.icons);
  for (const icon of m.icons ?? []) {
    const r = await fetch(BASE + icon.src);
    check(`Icon ${icon.src} loads as PNG`, r.ok && (r.headers.get("content-type") ?? "").includes("image/png"), r.status);
  }
  const sw = await fetch(`${BASE}/sw.js`);
  const swText = await sw.text();
  check("Service worker is served as JavaScript and never cached", sw.ok && (sw.headers.get("content-type") ?? "").includes("javascript") && (sw.headers.get("cache-control") ?? "").includes("no-store"), Object.fromEntries(sw.headers));
  check("Service worker does not cache pages (navigations go to the network)", swText.includes('request.mode === "navigate"') && swText.includes("fetch(request).catch"));
  const offline = await fetch(`${BASE}/offline.html`);
  check("Offline page is available", offline.ok && (await offline.text()).includes("You're offline"));
  for (const p of ["/brand/logo.png", "/brand/logo-white.png", "/icon.png", "/apple-icon.png"]) {
    const r = await fetch(BASE + p);
    check(`${p} loads`, r.ok, r.status);
  }
  const loginHtml = await (await fetch(`${BASE}/login`)).text();
  check("Login page links the manifest, theme colour and new logo", loginHtml.includes('rel="manifest"') && loginHtml.includes('name="theme-color"') && loginHtml.includes("logo") && loginHtml.includes("Tekzow StemHub"));

  // ── Trainer remarks ──
  const stamp = Date.now().toString().slice(-6);
  const rrn = await prisma.branch.findFirstOrThrow({ where: { branchCode: "RRN" } });
  const other = await prisma.branch.findFirstOrThrow({ where: { NOT: { id: rrn.id } } });
  const hash = await bcrypt.hash(`E2E-${stamp}-unused`, 4);
  const mk = (name: string, role: "BRANCH_ADMIN" | "ACCOUNTANT" | "INSTRUCTOR", branchId: string) =>
    prisma.user.create({ data: { fullName: `E2E ${name}`, email: `e2e.${name.toLowerCase().replace(/\s+/g, ".")}.${stamp}@example.com`, passwordHash: hash, branchRoles: { create: { branchId, role } } } });
  const adminA = await mk("Remark Admin", "BRANCH_ADMIN", rrn.id);
  const adminB = await mk("Other Admin", "BRANCH_ADMIN", other.id);
  const accountant = await mk("Remark Accountant", "ACCOUNTANT", rrn.id);
  const trainerUser = await mk("Remark Trainer", "INSTRUCTOR", rrn.id);
  const trainer = await prisma.instructor.create({ data: { userId: trainerUser.id, branchId: rrn.id, employeeCode: `E2E${stamp}` } });

  const cA = await cookieFor(adminA.id), cB = await cookieFor(adminB.id), cAcc = await cookieFor(accountant.id), cT = await cookieFor(trainerUser.id);
  const secret = `E2E secret remark ${stamp}: late to two classes`;
  const staffPath = `/admin/staff?q=${encodeURIComponent("E2E Remark Trainer")}`;

  const before = await getHtml(staffPath, cA);
  check("Branch admin sees the Trainer remarks section for the trainer", before.html.includes("Trainer remarks") && before.html.includes("admins only"), before.status);

  const empty = await submitForm(staffPath, 'name="remark"', { category: "GENERAL", remark: "   " }, cA);
  check("Blank remark is refused", empty.text.includes("Remark is required"), empty.status);
  const badCat = await submitForm(staffPath, 'name="remark"', { category: "SECRET", remark: "x" }, cA);
  check("Unknown category is refused", badCat.text.includes("Choose a category"), badCat.status);
  check("Nothing saved for invalid input", (await prisma.instructorRemark.count({ where: { instructorId: trainer.id } })) === 0);

  const added = await submitForm(staffPath, 'name="remark"', { category: "CONCERN", remark: secret }, cA);
  const row = await prisma.instructorRemark.findFirst({ where: { instructorId: trainer.id } });
  check("Branch admin can add a remark", !!row && row.remark === secret && row.category === "CONCERN" && row.authorId === adminA.id && row.branchId === rrn.id, { status: added.status, row });
  check("Adding a remark is audited", !!row && !!(await prisma.auditLog.findFirst({ where: { entityType: "instructor_remark", entityId: row.id, action: "CREATE", userId: adminA.id } })));

  const after = await getHtml(staffPath, cA);
  check("Remark shows on the admin staff page with its concern badge", after.html.includes(secret) && after.html.includes("1 concern"), after.status);

  const otherAdmin = await getHtml(`/admin/staff?q=${encodeURIComponent("E2E")}`, cB);
  check("Admin of another branch does not see the remark", otherAdmin.status === 200 && !otherAdmin.html.includes(secret), otherAdmin.status);
  const acc = await getHtml(staffPath, cAcc);
  check("Accountant does not see the remark", !acc.html.includes(secret), acc.status);

  let leaked = false;
  for (const p of ["/instructor/dashboard", "/instructor/batches", "/instructor/students", "/instructor/timetable", "/instructor/notifications", "/account", "/admin/staff", "/api/notifications"]) {
    const r = await getHtml(p, cT);
    if (r.html.includes(secret) || r.html.includes("E2E secret remark")) { leaked = true; check(`Trainer cannot see remark on ${p}`, false, r.status); }
  }
  check("Trainer cannot see the remark anywhere in their portal", !leaked);

  // A second admin at the same branch can read but not delete someone else's remark.
  const adminA2 = await mk("Remark Admin Two", "BRANCH_ADMIN", rrn.id);
  const cA2 = await cookieFor(adminA2.id);
  const peer = await getHtml(staffPath, cA2);
  check("Another admin of the same branch can read the remark", peer.html.includes(secret));
  const peerForms = [...peer.html.matchAll(/<form[^>]*>([\s\S]*?)<\/form>/g)].map((x) => x[1]).filter((f) => f.includes(">Delete<"));
  check("…but gets no Delete button for it", peerForms.length === 0, peerForms.length);

  const del = await submitForm(staffPath, ">Delete<", {}, cA);
  const gone = row ? await prisma.instructorRemark.findUnique({ where: { id: row.id } }) : null;
  check("Author can delete the remark", !gone, del.status);
  const delAudit = row ? await prisma.auditLog.findFirst({ where: { entityType: "instructor_remark", entityId: row.id, action: "DELETE" } }) : null;
  check("Deletion is audited and keeps the remark text", JSON.stringify(delAudit?.oldValues ?? {}).includes(secret), delAudit);

  await prisma.$disconnect();
  console.log(failures === 0 ? "\nAll checks passed" : `\n${failures} check(s) FAILED`);
  process.exit(failures ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
