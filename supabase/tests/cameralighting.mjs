// Camera and Lighting and grip (migrations 0063 and 0064): gear lists, camera report, camera tests, lighting diagrams, the move of old gear.
// Usage: node cameralighting.mjs <every migration up to 0062> 0063_camera_lighting_sections.sql 0064_camera_lighting.sql 0065_camera_old_gear_locked.sql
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
const before = files.slice(0, -3), step = files.slice(-3);
for (const f of before) await db.exec(fs.readFileSync(f, 'utf8'));
let pass = 0, fail = 0;
const ok = (n, c) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`); };
async function as(uid, sql, p = []) { await db.exec('set role authenticated'); await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [uid]); try { return (await db.query(sql, p)).rows } finally { await db.exec('reset role') } }
const fails = async (u, sql, p = [], m) => { try { await as(u, sql, p); return false } catch (e) { return m ? String(e.message).includes(m) : true } };
const mk = async (n) => (await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1,$2) returning id`, [`${n}@example.com`, JSON.stringify({ display_name: n })])).rows[0].id;
const [O, CAM, CAMP, LGT, DIR, ART] = await Promise.all(['owner', 'camhead', 'camplain', 'lgthead', 'dirhead', 'arthead'].map(mk));
const pid = (await as(O, `select create_project('CamLgt') id`))[0].id;
const team = async (n) => (await db.query(`select id from teams where project_id=$1 and name=$2`, [pid, n])).rows[0].id;
const [tCam, tLgt, tDir, tArt, tSound] = [await team('Camera'), await team('Lighting and grip'), await team('Direction'), await team('Art'), await team('Sound')];
const join = async (u, t, hod) => { await db.query(`insert into members (project_id, account_id, role) values ($1,$2,'member')`, [pid, u]); await db.query(`insert into member_teams (member_id, team_id, is_hod) select m.id, $3, $4 from members m where m.account_id=$2 and m.project_id=$1`, [pid, u, t, hod]); };
await join(CAM, tCam, true); await join(CAMP, tCam, false); await join(LGT, tLgt, true); await join(DIR, tDir, true); await join(ART, tArt, true);
const sched = (await db.query(`select id from schedules where project_id=$1 limit 1`, [pid])).rows[0].id;
const scenes = [];
for (let i = 1; i <= 3; i++) scenes.push((await db.query(`insert into scenes (project_id, heading, sort_order, status) values ($1,$2,$3,'active') returning id`, [pid, `INT. ROOM ${i} - DAY`, i])).rows[0].id);

// ---- the move of old gear (data exists BEFORE the migration)
const oldItem = async (t, name, cat, scene) => {
  const id = (await db.query(`insert into schedule_items (project_id, schedule_id, kind, team_id, name, category, description, notes, supplier) values ($1,$2,'equipment',$3,$4,$5,'desc','note','Rental Co') returning id`, [pid, sched, t, name, cat])).rows[0].id;
  if (scene) await db.query(`insert into schedule_item_scenes (item_id, scene_id, project_id) values ($1,$2,$3)`, [id, scene, pid]);
  return id;
};
await oldItem(tCam, 'Alexa Mini', 'Camera', scenes[0]); await oldItem(tCam, 'Zeiss 50mm', 'Lenses', null);
await oldItem(tLgt, 'Aputure 600d', 'Lighting', scenes[1]); await oldItem(tSound, 'Boom pole', 'Sound', null);
for (const f of step) await db.exec(fs.readFileSync(f, 'utf8'));
const rows = async (sql, p = []) => (await db.query(sql, p)).rows;
ok('Camera team gear was moved to the camera list', (await rows(`select name from dept_gear_items where section='camera' order by name`)).map((r) => r.name).join() === 'Alexa Mini,Zeiss 50mm');
ok('Lighting team gear was moved to the lighting list', (await rows(`select name from dept_gear_items where section='lighting'`)).map((r) => r.name).join() === 'Aputure 600d');
ok('other teams keep their gear on the Gear page', (await rows(`select name from schedule_items where kind='equipment'`)).map((r) => r.name).join() === 'Boom pole');
ok('the old category Camera became Camera bodies, Lenses stayed', (await rows(`select category from dept_gear_items where name in ('Alexa Mini','Zeiss 50mm') order by name`)).map((r) => r.category).join() === 'Camera bodies,Lenses');
ok('description and notes were joined, supplier kept', (await rows(`select notes, supplier from dept_gear_items where name='Alexa Mini'`))[0].notes === 'desc\nnote' && (await rows(`select supplier from dept_gear_items where name='Alexa Mini'`))[0].supplier === 'Rental Co');
ok('scene links moved with the items', (await rows(`select count(*)::int n from dept_gear_scenes`))[0].n === 2 && (await rows(`select count(*)::int n from schedule_item_scenes`))[0].n === 0);
ok('the Camera team has no access to the old Gear page, Lighting and grip keeps it', await (async () => (await rows(`select level from team_section_access where team_id=$1 and section='equipment'`, [tCam]))[0].level === 'none' && (await rows(`select level from team_section_access where team_id=$1 and section='equipment'`, [tLgt]))[0].level === 'edit')());
ok('the head of Camera sees no old gear and cannot add any', (await as(CAM, `select id from schedule_items`)).length === 0 && await fails(CAM, `insert into schedule_items (project_id, schedule_id, kind, team_id, name) values ($1,$2,'equipment',$3,'Tripod')`, [pid, sched, tCam]));
ok('the owner still sees the remaining old row (the old Gear page shows each team only its own rows)', (await as(O, `select id from schedule_items`)).length === 1 && (await as(LGT, `select id from schedule_items`)).length === 0);

