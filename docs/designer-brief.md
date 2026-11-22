LINEBOARD 2.0: INTERFACE DESIGN REQUIREMENTS

1. WHAT THIS IS

LineBoard is a web app that takes a film from script to call sheet and shares the plan with the crew. The chain is: script, scenes, shot list and storyboard, breakdown, cast and crew, locations, props and equipment, schedule, call sheet. It is for independent filmmakers who cannot afford Final Draft, StudioBinder or Movie Magic. It replaces an older single-file iPad tool and adds accounts, teams, shared projects, scheduling and call sheets.

You are designing the whole interface: sign-in, project list, and every page inside a project, for desktop, tablet and phone (portrait and landscape, including dual-screen foldables such as the Surface Duo).

2. WHO USES IT, AND WHERE

- Directors, DOPs, assistant directors (ADs), producers, art, costume, make-up, sound and VFX heads of department (HODs), and crew, on set and off set.
- Most people only read. They open the call sheet and check a call time or their scenes. A few people edit. Design for the reader first, then for the editor.
- Devices: iPad (the main one), phones, laptops. Often outdoors in bright sun, in dim rooms, standing, one-handed, in a hurry.
- The call sheet and the shot list must be fast to scan at arm's length.
- Everyone who sees anything has an account. People without an account get a PDF by email.

3. SCREEN SIZES TO DESIGN

Design each page at these sizes. Light and dark mode for all.
- Desktop and laptop: 1440 wide, and 1000 to 1200 wide.
- Tablet landscape (iPad): about 1180 x 820.
- Tablet portrait: about 820 x 1180.
- Phone portrait: 390 x 844 (also check 360 wide).
- Phone landscape: about 844 x 390. Very short height: every fixed bar must be slimmer here so the content has room.
- Dual-screen foldable (Surface Duo type), two screens with a hinge in the middle, in both orientations. Suggested behaviour: the left screen holds the list or section and the right screen holds the open detail (for example a shot list on the left and the shot detail on the right; the script on one screen and its scene list on the other). Nothing important may sit on the hinge. Spanned or single-screen modes both need a design.

Rules for all sizes: nothing tappable is smaller than 44 px. List rows are 52 px high. No horizontal page scrolling. Respect safe areas (notch, home bar). Hover styles only where a mouse exists.

4. THE PAGE FRAME (the same on every project page)

Desktop, tablet and landscape phone (640 px wide and up):
- TITLE BAR across the full width at the top: the clapper-stripe mark at the far left (always visible, on every screen size), the LineBoard logo, the project name, and on the right the buttons Projects and Account. Black in light mode, white in dark mode. It stays fixed when the page scrolls.
- NAVIGATION BAR: a full-height column on the left, starting right under the title bar and running to the bottom of the screen. It lists every page with an icon and a name, shows the person's team and role at its top, and has a button to collapse it to a narrow icon rail (64 px). Open on wide screens, collapsed by default on narrower ones; the choice is remembered. Pages the person cannot open are not listed. A small red NEW tag with a count appears on Team and access when requests wait for the person.
- To the right of the navigation bar, the content area holds, from top to bottom:
  - INFO BAR: the page name and only the facts that matter (for example "Shots: 3 done, 8 planned", "Script locked", "12 scenes"). It shows information only, no buttons.
  - QUICK ACTION BAR: the quick buttons for that page (go to a scene, collapse all, search, zoom, filters) and, at its far right end, the HAMBURGER button. The hamburger opens the list of every action of that page (add, import, download PDF, lock, and so on). Every page has this row, even if it holds only the hamburger.
  - BODY: the only part that scrolls. The title bar, info bar, quick action bar and navigation bar all stay in place.
- The title bar, info bar and quick action bar are one colour with no lines between them.

Phone portrait (under 640 px):
- Title bar on top (back arrow to the project list, project name, account avatar), then the info bar, then the quick action bar with the hamburger at its right end, then the body.
- NAVIGATION BAR moves to the bottom: one row of icon-and-name buttons that swipes sideways, the current page filled and scrolled into view, soft fade at the edges, 44 px or more per button. Short names for narrow space (for example "Crew" for Cast and crew, "Gear" for Equipment).
- The bottom bar must not cover the last row of the body.

Phone landscape: the side navigation as a slim icon rail, a slimmer title bar (about 44 px), and tighter spacing.

5. LOOK AND FEEL

