// Progress report (migrations 0070 and 0071): the skipped status, wrapping and reopening a day, the lock on a wrapped day, camera takes linked to shots.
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
for (const f of process.argv.slice(2)) await db.exec(fs.readFileSync(f, 'utf8'));
let pass = 0, fail = 0;
const ok = (n, c) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`); };
async function as(uid, sql, p = []) { await db.exec('set role authenticated'); await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [uid]); try { return (await db.query(sql, p)).rows } finally { await db.exec('reset role') } }
const fails = async (u, sql, p = [], m) => { try { await as(u, sql, p); return false } catch (e) { return m ? String(e.message).includes(m) : true } };
const rows = async (sql, p = []) => (await db.query(sql, p)).rows;
const mk = async (n) => (await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1,$2) returning id`, [`${n}@example.com`, JSON.stringify({ display_name: n })])).rows[0].id;
const [O, DIR, CAM, X] = await Promise.all(['owner', 'dirhead', 'camhead', 'outsider'].map(mk));
const pid = (await as(O, `select create_project('Progress') id`))[0].id;
const team = async (n) => (await rows(`select id from teams where project_id=$1 and name=$2`, [pid, n]))[0].id;
const [tDir, tCam] = [await team('Direction'), await team('Camera')];
const join = async (u, t) => { await db.query(`insert into members (project_id, account_id, role) values ($1,$2,'member')`, [pid, u]); await db.query(`insert into member_teams (member_id, team_id, is_hod) select m.id, $3, true from members m where m.project_id=$1 and m.account_id=$2`, [pid, u, t]); };
await join(DIR, tDir); await join(CAM, tCam);
await db.query(`update team_section_access set level='edit' where team_id=$1 and section in ('shots','call_sheets')`, [tDir]);
await db.query(`update team_section_access set level='view' where team_id=$1 and section in ('shots','call_sheets')`, [tCam]);
await db.query(`update team_section_access set level='edit' where team_id=$1 and section='camera'`, [tCam]);
const sid = (await as(O, `insert into schedules (project_id, name, start_date, end_date) values ($1,'Block 01','2026-03-02','2026-03-06') returning id`, [pid]))[0].id;
const day = async (d) => (await as(O, `insert into shoot_days (project_id, schedule_id, day_date) values ($1,$2,$3) returning id`, [pid, sid, d]))[0].id;
const [d1, d2] = [await day('2026-03-02'), await day('2026-03-03')];
const scene = async (n, h, o) => (await rows(`insert into scenes (project_id, display_number, heading, sort_order, status) values ($1,$2,$3,$4,'active') returning id`, [pid, n, h, o]))[0].id;
const [sc1, sc2] = [await scene('1', 'INT. KITCHEN - DAY', 10), await scene('2', 'EXT. GARDEN - DAY', 20)];
await db.query(`insert into schedule_scenes (schedule_id, scene_id, project_id, day_id) values ($1,$2,$3,$4), ($1,$5,$3,$6)`, [sid, sc1, pid, d1, sc2, d2]);
const shot = async (sc, pos, d) => (await as(DIR, `insert into shots (project_id, scene_id, team_id, position, description) values ($1,$2,$3,$4,$5) returning id`, [pid, sc, tDir, pos, d]))[0].id;
const [s1, s2] = [await shot(sc1, 10, 'Wide'), await shot(sc1, 20, 'Close')];
const s4 = await shot(sc2, 10, 'Garden wide');
await db.query(`insert into schedule_shots (schedule_id, shot_id, project_id, day_id) values ($1,$2,$3,$4)`, [sid, s2, pid, d2]);
const ins = (u, day, scene, parent, kind, label, extra = '') => as(u, `insert into day_shots (project_id, day_id, scene_id, parent_shot_id, kind, label, description${extra ? ', ' + extra.split('=')[0] : ''}) values ($1,$2,$3,$4,$5,$6,'Hand insert'${extra ? ', ' + extra.split('=')[1] : ''}) returning id`, [pid, day, scene, parent, kind, label]);

// ---- adding
const p1 = (await ins(DIR, d1, sc1, s1, 'pickup', 'hand insert'))[0].id;
ok('Direction adds a pickup of a shot', Boolean(p1));
const p2 = (await ins(DIR, d1, sc1, s1, 'pickup', 'last line'))[0].id;
ok('one shot can have many pickups', (await rows(`select count(*)::int n from day_shots where parent_shot_id=$1`, [s1]))[0].n === 2);
const e1 = (await ins(DIR, d1, sc2, null, 'extra', '9X'))[0].id;
ok('an extra shot comes from any scene, whatever the schedule says', Boolean(e1) && (await rows(`select shot_day($1) d`, [s4]))[0].d === d2);
ok('a pickup needs its parent and an extra has none', await fails(DIR, `insert into day_shots (project_id, day_id, scene_id, kind, label) values ($1,$2,$3,'pickup','x')`, [pid, d1, sc1]) && await fails(DIR, `insert into day_shots (project_id, day_id, scene_id, parent_shot_id, kind, label) values ($1,$2,$3,$4,'extra','x')`, [pid, d1, sc1, s1]));
ok('the text after the number is required', await fails(DIR, `insert into day_shots (project_id, day_id, scene_id, parent_shot_id, kind, label) values ($1,$2,$3,$4,'pickup','  ')`, [pid, d1, sc1, s1]));
ok('a pickup must be of a shot in its own scene', await fails(DIR, `insert into day_shots (project_id, day_id, scene_id, parent_shot_id, kind, label) values ($1,$2,$3,$4,'pickup','x')`, [pid, d1, sc2, s1], 'not in this scene'));
ok('a view-only team cannot add one', await fails(CAM, `insert into day_shots (project_id, day_id, scene_id, parent_shot_id, kind, label) values ($1,$2,$3,$4,'pickup','x')`, [pid, d1, sc1, s1]));
ok('an outsider cannot add or read', await fails(X, `insert into day_shots (project_id, day_id, scene_id, parent_shot_id, kind, label) values ($1,$2,$3,$4,'pickup','x')`, [pid, d1, sc1, s1]) && (await as(X, `select id from day_shots`)).length === 0);
ok('whoever views call sheets reads them', (await as(CAM, `select id from day_shots`)).length === 3);
ok('pickups never appear in the shots table', (await rows(`select count(*)::int n from shots where project_id=$1`, [pid]))[0].n === 3);
ok('the day, scene and parent cannot be moved', await fails(DIR, `update day_shots set day_id=$2 where id=$1`, [p1, d2], 'keeps its day'));

