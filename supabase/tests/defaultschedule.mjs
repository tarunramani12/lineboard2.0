// The first schedule (migration 0044): every project has Block 01, with no dates, visible to the teams that keep prop and equipment lists.
// Usage: node defaultschedule.mjs <every migration up to 0043> 0044_default_schedule.sql (the last file is applied after an old project exists)
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';

const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text,
    email_confirmed_at timestamptz default now(), raw_user_meta_data jsonb default '{}',
    created_at timestamptz default now(), last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
  alter table storage.objects enable row level security;
  grant usage on schema storage to authenticated;
  grant select, insert, update, delete on storage.objects to authenticated;
`);
const files = process.argv.slice(2);
const last = files.pop();
for (const f of files) await db.exec(fs.readFileSync(f, 'utf8'));

let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); };
async function as(uid, sql, params = []) {
  await db.exec(`set role ${uid ? 'authenticated' : 'anon'}`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  try { return (await db.query(sql, params)).rows; } finally { await db.exec('reset role'); }
}
async function fails(uid, sql, params = [], match) {
  try { await as(uid, sql, params); return false; } catch (e) { return match ? String(e.message).includes(match) : true; }
}
const mkUser = async (name) => (await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1,$2) returning id`,
  [`${name}@example.com`, JSON.stringify({ display_name: name })])).rows[0].id;

const [O, ART, CAM, OLD] = await Promise.all(['owner', 'art', 'cam', 'old'].map(mkUser));
// a project made before 0044: it has no schedule
const oldPid = (await as(OLD, `select create_project('Old film') as id`))[0].id;
ok('a project made before has no schedule', (await as(OLD, `select 1 from schedules where project_id=$1`, [oldPid])).length === 0);
await db.exec(fs.readFileSync(last, 'utf8'));   // 0044

const old = await as(OLD, `select name, start_date, end_date, locked from schedules where project_id=$1`, [oldPid]);
ok('an existing project without a schedule gets Block 01 (no dates, locked)', old.length === 1 && old[0].name === 'Block 01' && old[0].start_date === null && old[0].end_date === null && old[0].locked === true);

const pid = (await as(O, `select create_project('Film') as id`))[0].id;
const team = async (n) => (await as(O, `select id from teams where project_id=$1 and name=$2`, [pid, n]))[0].id;
const [tArt, tCam, tProd] = [await team('Art'), await team('Camera'), await team('Production')];
const join = async (u, email, t) => { await as(O, `insert into invites (project_id, team_id, email, invited_by) values ($1,$2,$3,$4)`, [pid, t, email, O]); await as(u, `select * from accept_pending_invites()`); };
await join(ART, 'art@example.com', tArt); await join(CAM, 'cam@example.com', tCam);

const s = await as(O, `select id, name, start_date, end_date, locked, notes from schedules where project_id=$1`, [pid]);
ok('a new project has exactly one schedule called Block 01', s.length === 1 && s[0].name === 'Block 01');
ok('with no dates and nothing else filled in', s[0].start_date === null && s[0].end_date === null && s[0].notes === '');
ok('it has no shoot days', (await as(O, `select 1 from shoot_days where project_id=$1`, [pid])).length === 0);
ok('it is locked, so teams that cannot see drafts can see it', s[0].locked === true);
ok('a member of the Art team sees it', (await as(ART, `select 1 from schedules where project_id=$1`, [pid])).length === 1);
ok('a member of the Camera team sees it', (await as(CAM, `select 1 from schedules where project_id=$1`, [pid])).length === 1);

// the props and equipment teams can start at once
await as(O, `update team_section_access set level='edit' where team_id=$1 and section in ('props','equipment')`, [tArt]);
await as(O, `update member_teams set can_edit=true where member_id=(select id from members where account_id=$1)`, [ART]);
ok('the Art team adds a prop to Block 01 straight away', !(await fails(ART, `insert into schedule_items (project_id, schedule_id, kind, team_id, name) values ($1,$2,'prop',$3,'Teapot')`, [pid, s[0].id, tArt])));
ok('and an equipment line', !(await fails(ART, `insert into schedule_items (project_id, schedule_id, kind, team_id, name) values ($1,$2,'equipment',$3,'C-stand')`, [pid, s[0].id, tArt])));

// dates come later
ok('dates cannot be half set', await fails(O, `update schedules set start_date='2026-03-02' where id=$1`, [s[0].id]));
ok('a locked schedule does not change (0031)', await fails(O, `update schedules set start_date='2026-03-02', end_date='2026-03-06' where id=$1`, [s[0].id], 'schedule_locked'));
await as(O, `update schedules set locked=false where id=$1`, [s[0].id]);
ok('after unlocking it can be given dates', !(await fails(O, `update schedules set start_date='2026-03-02', end_date='2026-03-06' where id=$1`, [s[0].id])));
ok('it can be given dates and then be locked again', !(await fails(O, `update schedules set locked=true where id=$1`, [s[0].id])));
ok('a dated schedule needs an end that is not before the start', await fails(O, `insert into schedules (project_id, name, start_date, end_date) values ($1,'Bad','2026-03-06','2026-03-02')`, [pid]));
ok('a dated schedule is still created the usual way', !(await fails(O, `insert into schedules (project_id, name, start_date, end_date) values ($1,'Block 02','2026-04-01','2026-04-03')`, [pid])));
ok('the lists stay with the schedule', (await as(ART, `select 1 from schedule_items where schedule_id=$1`, [s[0].id])).length === 2);
ok('deleting the project removes its schedule even though it is locked', (await as(O, `delete from projects where id=$1 returning id`, [pid])).length === 1);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