Keep the existing visual language. Do not introduce new colours.
- Black, white and greys, plus ONE red and one amber (see below). Light is the default; dark mode flips the title bar to white and the canvas to black with charcoal cards.
- Layers, not lines: a grey canvas, white cards with a soft shadow, dialogs floating above with a stronger shadow, pressed-in areas in a darker grey (inputs, segmented controls, read-only fields). Rows are separated by very faint hairlines. Lines appear only where they mean something (input borders, dashed outlines for empty or omitted, red for conflict).
- Active means filled: the current page in the navigation, the selected tab, the primary button and scene header rows are filled black (white text in light mode). Buttons look like raised keys and drop 1 px when pressed.
- Red is only for conflicts, deletion and the logo stick. Amber is only for the stale-link badge. Red or amber never mark selection.
- Type: Barlow Condensed (uppercase, letter-spaced) for page titles, labels, badges, buttons, navigation and big numbers; Barlow for running text; Courier Prime only for the script and the import preview. Big numbers (call times, counts) must be readable at arm's length.
- Small corner radius (2, 4, 6 px; 10 px for large panels). No fully round pills.
- Icons: simple stroke icons, no filled icons, no emoji. An icon never stands alone without a word or an accessible label. One icon per page for the navigation.
- Status is always a shape plus a word, never colour alone: Locked (outline badge with a lock), Revised (black badge starting with an asterisk, as scripts mark revisions), Omitted (dashed, struck through), Stale link (dashed amber with a warning triangle), Conflict (2 px red outline). Shot status: Planned, Done, Dropped (dropped is struck through).
- Words: plain, short, sentence case on buttons and headings, capitals only for labels and badges. No exclamation marks, no emoji. Buttons say what happens ("Publish Rev 3", "Keep mine"). Errors say what went wrong and what to do.
- Permission is always visible: every editable area says who can edit it, every row says which team manages it (a small "Managed by" line or a padlock), and every lock gives the reason and who can change it.
- The logo comes from supplied files only (docs/lineboard-brand/, read LOGO.md). Never redraw it, put it in a box, add shadows or recolour it. Light and dark versions are swapped, not recoloured. Minimum height 20 px for the full logo, 16 px for the mark alone.
- Accessibility: text contrast 4.5:1, input borders 3:1, 3 px focus outline, visible keyboard focus, screen-reader names on every control, support for reduced motion.

6. REUSABLE COMPONENTS TO DESIGN ONCE

- Buttons: primary (black), secondary, quiet, danger (red), icon button, small button.
- Dropdown with "Add new..." (used for almost every field that has common values: shot size, lens, role, department, category). Location fields use a dropdown of the Locations page with a "Type a location..." option.
- Segmented control / tabs, badges, scene chip (scene number such as 42 or 42A; shots read 42-1, 42-2), permission badge (can edit, view only), tags.
- Cards, tables with a head row, list rows with a detail (the whole row opens the detail; buttons inside keep their own job).
- Swipe-to-delete row: swipe left (touch, pen, two-finger trackpad) shows a red Delete button; pressing asks "Keep it" or "Delete". The same Delete also lives in the detail.
- Drag to reorder (whole row, press and hold on touch) with up and down buttons as alternatives.
- Dialog (centred on desktop, bottom sheet on phone), long forms that scroll inside the dialog with the buttons always reachable.
- Hamburger action list (sheet), page menu, tooltips.
- Banners (offline, info), empty states (title, one sentence, next-step button), loading, error.
- Edit-conflict dialog: shows both versions field by field with "Keep mine", "Keep theirs" or "Merge"; unchanged fields listed as "Same in both".
- Progress and storage meters, zoom pill (script zoom), search field in the quick bar.

7. PAGES AND THEIR CONTENT

7.1 Before a project (no navigation bar, simple title bar)

Sign in / Create account: logo, email and password, Continue with Google, Forgot your password, Terms and Privacy links. Create account asks for name, email, password. Password reset screens. Join with a code (short field; success and clear errors such as "code expired", "code revoked").

Projects list: a card per project with the project name, the person's role and status; a New project button (sometimes disabled with the note "Creating projects is by invitation"); a Join with a code entry. Empty state for a first-time person.

Account settings: profile name, email, password change, delete account (blocked while the person owns a live project; lists those projects), sign out, and for app administrators a link to the Usage dashboard.

Privacy and Terms: plain long-text pages.

Usage dashboard (internal, app administrators only, low priority): tiles for people, projects, storage and emails; tables of all projects and accounts.

