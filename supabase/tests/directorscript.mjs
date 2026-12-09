// Director and the script (migration 0073): Direction members read the whole script; the head and Read, Write people edit it, whatever the team level says.
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin; create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz default now(), raw_user_meta_data jsonb default '{}', created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated; grant usage on schema public to anon, authenticated; create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
  alter table storage.objects enable row level security; grant usage on schema storage to authenticated; grant select, insert, update, delete on storage.objects to authenticated;`);
for (const f of process.argv.slice(2)) await db.exec(fs.readFileSync(f, 'utf8'));
let pass = 0, fail = 0;
const ok = (n, c) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`); };
async function as(uid, sql, p = []) { await db.exec('set role authenticated'); await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [uid]); try { return (await db.query(sql, p)).rows } finally { await db.exec('reset role') } }
const rows = async (sql, p = []) => (await db.query(sql, p)).rows;
const mk = async (n) => (await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1,$2) returning id`, [`${n}@example.com`, JSON.stringify({ display_name: n })])).rows[0].id;
const [O, DIR, DM, DW, CAM] = await Promise.all(['owner', 'director', 'dirmember', 'dirwriter', 'camhead'].map(mk));
const pid = (await as(O, `select create_project('Director script') id`))[0].id;
const team = async (n) => (await rows(`select id from teams where project_id=$1 and name=$2`, [pid, n]))[0].id;
const [tDir, tCam] = [await team('Direction'), await team('Camera')];
const join = async (u, t, hod, ce) => { const m = (await rows(`insert into members (project_id, account_id, role) values ($1,$2,'member') returning id`, [pid, u]))[0].id; await db.query(`insert into member_teams (member_id, team_id, is_hod, can_edit) values ($1,$2,$3,$4)`, [m, t, hod, ce]); await db.query(`insert into scene_access (member_id, mode) values ($1,'none') on conflict (member_id) do update set mode='none'`, [m]); };
await join(DIR, tDir, true, true); await join(DM, tDir, false, false); await join(DW, tDir, false, true); await join(CAM, tCam, true, true);
// worst case: Direction's own Script level is none
await db.query(`update team_section_access set level='none' where team_id=$1 and section='script'`, [tDir]);
const sc = (await rows(`insert into scenes (project_id, display_number, heading, sort_order, status) values ($1,'1','INT. KITCHEN - DAY',10,'active') returning id`, [pid]))[0].id;
await db.query(`insert into scene_text (scene_id, elements, rev) values ($1,'[{"kind":"action","text":"A kettle boils."}]',1)`, [sc]);
const reads = async (u) => (await as(u, `select scene_id from scene_text`)).length === 1;
ok('the director reads the script even with Script level none', await reads(DIR));
ok('a Direction member reads the script', await reads(DM));
ok('a Direction writer reads the script', await reads(DW));
ok('Camera does not read it unless the scene is shared', !(await reads(CAM)));
const canEdit = async (u) => (await as(u, `select can_edit_section($1,'script',null) v`, [pid]))[0].v;
ok('the director edits the script', await canEdit(DIR));
ok('a Direction member with Read only cannot edit', !(await canEdit(DM)));
ok('a Direction member given Read, Write edits', await canEdit(DW));
ok('Camera head cannot edit the script', !(await canEdit(CAM)));
ok('the director can open the lock and save a scene', await (async () => { try { const l = await as(DIR, `select acquire_scene_lock($1) r`, [sc]); await as(DIR, `select save_scene_text($1,'INT. KITCHEN - NIGHT','[{"kind":"action","text":"It whistles."}]'::jsonb,1)`, [sc]); return true } catch (e) { console.log(e.message); return false } })());
ok('Direction sees the script section', (await as(DM, `select can_view_section($1,'script') v`, [pid]))[0].v);
ok('Camera does not see the script section', !(await as(CAM, `select can_view_section($1,'script') v`, [pid]))[0].v);
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
