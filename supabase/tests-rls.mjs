// Runs the baseline migration against an in-memory Postgres with a minimal
// stub of the Supabase environment, then exercises RLS and the RPCs per role.
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';

const migrationPath = process.argv[2];
const db = new PGlite();
let pass = 0, fail = 0;

const STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
create publication supabase_realtime;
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
console.log('migration applied\n');

// --- fixtures (as superuser, like the service role would) -------------------
const ids = {};
for (const [k, code, name, role, active] of [
  ['admin', 'A100', 'Admin One', 'Admin', true],
  ['doc', 'D200', 'Doctor One', 'Doctor', true],
  ['doc2', 'D201', 'Doctor Two', 'Doctor', true],
  ['nurse', 'N300', 'Nurse One', 'Nurse', true],
  ['inactive', 'X400', 'Former Staff', 'Doctor', false],
]) {
  const { rows } = await q(`insert into auth.users (email) values ($1) returning id`, [code + '@x.local']);
  ids[k] = rows[0].id;
  await q(`insert into public.users (id, employee_code, name, role, is_active) values ($1,$2,$3,$4,$5)`,
    [ids[k], code, name, role, active]);
}
ids.outsider = (await q(`insert into auth.users (email) values ('o@x.local') returning id`)).rows[0].id;

const TABLES = ['users', 'patients', 'admission_episodes', 'vitals', 'medications', 'lab_results',
  'lab_reference_ranges', 'procedures', 'daily_notes', 'progress_notes', 'discharges', 'notifications', 'audit_log'];

// --- anon: nothing ------------------------------------------------------------
for (const t of TABLES) {
  await denied(`anon cannot read ${t}`, () => as('anon', null, () => q(`select * from public.${t}`)), /permission denied/);
}
await denied('anon cannot call admit_patient', () => as('anon', null, () =>
  q(`select public.admit_patient('M1','P',30,'Male','dx','B1','h','e')`)), /permission denied/);
await denied('anon cannot call setup_is_open', () => as('anon', null, () => q(`select public.setup_is_open('x')`)), /permission denied/);
await ok('anon can ask setup_needed (false: staff exist)', () => as('anon', null, () => q(`select public.setup_needed() v`)), r => r.rows[0].v === false);

// --- signed-in but no staff profile: sees nothing, writes nothing -------------
await ok('outsider sees 0 staff', () => as('authenticated', ids.outsider, () => q(`select * from public.users`)), r => r.rows.length === 0);
await denied('outsider cannot admit', () => as('authenticated', ids.outsider, () =>
  q(`select public.admit_patient('M1','P',30,'Male','dx','B1','h','e')`)), /Only doctors/);
await denied('outsider cannot insert patient', () => as('authenticated', ids.outsider, () =>
  q(`insert into public.patients (mrn,name,age,gender,diagnosis,bed_number,history,examination) values ('M9','P',1,'Male','d','B9','h','e')`)), /row-level security/);

// --- doctor admits --------------------------------------------------------------
const admitted = await ok('doctor admits patient', () => as('authenticated', ids.doc, () =>
  q(`select * from public.admit_patient('MRN-1','Test Patient',55,'Male','Sepsis','ICU-1','hx','exam',null,null,$1)`, [ids.doc])),
  r => r.rows[0].condition === 'Active' && r.rows[0].discharge_status === 'Admitted');
const pid = admitted.rows[0].id;
await denied('same MRN cannot be admitted twice', () => as('authenticated', ids.doc, () =>
  q(`select public.admit_patient('MRN-1','Test Patient',55,'Male','Sepsis','ICU-2','hx','exam')`)), /already admitted/);
await denied('occupied bed is refused', () => as('authenticated', ids.doc, () =>
  q(`select public.admit_patient('MRN-2','Other',40,'Female','DKA','ICU-1','hx','exam')`)), /already occupied/);
await denied('nurse cannot admit', () => as('authenticated', ids.nurse, () =>
  q(`select public.admit_patient('MRN-3','Other',40,'Female','DKA','ICU-3','hx','exam')`)), /Only doctors/);
await ok('PostgREST-style embed hint names exist', () => q(
  `select conname from pg_constraint where conname in ('patients_attending_physician_id_fkey','admission_episodes_attending_physician_id_fkey','medications_prescribed_by_fkey','lab_results_ordered_by_fkey','vitals_recorded_by_fkey','procedures_performer_id_fkey')`),
  r => r.rows.length === 6);

// --- nurse: vitals yes, prescribing no ---------------------------------------
await ok('nurse records vitals (default recorded_by)', () => as('authenticated', ids.nurse, () =>
  q(`insert into public.vitals (patient_id, heart_rate, blood_pressure, temperature, oxygen_saturation, respiratory_rate) values ($1, 135, '90/60', 39.1, 88, 28) returning recorded_by`, [pid])),
  r => r.rows[0].recorded_by === ids.nurse);