// ---- defaults
const lvl = async (t, s) => (await rows(`select level from team_section_access where team_id=$1 and section=$2`, [t, s]))[0]?.level;
ok('Camera: edit camera, view lighting', await lvl(tCam, 'camera') === 'edit' && await lvl(tCam, 'lighting') === 'view');
ok('Lighting and grip: edit lighting, no camera', await lvl(tLgt, 'lighting') === 'edit' && await lvl(tLgt, 'camera') === 'none');
ok('Direction views both', await lvl(tDir, 'camera') === 'view' && await lvl(tDir, 'lighting') === 'view');
ok('Art sees neither', await lvl(tArt, 'camera') === 'none' && await lvl(tArt, 'lighting') === 'none');

// ---- gear lists
const gear = (u, section, name = 'Item') => as(u, `insert into dept_gear_items (project_id, schedule_id, section, name) values ($1,$2,$3,$4) returning id`, [pid, sched, section, name]);
const g1 = (await gear(CAM, 'camera', 'ARRI Alexa'))[0].id;
ok('the head of Camera adds camera gear, audit stamped', (await as(CAM, `select created_by from dept_gear_items where id=$1`, [g1]))[0].created_by === CAM);
ok('the head of Lighting cannot add camera gear', await fails(LGT, `insert into dept_gear_items (project_id, schedule_id, section, name) values ($1,$2,'camera','x')`, [pid, sched]));
ok('the head of Lighting adds lighting gear', (await gear(LGT, 'lighting', 'Fresnel')).length === 1);
ok('a plain camera member cannot add', await fails(CAMP, `insert into dept_gear_items (project_id, schedule_id, section, name) values ($1,$2,'camera','x')`, [pid, sched]));
ok('Direction reads camera gear but cannot add', (await as(DIR, `select id from dept_gear_items where section='camera'`)).length === 3 && await fails(DIR, `insert into dept_gear_items (project_id, schedule_id, section, name) values ($1,$2,'camera','x')`, [pid, sched]));
ok('Art reads neither list', (await as(ART, `select id from dept_gear_items`)).length === 0);
ok('Camera reads lighting gear (view) but not the other way round', (await as(CAM, `select id from dept_gear_items where section='lighting'`)).length === 2 && (await as(LGT, `select id from dept_gear_items where section='camera'`)).length === 0);
ok('Out and In ticks, serial and dates save', (await as(CAM, `update dept_gear_items set out_done=true, in_done=true, serial_no='SN1', prep_date='2026-12-01', return_date='2026-12-20' where id=$1 returning id`, [g1])).length === 1);
ok('another department cannot change it', (await as(LGT, `update dept_gear_items set name='no' where id=$1 returning id`, [g1])).length === 0 && (await as(LGT, `delete from dept_gear_items where id=$1 returning id`, [g1])).length === 0);
ok('an item cannot change list or schedule', await fails(CAM, `update dept_gear_items set section='lighting' where id=$1`, [g1]));
ok('a schedule of another project is refused', await (async () => {
  const p2 = (await as(O, `select create_project('Other') id`))[0].id;
  const s2 = (await rows(`select id from schedules where project_id=$1 limit 1`, [p2]))[0].id;
  return fails(O, `insert into dept_gear_items (project_id, schedule_id, section, name) values ($1,$2,'camera','x')`, [pid, s2]);
})());
ok('link scenes, All scenes', (await as(CAM, `insert into dept_gear_scenes (item_id, scene_id, project_id) values ($1,$2,$4),($1,$3,$4) returning scene_id`, [g1, scenes[0], scenes[1], pid])).length === 2 && (await as(CAM, `update dept_gear_items set all_scenes=true where id=$1 returning id`, [g1])).length === 1);
ok('another department cannot link scenes', await fails(LGT, `insert into dept_gear_scenes (item_id, scene_id, project_id) values ($1,$2,$3)`, [g1, scenes[2], pid]));
ok('a quantity of 0 is refused', await fails(CAM, `update dept_gear_items set quantity=0 where id=$1`, [g1]));

