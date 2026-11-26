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
const [s1, s2, s3] = [await shot(sc1, 10, 'Wide'), await shot(sc1, 20, 'Close'), await shot(sc1, 30, 'Insert')];
const s4 = await shot(sc2, 10, 'Garden wide');
await db.query(`insert into schedule_shots (schedule_id, shot_id, project_id, day_id) values ($1,$2,$3,$4)`, [sid, s3, pid, d2]);

// ---- where a shot is shot
const dayOf = async (s) => (await rows(`select shot_day($1) d`, [s]))[0].d;
ok('a shot follows its scene to the scene day', await dayOf(s1) === d1 && await dayOf(s2) === d1);
ok('a shot with its own day uses it', await dayOf(s3) === d2);
ok('a shot in a scene on day 2 is on day 2', await dayOf(s4) === d2);

// ---- statuses
ok('Direction can mark a shot skipped by hand', (await as(DIR, `update shots set status='skipped' where id=$1 returning status`, [s4]))[0].status === 'skipped');
await as(DIR, `update shots set status='planned' where id=$1`, [s4]);
ok('a view-only team cannot change a status', (await as(CAM, `update shots set status='done' where id=$1 returning 1`, [s1])).length === 0);

// ---- camera takes belong to shots
const rep = (await as(CAM, `insert into camera_reports (project_id, roll, camera) values ($1,'A001','A') returning id`, [pid]))[0].id;
const take = async (shotId, n, ok_, ng) => as(CAM, `insert into camera_report_takes (report_id, project_id, scene_id, shot_id, slate, take, circled, no_good, notes) values ($1,$2,$3,$4,'1',$5,$6,$7,'n') returning id`, [rep, pid, sc1, shotId, n, ok_, ng]);
await take(s1, '1', false, true); await take(s1, '2', true, false);
ok('a take can be linked to a shot', (await rows(`select count(*)::int n from camera_report_takes where shot_id=$1`, [s1]))[0].n === 2);
ok('a take cannot point at a shot of another project', await fails(CAM, `insert into camera_report_takes (report_id, project_id, shot_id) values ($1,$2,$3)`, [rep, pid, '00000000-0000-0000-0000-000000000000']));

// ---- wrapping day 1
await as(DIR, `update shots set status='done', ok_take='2', report_comment='Take 2 is the one' where id=$1`, [s1]);
const labels = JSON.stringify({ [s1]: '1-1', [s2]: '1-2', [s3]: '1-3', [s4]: '2-1' });
const slabels = JSON.stringify({ [sc1]: '1', [sc2]: '2' });
ok('a view-only team cannot wrap a day', await fails(CAM, `select wrap_day($1,'18:00','n',$2::jsonb,$3::jsonb)`, [d1, labels, slabels], 'not_allowed'));
ok('an outsider cannot wrap a day', await fails(X, `select wrap_day($1,'18:00','n',$2::jsonb,$3::jsonb)`, [d1, labels, slabels], 'not_allowed'));
ok('a bad wrap time is refused', await fails(DIR, `select wrap_day($1,'25:99','n',$2::jsonb,$3::jsonb)`, [d1, labels, slabels], 'bad_time'));
const rid = (await as(DIR, `select wrap_day($1,'18:10','Good day',$2::jsonb,$3::jsonb) r`, [d1, labels, slabels]))[0].r;
ok('wrapping creates the report row for that date', (await rows(`select report_date::text d, wrap_time, notes from progress_reports where id=$1`, [rid]))[0].d === '2026-03-02');
ok('every shot of the day is in the report', (await rows(`select count(*)::int n from progress_report_shots where report_id=$1`, [rid]))[0].n === 2);
ok('the shot still planned became skipped', (await rows(`select status from shots where id=$1`, [s2]))[0].status === 'skipped');
ok('the shot already done stays done', (await rows(`select status from shots where id=$1`, [s1]))[0].status === 'done');
const line = (await rows(`select outcome, ok_take, comment, label, scene_label, jsonb_array_length(takes) n from progress_report_shots where shot_id=$1`, [s1]))[0];
ok('the report keeps the outcome, OK take, comment and labels', line.outcome === 'done' && line.ok_take === '2' && line.comment === 'Take 2 is the one' && line.label === '1-1' && line.scene_label === '1');
ok('the report holds the takes of the shot with their OK and NG marks', line.n === 2 && (await rows(`select takes->0->>'ng' ng, takes->1->>'ok' ok from progress_report_shots where shot_id=$1`, [s1]))[0].ng === 'true');
ok('the skipped shot is recorded as skipped', (await rows(`select outcome from progress_report_shots where shot_id=$1`, [s2]))[0].outcome === 'skipped');
ok('a day cannot be wrapped twice', await fails(DIR, `select wrap_day($1,'18:10','',$2::jsonb,$3::jsonb)`, [d1, labels, slabels], 'already_wrapped'));
ok('Direction reads the report, an outsider does not', (await as(DIR, `select id from progress_reports`)).length === 1 && (await as(X, `select id from progress_reports`)).length === 0);
ok('nobody writes the report directly', await fails(DIR, `update progress_reports set notes='x' where id=$1`, [rid]) || (await as(DIR, `update progress_reports set notes='x' where id=$1 returning 1`, [rid])).length === 0);

