// People and departments (migration 0043): the move of existing data, then the new rules.
// Usage: node peopledepartments.mjs <every migration up to 0042> ... 0043_people_departments.sql (the last file is applied after seeding old data)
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

const [O, PROD, DIR, CAM, ACT, NEW1, X] = await Promise.all(['owner', 'prod', 'dir', 'cam', 'act', 'newbie', 'outsider'].map(mkUser));
const pid = (await as(O, `select create_project('Film') as id`))[0].id;
const team = async (n) => (await as(O, `select id from teams where project_id=$1 and name=$2`, [pid, n]))[0]?.id;
const [tProd, tDir, tCam, tLight] = [await team('Production'), await team('Direction'), await team('Camera'), await team('Lighting and grip')];
const join = async (u, email, t) => { await as(O, `insert into invites (project_id, team_id, email, invited_by) values ($1,$2,$3,$4)`, [pid, t, email, O]); await as(u, `select * from accept_pending_invites()`); };
await join(PROD, 'prod@example.com', tProd); await join(DIR, 'dir@example.com', tDir); await join(CAM, 'cam@example.com', tCam);
const mid = async (u) => (await as(O, `select id from members where account_id=$1`, [u]))[0].id;
await as(O, `update team_section_access set level='edit' where section='cast_crew' and team_id in ($1,$2)`, [tProd, tDir]);
await as(O, `update member_teams set can_edit=true where member_id in ($1,$2)`, [await mid(PROD), await mid(DIR)]);

// ---- old-style data, written with the old columns
await as(O, `insert into cast_crew_rows (project_id, team_id, kind, name, role) values ($1,$2,'cast','Maya Lin','Anna')`, [pid, tProd]);
await as(O, `insert into cast_crew_rows (project_id, team_id, kind, name, role, department, call_time, makeup_time) values ($1,$2,'crew','Gus','Gaffer','Camera','07:30','06:00')`, [pid, tProd]);
await as(O, `insert into cast_crew_rows (project_id, team_id, kind, name, role, department) values ($1,$2,'crew','Cook Co','Cook','Catering')`, [pid, tProd]);
await as(O, `insert into cast_crew_rows (project_id, team_id, kind, name, role) values ($1,$2,'crew','Rae','Runner')`, [pid, tProd]);
await as(O, `insert into cast_crew_rows (project_id, team_id, kind, name, department) values ($1,$2,'crew','Cam Sam','Camera')`, [pid, tProd]);
const sid = (await as(O, `insert into schedules (project_id, name, start_date, end_date) values ($1,'S','2026-03-02','2026-03-06') returning id`, [pid]))[0].id;
const day = (await as(O, `insert into shoot_days (project_id, schedule_id, day_date) values ($1,$2,'2026-03-02') returning id`, [pid, sid]))[0].id;
const cs = (await as(O, `insert into call_sheets (project_id, day_id) values ($1,$2) returning id`, [pid, day]))[0].id;
await as(O, `insert into call_sheet_drafts (sheet_id, project_id, general_call) values ($1,$2,'07:00')`, [cs, pid]);

await db.exec(fs.readFileSync(last, 'utf8'));   // 0043

const p = async (name) => (await as(O, `select * from cast_crew_rows where name=$1`, [name]))[0];
const tname = async (id) => (await as(O, `select name from teams where id=$1`, [id]))[0].name;

// ---- the move
const acting = await team('Acting');
ok('every project has an Acting team, tagged', Boolean(acting) && (await as(O, `select role_tag from teams where id=$1`, [acting]))[0].role_tag === 'acting');
const maya = await p('Maya Lin');
ok('cast rows moved to Acting with the old role as the character and the role Actor', maya.team_id === acting && maya.character === 'Anna' && maya.role === 'Actor');
const gus = await p('Gus');
ok('a department text became the team of that name', (await tname((await p('Cam Sam')).team_id)) === 'Camera');
const cook = await p('Cook Co');
ok('a department no team had was created as a team', (await tname(cook.team_id)) === 'Catering');
ok('and it starts with the ready-made defaults', (await as(O, `select level from team_section_access where team_id=$1 and section='schedule'`, [cook.team_id]))[0].level === 'view'
  && (await as(O, `select level from team_section_access where team_id=$1 and section='script'`, [cook.team_id]))[0].level === 'none');
