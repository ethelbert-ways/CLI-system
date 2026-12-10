#!/usr/bin/env node
/* Creates releases/latest.json from a SIGNED release APK, after verifying it. Refuses (exit 2) rather than guess.
   Usage: node tools/make-release.js --apk releases/cli-0.2.0.apk --version 0.2.0 --code 1 [--date YYYY-MM-DD] [--notes "a" --notes "b"]
   Needs the Android SDK build-tools on PATH (apksigner, and aapt2 or aapt). Never reads or writes keystores or passwords. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
function args(argv) { const o = { notes: [] }; for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (!a.startsWith('--')) continue; const k = a.slice(2), v = argv[i + 1]; i++; if (k === 'notes') o.notes.push(v); else o[k] = v; } return o; }
function which(cmd) { const r = spawnSync('which', [cmd], { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null; }
function fail(msg) { console.error('REFUSED: ' + msg); process.exit(2); }

function parseCertFingerprint(out) { const m = /certificate SHA-256 digest:\s*([0-9a-fA-F]{64})/.exec(out); return m ? m[1].toLowerCase().match(/../g).join(':').toUpperCase() : null; }
function parseMinSdk(out) { const m = /sdkVersion:'(\d+)'/.exec(out) || /minSdkVersion:\s*'?(\d+)/.exec(out); return m ? Number(m[1]) : null; }
const ANDROID = { 19: 'Android 4.4', 21: 'Android 5.0', 22: 'Android 5.1', 23: 'Android 6.0', 24: 'Android 7.0', 25: 'Android 7.1', 26: 'Android 8.0', 27: 'Android 8.1', 28: 'Android 9', 29: 'Android 10', 30: 'Android 11', 31: 'Android 12', 32: 'Android 12L', 33: 'Android 13', 34: 'Android 14', 35: 'Android 15', 36: 'Android 16' };
module.exports = { parseCertFingerprint, parseMinSdk, ANDROID };

if (require.main === module) {
  const o = args(process.argv.slice(2));
  if (!o.apk || !o.version || !o.code) fail('usage: --apk <file> --version <x.y.z> --code <integer>');
  if (/debug/i.test(o.apk + o.version)) fail('debug builds are never offered as a release');
  if (!fs.existsSync(o.apk)) fail('APK not found: ' + o.apk);
  const apksigner = which('apksigner'); if (!apksigner) fail('apksigner (Android SDK build-tools) is not installed, so the signature cannot be verified. Install the build-tools and run again.');
  const v = spawnSync(apksigner, ['verify', '--print-certs', '--verbose', o.apk], { encoding: 'utf8' });
  if (v.status !== 0) fail('apksigner could not verify the APK signature:\n' + (v.stderr || v.stdout));
  const fp = parseCertFingerprint(v.stdout); if (!fp) fail('could not read the signing certificate fingerprint from apksigner output');
  if (/CN=Android Debug/i.test(v.stdout)) fail('the APK is signed with the Android DEBUG certificate');
  const aapt = which('aapt2') || which('aapt'); if (!aapt) fail('aapt2/aapt not found, so the minimum Android version cannot be read from the APK');
  const b = spawnSync(aapt, ['dump', 'badging', o.apk], { encoding: 'utf8' }); const sdk = parseMinSdk(b.stdout || ''); if (!sdk) fail('could not read minSdkVersion from the APK');
  const buf = fs.readFileSync(o.apk), dir = path.dirname(path.resolve(o.apk));
  const rel = { version: o.version, versionCode: Number(o.code), releaseDate: o.date || new Date().toISOString().slice(0, 10), file: path.basename(o.apk), sizeBytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    minAndroid: (ANDROID[sdk] || 'Android') + ' (API ' + sdk + ')', signingCertSha256: fp, signed: true, verification: 'apksigner verify --print-certs on ' + new Date().toISOString().slice(0, 10), notes: o.notes };
  fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify(rel, null, 2) + '\n');
  console.log('wrote ' + path.join(dir, 'latest.json') + '\nNext: put the same fingerprint in .well-known/assetlinks.json (with the real package name), run `node tools/build-pages.js`, then review and deploy.');
}
