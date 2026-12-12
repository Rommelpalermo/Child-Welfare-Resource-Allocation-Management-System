# Bahay Pag-asa — Child Welfare & Resource Allocation Management System

Next.js (App Router, JavaScript) app backed by Supabase (PostgreSQL), deployable on Vercel.
The original PHP/MySQL files (`admin/`, `staff/`, `includes/`, `config/`, `database/`) are kept for reference only and are not used by the app.

## Setup

1. Create a project in Supabase, open **SQL Editor**, and run [supabase/schema.sql](supabase/schema.sql).
   For an existing project upgrading to archive support, run [supabase/migration_archive.sql](supabase/migration_archive.sql) in the SQL Editor before deploying the updated app. The migration adds the `is_archived` columns queried by the dashboards and record lists.
2. Copy `.env.example` to `.env.local` and fill in:
   - `SUPABASE_URL` — Project Settings → API → Project URL
   - `SUPABASE_SERVICE_ROLE_KEY` — Project Settings → API → `service_role` key (server-only, never expose it)
   - `SESSION_SECRET` — any long random string
3. `npm install`, then `npm run dev` and open http://localhost:3000.
4. The seeded accounts start inactive and have no login email. In the Supabase SQL Editor, assign a real individual email address to the administrator and activate that account:

   ```sql
   update users set email = 'admin@example.com', status = 'active' where username = 'admin';
   ```

   Replace the example with the administrator's actual email address. Sign in with that email and the initial password `password`, then change the password in Account Management before exposing the app publicly. Assign an individual email and a new password to the seeded staff account before activating it, or create a separate account for each staff member. Never use the example address for a real deployment.

## Individual accounts and accountability

1. Sign in as an administrator and open **Account Management**.
2. Add a separate account for each person, entering their actual full name, a unique email address, their role, and a private password. Email addresses are used for login and are case-insensitive. Do not share accounts.
3. Keep the existing generic accounts and their history. Once individual accounts have been verified, edit any unused generic account and set its status to **inactive**. Do not rename or reuse a shared account for a person: that would make its historical activity appear to belong to them.
4. The administrator can select the person who received a donation; staff donations are assigned to the signed-in staff user. The **Audit Trail** identifies the signed-in user and includes the donation or distribution ID for new and updated records. These can be different people.

Accounts cannot be deleted through the application; deactivate them instead to retain their history. Deactivation invalidates existing sessions on their next request. Names shown in historical records reflect the current account name, so changing a name also changes how past activity is displayed. Existing activity from a shared account cannot be reliably attributed to a specific individual. Audit logging is not an immutable or transactional audit system.

## Migrating an existing database to email login

1. **Before deploying this version**, use the existing Account Management screen to assign a valid, unique email to every active account, including at least one active administrator. Resolve duplicates regardless of capitalization. Deactivate accounts that should no longer have access; preserve their history rather than reusing them. Keep the existing administrator password available for verification.
2. Back up the database, then run [supabase/migration_email_login.sql](supabase/migration_email_login.sql) once in the Supabase SQL Editor. It normalizes email addresses and stops without applying changes if active accounts are missing emails, there is no active administrator, an email is invalid, or addresses are duplicated. Fix the data and retry if it reports an error. Inactive accounts may have no email, but must be given one before they can be activated.
3. Deploy the application. Sign in using the administrator's email and existing password; usernames no longer work for sign-in. Test an individual staff account as well. If the migration succeeds but deployment fails, the previous version can still use usernames until the new version is deployed.

Existing account IDs, usernames, passwords, and activity history are retained. Email addresses identify accounts for sign-in; the application does not send verification emails or verify ownership of an address.

## Deploy to Vercel

Add the same three environment variables in Vercel (Project → Settings → Environment Variables), then run `npx vercel --prod` or push to the connected Git repository.
For an existing deployment, run the archive migration in Supabase before deploying the new version. If the deployment already shows a server error, apply the migration now; it is safe to run more than once.
