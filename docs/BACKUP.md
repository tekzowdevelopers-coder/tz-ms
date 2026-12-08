# Backups and restore

STEMHub keeps every financial and attendance record in PostgreSQL, so the database is the only thing to back up. Uploaded files (if `FILE_STORAGE_URL` is used) are backed up by the storage provider.

## Automatic backups (recommended)

- **Neon:** point-in-time restore is built in (7 days on the free plan, longer on paid plans). Create a branch from any time in the past and point a test deployment at it to check.
- **Supabase:** daily backups on paid plans; enable Point-in-Time Recovery for finer restores.

Even with provider backups, keep a weekly copy that you control.

## Manual backup with pg_dump

Install the PostgreSQL client tools (version 15 or newer), then use the **direct** connection string:

```powershell
pg_dump --format=custom --no-owner --no-privileges --file "stemhub-$(Get-Date -Format yyyy-MM-dd).dump" "$env:DIRECT_URL"
```

Keep at least 4 weekly and 12 monthly copies, encrypted, somewhere other than the database provider (for example an encrypted cloud drive).

## Restore

Restore into a **new, empty** database first, never straight over production:

```powershell
pg_restore --no-owner --no-privileges --dbname "<new-database-url>" "stemhub-2026-12-09.dump"
```

Then check it:

```powershell
npx tsx --env-file=.env prisma/verify-rules.ts
```

(with `.env` pointing at the restored database). If it looks right, switch `DATABASE_URL` and `DIRECT_URL` in Vercel to the restored database and redeploy.

## Test the restore every quarter

A backup you haven't restored is a guess. Each quarter, restore the latest dump into a scratch database, open the app against it, and check a recent payment, receipt and attendance record.
