// Runs the baseline migration against an in-memory Postgres with a minimal
// stub of the Supabase environment, then exercises RLS and the RPCs per role.
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';

const migrationPath = process.argv[2];
const db = new PGlite();
let pass = 0, fail = 0;

const STUB = `
create role anonymous nologin;
create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create schema neon_auth;
create table neon_auth."user" (id uuid primary key default gen_random_uuid(), name text not null default '', email text not null, role text);
`;

async function as(role, uid, fn) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${role};`);
  try { return await fn(); } finally { await db.exec('reset role;'); }
}
async function ok(name, fn, check) {
  try {
    const r = await fn();
    if (check && !check(r)) { fail++; console.log('FAIL', name, JSON.stringify(r?.rows ?? r)); }
    else { pass++; console.log('ok  ', name); }
    return r;
  } catch (e) { fail++; console.log('FAIL', name, '->', e.message); }
}
async function denied(name, fn, pattern) {
  try {
    const r = await fn();
    fail++; console.log('FAIL', name, '(expected error, got', JSON.stringify(r?.rows ?? r?.affectedRows), ')');
  } catch (e) {
    if (pattern && !pattern.test(e.message)) { fail++; console.log('FAIL', name, 'wrong error:', e.message); }
    else { pass++; console.log('ok  ', name, '-> blocked:', e.message); }
  }
}
const q = (sql, params) => db.query(sql, params);

await db.exec(STUB);
await db.exec(fs.readFileSync(migrationPath, 'utf8'));



// Fresh database: no staff yet.
const u1 = (await q(`insert into neon_auth."user" (email) values ('first@x.local') returning id`)).rows[0].id;
const u2 = (await q(`insert into neon_auth."user" (email) values ('second@x.local') returning id`)).rows[0].id;
await q(`insert into private.app_setup (setup_code_hash, expires_at) values (encode(sha256(convert_to('right-code-right-code','UTF8')),'hex'), now() + interval '1 day')`);
await denied('wrong setup code is refused', () => as('authenticated', u1, () => q(`select public.bootstrap_admin('wrong-code-wrong-code','A100','First Admin')`)), /not valid/);
await ok('no profile was created by the failed attempt', () => q(`select * from public.users`), r => r.rows.length === 0);
await ok('right code makes the caller the first Admin', () => as('authenticated', u1, () => q(`select * from public.bootstrap_admin('right-code-right-code','A100','First Admin')`)), r => r.rows[0].role === 'Admin' && r.rows[0].id === u1);
await ok('auth-service role was set to admin', () => q(`select role from neon_auth."user" where id = $1`, [u1]), r => r.rows[0].role === 'admin');
await denied('the code cannot be used a second time', () => as('authenticated', u2, () => q(`select public.bootstrap_admin('right-code-right-code','B200','Second')`)), /not valid or setup is already complete/);
await ok('second caller has no profile and no admin role', () => q(`select (select count(*) from public.users)::int n, (select role from neon_auth."user" where id = $1) r`, [u2]), r => r.rows[0].n === 1 && r.rows[0].r === null);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