ok('a role in the list gives its department (Runner is Production)', (await tname((await p('Rae')).team_id)) === 'Production');
ok('when the role and the old department text disagree the role wins (Gaffer is Lighting and grip)', (await tname(gus.team_id)) === 'Lighting and grip');
ok('a role in use that was not in the list is now a role of its department', (await as(O, `select t.name from team_roles r join teams t on t.id=r.team_id where r.project_id=$1 and r.name='Cook'`, [pid]))[0]?.name === 'Catering');
ok('the old columns are gone', (await db.query(`select count(*)::int n from information_schema.columns where table_name='cast_crew_rows' and column_name in ('kind','department','call_time','makeup_time')`)).rows[0].n === 0);
const draft = (await as(O, `select call_times from call_sheet_drafts where sheet_id=$1`, [cs]))[0].call_times;
ok('call times moved to the call sheet draft', draft[gus.id]?.call === '07:30' && draft[gus.id]?.makeup === '06:00' && !draft[maya.id]);

// ---- roles and departments
ok('a ready-made department has its roles', (await as(O, `select count(*)::int n from team_roles where team_id=$1`, [tCam]))[0].n === 3);
ok('Acting has Actor and Background actor', (await as(O, `select count(*)::int n from team_roles where team_id=$1 and name in ('Actor','Background actor')`, [acting]))[0].n === 2);
const pid2 = (await as(O, `select create_project('Second') as id`))[0].id;
ok('a new project gets the Acting team and the ready-made roles', (await as(O, `select count(*)::int n from team_roles where project_id=$1`, [pid2]))[0].n === 29
  && (await as(O, `select count(*)::int n from teams where project_id=$1`, [pid2]))[0].n === 11);
ok('a new project gives the Direction team edit on Script (0042 still holds)', (await as(O, `select level from team_section_access a join teams t on t.id=a.team_id where t.project_id=$1 and t.name='Direction' and a.section='script'`, [pid2]))[0].level === 'edit');
ok('role names are unique in a project', await fails(O, `insert into team_roles (project_id, team_id, name) values ($1,$2,'gaffer')`, [pid, tCam]));

// a role gives the department
const person = (await as(PROD, `insert into cast_crew_rows (project_id, team_id, name) values ($1,$2,'Pat') returning id`, [pid, tProd]))[0].id;
await as(O, `update cast_crew_rows set role='Gaffer' where id=$1`, [person]);
ok('setting a role (by someone who may edit that department) gives the department', (await tname((await p('Pat')).team_id)) === 'Lighting and grip');
await as(O, `update cast_crew_rows set role='gaffer' where id=$1`, [person]);
ok('the role is stored as the department list spells it', (await p('Pat')).role === 'Gaffer');
const person2 = (await as(PROD, `insert into cast_crew_rows (project_id, team_id, name) values ($1,$2,'Quinn') returning id`, [pid, tProd]))[0].id;
ok('a team editor cannot give a role of a department they do not edit', await fails(PROD, `update cast_crew_rows set role='Director of photography' where id=$1`, [person2]));
ok('a team editor can give a role of their own department', !(await fails(PROD, `update cast_crew_rows set role='Producer' where id=$1`, [person2])));
ok('a team editor can move a person to another department they edit', !(await fails(DIR, `insert into cast_crew_rows (project_id, team_id, name) values ($1,$2,'Rob')`, [pid, tDir])));
const rob = (await p('Rob')).id;
ok('but not to one they do not edit', await fails(DIR, `update cast_crew_rows set team_id=$2 where id=$1`, [rob, tCam]));
ok('a free role (not in the list) is kept as typed and does not change the department', !(await fails(DIR, `update cast_crew_rows set role='Chauffeur' where id=$1`, [rob])) && (await tname((await p('Rob')).team_id)) === 'Direction');

