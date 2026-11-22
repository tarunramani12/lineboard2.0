// No AD flag (migration 0057): section editors edit, everyone views Shots, contacts follow Cast and crew edit access.
// Usage: node noadflag.mjs <every migration up to 0056> 0057_no_ad_flag.sql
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
const files = process.argv.slice(2);
for (const f of files) await db.exec(fs.readFileSync(f, 'utf8'));
let pass = 0, fail = 0;
const ok = (n, c) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`); };
async function as(uid, sql, p = []) { await db.exec('set role authenticated'); await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [uid]); try { return (await db.query(sql, p)).rows } finally { await db.exec('reset role') } }
const fails = async (u, sql, p = [], m) => { try { await as(u, sql, p); return false } catch (e) { return m ? String(e.message).includes(m) : true } };
const mk = async (n) => (await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1,$2) returning id`, [`${n}@example.com`, JSON.stringify({ display_name: n })])).rows[0].id;
const [O, DIR, CAM, ART, ACT] = await Promise.all(['owner', 'dirhead', 'camhead', 'arthead', 'actor'].map(mk));
const pid = (await as(O, `select create_project('Rules') id`))[0].id;
const team = async (n) => (await db.query(`select id from teams where project_id=$1 and name=$2`, [pid, n])).rows[0].id;
const [tDir, tCam, tArt, tAct] = [await team('Direction'), await team('Camera'), await team('Art'), await team('Acting')];
const join = async (u, t, hod) => { await db.query(`insert into members (project_id, account_id, role) values ($1,$2,'member')`, [pid, u]); await db.query(`insert into member_teams (member_id, team_id, is_hod) select m.id, $3, $4 from members m where m.account_id=$2 and m.project_id=$1`, [pid, u, t, hod]); };
await join(DIR, tDir, true); await join(CAM, tCam, true); await join(ART, tArt, true); await join(ACT, tAct, false);
const lvl = async (t, sec) => (await db.query(`select level from team_section_access where team_id=$1 and section=$2`, [t, sec])).rows[0].level;

ok('every team views Shots by default', (await lvl(tCam, 'shots')) === 'view' && (await lvl(tArt, 'shots')) === 'view' && (await lvl(tAct, 'shots')) === 'view');
ok('Direction edits Shots by default', (await lvl(tDir, 'shots')) === 'edit');
ok('Direction edits Cast and crew, others view', (await lvl(tDir, 'cast_crew')) === 'edit' && (await lvl(tCam, 'cast_crew')) === 'view');

const sc = (await db.query(`insert into scenes (project_id, heading, sort_order, status) values ($1,'INT. BAKERY - NIGHT',1,'active') returning id`, [pid])).rows[0].id;
const shot = (await as(DIR, `insert into shots (project_id, scene_id, team_id, description) values ($1,$2,$3,'Wide') returning id`, [pid, sc, tDir]))[0].id;
ok('every team, even Acting, reads the shot', (await as(ACT, `select id from shots`)).length === 1 && (await as(CAM, `select id from shots`)).length === 1 && (await as(ART, `select id from shots`)).length === 1);
ok('a read-only team cannot change it', (await as(CAM, `update shots set description='nope' where id=$1 returning id`, [shot])).length === 0);
ok('nor add a shot', await fails(CAM, `insert into shots (project_id, scene_id, team_id, description) values ($1,$2,$3,'x')`, [pid, sc, tCam]));
ok('the Direction head edits the shot', (await as(DIR, `update shots set description='Wide, handheld' where id=$1 returning id`, [shot])).length === 1);
ok('and changes its status (no AD flag needed)', (await as(DIR, `update shots set status='done' where id=$1 returning status`, [shot]))[0].status === 'done');
ok('a read-only team cannot change the status', (await as(CAM, `update shots set status='dropped' where id=$1 returning id`, [shot])).length === 0);
await db.query(`update team_section_access set level='edit' where team_id=$1 and section='shots'`, [tCam]);
ok('give Camera Read, Write on Shots and its head edits ANY shot, whichever team made it', (await as(CAM, `update shots set lens='35mm' where id=$1 returning id`, [shot])).length === 1);
ok('and changes its status', (await as(CAM, `update shots set status='planned' where id=$1 returning status`, [shot]))[0].status === 'planned');
ok('a plain member of Camera (no Read, Write) cannot', (await (async () => { const P = await mk('plain'); await join(P, tCam, false); return (await as(P, `update shots set lens='85mm' where id=$1 returning id`, [shot])).length === 0 })()));

// storyboard
const frame = `insert into storyboard_frames (project_id, shot_id, bytes) values ($1,$2,100) returning id`;
ok('an editor of Shots adds a storyboard frame', (await as(DIR, frame, [pid, shot])).length === 1);
ok('a read-only team reads it but cannot change it', (await as(ART, `select id from storyboard_frames`)).length === 1 && (await as(ART, `update storyboard_frames set done=true returning id`)).length === 0);
ok('a read-only team cannot add a frame', await fails(ART, `insert into storyboard_frames (project_id, shot_id, bytes) values ($1,$2,1)`, [pid, (await as(O, `insert into shots (project_id, scene_id, team_id) values ($1,$2,$3) returning id`, [pid, sc, tDir]))[0].id]));
ok('a team with Read, Write on Shots (Camera) edits a frame whichever team made the shot', (await as(CAM, `update storyboard_frames set done=true where shot_id=$1 returning id`, [shot])).length === 1);

// contacts
await db.query(`insert into cast_crew_rows (project_id, team_id, name) values ($1,$2,'Anna')`, [pid, tAct]);
const row = (await db.query(`select id from cast_crew_rows where name='Anna'`)).rows[0].id;
await db.query(`insert into cast_crew_contacts (row_id, project_id, phone, email) values ($1,$2,'+49 111','a@example.com') on conflict (row_id) do update set phone='+49 111'`, [row, pid]);
ok('the Direction head sees phone and email (edits Cast and crew)', (await as(DIR, `select * from cast_crew_contacts where row_id=$1`, [row])).length === 1);
ok('Camera (view only) does not', (await as(CAM, `select * from cast_crew_contacts where row_id=$1`, [row])).length === 0);
ok('the owner does', (await as(O, `select * from cast_crew_contacts where row_id=$1`, [row])).length === 1);

// breakdown and script
ok('the Direction head edits a breakdown row', (await as(DIR, `update breakdown_scenes set vfx='Smoke' where scene_id=$1 returning scene_id`, [sc])).length === 1);
ok('Camera (view) cannot', (await as(CAM, `update breakdown_scenes set vfx='x' where scene_id=$1 returning scene_id`, [sc])).length === 0);
ok('the Direction head edits the script details', (await as(DIR, `update scripts set title='The Bakery' where project_id=$1 returning project_id`, [pid])).length === 1);
ok('Camera cannot', (await as(CAM, `update scripts set title='x' where project_id=$1 returning project_id`, [pid])).length === 0);

// props
await db.query(`insert into props (project_id, team_id, name) values ($1,$2,'Cake tin')`, [pid, tArt]);
ok('a team with View on Props reads every prop (Direction)', (await as(DIR, `select * from props`)).length === 1);
ok('a team with no access does not (Camera)', (await as(CAM, `select * from props`)).length === 0);
ok('the old Direction helper functions are gone', (await db.query(`select count(*)::int n from pg_proc where proname in ('is_direction_editor','is_direction_member')`)).rows[0].n === 0);
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
