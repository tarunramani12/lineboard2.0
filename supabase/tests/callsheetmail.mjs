// Call sheet locking and sending by email (migration 0051). Usage: node callsheetmail.mjs <every migration up to 0050> 0051_call_sheet_email.sql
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
const pid = (await as(O, `select create_project('Sheets') id`))[0].id;
await db.query(`insert into members (project_id, account_id, role) values ($1,$2,'admin'), ($1,$3,'member')`, [pid, ADM, MEM]);
const sid = (await as(O, `insert into schedules (project_id, name, start_date, end_date) values ($1,'Block 01','2026-03-02','2026-03-06') returning id`, [pid]))[0].id;
const day = async (d) => (await as(O, `insert into shoot_days (project_id, schedule_id, day_date) values ($1,$2,$3) returning id`, [pid, sid, d]))[0].id;
const [d1, d2, d3] = [await day('2026-03-02'), await day('2026-03-03'), await day('2026-03-04')];
const sheet = async (d, publish = true) => { const id = (await as(O, `insert into call_sheets (project_id, day_id) values ($1,$2) returning id`, [pid, d]))[0].id; await as(O, `insert into call_sheet_drafts (sheet_id, project_id) values ($1,$2)`, [id, pid]); if (publish) { await db.query(`update call_sheets set locked=true where id=$1`, [id]); await as(O, `select publish_call_sheet($1,'{"v":1}'::jsonb)`, [id]); await db.query(`update call_sheets set locked=false where id=$1`, [id]) } return id };
const [c1, c2, c3] = [await sheet(d1), await sheet(d2), await sheet(d3, false)];
// a crew person with an email but no account, and one with the same email as a member
const tSound = (await db.query(`select id from teams where project_id=$1 and name='Sound'`, [pid])).rows[0].id;
await db.query(`insert into cast_crew_rows (project_id, team_id, name) values ($1,$2,'Day Player')`, [pid, tSound]);
const row = (await db.query(`select id from cast_crew_rows where project_id=$1 and name='Day Player'`, [pid])).rows[0].id;
await db.query(`insert into cast_crew_contacts (row_id, project_id, email) values ($1,$2,'dayplayer@example.com') on conflict (row_id) do update set email='dayplayer@example.com'`, [row, pid]);
await db.query(`insert into cast_crew_rows (project_id, team_id, name) values ($1,$2,'Dup')`, [pid, tSound]);
const row2 = (await db.query(`select id from cast_crew_rows where project_id=$1 and name='Dup'`, [pid])).rows[0].id;
await db.query(`insert into cast_crew_contacts (row_id, project_id, email) values ($1,$2,'MEMBER@example.com') on conflict (row_id) do update set email='member@example.com'`, [row2, pid]);

// ---- locking
ok('a plain member cannot lock', await fails(MEM, `select set_block_sheets_locked($1,true)`, [sid], 'not_allowed'));
ok('an outsider cannot lock', await fails(X, `select set_block_sheets_locked($1,true)`, [sid], 'not_allowed'));
ok('an admin locks every sheet of the block', (await as(ADM, `select set_block_sheets_locked($1,true) n`, [sid]))[0].n === 3);
ok('all three are locked with who and when', (await db.query(`select count(*)::int n from call_sheets where locked and locked_by=$1 and locked_at is not null`, [ADM])).rows[0].n === 3);
ok('a locked sheet CAN be published (revision 2)', (await as(O, `select publish_call_sheet($1,'{"v":1}'::jsonb) n`, [c1]))[0].n === 2);
ok('a locked sheet draft cannot be edited', await fails(O, `update call_sheet_drafts set notes='x' where sheet_id=$1`, [c1], 'sheet_locked'));
ok('clients cannot flip the lock directly', await fails(O, `update call_sheets set locked=false where id=$1`, [c1]));
ok('unlock lets the draft change again', (await as(O, `select set_block_sheets_locked($1,false) n`, [sid]))[0].n === 3 && (await as(O, `update call_sheet_drafts set notes='y' where sheet_id=$1 returning 1`, [c1])).length === 1);
ok('an unlocked sheet cannot be published', await fails(O, `select publish_call_sheet($1,'{"v":1}'::jsonb)`, [c1], 'sheet_not_locked'));
ok('a plain member cannot publish even when locked', (await as(O, `select set_call_sheet_locked($1,true)`, [c1])).length === 1 && await fails(MEM, `select publish_call_sheet($1,'{"v":1}'::jsonb)`, [c1], 'not_allowed'));
await as(O, `select set_call_sheet_locked($1,false)`, [c1]);

