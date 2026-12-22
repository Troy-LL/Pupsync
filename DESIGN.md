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

<!-- impeccable:design-map -->
Name: PUPSync
Colors: maroon #7a0019, maroon-dark #5c0013, maroon-light #9a1a32, maroon-bg #f7f2f3, maroon-border #e0cfd3, maroon-muted #6e3a45, text #1c1214, text-muted #5a454a, surface #ffffff, surface-soft #faf8f8, band #f3ecee, ok-bg #e8f5ec (+3 more in the frontmatter)
Fonts: Bricolage Grotesque (display); DM Sans (body); -apple-system (operate-ui)
Type sizes: body 17px, operate-ui 12px
Spacing: gutter clamp(1.25rem, 4vw, 2rem), popup 10px 12px
Radius: sm 8px, control 10px, md 12px, pill 999px
Don't:
- Don't imply official PUP endorsement or use a university seal.
- Don't redraw Google Calendar, tilt product captures or add device frames.
- Don't use color alone to communicate skipped or excluded classes.
Do:
- Do keep the folded corner and gold tabs visible at 16px.
- Do label sample data and use real interface captures.
- Do show selected classes with a check and preserve keyboard focus.
Components (5): Calendar Plus, Import button, Preview and export, Class label field, Store link
Map: pupsync/popup/logo.svg
Map: pupsync/
Full: .impeccable/design-full.md (read a section when you need its detail)
