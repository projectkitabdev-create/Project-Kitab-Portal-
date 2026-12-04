# Backups: how they work and how to restore

The Supabase free plan has no downloadable backups, and it pauses a project after about a week with
no activity. `.github/workflows/backup.yml` covers both, for free:

- Every night at **02:30 IST** it dumps the live database, encrypts the dump, and keeps it for
  **30 days** as a workflow artifact (Actions → Backup → a run → Artifacts).
- The nightly connection counts as activity, so the project never pauses.
- The repository is public, so the dump is encrypted (AES-256, `gpg`) **before** it leaves the
  runner. Without the passphrase the file is useless to anyone who downloads it.

What a backup holds:

- `portal.dump`: the `public`, `app` and `api` schemas, structure and data. This is every member,
  role, task, hour, issue, request, drive, decision, notification and audit entry.
- `auth_storage.dump`: data only, for `auth.users` and `auth.identities` (which Google account is
  which member) and `storage.buckets` / `storage.objects` (photo records).

Member photo **files** live in Supabase Storage, not in the database, so they are not in the dump.
Photos are optional and members can upload them again.

## One-time setup (owner)

1. In Supabase, open the project → **Connect** → **Session pooler**, and copy the connection string.
   Put the database password into it where it says `[YOUR-PASSWORD]`. Use the session pooler
   because GitHub's runners cannot reach the direct (IPv6) address.
2. Make a long passphrase (five or more random words). Save it in your password manager first.
   **If you lose it, every backup is unreadable.**
3. In GitHub, open the repository → **Settings** → **Secrets and variables** → **Actions** → **New
   repository secret**. Add:
   - `SUPABASE_DB_URL`: the connection string from step 1.
   - `BACKUP_PASSPHRASE`: the passphrase from step 2.
   - Optional: `SUPABASE_URL` and `SUPABASE_ANON_KEY` (the website's public values) for an extra
     keep-alive ping.
4. **Actions** → **Backup** → **Run workflow**. After 2–3 minutes the run should be green with one
   artifact.

Never paste either secret into a chat, an issue or a file in the repository.

## Check a backup (do this once a month)

You need the PostgreSQL 17 tools on Windows (`winget install PostgreSQL.PostgreSQL.17` if they are
missing). `gpg` and `tar` already come with Git for Windows; use Git Bash.

1. Download the newest artifact from Actions → Backup and unzip it. You get
   `kitab-backup-<date>.tar.gpg`.
2. Decrypt and unpack it (gpg asks for the passphrase):
   ```bash
   gpg --output kitab-backup.tar --decrypt kitab-backup-*.tar.gpg
   tar -xf kitab-backup.tar
   ```
3. List what is inside, without restoring anything:
   ```bash
   pg_restore --list portal.dump | head -40
   ```
4. Optional full test: restore into a throwaway local database and count members.
   ```bash
   createdb kitab_restore_test
   pg_restore --no-owner --no-privileges -d kitab_restore_test portal.dump
   psql -d kitab_restore_test -c "select count(*) from public.members;"
   dropdb kitab_restore_test
   ```
5. Delete the decrypted files when you are done: they contain real member data.

## Restore after a disaster

Do this only if the live data is lost or damaged. It is the owner's decision, and a restore replaces
what is there.

1. Make a new free Supabase project, or use the existing one if it still works.
2. In the repository, apply the schema the normal way: `npx.cmd supabase link --project-ref <ref>`,
   then `npx.cmd supabase db push`, then run `supabase/seed.sql` once.
3. Restore the sign-in links first, then the portal data:
   ```bash
   pg_restore --data-only --no-owner --disable-triggers -d "<connection string>" auth_storage.dump
   pg_restore --data-only --no-owner --disable-triggers -d "<connection string>" portal.dump
   ```
   `--disable-triggers` is needed because the audit log refuses ordinary rewrites.
4. Re-enable Google sign-in and the exposed `api` schema in the new project's settings (README §7).
   If the project is new, point the website at it and deploy.
5. Sign in and check Home, Members and the audit trail.
