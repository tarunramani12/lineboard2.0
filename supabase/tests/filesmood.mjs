// Files, Mood board, person pictures and the new access defaults (migrations 0054 and 0055).
// Usage: node filesmood.mjs <every migration up to 0053> 0054_files_moodboard_sections.sql 0055_files_moodboard_pictures.sql
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin; create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz default now(), raw_user_meta_data jsonb default '{}', created_at timestamptz default now(), last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated; grant usage on schema public to anon, authenticated;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
  alter table storage.objects enable row level security;
  grant usage on schema storage to authenticated;
  grant select, insert, update, delete on storage.objects to authenticated;`);
for (const f of process.argv.slice(2)) await db.exec(fs.readFileSync(f, 'utf8'));
let pass = 0, fail = 0;
const ok = (n, c) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`); };
async function as(uid, sql, p = []) { await db.exec('set role authenticated'); await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [uid]); try { return (await db.query(sql, p)).rows } finally { await db.exec('reset role') } }
const fails = async (u, sql, p = [], m) => { try { await as(u, sql, p); return false } catch (e) { return m ? String(e.message).includes(m) : true } };
const mk = async (n) => (await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1,$2) returning id`, [`${n}@example.com`, JSON.stringify({ display_name: n })])).rows[0].id;
const [O, ADM, MEM, X] = await Promise.all(['owner', 'admin', 'member', 'outsider'].map(mk));
const pid = (await as(O, `select create_project('Media') id`))[0].id;
await db.query(`insert into members (project_id, account_id, role) values ($1,$2,'admin'), ($1,$3,'member')`, [pid, ADM, MEM]);
await db.query(`insert into member_teams (member_id, team_id) select m.id, t.id from members m, teams t where m.account_id=$2 and t.project_id=$1 and t.name='Acting'`, [pid, MEM]);
const lvl = async (team, sec) => (await db.query(`select a.level from team_section_access a join teams t on t.id=a.team_id where t.project_id=$1 and t.name=$2 and a.section=$3`, [pid, team, sec])).rows[0]?.level;

// ---- defaults
ok('every team can edit Files by default (heads and writers add)', (await lvl('Sound', 'files')) === 'edit' && (await lvl('Direction', 'files')) === 'edit');
ok('Direction edits the Mood board, others view', (await lvl('Direction', 'moodboard')) === 'edit' && (await lvl('Camera', 'moodboard')) === 'view');
ok('every team views Cast and crew', (await lvl('Sound', 'cast_crew')) === 'view' && (await lvl('Camera', 'cast_crew')) === 'view');

// ---- Files
const file = (name, size = 1000, path = null, folder = '') => [pid, folder, name, path ?? `${pid}/${name}`, size];
const addFile = (u, ...a) => as(u, `insert into project_files (project_id, folder, name, path, size) values ($1,$2,$3,$4,$5) returning id`, file(...a));
ok('the owner adds a file', (await addFile(O, 'contract.pdf')).length === 1);
ok('an admin adds a file', (await addFile(ADM, 'schedule.xlsx')).length === 1);
ok('a plain member cannot add a file', await fails(MEM, `insert into project_files (project_id, name, path, size) values ($1,'x.pdf',$2,10)`, [pid, `${pid}/x.pdf`]));
ok('a plain member reads and sees every file', (await as(MEM, `select * from project_files`)).length === 2);
ok('an outsider sees no files', (await as(X, `select * from project_files`)).length === 0);
ok('a file over 25 MB is refused', await fails(O, `insert into project_files (project_id, name, path, size) values ($1,'big.mov',$2,26214401)`, [pid, `${pid}/big.mov`]));
ok('a path outside the project is refused', await fails(O, `insert into project_files (project_id, name, path, size) values ($1,'y.pdf','other/y.pdf',10)`, [pid], 'bad_path'));
ok('a folder name with a slash is refused', await fails(O, `insert into project_files (project_id, folder, name, path, size) values ($1,'a/b','z.pdf',$2,10)`, [pid, `${pid}/z.pdf`]));
ok('a file cannot change its content', await fails(O, `update project_files set size = 5 where name='contract.pdf'`));
ok('a plain member cannot delete', (await as(MEM, `delete from project_files returning id`)).length === 0);
ok('the editor renames and moves a file to a folder', (await as(ADM, `update project_files set folder='Legal', name='contract v2.pdf' where name='contract.pdf' returning id`)).length === 1);
await db.query(`update projects set image_cap_mb = 10 where id=$1`, [pid]);
ok('the picture limit stops a file that does not fit', await fails(O, `insert into project_files (project_id, name, path, size) values ($1,'huge.mov',$2,11000000)`, [pid, `${pid}/huge.mov`], 'image_cap_reached'));
await db.query(`update projects set image_cap_mb = 500 where id=$1`, [pid]);
ok('an editor deletes a file', (await as(ADM, `delete from project_files where name='schedule.xlsx' returning id`)).length === 1);
ok('an editor may add a file to the bucket', !(await fails(ADM, `insert into storage.objects (bucket_id, name) values ('project-files',$1)`, [`${pid}/a.pdf`])));
ok('a plain member may not', await fails(MEM, `insert into storage.objects (bucket_id, name) values ('project-files',$1)`, [`${pid}/b.pdf`]));
ok('a member can read a file from the bucket, an outsider cannot', (await as(MEM, `select * from storage.objects where bucket_id='project-files'`)).length === 1 && (await as(X, `select * from storage.objects where bucket_id='project-files'`)).length === 0);

// ---- Mood board
const scene = (await db.query(`insert into scenes (project_id, heading, sort_order, status) values ($1,'INT. BAKERY - NIGHT',1,'active') returning id`, [pid])).rows[0].id;
const bid = (await as(ADM, `insert into mood_boards (project_id, title, notes) values ($1,'Bakery look','Warm, flour dust') returning id`, [pid]))[0].id;
ok('an admin (Direction editor) adds a board', !!bid);
ok('a plain member cannot add a board', await fails(MEM, `insert into mood_boards (project_id, title) values ($1,'x')`, [pid]));
ok('a plain member reads the boards', (await as(MEM, `select * from mood_boards`)).length === 1);
ok('an outsider sees no boards', (await as(X, `select * from mood_boards`)).length === 0);
ok('a board links to scenes', (await as(ADM, `insert into mood_board_scenes (board_id, scene_id, project_id) values ($1,$2,$3) returning scene_id`, [bid, scene, pid])).length === 1);
ok('a board can be marked All scenes', (await as(ADM, `update mood_boards set all_scenes = true where id=$1 returning id`, [bid])).length === 1);
ok('a board starts with All scenes off', (await as(ADM, `insert into mood_boards (project_id, title) values ($1,'Second') returning all_scenes`, [pid]))[0].all_scenes === false);
ok('several pictures go on one board', (await as(ADM, `insert into mood_board_images (board_id, project_id, image_path, bytes) values ($1,$2,$3,5000),($1,$2,$4,6000) returning id`, [bid, pid, `${pid}/m1.jpg`, `${pid}/m2.jpg`])).length === 2);
ok('a picture path outside the project is refused', await fails(ADM, `insert into mood_board_images (board_id, project_id, image_path, bytes) values ($1,$2,'other/x.jpg',1)`, [bid, pid]));
ok('a member cannot add a picture', await fails(MEM, `insert into mood_board_images (board_id, project_id, image_path, bytes) values ($1,$2,$3,1)`, [bid, pid, `${pid}/m3.jpg`]));
ok('deleting a board removes its pictures and scene links', (await as(ADM, `delete from mood_boards where id=$1 returning id`, [bid])).length === 1 && (await db.query(`select count(*)::int n from mood_board_images`)).rows[0].n === 0 && (await db.query(`select count(*)::int n from mood_board_scenes`)).rows[0].n === 0);
ok('an editor may add a mood picture to the bucket, a member may not', !(await fails(ADM, `insert into storage.objects (bucket_id, name) values ('moodboard',$1)`, [`${pid}/m9.jpg`])) && await fails(MEM, `insert into storage.objects (bucket_id, name) values ('moodboard',$1)`, [`${pid}/m8.jpg`]));

// ---- person pictures
const tSound = (await db.query(`select id from teams where project_id=$1 and name='Sound'`, [pid])).rows[0].id;
await db.query(`insert into cast_crew_rows (project_id, team_id, name) values ($1,$2,'Anna')`, [pid, tSound]);
const row = (await db.query(`select id from cast_crew_rows where name='Anna'`)).rows[0].id;
ok('an editor sets a person picture', (await as(O, `update cast_crew_rows set picture_path=$2, picture_bytes=40000 where id=$1 returning id`, [row, `${pid}/people/${row}.jpg`])).length === 1);
ok('a picture path outside the project is refused', await fails(O, `update cast_crew_rows set picture_path='other/a.jpg' where id=$1`, [row], 'bad_frame'));
ok('a person without a picture counts zero bytes', (await db.query(`update cast_crew_rows set picture_path=null where id=$1 returning picture_bytes`, [row])).rows[0].picture_bytes === 0);
await db.query(`update projects set image_cap_mb = 10 where id=$1`, [pid]);
ok('the limit stops a person picture that does not fit', await fails(O, `update cast_crew_rows set picture_path=$2, picture_bytes=11000000 where id=$1`, [row, `${pid}/people/${row}.jpg`], 'image_cap_reached'));
ok('a member reads the people bucket, may not write', await fails(MEM, `insert into storage.objects (bucket_id, name) values ('people',$1)`, [`${pid}/people/z.jpg`]));
ok('a plain member now sees the Cast and crew list, Anna included', (await as(MEM, `select name from cast_crew_rows`)).some((r) => r.name === 'Anna'));
await db.query(`insert into cast_crew_contacts (row_id, project_id, phone, email) values ($1,$2,'+49 111','anna@example.com') on conflict (row_id) do update set phone='+49 111'`, [row, pid]);
ok('but not her phone and email', (await as(MEM, `select * from cast_crew_contacts where row_id=$1`, [row])).length === 0);
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
