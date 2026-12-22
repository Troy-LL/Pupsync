# PUPSync Chrome Extension

Import your PUP SIAS class schedule into Google Calendar.

## Maintain term dates (important)

Each semester, edit:

**[`config/academic-calendar.csv`](config/academic-calendar.csv)**

Set `start_date` and `end_date` for your `school_year_code` + `semester` row. Reload the extension after saving.

Guide: [config/README.md](config/README.md) · [docs/CONFIG.md](../docs/CONFIG.md)

## Load unpacked (local development)

Users install from the [Chrome Web Store](https://chromewebstore.google.com/detail/pupsync/lajkaclhliicgdfdlnfioaodjnkjmedp). Use this path when you are changing the extension.

1. `chrome://extensions` → Developer mode → **Load unpacked** → this folder
2. Open [SIAS schedule](https://sis2.pup.edu.ph/student/schedule) or [grades](https://sis2.pup.edu.ph/student/grades) — PUPSync can open automatically (Chrome 127+)
3. Or click the PUPSync icon anytime

Turning off auto-open stops the popup from appearing and stops popup-triggered SIAS reads from starting automatically. Click the PUPSync icon to read the current page manually.

## Student data and Calendar

- Schedule and grade reads, GWA calculations, and saved preferences stay in the extension on this device. When SIAS shows one unambiguous student banner, PUPSync derives a randomly salted opaque identity key to separate grade snapshots and schedule preferences by student and term. The raw student number is not saved.
- A grade snapshot is shown or saved only when the grade document carries that same verified banner; otherwise grades remain neutral and edits are temporary. Unscoped cache values from earlier versions are ignored, not migrated or automatically deleted.
- When the popup opens on a recognized schedule, PUPSync can silently read events with its private tag to compare the current term. That check does not search untagged events or change Calendar. PUPSync names proposed dropped events before asking you to confirm. Whole-term removal shows the semester and event count. Both flows check the exact event IDs again before deletion.
- By default, imported Calendar descriptions include class, section, and faculty details. Edit or clear the description template before import to change what goes into Calendar.
- Google tokens are kept in Chrome session storage only. A problem report is shown locally and uses an allowlist of technical fields; it excludes names, student numbers, grades, faculty, sections, and free-form page or error text.

See the [privacy policy](../site/privacy-policy.html) for details about data handling and local-data controls.

## Dev preview

```bash
npm run dev
```

Open http://localhost:5173 — mock schedule + real CSV.

## Calendar Plus artwork

Edit [the B2 logo](popup/logo.svg), then run `npm install` and `npm run icons` from this directory. The generator writes the extension and site icons, an outlined popup mark and both store promo images. The marquee uses the outlined Bricolage Grotesque wordmark in `store/promo/`. No live student data or browser session is needed.

## Tests

```bash
npm test
```

## Calendar development

The checked-in extension is configured for Google Calendar access. Use a disposable Chrome profile and controlled test data for live checks. The service-worker and calendar-sync suites use a fake Calendar; do not point tests at a personal calendar.

See [docs/TESTING.md](../docs/TESTING.md) for regression checks covering identity separation, event scope, confirmations, errors, routing, accessibility, and reports.

## Docs

[docs/README.md](../docs/README.md)
