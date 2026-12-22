# PUPSync

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

PUP students using SIAS on a laptop, especially between classes or during enlistment week.

## Product Purpose

Help a student turn the current SIAS schedule into recurring Google Calendar events without typing each meeting by hand. The student can check what will be added before authorizing the import. Reviewing grades and estimated honors is a supporting task.

## Positioning

PUPSync works with the PUP SIS pages a student already has open. It combines the meeting times on the SIAS Schedule page with locally maintained term dates and no-class dates. The student chooses classes and colors and triggers each import.

## Operating Context

The Manifest V3 extension opens a compact 320px popup or a 600px schedule view in Chrome. The home view greets the student and links to Schedule and Grades. On the schedule page, students can review the week grid or list, preview events, export an image and import to their primary calendar. On the grades page, they can inspect the GWA calculation and an estimated Latin honors standing.

## Capabilities and Constraints

- Read the SIAS page in the browser. PUPSync has no backend for academic data. Calendar operations use Google authorization.
- Use the term data in `pupsync/config/`. Review it each semester. Check the release build's behavior for changed, missing and previously imported meetings before making store claims.
- The week preview is SVG and image exports are PNG. GWA excludes NSTP and non-numeric grades. The registrar determines honors.

## Brand Commitments

Keep the PUPSync name, recognizable PUP maroon and approved Calendar Plus mark with its gold folded corner. This is an independent project. Disclose that it is unaffiliated with the Polytechnic University of the Philippines on the store and privacy pages.

## Evidence on Hand

- `pupsync/dev/` has fictional schedule and grade fixtures. `pupsync/test/` covers parsing, calendar behavior and popup flows.
- `site/assets/product/` contains the product captures. Follow `store/screenshots/README.md` to refresh the site and gallery together.
- `pupsync/popup/logo.svg` is the approved mark. The store promo assets live in `store/promo/`.

## Product Principles

1. Lead with schedule import. Give students a clear way to preview and select what goes to their calendar.
2. Preserve student-created calendar events. Explain skipped meetings and partial imports.
3. Keep grade calculations local and distinguish estimates from official decisions.
4. Use fictional student data for public examples and identify it as such.

## Accessibility & Inclusion

Keep the popup readable at both widths. Show inclusion and exclusion through controls and text as well as color. Honor reduced motion and retain visible keyboard focus.
