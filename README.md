# PULSE – Seaside Schools Parents Leaderboard & Communications

Educational platform connecting schools and families through positive habit recognition, weighted Impact Scores (80% student / 20% parent), fair multi-child balancing, and multi-channel communication.

## Quick start (frontend demo – mock data)

```bash
npm install
npm run dev
```

Open http://localhost:3000 and use **Instant Demo Access** on the login page.

## Real backend (JSON store → ready for Postgres later)

```bash
npm install
npm run server:seed   # creates server/data/pulse-db.json
npm run server        # API on http://localhost:3001
```

In another terminal:

```bash
cp .env.example .env
# VITE_API_URL=http://localhost:3001
npm run dev
```

With the Vite proxy, local requests to `/api` are forwarded to port 3001.

### API surface

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/health` | no | Health + seed status |
| POST | `/api/auth/login` | no | `{ email, password }` |
| POST | `/api/auth/demo` | no | `{ userId }`. Disabled when `NODE_ENV=production` unless `ALLOW_DEMO_LOGIN=true` |
| GET | `/api/auth/me` | yes | Current user |
| POST | `/api/auth/logout` | yes | Revoke session |
| POST | `/api/auth/change-password` | yes | `{ currentPassword, newPassword }` (10+ characters) |
| GET | `/api/pulse/bootstrap` | yes | Everything the signed-in person may see, already scoped on the server |
| POST | `/api/pulse/action` | yes | `{ action, args }`. The single write path |

`/bootstrap` is built per user. A parent receives only their own family; other families' children, parents and ranks are never sent to the browser. The public leaderboard contains only the top families, anonymised, and the admin-only fields (review flags, override history, accounts) are removed for everyone else.

`/action` runs one named action against the rules in `shared/engine.ts` and returns `{ ok, message, data?, credentials?, state }`. Permissions are enforced there, not in the UI. Actions: `awardPoints`, `batchAwardPoints`, `submitCorrection`, `resolveCorrection`, `overridePoints`, `reviewFlag`, `sendMessage`, `replyToMessage`, `markRead`, `acknowledgeMessage`, `updateWeights`, `updateSettings`, `startTerm`, `archiveTerm`, `logView`, `addStudent`, `updateStudent`, `setStudentActive`, `addFamily`, `updateFamily`, `addParent`, `linkParent`, `addTeacher`, `assignTeacher`, `setAccountActive`, `createClass`, `archiveClass`, `importStudents`, `triggerAlert`.

New accounts created by an administrator get a one-time temporary password (returned once in `credentials`) and must choose their own at first sign-in.

The same engine runs in the browser for demo mode, so demo and live behave the same way.

### Tests

```bash
npm test          # rules engine, privacy scoping, messages, reports
npm run lint      # type check
```

Sessions use Bearer tokens (`pulse_api_token_v1` in localStorage).

### Deploy notes

- Frontend: existing Vite static deploy on Vercel still works in mock mode.
- API: run Express on a Node host (Railway, Render, Fly, VPS) or migrate routes to Vercel serverless later.
- Set `PULSE_SESSION_SECRET` in production.
- Point `VITE_API_URL` at the public API origin before building the frontend.

## Demo accounts

| Role | Email | User id |
|------|-------|---------|
| Parent | elena.bennett@seasideschools.edu | user-parent-bennett |
| Student | leo.bennett@student.seasideschools.edu | user-student-leo |
| Teacher | marcus.reed@seasideschools.edu | user-teacher-reed |
| Admin | katherine.shaw@seasideschools.edu | user-admin-shaw |

These accounts are for demo mode (sample data in the browser only). A live server with `NODE_ENV=production` does not allow demo sign-in.


## Persistent database (Postgres / Supabase)

By default the API keeps its data in a JSON file. Free hosts such as Render erase that file on every
restart or redeploy, so **use a database before real families are added**.

Set `DATABASE_URL` in the API host's environment and the API stores everything (accounts, points,
messages, sessions) in a Postgres table named `pulse_state`. Nothing else changes.

Supabase setup (free):
1. Create a project at supabase.com and keep the database password somewhere safe.
2. Click **Connect** and copy the **Session pooler** connection string (the direct connection is
   IPv6-only and will not work from Render's free plan). Put the password into it.
3. In Render, open the API service, **Environment**, and add `DATABASE_URL` with that value.
4. If the log says "self-signed certificate", open Supabase **Database settings, SSL
   configuration**, download the certificate and paste its full text into a Render variable named
   `DATABASE_CA_CERT`. Certificates are always verified; there is no option to skip that check.
5. Redeploy. `/api/health` should now show `"storage":"postgres"`.

On first start with an empty database, the API seeds it (the administrator password comes from
`ADMIN_INITIAL_PASSWORD`). Later starts never overwrite existing data. To start over on purpose, run
the seed with `FORCE_SEED=1`.

## Lost the administrator password

1. On Render, open the API service, then Environment, and add `ADMIN_RESET_PASSWORD` (12+ characters). Optional: `ADMIN_RESET_EMAIL` to pick an admin.
2. Save. Render restarts the service. The log shows `ADMIN RECOVERY: password reset for ...`.
3. Sign in with that password, then choose a new one when asked.
4. Delete `ADMIN_RESET_PASSWORD`. It only applies once, so leaving it does no harm, but it should not stay on the server.

## Accounts, usernames and CSV import

- Admin, Set up from files: students, then parents, then teachers (each has a template to download). Rows are linked as they come in: students to a class and family, parents to a family (by family name or by one child), teachers to their classes.
- Everyone gets an automatic username (`first.last`, with a number added if taken) and a one-time password. The sign-in details are shown once at the end of the import and can be downloaded as a CSV.
- People sign in with username or email. At first sign-in they must choose their own password, and any time later they can use the account menu to change their password or username.
- Admin, People, Accounts has Reset password and Reset username for each person.
- Imports are sent in batches of 50 rows, because every password is hashed on its own.
- `npm run test:accounts` checks all of this end to end.

## Family safety and clearing sample data

- Families named after a surname need a check before parents are linked (People, Families, Review families). Confirm them, or move a child into a different family.
- A surname alone never adds a child to a family that already has parents signed in. Use the Family column to say it on purpose.
- Settings, Clear sample data removes everything except administrators (type CLEAR). Do this once, before the real import.
