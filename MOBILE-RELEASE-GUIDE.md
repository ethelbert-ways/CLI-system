# MOBILE-RELEASE-GUIDE

CLI is **one product** with two Android-friendly install routes. The website/PWA is the real application; the Android file is only a full-screen wrapper (a Trusted Web Activity, "TWA") that opens the same live site. Lessons, tools, account and subscription changes therefore appear in the app without a new APK.

**Current status (honest):** the installable PWA is built and tested in desktop Chromium. **No Android app has been built or signed.** This environment has no Android SDK, no JDK 17 and no signing key, and no key may be created for you. The download page therefore shows **no APK button**. iPhone/iPad use the PWA (Share > Add to Home Screen): there is no direct-download iOS file.

## Route 1: installable PWA (works today)
* Files: `site.webmanifest` (stable `id: "/"`, `start_url: "/?source=pwa"`, scope, standalone display, theme/background colours, 192/512 icons incl. maskable, shortcuts), `sw.js` (generated), `offline.html`, `js/install.js`, `js/offline.js`.
* **Installation is always confirmed by the learner in the browser's own prompt.** The site cannot install itself. The "Install CLI" button on `/download` appears **only** when the browser fires `beforeinstallprompt`; otherwise the page shows manual steps (Android: menu > Install app / Add to Home screen; iPhone/iPad: Share > Add to Home Screen; desktop: install icon in the address bar).
* Updates: a new offline copy is prepared in the background and a "A new version is ready. Reload" bar asks the learner; nothing reloads mid-lesson.
* HTTPS is required in production (service workers only run on https or localhost).
* Offline: app shell, all lessons, tools, legal pages and the offline fallback page are cached. API calls are never served from the cache.
* **Not verified:** installation on a real Android device/browser. Headless Chromium does not show the install prompt. Test on a phone after deployment (checklist below).

## Route 2: signed Android APK (TWA) — what only the owner can do
### Owner prerequisites
1. A production **https domain** (set `productionDomain`; the same value goes in `android/twa-manifest.json` `host`).
2. An **Android package name** you control, e.g. a reverse-domain id. Replace `[ANDROID PACKAGE NAME]` in `android/twa-manifest.json`, `.well-known/assetlinks.json` and `js/data/business.js`.
3. A **signing key** that only you hold. Bubblewrap can create one during `init`. **Back it up in at least two safe places and keep the password in a password manager.** If the key is lost or replaced, installed users cannot update the app in place (Android requires the same signing identity). **Never commit the keystore or passwords** (`.gitignore` blocks `*.jks`, `*.keystore`, `*.p12`; a test fails if one is found).
4. A build machine with **JDK 17**, the **Android command-line tools** (SDK path without spaces) and Node. Bubblewrap (`npm i -g @bubblewrap/cli`) can download JDK/SDK on first run; `bubblewrap doctor` checks them. (Versions per the Bubblewrap README read during this build; confirm current ones.)

### Build steps (on the owner's machine)
```bash
npm i -g @bubblewrap/cli
cp android/twa-manifest.json /somewhere/outside-the-repo/   # or work in an ignored folder; fill in every [BRACKETED] value
cd /somewhere/outside-the-repo
bubblewrap init --manifest=https://<your-domain>/site.webmanifest   # or reuse the edited twa-manifest.json
bubblewrap build        # asks for keystore passwords (CI: BUBBLEWRAP_KEYSTORE_PASSWORD / BUBBLEWRAP_KEY_PASSWORD)
# outputs app-release-signed.apk and an .aab
bubblewrap fingerprint list                    # shows the signing SHA-256
bubblewrap fingerprint generateAssetLinks --output=assetlinks.json
```
Bubblewrap's own default minimum Android version applies unless you set `minSdkVersion` in `twa-manifest.json`; the download page reads the real value from the built APK, it is never guessed.

### Link the app to the site (Digital Asset Links)
Put the real package name and the signing certificate's SHA-256 into `.well-known/assetlinks.json` and deploy it so `https://<domain>/.well-known/assetlinks.json` returns it as JSON (`vercel.json` sets the content type). Until it is correct the app opens as a Custom Tab with a browser address bar, not full screen. If you later publish through a store that re-signs the app, add that signing certificate's fingerprint as well.

### Verify, then publish
```bash
apksigner verify --print-certs --verbose app-release-signed.apk   # must pass and show YOUR certificate, not "Android Debug"
cp app-release-signed.apk releases/cli-<version>.apk
node tools/make-release.js --apk releases/cli-<version>.apk --version <version> --code <integer> --notes "..."
node tools/build-pages.js && node tools/build-sw.js
node tools/test-all.js
```
`tools/make-release.js` runs `apksigner` and `aapt` itself, **refuses** debug-signed or unverifiable files, and writes `releases/latest.json` with the real size, SHA-256, signing fingerprint and minimum Android. `tools/build-pages.js` then shows the APK section **only** if the file on disk matches `latest.json`. Add release notes from `releases/RELEASE-NOTES-TEMPLATE.md` to `releases/notes/<version>.md`.

### Debug builds
If you have no signing key, you may build a **debug** APK for your own testing (`bubblewrap build --skipSigning` then sign with a debug key via Android Studio). It must never be placed on the website: the tooling refuses debug names and signatures.

### Install steps shown to learners
1. Download the APK on the phone from the official CLI domain. 2. Open it. Android will say your browser may not install unknown apps: tap **Settings**, allow it for that browser, go back. 3. Install. 4. Compare the SHA-256 on the page with the file (optional). Android may show an "unknown source" warning because the file is distributed outside an app store.

### Update policy
New APKs must use the **same key** and a **higher `versionCode`**. Because the wrapper loads the live site, most releases need no new APK. Publish a new APK only for wrapper changes (icon, name, package settings, Android target requirements). Update `latest.json` via `make-release.js`; the download page shows version, date, size and checksum.

### Fallback
If TWA is unsupported or the asset links fail, Android falls back to a Custom Tab, and learners can use the PWA or the normal website. If a **native-only** feature is ever required, document it and evaluate Capacitor as a separate wrapper; nothing here adds a second app architecture.

## Device test checklist (do after deployment)
- [ ] `https://<domain>/` loads with a valid certificate; Lighthouse/DevTools "Installable" passes.
- [ ] Chrome on Android offers Install; app opens standalone; airplane mode: lessons, notes, My study open; notes written offline sync after reconnect.
- [ ] iPhone Safari: Add to Home Screen works; offline lessons open.
- [ ] Update: deploy a change; "new version is ready" bar appears and reload applies it.
- [ ] APK: installs over the previous signed version; opens full-screen (no address bar); sign-in, subscription status, learning library, tools, offline downloads and sync match the website.
- [ ] `https://<domain>/.well-known/assetlinks.json` matches the APK's certificate.
