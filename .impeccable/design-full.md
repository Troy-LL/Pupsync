---
name: PUPSync
description: Calendar Plus identity for the extension and public site
colors:
  maroon: "#7a0019"
  maroon-dark: "#5c0013"
  maroon-light: "#9a1a32"
  maroon-bg: "#f7f2f3"
  maroon-border: "#e0cfd3"
  maroon-muted: "#6e3a45"
  text: "#1c1214"
  text-muted: "#5a454a"
  surface: "#ffffff"
  surface-soft: "#faf8f8"
  band: "#f3ecee"
  ok-bg: "#e8f5ec"
  ok-fg: "#0a6b38"
  gold: "#ffbf47"
  binding: "#500012"
typography:
  display:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontWeight: 800
    letterSpacing: "-0.035em"
  body:
    fontFamily: "DM Sans, system-ui, sans-serif"
    fontSize: "17px"
    lineHeight: 1.6
  operate-ui:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "12px"
rounded:
  sm: "8px"
  control: "10px"
  md: "12px"
  pill: "999px"
spacing:
  gutter: "clamp(1.25rem, 4vw, 2rem)"
  popup: "10px 12px"
components:
  button-primary:
    backgroundColor: "{colors.maroon}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "10px 12px"
  button-primary-hover:
    backgroundColor: "{colors.maroon-light}"
  button-preview:
    textColor: "{colors.maroon}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
  input-label:
    rounded: "6px"
    padding: "4px 7px"
  button-store:
    backgroundColor: "{colors.maroon}"
    textColor: "{colors.surface}"
    rounded: "{rounded.pill}"
    padding: "0 1.5rem"
  button-store-hover:
    backgroundColor: "{colors.maroon-dark}"
  button-export:
    textColor: "{colors.maroon}"
    padding: "3px 8px"
---

# Design System: PUPSync

## Overview

PUPSync uses a restrained maroon identity and a clear weekly timetable. A student should be able to scan classes and spot the next action within the popup. The site leads with the real week grid and shows how an import works.

The approved B2 Calendar Plus icon has a white plus, two gold binding tabs and a folded gold corner. Keep that silhouette at toolbar size. Use the outlined version against a maroon background.

## Colors

Maroon carries the header, primary action and links. Warm neutrals distinguish adjoining sections. Reserve the binding and gold tokens for the logo. In the popup, pair status colors with text or a symbol. Keep subject colors independent so students can choose their own palette.

## Typography

The site uses Bricolage Grotesque for the wordmark and headings, and DM Sans for reading. The hero ranges from 40 to 68px on larger screens and 36 to 44px on phones. Section headings are 28px. The popup uses the system UI face, with a 13px semibold primary action and smaller labels.

## Layout

The popup uses a 320px compact view and a 600px schedule view. A short header sits above the current task. The action area gives priority to one filled button at a time.

The site uses a centered 1160px container with a 44rem reading measure. The hero, grades, steps and data sections stack at 900px. At 640px the nav keeps its install button and the week grid scrolls horizontally. Show real product captures with the controls relevant to the claim visible.

## Elevation & Depth

Use the popup's soft, offset shadow for elevated controls. On the site, separate product media with a change in background tone. Avoid outlining white screenshots. Keep motion brief and honor reduced motion.

## Shapes

Use the popup control radius for primary actions, smaller corners for text buttons and fields, and gently rounded product images on the site. Store links use a pill shape. The folded corner belongs to the calendar mark.

## Components

### Calendar Plus
Use the source in `pupsync/popup/logo.svg`. Regenerate with `npm run icons` in `pupsync/`. Toolbar files fill their canvas. The store icon has a 16px transparent margin on all sides.

### Import button
The full-width button brightens on hover and scales to 97% when pressed. A disabled button has a muted fill. While confirming removal, only the removal action has a filled treatment.

### Preview and export
Text buttons have maroon labels and a warm hover background. Preview underlines on hover. The compact export control sits near the weekly grid.

### Class label field
A white surface, warm border and visible maroon focus ring distinguish an editable class label from static text.

### Store link
The main site action uses a 48px minimum height, reduced to 38px in the navigation. The fill darkens on hover. Keyboard focus adds an offset outline.

## Do's and Don'ts

### Do:
- **Do** keep the folded corner and gold tabs visible at 16px.
- **Do** label sample data and use real interface captures.
- **Do** show selected classes with a check and preserve keyboard focus.

### Don't:
- **Don't** imply official PUP endorsement or use a university seal.
- **Don't** redraw Google Calendar, tilt product captures or add device frames.
- **Don't** use color alone to communicate skipped or excluded classes.
