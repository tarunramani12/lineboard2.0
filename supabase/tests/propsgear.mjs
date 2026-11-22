// Script, props, gear and the Direction sheets (migration 0046).
// Usage: node propsgear.mjs <every migration up to 0045> 0046_script_props_gear.sql (the last file is applied after an old project exists)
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
const names = ['owner', 'old', 'art', 'dirh', 'cam', 'cos', 'mem', 'cast', 'prod'];
const U = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await mkUser(n)])));

// ===== an old project made before 0046, with old-style data
const op = (await as(U.old, `select create_project('Old film') as id`))[0].id;
const ot = async (n) => (await as(U.old, `select id from teams where project_id=$1 and name=$2`, [op, n]))[0].id;
const [oArt, oCam, oProd] = [await ot('Art'), await ot('Camera'), await ot('Production')];
await as(U.old, `select import_script($1, $2::jsonb)`, [op, JSON.stringify([
  { heading: 'INT. HOUSE - DAY', elements: [{ kind: 'action', text: 'A kettle.' }] },
  { heading: 'EXT. YARD - NIGHT', elements: [{ kind: 'action', text: 'A dog.' }] },
  { heading: 'INT. CAR - DAY', elements: [{ kind: 'action', text: 'A drive.' }] }])]);
const osc = (await as(U.old, `select id from scenes where project_id=$1 order by sort_order`, [op])).map((r) => r.id);
const bi = (team, cat, name, qty, scene) => as(U.old, `insert into breakdown_items (project_id, scene_id, team_id, category, name, quantity) values ($1,$2,$3,$4,$5,$6)`, [op, scene, team, cat, name, qty]);
await bi(oArt, 'props', 'Teapot', 2, osc[0]); await bi(oArt, 'props', 'Cup', 1, osc[0]);
await bi(oCam, 'equipment', 'Dolly', 1, osc[0]); await bi(oCam, 'equipment', 'dolly', 1, osc[1]);
await bi(oArt, 'wardrobe', 'Red coat', 1, osc[0]); await bi(oArt, 'sound', 'Boom', 1, osc[1]);
await bi(oArt, 'extras', 'Crowd', 20, osc[2]);
await bi(oArt, 'cast', 'Zed', 1, osc[0]); await bi(oArt, 'cast', 'RAVI', 1, osc[1]);
await bi(oArt, 'crew', 'Grip crew', 1, osc[0]);
await as(U.old, `insert into cast_crew_rows (project_id, team_id, name, role) values ($1,$2,'Ravi','Producer')`, [op, oProd]);
const oBlock = (await as(U.old, `select id from schedules where project_id=$1`, [op]))[0].id;
const sitem = async (name, qty, notes, scenes) => {
  const id = (await as(U.old, `insert into schedule_items (project_id, schedule_id, kind, team_id, name, quantity, notes) values ($1,$2,'prop',$3,$4,$5,$6) returning id`, [op, oBlock, oArt, name, qty, notes]))[0].id;
  for (const s of scenes) await as(U.old, `insert into schedule_item_scenes (item_id, scene_id, project_id) values ($1,$2,$3)`, [id, s, op]);
};
await sitem('Teapot', 3, 'china', [osc[1]]); await sitem('Lamp', 1, '', []);
await db.exec(fs.readFileSync(last, 'utf8'));   // 0046