// ---- status and edits
ok('a pickup has its own status', (await as(DIR, `update day_shots set status='done', ok_take='2' where id=$1 returning status`, [p1]))[0].status === 'done' && (await rows(`select status from shots where id=$1`, [s1]))[0].status === 'planned');
ok('a view-only team cannot change it', (await as(CAM, `update day_shots set status='done' where id=$1 returning 1`, [p2])).length === 0);

// ---- camera takes
const rep = (await as(CAM, `insert into camera_reports (project_id, roll, camera) values ($1,'A001','A') returning id`, [pid]))[0].id;
const tk = (await as(CAM, `insert into camera_report_takes (report_id, project_id, scene_id, day_shot_id, shot_label, slate, take, circled, notes) values ($1,$2,$3,$4,'1-1-hand insert','1','1',true,'good') returning id`, [rep, pid, sc1, p1]))[0].id;
ok('a camera take can name a pickup', (await rows(`select count(*)::int n from camera_report_takes where day_shot_id=$1`, [p1]))[0].n === 1);
ok('a take cannot name a shot that does not exist', await fails(CAM, `insert into camera_report_takes (report_id, project_id, day_shot_id) values ($1,$2,$3)`, [rep, pid, '00000000-0000-0000-0000-000000000000']));

// ---- wrapping
const labels = JSON.stringify({ [s1]: '1-1', [s2]: '1-2', [p1]: '1-1-hand insert', [p2]: '1-1-last line', [e1]: '9X' });
const slabels = JSON.stringify({ [sc1]: '1', [sc2]: '2' });
const rid = (await as(DIR, `select wrap_day($1,'18:00','',$2::jsonb,$3::jsonb) r`, [d1, labels, slabels]))[0].r;
const lines = await rows(`select label, outcome, is_pickup, ok_take, jsonb_array_length(takes) n from progress_report_shots where report_id=$1 and day_shot_id is not null order by label`, [rid]);
ok('the report has a line for each pickup and extra shot', lines.length === 3 && lines.every((l) => l.is_pickup));
ok('with their own number, outcome and takes', lines.find((l) => l.label === '1-1-hand insert').outcome === 'done' && lines.find((l) => l.label === '1-1-hand insert').n === 1 && lines.find((l) => l.label === '9X').outcome === 'skipped');
ok('the planned pickup became skipped at the wrap', (await rows(`select status from day_shots where id=$1`, [p2]))[0].status === 'skipped');
ok('the normal shot of the day is still in the report as before', (await rows(`select count(*)::int n from progress_report_shots where report_id=$1 and shot_id=$2`, [rid, s1]))[0].n === 1);
ok('a wrapped day is locked for pickups: no change', await fails(DIR, `update day_shots set ok_take='5' where id=$1`, [p1], 'day_wrapped'));
ok('no delete', await fails(DIR, `delete from day_shots where id=$1`, [p1], 'day_wrapped'));
ok('no new one', await fails(DIR, `insert into day_shots (project_id, day_id, scene_id, parent_shot_id, kind, label) values ($1,$2,$3,$4,'pickup','late')`, [pid, d1, sc1, s1], 'day_wrapped'));
ok('another day is not locked', (await ins(DIR, d2, sc1, s1, 'pickup', 'other day')).length === 1);

// ---- reopening
await as(DIR, `select reopen_day($1)`, [d1]);
ok('reopening puts the skipped pickup back to planned', (await rows(`select status from day_shots where id=$1`, [p2]))[0].status === 'planned');
ok('the done pickup stays done', (await rows(`select status from day_shots where id=$1`, [p1]))[0].status === 'done');

// ---- deleting
await as(DIR, `delete from day_shots where id=$1`, [p2]);
ok('a pickup added by mistake is deleted and gone', (await rows(`select count(*)::int n from day_shots where id=$1`, [p2]))[0].n === 0);
await as(DIR, `delete from day_shots where id=$1`, [p1]);
const kept = (await rows(`select day_shot_id, shot_label from camera_report_takes where id=$1`, [tk]))[0];
ok('its camera take stays and keeps the shot number as text', kept.day_shot_id === null && kept.shot_label === '1-1-hand insert');
const p3 = (await ins(DIR, d1, sc1, s1, 'pickup', 'again'))[0].id;
await as(DIR, `delete from shots where id=$1`, [s1]);
ok('deleting the parent shot deletes its pickups', (await rows(`select count(*)::int n from day_shots where id=$1`, [p3]))[0].n === 0);
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