// ---- the lock on a wrapped day
ok('the status of a wrapped day cannot change', await fails(DIR, `update shots set status='dropped' where id=$1`, [s1], 'day_wrapped'));
ok('the OK take of a wrapped day cannot change', await fails(DIR, `update shots set ok_take='1' where id=$1`, [s1], 'day_wrapped'));
ok('the report comment of a wrapped day cannot change', await fails(DIR, `update shots set report_comment='x' where id=$1`, [s1], 'day_wrapped'));
ok('other fields of the shot still change in the Shots section', (await as(DIR, `update shots set description='Wide again' where id=$1 returning 1`, [s1])).length === 1);
ok('a shot of another day is not locked', (await as(DIR, `update shots set ok_take='1' where id=$1 returning 1`, [s4])).length === 1);

// ---- reopening
ok('a view-only team cannot reopen a day', await fails(CAM, `select reopen_day($1)`, [d1], 'not_allowed'));
ok('Direction reopens the day', (await as(DIR, `select reopen_day($1)`, [d1])).length === 1 && (await rows(`select count(*)::int n from progress_reports`))[0].n === 0);
ok('its skipped shot goes back to planned', (await rows(`select status from shots where id=$1`, [s2]))[0].status === 'planned');
ok('the done shot stays done and can be changed again', (await rows(`select status from shots where id=$1`, [s1]))[0].status === 'done' && (await as(DIR, `update shots set ok_take='3' where id=$1 returning 1`, [s1])).length === 1);
ok('an unwrapped day cannot be reopened', await fails(DIR, `select reopen_day($1)`, [d1], 'not_wrapped'));
const rid2 = (await as(DIR, `select wrap_day($1,'18:30','',$2::jsonb,$3::jsonb) r`, [d1, labels, slabels]))[0].r;
ok('wrapping again skips the planned shot again', (await rows(`select status from shots where id=$1`, [s2]))[0].status === 'skipped' && (await rows(`select ok_take from progress_report_shots where shot_id=$1`, [s1]))[0].ok_take === '3');

// ---- day 2: a shot with its own day is part of that day
const rid3 = (await as(DIR, `select wrap_day($1,'17:00','',$2::jsonb,$3::jsonb) r`, [d2, labels, slabels]))[0].r;
ok('day 2 holds its scene shot and the shot moved to it', (await rows(`select count(*)::int n from progress_report_shots where report_id=$1 and shot_id in ($2,$3)`, [rid3, s3, s4]))[0].n === 2);
ok('their labels and order are kept', (await rows(`select string_agg(label, ',' order by position) l from progress_report_shots where report_id=$1`, [rid3]))[0].l === '2-1,1-3' || (await rows(`select string_agg(label, ',' order by position) l from progress_report_shots where report_id=$1`, [rid3]))[0].l === '1-3,2-1');

// ---- the Files zip
const zip = `${pid}/progress-report.zip`;
ok('the people who wrap can write the progress report file', !(await fails(DIR, `insert into storage.objects (bucket_id, name) values ('progress-reports',$1)`, [zip])));
ok('a view-only team cannot', await fails(CAM, `insert into storage.objects (bucket_id, name) values ('progress-reports',$1)`, [`${pid}/other.zip`]));
ok('whoever views Files can read it, an outsider cannot', (await as(O, `select name from storage.objects where bucket_id='progress-reports'`)).length === 1 && (await as(X, `select name from storage.objects where bucket_id='progress-reports'`)).length === 0);
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
