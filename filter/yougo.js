/* YouGo ad filter for m.youtube.com (Android WebView).
 * Loaded at document start. Updated automatically from GitHub on app launch.
 * Marker used by the app to validate downloads: __YOUGO_FILTER__
 */
(function () {
  'use strict';
  if (window.__YOUGO_FILTER__) return;
  window.__YOUGO_FILTER__ = { version: '1.4.4' };

  var native = window.YouGoNative || null;
  function log(m) { try { console.log('[YouGo] ' + m); } catch (e) {} }

  /* ---------- 0. Settings (kept in the app, shown under the gear in the top bar) ---------- */
  var CFG_DEF = {
    codec: 'h264', quality: 'auto', speed: 1,
    sb: true, sbCats: ['sponsor', 'selfpromo', 'interaction', 'music_offtopic'],
    hideShorts: false, hideWatched: false, start: 'home', noIdle: true
  };
  var cfg = {};
  (function () {
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem('yougo_cfg') || '{}') || {}; } catch (e) {}
    for (var k in CFG_DEF) cfg[k] = Object.prototype.hasOwnProperty.call(saved, k) ? saved[k] : CFG_DEF[k];
    try { if (!saved.hasOwnProperty('sb') && localStorage.getItem('yougo_sb') === '0') cfg.sb = false; } catch (e) {}
  })();
  function saveCfg() { try { localStorage.setItem('yougo_cfg', JSON.stringify(cfg)); } catch (e) {} }

  /* ---------- 0b. Video codec: H.264 plays smoothly on every phone (hardware decoding);
     VP9 / AV1 are refused so YouTube sends H.264 ---------- */
  function codecRefused(t) {
    t = String(t || '').toLowerCase();
    if (t.indexOf('video/') !== 0 || cfg.codec === 'auto') return false;
    if (/av01|av1/.test(t)) return true;
    return cfg.codec === 'h264' && /vp0?9|vp8|vp09/.test(t);
  }
  try {
    ['MediaSource', 'ManagedMediaSource', 'WebKitMediaSource'].forEach(function (n) {
      var M = window[n];
      if (!M || !M.isTypeSupported) return;
      var orig = M.isTypeSupported.bind(M);
      M.isTypeSupported = function (t) { return codecRefused(t) ? false : orig(t); };
    });
    var origCan = HTMLMediaElement.prototype.canPlayType;
    HTMLMediaElement.prototype.canPlayType = function (t) { return codecRefused(t) ? '' : origCan.call(this, t); };
    if (navigator.mediaCapabilities && navigator.mediaCapabilities.decodingInfo) {
      var origInfo = navigator.mediaCapabilities.decodingInfo.bind(navigator.mediaCapabilities);
      navigator.mediaCapabilities.decodingInfo = function (c) {
        if (c && c.video && codecRefused(c.video.contentType)) return Promise.resolve({ supported: false, smooth: false, powerEfficient: false });
        return origInfo(c);
      };
    }
  } catch (e) {}

  /* ---------- 0c. Start page ---------- */
  try {
    if (location.pathname === '/' && !sessionStorage.getItem('yougo_started')) {
      sessionStorage.setItem('yougo_started', '1');
      if (cfg.start === 'subs') location.replace('/feed/subscriptions');
      else if (cfg.start === 'history') location.replace('/feed/history');
    }
    sessionStorage.setItem('yougo_started', '1');
  } catch (e) {}

  /* ---------- 1. Strip ads from YouTube data before the page sees it ---------- */
  var AD_KEYS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams',
    'adBreakParams', 'adParams', 'adInferredBlockingStatus'];
  var AD_ITEMS = ['adSlotRenderer', 'promotedSparklesWebRenderer', 'promotedSparklesTextSearchRenderer',
    'promotedVideoRenderer', 'compactPromotedVideoRenderer', 'statementBannerRenderer',
    'brandVideoSingletonRenderer', 'brandVideoShelfRenderer', 'mealbarPromoRenderer',
    'displayAdRenderer', 'searchPyvRenderer', 'inFeedAdLayoutRenderer', 'bannerPromoRenderer',
    'actionCompanionAdRenderer', 'companionAdRenderer', 'merchandiseShelfRenderer',
    'adBreakServiceRenderer', 'primetimePromoRenderer', 'movieOfferModuleRenderer'];
  var AD_RE = /"(adPlacements|playerAds|adSlots|adSlotRenderer|promotedSparklesWebRenderer|promotedVideoRenderer|compactPromotedVideoRenderer|statementBannerRenderer|mealbarPromoRenderer|displayAdRenderer|searchPyvRenderer|inFeedAdLayoutRenderer|bannerPromoRenderer|adBreakHeartbeatParams|brandVideoSingletonRenderer|merchandiseShelfRenderer)"/;

  function isAdItem(it) {
    if (!it || typeof it !== 'object') return false;
    for (var i = 0; i < AD_ITEMS.length; i++) {
      if (Object.prototype.hasOwnProperty.call(it, AD_ITEMS[i])) return true;
    }
    var c = (it.richItemRenderer && it.richItemRenderer.content) ||
            (it.richSectionRenderer && it.richSectionRenderer.content) ||
            (it.itemSectionRenderer && it.itemSectionRenderer.contents && it.itemSectionRenderer.contents.length === 1 && it.itemSectionRenderer.contents[0]);
    if (c && c !== it) {
      for (var j = 0; j < AD_ITEMS.length; j++) {
        if (Object.prototype.hasOwnProperty.call(c, AD_ITEMS[j])) return true;
      }
    }
    return false;
  }

  // YouTube pauses the clip in the small window / with the screen off unless the clip is marked
  // "backgroundable" (normally only for Premium). Every clip is marked so.
  function allowBackground(o) {
    try {
      if (o && typeof o === 'object' && o.playabilityStatus && typeof o.playabilityStatus === 'object') {
        o.playabilityStatus.backgroundability = { backgroundabilityRenderer: { backgroundable: true } };
      }
      if (cfg.noIdle && o && Array.isArray(o.messages)) {
        o.messages = o.messages.filter(function (m) { return !(m && m.youThereRenderer); });
      }
      if (o && o.playerResponse) allowBackground(o.playerResponse);
      if (Array.isArray(o)) for (var i = 0; i < o.length; i++) if (o[i] && o[i].playerResponse) allowBackground(o[i].playerResponse);
    } catch (e) {}
    return o;
  }

  function strip(o, depth) {
    if (!o || typeof o !== 'object' || depth > 40) return o;
    try {
      if (Array.isArray(o)) {
        for (var i = o.length - 1; i >= 0; i--) {
          if (isAdItem(o[i])) o.splice(i, 1);
          else strip(o[i], depth + 1);
        }
        return o;
      }
      for (var k = 0; k < AD_KEYS.length; k++) {
        if (Object.prototype.hasOwnProperty.call(o, AD_KEYS[k])) delete o[AD_KEYS[k]];
      }
      for (var key in o) {
        if (!Object.prototype.hasOwnProperty.call(o, key)) continue;
        var v = o[key];
        if (v && typeof v === 'object') strip(v, depth + 1);
      }
    } catch (e) { log('strip error ' + e); }
    return o;
  }

  // JSON.parse
  try {
    var origParse = JSON.parse;
    JSON.parse = function (text) {
      var r = origParse.apply(this, arguments);
      try { if (typeof text === 'string' && AD_RE.test(text)) strip(r, 0); } catch (e) {}
      try { if (typeof text === 'string' && text.indexOf('playabilityStatus') !== -1) allowBackground(r); } catch (e) {}
      return r;
    };
  } catch (e) {}

  // fetch(...).json() / .text()
  try {
    var RP = window.Response && window.Response.prototype;
    if (RP) {
      var origJson = RP.json;
      RP.json = function () {
        return origJson.apply(this, arguments).then(function (r) {
          try { strip(r, 0); allowBackground(r); } catch (e) {}
          return r;
        });
      };
      var origText = RP.text;
      RP.text = function () {
        var url = this.url || '';
        return origText.apply(this, arguments).then(function (t) {
          try {
            if (url.indexOf('/youtubei/') !== -1 && AD_RE.test(t)) {
              var j = JSON.parse(t); // already stripped by hooked parse
              return JSON.stringify(j);
            }
          } catch (e) {}
          return t;
        });
      };
    }
  } catch (e) {}

  // Inline page data
  ['ytInitialPlayerResponse', 'ytInitialData', 'ytInitialReelWatchSequenceResponse'].forEach(function (name) {
    try {
      var val = window[name];
      Object.defineProperty(window, name, {
        configurable: true,
        get: function () { return val; },
        set: function (x) { val = allowBackground(strip(x, 0)); }
      });
      if (val) allowBackground(strip(val, 0));
    } catch (e) {}
  });

  /* ---------- 2. Hide anything that still slips through ---------- */
  var CSS = [
    'ytm-promoted-sparkles-web-renderer', 'ytm-promoted-sparkles-text-search-renderer',
    'ytm-promoted-video-renderer', 'ytm-companion-ad-renderer', 'ytm-companion-slot',
    'ad-slot-renderer', 'ytm-ad-slot-renderer', 'ytm-statement-banner-renderer',
    'ytm-mealbar-promo-renderer', 'ytm-brand-video-singleton-renderer',
    'ytm-merch-shelf-renderer', 'ytm-in-feed-ad-layout-renderer', 'ytm-banner-promo-renderer',
    'ytm-rich-item-renderer:has(ad-slot-renderer)', 'ytm-rich-item-renderer:has(ytm-ad-slot-renderer)',
    'ytm-item-section-renderer:has(ytm-promoted-sparkles-web-renderer)',
    '.ytp-ad-module', '.ytp-ad-overlay-container', '.ytp-ad-player-overlay', '.video-ads',
    '#player-ads', '.ytm-promoted-sparkles-web-renderer', 'ytm-paid-content-overlay-renderer',
    'ytm-upsell-dialog-renderer', '.mealbar-promo-renderer', 'ytm-popup-container:has(ytm-upsell-dialog-renderer)',
    // "Open app" button in the top bar (it would hand the clip to the official YouTube app)
    'ytm-button-renderer:has(> a[href^="intent:"])', 'a[href^="intent:"]'
  ].join(',') + '{display:none!important}' +
    // "Hide Shorts" setting
    ['ytm-reel-shelf-renderer', 'ytm-shorts-lockup-view-model', 'grid-shelf-view-model:has(ytm-shorts-lockup-view-model)',
     'ytm-rich-section-renderer:has(ytm-shorts-lockup-view-model)', 'ytm-rich-section-renderer:has(ytm-reel-shelf-renderer)',
     'ytm-pivot-bar-item-renderer:has(.pivot-shorts)', 'ytm-video-with-context-renderer:has(a[href*="/shorts/"])',
     'ytm-rich-item-renderer:has(a[href*="/shorts/"])'
    ].map(function (x) { return 'html.yougo-noshorts ' + x; }).join(',') + '{display:none!important}' +
    '.yougo-watched{display:none!important}';
  function applyClasses() {
    try { document.documentElement.classList.toggle('yougo-noshorts', !!cfg.hideShorts); } catch (e) {}
  }
  applyClasses();
  function addCss() {
    try {
      if (document.getElementById('yougo-css')) return;
      var s = document.createElement('style');
      s.id = 'yougo-css';
      s.textContent = CSS + 'html.yougo-pip,html.yougo-pip body{background:#000!important}html.yougo-pip body *{visibility:hidden!important}html.yougo-pip video{visibility:visible!important}' + '.yougo-pip video{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:2147483647!important;background:#000!important;object-fit:contain!important}' +
        '#yougo-toast{position:fixed;left:50%;bottom:72px;transform:translateX(-50%);background:rgba(20,20,20,.92);color:#fff;font:14px sans-serif;padding:10px 16px;border-radius:20px;z-index:2147483647;pointer-events:none;transition:opacity .3s}';
      (document.head || document.documentElement).appendChild(s);
    } catch (e) {}
  }
  addCss();
  document.addEventListener('DOMContentLoaded', addCss);

  function toast(msg) {
    try {
      var t = document.getElementById('yougo-toast');
      if (!t) { t = document.createElement('div'); t.id = 'yougo-toast'; document.body.appendChild(t); }
      t.textContent = msg; t.style.opacity = '1';
      clearTimeout(t._h); t._h = setTimeout(function () { t.style.opacity = '0'; }, 2200);
    } catch (e) {}
  }

  /* ---------- 3. Safety net: if an ad still plays, skip it ---------- */
  function adGuard() {
    try {
      var player = document.querySelector('.ad-showing, .ad-interrupting');
      if (player) {
        var v = player.querySelector('video');
        if (v) {
          v.muted = true;
          if (isFinite(v.duration) && v.duration > 0) v.currentTime = v.duration;
          v.playbackRate = 16;
        }
        var btn = document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, .ytm-skip-ad-button, button[class*="skip-ad"]');
        if (btn) btn.click();
      }
    } catch (e) {}
  }

  /* ---------- 4. SponsorBlock (skip sponsored parts inside videos) ---------- */
  var sbOn = !!cfg.sb;
  var sbId = null, sbSegs = [], sbDone = {};
  function currentId() {
    try {
      var m = location.href.match(/[?&]v=([\w-]{11})/) || location.pathname.match(/\/shorts\/([\w-]{11})/);
      return m ? m[1] : null;
    } catch (e) { return null; }
  }
  function loadSegments(id) {
    sbId = id; sbSegs = []; sbDone = {};
    if (!sbOn || !id) return;
    var url = 'https://sponsor.ajay.app/api/skipSegments?videoID=' + id +
      '&categories=' + encodeURIComponent(JSON.stringify(cfg.sbCats.length ? cfg.sbCats : ['sponsor']));
    try {
      fetch(url).then(function (r) { return r.ok ? r.json() : []; }).then(function (d) {
        if (sbId !== id || !Array.isArray(d)) return;
        sbSegs = d.filter(function (s) { return s && s.segment && s.actionType !== 'full' && cfg.sbCats.indexOf(s.category) !== -1; })
                  .map(function (s) { return [s.segment[0], s.segment[1], s.UUID]; });
      }).catch(function () {});
    } catch (e) {}
  }
  function sbTick(v) {
    if (!sbOn || !sbSegs.length || !v) return;
    var t = v.currentTime;
    for (var i = 0; i < sbSegs.length; i++) {
      var s = sbSegs[i];
      if (t >= s[0] && t < s[1] - 0.3 && !sbDone[s[2]]) {
        sbDone[s[2]] = 1;
        v.currentTime = s[1];
        toast('Am sărit peste reclama din clip');
      }
    }
  }

  /* ---------- 5. Keep playing in background ---------- */
  try {
    Object.defineProperty(document, 'hidden', { configurable: true, get: function () { return false; } });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: function () { return 'visible'; } });
    Object.defineProperty(document, 'webkitHidden', { configurable: true, get: function () { return false; } });
    ['visibilitychange', 'webkitvisibilitychange'].forEach(function (ev) {
      // window first: capture listeners on window run before the ones on document
      window.addEventListener(ev, function (e) { e.stopImmediatePropagation(); }, true);
      document.addEventListener(ev, function (e) { e.stopImmediatePropagation(); }, true);
    });
    ['freeze', 'resume'].forEach(function (ev) {
      document.addEventListener(ev, function (e) { e.stopImmediatePropagation(); }, true);
    });
    document.hasFocus = function () { return true; };
    window.addEventListener('blur', function (e) { e.stopImmediatePropagation(); }, true);
    window.addEventListener('pagehide', function (e) { e.stopImmediatePropagation(); }, true);
  } catch (e) {}

  /* ---------- 6. Bridge to the app (play state, PiP, media controls) ---------- */
  var lastPlaying = null;
  function mainVideo() {
    var vs = document.querySelectorAll('video');
    for (var i = 0; i < vs.length; i++) { if (vs[i].src || vs[i].currentSrc) return vs[i]; }
    return vs[0] || null;
  }
  function report() {
    var v = mainVideo();
    var playing = !!(v && !v.paused && !v.ended && v.readyState > 1);
    if (playing !== lastPlaying) {
      lastPlaying = playing;
      try {
        var title = (document.title || 'YouGo').replace(/ - YouTube$/, '');
        if (native && native.onPlayState) native.onPlayState(playing, title);
      } catch (e) {}
    }
  }
  // In background (screen off, another app, small window) a pause the user did not ask for
  // is undone: YouTube or the phone stops the clip on its own when the app leaves the screen.
  var bgMode = false, userPause = false, lastUserTouch = 0;
  ['touchstart', 'mousedown', 'keydown'].forEach(function (ev) {
    window.addEventListener(ev, function () { lastUserTouch = Date.now(); }, true);
  });
  document.addEventListener('pause', function (e) {
    var v = e.target;
    if (!bgMode || userPause || !v || v.tagName !== 'VIDEO' || v.ended) return;
    if (Date.now() - lastUserTouch < 1500) return;
    setTimeout(function () { if (bgMode && !userPause && v.paused && !v.ended) { try { v.play(); } catch (x) {} } }, 250);
  }, true);
  window.__yougoControl = function (cmd) {
    if (cmd === 'bg-on') { bgMode = true; userPause = false; return; }
    if (cmd === 'bg-off') { bgMode = false; return; }
    var v = mainVideo(); if (!v) return;
    try {
      if (cmd === 'pause') { userPause = true; v.pause(); }
      else if (cmd === 'play') { userPause = false; v.play(); }
      else if (cmd === 'toggle') { if (v.paused) { userPause = false; v.play(); } else { userPause = true; v.pause(); } }
      else if (cmd === 'pip-on') document.documentElement.classList.add('yougo-pip');
      else if (cmd === 'pip-off') document.documentElement.classList.remove('yougo-pip');
    } catch (e) {}
  };
  window.__yougoSetSponsorBlock = function (on) {
    sbOn = !!on; cfg.sb = sbOn; saveCfg();
    if (on) loadSegments(currentId()); else sbSegs = [];
  };

  /* ---------- "About YouGo": small button in the top bar with credits and links ---------- */
  var ABOUT_LINKS = [
    ['Buy Me A Coffee', 'https://whop.com/sitis/yougo-coffee/', true],
    ['GitHub', 'https://github.com/sitishub/yougo', false],
    ['Website SITIS', 'https://sitis.ro/yougo', false]];
  // built node by node: YouTube enforces Trusted Types, so innerHTML is refused
  function el(tag, css, text) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text) e.textContent = text;
    return e;
  }
  var SB_CATS = [
    ['sponsor', 'Sponsorizări'], ['selfpromo', 'Autopromovare'], ['interaction', 'Cereri de abonare și like'],
    ['intro', 'Intro'], ['outro', 'Final (outro)'], ['preview', 'Rezumat / previzualizare'],
    ['music_offtopic', 'Porțiuni fără muzică (la clipuri muzicale)'], ['filler', 'Abateri de la subiect']];
  var ROW = 'display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:8px;padding:12px 14px;border-radius:12px;background:#272727;font-size:15px';
  function section(card, title) { card.appendChild(el('div', 'margin-top:18px;font-size:13px;color:#aaa;text-transform:uppercase;letter-spacing:.04em', title)); }
  function switchRow(card, label, on, change) {
    var row = el('label', ROW);
    var sw = document.createElement('input');
    sw.type = 'checkbox'; sw.checked = !!on;
    sw.style.cssText = 'width:22px;height:22px;flex:none;accent-color:#ff0033';
    sw.addEventListener('change', function () { change(sw.checked); });
    row.appendChild(el('span', '', label)); row.appendChild(sw);
    card.appendChild(row);
    return sw;
  }
  function selectRow(card, label, value, options, change) {
    var row = el('label', ROW);
    var sel = document.createElement('select');
    sel.style.cssText = 'flex:none;max-width:52%;background:#3a3a3a;color:#f1f1f1;border:0;border-radius:8px;padding:8px;font-size:14px';
    options.forEach(function (o) {
      var op = document.createElement('option');
      op.value = String(o[0]); op.textContent = o[1];
      if (String(o[0]) === String(value)) op.selected = true;
      sel.appendChild(op);
    });
    sel.addEventListener('change', function () { change(sel.value); });
    row.appendChild(el('span', '', label)); row.appendChild(sel);
    card.appendChild(row);
  }
  function openAbout() {
    if (document.getElementById('yougo-about-box')) return;
    var box = el('div', 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.72);display:flex;align-items:flex-end;justify-content:center;font-family:Roboto,Arial,sans-serif');
    box.id = 'yougo-about-box';
    var card = el('div', 'width:100%;max-width:480px;max-height:88vh;overflow-y:auto;background:#141414;color:#f1f1f1;border-radius:18px 18px 0 0;padding:22px 18px 26px;box-sizing:border-box');
    card.appendChild(el('div', 'font-size:20px;font-weight:700', 'Setări YouGo'));
    card.appendChild(el('div', 'color:#aaa;font-size:13px;margin-top:4px', 'YouTube fără reclame • versiunea ' + window.__YOUGO_FILTER__.version));

    section(card, 'Redare');
    selectRow(card, 'Codec video', cfg.codec, [['h264', 'H.264 (cel mai fluid)'], ['vp9', 'VP9'], ['auto', 'Automat (YouTube alege)']],
      function (v) { cfg.codec = v; saveCfg(); toast('Se aplică de la următorul clip'); });
    selectRow(card, 'Calitate video', cfg.quality, [['auto', 'Automat'], ['hd1080', '1080p'], ['hd720', '720p'], ['large', '480p'], ['medium', '360p'], ['small', '240p']],
      function (v) { cfg.quality = v; saveCfg(); qualityId = null; toast('Calitate: ' + (v === 'auto' ? 'automat' : v.replace('hd', '') + (v.indexOf('hd') === 0 ? 'p' : ''))); });
    selectRow(card, 'Viteză de redare', cfg.speed, [[0.75, '0,75×'], [1, 'Normală'], [1.25, '1,25×'], [1.5, '1,5×'], [1.75, '1,75×'], [2, '2×']],
      function (v) { cfg.speed = parseFloat(v); saveCfg(); var vv = mainVideo(); if (vv) vv.playbackRate = cfg.speed; });
    if (native && native.setPip) {
      var pipOn = true;
      try { pipOn = native.getPip(); } catch (e) {}
      switchRow(card, 'Fereastră mică când ieși din aplicație', pipOn, function (on) { try { native.setPip(on); } catch (e) {} });
    }

    section(card, 'SponsorBlock');
    var cats = [];
    switchRow(card, 'Sari peste porțiunile de mai jos', cfg.sb, function (on) {
      window.__yougoSetSponsorBlock(on);
      cats.forEach(function (c) { c.disabled = !on; });
      toast(on ? 'SponsorBlock pornit' : 'SponsorBlock oprit');
    });
    SB_CATS.forEach(function (c) {
      var sw = switchRow(card, c[1], cfg.sbCats.indexOf(c[0]) !== -1, function (on) {
        cfg.sbCats = cfg.sbCats.filter(function (x) { return x !== c[0]; });
        if (on) cfg.sbCats.push(c[0]);
        saveCfg(); loadSegments(currentId());
      });
      sw.disabled = !cfg.sb;
      cats.push(sw);
    });

    section(card, 'Interfață');
    switchRow(card, 'Ascunde Shorts', cfg.hideShorts, function (on) { cfg.hideShorts = on; saveCfg(); applyClasses(); });
    switchRow(card, 'Ascunde clipurile văzute', cfg.hideWatched, function (on) {
      cfg.hideWatched = on; saveCfg();
      if (!on) document.querySelectorAll('.yougo-watched').forEach(function (x) { x.classList.remove('yougo-watched'); });
    });
    switchRow(card, 'Nu opri clipul după o vreme fără atingeri (fără „Continui vizionarea?”)', cfg.noIdle, function (on) { cfg.noIdle = on; saveCfg(); });
    selectRow(card, 'Pagina de pornire', cfg.start, [['home', 'Acasă'], ['subs', 'Abonamente'], ['history', 'Istoric']],
      function (v) { cfg.start = v; saveCfg(); });

    section(card, 'Despre');
    card.appendChild(el('div', 'margin-top:10px;font-size:14px', 'Creat de Paul Gog și echipa SITIS cu ❤️'));
    ABOUT_LINKS.forEach(function (l) {
      var a = el('a', 'display:block;margin:10px 0 0;padding:14px;border-radius:12px;text-decoration:none;font-weight:600;font-size:15px;text-align:center;' +
        (l[2] ? 'background:#ff0033;color:#fff' : 'background:#272727;color:#f1f1f1'), l[0]);
      a.href = l[1];
      card.appendChild(a);
    });
    var close = el('button', 'display:block;width:100%;margin-top:14px;padding:12px;border:0;border-radius:12px;background:transparent;color:#aaa;font-size:14px', 'Închide');
    close.type = 'button';
    close.addEventListener('click', function () { box.remove(); });
    card.appendChild(close);
    box.appendChild(card);
    box.addEventListener('click', function (e) { if (e.target === box) box.remove(); });
    document.body.appendChild(box);
  }

  /* ---------- quality, speed, watched videos ---------- */
  var qualityId = null, qualityTries = 0, speedId = null;
  function applyPlayback(id, v) {
    if (!id || !v || v.readyState < 1) return;
    if (speedId !== id) { speedId = id; if (cfg.speed !== 1) v.playbackRate = cfg.speed; }
    if (cfg.quality === 'auto') return;
    if (qualityId !== id) { qualityId = id; qualityTries = 0; }
    var mp = document.getElementById('movie_player');
    if (!mp || !mp.setPlaybackQualityRange || qualityTries > 25) return;
    try {
      var levels = mp.getAvailableQualityLevels ? mp.getAvailableQualityLevels() : [];
      var want = cfg.quality;
      // the clip may not have the chosen quality: take the best one below it
      var order = ['highres', 'hd2880', 'hd2160', 'hd1440', 'hd1080', 'hd720', 'large', 'medium', 'small', 'tiny'];
      if (levels.length && levels.indexOf(want) === -1) {
        for (var i = order.indexOf(want) + 1; i < order.length; i++) { if (levels.indexOf(order[i]) !== -1) { want = order[i]; break; } }
      }
      if (mp.getPlaybackQuality && mp.getPlaybackQuality() === want) { qualityTries = 99; return; }
      qualityTries++;
      mp.setPlaybackQualityRange(want, want);
      if (mp.setPlaybackQuality) mp.setPlaybackQuality(want);
    } catch (e) {}
  }
  /* "Video paused. Continue watching?": YouTube counts the time since the last touch (window._lact)
     and stops the clip after a while. The app keeps telling it the person is active. */
  var lastIdleKick = 0;
  function keepActive() {
    if (!cfg.noIdle) return;
    var now = Date.now();
    if (now - lastIdleKick > 20000) {
      lastIdleKick = now;
      try { window._lact = now; } catch (e) {}
      try { var mp = document.getElementById('movie_player'); if (mp && mp.updateLastActiveTime) mp.updateLastActiveTime(); } catch (e) {}
    }
    // if the question shows anyway: answer it and play on
    try {
      var dlg = document.querySelector('ytm-you-there-renderer, yt-confirm-dialog-renderer, ytm-confirm-dialog-renderer, .you-there-dialog');
      if (dlg && /vizion|watching|continu/i.test(dlg.textContent || '')) {
        var btn = dlg.querySelector('button, [role="button"]');
        if (btn) btn.click();
        var v = mainVideo();
        if (v && v.paused && !userPause) v.play();
      }
    } catch (e) {}
  }

  function hideWatched() {
    if (!cfg.hideWatched || /\/feed\/history/.test(location.pathname)) return;
    try {
      document.querySelectorAll('[class*="resume-playback-progress"], ytm-thumbnail-overlay-resume-playback-renderer > div, .ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment').forEach(function (bar) {
        var w = parseFloat(bar.style.width || '0');
        if (w < 85) return;
        var item = bar.closest('ytm-rich-item-renderer, ytm-video-with-context-renderer, ytm-compact-video-renderer, ytm-media-item, ytm-video-card-renderer');
        if (item) item.classList.add('yougo-watched');
      });
    } catch (e) {}
  }
  function aboutButton() {
    if (document.getElementById('yougo-about-btn')) return;
    var logo = document.querySelector('ytm-home-logo');
    if (!logo || !logo.parentNode) return;
    var b = document.createElement('button');
    b.id = 'yougo-about-btn';
    b.type = 'button';
    b.setAttribute('aria-label', 'Despre YouGo');
    b.style.cssText = 'background:#ff0033;color:#fff;border:0;border-radius:10px;font:700 11px Roboto,Arial,sans-serif;padding:5px 8px;margin:0 6px;align-self:center;flex:none';
    b.textContent = 'Yougo';
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openAbout(); });
    logo.parentNode.insertBefore(b, logo.nextSibling);
  }
  // gear on the right of the top bar, where YouTube had its "Open app" button
  var GEAR = 'M19.14 12.94c.04-.3.06-.61.06-.94s-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96a7.03 7.03 0 0 0-1.62-.94l-.36-2.54A.48.48 0 0 0 13.92 2h-3.84a.48.48 0 0 0-.48.41l-.36 2.54c-.59.24-1.13.56-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.72 8.47a.48.48 0 0 0 .12.61l2.03 1.58c-.05.3-.07.62-.07.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.48.48 0 0 0-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z';
  function gearButton() {
    if (document.getElementById('yougo-gear-btn')) return;
    var bar = document.querySelector('.mobile-topbar-header-content');
    if (!bar) return;
    var b = document.createElement('button');
    b.id = 'yougo-gear-btn'; b.type = 'button'; b.setAttribute('aria-label', 'Setări YouGo');
    b.style.cssText = 'background:transparent;border:0;padding:8px;margin:0 2px;display:flex;align-items:center;flex:none;cursor:pointer;color:var(--yt-spec-text-primary,#f1f1f1)';
    var NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '24'); svg.setAttribute('height', '24');
    path.setAttribute('d', GEAR); path.setAttribute('fill', 'currentColor');
    svg.appendChild(path); b.appendChild(svg);
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openAbout(); });
    bar.appendChild(b);
  }

  /* ---------- main loop ---------- */
  setInterval(function () {
    try {
      adGuard();
      aboutButton();
      gearButton();
      var id = currentId();
      if (id !== sbId) loadSegments(id);
      var v = mainVideo();
      sbTick(v);
      applyPlayback(id, v);
      applyClasses(); // YouTube rewrites the page's classes
      hideWatched();
      keepActive();
      report();
    } catch (e) {}
  }, 400);

  log('filter ' + window.__YOUGO_FILTER__.version + ' active');
})();
