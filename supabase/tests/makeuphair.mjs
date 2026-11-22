// Makeup and hair (migrations 0059 and 0060): who reads, who edits, links to cast and scenes, pictures and the picture limit.
// Usage: node makeuphair.mjs <every migration up to 0058> 0059_makeup_hair_section.sql 0060_makeup_hair.sql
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
const [O, MH, MHP, DIR, PRO, CAM, ACT] = await Promise.all(['owner', 'mhhead', 'mhplain', 'dirhead', 'prohead', 'camhead', 'actor'].map(mk));
const pid = (await as(O, `select create_project('Looks') id`))[0].id;
const team = async (n) => (await db.query(`select id from teams where project_id=$1 and name=$2`, [pid, n])).rows[0].id;
const [tMH, tDir, tPro, tCam, tAct] = [await team('Makeup and hair'), await team('Direction'), await team('Production'), await team('Camera'), await team('Acting')];
const join = async (u, t, hod) => { await db.query(`insert into members (project_id, account_id, role) values ($1,$2,'member')`, [pid, u]); await db.query(`insert into member_teams (member_id, team_id, is_hod) select m.id, $3, $4 from members m where m.account_id=$2 and m.project_id=$1`, [pid, u, t, hod]); };
await join(MH, tMH, true); await join(MHP, tMH, false); await join(DIR, tDir, true); await join(PRO, tPro, true); await join(CAM, tCam, true); await join(ACT, tAct, false);
const lvl = async (t) => (await db.query(`select level from team_section_access where team_id=$1 and section='makeup_hair'`, [t])).rows[0]?.level;

ok('Makeup and hair edits the section by default', (await lvl(tMH)) === 'edit');
ok('Direction and Production view it', (await lvl(tDir)) === 'view' && (await lvl(tPro)) === 'view');
ok('Camera and Acting have no access', (await lvl(tCam)) === 'none' && (await lvl(tAct)) === 'none');

const scenes = [];
for (let i = 1; i <= 3; i++) scenes.push((await db.query(`insert into scenes (project_id, heading, sort_order, status) values ($1,$2,$3,'active') returning id`, [pid, `INT. ROOM ${i} - DAY`, i])).rows[0].id);
const person = async (name, t) => (await db.query(`insert into cast_crew_rows (project_id, team_id, name) values ($1,$2,$3) returning id`, [pid, t, name])).rows[0].id;
const maya = await person('Maya', tAct), ravi = await person('Ravi', tAct);

const look = (await as(MH, `insert into makeup_hair_looks (project_id, team_id, name, description, minutes) values ($1,$2,'Maya, day 1 natural','Soft curls, light base',45) returning id`, [pid, tMH]))[0].id;
ok('the head of Makeup and hair adds a look', !!look);
ok('minutes are limited to 0 to 600', await fails(MH, `insert into makeup_hair_looks (project_id, team_id, name, minutes) values ($1,$2,'Long',601)`, [pid, tMH]));
ok('a name is required', await fails(MH, `insert into makeup_hair_looks (project_id, team_id, name) values ($1,$2,'  ')`, [pid, tMH]));
ok('a plain member without Read, Write cannot add', await fails(MHP, `insert into makeup_hair_looks (project_id, team_id, name) values ($1,$2,'x')`, [pid, tMH]));
await db.query(`update member_teams set can_edit = true where member_id = (select id from members where account_id=$1 and project_id=$2)`, [MHP, pid]);
ok('with Read, Write the member can add', (await as(MHP, `insert into makeup_hair_looks (project_id, team_id, name) values ($1,$2,'Ravi, bruised') returning id`, [pid, tMH])).length === 1);
ok('the audit columns are stamped', (await as(MH, `select created_by, updated_by from makeup_hair_looks where id=$1`, [look]))[0].created_by === MH);

