/* CLI offline: registers the service worker, shows an offline pill and an honest status panel. */
(function () {
  'use strict';
  var CLI = window.CLI, esc = CLI.esc;
  var secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  var supported = 'serviceWorker' in navigator && secure;
  var pill = document.getElementById('net-pill');
  function paintNet() { if (pill) pill.hidden = navigator.onLine !== false; }
  window.addEventListener('online', paintNet); window.addEventListener('offline', paintNet); paintNet();

  if (supported) window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js').catch(function (e) { console.warn('Offline copy could not be set up:', e && e.message); });
  });

  function mb(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  CLI.offline = {
    panel: function (box) {
      if (!box) return;
      function draw(state, usage) {
        box.innerHTML = '<h2>Offline use</h2>' +
          (!supported ? '<p class="muted">Offline copies need a secure (https) page in a browser that supports them. Opened as a plain file, everything still works because the whole site is on your device.</p>' :
            state === 'ready' ? '<p><span class="st st-needs_review">Saved for offline use</span></p><p class="muted small">All lessons, diagrams, formulas, the dictionary, the calculator and the graph plotter work without internet' + (usage ? ' (about ' + mb(usage) + ' stored)' : '') + '. Your progress and notes are stored on this device either way.</p>' :
              '<p class="muted">The offline copy is being prepared. Keep this page open for a moment, then reload.</p>') +
          '<p class="muted small">Needs internet: opening the portfolio link, and checking for new dictionary words after an update.</p>' +
          (supported && state === 'ready' ? '<button type="button" class="btn sm" id="off-remove">Remove offline copy</button>' : '');
        var b = box.querySelector('#off-remove');
        if (b) b.addEventListener('click', function () {
          navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); })
            .then(function () { return caches.keys(); }).then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf('cli-') === 0; }).map(function (k) { return caches.delete(k); })); })
            .then(function () { CLI.toast('Offline copy removed. It will be set up again next time you visit.'); draw('none'); });
        });
      }
      if (!supported) { draw('none'); return; }
      caches.keys().then(function (ks) {
        var ready = ks.some(function (k) { return k.indexOf('cli-') === 0; });
        if (ready && navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(function (e) { draw('ready', e.usage); }, function () { draw('ready'); });
        else draw(ready ? 'ready' : 'none');
      }).catch(function () { draw('none'); });
    }
  };
})();
