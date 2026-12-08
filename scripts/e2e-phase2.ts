/**
 * End-to-end check of the Phase 2 workflow through the HTTP API, as different roles.
 * Needs the app running (BASE_URL, default http://localhost:3123). Creates records tagged "E2E".
 *   npx tsx --env-file=.env scripts/e2e-phase2.ts
 */
import { PrismaClient } from "@prisma/client";
import { SESSION_COOKIE, passwordVersion, signSession } from "../lib/auth/token";

const BASE = process.env.BASE_URL ?? "http://localhost:3123";
const prisma = new PrismaClient();
let failures = 0;
const created = { leads: [] as string[], students: [] as string[] };

async function as(email: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const cookie = `${SESSION_COOKIE}=${await signSession({ userId: user.id, pwv: await passwordVersion((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash) })}`;
  return async (method: string, path: string, body?: unknown) => {
    const res = await fetch(BASE + path, {
      method,
      headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };
}

function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n      ${String(JSON.stringify(detail)).slice(0, 400)}`}`);
}

async function main() {
  const rrn = await as("rrnagar.admin@stemhub.local");
  const hsr = await as("hosur.admin@stemhub.local");
  const acc = await as("accounts@stemhub.local");
  const parentUser = await as("parent@stemhub.local");
  const branches = Object.fromEntries((await prisma.branch.findMany()).map((b) => [b.branchCode, b.id]));
  const instructor = await prisma.user.findUniqueOrThrow({ where: { email: "instructor.rrn@stemhub.local" } });
  const phone = `9${String(Date.now()).slice(-9)}`;

  // ── Enquiries ──
  const lead1 = await rrn("POST", "/api/leads", { branchId: branches.RRN, studentName: "E2E Aarav", parentName: "E2E Priya", parentPhone: phone, source: "Walk-in" });
  check("Create enquiry", lead1.status === 201 && /^ENQ-RRN-\d{5}$/.test(lead1.json.data?.leadNumber), lead1);
  created.leads.push(lead1.json.data?.id);

  const dupe = await rrn("POST", "/api/leads", { branchId: branches.RRN, studentName: "E2E Diya", parentName: "E2E Priya", parentPhone: phone });
  check("Same phone is flagged as possible duplicate", dupe.status === 409 && dupe.json.details?.kind === "duplicate-leads", dupe);

  const lead2 = await rrn("POST", "/api/leads", { branchId: branches.RRN, studentName: "E2E Diya", parentName: "E2E Priya", parentPhone: phone, allowDuplicate: true });
  check("Sibling enquiry saved when confirmed", lead2.status === 201, lead2);
  created.leads.push(lead2.json.data?.id);

  const badPhone = await rrn("POST", "/api/leads", { branchId: branches.RRN, studentName: "E2E X", parentName: "E2E Y", parentPhone: "12" });
  check("Invalid phone rejected with a field error", badPhone.status === 422 && Boolean(badPhone.json.fieldErrors?.parentPhone), badPhone);

  const otherBranch = await rrn("POST", "/api/leads", { branchId: branches.HSR, studentName: "E2E X", parentName: "E2E Y", parentPhone: "9876543210" });
  check("RR Nagar admin cannot create a Hosur enquiry", otherBranch.status === 403, otherBranch);

  const hsrView = await hsr("GET", `/api/leads/${lead1.json.data.id}`);
  check("Hosur admin cannot open an RR Nagar enquiry", hsrView.status === 403, hsrView);

  const hsrList = await hsr("GET", `/api/leads?view=all&q=E2E`);
  check("Hosur admin's list excludes RR Nagar enquiries", hsrList.status === 200 && hsrList.json.data.total === 0, hsrList.json.data?.total);

  const hsrFiltered = await hsr("GET", `/api/leads?view=all&branchId=${branches.RRN}`);
  check("Passing another branch's ID does not widen access", hsrFiltered.json.data?.total === 0, hsrFiltered.json.data?.total);

  const accLeads = await acc("GET", "/api/leads");
  check("Accountant cannot manage enquiries", accLeads.status === 403, accLeads);
  const parentLeads = await parentUser("GET", "/api/leads");
  check("Parent cannot see enquiries", parentLeads.status === 403, parentLeads);

  const badId = await rrn("GET", "/api/leads/not-a-uuid");
  check("Malformed ID returns 404", badId.status === 404, badId);

  // ── Demo ──
  const demo = await rrn("POST", "/api/demos", { leadId: lead1.json.data.id, scheduledAt: "2026-12-10T16:30", instructorId: instructor.id });
  check("Schedule demo with RR Nagar instructor", demo.status === 201, demo);
  let l1 = await rrn("GET", `/api/leads/${lead1.json.data.id}`);
  check("Lead moves to DEMO_SCHEDULED", l1.json.data?.status === "DEMO_SCHEDULED", l1.json.data?.status);
  check("Demo time stored as IST (10:00 UTC)", l1.json.data?.demoSessions?.[0]?.scheduledAt === "2026-12-10T11:00:00.000Z", l1.json.data?.demoSessions?.[0]?.scheduledAt);

  const noOutcome = await rrn("POST", `/api/demos/${demo.json.data.id}/outcome`, { status: "COMPLETED" });
  check("Completed demo requires an outcome", noOutcome.status === 422 && Boolean(noOutcome.json.fieldErrors?.outcome), noOutcome);

  const outcome = await rrn("POST", `/api/demos/${demo.json.data.id}/outcome`, { status: "COMPLETED", outcome: "INTERESTED", feedback: "Built a line follower" });
  l1 = await rrn("GET", `/api/leads/${lead1.json.data.id}`);
  check("Interested outcome moves lead to DEMO_COMPLETED", outcome.status === 200 && l1.json.data?.status === "DEMO_COMPLETED", { outcome, status: l1.json.data?.status });

  const again = await rrn("POST", `/api/demos/${demo.json.data.id}/outcome`, { status: "CANCELLED" });
  check("Closed demo cannot be changed again", again.status === 409, again);

  // ── Conversion ──
  const conv1 = await rrn("POST", `/api/leads/${lead1.json.data.id}/convert`, {
    studentMode: "NEW", fullName: "E2E Aarav", parentMode: "", parentName: "E2E Priya", parentPhone: phone, relationship: "Mother",
  });
  check("Convert enquiry into a new student", conv1.status === 201, conv1);
  const s1 = conv1.json.data?.studentId;
  created.students.push(s1);

  const conv1b = await rrn("POST", `/api/leads/${lead1.json.data.id}/convert`, {
    studentMode: "NEW", fullName: "E2E Aarav", parentMode: "NEW", parentName: "E2E Priya", parentPhone: phone, relationship: "Mother",
  });
  check("Converting the same enquiry twice is blocked", conv1b.status === 409, conv1b);

  const conv2 = await rrn("POST", `/api/leads/${lead2.json.data.id}/convert`, {
    studentMode: "NEW", fullName: "E2E Diya", parentMode: "", parentName: "E2E Priya", parentPhone: phone, relationship: "Mother",
  });
  const match = conv2.json.details?.items?.[0];
  check("Sibling conversion offers the existing parent", conv2.status === 409 && conv2.json.details?.kind === "parent-matches" && match?.children?.includes("E2E Aarav"), conv2);

  const conv2b = await rrn("POST", `/api/leads/${lead2.json.data.id}/convert`, {
    studentMode: "NEW", fullName: "E2E Diya", parentMode: "EXISTING", existingParentId: match?.id, parentPhone: phone, relationship: "Mother",
  });
  check("Sibling linked to the same parent record", conv2b.status === 201, conv2b);
  created.students.push(conv2b.json.data?.studentId);
  const parentRow = await prisma.parent.findUnique({ where: { id: match?.id }, include: { children: true } });
  check("Parent now has two children", parentRow?.children.length === 2, parentRow?.children.length);

  // ── Student profile & parents ──
  const st = await rrn("GET", `/api/students/${s1}`);
  check("Student code follows RRN-YYYY-NNNN", /^RRN-2026-\d{4}$/.test(st.json.data?.studentCode), st.json.data?.studentCode);
  check("First parent is primary", st.json.data?.parents?.[0]?.isPrimary === true, st.json.data?.parents);

  const father = await rrn("POST", `/api/students/${s1}/parents`, {
    parentMode: "NEW", parentName: "E2E Rahul", parentPhone: `8${phone.slice(1)}`, relationship: "Father", isPrimary: true, canViewFinance: false,
  });
  const parents = father.json.data as { isPrimary: boolean; canViewFinance: boolean; parent: { parentName: string } }[] | undefined;
  const primary = parents?.filter((p) => p.isPrimary) ?? [];
  check("Second guardian linked and made the only primary", father.status === 201 && primary.length === 1 && primary[0].parent.parentName === "E2E Rahul", father);
  check("Finance visibility saved per guardian", parents?.find((p) => p.parent.parentName === "E2E Rahul")?.canViewFinance === false, parents);

  const accView = await acc("GET", `/api/students/${s1}`);
  check("Accountant can view the student", accView.status === 200, accView.status);
  const accEdit = await acc("PUT", `/api/students/${s1}`, { fullName: "Hacked", status: "ACTIVE" });
  check("Accountant cannot edit the student", accEdit.status === 403, accEdit);
  const hsrStudent = await hsr("GET", `/api/students/${s1}`);
  check("Hosur admin cannot view an RR Nagar student", hsrStudent.status === 403, hsrStudent.status);

  // A Hosur admin who knows the parent ID must not be able to attach that parent elsewhere.
  const hsrLead = await hsr("POST", "/api/leads", { branchId: branches.HSR, studentName: "E2E Hosur kid", parentName: "Someone", parentPhone: "9000011111" });
  created.leads.push(hsrLead.json.data?.id);
  const steal = await hsr("POST", `/api/leads/${hsrLead.json.data?.id}/convert`, {
    studentMode: "NEW", fullName: "E2E Hosur kid", parentMode: "EXISTING", existingParentId: match?.id, parentPhone: "9000011111", relationship: "Mother",
  });
  check("Cannot link another branch's parent by guessing its ID", steal.status === 422, steal);

  // ── Concurrency: two admins convert the same enquiry at once ──
  const lead3 = await rrn("POST", "/api/leads", { branchId: branches.RRN, studentName: "E2E Kavin", parentName: "E2E Meena", parentPhone: `7${phone.slice(1)}` });
  created.leads.push(lead3.json.data?.id);
  const body = { studentMode: "NEW", fullName: "E2E Kavin", parentMode: "NEW", parentName: "E2E Meena", parentPhone: `7${phone.slice(1)}`, relationship: "Mother" };
  const [a, b] = await Promise.all([rrn("POST", `/api/leads/${lead3.json.data.id}/convert`, body), rrn("POST", `/api/leads/${lead3.json.data.id}/convert`, body)]);
  const statuses = [a.status, b.status].sort();
  check("Simultaneous conversions: exactly one succeeds", statuses[0] === 201 && statuses[1] === 409, statuses);
  for (const r of [a, b]) if (r.json.data?.studentId) created.students.push(r.json.data.studentId);
  const kavins = await prisma.student.count({ where: { fullName: "E2E Kavin" } });
  check("No duplicate student created", kavins === 1, kavins);

  // ── Follow-ups ──
  const due = await rrn("POST", "/api/leads", { branchId: branches.RRN, studentName: "E2E FollowUp", parentName: "E2E P", parentPhone: `6${phone.slice(1)}`, nextFollowUpAt: "2026-01-01T10:00" });
  created.leads.push(due.json.data?.id);
  const followups = await rrn("GET", "/api/leads?view=followups&q=E2E FollowUp");
  check("Overdue follow-up appears in Follow-ups due", followups.json.data?.total === 1, followups.json.data?.total);

  console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
  console.log("CREATED", JSON.stringify(created));
  process.exitCode = failures ? 1 : 0;
}

main().finally(() => prisma.$disconnect());