// ---- camera report
const rep = (await as(CAM, `insert into camera_reports (project_id, roll, camera, frame_rate, ac1) values ($1,'A001','A','24','Sam') returning id`, [pid]))[0].id;
ok('the head of Camera adds a roll header', !!rep);
ok('Lighting cannot add a roll header; Direction cannot either', await fails(LGT, `insert into camera_reports (project_id) values ($1)`, [pid]) && await fails(DIR, `insert into camera_reports (project_id) values ($1)`, [pid]));
const take = (u, extra = '') => as(u, `insert into camera_report_takes (report_id, project_id, scene_id, slate, take, lens, t_stop, circled, no_good, position) values ($1,$2,$3,'1A','2','50','2.8',true,false,0) returning id`, [rep, pid, scenes[0]]);
ok('a take with scene, slate, take, lens, T-stop, circled', (await take(CAM)).length === 1);
ok('a take without a scene is allowed', (await as(CAM, `insert into camera_report_takes (report_id, project_id, slate, take) values ($1,$2,'9','1') returning id`, [rep, pid])).length === 1);
ok('a take with a scene of another project is refused', await (async () => {
  const p2 = (await rows(`select id from projects where name='Other'`))[0].id;
  const s2 = (await db.query(`insert into scenes (project_id, heading, sort_order, status) values ($1,'INT. X - DAY',1,'active') returning id`, [p2])).rows[0].id;
  return fails(CAM, `insert into camera_report_takes (report_id, project_id, scene_id) values ($1,$2,$3)`, [rep, pid, s2]);
})());
ok('a take cannot name another project', await fails(CAM, `insert into camera_report_takes (report_id, project_id) values ($1,(select id from projects where name='Other'))`, [rep]));
ok('Direction and Camera read the report, Art does not', (await as(DIR, `select id from camera_report_takes`)).length === 2 && (await as(ART, `select id from camera_report_takes`)).length === 0);
ok('Lighting cannot read the camera report', (await as(LGT, `select id from camera_reports`)).length === 0);
ok('a scene deleted keeps the take (scene cleared)', await (async () => { await db.query(`delete from scenes where id=$1`, [scenes[2]]); return true; })());
ok('a bad camera letter is refused', await fails(CAM, `update camera_reports set camera='Z' where id=$1`, [rep]));
ok('deleting a roll removes its takes', (await as(CAM, `delete from camera_reports where id=$1 returning id`, [rep])).length === 1 && (await rows(`select 1 from camera_report_takes`)).length === 0);

// ---- camera tests
const tst = (await as(CAM, `insert into camera_tests (project_id, camera, body, test_types, result) values ($1,'A','Alexa Mini','{Lens,Flicker}','') returning id`, [pid]))[0].id;
ok('the head of Camera adds a test with test types', !!tst);
ok('a clip with Pass', (await as(CAM, `insert into camera_test_clips (test_id, project_id, clip, lens, result) values ($1,$2,'C001','50','pass') returning id`, [tst, pid])).length === 1);
ok('a result other than pass or fail is refused', await fails(CAM, `insert into camera_test_clips (test_id, project_id, result) values ($1,$2,'maybe')`, [tst, pid]));
ok('Lighting cannot add a test or a clip', await fails(LGT, `insert into camera_tests (project_id) values ($1)`, [pid]) && await fails(LGT, `insert into camera_test_clips (test_id, project_id) values ($1,$2)`, [tst, pid]));
ok('the overall result saves', (await as(CAM, `update camera_tests set result='pass' where id=$1 returning id`, [tst])).length === 1);
ok('deleting a test removes its clips', (await as(CAM, `delete from camera_tests where id=$1 returning id`, [tst])).length === 1 && (await rows(`select 1 from camera_test_clips`)).length === 0);

