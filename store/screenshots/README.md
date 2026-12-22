# Chrome Web Store gallery

Use the five 1280×800 PNGs in numeric order. [Review all five together](../gallery-preview.png). The popup and exported timetable come from the extension’s own code with fictional data. The images show the import workflow through Preview. They do not show a live Google Calendar.

| Order | File | View |
| --- | --- | --- |
| 1 | [Schedule](01-schedule.png) | Full sample week and import controls |
| 2 | [Class colors](02-check-and-color.png) | COMP 013 editor and color palette |
| 3 | [Preview](03-event-preview.png) | Term dates, weekly events and import button |
| 4 | [Timetable](04-week-image.png) | PNG downloaded by Export image |
| 5 | [GWA](05-gwa.png) | Sample grades, estimated honors and registrar note |

## Regenerate

From the repository root, run the following with Node 22 or newer.

```sh
cd pupsync
npm install --no-save playwright@1.56.1
npx playwright install chromium
node ../store/tools/render-assets.mjs
```

This starts a temporary preview server, blocks external requests from the popup, and refreshes the product captures under `site/assets/product/`. The renderer downloads Bricolage Grotesque and DM Sans for the captions. It writes the five images here, the gallery preview in `store/`, and the link preview in `site/assets/`.

Repeat on the release source after UI changes. Compare each image at 640×400 and verify the website’s image dimensions and alternative text. Check that every sample is fictional and that all captions still match the product. The [optional live test](../../pupsync/dev/capture/README.md) uses a separate test account.
