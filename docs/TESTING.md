# TESTING — PUPSync

## Load extension

1. `chrome://extensions` → Developer mode → **Load unpacked** → folder **`Pupsync/pupsync`** (must contain `manifest.json`)
2. After any code change: click **Reload** on the PUPSync card
3. Open `https://sis2.pup.edu.ph/student/schedule` (or your campus `sisN` host), logged in
4. **Refresh the SIAS tab (F5)** if the extension was loaded or reloaded while the tab was already open
5. Open the PUPSync popup

---

## Config file (`academic-calendar.csv`)

- [ ] Edit a row in `pupsync/config/academic-calendar.csv` (e.g. change `end_date`)
- [ ] Reload extension
- [ ] Popup semester dates match the CSV row for current SY + semester
- [ ] Term banner shows `(csv-override)` when override row used

---

## Term parsing

- [ ] Page heading `School Year 2526 - Second Semester` → header shows `8 subjects · SY 2526 · Second` (or similar)
- [ ] Semester dates section shows detected term
- [ ] Removing override row falls back to `*` rule or `builtin` (check banner suffix)

---

## Schedule parser

- [ ] All subjects listed (BSIT sample: 8 subjects)
- [ ] `S/S` subject → two Saturday blocks in preview/grid (not Sunday)
- [ ] `T/F` + lec/lab → two events per subject (e.g. Tue lec + Fri lab), not four
- [ ] `M/TH` + lec/lab → Mon lec + Thu lab for split schedules
- [ ] Faculty shown (inline `Faculty:` in schedule cell)

---

## Popup UI

- [ ] Default **Week grid** tab: timetable image, popup ~600px wide
- [ ] **List** tab: subject rows, color chips, checkboxes
- [ ] Toggle subject off → grid updates
- [ ] Color chip: dot + dropdown with color names
- [ ] Preview events → correct count and Lec/Lab labels
- [ ] Import dry-run: State C → D; payloads in service worker console (`DRY_RUN`)

## Audit regression coverage (A01–A21)

Use synthetic SIAS pages, a fake Calendar and isolated extension storage. For the items marked **Chrome**, use a disposable profile with only local/test destinations. These are acceptance checks; a preview or worker harness alone does not establish native popup, permission, focus, or assistive-technology behavior.

### Safe source data, identity and reports

- [ ] **A01** Reopen after a row is late or missing. Pause when the fresh schedule differs from the preview. Name proposed removals, verify the exact IDs against the Calendar ledger and require confirmation before any removal.
- [ ] **A02** Missing or conflicting term evidence shows recovery and makes zero auth or Calendar calls.
- [ ] **A03** Malformed successful Calendar list/page responses stop before writes. Retrying after an uncertain response first reconciles with a fresh tagged-event list.
- [ ] **A04** Same-code classes in different sections or meetings keep separate stable event IDs across reordered input and repeat imports.
- [ ] **A05** Switch among students, campuses, and same-name banners in one profile. Only a matching unambiguous banner can load the matching local grade snapshot and preferences; unknown identity shows no other student's cached details. Raw student number is absent from storage.
- [ ] **A06** Seed names, IDs, grades, faculty, sections, token text, and malformed-row text in source/error data. Inspect the report before copy or email; only allowlisted technical fields appear.
- [ ] **A07** Delay a completion while changing terms and change the removal list before confirmation. Progress and confirmation stay bound to the original operation, term, and exact IDs; cancel/mismatch sends zero deletes.
- [ ] **A08** Expand recurrences at term boundaries in Asia/Manila and another host timezone. No event falls outside the inclusive term end; no matching weekday produces no event.
- [ ] **A09** Replace or clear the description template and import immediately. Preview, first request, and saved setting agree; default descriptions include class, section, and faculty only when those fields remain in the template.
- [ ] **A10** Reject local map and last-sync storage after accepted writes/deletes. UI receives one terminal outcome with confirmed, uncertain, removed, and pending counts; retry re-lists Calendar.
- [ ] **A11** Exercise malformed rows, unsupported schedule tokens, invalid times, impossible dates, and corrupt calendar CSV. Invalid input is visible and creates zero invalid Calendar writes.
- [ ] **A12** With auto-open off, load a recognized schedule and verify no popup-triggered read starts; manually open the popup and verify the current page is read. With prior Google consent, the popup check reads only PUPSync-tagged events, makes zero writes, and does not enumerate untagged warning events. Verify token remains session-only, including the no-session-storage path, and event details sent on import match the selected template.

