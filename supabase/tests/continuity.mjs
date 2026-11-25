// Continuity (migrations 0061 and 0062): every team reads and edits by default, entries belong to a department, pictures and scenes.
// Usage: node continuity.mjs <every migration up to 0060> 0061_continuity_section.sql 0062_continuity.sql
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
// the enum value must be added in its own step, as in the live database
for (const f of files) await db.exec(fs.readFileSync(f, 'utf8'));
let pass = 0, fail = 0;
const ok = (n, c) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`); };
async function as(uid, sql, p = []) { await db.exec('set role authenticated'); await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [uid]); try { return (await db.query(sql, p)).rows } finally { await db.exec('reset role') } }
const fails = async (u, sql, p = [], m) => { try { await as(u, sql, p); return false } catch (e) { return m ? String(e.message).includes(m) : true } };
const mk = async (n) => (await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1,$2) returning id`, [`${n}@example.com`, JSON.stringify({ display_name: n })])).rows[0].id;
const [O, CAM, CAMP, ART, ACT, MH] = await Promise.all(['owner', 'camhead', 'camplain', 'arthead', 'actor', 'mhhead'].map(mk));
const pid = (await as(O, `select create_project('Cont') id`))[0].id;
const team = async (n) => (await db.query(`select id from teams where project_id=$1 and name=$2`, [pid, n])).rows[0].id;
const [tCam, tArt, tAct, tMH] = [await team('Camera'), await team('Art'), await team('Acting'), await team('Makeup and hair')];
const join = async (u, t, hod) => { await db.query(`insert into members (project_id, account_id, role) values ($1,$2,'member')`, [pid, u]); await db.query(`insert into member_teams (member_id, team_id, is_hod) select m.id, $3, $4 from members m where m.account_id=$2 and m.project_id=$1`, [pid, u, t, hod]); };
await join(CAM, tCam, true); await join(CAMP, tCam, false); await join(ART, tArt, true); await join(ACT, tAct, false); await join(MH, tMH, true);
const lvl = async (t) => (await db.query(`select level from team_section_access where team_id=$1 and section='continuity'`, [t])).rows[0]?.level;
const scenes = [];
for (let i = 1; i <= 3; i++) scenes.push((await db.query(`insert into scenes (project_id, heading, sort_order, status) values ($1,$2,$3,'active') returning id`, [pid, `INT. ROOM ${i} - DAY`, i])).rows[0].id);

ok('every team has edit level on Continuity by default', (await Promise.all([tCam, tArt, tAct, tMH].map(lvl))).every((l) => l === 'edit'));
const ins = (u, t, title = 'x') => as(u, `insert into continuity_entries (project_id, team_id, title) values ($1,$2,$3) returning id`, [pid, t, title]);
const camEntry = (await ins(CAM, tCam, 'Camera: lens flare'))[0].id;
ok('the head of Camera adds a Camera entry', !!camEntry);
ok('the audit columns are stamped', (await as(CAM, `select created_by, updated_by from continuity_entries where id=$1`, [camEntry]))[0].created_by === CAM);
ok('the head of Art adds an Art entry', (await ins(ART, tArt, 'Art: set dressing')).length === 1);
ok('a head cannot tag an entry with another department', await fails(ART, `insert into continuity_entries (project_id, team_id) values ($1,$2)`, [pid, tCam]));
ok('a plain member without Read, Write cannot add', await fails(CAMP, `insert into continuity_entries (project_id, team_id) values ($1,$2)`, [pid, tCam]));
ok('an actor (no head, no Read, Write) cannot add', await fails(ACT, `insert into continuity_entries (project_id, team_id) values ($1,$2)`, [pid, tAct]));
await db.query(`update member_teams set can_edit = true where member_id = (select id from members where account_id=$1 and project_id=$2)`, [CAMP, pid]);
ok('with Read, Write the member adds for their department', (await as(CAMP, `insert into continuity_entries (project_id, team_id) values ($1,$2) returning id`, [pid, tCam])).length === 1);
ok('the owner adds for any department', (await as(O, `insert into continuity_entries (project_id, team_id, title) values ($1,$2,'Owner for Makeup') returning id`, [pid, tMH])).length === 1);

// reading
ok('every team reads every entry, including an actor', (await as(ACT, `select id from continuity_entries`)).length === 4 && (await as(ART, `select id from continuity_entries`)).length === 4);
// changing
ok('another department cannot change or delete the entry', (await as(ART, `update continuity_entries set title='no' where id=$1 returning id`, [camEntry])).length === 0 && (await as(ART, `delete from continuity_entries where id=$1 returning id`, [camEntry])).length === 0);
ok('the department head changes it', (await as(CAM, `update continuity_entries set title='Camera: flare, left' where id=$1 returning id`, [camEntry])).length === 1);
ok('the owner changes any entry', (await as(O, `update continuity_entries set notes='ok' where id=$1 returning id`, [camEntry])).length === 1);
ok('an entry cannot be re-tagged to a department the person does not edit for', await fails(CAM, `update continuity_entries set team_id=$2 where id=$1`, [camEntry, tArt]));

