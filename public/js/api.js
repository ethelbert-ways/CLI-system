/* CLI API client. Same-origin only. Sends the custom header the server requires on state-changing calls (blocks cross-site form posts).
   The session lives in an HttpOnly cookie that scripts cannot read. If there is no API (static copy, file://, offline first visit) `available` is false and the app works in local-only mode. */
(function () {
  'use strict';
  var CLI = window.CLI, listeners = [], user = null;
  function req(method, path, body) {
    var opt = { method: method, credentials: 'same-origin', headers: { 'X-CLI-Request': '1' } };
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    return fetch('/api' + path, opt).then(function (r) {
      return r.text().then(function (t) { var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { /* not JSON: not our API */ } return { status: r.status, body: j, json: j !== null }; });
    });
  }
  var api = { available: null, get: function (p) { return req('GET', p); }, post: function (p, b) { return req('POST', p, b === undefined ? {} : b); }, del: function (p) { return req('DELETE', p); } };
  api.check = function () {
    if (api.available !== null) return Promise.resolve(api.available);
    if (!window.fetch || location.protocol.indexOf('http') !== 0) { api.available = false; return Promise.resolve(false); }
    return req('GET', '/health').then(function (r) { api.available = r.status === 200 && r.json && r.body.ok === true; return api.available; }, function () { api.available = null; return false; });
  };
  CLI.api = api;
  CLI.account = {
    get user() { return user; },
    onChange: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (x) { return x !== fn; }); }; },
    refresh: function () {
      return api.check().then(function (ok) {
        if (!ok) { user = null; return null; }
        return api.get('/auth/me').then(function (r) { user = r.status === 200 && r.body ? r.body.user : null; listeners.forEach(function (f) { try { f(user); } catch (e) { /* ignore */ } }); return user; }, function () { return user; });
      });
    },
    platform: function () {
      var standalone = window.matchMedia && matchMedia('(display-mode: standalone)').matches;
      if (document.referrer && document.referrer.indexOf('android-app://') === 0) return 'android';
      return standalone ? 'pwa' : 'web';
    },
    defaultDeviceName: function () { var p = this.platform(), ua = navigator.userAgent || ''; var os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'device'; return (p === 'android' ? 'Android app' : p === 'pwa' ? 'Installed app' : 'Browser') + ' on ' + os; }
  };
})();
