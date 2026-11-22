// Shots lose their duplicate fields (migration 0056): the text moves into the breakdown, the columns go, the guard still holds.
// Usage: node shotsonespace.mjs <every migration up to 0055> 0056_shots_one_place.sql (the last file is applied after old shots exist)
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin; create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz default now(), raw_user_meta_data jsonb default '{}', created_at timestamptz default now(), last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated; grant usage on schema public to anon, authenticated; create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
  alter table storage.objects enable row level security; grant usage on schema storage to authenticated; grant select, insert, update, delete on storage.objects to authenticated;`);
const files = process.argv.slice(2); const last = files.pop();
for (const f of files) await db.exec(fs.readFileSync(f, 'utf8'));
let pass = 0, fail = 0;
const ok = (n, c) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`); };
async function as(uid, sql, p = []) { await db.exec('set role authenticated'); await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [uid]); try { return (await db.query(sql, p)).rows } finally { await db.exec('reset role') } }
const fails = async (u, sql, p = [], m) => { try { await as(u, sql, p); return false } catch (e) { return m ? String(e.message).includes(m) : true } };
const mk = async (n) => (await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1,$2) returning id`, [`${n}@example.com`, JSON.stringify({ display_name: n })])).rows[0].id;
const [O, MEM] = await Promise.all(['owner', 'member'].map(mk));
const pid = (await as(O, `select create_project('Shots') id`))[0].id;
await db.query(`insert into members (project_id, account_id, role) values ($1,$2,'member')`, [pid, MEM]);
await db.query(`insert into member_teams (member_id, team_id) select m.id, t.id from members m, teams t where m.account_id=$2 and t.project_id=$1 and t.name='Acting'`, [pid, MEM]);
const dir = (await db.query(`select id from teams where project_id=$1 and name='Direction'`, [pid])).rows[0].id;
const sc = (await db.query(`insert into scenes (project_id, heading, sort_order, status) values ($1,'INT. BAKERY - NIGHT',1,'active') returning id`, [pid])).rows[0].id;
const sc2 = (await db.query(`insert into scenes (project_id, heading, sort_order, status) values ($1,'EXT. STREET - DAY',2,'active') returning id`, [pid])).rows[0].id;
await db.query(`insert into shots (project_id, scene_id, team_id, position, description, cast_needed, crew_needed, vfx_required, sound_required, special_effects) values
  ($1,$2,$3,10,'Wide','Anna, Marek','Gaffer','Smoke from the oven','','Sparks'),
  ($1,$2,$3,20,'Close','', '', '', 'Oven hum', ''),
  ($1,$2,$3,30,'Insert','', '', 'Cake rises','', '')`, [pid, sc, dir]);
await db.query(`update breakdown_scenes set vfx='Existing VFX note' where scene_id=$1`, [sc]);
await db.exec(fs.readFileSync(last, 'utf8'));

const b = (await db.query(`select vfx, sound, special_effects from breakdown_scenes where scene_id=$1`, [sc])).rows[0];
ok('VFX text moved into the breakdown after what was already there, one line per shot', b.vfx === 'Existing VFX note\nShot 1: Smoke from the oven\nShot 3: Cake rises');
ok('sound text moved into the Sound box', b.sound === 'Shot 2: Oven hum');
ok('special effects text moved into its box', b.special_effects === 'Shot 1: Sparks');
const other = (await db.query(`select vfx, sound, special_effects from breakdown_scenes where scene_id=$1`, [sc2])).rows[0];
ok('a scene without such text is untouched', other.vfx === '' && other.sound === '' && other.special_effects === '');
const cols = (await db.query(`select column_name from information_schema.columns where table_name='shots'`)).rows.map((r) => r.column_name);
ok('the five columns are gone', !['cast_needed', 'crew_needed', 'vfx_required', 'sound_required', 'special_effects'].some((c) => cols.includes(c)));
ok('the shot keeps its own fields', ['description', 'size', 'lens', 'movement', 'action', 'notes', 'silent', 'team_id'].every((c) => cols.includes(c)));
const shot = (await db.query(`select id from shots where description='Wide'`)).rows[0].id;
ok('the owning team still edits its shot', (await as(O, `update shots set description='Wide, handheld' where id=$1 returning id`, [shot])).length === 1);
ok('a member of another team still cannot', (await as(MEM, `update shots set description='nope' where id=$1 returning id`, [shot])).length === 0);
ok('a shot can still be added', (await as(O, `insert into shots (project_id, scene_id, team_id, description) values ($1,$2,$3,'New') returning id`, [pid, sc, dir])).length === 1);
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