### Access, layout and academic results

- [ ] **A13 — Chrome + keyboard** Palette uses a manageable tab stop/arrow navigation. Editors restore focus, removal confirmation starts safely, Escape cancels, and Cancel returns focus to its trigger.
- [ ] **A14 — accessibility tree + screen reader** Meeting actions expose course, section, day, and time; List and Preview have usable semantics; progress and completion announce accurate event counts and term.
- [ ] **A15 — Chrome + exports** Sweep increasing overlap counts and viewport/text sizes. Times and labels remain legible; accessible details and exported agenda preserve all meetings. Check each preset against 4.5:1 normal-text contrast.
- [ ] **A16** Test valid/invalid full-banner boundaries, Unicode names and long tokens. Uncertain identity remains neutral; Home, Grades, and PNG captions/filenames do not clip or misattribute a name.
- [ ] **A17** Duplicate table markup and independently calculate equal-weighted and cross-term GWA cases. Duplicate rows do not alter totals; year rollups use unrounded values and latest term selection is chronological.
- [ ] **A18** Move only the second meeting to another day, then finish editing. List summary, grid, Preview, export, and outgoing payload all show the same effective meetings.

### Recovery and routing

- [ ] **A19** Test 11/12/13 skipped rows and deny clipboard/mail. Counts stay truthful and a redacted report remains selectable in the popup without pretending an external draft opened.
- [ ] **A20** Close at save-delay boundaries and load malformed stored UI state. Valid edits persist on explicit commit; bad data restores safe defaults without aborting sync checks.
- [ ] **A21 — Chrome** Sweep 50, 51, and 52 live tab IDs and revisit the oldest; auto-open must not loop or reopen it. Test off/on, rapid switches, active/background tabs, update/startup, unavailable `openPopup`, empty schedule link by pointer and keyboard, SIAS same-tab reuse, unrelated-tab creation, and no uninstall prompt by default.

Record each case as pass, fail, blocked, or untested with revision, browser, fixture, source line, observed result, and sanitized evidence. Do not call a blocked or untested native check a pass.

---

## Unit tests

```bash
cd pupsync && npm test
```

The command runs nine suites. Each must pass.

- `parse-schedule`: parser, URL match, meetings, S/S, connected lab
- `scrape-contracts`: SIAS fixture markers, home snapshot, escaping
- `calendar-sync`: sync rules against an in-memory Google Calendar (term scoping, adoption, zero-write re-sync, dropped classes, undo, paging, 404/410, aborts, partial runs) and the popup's import message builder (schedule list is every scraped code)
- `service-worker` exercises the real worker with a fake Chrome API. It checks term validation, tagged reads, held removals, confirmation, progress, interrupted writes, token handling and storage failures.
- `term-data`: academic calendar data coverage
- `meeting-identity` checks separate sections, reordered meetings, overrides and description templates.
- `grid` checks lane layout, label widths, accessible names, contrast and image exports.
- `grade-integrity` checks table deduplication, rounding, summaries and honors copy.
- `identity` checks Unicode names, ambiguous banners and scoped student data.

`npm run test:e2e` (Playwright, dev preview) starts its own dev server on a free port, so a server you already have on :5173 is never reused. It also clicks Import in the real popup and checks the IMPORT message: the schedule list is every scraped code, including parse-error, no-meeting and unticked subjects, and `subjects` is the import list. Without Playwright installed the run fails, so a missing install can't pass as green. To skip the browser checks on purpose (for example on a machine with no browser), set `SKIP_E2E=1`:

```
SKIP_E2E=1 npm run test:e2e
```

That still runs the HTTP checks and exits 0. With Playwright installed, `SKIP_E2E` changes nothing, and a browser check that throws counts as a failure. Install it with `npm install --no-save playwright@1 && npx playwright install chromium`.

---

## Dev preview

```bash
cd pupsync && npm run dev
```

Open http://localhost:5173 — same popup markup/CSS/JS as the extension, mock scrape via `SCRAPE_TAB`.

---

## Phase 2b (live Calendar)

After Google Cloud + `DRY_RUN = false` in `shared/constants.js`:

- [ ] OAuth succeeds
- [ ] Events appear in primary calendar with correct recurrence and colors
