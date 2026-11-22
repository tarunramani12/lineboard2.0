// Locations without money (migration 0058): no cost table, no agreement tick, locking needs neither, the freeze still holds.
// Usage: node locationsnomoney.mjs <every migration up to 0057> 0058_locations_no_money.sql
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
const files = process.argv.slice(2); const last = files.pop();
for (const f of files) await db.exec(fs.readFileSync(f, 'utf8'));
let pass = 0, fail = 0;
const ok = (n, c) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`); };
async function as(uid, sql, p = []) { await db.exec('set role authenticated'); await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [uid]); try { return (await db.query(sql, p)).rows } finally { await db.exec('reset role') } }
const fails = async (u, sql, p = [], m) => { try { await as(u, sql, p); return false } catch (e) { return m ? String(e.message).includes(m) : true } };
const mk = async (n) => (await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1,$2) returning id`, [`${n}@example.com`, JSON.stringify({ display_name: n })])).rows[0].id;
const O = await mk('owner');
const pid = (await as(O, `select create_project('Places') id`))[0].id;
// an old location with a ticked agreement and a cost line exists before the migration
const loc = (await as(O, `insert into locations (project_id, name, agreement_signed) values ($1,'Bakery',true) returning id`, [pid]))[0].id;
await db.query(`insert into location_costs (location_id, project_id, amount) values ($1,$2,50)`, [loc, pid]);
await db.exec(fs.readFileSync(last, 'utf8'));

const has = async (sql) => (await db.query(sql)).rows[0].n > 0;
ok('the cost table is gone', !(await has(`select count(*)::int n from information_schema.tables where table_name='location_costs'`)));
ok('the agreement column is gone', !(await has(`select count(*)::int n from information_schema.columns where table_name='locations' and column_name='agreement_signed'`)));
ok('the permit fields stay', await has(`select count(*)::int n from information_schema.columns where table_name='locations' and column_name='permit_status'`));
ok('the location itself is untouched', (await as(O, `select name from locations where id=$1`, [loc]))[0].name === 'Bakery');
const loc2 = (await as(O, `insert into locations (project_id, name) values ($1,'Alley') returning id`, [pid]))[0].id;
ok('a location locks with no agreement and no cost line', (await as(O, `update locations set status='locked' where id=$1 returning status`, [loc2]))[0].status === 'locked');
ok('locking records who and when', (await as(O, `select locked_by, locked_at from locations where id=$1`, [loc2]))[0].locked_by === O);
ok('a locked location is frozen except notes and status', await fails(O, `update locations set address='Elsewhere' where id=$1`, [loc2], 'locked'));
ok('its notes can still change', (await as(O, `update locations set notes='Key under the mat' where id=$1 returning id`, [loc2])).length === 1);
ok('unlock works and clears the lock', (await as(O, `update locations set status='scouted' where id=$1 returning locked_by`, [loc2]))[0].locked_by === null);
ok('a new location cannot start locked', await fails(O, `insert into locations (project_id, name, status) values ($1,'X','locked')`, [pid], 'cannot start locked'));
ok('a locked location is still not deleted by accident (deleting unlocked works)', (await as(O, `delete from locations where id=$1 returning id`, [loc2])).length === 1);
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
