// Old Bible mood board cards become boards when 0055 is applied to a database that already has projects and cards.
// Usage: node moodseed.mjs <every migration up to 0054> 0055_files_moodboard_pictures.sql
import fs from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
const db = new PGlite()
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin; create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz default now(), raw_user_meta_data jsonb default '{}', created_at timestamptz default now(), last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated; grant usage on schema public to anon, authenticated; create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
  alter table storage.objects enable row level security; grant usage on schema storage to authenticated; grant select, insert, update, delete on storage.objects to authenticated;`)
const files = process.argv.slice(2); const last = files.pop()
for (const f of files) await db.exec(fs.readFileSync(f,'utf8'))
const u = (await db.query(`insert into auth.users (email, raw_user_meta_data) values ('o@example.com','{"display_name":"o"}') returning id`)).rows[0].id
await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [u])
await db.exec('set role authenticated'); const pid = (await db.query(`select create_project('Seed') id`)).rows[0].id; await db.exec('reset role')
await db.query(`insert into moodboard_items (project_id, kind, image_path, caption, description, position, bytes) values ($1,'image',$2,'Warm light','',0,5000), ($1,'text',null,'Colour note','Flour dust, amber',1,0)`, [pid, `${pid}/old.jpg`])
await db.exec(fs.readFileSync(last,'utf8'))
const b = (await db.query(`select title, notes from mood_boards order by position`)).rows
const i = (await db.query(`select image_path, bytes from mood_board_images`)).rows
console.log(JSON.stringify(b), JSON.stringify(i))
console.log(b.length === 2 && i.length === 1 && i[0].bytes === 5000 ? 'SEED CONVERSION OK' : 'SEED CONVERSION FAILED')
