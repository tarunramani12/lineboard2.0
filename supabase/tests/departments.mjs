// Departments, heads and per-department access (migration 0045).
// Usage: node departments.mjs <every migration up to 0044> 0045_departments_heads.sql (the last file is applied after an old project exists)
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
  try { await as(uid, sql, params); return false; } catch (e) { return match ? String(e.message).toLowerCase().includes(match.toLowerCase()) : true; }
}
const mkUser = async (name) => (await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1,$2) returning id`,
  [`${name}@example.com`, JSON.stringify({ display_name: name })])).rows[0].id;

const [O, ART, CAM, OLD, MAYA, RAVI, DIR] = await Promise.all(['owner', 'art', 'cam', 'old', 'maya', 'ravi', 'dir'].map(mkUser));

// ---- a project made before 0045: a head (with write), a plain member, an edit-granted member
const oldPid = (await as(OLD, `select create_project('Old film') as id`))[0].id;
const otid = async (n) => (await as(OLD, `select id from teams where project_id=$1 and name=$2`, [oldPid, n]))[0].id;
const [oCam, oArt] = [await otid('Camera'), await otid('Art')];
await as(OLD, `insert into invites (project_id, team_id, email, invited_by, is_hod) values ($1,$2,'cam@example.com',$3,true)`, [oldPid, oCam, OLD]);
await as(CAM, `select * from accept_pending_invites()`);
await as(OLD, `insert into invites (project_id, team_id, email, invited_by) values ($1,$2,'art@example.com',$3)`, [oldPid, oArt, OLD]);
await as(ART, `select * from accept_pending_invites()`);
await as(OLD, `insert into invites (project_id, team_id, email, invited_by) values ($1,$2,'ravi@example.com',$3)`, [oldPid, oCam, OLD]);   // an open plain invite
await db.exec(fs.readFileSync(last, 'utf8'));   // 0045

const tpl = await as(OLD, `select name, hod_role from department_templates order by sort_order`);
ok('the master list has 11 departments', tpl.length === 11);
ok('Camera head is Director of photography, Direction head is Director, Art head is Art director',
  tpl.find((t) => t.name === 'Camera').hod_role === 'Director of photography' && tpl.find((t) => t.name === 'Direction').hod_role === 'Director' && tpl.find((t) => t.name === 'Art').hod_role === 'Art director');
ok('Acting has no head role', tpl.find((t) => t.name === 'Acting').hod_role === null);
ok('every department has roles in the master list', (await as(OLD, `select count(*)::int n from department_template_roles`))[0].n >= 29);
ok('signed-in people can read the master list but not change it', await fails(OLD, `insert into department_templates (name) values ('Hack')`));

const oc = (await as(OLD, `select t.template_id is not null as has_tpl, r.name as head_role from teams t left join team_roles r on r.id = t.hod_role_id where t.id=$1`, [oCam]))[0];
ok('an existing department got its template and head role', oc.has_tpl && oc.head_role === 'Director of photography');
ok('the existing head got the head role as their role', (await as(OLD, `select r.name from member_teams mt join team_roles r on r.id=mt.role_id join members m on m.id=mt.member_id where m.account_id=$1 and mt.team_id=$2`, [CAM, oCam]))[0]?.name === 'Director of photography');
ok('a plain member reads', (await as(OLD, `select access from member_teams mt join members m on m.id=mt.member_id where m.account_id=$1 and mt.team_id=$2`, [ART, oArt]))[0].access === 'read');
ok('a head has Read, Write', (await as(OLD, `select access from member_teams mt join members m on m.id=mt.member_id where m.account_id=$1 and mt.team_id=$2`, [CAM, oCam]))[0].access === 'write');
ok('an open invite for a plain member was ended', (await as(OLD, `select 1 from invites where email='ravi@example.com' and expires_at > now()`)).length === 0);
ok('the old page tables are gone', (await db.query(`select to_regclass('access_requests') a, to_regclass('member_section_grants') g`)).rows[0].a === null);

// ---- a new project
const pid = (await as(O, `select create_project('Film') as id`))[0].id;
const team = async (n) => (await as(O, `select id from teams where project_id=$1 and name=$2`, [pid, n]))[0].id;
const [tCam, tDir, tSound, tAct, tArt] = [await team('Camera'), await team('Direction'), await team('Sound'), await team('Acting'), await team('Art')];
const hr = async (t) => (await as(O, `select r.name from teams x join team_roles r on r.id=x.hod_role_id where x.id=$1`, [t]))[0]?.name;
ok('a new project copies the head roles', (await hr(tCam)) === 'Director of photography' && (await hr(tDir)) === 'Director' && (await hr(tArt)) === 'Art director');
ok('Acting has no head role', (await hr(tAct)) === undefined);
ok('a new project has the department roles', (await as(O, `select 1 from team_roles where team_id=$1`, [tCam])).length === 3);

// ---- heads only by email; plain invites refused
ok('a plain member cannot be invited by email', await fails(O, `insert into invites (project_id, team_id, email, invited_by) values ($1,$2,'x@example.com',$3)`, [pid, tCam, O], 'Only heads'));
ok('a person cannot be added to a department with no head', await fails(O, `insert into member_teams (member_id, team_id) values ((select id from members where account_id=$1 and project_id=$2), $3)`, [O, pid, tSound], 'no head'));
ok('a head cannot be invited by someone who is not an admin', await fails(CAM, `select appoint_head($1,'x@example.com',$2)`, [pid, tCam]));
ok('appointing a head for a person not on the project sends an invite', (await as(O, `select appoint_head($1,'cam@example.com',$2) r`, [pid, tCam]))[0].r === 'invited');
ok('a second invite for another department is allowed (head of two)', (await as(O, `select appoint_head($1,'cam@example.com',$2) r`, [pid, tSound]))[0].r === 'invited');
await as(CAM, `select * from accept_pending_invites()`);
ok('the head of two departments has two head lines', (await as(CAM, `select mt.team_id from member_teams mt join members m on m.id=mt.member_id where m.account_id=$1 and m.project_id=$2 and mt.is_hod`, [CAM, pid])).length === 2);
ok('the head gets the head role as their role', (await as(CAM, `select r.name from member_teams mt join team_roles r on r.id=mt.role_id join members m on m.id=mt.member_id where m.account_id=$1 and mt.team_id=$2`, [CAM, tCam]))[0]?.name === 'Director of photography');
ok('a head has Read, Write', (await as(CAM, `select access from member_teams mt join members m on m.id=mt.member_id where m.account_id=$1 and mt.team_id=$2`, [CAM, tCam]))[0].access === 'write');

// ---- everyone else joins by code; the head chooses
const code = (await as(O, `insert into join_codes (team_id, created_by) values ($1,$2) returning code`, [tCam, O]))[0].code;
const look = (await as(MAYA, `select lookup_join_code($1) j`, [code]))[0].j;
const hasHead = (n) => look.teams.find((t) => t.name === n).has_head;
ok('the code lookup says which departments have a head', hasHead('Camera') === true && hasHead('Sound') === true && hasHead('Direction') === false && hasHead('Acting') === true);
ok('asking to join a department with no head is refused', await fails(MAYA, `select request_to_join($1,$2,'')`, [code, tDir], 'no_head'));
const rq = (await as(MAYA, `select request_to_join($1,$2,'Camera operator') r`, [code, tCam]))[0].r;
ok('the head sees the request, an unrelated person does not', (await as(CAM, `select list_join_requests($1) j`, [pid]))[0].j.length === 1 && (await as(ART, `select list_join_requests($1) j`, [pid]))[0].j.length === 0);
await as(CAM, `select decide_join_request($1, true, 'read')`, [rq]);
const acc = async (u, t) => (await as(u, `select access from member_teams mt join members m on m.id=mt.member_id where m.account_id=$1 and mt.team_id=$2`, [u, t]))[0]?.access;
ok('the head approved Read: the person reads', (await acc(MAYA, tCam)) === 'read');
const code2 = (await as(O, `insert into join_codes (team_id, created_by) values ($1,$2) returning code`, [tCam, O]))[0].code;
const rq2 = (await as(RAVI, `select request_to_join($1,$2,'') r`, [code2, tCam]))[0].r;
await as(CAM, `select decide_join_request($1, true, 'write')`, [rq2]);
ok('the head approved Read, Write: the person writes', (await acc(RAVI, tCam)) === 'write');
ok('Read, Write counts for the department rows (Camera has write on gear)', (await as(RAVI, `select can_edit_section($1,'equipment',$2) ok`, [pid, tCam]))[0].ok === true);
ok('Read does not', (await as(MAYA, `select can_edit_section($1,'equipment',$2) ok`, [pid, tCam]))[0].ok === false);
ok('a code never makes a head', (await as(MAYA, `select is_hod from member_teams mt join members m on m.id=mt.member_id where m.account_id=$1 and mt.team_id=$2`, [MAYA, tCam]))[0].is_hod === false);

// ---- requests per department
ok('a department with no head cannot be requested', await fails(MAYA, `select request_department_access($1,'read')`, [tDir], 'no_head'));
ok('Acting cannot be requested', await fails(MAYA, `select request_department_access($1,'read')`, [tAct], 'Cast department'));
ok('asking for what you already have is refused', await fails(MAYA, `select request_department_access($1,'read')`, [tCam], 'already_has_access'));
await as(O, `select appoint_head($1,'dir@example.com',$2)`, [pid, tDir]);
await as(DIR, `select * from accept_pending_invites()`);
const dep = (await as(MAYA, `select list_departments($1) j`, [pid]))[0].j;
const dcam = dep.find((d) => d.name === 'Camera'), ddir = dep.find((d) => d.name === 'Direction'), dart = dep.find((d) => d.name === 'Art');
ok('the department list shows all 11 with head names', dep.length === 11 && ddir.heads.length === 1 && ddir.heads[0] === 'dir' && ddir.hod_role === 'Director');
ok('and the caller\'s own access in each', dcam.mine.access === 'read' && ddir.mine === null);
ok('Art has no head, so nothing can be asked of it', dart.heads.length === 0);
const dr = (await as(MAYA, `select request_department_access($1,'read') r`, [tDir]))[0].r;
ok('a Camera person asks to read Direction', !!dr && (await as(MAYA, `select list_departments($1) j`, [pid]))[0].j.find((d) => d.name === 'Direction').request.asked === 'read');
ok('the Camera head cannot decide a Direction request', await fails(CAM, `select decide_department_request($1,true,'read')`, [dr]));
ok('the Direction head sees it', (await as(DIR, `select list_department_requests($1) j`, [pid]))[0].j.length === 1);
await as(DIR, `select decide_department_request($1,true,'read')`, [dr]);
ok('approved Read: the person reads Direction and still Camera', (await acc(MAYA, tDir)) === 'read' && (await acc(MAYA, tCam)) === 'read');
const dr2 = (await as(MAYA, `select request_department_access($1,'write') r`, [tDir]))[0].r;
await as(DIR, `select decide_department_request($1,true,'write')`, [dr2]);
ok('asking for write on a department they read, approved: Read, Write', (await acc(MAYA, tDir)) === 'write');
ok('the same person can edit Direction\'s script but is read only on Camera', (await as(MAYA, `select can_edit_section($1,'script',$2) ok`, [pid, tDir]))[0].ok === true && (await as(MAYA, `select can_edit_section($1,'equipment',$2) ok`, [pid, tCam]))[0].ok === false);
const dr3 = (await as(RAVI, `select request_department_access($1,'read') r`, [tDir]))[0].r;
await as(DIR, `select decide_department_request($1,false,'read')`, [dr3]);
ok('a declined request gives nothing', (await acc(RAVI, tDir)) === undefined && (await as(RAVI, `select 1 from department_requests where id=$1 and status='declined'`, [dr3])).length === 1);
const dr4 = (await as(RAVI, `select request_department_access($1,'read') r`, [tSound]))[0].r;
await as(RAVI, `select withdraw_department_request($1)`, [dr4]);
ok('a request can be withdrawn by its owner only', (await as(RAVI, `select 1 from department_requests where id=$1 and status='withdrawn'`, [dr4])).length === 1 && await fails(MAYA, `select withdraw_department_request($1)`, [dr3]));
ok('the owner and admins cannot request (they see everything)', await fails(O, `select request_department_access($1,'read')`, [tDir]));

// ---- an existing member is made head: no invite, no click
ok('a person already on the project becomes head at once', (await as(O, `select appoint_head($1,'maya@example.com',$2) r`, [pid, tSound]))[0].r === 'added');
ok('and is head of Sound with the head role', (await as(MAYA, `select r.name from member_teams mt join team_roles r on r.id=mt.role_id join members m on m.id=mt.member_id where m.account_id=$1 and mt.team_id=$2 and mt.is_hod`, [MAYA, tSound]))[0]?.name === 'Sound recordist');
ok('so she is head of Sound and a member of Camera and Direction', (await as(MAYA, `select count(*)::int n from member_teams mt join members m on m.id=mt.member_id where m.account_id=$1`, [MAYA]))[0].n === 3);

// ---- the last head
await as(DIR, `select 1`);   // DIR is the only head of Direction and MAYA is in it
ok('the last head cannot leave while others are in the department', await fails(DIR, `delete from member_teams where team_id=$1 and member_id=(select id from members where account_id=$2 and project_id=$3)`, [tDir, DIR, pid], 'needs a head'));
ok('nor be changed to a plain member', await fails(O, `update member_teams set is_hod=false where team_id=$1 and member_id=(select id from members where account_id=$2 and project_id=$3)`, [tDir, DIR, pid], 'needs a head'));
await as(O, `select appoint_head($1,'ravi@example.com',$2)`, [pid, tDir]);
ok('with a second head the first can go', !(await fails(O, `update member_teams set is_hod=false where team_id=$1 and member_id=(select id from members where account_id=$2 and project_id=$3)`, [tDir, DIR, pid])));
ok('removing a member who is not a head is always allowed', !(await fails(O, `delete from member_teams where team_id=$1 and member_id=(select id from members where account_id=$2 and project_id=$3)`, [tDir, MAYA, pid])));

// ---- Acting
ok('Acting cannot have a head', await fails(O, `select appoint_head($1,'x@example.com',$2)`, [pid, tAct], 'no head'));
const aCode = (await as(O, `insert into join_codes (team_id, created_by) values ($1,$2) returning code`, [tAct, O]))[0].code;
const ACT = await mkUser('actor');
const aq = (await as(ACT, `select request_to_join($1,$2,'Actor') r`, [aCode, tAct]))[0].r;
await as(O, `select decide_join_request($1, true, 'write')`, [aq]);
ok('a cast member joins (admin approves) and can only read, even if write was chosen', (await acc(ACT, tAct)) === 'read');
ok('the Cast department cannot be given a head by editing', await fails(O, `update member_teams set is_hod=true where team_id=$1`, [tAct]));

// ---- making a department by hand names its head's role
ok('a new department needs the role of its head', await fails(O, `select add_department($1,'Stunts')`, [pid], 'role of the head'));
const st = (await as(O, `select add_department($1,'Stunts',null,'Stunt coordinator') id`, [pid]))[0].id;
ok('with it, the department and its head role exist', (await hr(st)) === 'Stunt coordinator' && (await as(O, `select 1 from team_roles where team_id=$1 and name='Stunt coordinator'`, [st])).length === 1);
ok('a department of a master name needs no role (it takes the master head role)', (await as(O, `select add_department($1,'Costume') id`, [pid]))[0].id !== null);
ok('only the owner or an admin can add a department', await fails(CAM, `select add_department($1,'Catering',null,'Caterer')`, [pid]));

// ---- deleting a whole project with heads and members works
ok('the project can be deleted with heads and members in it', !(await fails(O, `delete from projects where id=$1`, [pid])));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
