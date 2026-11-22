// The owner is on the crew list; an email invitation needs department, role and email (migration 0047).
// Usage: node ownerinvite.mjs <every migration up to 0046> 0047_owner_in_crew_invite_role.sql (the last file is applied after an old project exists)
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
const U = Object.fromEntries(await Promise.all(['old', 'owner', 'cam', 'dop', 'mem', 'oldcam', 'oldsound', 'prod'].map(async (n) => [n, await mkUser(n)])));

// an old project made before 0047: the owner is not on the list; a head already has a row without a role, another has a role
const op = (await as(U.old, `select create_project('Old film') as id`))[0].id;
const oT = Object.fromEntries((await as(U.old, `select id, name from teams where project_id=$1`, [op])).map((t) => [t.name, t.id]));
ok('before 0047 the owner of a project is not on the list', (await as(U.old, `select 1 from cast_crew_rows where project_id=$1`, [op])).length === 0);
// a head (Camera) joined before: his row has no role. Another head (Sound) has a role already.
await as(U.old, `insert into invites (project_id, team_id, email, invited_by, is_hod) values ($1,$2,'oldcam@example.com',$3,true)`, [op, oT['Camera'], U.old]);
await as(U.oldcam, `select * from accept_pending_invites()`);
await as(U.old, `insert into invites (project_id, team_id, email, invited_by, is_hod) values ($1,$2,'oldsound@example.com',$3,true)`, [op, oT['Sound'], U.old]);
await as(U.oldsound, `select * from accept_pending_invites()`);
await db.query(`select set_config('lineboard.system','on',false)`);
await db.query(`update cast_crew_rows set role='' where project_id=$1 and account_id=$2`, [op, U.oldcam]);
await db.query(`update cast_crew_rows set role='Boom operator' where project_id=$1 and account_id=$2`, [op, U.oldsound]);
await db.query(`select set_config('lineboard.system','off',false)`);
await db.query(`select set_config('request.jwt.claim.sub','',false)`);   // the migration runs as the database owner, with nobody signed in
await db.exec(fs.readFileSync(last, 'utf8'));   // 0047
const adminRows = await as(U.old, `select r.name, r.role, t.name dept, c.email from cast_crew_rows r join teams t on t.id=r.team_id left join cast_crew_contacts c on c.row_id=r.id where r.project_id=$1 and t.role_tag='admin'`, [op]);
ok('an existing owner is listed under Admin with the role Admin', adminRows.length === 1 && adminRows[0].dept === 'Admin' && adminRows[0].role === 'Admin');
ok('with their name and their email', adminRows[0].name === 'old' && adminRows[0].email === 'old@example.com');
ok('the Admin department exists once in the old project', (await as(U.old, `select 1 from teams where project_id=$1 and name='Admin'`, [op])).length === 1);
ok('an existing head with no role gets the head role of the department', (await as(U.old, `select role from cast_crew_rows where project_id=$1 and account_id=$2 and team_id=$3`, [op, U.oldcam, oT['Camera']]))[0].role === 'Director of photography');
ok('a role that was already there stays', (await as(U.old, `select role from cast_crew_rows where project_id=$1 and account_id=$2 and team_id=$3`, [op, U.oldsound, oT['Sound']]))[0].role === 'Boom operator');
ok('the other rows are still there (nothing was removed)', (await as(U.old, `select 1 from cast_crew_rows where project_id=$1`, [op])).length === 3);

// a new project
const pid = (await as(U.owner, `select create_project('Film') as id`))[0].id;
const T = Object.fromEntries((await as(U.owner, `select id, name from teams where project_id=$1`, [pid])).map((t) => [t.name, t.id]));
const mine = await as(U.owner, `select r.team_id, r.role from cast_crew_rows r where r.project_id=$1 and r.account_id=$2`, [pid, U.owner]);
ok('a new project has an Admin department with the role Admin', !!T['Admin'] && (await as(U.owner, `select 1 from team_roles where team_id=$1 and name='Admin'`, [T['Admin']])).length === 1);
ok('and lists its owner there straight away, once', mine.length === 1 && mine[0].team_id === T['Admin'] && mine[0].role === 'Admin');
ok('the owner is not a department member just by being listed', (await as(U.owner, `select 1 from member_teams`)).length === 0);
ok('nobody can be added to the Admin department', await fails(U.owner, `insert into member_teams (member_id, team_id, is_hod) values ((select id from members where account_id=$1 and project_id=$2), $3, true)`, [U.owner, pid, T['Admin']], 'Admin department'));
ok('the Admin department is not offered to join or request', (await as(U.owner, `select list_departments($1) j`, [pid]))[0].j.every((d) => d.name !== 'Admin'));
ok('a head cannot be invited to it', await fails(U.owner, `select appoint_head($1,'x@example.com',$2,'Admin')`, [pid, T['Admin']], 'Admin department'));

