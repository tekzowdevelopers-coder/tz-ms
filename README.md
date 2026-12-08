# Tekzow STEMHub – Management Platform

Multi-branch management platform for Tekzow STEMHub (SRS v1.1).
Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · PostgreSQL · Prisma 6.

## Status

**Phase 1 – Foundation (done)**

- Full database schema for all SRS modules (`prisma/schema.prisma`)
- Migrations:
  - `0001_init`: tables, enums, indexes, foreign keys (generated from the schema)
  - `0002_business_rules`: CHECK constraints, immutable receipts, allocation-limit and instalment-total triggers, branch/course consistency triggers, `enrolment_progress` view
- Seed: organization, Head Office / RR Nagar / Hosur, grade groups, Robotics 6- and 12-month packages with instalment rules, sample prices, expense categories, demo users
- Sign-in with email and password (signed httpOnly session cookie)
- Role and branch permissions (`lib/permissions`): Super Admin works across the whole organization; every other role is limited to its own branches
- Admin, Instructor and Parent portals; branch management with an audit log; `GET/POST /api/branches`

**Phase 2 – Enquiries and admissions (done)**

- Enquiries: register, edit, assign to staff, filter (open / follow-ups due / closed), search by name, phone or ENQ number
- Possible duplicates (an open enquiry with the same phone) are flagged; siblings can be saved after confirming
- Timeline of calls, WhatsApp messages, visits and notes; follow-up dates; manual status changes
- Demo classes: schedule or reschedule with an instructor, record the outcome (interested / follow up / not interested / cancelled), which updates the enquiry's status
- Conversion: one transaction creates the student (code `RRN-2026-0001`) and links the parent; it offers to link an existing student or parent with the same phone instead of creating duplicates
- Student profiles: edit details and status; link several parents or guardians, choose the primary contact and who can see fees
- WhatsApp click-to-chat buttons with prefilled follow-up and demo-reminder messages
- Dashboard and enquiry page show follow-ups due, demos today and demo conversion (converted ÷ leads with a completed demo)
- API: `/api/leads`, `/api/leads/:id`, `/api/leads/:id/convert`, `/api/demos`, `/api/demos/:id/outcome`, `/api/students`, `/api/students/:id`, `/api/students/:id/parents`

**Phase 3 – Courses and billing (done)**

- Course catalogue and packages (Super Admin); grade-group price history with future-dated prices that can be withdrawn
- Enrolments priced by start date, with a discount (reason required), equal or custom instalments, and a live fee preview
- Payments: automatic or manual allocation to instalments, receipt numbers, PDF receipts, refunds, instalment waivers and due-date changes, all audited
- Database guards: no over-allocation, refunds limited to the amount paid, payments can't be deleted or have their amount changed

**Phase 4 – Academics and instructor portal (done)**

- Batches with weekly schedule, capacity, instructor and back-dated joining; class generation, rescheduling and cancellation with reasons
- Attendance (every student must be marked; changing a saved mark needs a reason) and class reports
- Week timetable, attendance-to-mark list, and progress (completed classes attended ÷ package sessions)
- Instructor portal: dashboard, my batches, timetable, students, marking attendance and writing class reports

**Phase 5 – Parent portal (done)**

- Branch admins create a parent login from the student page (temporary password, must be changed at first sign-in)
- Parents see only their own children: progress, class history and reports, timetable, and fees and receipts (if allowed to see fees)

**Phase 6 – Communication and finance (done)**

- In-app notifications with a bell and inbox for every portal: payment received, new class report, expense approvals, and daily reminders
- Daily reminders (Vercel Cron, `/api/cron/reminders`, protected by `CRON_SECRET`): fees due in 3 days, overdue fees (weekly), unmarked attendance, follow-ups due, demos tomorrow. Safe to run more than once a day: each reminder is sent once
- Expenses: accountants record, branch admins approve or reject; admins can void an approved expense with a reason
- Finance reports: received, refunds, revenue, expenses, net, outstanding and overdue per branch; by category and payment method; admissions; six-month trend. Excel download
- Dashboard with live KPIs, revenue trend, today's classes and attendance still to mark

**Phase 7 – Production readiness (done)**