// scenes
ok('link two scenes', (await as(CAM, `insert into continuity_entry_scenes (entry_id, scene_id, project_id) values ($1,$2,$4),($1,$3,$4) returning scene_id`, [camEntry, scenes[0], scenes[1], pid])).length === 2);
ok('another department cannot link scenes to it', await fails(ART, `insert into continuity_entry_scenes (entry_id, scene_id, project_id) values ($1,$2,$3)`, [camEntry, scenes[2], pid]));
ok('a scene of another project is refused', await (async () => {
  const p2 = (await as(O, `select create_project('Other') id`))[0].id;
  const s2 = (await db.query(`insert into scenes (project_id, heading, sort_order, status) values ($1,'INT. X - DAY',1,'active') returning id`, [p2])).rows[0].id;
  return fails(O, `insert into continuity_entry_scenes (entry_id, scene_id, project_id) values ($1,$2,$3)`, [camEntry, s2, pid]);
})());
ok('an entry cannot change project', await fails(CAM, `update continuity_entries set project_id=(select id from projects where name='Other') where id=$1`, [camEntry]));
ok('All scenes can be switched on', (await as(CAM, `update continuity_entries set all_scenes=true where id=$1 returning id`, [camEntry])).length === 1);
ok('every team reads the scene links', (await as(ACT, `select 1 from continuity_entry_scenes`)).length === 2);

// images
const img = (u, path, bytes, e = camEntry) => as(u, `insert into continuity_images (entry_id, project_id, path, bytes) values ($1,$2,$3,$4) returning id`, [e, pid, path, bytes]);
ok('two pictures under the entry folder are accepted', (await img(CAM, `${pid}/${camEntry}/a.jpg`, 1000)).length === 1 && (await img(CAM, `${pid}/${camEntry}/b.jpg`, 2000)).length === 1);
ok('a picture under another folder is refused', await fails(CAM, `insert into continuity_images (entry_id, project_id, path, bytes) values ($1,$2,$3,10)`, [camEntry, pid, `${pid}/other/a.jpg`], 'bad_frame'));
ok('another department cannot add a picture', await fails(ART, `insert into continuity_images (entry_id, project_id, path, bytes) values ($1,$2,$3,10)`, [camEntry, pid, `${pid}/${camEntry}/c.jpg`]));
ok('every team reads the pictures', (await as(ACT, `select id from continuity_images`)).length === 2);
ok('the pictures count toward the limit', Number((await db.query(`select project_media_used($1) n`, [pid])).rows[0].n) >= 3000);
ok('a picture over the limit is refused', await fails(CAM, `insert into continuity_images (entry_id, project_id, path, bytes) values ($1,$2,$3,$4)`, [camEntry, pid, `${pid}/${camEntry}/big.jpg`, 600 * 1048576], 'image_cap_reached'));
ok('a picture file cannot change entry or path', await fails(CAM, `update continuity_images set path='${pid}/${camEntry}/z.jpg' where entry_id=$1`, [camEntry]));
ok('the department edits a caption, another does not', (await as(CAM, `update continuity_images set caption='left' where entry_id=$1 returning id`, [camEntry])).length === 2 && (await as(ART, `update continuity_images set caption='no' where entry_id=$1 returning id`, [camEntry])).length === 0);

// bucket
ok('the bucket exists and is private', (await db.query(`select public from storage.buckets where id='continuity'`)).rows[0]?.public === false);
ok('a head uploads a file and every team reads it', (await as(CAM, `insert into storage.objects (bucket_id, name) values ('continuity', $1) returning id`, [`${pid}/${camEntry}/f.jpg`])).length === 1 && (await as(ACT, `select id from storage.objects where bucket_id='continuity'`)).length === 1);
ok('an actor (no head) cannot upload', await fails(ACT, `insert into storage.objects (bucket_id, name) values ('continuity', $1)`, [`${pid}/${camEntry}/g.jpg`]));

// delete
ok('deleting an entry removes its scenes and pictures', (await as(CAM, `delete from continuity_entries where id=$1 returning id`, [camEntry])).length === 1
  && (await db.query(`select 1 from continuity_entry_scenes`)).rows.length === 0 && (await db.query(`select 1 from continuity_images`)).rows.length === 0);
const p3 = (await as(O, `select create_project('Fresh') id`))[0].id;
ok('a new project gives every team edit on Continuity', (await db.query(`select count(*)::int n, count(*) filter (where a.level='edit')::int e from teams t join team_section_access a on a.team_id=t.id and a.section='continuity' where t.project_id=$1`, [p3])).rows[0].n >= 10 && (await db.query(`select count(*) filter (where a.level<>'edit')::int x from teams t join team_section_access a on a.team_id=t.id and a.section='continuity' where t.project_id=$1`, [p3])).rows[0].x === 0);
ok('the earlier Makeup and hair defaults still hold', (await db.query(`select a.level from teams t join team_section_access a on a.team_id=t.id and a.section='makeup_hair' where t.project_id=$1 and t.name='Makeup and hair'`, [p3])).rows[0].level === 'edit');
ok('deleting the project removes everything', await (async () => { await as(O, `delete from projects where id=$1`, [pid]); return (await db.query(`select 1 from continuity_entries where project_id=$1`, [pid])).rows.length === 0 })());

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