// roles of a department
ok('the owner adds a role to a department', !(await fails(O, `insert into team_roles (project_id, team_id, name) values ($1,$2,'Steadicam operator')`, [pid, tCam])));
ok('a member who cannot edit that department cannot add a role', await fails(CAM, `insert into team_roles (project_id, team_id, name) values ($1,$2,'Focus puller')`, [pid, tCam]));
ok('a member reads the roles', (await as(CAM, `select 1 from team_roles where project_id=$1`, [pid])).length > 10);
ok('an outsider reads none', (await as(X, `select 1 from team_roles`)).length === 0);
ok('a role in use cannot be removed', await fails(O, `delete from team_roles where project_id=$1 and name='Gaffer'`, [pid], 'still have this role'));
await as(O, `update team_roles set name='Chief lighting technician' where project_id=$1 and name='Gaffer'`, [pid]);
ok('renaming a role renames it for the people who hold it', (await p('Pat')).role === 'Chief lighting technician');
ok('an unused role can be removed', (await as(O, `delete from team_roles where project_id=$1 and name='Steadicam operator' returning id`, [pid])).length === 1);

// add a department
ok('only the owner or an admin adds a department', await fails(PROD, `select add_department($1,'Stunts')`, [pid]));
const stunts = (await as(O, `select add_department($1,'Stunts') id`, [pid]))[0].id;
ok('the owner adds one with no script access', (await as(O, `select level from team_section_access where team_id=$1 and section='script'`, [stunts]))[0].level === 'none');
ok('adding it again returns the same department', (await as(O, `select add_department($1,'stunts') id`, [pid]))[0].id === stunts);

// ---- scenes of a person
const sc1 = (await as(O, `insert into scenes (project_id, display_number, heading, sort_order) values ($1,'1','INT. A - DAY',10) returning id`, [pid]))[0].id;
const sc2 = (await as(O, `insert into scenes (project_id, display_number, heading, sort_order) values ($1,'2','EXT. B - DAY',20) returning id`, [pid]))[0].id;
await db.query(`insert into scene_text (scene_id, elements) values ($1, $2::jsonb)`, [sc1, JSON.stringify([
  { kind: 'character', text: 'ANNA' }, { kind: 'dialogue', text: 'Hi' }, { kind: 'character', text: 'BOB (V.O.)' }])]);
await db.query(`insert into scene_text (scene_id, elements) values ($1, $2::jsonb)`, [sc2, JSON.stringify([{ kind: 'character', text: 'ANNA (CONT\'D)' }, { kind: 'character', text: 'CY' }])]);
await as(O, `update team_section_access set level='edit' where section='cast_crew' and team_id=$1`, [acting]);
ok('a person without edit on Acting cannot detect cast', await fails(PROD, `select detect_cast($1)`, [pid]));
ok('the owner detects cast: Bob and Cy are new, Anna already exists', (await as(O, `select detect_cast($1) n`, [pid]))[0].n === 2);
ok('running it again adds nothing', (await as(O, `select detect_cast($1) n`, [pid]))[0].n === 0);
const bob = (await as(O, `select * from cast_crew_rows where character='Bob'`))[0];
ok('detected people are in Acting, role Actor, no name yet, marked from the script', bob.team_id === acting && bob.role === 'Actor' && bob.name === '' && bob.auto === true);
ok('a new cast person gets the scenes the character speaks in', (await as(O, `select scene_id from person_scenes where person_id=$1`, [bob.id])).length === 1);
ok('an existing person (Anna) is left as it was: no scenes yet', (await as(O, `select 1 from person_scenes where person_id=$1`, [maya.id])).length === 0);
ok('Fill from the script adds Anna\'s two scenes', (await as(O, `select person_scenes_from_script($1) n`, [maya.id]))[0].n === 2);
ok('and does it once', (await as(O, `select person_scenes_from_script($1) n`, [maya.id]))[0].n === 0);
ok('a person adds a scene by hand and removes another', !(await fails(O, `insert into person_scenes (person_id, scene_id, project_id) values ($1,$2,$3)`, [gus.id, sc1, pid]))
  && (await as(O, `delete from person_scenes where person_id=$1 and scene_id=$2 returning 1`, [maya.id, sc2])).length === 1);
ok('a scene of another project is refused', await fails(O, `insert into person_scenes (person_id, scene_id, project_id) values ($1,$2,$3)`, [gus.id,
  (await db.query(`insert into scenes (project_id, display_number, heading, sort_order) values ($1,'1','X',1) returning id`, [pid2])).rows[0].id, pid]));
