# Release folder convention

Nothing in this folder means "an Android app is available".  The website's Download page shows an APK **only** when all of these are true
(checked by `node tools/build-pages.js`, which refuses otherwise):

1. `releases/latest.json` exists with every field in `latest.json.example` filled in with real values;
2. the APK named there exists in this folder and its size and SHA-256 match `latest.json`;
3. `signed` is `true`, the signing-certificate fingerprint is well-formed, and the build is not a debug build.

Create `latest.json` with `node tools/make-release.js` (it needs the Android build tools and **verifies the signature itself**; it will not guess).

Per-release notes: copy `RELEASE-NOTES-TEMPLATE.md` to `notes/<version>.md`.
Never put keystores, passwords or `.env` files here.
