// Generates src/types/database.ts from the migration (run against in-memory Postgres).
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
const [migration, outFile] = process.argv.slice(2);
const db = new PGlite();
await db.exec(`
create role anonymous nologin; create role authenticated nologin;
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
create schema neon_auth; create table neon_auth."user" (id uuid primary key default gen_random_uuid(), name text, email text, role text);`);
await db.exec(fs.readFileSync(migration, 'utf8'));

const tsType = (t) => ({ uuid: 'string', text: 'string', integer: 'number', numeric: 'number', boolean: 'boolean', date: 'string',
  'timestamp with time zone': 'string', jsonb: 'Json', bigint: 'number' }[t] ?? 'unknown');
const cols = (await db.query(`select table_name, column_name, data_type, is_nullable, column_default, is_identity
  from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position`)).rows;
const fks = (await db.query(`select c.conname, c.conrelid::regclass::text t, a.attname col, c.confrelid::regclass::text rt, n.nspname rs, ra.attname rcol,
    exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indisunique and i.indkey::text = c.conkey[1]::text) one
  from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
  join pg_attribute ra on ra.attrelid = c.confrelid and ra.attnum = c.confkey[1]
  join pg_class rc on rc.oid = c.confrelid join pg_namespace n on n.oid = rc.relnamespace
  where c.contype = 'f' and c.connamespace = 'public'::regnamespace order by 1`)).rows;

const tables = {};
for (const c of cols) (tables[c.table_name] ??= []).push(c);
let out = `// Generated from db/migrations by db/tests/gentypes.mjs — do not edit by hand.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export interface Database {
  public: {
    Tables: {
`;
for (const [name, list] of Object.entries(tables)) {
  const row = list.map(c => `          ${c.column_name}: ${tsType(c.data_type)}${c.is_nullable === 'YES' ? ' | null' : ''};`).join('\n');
  const ins = list.map(c => {
    const optional = c.is_nullable === 'YES' || c.column_default !== null || c.is_identity === 'YES';
    return `          ${c.column_name}${optional ? '?' : ''}: ${tsType(c.data_type)}${c.is_nullable === 'YES' ? ' | null' : ''};`;
  }).join('\n');
  const upd = list.map(c => `          ${c.column_name}?: ${tsType(c.data_type)}${c.is_nullable === 'YES' ? ' | null' : ''};`).join('\n');
  const rel = fks.filter(f => f.t === name && f.rs === 'public').map(f => `          {
            foreignKeyName: '${f.conname}';
            columns: ['${f.col}'];
            isOneToOne: ${f.one};
            referencedRelation: '${f.rt}';
            referencedColumns: ['${f.rcol}'];
          },`).join('\n');
  out += `      ${name}: {
        Row: {
${row}
        };
        Insert: {
${ins}
        };
        Update: {
${upd}
        };
        Relationships: [
${rel}
        ];
      };
`;
}
out += `    };
    Views: { [_ in never]: never };
    Functions: {
      admit_patient: {
        Args: {
          p_mrn: string; p_name: string; p_age: number; p_gender: string; p_diagnosis: string;
          p_bed_number: string; p_history: string; p_examination: string;
          p_notes?: string | null; p_readmission_reason?: string | null; p_attending_physician_id?: string | null;
        };
        Returns: Database['public']['Tables']['patients']['Row'];
      };
      discharge_patient: {
        Args: {
          p_patient_id: string; p_discharge_date: string; p_discharge_diagnosis: string; p_discharge_summary: string;
          p_discharge_medications?: string | null; p_follow_up_instructions?: string | null; p_discharge_condition?: string;
        };
        Returns: Database['public']['Tables']['discharges']['Row'];
      };
      bootstrap_admin: {
        Args: { p_setup_code: string; p_employee_code: string; p_name: string };
        Returns: Database['public']['Tables']['users']['Row'];
      };
      password_changed: { Args: Record<string, never>; Returns: undefined };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
}

export type Tables<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Row'];
`;
fs.writeFileSync(outFile, out);
console.log('wrote', outFile, Object.keys(tables).length, 'tables', fks.length, 'fks');
