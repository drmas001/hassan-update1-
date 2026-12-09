# ICU Endorsement

Web app for ICU patient handover: admissions, vitals, medications, lab results,
procedures, progress notes, discharges and reports.

- **Frontend:** React + Vite + Tailwind, hosted on Netlify
- **Database:** Neon Postgres, reached from the browser through the Neon Data API
- **Sign-in:** Neon Auth (employee code + password)

> **Before entering real patient data:** get approval from the hospital for
> where the data is hosted (the database is in Frankfurt, EU). Until then, use
> test data only.

## How access is controlled

Nothing in the browser is trusted. Every request carries the signed-in user's
token, and Postgres row level security decides what that user may do.

| | Doctor | Nurse | Admin |
|---|---|---|---|
| View patients and records | yes | yes | yes |
| Record vitals, lab results, notes | yes | yes | yes |
| Change patient condition | yes | yes | yes |
| Admit / discharge, prescribe, procedures | yes | no | yes |
| Manage staff, read the audit log | no | no | yes |

- Someone who is not signed in can read nothing.
- A signed-in account without an active staff profile can read nothing.
- Vitals, lab results and discharges cannot be edited or deleted after saving.
  Notes can be edited only by their author. Nothing clinical can be deleted.
- Every insert and update on clinical tables is written to `audit_log`
  (who, when, before, after).
- Staff are deactivated, never deleted, so their name stays on their entries.

## First-time setup

1. Open `/setup` on the deployed site.
2. Enter the one-time setup code, your employee code, name and a password.
3. You become the first Admin. Add staff under **Employee Management**; each
   gets a temporary password and must choose their own at first sign-in.

The setup page stops working once the first Admin exists.

## Development

```bash
npm install
npm run dev        # http://localhost:5173
npm run typecheck
npm run test:db    # security tests against an in-memory Postgres
npm run build
```

`npm run dev` talks to the same Neon database as production. To use another
one, set `VITE_NEON_AUTH_URL` and `VITE_NEON_DATA_API_URL` (see `.env.example`)
and update the rewrite target in `netlify.toml` / `vite.config.ts`.

## Database

The whole schema is one file: `db/migrations/0001_baseline.sql`. Later changes
go in new numbered files next to it.

`db/tests/` runs that file against an in-memory Postgres and checks, role by
role, what each kind of user can and cannot do. Run it after every schema
change. `db/tests/gentypes.mjs` regenerates `src/types/database.ts`:

```bash
node db/tests/gentypes.mjs db/migrations/0001_baseline.sql src/types/database.ts
```

## Known limits

- Lists refresh every 15 seconds (and right after you save); there is no
  instant push between devices.
- The Neon free plan has a monthly compute allowance. A screen left open all
  day keeps the database awake and uses it up faster.
- Patient age is stored as a number, not a date of birth.
- Viewing a record is not audited, only changes are.
