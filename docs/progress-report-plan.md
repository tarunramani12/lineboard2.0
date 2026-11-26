# Progress report: plan (owner decisions of 2026-11-26, nothing built yet)

Purpose: after every shoot day, a report of every shot that was shot (what was OK, what was NG), handed to the direction team and the editor.

## Decisions made
- The progress report is a NEW TABLE. One row = one shoot date.
- It holds the fields suggested: day, date, block, general call, wrap time, scenes done of scheduled, shots planned, done, dropped and skipped, takes, OK and NG counts, camera rolls, notes for the editor, and for every shot its status, OK take, takes, camera facts and a few lines of comment.
- It is updated live while the day is open. Wrapping the day creates the progress report row, freezes it (locks it) and records the wrap time.
- Camera report takes get a Shot dropdown, so every take belongs to a shot (yes).
- The current day's call sheet is always visible in the Overview section.
- The current day's call sheet has a "Skipped shots" section: every shot of the same block, scheduled on an earlier date, that was skipped (not done and not dropped).
- Download: the progress report PDF runs from the first shoot day of the first block up to the chosen day (see open questions). One table. A list of every shot grouped by scene, a few lines per shot for comments and summary. Mock-up: `progress-report-mockup.pdf` (scratchpad, 2 pages).
- Pickups are NOT part of the progress report for now (see todo.md, "Pickups").

## Proposed data model (to confirm)
- `progress_reports`: id, project_id, schedule_id, day_id (unique), report_date, general_call, wrap_time, notes, wrapped_at, wrapped_by, created_by.
- `progress_report_shots`: progress_report_id, shot_id, outcome (done, dropped, skipped), ok_take, takes (small JSON from the camera report), camera facts, comment (a few lines), position.
- `camera_report_takes.shot_id` (new, optional) so takes tie to shots.
- Who writes: the people who change shot status (Direction by default), the same rule as the call sheet shots. Camera takes stay with Camera.
- Wrapping needs the day's call sheet; after wrapping nothing in the report changes (an owner or admin may unwrap).

## Screens
- Call sheet day: "Skipped shots" section, a "Wrap the day" button (wrap time, notes), then the progress report opens read only.
- Overview: today's call sheet card.
- Call sheets page: "Download progress report up to this day" on every wrapped day.

## Answers of 2026-11-26 (owner)
- Download: per block, from the SCHEDULE section; it downloads everything up to the previous day of that block. The entire progress report is also in FILES, always available there, and updated after every wrapped day.
- Live: a live view until the day is wrapped (the call sheet and Overview); the report row is created and frozen at wrap.
- Shots now have FOUR statuses: planned, done, dropped, skipped. Dropped and skipped are different things. At wrap every shot still planned becomes skipped.
- Wrap: only the Direction team editors (the people who change status in the call sheets) can wrap a day, and they can reopen it if they like. If a day was never wrapped, the next day's call sheet reminds them when it is opened.

## Further answers (owner, 2026-11-26) and GO
- Files: a ZIP holding ONE PDF for the whole project and a CSV of the same, regenerated after every wrap.
- Reopening a wrapped day: its skipped shots go back to planned; wrapping again turns them to skipped again.
- Skipped can be set by hand on the call sheet (four choices: Planned, Done, Dropped, Skipped) and wrap sets it for every shot still planned.
- The PDF mock-up is approved. Build started.
