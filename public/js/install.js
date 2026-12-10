/* Install helper for the Download page. Standalone (does not need the rest of the app).
   Shows the "Install CLI" button ONLY when the browser has said it can install the app (beforeinstallprompt).
   The browser then asks the learner to confirm: a website cannot install an app silently. */
(function () {
  'use strict';
  var btn = document.getElementById('install-btn'), msg = document.getElementById('install-msg'), ver = document.getElementById('version-line');
  var deferred = null;
  function say(t) { if (msg) msg.textContent = t || ''; }
  var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  if (standalone) say('You are already using the installed app.');
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); deferred = e;
    if (btn && !standalone) { btn.hidden = false; say(''); }
  });
  if (btn) btn.addEventListener('click', function () {
    if (!deferred) return;
    var d = deferred; deferred = null; btn.hidden = true;
    d.prompt();
    d.userChoice.then(function (c) { say(c && c.outcome === 'accepted' ? 'Installing… CLI will appear with your other apps.' : 'Install cancelled. You can install any time from the browser menu.'); }, function () { say(''); });
  });
  window.addEventListener('appinstalled', function () { say('CLI is installed.'); if (btn) btn.hidden = true; });
  /* honest hint when no install button appears */
  setTimeout(function () {
    if (btn && btn.hidden && !standalone && !deferred) {
      var ios = /iPhone|iPad|iPod/.test(navigator.userAgent || '');
      say(ios ? 'On iPhone and iPad, use Share → Add to Home Screen (steps below).' : 'Your browser has not offered an install button. Use the steps below, or open this page in Chrome or Edge over https.');
    }
  }, 2500);
  /* which offline version is on this device */
  if (ver && window.caches && caches.keys) caches.keys().then(function (ks) {
    var k = ks.filter(function (x) { return x.indexOf('cli-') === 0; })[0];
    ver.textContent = k ? 'Offline copy on this device: version ' + k.slice(4) + '.' : 'No offline copy on this device yet. Open CLI once while online.';
  }, function () {});
})();
