-- ICU Endorsement — clean baseline schema (Neon Postgres + Neon Auth + Data API)
-- Replaces the 26 earlier migrations.
--   * every staff member is a neon_auth."user" row + a public.users profile
--   * no table is reachable by the anonymous role
--   * row level security decides by role (Doctor / Nurse / Admin)
--   * every write to clinical data is recorded in public.audit_log

-- ---------------------------------------------------------------------------
-- 0. Private schema (not exposed through the Data API)
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anonymous;
grant usage on schema private to authenticated;

-- Id of the signed-in user, taken from the request's verified JWT.
-- Wrapped so callers do not need direct access to the auth schema.
create function private.uid()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid()
$$;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

-- Staff profiles. The id is the Neon Auth user id.
create table public.users (
  id                   uuid primary key references neon_auth."user" (id) on delete cascade,
  employee_code        text not null check (employee_code ~ '^[A-Za-z0-9._-]{3,32}$'),
  name                 text not null check (length(btrim(name)) > 0),
  role                 text not null check (role in ('Doctor', 'Nurse', 'Admin')),
  is_active            boolean not null default true,
  must_change_password boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create unique index users_employee_code_key on public.users (lower(employee_code));

create table public.patients (
  id                     uuid primary key default gen_random_uuid(),
  mrn                    text not null unique check (length(btrim(mrn)) > 0),
  name                   text not null check (length(btrim(name)) > 0),
  age                    integer not null check (age between 0 and 150),
  gender                 text not null check (gender in ('Male', 'Female')),
  diagnosis              text not null,
  bed_number             text not null,
  admission_date         timestamptz not null default now(),
  history                text not null,
  examination            text not null,
  notes                  text,
  attending_physician_id uuid references public.users (id),
  condition              text not null default 'Active'
                           check (condition in ('Active', 'Critical', 'DNR')),
  discharge_status       text not null default 'Admitted'
                           check (discharge_status in ('Admitted', 'Pending', 'Discharged')),
  discharge_date         timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index patients_discharge_status_updated_at_idx on public.patients (discharge_status, updated_at desc);
create index patients_attending_physician_id_idx on public.patients (attending_physician_id);
create index patients_admission_date_idx on public.patients (admission_date);

create table public.admission_episodes (
  id                     uuid primary key default gen_random_uuid(),
  patient_id             uuid not null references public.patients (id),
  admission_date         timestamptz not null default now(),
  discharge_date         timestamptz,
  primary_diagnosis      text not null default 'Under evaluation',
  attending_physician_id uuid not null references public.users (id),
  bed_number             text not null,
  status                 text not null default 'Active' check (status in ('Active', 'Discharged')),
  readmission_reason     text,
  is_readmission         boolean not null default false,
  previous_episode_id    uuid references public.admission_episodes (id),
  history                text not null default 'Initial admission',
  examination            text not null default 'Pending',
  notes                  text not null default '',
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check (discharge_date is null or discharge_date >= admission_date)
);
create index admission_episodes_patient_admission_idx on public.admission_episodes (patient_id, admission_date desc);
create index admission_episodes_attending_physician_id_idx on public.admission_episodes (attending_physician_id);
create index admission_episodes_previous_episode_id_idx on public.admission_episodes (previous_episode_id);
create index admission_episodes_admission_date_idx on public.admission_episodes (admission_date);
-- A patient has at most one open admission, and a bed holds at most one patient.
create unique index admission_episodes_one_active_per_patient on public.admission_episodes (patient_id) where status = 'Active';
create unique index admission_episodes_one_active_per_bed on public.admission_episodes (bed_number) where status = 'Active';

create table public.vitals (
  id                uuid primary key default gen_random_uuid(),
  patient_id        uuid not null references public.patients (id),
  heart_rate        integer check (heart_rate between 0 and 300),
  blood_pressure    text check (blood_pressure ~ '^\s*\d{2,3}\s*/\s*\d{2,3}\s*$'),
  temperature       numeric(4, 1) check (temperature between 30 and 45),
  oxygen_saturation integer check (oxygen_saturation between 0 and 100),
  respiratory_rate  integer check (respiratory_rate between 0 and 100),
  recorded_by       uuid not null default private.uid() references public.users (id),
  recorded_at       timestamptz not null default now(),
  notes             text,
  created_at        timestamptz not null default now()
);
create index vitals_patient_recorded_at_idx on public.vitals (patient_id, recorded_at desc);
create index vitals_recorded_by_idx on public.vitals (recorded_by);
create index vitals_created_at_idx on public.vitals (created_at);

create table public.medications (
  id            uuid primary key default gen_random_uuid(),
  patient_id    uuid not null references public.patients (id),
  name          text not null,
  dosage        text not null,
  route         text not null,
  frequency     text not null,
  start_date    timestamptz not null default now(),
  end_date      timestamptz,
  status        text not null default 'Active' check (status in ('Active', 'Discontinued', 'Completed')),
  prescribed_by uuid not null default private.uid() references public.users (id),
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index medications_patient_created_at_idx on public.medications (patient_id, created_at desc);
create index medications_prescribed_by_idx on public.medications (prescribed_by);
create index medications_created_at_idx on public.medications (created_at);

create table public.lab_results (
  id              uuid primary key default gen_random_uuid(),
  patient_id      uuid not null references public.patients (id),
  category        text not null default 'Other'
                    check (category in ('Hematology', 'Chemistry', 'Microbiology', 'Other')),
  test_type       text not null default 'other',
  test_name       text not null,
  result          text not null,
  unit            text,
  reference_range text,
  status          text not null check (status in ('Normal', 'Abnormal', 'Critical')),
  previous_result text,
  delta           numeric,
  ordered_by      uuid not null default private.uid() references public.users (id),
  resulted_at     timestamptz not null default now(),
  notes           text,
  created_at      timestamptz not null default now()
);
create index lab_results_patient_resulted_at_idx on public.lab_results (patient_id, resulted_at desc);
create index lab_results_patient_test_resulted_idx on public.lab_results (patient_id, test_type, resulted_at desc);
create index lab_results_ordered_by_idx on public.lab_results (ordered_by);
create index lab_results_created_at_idx on public.lab_results (created_at);

create table public.lab_reference_ranges (
  id          uuid primary key default gen_random_uuid(),
  test_type   text not null unique,
  min_value   numeric,
  max_value   numeric,
  unit        text,
  description text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.procedures (
  id            uuid primary key default gen_random_uuid(),
  patient_id    uuid not null references public.patients (id),
  performer_id  uuid not null default private.uid() references public.users (id),
  name          text not null,
  category      text not null,
  description   text not null,
  complications text,
  outcome       text not null
                  check (outcome in ('Successful', 'Partially Successful', 'Unsuccessful', 'Abandoned')),
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index procedures_patient_created_at_idx on public.procedures (patient_id, created_at desc);
create index procedures_performer_id_idx on public.procedures (performer_id);
create index procedures_created_at_idx on public.procedures (created_at);

-- Structured SOAP notes.
create table public.daily_notes (
  id         uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id),
  note_date  date not null default current_date,
  subjective text not null,
  objective  text not null,
  assessment text not null,
  plan       text not null,
  created_by uuid not null default private.uid() references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index daily_notes_patient_note_date_idx on public.daily_notes (patient_id, note_date desc);
create index daily_notes_created_by_idx on public.daily_notes (created_by);

-- Free-text progress / endorsement notes.
create table public.progress_notes (
  id         uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id),
  content    text not null check (length(btrim(content)) > 0),
  created_by uuid not null default private.uid() references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index progress_notes_patient_created_at_idx on public.progress_notes (patient_id, created_at desc);
create index progress_notes_created_by_idx on public.progress_notes (created_by);

create table public.discharges (
  id                     uuid primary key default gen_random_uuid(),
  patient_id             uuid not null references public.patients (id),
  episode_id             uuid references public.admission_episodes (id),
  discharge_date         timestamptz not null,
  discharge_diagnosis    text not null,
  discharge_summary      text not null,
  discharge_medications  text,
  follow_up_instructions text,
  discharge_condition    text not null check (discharge_condition in ('Improved', 'Died')),
  discharged_by          uuid not null default private.uid() references public.users (id),
  created_at             timestamptz not null default now()
);
create index discharges_patient_discharge_date_idx on public.discharges (patient_id, discharge_date desc);
create index discharges_discharge_date_idx on public.discharges (discharge_date);
create index discharges_episode_id_idx on public.discharges (episode_id);
create index discharges_discharged_by_idx on public.discharges (discharged_by);

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  type       text not null check (type in ('status', 'lab', 'medication', 'discharge')),
  message    text not null,
  severity   text not null check (severity in ('info', 'warning', 'critical')),
  user_id    uuid not null default private.uid() references public.users (id) on delete cascade,
  patient_id uuid references public.patients (id) on delete cascade,
  read       boolean not null default false,
  created_at timestamptz not null default now()
);
create index notifications_user_created_at_idx on public.notifications (user_id, created_at desc);
create index notifications_patient_id_idx on public.notifications (patient_id);

-- Who changed what, and when. Written only by triggers; readable by Admins.
create table public.audit_log (
  id          bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id    uuid,
  table_name  text not null,
  row_id      uuid,
  action      text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  old_data    jsonb,
  new_data    jsonb
);
create index audit_log_table_row_idx on public.audit_log (table_name, row_id);
create index audit_log_occurred_at_idx on public.audit_log (occurred_at desc);
create index audit_log_actor_id_idx on public.audit_log (actor_id);

-- One-time code that lets the owner create the first Admin from the app.
create table private.app_setup (
  id              boolean primary key default true check (id),
  setup_code_hash text not null,
  expires_at      timestamptz not null,
  used_at         timestamptz
);

-- ---------------------------------------------------------------------------
-- 2. Helper functions (private schema)
-- ---------------------------------------------------------------------------

-- Role of the calling user, or NULL when they have no active staff profile.
create function private.user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.role
  from public.users u
  where u.id = (select private.uid())
    and u.is_active
$$;

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Creates a notification for another staff member (bypasses the
-- "only your own notifications" insert policy on purpose).
create function private.notify(
  p_user_id uuid,
  p_patient_id uuid,
  p_type text,
  p_message text,
  p_severity text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    return;
  end if;
  insert into public.notifications (type, message, severity, user_id, patient_id)
  values (p_type, p_message, p_severity, p_user_id, p_patient_id);
end;
$$;

create function private.audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (actor_id, table_name, row_id, action, new_data)
    values ((select private.uid()), tg_table_name, new.id, tg_op, to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    insert into public.audit_log (actor_id, table_name, row_id, action, old_data, new_data)
    values ((select private.uid()), tg_table_name, new.id, tg_op, to_jsonb(old), to_jsonb(new));
  else
    insert into public.audit_log (actor_id, table_name, row_id, action, old_data)
    values ((select private.uid()), tg_table_name, old.id, tg_op, to_jsonb(old));
  end if;
  return null;
end;
$$;

-- Previous result + numeric delta for the same test on the same patient.
create function private.lab_result_delta()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_prev text;
begin
  select lr.result
    into v_prev
  from public.lab_results lr
  where lr.patient_id = new.patient_id
    and lr.test_type = new.test_type
    and lr.id <> new.id
  order by lr.resulted_at desc
  limit 1;

  new.previous_result := v_prev;
  new.delta := null;
  if v_prev ~ '^\s*-?\d+(\.\d+)?\s*$' and new.result ~ '^\s*-?\d+(\.\d+)?\s*$' then
    new.delta := btrim(new.result)::numeric - btrim(v_prev)::numeric;
  end if;
  return new;
end;
$$;

create function private.on_patient_condition_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.condition is distinct from old.condition then
    perform private.notify(
      new.attending_physician_id,
      new.id,
      'status',
      'Patient ' || new.name || ' condition changed to ' || new.condition,
      case when new.condition = 'Critical' then 'critical' else 'info' end
    );
  end if;
  return null;
end;
$$;

-- Thresholds carried over unchanged from the original application.
create function private.on_critical_vitals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patient public.patients;
begin
  if new.heart_rate > 120
     or new.heart_rate < 60
     or new.oxygen_saturation < 90
     or new.temperature > 38.5 then
    select * into v_patient from public.patients p where p.id = new.patient_id;
    perform private.notify(
      v_patient.attending_physician_id,
      new.patient_id,
      'status',
      'Critical vitals detected for patient ' || v_patient.name,
      'critical'
    );
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Triggers
-- ---------------------------------------------------------------------------
create trigger users_set_updated_at before update on public.users
  for each row execute function private.set_updated_at();
create trigger patients_set_updated_at before update on public.patients
  for each row execute function private.set_updated_at();
create trigger admission_episodes_set_updated_at before update on public.admission_episodes
  for each row execute function private.set_updated_at();
create trigger medications_set_updated_at before update on public.medications
  for each row execute function private.set_updated_at();
create trigger procedures_set_updated_at before update on public.procedures
  for each row execute function private.set_updated_at();
create trigger daily_notes_set_updated_at before update on public.daily_notes
  for each row execute function private.set_updated_at();
create trigger progress_notes_set_updated_at before update on public.progress_notes
  for each row execute function private.set_updated_at();
create trigger lab_reference_ranges_set_updated_at before update on public.lab_reference_ranges
  for each row execute function private.set_updated_at();

create trigger lab_results_delta before insert on public.lab_results
  for each row execute function private.lab_result_delta();
create trigger patients_condition_change after update of condition on public.patients
  for each row execute function private.on_patient_condition_change();
create trigger vitals_critical after insert on public.vitals
  for each row execute function private.on_critical_vitals();

create trigger users_audit after insert or update or delete on public.users
  for each row execute function private.audit();
create trigger patients_audit after insert or update or delete on public.patients
  for each row execute function private.audit();
create trigger admission_episodes_audit after insert or update or delete on public.admission_episodes
  for each row execute function private.audit();
create trigger vitals_audit after insert or update or delete on public.vitals
  for each row execute function private.audit();
create trigger medications_audit after insert or update or delete on public.medications
  for each row execute function private.audit();
create trigger lab_results_audit after insert or update or delete on public.lab_results
  for each row execute function private.audit();
create trigger procedures_audit after insert or update or delete on public.procedures
  for each row execute function private.audit();
create trigger daily_notes_audit after insert or update or delete on public.daily_notes
  for each row execute function private.audit();
create trigger progress_notes_audit after insert or update or delete on public.progress_notes
  for each row execute function private.audit();
create trigger discharges_audit after insert or update or delete on public.discharges
  for each row execute function private.audit();

-- ---------------------------------------------------------------------------
-- 4. Business functions (called by the app; run with the caller's rights)
-- ---------------------------------------------------------------------------

-- Admit a new patient, or re-admit a discharged one, in a single transaction.
create function public.admit_patient(
  p_mrn text,
  p_name text,
  p_age integer,
  p_gender text,
  p_diagnosis text,
  p_bed_number text,
  p_history text,
  p_examination text,
  p_notes text default null,
  p_readmission_reason text default null,
  p_attending_physician_id uuid default null
)
returns public.patients
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_role      text := (select private.user_role());
  v_physician uuid := coalesce(p_attending_physician_id, (select private.uid()));
  v_patient   public.patients;
  v_prev_id   uuid;
  v_readmit   boolean := false;
begin
  if v_role is null or v_role not in ('Doctor', 'Admin') then
    raise exception 'Only doctors can admit patients' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.users u
    where u.id = v_physician and u.is_active and u.role in ('Doctor', 'Admin')
  ) then
    raise exception 'Attending physician must be an active doctor' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.admission_episodes e
    where e.bed_number = btrim(p_bed_number) and e.status = 'Active'
  ) then
    raise exception 'Bed % is already occupied', btrim(p_bed_number) using errcode = '23505';
  end if;

  select * into v_patient from public.patients p where p.mrn = btrim(p_mrn) for update;

  if found then
    if v_patient.discharge_status <> 'Discharged' then
      raise exception 'Patient with MRN % is already admitted', btrim(p_mrn) using errcode = '23505';
    end if;

    v_readmit := true;
    select e.id into v_prev_id
    from public.admission_episodes e
    where e.patient_id = v_patient.id
    order by e.admission_date desc
    limit 1;

    update public.patients p
    set name = btrim(p_name),
        age = p_age,
        gender = p_gender,
        diagnosis = coalesce(nullif(btrim(p_diagnosis), ''), 'Under evaluation'),
        bed_number = btrim(p_bed_number),
        history = coalesce(nullif(btrim(p_history), ''), 'Initial admission'),
        examination = coalesce(nullif(btrim(p_examination), ''), 'Pending'),
        notes = p_notes,
        condition = 'Active',
        discharge_status = 'Admitted',
        discharge_date = null,
        admission_date = now(),
        attending_physician_id = v_physician
    where p.id = v_patient.id
    returning * into v_patient;
  else
    insert into public.patients (
      mrn, name, age, gender, diagnosis, bed_number, history, examination, notes,
      attending_physician_id
    )
    values (
      btrim(p_mrn),
      btrim(p_name),
      p_age,
      p_gender,
      coalesce(nullif(btrim(p_diagnosis), ''), 'Under evaluation'),
      btrim(p_bed_number),
      coalesce(nullif(btrim(p_history), ''), 'Initial admission'),
      coalesce(nullif(btrim(p_examination), ''), 'Pending'),
      p_notes,
      v_physician
    )
    returning * into v_patient;
  end if;

  insert into public.admission_episodes (
    patient_id, bed_number, primary_diagnosis, attending_physician_id,
    readmission_reason, is_readmission, previous_episode_id, history, examination, notes
  )
  values (
    v_patient.id,
    v_patient.bed_number,
    v_patient.diagnosis,
    v_physician,
    nullif(btrim(p_readmission_reason), ''),
    v_readmit,
    v_prev_id,
    v_patient.history,
    v_patient.examination,
    coalesce(p_notes, '')
  );

  perform private.notify(
    v_physician,
    v_patient.id,
    'status',
    case
      when v_readmit then 'Patient ' || v_patient.name || ' readmitted'
        || coalesce(': ' || nullif(btrim(p_readmission_reason), ''), '')
      else 'New patient ' || v_patient.name || ' admitted'
    end,
    'info'
  );

  return v_patient;
end;
$$;

-- Discharge a patient in a single transaction: discharge record, patient
-- status, open admission episode and active medications.
create function public.discharge_patient(
  p_patient_id uuid,
  p_discharge_date timestamptz,
  p_discharge_diagnosis text,
  p_discharge_summary text,
  p_discharge_medications text default null,
  p_follow_up_instructions text default null,
  p_discharge_condition text default 'Improved'
)
returns public.discharges
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_role      text := (select private.user_role());
  v_patient   public.patients;
  v_episode   uuid;
  v_discharge public.discharges;
begin
  if v_role is null or v_role not in ('Doctor', 'Admin') then
    raise exception 'Only doctors can discharge patients' using errcode = '42501';
  end if;

  select * into v_patient from public.patients p where p.id = p_patient_id for update;
  if not found then
    raise exception 'Patient not found' using errcode = 'P0002';
  end if;
  if v_patient.discharge_status = 'Discharged' then
    raise exception 'Patient is already discharged' using errcode = '23505';
  end if;

  select e.id into v_episode
  from public.admission_episodes e
  where e.patient_id = p_patient_id and e.status = 'Active';

  insert into public.discharges (
    patient_id, episode_id, discharge_date, discharge_diagnosis, discharge_summary,
    discharge_medications, follow_up_instructions, discharge_condition
  )
  values (
    p_patient_id,
    v_episode,
    coalesce(p_discharge_date, now()),
    btrim(p_discharge_diagnosis),
    btrim(p_discharge_summary),
    nullif(btrim(p_discharge_medications), ''),
    nullif(btrim(p_follow_up_instructions), ''),
    p_discharge_condition
  )
  returning * into v_discharge;

  update public.patients p
  set discharge_status = 'Discharged',
      discharge_date = v_discharge.discharge_date
  where p.id = p_patient_id;

  update public.admission_episodes e
  set status = 'Discharged',
      discharge_date = greatest(v_discharge.discharge_date, e.admission_date)
  where e.id = v_episode;

  update public.medications m
  set status = 'Completed',
      end_date = now()
  where m.patient_id = p_patient_id and m.status = 'Active';

  perform private.notify(
    v_patient.attending_physician_id,
    p_patient_id,
    'discharge',
    'Patient ' || v_patient.name || ' has been discharged',
    case when p_discharge_condition = 'Died' then 'critical' else 'info' end
  );

  return v_discharge;
end;
$$;

-- Called by the app right after a user sets a new password.
create function public.password_changed()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.users
  set must_change_password = false
  where id = (select private.uid());
$$;

-- First-run setup: turns the signed-in caller into the first Admin.
-- Works once, only while no staff exist, and only with the one-time setup code.
create function public.bootstrap_admin(
  p_setup_code text,
  p_employee_code text,
  p_name text
)
returns public.users
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select private.uid());
  v_user public.users;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  -- Serialise concurrent attempts.
  perform 1 from private.app_setup s for update;

  if exists (select 1 from public.users)
     or not exists (
       select 1
       from private.app_setup s
       where s.used_at is null
         and s.expires_at > now()
         and s.setup_code_hash = encode(sha256(convert_to(p_setup_code, 'UTF8')), 'hex')
     ) then
    raise exception 'Setup code is not valid or setup is already complete' using errcode = '42501';
  end if;

  insert into public.users (id, employee_code, name, role)
  values (v_uid, btrim(p_employee_code), btrim(p_name), 'Admin')
  returning * into v_user;

  -- Lets this account use the auth service's staff-management API.
  update neon_auth."user" set role = 'admin' where id = v_uid;

  update private.app_setup set used_at = now() where used_at is null;
  return v_user;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Privileges — nothing for anonymous, least privilege for authenticated
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from public, anonymous, authenticated;
revoke all on all functions in schema public from public, anonymous, authenticated;
revoke all on all functions in schema private from public, anonymous, authenticated;
revoke all on all tables in schema private from public, anonymous, authenticated;

grant select on all tables in schema public to authenticated;
grant insert on
  public.users, public.patients, public.admission_episodes, public.vitals, public.medications,
  public.lab_results, public.procedures, public.daily_notes, public.progress_notes,
  public.discharges, public.notifications, public.lab_reference_ranges
  to authenticated;
grant update on
  public.users, public.patients, public.admission_episodes, public.medications,
  public.procedures, public.daily_notes, public.progress_notes,
  public.notifications, public.lab_reference_ranges
  to authenticated;

grant execute on function private.uid() to authenticated;
grant execute on function private.user_role() to authenticated;
grant execute on function private.notify(uuid, uuid, text, text, text) to authenticated;
grant execute on function public.admit_patient(text, text, integer, text, text, text, text, text, text, text, uuid) to authenticated;
grant execute on function public.discharge_patient(uuid, timestamptz, text, text, text, text, text) to authenticated;
grant execute on function public.password_changed() to authenticated;
grant execute on function public.bootstrap_admin(text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Row level security
-- ---------------------------------------------------------------------------
alter table public.users                enable row level security;
alter table public.patients             enable row level security;
alter table public.admission_episodes   enable row level security;
alter table public.vitals               enable row level security;
alter table public.medications          enable row level security;
alter table public.lab_results          enable row level security;
alter table public.lab_reference_ranges enable row level security;
alter table public.procedures           enable row level security;
alter table public.daily_notes          enable row level security;
alter table public.progress_notes       enable row level security;
alter table public.discharges           enable row level security;
alter table public.notifications        enable row level security;
alter table public.audit_log            enable row level security;
alter table private.app_setup           enable row level security;

-- users: staff can see the staff list; only Admins add or change staff.
-- (The very first Admin is created by public.bootstrap_admin.)
create policy users_select_staff on public.users
  for select to authenticated
  using ((select private.user_role()) is not null or id = (select private.uid()));
create policy users_insert_admin on public.users
  for insert to authenticated
  with check ((select private.user_role()) = 'Admin');
create policy users_update_admin on public.users
  for update to authenticated
  using ((select private.user_role()) = 'Admin')
  with check ((select private.user_role()) = 'Admin');
-- patients
create policy patients_select_staff on public.patients
  for select to authenticated
  using ((select private.user_role()) is not null);
create policy patients_insert_doctor on public.patients
  for insert to authenticated
  with check ((select private.user_role()) in ('Doctor', 'Admin'));
create policy patients_update_staff on public.patients
  for update to authenticated
  using ((select private.user_role()) is not null)
  with check ((select private.user_role()) is not null);

-- admission_episodes
create policy admission_episodes_select_staff on public.admission_episodes
  for select to authenticated
  using ((select private.user_role()) is not null);
create policy admission_episodes_insert_doctor on public.admission_episodes
  for insert to authenticated
  with check ((select private.user_role()) in ('Doctor', 'Admin'));
create policy admission_episodes_update_doctor on public.admission_episodes
  for update to authenticated
  using ((select private.user_role()) in ('Doctor', 'Admin'))
  with check ((select private.user_role()) in ('Doctor', 'Admin'));

-- vitals: any staff member records, always under their own name. Immutable.
create policy vitals_select_staff on public.vitals
  for select to authenticated
  using ((select private.user_role()) is not null);
create policy vitals_insert_staff on public.vitals
  for insert to authenticated
  with check ((select private.user_role()) is not null and recorded_by = (select private.uid()));

-- medications: doctors prescribe and change status.
create policy medications_select_staff on public.medications
  for select to authenticated
  using ((select private.user_role()) is not null);
create policy medications_insert_doctor on public.medications
  for insert to authenticated
  with check ((select private.user_role()) in ('Doctor', 'Admin') and prescribed_by = (select private.uid()));
create policy medications_update_doctor on public.medications
  for update to authenticated
  using ((select private.user_role()) in ('Doctor', 'Admin'))
  with check ((select private.user_role()) in ('Doctor', 'Admin'));

-- lab_results: any staff member enters results under their own name. Immutable.
create policy lab_results_select_staff on public.lab_results
  for select to authenticated
  using ((select private.user_role()) is not null);
create policy lab_results_insert_staff on public.lab_results
  for insert to authenticated
  with check ((select private.user_role()) is not null and ordered_by = (select private.uid()));

-- lab_reference_ranges: read by staff, maintained by Admins.
create policy lab_reference_ranges_select_staff on public.lab_reference_ranges
  for select to authenticated
  using ((select private.user_role()) is not null);
create policy lab_reference_ranges_insert_admin on public.lab_reference_ranges
  for insert to authenticated
  with check ((select private.user_role()) = 'Admin');
create policy lab_reference_ranges_update_admin on public.lab_reference_ranges
  for update to authenticated
  using ((select private.user_role()) = 'Admin')
  with check ((select private.user_role()) = 'Admin');

-- procedures: doctors record their own procedures and may amend them.
create policy procedures_select_staff on public.procedures
  for select to authenticated
  using ((select private.user_role()) is not null);
create policy procedures_insert_doctor on public.procedures
  for insert to authenticated
  with check ((select private.user_role()) in ('Doctor', 'Admin') and performer_id = (select private.uid()));
create policy procedures_update_own on public.procedures
  for update to authenticated
  using ((select private.user_role()) is not null and performer_id = (select private.uid()))
  with check (performer_id = (select private.uid()));

-- daily_notes / progress_notes: any staff member writes; only the author amends.
create policy daily_notes_select_staff on public.daily_notes
  for select to authenticated
  using ((select private.user_role()) is not null);
create policy daily_notes_insert_staff on public.daily_notes
  for insert to authenticated
  with check ((select private.user_role()) is not null and created_by = (select private.uid()));
create policy daily_notes_update_own on public.daily_notes
  for update to authenticated
  using ((select private.user_role()) is not null and created_by = (select private.uid()))
  with check (created_by = (select private.uid()));

create policy progress_notes_select_staff on public.progress_notes
  for select to authenticated
  using ((select private.user_role()) is not null);
create policy progress_notes_insert_staff on public.progress_notes
  for insert to authenticated
  with check ((select private.user_role()) is not null and created_by = (select private.uid()));
create policy progress_notes_update_own on public.progress_notes
  for update to authenticated
  using ((select private.user_role()) is not null and created_by = (select private.uid()))
  with check (created_by = (select private.uid()));

-- discharges: doctors only, under their own name. Immutable.
create policy discharges_select_staff on public.discharges
  for select to authenticated
  using ((select private.user_role()) is not null);
create policy discharges_insert_doctor on public.discharges
  for insert to authenticated
  with check ((select private.user_role()) in ('Doctor', 'Admin') and discharged_by = (select private.uid()));

-- notifications: strictly personal.
create policy notifications_select_own on public.notifications
  for select to authenticated
  using (user_id = (select private.uid()) and (select private.user_role()) is not null);
create policy notifications_insert_own on public.notifications
  for insert to authenticated
  with check (user_id = (select private.uid()) and (select private.user_role()) is not null);
create policy notifications_update_own on public.notifications
  for update to authenticated
  using (user_id = (select private.uid()) and (select private.user_role()) is not null)
  with check (user_id = (select private.uid()));

-- audit_log: Admins read; nobody writes directly.
create policy audit_log_select_admin on public.audit_log
  for select to authenticated
  using ((select private.user_role()) = 'Admin');

-- Column-level limit on public.users: Admins may edit these columns only.
revoke update on public.users from authenticated;
grant update (name, role, is_active, must_change_password) on public.users to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Reference data (values carried over from the original application)
-- ---------------------------------------------------------------------------
insert into public.lab_reference_ranges (test_type, min_value, max_value, unit, description) values
  ('wbc',                   4.5,  11.0, '10³/µL', 'White Blood Cell Count'),
  ('hemoglobin_hematocrit', 12.0, 16.0, 'g/dL',   'Hemoglobin'),
  ('platelet_count',        150,  450,  '10³/µL', 'Platelet Count'),
  ('creatinine',            0.6,  1.2,  'mg/dL',  'Serum Creatinine'),
  ('alt',                   7,    56,   'U/L',    'Alanine Aminotransferase'),
  ('ast',                   10,   40,   'U/L',    'Aspartate Aminotransferase');