7.2 Overview (the project's home)
- Info bar: Script locked or unlocked.
- Notifications card: requests to join and requests for page access waiting for this person (each links to where to act); a suggestion to lock the script when it is ready.
- Number of scenes.
- Upcoming shoot days (next five): date, DAY n, and whether its call sheet is ready with its revision number or not ready; each opens the call sheet.

7.3 Script
- Reads like one white letter-size page in Courier: scene headings in bold capitals with a thin line below and a right-aligned Edit button, the scene number in the left margin, action, character, dialogue, parenthetical and transition lines laid out as a screenplay. Revised lines carry a coloured bar and an asterisk. Revision colours follow Final Draft order (white, blue, pink, yellow, green, goldenrod, buff, salmon, cherry).
- Before locking, scenes have no numbers (dashed draft position). After locking, scenes are numbered 1, 2, 3 and frozen; inserted scenes become 2A, 2B.
- Info bar: Locked or Unlocked badge, revision tag, page estimate and target runtime (with Set or Change).
- Quick bar: go to a scene (searchable scene list), collapse all scenes, search the script, zoom.
- Hamburger actions: Lock or unlock script, start next revision, import script or a new draft, export PDF / Final Draft / Fountain, set target runtime.
- Scene writing mode: a full-page editor like a word processor, nothing else on screen (no header or navigation). A white page on grey. Each line has a small button at its right end naming its kind (A action, C character, D dialogue, P parenthetical, T transition) that opens a list of kinds and "Delete this line". Save scene and a close X at top right (X asks save, discard or keep writing), zoom pill at bottom right. One person edits a scene at a time; others see "being edited by".
- People only see the scenes the owner shared with them; every person sees every scene heading. Unshared scenes show a lock and an option to request access.
- Import (owner only): choose or drop a file (Final Draft, Fountain, text, PDF, Word) or paste text. Review screen lists the scenes with flags, lets the owner fix headings, merge, split, leave scenes out, then confirm. For a new draft: matching screen with a line-by-line change view and "Check this match" flags.
- Empty state: "No script yet. Write the first scene or import a script".

7.4 Shots (shot list and storyboard in one page)
- Info bar: count of done, dropped and planned shots with a small bar.
- Quick bar: go to a scene, collapse all, search.
- Hamburger: add shot, shot list PDF, storyboard PDF.
- Body: shots grouped by scene. Each scene has a header row (scene chip, heading, shot count, Add shot button at the right; omitted scenes collapse to one dashed row with a Show button; a revised scene shows "Scene revised, check these shots").
- Each shot is one row: the frame picture thumbnail first, shot number (42-1), description, size and movement, lens, owning team (pencil if the person's team can edit, lock if not), status as a shape and a word, drag handle. Dropped shots are struck through.
- Opening a shot: a dialog with two tabs. Details tab: description, shot size, shot type, lens, movement, action, cast needed, crew needed, VFX required, sound effects required, special effects, silent flag, notes, owning team, status (Planned, Done, Dropped; only the AD team can change it, others see it greyed with the reason and who to ask), who added and last edited it and when, previous and next shot buttons, duplicate and delete. Frame tab: the storyboard frame editor, up to 4 photo layers (each with Show tick, see-through slider, move up/down, remove, move/size/turn) plus a pen (three colours, three widths, undo, eraser, clear), Mark done (flattens the picture), Reopen to edit.
- Storage meter (for owner and admins only), upload and oversized-picture errors, offline blank frames with a banner.
- Edit-conflict dialog.

7.5 Breakdown
- A list of scenes, each with location, story date and a count per category. Open shows the scene form: location (dropdown of the Locations page plus typed text), story date, synopsis, notes, then nine element lists: cast, crew, extras, props, equipment, wardrobe, hair and make-up, sound, special effects. Each element has a name (dropdown that grows with the project), quantity, and the owning team. Crew can be a whole department. Team filter. Cast is offered from the script's dialogue.

7.6 Cast and crew
- Two views: Cast and Crew (tabs with counts), department filter on Crew.
- Cast row: actor, character, contact. Crew row: name, role (the job), department, call time, make-up time, contact. Cast has no call or make-up time fields.
- Phone and email show only to the owner, admins and the AD team; others see a lock.
- Rows managed by another team show a padlock. Cast detected from the script is marked "Script" and cannot be deleted; people with accounts are marked "Account"; former members are marked "Former member".
- Add or edit person dialog: Cast or Crew switch, name, character or role, department, team, linked account, phone, email, notes.
- Swipe to delete. Hamburger: add person, detect cast from the script, download PDF.

7.7 Locations
- Info bar with counts; quick bar with a status filter and a List or Map switch.
- List row: name, kind, INT or EXT, status (Idea, Shortlisted, Scouted, Locked, Rejected), address, number of scenes, a photo thumbnail.
- Map view: pins on an OpenStreetMap map.
- Add or edit location dialog with tabs: Details (name, kind, INT/EXT, address with search and a map pin, contact, permit needed, permit status, permit number, agreement signed, notes), Scenes (which scenes happen here), Photos (upload several, draw on a photo with a pen), Availability (dates it can or cannot be used, with who and why), Costs (quoted, agreed, invoiced, paid; only for Admins and Production).
- Lock button (checks agreement and costs). Contact details only for Admins, Production and Direction; they never appear on call sheets.

7.8 Props and Equipment (two pages, same design)
- A schedule picker (one list per schedule). Items grouped by category with name, quantity, status (Needed, Confirmed, Ready, Returned), supplier, linked scenes, and a "Managed by" padlock when another team owns the item.
- Suggestions from the breakdown for the scenes in that schedule (add one, add all, ignore). Copy items from another schedule. Cost fields only for Production, owner and admins. Swipe to delete.

7.9 Schedule
- A list of schedules (name, start date, end date). Create schedule makes a shoot day for each date, with an option to skip weekends.
- A schedule has a draft state and a locked state; drafts are seen only by editors and people the owner ticks.
- Each shoot day: date, location (dropdown of Locations plus typed text), notes, and the scenes shot that day shown as strips (scene number, heading, INT or EXT, day or night, cast, page length). Strips are dragged between days; one scene can be split across days ("2 of 3 shots"). A list of unscheduled scenes. Cast unavailable dates with a warning when a scene is placed on such a day. A location that is blocked on a day shows a warning.
- Stripboard overview.

7.10 Call sheets
- One call sheet per shoot day, shown as a professional document: general crew call as a large number, date and DAY n of N, location, scenes of the day as chips, nearest hospital, weather forecast, cast with make-up and call times, crew by department with call times, notes, the day's locations, and the day's shots grouped by scene (shot number, size, short description, VFX/SFX/SILENT flags, status). The AD team can change a shot's status (Planned, Done, Dropped) from the call sheet and everyone sees it update within seconds.
- Editors see a working copy with a count of unpublished changes and a Publish button. Publishing makes a numbered revision (Rev 1, Rev 2); changed lines are marked with the word "Changed" and a bar; removed lines are listed; the sheet shows who published and when. Viewers see only the published version.
- Download as an A4 PDF that prints cleanly (changed lines starred). Offline: shows the last loaded state with its time.
- Recipient list and sending by email (to be built): add or remove emails before sending.

7.11 Project bible
- Tab Format: aspect ratio, frame rate, resolution, camera format, delivery, colour and look, notes (dropdowns).
- Tab Moodboard: picture cards and text cards with captions and descriptions, move earlier or later, delete. PDF download.
- Different teams own each tab (Camera owns Format, Direction owns Moodboard); everyone else reads.

7.12 Team and access (owner and admins)
- Teams list (10 default teams: Direction, Production, Camera, Lighting and grip, Sound, Art, Costume, Makeup and hair, VFX, Post; teams can be added) and a team detail with members, who is head of department (HOD), and which pages the team can view or edit.
- Permission matrix: teams down, pages across, each cell None, View or Edit.
- Members list, invite by email (joins as Member or Head of department), join codes per team with an expiry and a revoke button.
- Requests for joining a project (name, team, role, approve or decline) and requests for page access (give read only, give read and write, decline).
- Script sharing per person with a scene picker.
- Always show why something is locked and who can change it.

7.13 Export and settings
- Navigation card: a tick box for every page the person may open; ticked pages show in the navigation (Export and settings cannot be unticked).
- PDFs per page and a full project backup (owner and admins).
- Request access card (for people who cannot open some pages).
- Email settings (the name and address crew emails come from).
- Transfer ownership (type the project name to confirm), leave project, delete project (asks the owner to export first).

8. STATES EVERY PAGE MUST HAVE

- Empty state with the next step; loading; error with what to do.
- Offline banner: "Read-only. Changes need a connection." Reading works from the last loaded data; pictures may be blank.
- Unsaved draft ("Not saved yet"); saved confirmation.
- Permission denied or locked: the reason and who can change it. Read-only view for people with view access (everything visible, controls greyed, padlock).
- Edit conflict dialog.
- Script locked or unlocked; stale link to a changed script passage; revised scene.
- Upload failed, picture too large, import failed, low-confidence detection.
- Page not open to your team, with a button to ask for access.

9. DELIVERABLES REQUESTED

- A component library with the tokens above, light and dark.
- Every page in section 7 at: desktop, tablet landscape, tablet portrait, phone portrait, phone landscape, dual-screen foldable.
- Key dialogs and sheets: shot detail (Details and Frame), location dialog (all tabs), add person, conflict, lock script, import review, publish call sheet.
- The empty, loading, offline and locked variants of the Shots page, the Script page and the Call sheet.
- The printed call sheet (A4) and the screenplay layout (US Letter) as PDF layouts.
- A short note on how the page frame (title bar, navigation, info bar, quick action bar, hamburger) behaves at each size.