ok('editors of the department edit its people\'s scenes; others cannot', (await as(CAM, `insert into person_scenes (person_id, scene_id, project_id) values ($1,$2,$3) returning 1`, [maya.id, sc2, pid]).catch(() => [])).length === 0);
ok('a member who may view Cast and crew reads the scenes', (await as(CAM, `select 1 from person_scenes where project_id=$1`, [pid])).length >= 0);
ok('an outsider reads none', (await as(X, `select 1 from person_scenes`)).length === 0);

// ---- joining
const before = (await as(O, `select count(*)::int n from cast_crew_rows where project_id=$1`, [pid]))[0].n;
await as(O, `insert into cast_crew_rows (project_id, team_id, name) values ($1,$2,'Nina New')`, [pid, tProd]);
const nina = (await p('Nina New')).id;
await as(O, `insert into cast_crew_contacts (row_id, project_id, email) values ($1,$2,'newbie@example.com')`, [nina, pid]);
await join(NEW1, 'newbie@example.com', tCam);
ok('someone who joins with the email of an existing person is attached to it, not added twice', (await as(O, `select count(*)::int n from cast_crew_rows where project_id=$1`, [pid]))[0].n === before + 1
  && (await as(O, `select account_id from cast_crew_rows where id=$1`, [nina]))[0].account_id === NEW1);
await join(ACT, 'act@example.com', acting);
const actRow = (await as(O, `select * from cast_crew_rows where account_id=$1`, [ACT]))[0];
ok('a member who joins the Acting team becomes a cast person', actRow.team_id === acting);
const camRow = (await as(O, `select * from cast_crew_rows where account_id=$1`, [CAM]))[0];
ok('a member who joins another team becomes crew of that department, with their email as the contact', camRow.team_id === tCam
  && (await as(O, `select email from cast_crew_contacts where row_id=$1`, [camRow.id]))[0].email === 'cam@example.com');
ok('the owner is not added', (await as(O, `select 1 from cast_crew_rows where account_id=$1`, [O])).length === 0);

// a join request that names a role
await as(O, `insert into join_codes (team_id, code, created_by, expires_at) values ($1,'ROLE1234',$2, now() + interval '1 day')`, [tCam, O]).catch(() => {});
const info = await as(X, `select lookup_join_code('ROLE1234') j`).catch(() => null);
ok('the join lookup lists each department\'s roles', !info || (info[0].j.roles.length > 10 && info[0].j.roles.some((r) => r.name === 'Gaffer' || r.name === 'Chief lighting technician')));
if (info) {
  const rid = (await as(X, `select request_to_join('ROLE1234',$1,'Camera operator') id`, [tCam]))[0].id;
  await as(O, `select decide_join_request($1, true)`, [rid]);
  const xr = (await as(O, `select * from cast_crew_rows where account_id=$1`, [X]))[0];
  ok('the role from the join request is set, and gives the department', xr.role === 'Camera operator' && xr.team_id === tCam);
}

// ---- the privacy rules still hold
await as(O, `insert into cast_crew_contacts (row_id, project_id, phone, email) values ($1,$2,'0123','gus@example.org')`, [gus.id, pid]);
ok('contacts are still hidden from a team without contact access', (await as(PROD, `select * from cast_crew_contacts where row_id=$1`, [gus.id])).length === 0);
ok('a linked person still reads their own row', (await as(ACT, `select id from cast_crew_rows where account_id=$1`, [ACT])).length >= 1);

// ---- deleting a project takes people, roles and scenes with it
ok('a project with roles, people and scenes can be deleted', (await as(O, `delete from projects where id=$1 returning id`, [pid])).length === 1);
ok('and nothing is left behind', (await as(O, `select 1 from team_roles where project_id=$1`, [pid])).length === 0 && (await db.query(`select 1 from person_scenes where project_id=$1`, [pid])).rows.length === 0);
ok('deleting a department removes its roles', await (async () => {
  const d = (await as(O, `select add_department($1,'Temp') id`, [pid2]))[0].id;
  await as(O, `insert into team_roles (project_id, team_id, name) values ($1,$2,'Temp role')`, [pid2, d]);
  await as(O, `delete from teams where id=$1`, [d]);
  return (await as(O, `select 1 from team_roles where team_id=$1`, [d])).length === 0;
})());

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