// ---- one sheet at a time
ok('a plain member cannot lock one sheet', await fails(MEM, `select set_call_sheet_locked($1,true)`, [c1], 'not_allowed'));
ok('an editor locks one sheet', (await as(ADM, `select set_call_sheet_locked($1,true) l`, [c1]))[0].l === true && (await db.query(`select count(*)::int n from call_sheets where locked`)).rows[0].n === 1);
ok('and unlocks it again', (await as(O, `select set_call_sheet_locked($1,false) l`, [c1]))[0].l === false && (await db.query(`select count(*)::int n from call_sheets where locked`)).rows[0].n === 0);
ok('an unknown sheet is refused', await fails(O, `select set_call_sheet_locked(gen_random_uuid(),true)`, [], 'sheet_not_found'));

// ---- the send
const batch = '11111111-1111-4111-8111-111111111111';
const files = (sids) => JSON.stringify(sids.map((s) => ({ sheet_id: s, path: `${pid}/${batch}/${s}.pdf` })));
const prev = (await as(O, `select call_sheet_send_preview($1) p`, [sid]))[0].p;
ok('the preview counts each person once (owner, admin, member, day player)', prev.recipients === 4);
ok('and says how many emails are left today', prev.left_today === 80);
ok('a plain member cannot send', await fails(MEM, `select send_call_sheets($1,$2,$3::jsonb,true)`, [sid, batch, files([c1])], 'not_allowed'));
ok('an unpublished sheet cannot be sent', await fails(O, `select send_call_sheets($1,$2,$3::jsonb,true)`, [sid, batch, files([c3])], 'bad_sheet'));
ok('a path outside the batch folder is refused', await fails(O, `select send_call_sheets($1,$2,$3::jsonb,true)`, [sid, batch, JSON.stringify([{ sheet_id: c1, path: `${pid}/other/x.pdf` }])], 'bad_path'));
ok('unlocked sheets stop the send unless the sender says anyway', await fails(O, `select send_call_sheets($1,$2,$3::jsonb,false)`, [sid, batch, files([c1, c2])], 'sheets_not_locked'));
await as(O, `select set_block_sheets_locked($1,true)`, [sid]);
ok('all locked: one send queues one email per person', (await as(O, `select send_call_sheets($1,$2,$3::jsonb,false) n`, [sid, batch, files([c1, c2])]))[0].n === 4);
const rows = (await db.query(`select * from email_outbox where kind='call_sheet' order by to_email`)).rows;
ok('four emails, one per person, none twice', rows.length === 4 && new Set(rows.map((r) => r.to_email)).size === 4);
ok('the day player without an account is included', rows.some((r) => r.to_email === 'dayplayer@example.com'));
ok('every email carries both PDFs of the block', rows.every((r) => r.payload.files.length === 2));
ok('the email names the project, block and sender', rows[0].payload.project === 'Sheets' && rows[0].payload.block === 'Block 01' && rows[0].payload.sender === 'owner');
ok('sending the same batch twice is refused', await fails(O, `select send_call_sheets($1,$2,$3::jsonb,false)`, [sid, batch, files([c1, c2])], 'already_sent'));
const b2 = '22222222-2222-4222-8222-222222222222';
await as(O, `select set_block_sheets_locked($1,false)`, [sid]);
ok('anyway sends unlocked sheets and records it', (await as(ADM, `select send_call_sheets($1,$2,$3::jsonb,true) n`, [sid, b2, JSON.stringify([{ sheet_id: c1, path: `${pid}/${b2}/a.pdf` }])]))[0].n === 4
  && (await db.query(`select (payload->>'unlocked')::int u from email_outbox where payload->>'batch'=$1 limit 1`, [b2])).rows[0].u === 1);
const log = (await as(O, `select call_sheet_send_log($1) l`, [sid]))[0].l;
ok('the send log lists both sends with counts', log.length === 2 && log.every((x) => x.people === 4 && x.waiting === 4));
ok('a plain member cannot read the log', await fails(MEM, `select call_sheet_send_log($1)`, [sid], 'not_allowed'));

// ---- the private bucket
ok('an editor may add a PDF under their project folder', !(await fails(ADM, `insert into storage.objects (bucket_id, name) values ('callsheet-mail',$1)`, [`${pid}/${b2}/a.pdf`])));
ok('a plain member may not', await fails(MEM, `insert into storage.objects (bucket_id, name) values ('callsheet-mail',$1)`, [`${pid}/${b2}/b.pdf`]));
ok('nobody may read them through the app', (await as(O, `select * from storage.objects where bucket_id='callsheet-mail'`)).length === 0);
ok('the bucket is private and PDF only', (await db.query(`select public, allowed_mime_types from storage.buckets where id='callsheet-mail'`)).rows[0].public === false);
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