// link cast and scenes
ok('link two actors', (await as(MH, `insert into makeup_hair_look_people (look_id, person_id, project_id) values ($1,$2,$4),($1,$3,$4) returning person_id`, [look, maya, ravi, pid])).length === 2);
ok('link two scenes', (await as(MH, `insert into makeup_hair_look_scenes (look_id, scene_id, project_id) values ($1,$2,$4),($1,$3,$4) returning scene_id`, [look, scenes[0], scenes[1], pid])).length === 2);
ok('a person from another project is refused', await (async () => {
  const p2 = (await as(O, `select create_project('Other') id`))[0].id;
  const t2 = (await db.query(`select id from teams where project_id=$1 and name='Acting'`, [p2])).rows[0].id;
  const alien = (await db.query(`insert into cast_crew_rows (project_id, team_id, name) values ($1,$2,'Alien') returning id`, [p2, t2])).rows[0].id;
  const s2 = (await db.query(`insert into scenes (project_id, heading, sort_order, status) values ($1,'INT. X - DAY',1,'active') returning id`, [p2])).rows[0].id;
  return (await fails(O, `insert into makeup_hair_look_people (look_id, person_id, project_id) values ($1,$2,$3)`, [look, alien, pid])) &&
         (await fails(O, `insert into makeup_hair_look_scenes (look_id, scene_id, project_id) values ($1,$2,$3)`, [look, s2, pid]));
})());
ok('a look cannot be linked with another project id', await fails(MH, `insert into makeup_hair_look_scenes (look_id, scene_id, project_id) values ($1,$2,$3)`, [look, scenes[2], (await as(O, `select id from projects where name='Other'`))[0].id]));
ok('All scenes can be switched on', (await as(MH, `update makeup_hair_looks set all_scenes=true where id=$1 returning id`, [look])).length === 1);

// reading
ok('Direction reads looks and links', (await as(DIR, `select id from makeup_hair_looks`)).length === 2 && (await as(DIR, `select 1 from makeup_hair_look_people`)).length === 2 && (await as(DIR, `select 1 from makeup_hair_look_scenes`)).length === 2);
ok('Production reads looks', (await as(PRO, `select id from makeup_hair_looks`)).length === 2);
ok('Camera sees nothing', (await as(CAM, `select id from makeup_hair_looks`)).length === 0 && (await as(CAM, `select 1 from makeup_hair_look_people`)).length === 0);
ok('Acting sees nothing', (await as(ACT, `select id from makeup_hair_looks`)).length === 0);
ok('the owner reads and edits', (await as(O, `update makeup_hair_looks set notes='ok' where id=$1 returning id`, [look])).length === 1);
ok('Direction cannot change a look', (await as(DIR, `update makeup_hair_looks set name='no' where id=$1 returning id`, [look])).length === 0);
ok('Direction cannot add one', await fails(DIR, `insert into makeup_hair_looks (project_id, team_id, name) values ($1,$2,'x')`, [pid, tDir]));
ok('Direction cannot link scenes', await fails(DIR, `insert into makeup_hair_look_scenes (look_id, scene_id, project_id) values ($1,$2,$3)`, [look, scenes[2], pid]));
ok('a look cannot move to another project', await fails(MH, `update makeup_hair_looks set project_id=(select id from projects where name='Other') where id=$1`, [look]));
ok('Direction cannot unlink', (await as(DIR, `delete from makeup_hair_look_scenes where look_id=$1 returning scene_id`, [look])).length === 0);
ok('the head can unlink a scene', (await as(MH, `delete from makeup_hair_look_scenes where look_id=$1 and scene_id=$2 returning scene_id`, [look, scenes[1]])).length === 1);

// access can be changed by the owner
await db.query(`update team_section_access set level='view' where team_id=$1 and section='makeup_hair'`, [tCam]);
ok('when the owner gives Camera view, Camera reads', (await as(CAM, `select id from makeup_hair_looks`)).length === 2);
ok('but Camera still cannot edit', (await as(CAM, `update makeup_hair_looks set name='no' where id=$1 returning id`, [look])).length === 0);
await db.query(`update team_section_access set level='none' where team_id=$1 and section='makeup_hair'`, [tCam]);

