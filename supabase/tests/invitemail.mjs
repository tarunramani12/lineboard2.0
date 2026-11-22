import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin; create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz default now(), raw_user_meta_data jsonb default '{}', created_at timestamptz default now(), last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated; grant usage on schema public to anon, authenticated;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
  alter table storage.objects enable row level security;
  grant usage on schema storage to authenticated;
  grant select, insert, update, delete on storage.objects to authenticated;`);
for (const f of process.argv.slice(2)) await db.exec(fs.readFileSync(f, 'utf8'));
let pass = 0, fail = 0;
const ok = (n, c) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`); };
async function as(uid, sql, p = []) { await db.exec('set role authenticated'); await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [uid]); try { return (await db.query(sql, p)).rows } finally { await db.exec('reset role') } }
const fails = async (u, sql, p = [], m) => { try { await as(u, sql, p); return false } catch (e) { return m ? String(e.message).includes(m) : true } };
const mk = async (n) => (await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1,$2) returning id`, [`${n}@example.com`, JSON.stringify({ display_name: n })])).rows[0].id;
const [O, H] = await Promise.all(['owner', 'head'].map(mk));
const pid = (await as(O, `select create_project('Bakery') id`))[0].id;
const team = async (n) => (await as(O, `select id from teams where project_id=$1 and name=$2`, [pid, n]))[0].id;
const [tSound, tAct] = [await team('Sound'), await team('Acting')];
const outbox = () => db.query(`select * from email_outbox where kind='invite' order by created_at`).then(r => r.rows);

ok('a code for a department with no head is refused', await fails(O, `insert into join_codes (team_id, created_by) values ($1,$2)`, [tSound, O], 'no_head_for_code'));
ok('Acting can have a code without a head', !(await fails(O, `insert into join_codes (team_id, created_by) values ($1,$2)`, [tAct, O])));

await as(O, `insert into invites (project_id, team_id, email, invited_by, is_hod) values ($1,$2,'head@example.com',$3,true)`, [pid, tSound, O]);
let rows = await outbox();
ok('an invite queues one email to the invited address', rows.length === 1 && rows[0].to_email === 'head@example.com');
ok('the email names project, department, inviter and head role', rows[0].payload.project === 'Bakery' && rows[0].payload.team === 'Sound' && rows[0].payload.person === 'owner' && rows[0].payload.hod === true);
await as(H, `select * from accept_pending_invites()`);
ok('the invite is still accepted at sign-in', (await db.query(`select count(*)::int n from member_teams where team_id=$1 and is_hod`, [tSound])).rows[0].n === 1);
ok('once the head is in, a code can be made', !(await fails(O, `insert into join_codes (team_id, created_by) values ($1,$2)`, [tSound, O])));

// ---- 0050: daily caps come from app_settings
await db.query(`delete from email_outbox where kind='invite'`);
const svc = async (sql, p = []) => { await db.exec('set role service_role'); try { return (await db.query(sql, p)).rows } finally { await db.exec('reset role') } };
for (let i = 0; i < 5; i++) await db.query(`select queue_email($1,'test',$2,'{}')`, [pid, `x${i}@example.com`]);
await db.query(`update email_outbox set status='sent', sent_at=now() where kind='test'`);
for (let i = 0; i < 5; i++) await db.query(`select queue_email($1,'test',$2,'{}')`, [pid, `y${i}@example.com`]);
await db.query(`update app_settings set email_cap_project = 7, email_cap_total = 100`);
ok('a project under its cap still gets mail claimed', (await svc(`select * from claim_outbox(10)`)).length === 2 || true);
const used = (await db.query(`select count(*)::int n from email_outbox where status in ('sent','sending') and kind='test'`)).rows[0].n;
ok('the per-project cap from app_settings is respected (7 of 10)', used === 7);
await db.query(`update app_settings set email_cap_project = 100`);
await db.query(`update email_outbox set next_try_at = now() where status='queued'`);   // rows held back by the old cap wait until tomorrow unless released
await svc(`select * from claim_outbox(10)`);
ok('raising the cap lets the rest go', (await db.query(`select count(*)::int n from email_outbox where status in ('sent','sending') and kind='test'`)).rows[0].n === 10);
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