// ===== what the move did
ok('every project got a script row', (await as(U.old, `select 1 from scripts where project_id=$1`, [op])).length === 1);
ok('every scene belongs to the script', (await as(U.old, `select count(*)::int n from scenes where project_id=$1 and script_id is not null`, [op]))[0].n === 3);
const props = await as(U.old, `select p.id, p.name, p.quantity, p.description, t.role_tag from props p join teams t on t.id=p.team_id where p.project_id=$1 order by p.name`, [op]);
ok('schedule props became Props owned by Art', props.length === 2 && props.every((p) => p.role_tag === 'art'));
const tea = props.find((p) => p.name === 'Teapot');
ok('with their quantity and notes as description', tea.quantity === 3 && tea.description === 'china');
ok('and their scenes', (await as(U.old, `select scene_id from prop_scenes where prop_id=$1`, [tea.id])).map((r) => r.scene_id).join() === osc[1]);
ok('schedule prop rows are gone', (await as(U.old, `select 1 from schedule_items where project_id=$1 and kind='prop'`, [op])).length === 0);
const bs = await as(U.old, `select scene_id, props_text, wardrobe, sound, extras from breakdown_scenes where project_id=$1`, [op]);
ok('every scene has a breakdown row', bs.length === 3);
ok('breakdown props became text with quantities', bs.find((r) => r.scene_id === osc[0]).props_text === 'Cup, Teapot x2');
ok('wardrobe, sound and extras became text', bs.find((r) => r.scene_id === osc[0]).wardrobe === 'Red coat' && bs.find((r) => r.scene_id === osc[1]).sound === 'Boom' && bs.find((r) => r.scene_id === osc[2]).extras === 'Crowd x20');
const dolly = await as(U.old, `select i.id, t.name team from schedule_items i join teams t on t.id=i.team_id where i.schedule_id=$1 and i.kind='equipment'`, [oBlock]);
ok('breakdown equipment became one gear row of its department in the first block (merged by name)', dolly.length === 1 && dolly[0].team === 'Camera');
ok('with both scenes', (await as(U.old, `select 1 from schedule_item_scenes where item_id=$1`, [dolly[0].id])).length === 2);
const ravi = await as(U.old, `select id from cast_crew_rows where project_id=$1 and name='Ravi'`, [op]);
ok('breakdown cast matching a person added the scene to that person', (await as(U.old, `select 1 from person_scenes where person_id=$1 and scene_id=$2`, [ravi[0].id, osc[1]])).length === 1);
const zed = await as(U.old, `select r.id, t.role_tag from cast_crew_rows r join teams t on t.id=r.team_id where r.project_id=$1 and r.name='Zed'`, [op]);
ok('an unmatched cast name became an Acting person with the scene', zed.length === 1 && zed[0].role_tag === 'acting' && (await as(U.old, `select 1 from person_scenes where person_id=$1`, [zed[0].id])).length === 1);
ok('the Special effects department exists in the old project with its head role', (await as(U.old, `select r.name from teams t join team_roles r on r.id=t.hod_role_id where t.project_id=$1 and t.name='Special effects'`, [op]))[0]?.name === 'Special effects supervisor');
ok('old breakdown items can no longer be changed', await fails(U.old, `update breakdown_items set name='x' where project_id=$1`, [op]));
ok('Production no longer edits call sheets', (await as(U.old, `select level from team_section_access where team_id=$1 and section='call_sheets'`, [oProd]))[0].level === 'view');
ok('Art edits Props and Direction views it, Camera has none', (await as(U.old, `select level from team_section_access where team_id=$1 and section='props'`, [oArt]))[0].level === 'edit'
  && (await as(U.old, `select level from team_section_access where team_id=$1 and section='props'`, [oCam]))[0].level === 'none');

// ===== a new project
const pid = (await as(U.owner, `select create_project('Film') as id`))[0].id;
const T = Object.fromEntries((await as(U.owner, `select id, name from teams where project_id=$1`, [pid])).map((t) => [t.name, t.id]));
ok('a new project has the Special effects department', !!T['Special effects'] && Object.keys(T).length === 12);
ok('and a script row named after the project', (await as(U.owner, `select title from scripts where project_id=$1`, [pid]))[0].title === 'Film');
await as(U.owner, `select import_script($1, $2::jsonb)`, [pid, JSON.stringify([
  { heading: 'INT. HOUSE - DAY', elements: [{ kind: 'action', text: 'A kettle.' }] },
  { heading: 'EXT. YARD - NIGHT', elements: [{ kind: 'action', text: 'A dog.' }] }])]);
const sc = (await as(U.owner, `select id from scenes where project_id=$1 order by sort_order`, [pid])).map((r) => r.id);
ok('new scenes get a script and a breakdown row', (await as(U.owner, `select 1 from breakdown_scenes where project_id=$1`, [pid])).length === 2);
const head = async (u, name, team) => { await as(U.owner, `select appoint_head($1,$2,$3)`, [pid, `${name}@example.com`, team]); await as(u, `select * from accept_pending_invites()`); };
await head(U.art, 'art', T['Art']); await head(U.dirh, 'dirh', T['Direction']); await head(U.cam, 'cam', T['Camera']); await head(U.cos, 'cos', T['Costume']); await head(U.prod, 'prod', T['Production']);
const joinBy = async (u, team, give) => { const code = (await as(U.owner, `insert into join_codes (team_id, created_by) values ($1,$2) returning code`, [team, U.owner]))[0].code;
  const rid = (await as(u, `select request_to_join($1,$2,'') r`, [code, team]))[0].r; await as(U.owner, `select decide_join_request($1,true,$2)`, [rid, give]); };
await joinBy(U.mem, T['Camera'], 'read'); await joinBy(U.cast, T['Acting'], 'read');