- `/account`: profile and password change. Temporary passwords force a change before anything else
- Sign-in lockout: 5 wrong passwords lock the account for 15 minutes (a branch admin's password reset also unlocks it)
- Sessions are tied to the password: changing or resetting it signs out every other device
- Audit log page (`/admin/audit`) with filters and before/after values; sign-ins, lockouts and password changes are logged
- Security headers (clickjacking, MIME sniffing, HSTS, referrer, permissions)
- Excel exports: finance workbook (Reports page) and student register (Students page)
- Deployment and backup guides: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), [docs/BACKUP.md](docs/BACKUP.md)

## Setup

1. Install dependencies:

   ```powershell
   npm install
   ```

2. Configure `.env` (copy it from `.env.example`). Set `DATABASE_URL` and `DIRECT_URL` to your PostgreSQL database (local, Neon or Supabase). `AUTH_SECRET` must be a random string of at least 32 characters.

3. Create the database schema and load the seed data:

   ```powershell
   npx prisma migrate deploy
   ```

   ```powershell
   npm run db:seed
   ```

4. Start the development server:

   ```powershell
   npm run dev
   ```

### Demo logins (seed data)

All demo users share the password set in `SEED_PASSWORD`, or `ChangeMe@123` if it isn't set. Remove or change these users before going to production.

| Email                          | Role                           |
| ------------------------------ | ------------------------------ |
| `superadmin@stemhub.local`     | Super Admin                    |
| `rrnagar.admin@stemhub.local`  | Branch Admin – RR Nagar        |
| `hosur.admin@stemhub.local`    | Branch Admin – Hosur           |
| `accounts@stemhub.local`       | Accountant – RR Nagar and Hosur |
| `instructor.rrn@stemhub.local` | Instructor – RR Nagar          |
| `parent@stemhub.local`         | Parent                         |

The seeded course prices are **placeholders**. Replace them with your real fees.

### Checking the database rules

```powershell
npx tsx --env-file=.env prisma/verify-rules.ts
```

Runs 13 billing, branch and attendance scenarios against the live database. Each runs in a rolled-back transaction, so no data is left behind.

### End-to-end checks

With the app built and running on port 3123 (`npm run build`, then `npm start -- -p 3123`), run each phase's script, for example:

```powershell
npx tsx --env-file=.env scripts/e2e-phase7.ts
```

| Script | What it checks |
| --- | --- |
| `e2e-phase2.ts` | Enquiries, duplicates, demos, conversion, siblings, branch isolation |
| `e2e-phase3.ts` | Pricing history, instalments, payments, concurrency, refunds, waivers, receipts |
| `e2e-phase4.ts` | Batches, sessions, attendance rules, instructor access |
| `e2e-phase5.ts` | Parent logins and parent-portal isolation |
| `e2e-phase6.ts` | Expense approvals, report totals, Excel export, notifications, cron |
| `e2e-phase7.ts` | Lockout, forced password change, session invalidation, audit log, headers |

**They create real records whose names start with "E2E"**, so run them against a development database, never production.

## Design notes and changes from the SRS

- **Status columns** that the SRS defines as `VARCHAR` with a `CHECK` list are PostgreSQL enums here, which enforce the same rule. `lead_status`, `app_role` and the other enums from the SRS keep their names.
- **`users.password_hash`** was added for the built-in sign-in. If you move to Supabase Auth later, set `auth_provider_id` and leave `password_hash` empty.
- **Branch consistency:** composite foreign keys require that an enrolment's student and a payment's enrolment belong to the same branch. Triggers check that each batch member and attendance row matches its batch's branch and course.
- **Instalment totals:** a deferred trigger checks the sum at commit time. Create or replace all of an enrolment's instalments in one transaction.
- **Times** are entered and shown in IST (Asia/Kolkata) and stored as UTC, so the app behaves the same on Vercel's UTC servers.
- **Numbering:** enquiry and student numbers come from the `number_sequences` table, incremented atomically so two admins never get the same number.
- **Transactions** use a 20-second limit (`lib/database/prisma.ts`) because each query to the current database takes about 300 ms from India.
- **Session reads** sit behind `<Suspense>` because Next 16 Cache Components is enabled. `proxy.ts` (Next 16's replacement for `middleware.ts`) only does a fast cookie check. Each page and API route enforces roles and branches on the server through `lib/permissions`.
