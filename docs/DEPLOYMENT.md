# Deploying STEMHub to Vercel

## 1. Database

Use a managed PostgreSQL 15+ database in an Indian region (for example Neon `aws-ap-south-1` or Supabase Mumbai) so queries stay fast.

- `DATABASE_URL`: the **pooled** connection string (PgBouncer / Neon pooler), with `?pgbouncer=true&connection_limit=1` for serverless.
- `DIRECT_URL`: the **direct** connection string. Migrations use it.

Apply the schema once, from your computer, before the first deploy:

```powershell
npx prisma migrate deploy
```

Seed only the reference data you need. `npm run db:seed` also creates demo users with a shared password: **delete or deactivate them before going live**, or don't seed production at all and create the organisation, branches and the first Super Admin by hand.

## 2. Environment variables (Vercel → Project → Settings → Environment Variables)

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Pooled connection string |
| `DIRECT_URL` | Direct connection string |
| `AUTH_SECRET` | 32+ random characters. Changing it signs everyone out |
| `CRON_SECRET` | 16+ random characters. Vercel sends it to the reminders cron |
| `NEXT_PUBLIC_APP_URL` | `https://your-domain` |

Generate secrets with:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## 3. Deploy

1. Push the repository to GitHub and import it in Vercel (framework: Next.js; build command `npm run build`; install `npm install`).
2. Set the region of Functions to **Mumbai (bom1)**, close to the database.
3. Deploy. `vercel.json` registers the daily reminders cron at 02:30 UTC (08:00 IST).

## 4. After the first deploy

- Sign in as the Super Admin and change the password (Account page).
- Check real course prices under **Courses & pricing** (the seed prices are placeholders).
- Create staff logins under **Staff & logins**; each gets a temporary password that must be changed at first sign-in.
- Open `/api/cron/reminders` without a header: it must answer **401**. Vercel's cron log should show 200 each morning.

## 5. Releasing schema changes

1. Add a migration folder under `prisma/migrations/` and test it on a copy of the database.
2. Take a backup (see [BACKUP.md](BACKUP.md)).
3. Run `npx prisma migrate deploy` against production, then deploy the code.

Never edit or delete rows in `audit_logs`, `payments`, `receipts` or `payment_refunds` by hand; database triggers protect them.

## Security checklist

- [ ] Demo users removed or deactivated; `SEED_PASSWORD` not set in production
- [ ] `AUTH_SECRET` and `CRON_SECRET` are unique to production
- [ ] Database not publicly reachable without SSL; strong password; IP allow-list if your provider supports it
- [ ] Daily backups switched on and a restore tested
- [ ] Only the owners have Super Admin; everyone else has branch roles