await denied('nurse cannot record vitals under another name', () => as('authenticated', ids.nurse, () =>
  q(`insert into public.vitals (patient_id, heart_rate, recorded_by) values ($1, 80, $2)`, [pid, ids.doc])), /row-level security/);
await denied('bad blood pressure text is rejected', () => as('authenticated', ids.nurse, () =>
  q(`insert into public.vitals (patient_id, heart_rate, blood_pressure) values ($1, 80, 'high')`, [pid])), /check constraint/);
await denied('nurse cannot prescribe', () => as('authenticated', ids.nurse, () =>
  q(`insert into public.medications (patient_id,name,dosage,route,frequency) values ($1,'Meropenem','1 g','IV','q8h')`, [pid])), /row-level security/);
await ok('nurse cannot edit vitals (no update right)', async () => {
  try { await as('authenticated', ids.nurse, () => q(`update public.vitals set heart_rate = 70`)); return false; } catch (e) { return /permission denied/.test(e.message); }
}, r => r === true);
await ok('nurse flags patient Critical', () => as('authenticated', ids.nurse, () =>
  q(`update public.patients set condition = 'Critical' where id = $1`, [pid])), r => r.affectedRows === 1);
await ok('nurse sees none of the doctor notifications', () => as('authenticated', ids.nurse, () => q(`select * from public.notifications`)), r => r.rows.length === 0);
await ok('doctor got admission + critical vitals + condition notifications', () => as('authenticated', ids.doc, () =>
  q(`select type, severity, message from public.notifications order by created_at`)), r => r.rows.length === 3 && r.rows.filter(x => x.severity === 'critical').length === 2);
await denied('nurse cannot send a notification to someone else', () => as('authenticated', ids.nurse, () =>
  q(`insert into public.notifications (type,message,severity,user_id) values ('status','x','info',$1)`, [ids.doc])), /row-level security/);

// --- doctor: meds, labs with delta, notes -------------------------------------
await ok('doctor prescribes', () => as('authenticated', ids.doc, () =>
  q(`insert into public.medications (patient_id,name,dosage,route,frequency,start_date,status,prescribed_by) values ($1,'Meropenem','1 g','IV','q8h',now(),'Active',$2)`, [pid, ids.doc])), r => r.affectedRows === 1);
await ok('first lab result', () => as('authenticated', ids.nurse, () =>
  q(`insert into public.lab_results (patient_id,category,test_type,test_name,result,status,ordered_by,resulted_at) values ($1,'Chemistry','creatinine','Creatinine','1.2','Normal',$2, now() - interval '1 day') returning delta`, [pid, ids.nurse])), r => r.rows[0].delta === null);
await ok('second lab result has previous value and delta', () => as('authenticated', ids.doc, () =>
  q(`insert into public.lab_results (patient_id,category,test_type,test_name,result,status) values ($1,'Chemistry','creatinine','Creatinine','2.0','Abnormal') returning previous_result, delta`, [pid])),
  r => r.rows[0].previous_result === '1.2' && Number(r.rows[0].delta) === 0.8);
await ok('non-numeric lab result gives no delta, no error', () => as('authenticated', ids.doc, () =>
  q(`insert into public.lab_results (patient_id,category,test_type,test_name,result,status) values ($1,'Chemistry','creatinine','Creatinine','hemolysed','Abnormal') returning delta`, [pid])), r => r.rows[0].delta === null);
await ok('nurse writes progress note', () => as('authenticated', ids.nurse, () =>
  q(`insert into public.progress_notes (patient_id, content, created_by) values ($1,'Stable overnight',$2) returning id`, [pid, ids.nurse])), r => r.rows.length === 1);
await ok('doctor cannot edit the nurse note (0 rows)', () => as('authenticated', ids.doc, () =>
  q(`update public.progress_notes set content = 'changed'`)), r => r.affectedRows === 0);
await ok('doctor writes SOAP note', () => as('authenticated', ids.doc, () =>
  q(`insert into public.daily_notes (patient_id,note_date,subjective,objective,assessment,plan,created_by) values ($1,current_date,'s','o','a','p',$2)`, [pid, ids.doc])), r => r.affectedRows === 1);
await denied('nobody can delete clinical rows', () => as('authenticated', ids.admin, () => q(`delete from public.patients`)), /permission denied/);

// --- discharge + readmission --------------------------------------------------
await denied('nurse cannot discharge', () => as('authenticated', ids.nurse, () =>
  q(`select public.discharge_patient($1, now(), 'Sepsis', 'summary')`, [pid])), /Only doctors/);
await ok('doctor discharges', () => as('authenticated', ids.doc, () =>
  q(`select * from public.discharge_patient($1, now(), 'Sepsis resolved', 'Improved on antibiotics', null, 'Clinic 1 week', 'Improved')`, [pid])),
  r => r.rows[0].discharged_by === ids.doc && r.rows[0].episode_id !== null);