// an admin made later is listed, a demoted admin loses only the Admin row
await as(U.owner, `insert into join_codes (team_id, created_by) values ($1,$2)`, [T['Production'], U.owner]);
await as(U.owner, `select appoint_head($1,'prod@example.com',$2,'Producer')`, [pid, T['Production']]);
await as(U.prod, `select * from accept_pending_invites()`);
ok('a head has a row in their department with the head role', (await as(U.owner, `select role from cast_crew_rows where project_id=$1 and account_id=$2 and team_id=$3`, [pid, U.prod, T['Production']]))[0].role === 'Producer');
await as(U.owner, `update members set role='admin' where project_id=$1 and account_id=$2`, [pid, U.prod]);
const both = await as(U.owner, `select t.name, r.role from cast_crew_rows r join teams t on t.id=r.team_id where r.project_id=$1 and r.account_id=$2 order by t.name`, [pid, U.prod]);
ok('a head made admin is listed under Admin as well, keeping the department row', both.length === 2 && both.some((x) => x.name === 'Admin' && x.role === 'Admin') && both.some((x) => x.name === 'Production' && x.role === 'Producer'));
await as(U.owner, `update members set role='member' where project_id=$1 and account_id=$2`, [pid, U.prod]);
const after = await as(U.owner, `select t.name from cast_crew_rows r join teams t on t.id=r.team_id where r.project_id=$1 and r.account_id=$2`, [pid, U.prod]);
ok('when they stop being admin only the Admin row goes', after.length === 1 && after[0].name === 'Production');
await as(U.owner, `update members set role='admin' where project_id=$1 and account_id=$2`, [pid, U.prod]);
await as(U.owner, `update members set role='member' where project_id=$1 and account_id=$2`, [pid, U.prod]);
ok('and doing it again adds and removes it again without errors', (await as(U.owner, `select 1 from cast_crew_rows where project_id=$1 and account_id=$2`, [pid, U.prod])).length === 1);

// invitations
ok('an invitation without a role is refused', await fails(U.owner, `select appoint_head($1,'cam@example.com',$2,'')`, [pid, T['Camera']], 'email address, the department and the role'));
ok('without an email address is refused', await fails(U.owner, `select appoint_head($1,'',$2,'Director of photography')`, [pid, T['Camera']], 'email address'));
ok('without a department is refused', await fails(U.owner, `select appoint_head($1,'cam@example.com',null,'Director of photography')`, [pid], 'email address'));
ok('only an admin invites', await fails(U.mem, `select appoint_head($1,'cam@example.com',$2,'Director of photography')`, [pid, T['Camera']]));
ok('a role that belongs to another department is refused', await fails(U.owner, `select appoint_head($1,'cam@example.com',$2,'Gaffer')`, [pid, T['Camera']], 'another department'));
ok('the invitation is made with email, department and role', (await as(U.owner, `select appoint_head($1,'cam@example.com',$2,'Camera operator') r`, [pid, T['Camera']]))[0].r === 'invited');
const inv = await as(U.owner, `select r.name from invites i join team_roles r on r.id=i.role_id where i.project_id=$1 and i.email='cam@example.com'`, [pid]);
ok('the invitation keeps the role', inv[0]?.name === 'Camera operator');
await as(U.cam, `select * from accept_pending_invites()`);
const link = await as(U.cam, `select mt.is_hod, r.name from member_teams mt join team_roles r on r.id=mt.role_id join members m on m.id=mt.member_id where m.account_id=$1 and m.project_id=$2`, [U.cam, pid]);
ok('signing in makes them head of Camera with that role (not the default head role)', link.length === 1 && link[0].is_hod === true && link[0].name === 'Camera operator');
const row = await as(U.owner, `select r.role, r.name from cast_crew_rows r where r.project_id=$1 and r.account_id=$2`, [pid, U.cam]);
ok('and they are on the Cast and crew list with the role', row.length === 1 && row[0].role === 'Camera operator');

// a new role typed by the admin is made in the department
await as(U.owner, `select appoint_head($1,'dop@example.com',$2,'Second unit director')`, [pid, T['Direction']]);
ok('a role that does not exist yet is created in the chosen department', (await as(U.owner, `select 1 from team_roles where team_id=$1 and name='Second unit director'`, [T['Direction']])).length === 1);
await as(U.dop, `select * from accept_pending_invites()`);
ok('and the invited person holds it', (await as(U.dop, `select r.name from member_teams mt join team_roles r on r.id=mt.role_id join members m on m.id=mt.member_id where m.account_id=$1 and m.project_id=$2`, [U.dop, pid]))[0]?.name === 'Second unit director');

// someone already on the project: the new role applies at once
await as(U.owner, `insert into join_codes (team_id, created_by) values ($1,$2)`, [T['Camera'], U.owner]);
const code = (await as(U.owner, `select code from join_codes where team_id=$1`, [T['Camera']]))[0].code;
const rid = (await as(U.mem, `select request_to_join($1,$2,'') r`, [code, T['Camera']]))[0].r;
await as(U.cam, `select decide_join_request($1,true,'read')`, [rid]);
ok('a person already on the project is made head at once with the chosen role', (await as(U.owner, `select appoint_head($1,'mem@example.com',$2,'Focus puller') r`, [pid, T['Camera']]))[0].r === 'added');
ok('who then holds that role', (await as(U.mem, `select r.name from member_teams mt join team_roles r on r.id=mt.role_id join members m on m.id=mt.member_id where m.account_id=$1 and mt.team_id=$2`, [U.mem, T['Camera']]))[0]?.name === 'Focus puller');
ok('the old three-argument call no longer exists', await fails(U.owner, `select appoint_head($1,'x@example.com',$2)`, [pid, T['Camera']]));
ok('deleting the project still works', !(await fails(U.owner, `delete from projects where id=$1`, [pid])));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