// pictures
const pic = (path, bytes) => as(MH, `insert into makeup_hair_pictures (look_id, project_id, path, bytes) values ($1,$2,$3,$4) returning id`, [look, pid, path, bytes]);
ok('a picture under the look folder is accepted', (await pic(`${pid}/${look}/a.jpg`, 1000)).length === 1);
ok('a picture under another folder is refused', await fails(MH, `insert into makeup_hair_pictures (look_id, project_id, path, bytes) values ($1,$2,$3,10)`, [look, pid, `${pid}/other/a.jpg`], 'bad_frame'));
ok('Direction reads pictures, Camera does not', (await as(DIR, `select id from makeup_hair_pictures`)).length === 1 && (await as(CAM, `select id from makeup_hair_pictures`)).length === 0);
ok('Direction cannot add a picture', await fails(DIR, `insert into makeup_hair_pictures (look_id, project_id, path, bytes) values ($1,$2,$3,10)`, [look, pid, `${pid}/${look}/b.jpg`]));
ok('the picture counts toward the limit', Number((await db.query(`select project_media_used($1) n`, [pid])).rows[0].n) >= 1000);
ok('a picture over the limit is refused', await fails(MH, `insert into makeup_hair_pictures (look_id, project_id, path, bytes) values ($1,$2,$3,$4)`, [look, pid, `${pid}/${look}/big.jpg`, 600 * 1048576], 'image_cap_reached'));
ok('a picture file cannot change look or path', await fails(MH, `update makeup_hair_pictures set path='${pid}/${look}/z.jpg' where look_id=$1`, [look]));
ok('the head edits a caption', (await as(MH, `update makeup_hair_pictures set caption='front' where look_id=$1 returning id`, [look])).length === 1);

// storage bucket
ok('the bucket exists and is private', (await db.query(`select public from storage.buckets where id='makeup-hair'`)).rows[0]?.public === false);
const obj = (u, op) => as(u, op, [`${pid}/${look}/f.jpg`]);
ok('the head uploads a file', (await obj(MH, `insert into storage.objects (bucket_id, name) values ('makeup-hair', $1) returning id`)).length === 1);
ok('Direction reads the file but cannot upload', (await as(DIR, `select id from storage.objects where bucket_id='makeup-hair'`)).length === 1 && await fails(DIR, `insert into storage.objects (bucket_id, name) values ('makeup-hair', $1)`, [`${pid}/${look}/g.jpg`]));
ok('Camera cannot read the file', (await as(CAM, `select id from storage.objects where bucket_id='makeup-hair'`)).length === 0);

// deleting
ok('Direction cannot delete a look', (await as(DIR, `delete from makeup_hair_looks where id=$1 returning id`, [look])).length === 0);
ok('the head deletes a look and its links and pictures go with it', (await as(MH, `delete from makeup_hair_looks where id=$1 returning id`, [look])).length === 1
  && (await db.query(`select 1 from makeup_hair_look_people`)).rows.length === 0 && (await db.query(`select 1 from makeup_hair_pictures`)).rows.length === 0);
const l2 = (await as(MH, `insert into makeup_hair_looks (project_id, team_id, name) values ($1,$2,'Keep') returning id`, [pid, tMH]))[0].id;
await db.query(`insert into makeup_hair_look_people (look_id, person_id, project_id) values ($1,$2,$3)`, [l2, maya, pid]);
await db.query(`delete from cast_crew_rows where id=$1`, [maya]);
ok('deleting a person removes only their link', (await db.query(`select 1 from makeup_hair_look_people`)).rows.length === 0 && (await db.query(`select 1 from makeup_hair_looks where id=$1`, [l2])).rows.length === 1);

// a new project and a hand-added team
const p3 = (await as(O, `select create_project('Fresh') id`))[0].id;
ok('a new project gets the defaults for Makeup and hair, Direction, Production and the rest', await (async () => {
  const r = (await db.query(`select t.name, a.level from teams t join team_section_access a on a.team_id=t.id and a.section='makeup_hair' where t.project_id=$1`, [p3])).rows;
  const get = (n) => r.find((x) => x.name === n)?.level;
  return get('Makeup and hair') === 'edit' && get('Direction') === 'view' && get('Production') === 'view' && get('Camera') === 'none' && r.length >= 10;
})());
ok('deleting the project removes everything', await (async () => {
  await as(O, `delete from projects where id=$1`, [pid]);
  return (await db.query(`select 1 from makeup_hair_looks`)).rows.length === 0 && (await db.query(`select 1 from makeup_hair_look_scenes`)).rows.length === 0;
})());

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
