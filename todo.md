# LineBoard to-do list

The single list of open tasks. Read it at the start of every session, tick items when done, add new ones as they come up. Never put keys, secrets or passwords here.

Last updated: 2026-11-26

## IMPORTANT, PARKED: promote the app by website request (owner, 2026-11-25)
Owner will come back to this. No app change is wanted: what blocked people see in the app stays as it is.

**Idea.** No payment scheme yet, so promote LineBoard as free use of the app for a film project, aimed at new filmmakers who have no form of film project management. The promotion lives on the owner's website (not in this repo). The website promotes the app; crew who join projects in the app find their way back to the website.

**What already exists (no new database work).** Migration 0040: sign-up, join codes, email invites and membership are open to everyone (joining someone else's project needs no approval). Creating a project needs the person's VERIFIED email in table `project_creators` (`allowed` 1 by default); `app_settings.project_creation_restricted` is on. This also protects the free Supabase tier.

**Deliverables**
- [ ] Website write-up in `docs/website-copy.md`, ready to paste. Written for first-time and early-career filmmakers (student films, shorts, first features). Plain words, no jargon, no emoji, no exclamation marks. Parts: headline (free film project management for your first films, and what it replaces: scattered documents, spreadsheets, group chats); who it is for; what you get in film order (script with Final Draft, Fountain, PDF and Word import, scene numbers and revisions; shot list; storyboard; breakdown; cast and crew; schedule; props and equipment; call sheets with revisions and PDFs; department PDFs; team permissions); why it helps a beginner (it teaches the professional workflow while you use it); two ways in (join a crew with a code, no approval; or request access to run your own project, free, with a credit in return); a demo placeholder (60 to 90 second screen recording plus 3 or 4 screenshots, script to call sheet); fine print (free in early access, limited spots, personal reply). Check every feature named against `app/src/lib/sections.ts` so nothing hidden or unfinished is promised.
- [ ] Request-access box. A button on the website opens a box styled like an existing box on the owner's website (need to see how it is built: the website files or a link to the live page; if not available, deliver the box as plain text and fields). Fields with helper text: name; the email you will sign up with (must match); project title; type and length; stage; your role; crew size and shoot dates; "tell me about your project and how LineBoard would help you"; the credit agreement (below); a short privacy notice; a confirmation message after sending. The message is emailed to the owner, who allows or declines.
- [ ] Credit term (owner idea). The box shows read-only agreement text and a required tick box; Send stays disabled until it is ticked. Draft wording, to confirm: "By sending this request I agree that, if I am given access, I will credit LineBoard (lineboard.app) in the end credits of my film, or in its description where it is published, for projects I run with it. I understand my access may be ended if I do not." The same text is appended to the end of the email the owner receives, added by the form handler so it cannot be skipped, with the date and time. That is the record of consent.
- [ ] Legal notes (general information, not legal advice; the owner asked whether this is legal and the answer was yes, it is a common deal, like attribution licences): a required tick box plus a copy in the email is a normal click-to-agree record. Make the credit specific (suggested line "Planned with LineBoard, lineboard.app"); allow for festival or platform limits and unreleased films ("where reasonably possible", "if the film is released"); name the remedy as ending access (suing over a missing credit is not practical); add a short privacy notice because names and emails are collected (hosting is in the EU, so EU rules on personal data and fair terms for individuals apply); repeat the credit term in one sentence in the approval reply. Optional: an attorney check through the Rocket Lawyer connector, only if the owner asks (it shares the wording with them).
- [ ] Owner routine per request: read the email; reply (with the one-sentence credit reminder); in the Supabase Table Editor, table `project_creators`, insert the person's email with `allowed` 1; tell them to sign up or use Google with that exact email (the verified-email match is what unlocks New project). Keep a simple list of who asked and what they shoot.
- [ ] Promotion: post the write-up and demo in filmmaker communities and film schools (r/indiefilm, r/filmmakers, Discord groups, local film groups), linking to the website.
- [ ] Decisions still open: which email address receives the requests; where the website lives and how the existing box is built; final credit wording.

**Verification when done.** Copy checked against the real section list and the sign-up rules; if the website files are available, render the box locally at desktop and phone width, confirm Send is disabled until the box is ticked and the agreement text is appended to the email.

**Not doing.** App changes (including the note blocked people see), payments, an in-app request form with its own table. Full plan file: `/Users/tarun/.claude/plans/i-want-my-app-joyful-snail-of-28cb9489-856e-4546-935d-f6632add6fc9.md`.

## Call sheet PDF redesign (2026-12-10) - approved by owner, committed and deployed
- [x] New layout is in `app/src/lib/callsheetPdf.ts` (black title band, boxed key facts, ruled tables, black/white/grey only; accents like u + dots now fixed with NFC). Preview image: scratchpad `prev/new.pdf.png`. Owner to approve, then commit, deploy and check a real download (multi-page, notes, cast looks).

## Cast availability (removed from the app 2026-11-26, to build later)
- [ ] LATER (owner will build it): cast availability. It was on the Schedule page: a 'Cast availability' card with 'Mark unavailable' (pick a cast member, dates, note), a badge on a scene strip when a cast member is unavailable that day, and a banner at the top listing scenes placed on such days. Removed from the screens now (built, tested live earlier). The database table `cast_unavailable` and its rules (migration 0019, tests in `supabase/tests/schedule.mjs`) are still in place and untouched, so nothing is lost. Deployed 2026-11-26. Location availability on the Locations page is a different thing and stays.

## Downloads: one zip with PDF and CSV (2026-11-26) - BUILT and DEPLOYED 2026-11-26 (0b04f522); the files were swept into commit 67b728f (message 'Deeper red on the unlock button', made by a parallel commit), not pushed
- [x] Tables now download as ONE zip with a PDF and a CSV (button 'Download shots', 'Download locations', and so on): Shots, Breakdown, Cast and crew, Props, Gear (Props and gear page, Camera gear checklist, Lighting gear list), Schedule block, Locations (PDF now has the location photos with pen marks; CSV is text only: address, latitude, longitude, parking, hospital, permit, scenes, dates, notes, links, contact when allowed), Makeup and hair, Camera roll, Camera test. PDF only: Storyboard, Call sheet, Lighting diagram (and its Picture), Project bible, Script (kept its three choices). Progress report, backup and Files unchanged.
- How: `Report.csv` (own columns per report) and `Report.pictures` in `lib/reportPdf.ts`; `buildReportBundle` + `zipBundle`; `useReportDownload` downloads a zip when the build returns a bundle. Hidden columns (cost, contacts) are hidden in the CSV too. CSV: byte-order mark, comma separated, formula guard. 207 unit tests, tsc and build pass; real outputs checked from sample data (PDF pages and CSV looked at).
- [ ] NOT checked in a signed-in browser: a real Locations download with photos from storage, every other button, a person without download rights. [ ] Decide: German Excel may open a comma CSV in one column (semicolon would fix it); the progress report CSV is comma too. [ ] Deploy after the owner has seen the pictures.

## Pickups, extra shots and the camera report buttons (owner spec 2026-11-26) - BUILT, 0072 applied by the owner, DEPLOYED and committed 2026-11-26
- [x] 0072 applied by the owner; app deployed.
- Spec as built: every shot row on the call sheet has Add pickup (also in the Skipped shots section); it opens an editable dialog that copies the shot except its number, plus a REQUIRED text appended as `number-text`. A shot can have many pickups; a pickup has no pickup button. Section 'Extra shots for today' with the button Add extra shots for today: any scene of the script, then a shot dropdown (existing shots of that scene, copied like a pickup, text required) or Add new (typed number and a description). Both are rows of the new table `day_shots` (one day only), NOT in the Shots list, storyboard, schedule or scene counts; no shot number changes. Own status, OK take and comment; status counts include them; wrap skips planned ones, reopen restores. The progress report has a line for each (label = the number, 'Pickup' in the PDF and a Pickup column in the CSV). Deleting one removes it everywhere; its camera takes stay with the number kept as text (`camera_report_takes.shot_label`). Deleting a parent shot deletes its pickups; the Shots delete bar warns and suggests Dropped. A wrapped day is locked for them too.
- Camera report: buttons Continue shot (same shot, next take), New shot (only the scene is kept), New scene (empty). Picking a shot sets the take to 1, or one more than that shot's highest take in ANY roll (a take typed by hand is not overwritten). The first row starts at take 1. The Shot dropdown lists pickups and extra shots live (5 s refresh), hiding those of wrapped days.
- [ ] Browser test with a real account after the migration: add a pickup (copy, required text, number), add an extra shot (existing shot and Add new), status and OK take, wrap and reopen, progress report PDF/CSV, delete, camera report dropdown and take numbers, the three buttons
- [ ] Not done: pickups are not in the project backup file or in the call sheet PDF or email (the published snapshot has no shots); decide later

## Progress report after each shoot day (built 2026-11-26; plan in docs/progress-report-plan.md)
- [x] 0070 and 0071 applied (0071 pasted by the owner) and verified; app DEPLOYED and committed 2026-11-26.
- [ ] Browser test with a real account after deploy: wrap a day (planned shots become skipped), see the Skipped shots section and the reminder on the next day, reopen, Schedule download, Files zip, Overview today's card, camera report Shot dropdown, OK take and comment on a call sheet shot
- [x] OK take column in the Shots list and the shots PDF; Overview note for unwrapped days; email function redeployed (2026-11-26)
- [x] PICKUPS and EXTRA SHOTS: see the section below (built, 0072 applied, deployed 2026-11-26)
- [x] OK take field built (0069 applied); [ ] deploy and commit; [ ] optional: OK take column in the shot list and the shots PDF

## Call sheets: one state (2026-11-26) - 0068 applied, app deployed
- [x] 0068 applied by the owner and verified; app DEPLOYED and committed. [x] `send-email` function redeployed (version 4).
- [ ] Browser test after deploy: new block shows a sheet per day, unlocked; lock one, publish; unlock a published sheet (it disappears for the crew); lock all, Publish all, Send (only enabled when all are published)
- [ ] Remove the unused diff helpers and the `.lb-chg` CSS from the old revisions design

## Call sheet publishes only when locked (2026-11-26)
- [x] 0067 applied live and tested; app built. DEPLOYED and committed 2026-11-26 (the app now matches the database rule).

## Call sheet shots under scenes (2026-11-26)
- [x] Built, DEPLOYED and committed 2026-11-26. [ ] Decide: list the day's shots under each scene in the call sheet PDF too (needs shots in the published snapshot and revision marks)

## Time to shoot (2026-11-26)
- [x] Built, 0066 applied, DEPLOYED and committed 2026-11-26. [ ] Later, if wanted: totals per scene and per shoot day with a long-day warning (owner said not now); a separate set-up time

## Lighting diagram glass bar (2026-11-26)
- [x] Built (tsc, 194 tests, build pass). [ ] NOT deployed, NOT committed. [ ] Owner to try: select a light, wall, furniture and a line on the iPad; bar near the right edge; the Label row; whether 40px buttons are comfortable with the Pencil

## Pen and palm (2026-11-26)
- [x] Built, 194 unit tests, tsc, build pass. [ ] NOT deployed, NOT committed. [ ] Owner to try on the iPad with the Pencil: rest a palm and knuckle on the frame, photo and lighting drawings; try both settings of the switch; then say whether a finger should scroll the page over the drawing

## Deployed 2026-11-26 (ff6b154c)
- [x] Everything from today deployed (shot window, fixed-size pop-ups, camera report sheet, dropdown look, camera and makeup icons, Team and access cards). Review fixes: hooks called after an early return on the Script and Cast and crew pages (could crash when access changed), a no-op comparison in the camera PDF. Lint has no errors (warnings remain), 190 unit tests and all database suites pass.
- [x] Installed-app updates: `lib/updates.ts` asks for a new version when the app opens, returns to the front, and every 10 minutes, and reloads on the next return to the front once a new version is active. [ ] Owner: the first update to reach the home-screen app is still the slow old way; later ones should be fast. Check after the next deploy.
- [x] Committed and deployed 2026-11-26 (owner asked). Not looked at in a browser: everything from today.

## Camera report as a paper sheet (2026-11-26)
- [x] The roll's facts and the takes table sit on one paper sheet (title, boxed header fields, ruled table, notes). `RowsEditor` got a `sheet` option (CSS grid, `.lb-gt`): one line per take from 1280px wide, two lines below that (sideways scroll under about 690px). + Add take and Continue scene / New scene are unchanged. tsc, 190 tests, build pass.
- [ ] NOT looked at in a browser, NOT committed, NOT deployed: check on a desktop, iPad landscape and portrait, and a phone; light and dark; a read-only person (no row buttons). Camera test and Lighting tables keep the old look (could get the same sheet if wanted).

## Shot window changes (2026-11-26)
- [x] Frame now sits in Details under the Description with an Edit (or View) button; it opens on a full page and closing returns to the shot window (no separate Frame tab). The row thumbnail opens Details. Lighting diagrams of the scene sit under the frame with the same Edit button (Add a diagram for Lighting editors); the Lighting tab shows them with the fixture key. The shot window keeps one size on every tab (`lb-dialog--fixed`). People who may edit a department see an Edit button in that department's tab (goes to its page: Breakdown, Makeup and hair, Continuity and Mood board open on this scene); everyone else keeps the read only view and the Open link. tsc, 190 unit tests and the build pass.
- [ ] NOT looked at in a browser, NOT committed, NOT deployed: Details with a frame, Edit and close back to the window, fixed size across tabs on iPad and phone, a lighting diagram Edit from a shot, an editor and a viewer in each department tab
- [ ] Decide: Camera, Cast, Schedule, Locations, Props and Gear Edit buttons open the page, not a row for this scene (no scene filter on those pages yet)

## Full-page editors (2026-11-25)
- [x] Lighting diagram and Storyboard frame now open as a full page like the script editor: Save and a close cross at the top right, asks before closing with unsaved changes (`components/FullPage.tsx`). Lighting diagrams have a Pen, Eraser, Undo stroke and Clear drawing (strokes saved inside the diagram's shapes, no migration). tsc, 186 unit tests and the build pass.
- [x] DEPLOYED 2026-11-25 (f04453e4). [ ] NOT looked at in a browser, NOT committed: draw on a diagram with a finger and pencil, Save and X on a diagram and a frame, the unsaved-changes question, dark mode pen colour, Picture and PDF download with strokes, phone width

## Header layout and Camera section (2026-11-22)
- [x] Info bar and quick bar moved into the right column beside the section list, floating rounded panels (tablet and desktop). [ ] Owner to check on the iPad: scrolling keeps the bars fixed, Account pages, dark mode, a crowded quick bar; [ ] commit; [ ] deploy
- [x] Camera section built (gear checklist, camera report, camera test), Lighting and grip built (gear list, lighting diagrams with a drawing), Shots page Camera and Lighting tabs (camera report takes only, diagrams only). 0063 applied live; tsc, 186 unit tests, 36 database suites and the build pass.
- [x] 0064 run by the owner, 0065 applied (Camera has no old Gear page), both verified, app DEPLOYED 2026-11-22 (1793ddf8)
- [ ] Decide: lock Lighting and grip out of the old Gear page too (it has its own gear list now)
- [ ] Browser test with a confirmed test account after 0064: a camera head adds a gear item and ticks Out and In, a roll with takes (scene picker, copy row), a camera test with clips, a lighting diagram drawn on the iPad with a finger and a pencil (place, move, turn, copy, delete, fixture key row added for a numbered light), Picture and PDF downloads, the Camera and Lighting tabs in a shot, a cast member sees neither, phone width of the typed-into tables
- [ ] Optional: copy a gear list from an earlier block; pictures on camera test clips; the diagram drawing inside the PDF
- [x] Team and access uses collapsible cards (`CollapseCard`) for Invite by email, Requests to join (open when someone waits), each team, What each team can see, Who reads the script, Who sees draft blocks (2026-11-26; tsc, tests, build pass; NOT looked at in a browser, NOT deployed)
- [x] Committed 2343fc9 (2026-11-25, not pushed)
- [x] Shot dialog tab order: Details, Frame, Continuity, then Cast, Makeup and hair, Where and when, Needs, Moodboard (tsc and tests pass; NOT looked at in a browser, NOT deployed)
- [ ] Lighting and grip section: gear list (own table like the camera checklist: item, category, qty, size/rating, serial no., supplier, prep and return date, Out, In, scenes, notes) and Lighting diagram table (one row per diagram, several per scene; opens a drawing area plus setup facts, fixture key and practicals). Fields suggested 2026-11-22, owner has not approved them yet
- [ ] Shots page, read-only context: from Lighting and grip show ONLY the lighting diagrams of the scene (not the gear list); from Camera show only the camera report
- [ ] PARKED: Camera Setup page (one row per camera with every setting, plus a LUT library: name, version, input, output, monitor or recorded)
- [ ] PARKED: framing chart PDF, camera plan sheet, rental quote (owner said no costs)

## Data model rebuild (owner said go 2026-11-17)
- [x] 0046 written and tested locally (57 checks), app screens built. [ ] Owner pastes 0046 in the SQL Editor; [ ] live Chrome test; [ ] deploy; [ ] docs/planning-document.md update
- [ ] PARKED: red box and filter. A small red box in the quick action bar of a department's page (Props for Art, Gear for Costume, Makeup and hair, Sound, Special effects, VFX) with the number of breakdown sheets that have something in that department's box; clicking it opens the Breakdown filtered to those sheets. Breakdown page gets a matching filter button in its quick action bar (owner, admins and Direction pick the department). Camera, Lighting and grip, Production and Post show none for now. Needs `department_templates.breakdown_field`.
- [ ] PARKED: layered links between departments' tables (read only references)

## Requested 2026-11-17
- [x] Fixed: email invites were never accepted on sign-in (a request that was never sent)
- [ ] Owner: delete the row `lbtest-claude@example.com` from `project_creators`
- [x] Script editor: lines no longer cut off when zoomed (refit on zoom, width, font load, rotation)
- [x] Shots page has two sub pages: Shots (list) and Storyboard (large cards), same buttons and folds
- [x] Equipment is called Gear everywhere people read it (internal names unchanged)
- [x] Departments, heads and per-department access: written and tested locally (0045, 60 database checks), app screens done. [x] 0045 applied, browser tested live, deployed 2026-11-17; [ ] one Cast and crew row with several departments (person_departments); [ ] name heads for existing departments that have members but no head
- [ ] Later (owner said wait): layered ownership model (project / block / call sheet) and links between departments' tables
- [ ] Reminder: 'Owning team' / 'Managed by' wording. Use one name everywhere and hide the field when only one team could own the row

## Deployed 2026-11-17
- [x] Block 01 default schedule (0044) and the whole batch since 2026-11-16 deployed
- [ ] Owner: run the cleanup SQL for the leftover test account `lbtest1794869664@example.com` / project 'Layout test'
- [ ] Not committed to git yet (say 'commit' when you want it)

## People and departments (2026-11-17)
- [x] 0043 applied (owner pasted it 2026-11-17; verified)
- [x] Browser test of the person dialog, Cast and Crew sub pages, roles (20 checks, desktop and phone)
- [ ] Still to test in a browser: call times on a call sheet, Detect cast, join with a code and a role. (deployed)
- [ ] Decide: should the call sheet cast list use each person's scenes instead of matching names?
- [ ] Decide: backup zip does not include Cast and crew; add it (contacts need care)

## Owner requests of 2026-11-16 (built, type-checked, unit tests pass; NOT browser-tested, NOT committed, NOT deployed)
- [x] Script: new projects give the Direction team edit on Script (migration 0042 applied through the connector). Other teams stay at none; existing projects unchanged.
- [x] Phone bar says Crew instead of Cast (short name); the full name stays Cast and crew.
- [x] Cast rows no longer have call time and make-up time (form and table); crew rows keep them.
- [x] Swipe to delete: swipes can start on buttons, a lean towards sideways, a flick opens it; trackpad decides once per gesture.
- [x] Locations: Breakdown location and Schedule shoot-day location are now a dropdown of the Locations page plus Type a location.
- [x] Layout (2026-11-16): on screens 640px and wider the section list now starts right under the logo bar and runs to the bottom; the info bar and quick bar sit beside it at the top of the content (HeaderSlot in `HeaderShell.tsx`, `--topbar-h` and `--header-h`). Checked in Chrome at 1440, 1180 and 390 wide with a test account (deleted). Also checked: new project has Direction at edit on Script; phone bar says Crew.
- [ ] Still not browser-tested: swipe to delete on a real iPad, Breakdown and Schedule location dropdown, cast form without call times. Then deploy
- [ ] Call sheet cast table still has Make-up and Call columns that are now always empty or the general call: decide whether to remove Make-up there

- [ ] Owner: delete the leftover test data from the 2026-11-16 layout check (my cleanup SQL was declined): in the Supabase SQL Editor run the delete of project 'Layout test', the `project_creators` row and the auth user for `lbtest1794869664@example.com` (exact SQL was given in chat)

## Google sign-in: LIVE (published by the owner 2026-11-15; button switched on and deployed)
The Continue with Google button shows on Sign in and Create account (`VITE_GOOGLE_SIGNIN=on` in `app/.env.local`). Supabase answers with a redirect to Google.
- [x] Privacy and terms pages written short (only what is needed and legal; `/privacy`, `/terms`, `app/src/pages/Legal.tsx`), linked under the sign-in and sign-up cards. DEPLOYED 2026-11-15 together with the new Overview, Locations name and unstretched phone buttons; both pages answer 200 on lineboard.app. Not committed.
- [x] Contact email on the privacy and terms pages is `lineboard.app@gmail.com` for now (set in `app/.env.local` as `VITE_CONTACT_EMAIL`, DEPLOYED 2026-11-15).
- [ ] Create `support@lineboard.app` (Cloudflare, lineboard.app, Email, Email Routing: enable, create address `support`, destination `lineboard.app@gmail.com`, confirm the email Cloudflare sends, send a test). THEN change the contact everywhere it is used: `VITE_CONTACT_EMAIL` in `app/.env.local` (then redeploy), Google Auth Platform (Branding: user support email; Contact information: developer contact email, if Google allows an address that is not the account's own), and any other page or setting that shows the Gmail. Also route `abuse@` and `noreply@` if wanted (see `docs/operations.md`, known gaps).
- [ ] Owner, after the pages are live: Google Auth Platform, Branding: home page `https://lineboard.app`, privacy `https://lineboard.app/privacy`, terms `https://lineboard.app/terms`, authorized domain `lineboard.app` (leave `supabase.co` out). Do NOT upload an app logo (a logo can trigger Google's review). Save. If Google asks to verify the domain `lineboard.app`, that is done in Google Search Console with a TXT record in Cloudflare.
- [x] Owner published the Google app
- [ ] Owner tests with a second Google account (owner does this himself). Remember a new Google user can sign in but cannot create a project unless their email is in `project_creators`.
- [x] Button switched on and deployed 2026-11-15
- [ ] Optional, later: Google may show "Google hasn't verified this app" to new users. Plain meaning: Google has not checked LineBoard itself. For apps that only ask for name and email it is usually not needed, but if users see the warning you fill in Google's verification form (free, takes days to weeks). Not needed to start.
- [ ] Before selling LineBoard: add a German Impressum page (name and address of the operator), have a lawyer read the privacy and terms drafts, and settle who is the data controller for crew details
- [ ] Apple sign-in stays off until the owner pays for the Apple developer account (not planned)

## Project creation by invitation (live 2026-11-14, temporary until payments are decided)
- Rule is ON and stays on until the owner has decided the payments, plans and prices: only emails in table `project_creators` can create projects (1 each by default; `unlimited` for the owner's two emails). Add someone: Supabase dashboard, Table Editor, `project_creators`, Insert row, type the email, Save. Remove the rule later: `update app_settings set project_creation_restricted = false`.
- [ ] Owner: delete the leftover test row `lbcreate1794660460271@example.com` in `project_creators` (my cleanup SQL was declined; its account and project were already deleted)
- [ ] Payments proposal is stored for later discussion in the plan file `/Users/tarun/.claude/plans/lets-plan-a-location-snuggly-robin.md` (provider recommendation, project pass, limits, legal pages)
- [ ] Watch Supabase free storage: new projects now default to a 350 MB picture limit

## Locations section (approved plan: /Users/tarun/.claude/plans/lets-plan-a-location-snuggly-robin.md)
Built and browser-tested 2026-11-14: database (0038, 0039 applied), page, photos with drawing, scenes, availability, costs, lock, maps, weather function deployed, call sheet blocks, PDFs, backup. Deployed, NOT committed.
- [x] Real browser tests done 2026-11-14 (desktop and phone, live database, test accounts deleted): 16 checks on the Locations page and 10 on a two-location call sheet, weather function answered with live MET data
- [x] Deployed 2026-11-14 (lineboard.app serves the new build)
- [x] Committed and pushed 78a5037 (2026-11-15)
- [ ] Still to look at on a real phone: the long Locations dialog (buttons are at the bottom of a scrolling form)
- [ ] Later: calendar download (.ics) for locations
- [ ] Keep an eye on map use (OpenStreetMap light use): review when LineBoard has real users, move to a paid tile provider if it grows
- [ ] Before selling LineBoard: confirm MET Norway terms and usage limits (credit line, header, cache rules); the weather function sends User-Agent `LineBoard/1.0 (https://lineboard.app)`
- [ ] Shoot day booking: `location_availability.day_id` exists but nothing sets it yet (Schedule could mark a day booked automatically)

## Payments and plans (decided 2026-11-15, see summary.md and the plan file is-there-a-free-rustling-feigenbaum.md)
- [x] Plan ladder locked: Free 40 MB, Micro 150 MB EUR 1.49, Basic 1 GB, Standard 2 GB, Plus 4 GB
- [x] Egress and profit calculator built (euros, per plan): `calculations/egress-calculator.html`
- [ ] Check on the live pages: Polar current plan fees, competitor pricing pages, today's USD to EUR rate (Supabase and Paddle prices checked 2026-11-15); replace the calculator's estimates with real usage after launch
- [ ] Measure real storage per scene to confirm the "about N scenes" labels
- [ ] Settle: provider, refund rule for small payments, Micro yearly option, Steuerberater and business registration
- [x] Picture cache built and tested locally 2026-11-15 (not deployed; check with real files after deploy)
- [x] Migration 0041 applied and everything deployed 2026-11-15. [ ] Owner: open /usage signed in and check the numbers; commit and push when the owner says so. Usage dashboard for the app owner (owner decision 2026-11-15: build whatever data is available, found, fetched or calculated to keep track of the app; add more as new data becomes available), a page inside LineBoard a page inside LineBoard gated by an owner list (database functions refuse everyone else). V1 from existing data: accounts (total, new, last sign-in), projects, admins and projects per admin, people per project, storage per project and per admin. V2: egress log (who opened which project's pictures, count and bytes; with the picture cache it shows requests, not Supabase's billed bytes) plus a cost estimate or Supabase usage figures (check what the management API exposes). V3: plan and income after the payment provider is chosen. Needs a privacy page line about usage logging. Open question: also a per-customer "my usage" view (storage against plan limit), which the plan limits need anyway.
- [x] Install banner (Android button, iPhone hint) and manifest id/categories built, tested in Chrome and DEPLOYED 2026-11-15
- [x] Usage-bar change (storage bars only for project owner and admins) deployed 2026-11-15; owner to check as a member
- [ ] Owner to check on real devices: install banner (iPhone, iPad, Android), sign out then sign in lands on the home page, Usage link now in Account settings (App admin section)
- [x] Read-only offline project data built, tested and deployed 2026-11-15
- [ ] Owner to check on a real device: open a project online, turn on airplane mode, reload; the pages opened before should show; the Shot list and Storyboard fold buttons stay on screen while scrolling
- [ ] PWA: optional manifest screenshots
- [ ] Later: show 'saved copy' and its age on pages while offline; a friendlier message instead of 'Loading' for pages never opened before, then later Capacitor wrapper and store accounts if there is demand

- [ ] Check on a real phone after deploy: Script page (Lock and Set target runtime in the hamburger menu, sticky Scenes button) and the Shot list fold button beside the info

## Scene search (built and DEPLOYED 2026-11-15, not committed)
- [x] Search on Shot list, Storyboard (floating button) and Script (a bar under the top bar: Scenes button, search, zoom pill at the far right) (`components/SceneFind.tsx`, `lib/sceneSearch.ts`): the cross clears and closes; matches scene number and heading, and on Script also the scene text (only scenes the person may read)
- [ ] Owner: delete the leftover test row `lbfindtest@example.com` in `project_creators` (my cleanup SQL was declined; the test account and project were deleted)
- [ ] Owner to look at it on a real phone and in dark mode (Chrome checks passed at 1280 and 390 wide)
- [ ] Filter button next to the search (owner asked to keep this for later): INT / EXT, DAY / NIGHT, DAWN / DUSK from the heading (`headingParts()` in `lib/schedule.ts`), plus "Revised" on Script and "No shots yet" on Shot list and Storyboard; OR within a group, AND across groups, combined with the search; badge on the button shows how many are on

## Script editing mode and navigation choices (built 2026-11-16, NOT deployed)
- [x] Deployed 2026-11-16 (deployment a68b8f78, not committed). [ ] Owner: say "commit" to save it to GitHub
- [ ] Owner to check on a phone and a tablet: write the first scene of an empty script, add a scene at the end and after a scene, edit a scene, the line kind buttons, Enter and Tab, Save and the X, zoom, then the Navigation card in Export and settings (untick Props, see it leave the bar; Export and settings cannot be unticked)
- [ ] Delete the unused old editor CSS (`.lb-editor*`, `.lb-preview`, `.lb-script-input`)
- [ ] Idea, not asked: page breaks drawn every page in script editing mode; scene number shown at the left margin

## Seamless header (built 2026-11-16)
- [x] Deployed 2026-11-16 (deployment 137cb171, not committed). [ ] Owner to check every page on a phone and a tablet, light and dark: the header is one colour with no lines, the stripes at the top left, the hamburger, the quick actions, the sidebar or bottom bar
- [ ] Watch the crowded quick bars on a narrow phone (Locations, Cast and crew, Breakdown): they wrap, so the header grows; decide if some should move into the hamburger
- [ ] Delete the unused `.lb-page-head` CSS rules

## Shots page (merged 2026-11-16)
- [ ] Owner to check on a phone and a tablet: the rows with pictures, opening a shot (Details and Frame tabs), drawing a frame, Mark done and Reopen, both PDFs, the picture size limit, drag to reorder
- [ ] Tablet portrait (640 to 899 px): the size, lens and team cells stack on separate lines in a shot row; put them on one muted line like on a phone

## Static page header (built 2026-11-16, NOT deployed, NOT committed)
- [x] Deployed 2026-11-16 (deployment 2ca81194). [ ] Owner: say "commit" to save the page header, design pass and page bar to GitHub
- [ ] Owner to check every page on a phone and a tablet after deploy: Script, Shot list, Storyboard, Cast and crew, Locations, Props, Equipment, Breakdown, Project bible, Schedule, Call sheets, Team and access, Overview, Projects, Account settings, Usage
- [ ] Delete the unused `.lb-page-head` CSS rules
- [ ] Decide: keep the Props and Equipment copy row and the Call sheet publish buttons in the page content, or move them into the hamburger

## Design consistency fixes (2026-11-16)
- [x] Shared Dialog in all pages; tokens for the hard-coded colours; one pen palette; round chips and loose radii; duplicate CSS removed; heading classes and wording (deployed)
- [x] Opaque page bar (scene list, fold all, search, zoom) on Script, Shot list and Storyboard (deployed)
- [x] Committed and pushed df131f4 (2026-11-16)
- [ ] Move the repeated inline styles (CallSheets 31, TeamAccess 29, Schedule 17, Items 15) into classes
- [ ] Owner to check on devices: the page bar on the Script, Shot list and Storyboard (phone and tablet), the pop-up windows (Escape, phone), the round chips now with small corners

## Parked: production money (budget, costs) feature (2026-11-26, come back later)
- [ ] Owner wants something that works well with budgeting, costs and other production items. Not started, no scope chosen yet.
- State today: no budget, rates, actuals or cost reports. Money was removed from Locations (0058) and price fields are hidden on Props and Gear (the `schedule_item_costs` table and `can_see_costs`, limited to Production, owner and admins, still exist).
- Data it could draw on: shoot days (crew-days), Cast and crew with departments, Gear per department per block, Locations, schedule blocks.
- Questions to settle when we return: (1) scope: Budget with actuals, cost tracking only, or a full production office (purchase orders, expenses, receipts, deal memos, daily cost reports); (2) numbers: typed by hand with suggestions, fully manual, or calculated from the schedule. Keep money in one place, not scattered across pages.

## Later / waiting
- [ ] Delete the unused `u6835386282@id.gle` Google account (myaccount.google.com, Data & privacy, Delete your Google Account). Owner, after the Gmail account exists.
- [ ] Optionally shut down the old Google Cloud project `lineboard-514708` under the personal Google account (IAM and Admin, Settings, Shut down) once Google sign-in works.
- [ ] Test data: 14 `lb*@example.com` accounts and 5 test projects stay until ALL testing is finished (owner decision 2026-11-14). Then delete the projects (with storage files) first, then the accounts.
- [ ] Leaked-password protection: needs Supabase Pro plan. Switch it on when upgrading (Authentication, Sign In / Providers, Email).
- [ ] Optionally set a `support@lineboard.app` forwarding address (Cloudflare Email Routing) for the Google support email.
- [ ] Check the phone controls pass on a real phone (deployed 2026-11-14), then say "commit" to save it to GitHub (not committed yet).
- [ ] Real iPad and phone review still open from earlier sessions.

## Done recently
- [x] Supabase Auth URL settings confirmed by the owner.
- [x] Phone controls pass deployed (three-line menus, icon buttons, lock icon, zoom pill, dropdown carets).

- [x] Invite by email sends an email (0048 applied, function v2); join codes need a head of department (0048 + app)
- [ ] Owner: Supabase Authentication, SMTP settings through Resend (steps given 2026-11-18)

## Email decisions (owner, 2026-11-18)
- Email is used ONLY for: join requests (and invites, which are how people join), password changes, signing up, call sheets. Every other alert stays inside the app.
- [x] Backup zip now includes Cast and crew (people, contacts the person may see, department roles, scenes). Built, type-checked; NOT deployed yet. Props, schedule and call sheets are still not in the backup.
- [ ] Timer: send the email queue every minute and keep the free project awake: `supabase/migrations/0049_email_timer.sql` is written; the approval prompt declined running it through the connector, so the owner either allows it or pastes it in the SQL Editor (replace PASTE_ANON_KEY).
- [ ] support@lineboard.app (and abuse@, because every email footer already names abuse@lineboard.app): Cloudflare Email Routing, owner does it
- [x] CALL SHEET EMAILS built 2026-11-18 (see below; migration 0051 and function v3 are LIVE, the app is built but NOT deployed because the approval prompt declined the deploy). Original spec: Sending works per BLOCK. Someone from Direction goes to the block and locks all its call sheets; only then can the block's call sheets be sent. One send emails all the block's sheets as PDFs to EVERY team member of the project, whether or not they are in that block. If any sheet is not locked and a Direction member still sends, show an error first that they can ignore and send anyway. The PDFs show a locked or unlocked icon at the top right of every page. Open questions for the plan: how this relates to today's publish and revisions, whether crew rows without accounts also get it, and the daily email caps (40 per project) which a whole-project call sheet send will exceed.
- [x] Daily email limits are now settings (migration 0050 APPLIED 2026-11-18): 80 a project, 90 in all per day (Resend free plan is 100 a day and 3,000 a month, shared with sign-in emails). After upgrading Resend run the two lines in the header of `supabase/migrations/0050_email_caps.sql`.
- [ ] Owner: switch on sign-up confirmation: Supabase, Authentication, Sign In / Providers, Email, turn ON "Confirm email", Save. (The sign-up page already shows "Check your email".) Afterwards test accounts need a real inbox or a Resend test address plus admin confirm; tell me and I adjust the test pattern.
- [ ] Invite email is sent at once by the app (kickEmail after Make head, in the deployed app); the minute timer (0049) is the safety net. Not yet tested live with a real invite.
- [x] Email timer RUNNING (owner pasted 0049 2026-11-18): cron job `send-email-queue` every minute, last response 200 `{"sent":0,"failed":0}`. Daily caps set back to 40 a project and 80 in all (`app_settings`).
- [ ] Deploy the app with the call sheet lock and send (built, type-checked, 151 unit tests, build passes). Then test once on a project that has only the owner and test addresses (`delivered+x@resend.dev`): lock, send, open the email and PDFs, check the padlock.
- [ ] LATER (owner): upgrade Resend to Pro (about USD 20 a month, 50,000 emails a month) before big call sheet sends; then raise `app_settings.email_cap_project` and `email_cap_total` (see header of 0050).
- [ ] Call sheet email: PDFs are always A4 (Letter removed). A person with an account who is also on Cast and crew with the same email gets one email only.
- [ ] Deploy the Breakdown whole-page sheet with the Camera box (DEPLOYED 2026-11-18, migration 0053 applied); then look at it on an iPad (tap a scene, write in every box, Previous and Next, the PDF has a Camera column and Notes last)
- [ ] Phone: the info bar and quick bar are sticky like the logo bar so they bounce and spring back together at the top (CSS in the phone block of index.css, DEPLOYED 2026-11-18). Owner checks on an iPhone: pull down at the top, scroll a long page, open a page with a crowded quick bar. Tablet and desktop keep the fixed bars.
- [ ] WAITING for the owner: the Liquid Glass design (his chat New-design-lineboard); then apply to the app
- [ ] (LIVE since 2026-11-18) Owner reviews the Liquid Glass look (https://liquidglass.lineboard.pages.dev) on iPhone, iPad and desktop, light and dark; list what looks wrong; then deploy to production (say 'deploy')

## New changes requested 2026-11-18 (night), plan given, waiting for the owner's go
- [ ] Locations: cover picture column in the list (photos per location already exist in the dialog)
- [ ] Cast and crew: one picture per person (upload in the person dialog, thumbnail in the list, in the backup)
- [ ] Cast and crew visible to everyone on the project, read only (names, department, role, picture, scenes; phone and email stay private)
- [ ] New page Files: any file; everyone on the project reads and downloads; heads of department, people with Read, Write on Files, owner and admins add and delete
- [ ] Mood board: its own page (out of Project bible); table with title, a canvas of notes and images (one or more images per row), scenes and All scenes, owned by Direction
- [ ] Project bible moves to right after Overview in the navigation
- [ ] Breakdown: a list of scenes like Shots; tapping a row opens the sheet; remove the wide table
- [ ] Add dialog scenes: allow picking scenes while adding a location (today only after saving; props, gear and people already allow it)
- [ ] "All scenes is selected by default in a list": owner to say which list (all defaults are OFF in code and database)
- [x] 0055 applied and the app deployed 2026-11-18 (77c81b39). Owner to try: Files, Mood board, person pictures, Breakdown list, Locations cover photos.
- [x] 0056 applied by the owner and verified (2026-11-19). Owner to try the new shot tabs on a real scene.
- [x] 0057 applied and the app deployed 2026-11-19: no AD flag, Shots visible to every team. Owner to check: a cast member sees Shots read only; Direction edits; Camera with Read, Write can edit any shot.
- [x] 0058 applied (2026-11-22): Locations has no money. Owner to try Lock location once.

## Makeup and hair (2026-11-22)
- [x] 0059 and 0060 applied and verified; page, shot People tab, call sheet line, PDF, backup built; 174 unit tests, 44 database checks
- [ ] Owner: delete the leftover test data from my browser check attempt: row `lbmhtest@example.com` in `project_creators`, and (if it exists) the unconfirmed user `delivered+lbmh@resend.dev` under Authentication, Users
- [ ] Browser test with a confirmed test account: add a look with two actors, two scenes and a picture, open a shot and see the look under the actor, Camera sees nothing, call sheet line and hint, PDF, phone width
- [x] Deployed 2026-11-22. [x] Committed ed3a79e (not pushed)
- [ ] Decide: scene search on the Makeup and hair page; Usage dashboard storage total to count looks' pictures

## Continuity (2026-11-22)
- [x] 0061 and 0062 applied and verified; page, shot tab, backup built; 180 unit tests, 35 database checks
- [x] Deployed 2026-11-22. [ ] Commit (say 'commit')
- [ ] Browser test with a confirmed test account: add an entry with two pictures for Camera and two scenes, see it read only in a shot of that scene, Art cannot change it, the department filter
