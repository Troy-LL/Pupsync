# Update the PUPSync Chrome Web Store listing

Open the [Developer Dashboard](https://chrome.google.com/webstore/devconsole) and select the existing [PUPSync item](https://chromewebstore.google.com/detail/pupsync/lajkaclhliicgdfdlnfioaodjnkjmedp). Check the ID against the listing before editing.

## Listing review

- [ ] Compare the dashboard version, release manifest and changelog. Use the build intended for release when checking feature claims and screenshots.
- [ ] Review the description and links in `store/listing.txt`. The summary comes from the package manifest. The dashboard description must match the DESCRIPTION block.
- [ ] Check the [public privacy policy](https://pupsync.niched.tech/privacy-policy.html) and dashboard disclosures against the release. Verify token storage, what goes to Google and which events PUPSync reads, updates and removes. The GitHub Pages URL redirects to the project site.
- [ ] Regenerate [the five screenshots](screenshots/README.md) from the final release source with fictional data. Check every image at 640×400 and compare with the saved dashboard draft.
- [ ] Confirm the packaged icon and both files in `store/promo/` show the approved folded calendar. Regenerate them with `npm run icons` in `pupsync/` after changing the logo.

## When updating the extension package

- [ ] Set a version in `pupsync/manifest.json` higher than the published version and move the corresponding CHANGELOG entries under it.
- [ ] In `pupsync/`, run `npm test` and `npm run test:e2e`. Check a live import with a test account, production OAuth client and the store extension ID.
- [ ] Run `npm run package` and select the matching `dist/pupsync-vX.Y.Z.zip` for the existing item.
- [ ] Review the dashboard preview and permissions before submitting. After acceptance, tag the release and attach the matching package to the GitHub release.

## Privacy checks for this draft

Check that the dashboard disclosures and deployed policy match the new student-specific storage, session-only token cache, tagged Calendar lookups, confirmation before removals, and optional diagnostic report preview. Remind returning users to review settings that were saved before student verification was introduced.
