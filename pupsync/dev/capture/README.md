# Optional live Calendar test

The [store gallery](../../../store/screenshots/README.md) uses fictional preview data and needs no account. For live verification, import the fictional schedule with the extension. Keep account details out of captures.

Use a test Google account, never a personal one.

Run it on a machine with a screen (the browser opens headed so you can sign in).

## 1. Start the browser

```bash
cd pupsync
npm install --no-save playwright@1
npx playwright install chromium
PUPSYNC_MANIFEST_KEY='<store public key>' node dev/capture/launch.mjs
```

This copies the branch's extension to a temp folder (adding the key there only), opens Chromium with it loaded, and serves `dev/capture/fake-sias-schedule.html` at `https://sis2.pup.edu.ph/student/schedule`: Juan Dela Cruz (2099-00000-MN-0), section BSIT 2-9N, 8 subjects, School Year 2627 First Semester (Aug 17 to Dec 22, 2026), fake faculty.

The key makes the unpacked extension use the store ID, which is the only redirect the OAuth client allows. Without it, Google sign-in fails with redirect_uri_mismatch. (The other option is adding the unpacked ID's `https://<id>.chromiumapp.org/` redirect to the OAuth client in Google Cloud.)

Check without signing in: `node dev/capture/launch.mjs --check`.

## 2. Import

Click the PUPSync toolbar icon on the fake schedule tab, then Import to Calendar, and sign in with the test Google account.

## 3. Check the result

Compare the weekly events to the sample schedule. Check a no-class date and a normal class day. Change a class color and import again. Check that the original events were updated and that no duplicates appeared.

Keep raw images private and outside the repository. Remove account names, email addresses and avatars before sharing any captures. The automatic store renderer does not consume live images.

When done, use Remove PUPSync classes to clean up the test account’s calendar.