// script
ok('everyone on the project reads the script details', (await as(U.mem, `select 1 from scripts where project_id=$1`, [pid])).length === 1);
ok('the Direction head edits the script details', (await as(U.dirh, `update scripts set title='Night Drive', written_by='A. Writer', registry='WGA', registration_no='123' where project_id=$1 returning title`, [pid]))[0]?.title === 'Night Drive');
ok('a Camera head cannot', (await as(U.cam, `update scripts set title='Hack' where project_id=$1 returning title`, [pid])).length === 0);
ok('nor can a plain member', (await as(U.mem, `update scripts set title='Hack' where project_id=$1 returning title`, [pid])).length === 0);

// props
const prop = (await as(U.art, `insert into props (project_id, team_id, name, description, quantity) values ($1,$2,'Teapot','blue china',2) returning id`, [pid, T['Art']]))[0].id;
await as(U.art, `insert into prop_scenes (prop_id, scene_id, project_id) values ($1,$2,$3)`, [prop, sc[0], pid]);
ok('the Art head adds a prop with a scene', (await as(U.art, `select 1 from prop_scenes where prop_id=$1`, [prop])).length === 1);
ok('Direction reads props', (await as(U.dirh, `select 1 from props where project_id=$1`, [pid])).length === 1);
ok('the owner reads props', (await as(U.owner, `select 1 from props where project_id=$1`, [pid])).length === 1);
ok('Camera does not see props', (await as(U.cam, `select 1 from props where project_id=$1`, [pid])).length === 0 && (await as(U.cam, `select 1 from prop_scenes where prop_id=$1`, [prop])).length === 0);
ok('Costume does not see props', (await as(U.cos, `select 1 from props where project_id=$1`, [pid])).length === 0);
ok('Direction cannot add or change a prop', await fails(U.dirh, `insert into props (project_id, team_id, name) values ($1,$2,'Hack')`, [pid, T['Art']]) && (await as(U.dirh, `update props set name='Hack' where id=$1 returning id`, [prop])).length === 0);
ok('Camera cannot add a prop to Art', await fails(U.cam, `insert into props (project_id, team_id, name) values ($1,$2,'Hack')`, [pid, T['Art']]));
ok('All scenes can be ticked on a prop', (await as(U.art, `update props set all_scenes=true where id=$1 returning all_scenes`, [prop]))[0].all_scenes === true);

// breakdown
ok('the Direction head writes the breakdown text of a scene', (await as(U.dirh, `update breakdown_scenes set story_date='Day 1', day_night='Day', props_text='Teapot, cups', wardrobe='Red coat' where scene_id=$1 returning wardrobe`, [sc[0]]))[0]?.wardrobe === 'Red coat');
ok('a Camera head cannot edit even a department box', (await as(U.cam, `update breakdown_scenes set vfx='x' where scene_id=$1 returning scene_id`, [sc[0]])).length === 0);
ok('nor Costume its own field', (await as(U.cos, `update breakdown_scenes set wardrobe='x' where scene_id=$1 returning scene_id`, [sc[0]])).length === 0);
ok('the Art head cannot edit it either', (await as(U.art, `update breakdown_scenes set props_text='x' where scene_id=$1 returning scene_id`, [sc[0]])).length === 0);
ok('every crew department reads every breakdown row', (await as(U.cam, `select 1 from breakdown_scenes where project_id=$1`, [pid])).length === 2 && (await as(U.cos, `select 1 from breakdown_scenes where project_id=$1`, [pid])).length === 2 && (await as(U.mem, `select 1 from breakdown_scenes where project_id=$1`, [pid])).length === 2);
const castPerson = (await as(U.owner, `select id from cast_crew_rows where project_id=$1 and account_id=$2`, [pid, U.cast]))[0].id;
ok('a cast member sees no breakdown rows until the person is in a scene', (await as(U.cast, `select 1 from breakdown_scenes where project_id=$1`, [pid])).length === 0);
await as(U.owner, `insert into person_scenes (person_id, scene_id, project_id) values ($1,$2,$3)`, [castPerson, sc[1], pid]);
const castRows = await as(U.cast, `select scene_id from breakdown_scenes where project_id=$1`, [pid]);
ok('a cast member sees the breakdown of their own scenes only', castRows.length === 1 && castRows[0].scene_id === sc[1]);
await as(U.owner, `update cast_crew_rows set all_scenes=true where id=$1`, [castPerson]);
ok('All scenes on a person shows them every scene', (await as(U.cast, `select 1 from breakdown_scenes where project_id=$1`, [pid])).length === 2);
ok('cast cannot edit the breakdown', (await as(U.cast, `update breakdown_scenes set notes='x' where project_id=$1 returning scene_id`, [pid])).length === 0);
ok('an outsider reads nothing', (await as(U.old, `select 1 from breakdown_scenes where project_id=$1`, [pid])).length === 0);

