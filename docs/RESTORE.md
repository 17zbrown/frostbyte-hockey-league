# Database backup and restore

The Supabase project (`bzbuyclwdhmhdzujxeqd`) is on the **Pro plan** (read from the organization on 2026-12-22. This
file said "free plan" until then). There are two copies of the database:

1. **Supabase's own daily backups.** The dashboard lists the last 7 days under Database, Backups. They are physical
   backups, so a restore puts the whole database back as it was, with every grant, role, schedule and Vault secret.
   **This is the first choice.** Deleting the project deletes these backups with it.
2. **The nightly `db-backup` GitHub Action** (`.github/workflows/db-backup.yml`). It takes an encrypted `pg_dump` and
   keeps it as a workflow artifact for 30 days. It is the copy held outside Supabase, for the day the project itself
   is gone or a day older than Supabase keeps is needed.

## One-time setup of the nightly Action

Two repository secrets under Settings, Secrets and variables, Actions:

| Secret | Where to get it |
| --- | --- |
| `DB_PASSWORD` | Supabase dashboard, Project Settings, Database |
| `BACKUP_PASSPHRASE` | A long random string kept in a password manager. If it is lost, the backups cannot be opened. |

Run the workflow once by hand (Actions, "Nightly database backup", Run workflow) and confirm the artifact is not tiny.

## Restoring from Supabase's backup (first choice)

Dashboard, Database, Backups, pick the day, Restore. The project is offline while it runs, so the site, the bot and
the jobs are down for that time. Afterward run `tools/sql/grant-audit.sql`. It must return zero rows.

## Restoring from the nightly dump

1. Download the artifact from the Actions run (`cghl-YYYYMMDD-HHMMSS.sql.gz.enc`).
2. Decrypt and unpack it (export `BACKUP_PASSPHRASE` in the shell first):
   ```bash
   openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in cghl-YYYYMMDD-HHMMSS.sql.gz.enc | gunzip > restore.sql
   ```
3. Read `restore.sql` before applying it. **A restore overwrites data.** Apply it only to a new, empty Supabase
   project, or to one table that is meant to be replaced. Never over production in place.
4. Apply it through the session pooler (copy the exact host from the new project's Connect panel):
   ```bash
   PGPASSWORD='<db password>' psql -h aws-1-us-east-2.pooler.supabase.com -p 5432 -U postgres.<project-ref> -d postgres -f restore.sql
   ```

### TRAP: a project restored from the dump is open until its grants are put back

Found by the 2026-12-22 audit. **This path has never been drilled.**

- The dump is taken with `--no-privileges`, so it carries no GRANT or REVOKE at all.
- A new Supabase project grants `anon` and `authenticated` full rights on every new table and function in `public`
  by default. Postgres also grants EXECUTE on every new function to PUBLIC.
- So after step 4 every table is writable as far as grants go, and every SECURITY DEFINER function the league revoked
  can be called by a signed-out visitor. Row level security is restored and still applies. The function grants are
  the real exposure.

**Do not point the site, the bot or the jobs at a restored project until `tools/sql/grant-audit.sql` returns zero
rows there.**

The durable fix is two changes, then a drill on a throwaway project:

1. In the workflow, drop `--no-privileges` (keep `--no-owner`), so the dump carries the grants.
2. Before applying the dump to a new project, take the defaults away, so nothing is granted beyond what the dump says:
   ```sql
   alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
   alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
   alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, public;
   ```

### After a restore into a new project

- `tools/sql/grant-audit.sql` returns zero rows.
- `cron.job` holds every schedule and each is active (compare with the cron schedule record in `sql/`).
- Vault holds `edge_cron_key` (`sql/2026-10-14-edge-jobs-v406.sql` says how it is made).
- The Edge secrets are set and the five Edge jobs are deployed (CLAUDE.md, Commands).
- `supabase_realtime` holds the tables the bot and the site listen to.
- Auth has the Discord provider and the site's redirect address.
- The site (`CG.SB_URL` and the public key), Netlify's environment and the VM's env file point at the new project.

## Notes

- The workflow fails loudly if the dump comes out under about 10 KB, a sign that the connection or sign-in failed.
- GitHub runners are IPv4 and the direct database host is IPv6 unless the IPv4 add-on is bought, so the backup and
  the restore both use the session pooler host.
- The dump also carries the run history of the scheduled jobs (`cron.job_run_details`, about 71 MB of the 133 MB
  database on 2026-12-22). `--exclude-table-data=cron.job_run_details` in the workflow leaves it out.
- The push token cannot change files under `.github/workflows/`, so workflow edits are pasted in GitHub's editor.