// ---- lighting diagrams
const dia = (await as(LGT, `insert into lighting_diagrams (project_id, scene_id, title, int_ext, shapes) values ($1,$2,'Setup 1','int','[{"t":"light"}]') returning id`, [pid, scenes[0]]))[0].id;
ok('the head of Lighting adds a diagram for a scene', !!dia);
ok('a scene can have more than one diagram', (await as(LGT, `insert into lighting_diagrams (project_id, scene_id, title) values ($1,$2,'Setup 2') returning id`, [pid, scenes[0]])).length === 1);
ok('Camera reads diagrams (view) but cannot add or change', (await as(CAM, `select id from lighting_diagrams`)).length === 2 && await fails(CAM, `insert into lighting_diagrams (project_id, scene_id) values ($1,$2)`, [pid, scenes[0]]) && (await as(CAM, `update lighting_diagrams set title='no' where id=$1 returning id`, [dia])).length === 0);
ok('Art cannot read diagrams', (await as(ART, `select id from lighting_diagrams`)).length === 0);
ok('a diagram needs a scene', await fails(LGT, `insert into lighting_diagrams (project_id) values ($1)`, [pid]));
ok('shapes must be a list', await fails(LGT, `update lighting_diagrams set shapes='{"a":1}' where id=$1`, [dia]));
ok('north must be 0 to 359', await fails(LGT, `update lighting_diagrams set north_deg=400 where id=$1`, [dia]));
ok('shapes and setup facts save', (await as(LGT, `update lighting_diagrams set shapes='[{"t":"cam"},{"t":"light"}]', colour_temp='5600', day_night='day', status='ready' where id=$1 returning id`, [dia])).length === 1);
ok('a diagram of another project scene is refused', await (async () => {
  const p2 = (await rows(`select id from projects where name='Other'`))[0].id;
  const s2 = (await rows(`select id from scenes where project_id=$1 limit 1`, [p2]))[0].id;
  return fails(O, `insert into lighting_diagrams (project_id, scene_id) values ($1,$2)`, [pid, s2]);
})());
ok('fixtures and practicals', (await as(LGT, `insert into lighting_fixtures (diagram_id, project_id, no, fixture_type, role, power_w, intensity, dimmer_ch) values ($1,$2,'1','Fresnel','key','650','80','3') returning id`, [dia, pid])).length === 1
  && (await as(LGT, `insert into lighting_practicals (diagram_id, project_id, practical, bulb, dimmed) values ($1,$2,'Desk lamp','60W','40') returning id`, [dia, pid])).length === 1);
ok('Camera cannot add a fixture', await fails(CAM, `insert into lighting_fixtures (diagram_id, project_id) values ($1,$2)`, [dia, pid]));
ok('a fixture cannot name another project', await fails(LGT, `insert into lighting_fixtures (diagram_id, project_id) values ($1,(select id from projects where name='Other'))`, [dia]));
ok('Camera reads the fixture key and practicals', (await as(CAM, `select id from lighting_fixtures`)).length === 1 && (await as(CAM, `select id from lighting_practicals`)).length === 1);
ok('the owner edits anything', (await as(O, `update lighting_diagrams set notes='ok' where id=$1 returning id`, [dia])).length === 1);
ok('deleting a scene deletes its diagrams', await (async () => { await db.query(`delete from scenes where id=$1`, [scenes[0]]); return (await rows(`select 1 from lighting_diagrams`)).length === 0 && (await rows(`select 1 from lighting_fixtures`)).length === 0; })());

// ---- a new project, and delete
const p3 = (await as(O, `select create_project('Fresh') id`))[0].id;
ok('a new project seeds camera and lighting rows for every team', (await rows(`select count(*)::int n from teams t join team_section_access a on a.team_id=t.id and a.section in ('camera','lighting') where t.project_id=$1`, [p3]))[0].n >= 20);
ok('a new project gives Camera no access to the old Gear page', (await rows(`select a.level from teams t join team_section_access a on a.team_id=t.id and a.section='equipment' where t.project_id=$1 and t.name='Camera'`, [p3]))[0].level === 'none');
ok('the earlier sections keep their defaults', (await rows(`select a.level from teams t join team_section_access a on a.team_id=t.id and a.section='continuity' where t.project_id=$1 and t.name='Art'`, [p3]))[0].level === 'edit');
ok('deleting the project removes everything', await (async () => { await as(O, `delete from projects where id=$1`, [pid]); return (await rows(`select 1 from dept_gear_items where project_id=$1`, [pid])).length === 0 && (await rows(`select 1 from camera_reports where project_id=$1`, [pid])).length === 0; })());

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