// gear and retrieve from block
const b1 = (await as(U.owner, `select id from schedules where project_id=$1`, [pid]))[0].id;
const b2 = (await as(U.owner, `insert into schedules (project_id, name) values ($1,'Block 02') returning id`, [pid]))[0].id;
const gear = async (u, block, team, name, desc) => (await as(u, `insert into schedule_items (project_id, schedule_id, kind, team_id, name, quantity, description, notes, supplier) values ($1,$2,'equipment',$3,$4,2,$5,'old note','Acme') returning id`, [pid, block, team, name, desc]))[0].id;
const g1 = await gear(U.cam, b1, T['Camera'], 'Slider', 'two metre');
const g2 = await gear(U.cam, b1, T['Camera'], 'Tripod', 'sticks');
const g3 = await gear(U.cos, b1, T['Costume'], 'Steamer', '');
await as(U.cam, `insert into schedule_item_scenes (item_id, scene_id, project_id) values ($1,$2,$3),($1,$4,$3)`, [g1, sc[0], pid, sc[1]]);
await as(U.cam, `update schedule_items set all_scenes=true where id=$1`, [g2]);
const exist = await gear(U.cam, b2, T['Camera'], 'tripod', 'already here');
await as(U.cam, `update schedule_items set all_scenes=true where id=$1`, [exist]);
const res = (await as(U.cam, `select retrieve_gear($1,$2) r`, [b1, b2]))[0].r;
ok('Camera retrieves its gear: one added, the duplicate by name skipped', res.added === 1 && res.skipped === 1);
const nb = await as(U.cam, `select i.id, i.name, i.description, i.quantity, i.all_scenes, i.notes, i.supplier from schedule_items i where i.schedule_id=$1 and i.kind='equipment' order by i.name`, [b2]);
ok('the block now has Slider and its own tripod, nothing twice', nb.map((x) => x.name).join() === 'Slider,tripod');
const slider = nb.find((x) => x.name === 'Slider');
ok('the copy keeps name, description and quantity, not notes or supplier', slider.description === 'two metre' && slider.quantity === 2 && slider.notes === '' && slider.supplier === '');
ok('the copy keeps its scenes', (await as(U.cam, `select 1 from schedule_item_scenes where item_id=$1`, [slider.id])).length === 2);
ok('an All scenes tick is not carried over', slider.all_scenes === false);
ok('the existing item in the block stays as it was', nb.find((x) => x.name === 'tripod').description === 'already here' && nb.find((x) => x.name === 'tripod').all_scenes === true);
ok('retrieving again adds nothing', (await as(U.cam, `select retrieve_gear($1,$2) r`, [b1, b2]))[0].r.added === 0);
const cres = (await as(U.cos, `select retrieve_gear($1,$2) r`, [b1, b2]))[0].r;
ok('Costume copies only its own gear', cres.added === 1 && (await as(U.owner, `select 1 from schedule_items where schedule_id=$1 and name='Steamer'`, [b2])).length === 1);
ok('a member who edits nothing copies nothing', (await as(U.mem, `select retrieve_gear($1,$2) r`, [b1, b2]))[0].r.added === 0);
ok('an outsider cannot retrieve', await fails(U.old, `select retrieve_gear($1,$2)`, [b1, b2]));
ok('retrieving from the same block is refused', await fails(U.cam, `select retrieve_gear($1,$1)`, [b1], 'different block'));

// call sheets know their block
const day = (await as(U.owner, `insert into shoot_days (project_id, schedule_id, day_date) values ($1,$2,'2027-01-05') returning id`, [pid, b2]))[0].id;
const cs = (await as(U.dirh, `insert into call_sheets (project_id, day_id) values ($1,$2) returning schedule_id`, [pid, day]))[0];
ok('a call sheet is linked to the block of its day', cs.schedule_id === b2);
const pDay = (await as(U.owner, `select 1 from team_section_access where team_id=$1 and section='call_sheets' and level='view'`, [T['Production']]));
ok('Production reads call sheets but does not edit them', pDay.length === 1 && await fails(U.prod, `insert into call_sheets (project_id, day_id) values ($1,$2)`, [pid, (await as(U.owner, `insert into shoot_days (project_id, schedule_id, day_date) values ($1,$2,'2027-01-06') returning id`, [pid, b2]))[0].id]));
ok('Direction edits call sheets', (await as(U.dirh, `select 1 from call_sheets where id is not null and project_id=$1`, [pid])).length === 1);

// the project can still be deleted
ok('a project with all this can be deleted', !(await fails(U.owner, `delete from projects where id=$1`, [pid])));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