await ok('discharge closed patient, episode and medications', () => q(
  `select p.discharge_status, e.status ep, m.status med from public.patients p join public.admission_episodes e on e.patient_id = p.id join public.medications m on m.patient_id = p.id where p.id = $1`, [pid]),
  r => r.rows[0].discharge_status === 'Discharged' && r.rows[0].ep === 'Discharged' && r.rows[0].med === 'Completed');
await denied('cannot discharge twice', () => as('authenticated', ids.doc, () =>
  q(`select public.discharge_patient($1, now(), 'x', 'y')`, [pid])), /already discharged/);
await ok('bed is free again; readmission is flagged and linked', () => as('authenticated', ids.doc2, () =>
  q(`select * from public.admit_patient('MRN-1','Test Patient',55,'Male','Pneumonia','ICU-1','hx','exam',null,'Relapse')`)), r => r.rows[0].discharge_status === 'Admitted');
await ok('readmission episode data', () => q(
  `select is_readmission, previous_episode_id, attending_physician_id from public.admission_episodes where patient_id = $1 and status = 'Active'`, [pid]),
  r => r.rows.length === 1 && r.rows[0].is_readmission === true && r.rows[0].previous_episode_id !== null && r.rows[0].attending_physician_id === ids.doc2);

// --- staff management -----------------------------------------------------------
await ok('nurse cannot promote herself (0 rows)', () => as('authenticated', ids.nurse, () =>
  q(`update public.users set role = 'Admin' where id = $1`, [ids.nurse])), r => r.affectedRows === 0);
await denied('nobody can insert a staff profile from the client', () => as('authenticated', ids.admin, () =>
  q(`insert into public.users (id, employee_code, name, role) values ($1,'Z999','Z','Admin')`, [ids.outsider])), /permission denied/);
await denied('admin cannot rewrite employee_code', () => as('authenticated', ids.admin, () =>
  q(`update public.users set employee_code = 'HACK' where id = $1`, [ids.nurse])), /permission denied/);
await ok('admin deactivates a doctor', () => as('authenticated', ids.admin, () =>
  q(`update public.users set is_active = false where id = $1`, [ids.doc2])), r => r.affectedRows === 1);
await ok('deactivated doctor now sees no patients', () => as('authenticated', ids.doc2, () => q(`select * from public.patients`)), r => r.rows.length === 0);
await ok('inactive staff sees no patients', () => as('authenticated', ids.inactive, () => q(`select * from public.patients`)), r => r.rows.length === 0);
await ok('inactive staff can still read own profile only', () => as('authenticated', ids.inactive, () => q(`select * from public.users`)), r => r.rows.length === 1 && r.rows[0].is_active === false);
await ok('duplicate employee code (case-insensitive) is rejected', async () => {
  try { await q(`insert into public.users (id, employee_code, name, role) values ($1,'a100','Dup','Nurse')`, [ids.outsider]); return false; } catch (e) { return /users_employee_code_key/.test(e.message); }
}, r => r === true);
await q(`update public.users set must_change_password = true where id = $1`, [ids.nurse]);
await ok('password_changed clears only own flag', async () => {
  await as('authenticated', ids.nurse, () => q(`select public.password_changed()`));
  return q(`select must_change_password from public.users where id = $1`, [ids.nurse]);
}, r => r.rows[0].must_change_password === false);

// --- audit ----------------------------------------------------------------------
await ok('nurse cannot read the audit log (0 rows)', () => as('authenticated', ids.nurse, () => q(`select * from public.audit_log`)), r => r.rows.length === 0);
await ok('admin reads the audit log with actors', () => as('authenticated', ids.admin, () =>
  q(`select table_name, action, actor_id from public.audit_log where table_name = 'patients' order by id`)),
  r => r.rows.length >= 4 && r.rows[0].action === 'INSERT' && r.rows[0].actor_id === ids.doc && r.rows.some(x => x.actor_id === ids.nurse));
await denied('admin cannot tamper with the audit log', () => as('authenticated', ids.admin, () => q(`delete from public.audit_log`)), /permission denied/);

// --- first-run setup --------------------------------------------------------------
await denied('authenticated cannot call setup_is_open', () => as('authenticated', ids.admin, () => q(`select public.setup_is_open('x')`)), /permission denied/);
await q(`insert into private.app_setup (setup_code_hash, expires_at) values (encode(sha256(convert_to('right-code','UTF8')),'hex'), now() + interval '1 day')`);
await ok('setup stays closed while staff exist, even with the right code', () => as('service_role', null, () => q(`select public.setup_is_open('right-code') v`)), r => r.rows[0].v === false);
await denied('authenticated cannot read private.app_setup', () => as('authenticated', ids.admin, () => q(`select * from private.app_setup`)), /permission denied/);

// --- every public table has RLS on ------------------------------------------------
await ok('RLS enabled on every public table', () => q(
  `select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`), r => r.rows.length === 0);
await ok('every foreign key column is indexed', () => q(`
  select c.conrelid::regclass t, a.attname
  from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
  where c.contype = 'f' and c.connamespace = 'public'::regnamespace
    and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])`), r => r.rows.length === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
