/* YouGo ad filter for m.youtube.com (Android WebView).
 * Loaded at document start. Updated automatically from GitHub on app launch.
 * Marker used by the app to validate downloads: __YOUGO_FILTER__
 */
(function () {
  'use strict';
  if (window.__YOUGO_FILTER__) return;
  window.__YOUGO_FILTER__ = { version: '1.3.0' };

  var native = window.YouGoNative || null;
  function log(m) { try { console.log('[YouGo] ' + m); } catch (e) {} }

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
          try { strip(r, 0); } catch (e) {}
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
        set: function (x) { val = strip(x, 0); }
      });
      if (val) strip(val, 0);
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
  ].join(',') + '{display:none!important}';
  function addCss() {
    try {
      if (document.getElementById('yougo-css')) return;
      var s = document.createElement('style');
      s.id = 'yougo-css';
      s.textContent = CSS + '.yougo-pip video{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:2147483647!important;background:#000!important;object-fit:contain!important}' +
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
  var sbOn = true;
  try { sbOn = localStorage.getItem('yougo_sb') !== '0'; } catch (e) {}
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
      '&categories=' + encodeURIComponent('["sponsor","selfpromo","interaction","intro","outro"]');
    try {
      fetch(url).then(function (r) { return r.ok ? r.json() : []; }).then(function (d) {
        if (sbId !== id || !Array.isArray(d)) return;
        sbSegs = d.filter(function (s) { return s && s.segment && s.actionType !== 'full' && (s.category === 'sponsor' || s.category === 'selfpromo' || s.category === 'interaction'); })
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
    sbOn = !!on;
    try { localStorage.setItem('yougo_sb', on ? '1' : '0'); } catch (e) {}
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
  function openAbout() {
    if (document.getElementById('yougo-about-box')) return;
    var box = el('div', 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.72);display:flex;align-items:flex-end;justify-content:center;font-family:Roboto,Arial,sans-serif');
    box.id = 'yougo-about-box';
    var card = el('div', 'width:100%;max-width:480px;background:#141414;color:#f1f1f1;border-radius:18px 18px 0 0;padding:22px 18px 26px;box-sizing:border-box');
    card.appendChild(el('div', 'font-size:20px;font-weight:700', 'Setări YouGo'));
    card.appendChild(el('div', 'color:#aaa;font-size:13px;margin-top:4px', 'YouTube fără reclame • versiunea ' + window.__YOUGO_FILTER__.version));
    card.appendChild(el('div', 'margin-top:14px;font-size:14px', 'Creat de Paul Gog și echipa SITIS cu ❤️'));
    // settings
    card.appendChild(el('div', 'margin-top:18px;font-size:13px;color:#aaa', 'Setări'));
    var row = el('label', 'display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:10px;padding:14px;border-radius:12px;background:#272727;font-size:15px');
    var txt = el('span', '', 'Sari peste reclamele spuse în clip (SponsorBlock)');
    var sw = document.createElement('input');
    sw.type = 'checkbox'; sw.checked = sbOn;
    sw.style.cssText = 'width:22px;height:22px;flex:none;accent-color:#ff0033';
    sw.addEventListener('change', function () { window.__yougoSetSponsorBlock(sw.checked); toast(sw.checked ? 'SponsorBlock pornit' : 'SponsorBlock oprit'); });
    row.appendChild(txt); row.appendChild(sw);
    card.appendChild(row);
    card.appendChild(el('div', 'margin-top:16px;font-size:13px;color:#aaa', 'Susține YouGo'));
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
  function aboutButton() {
    if (document.getElementById('yougo-about-btn')) return;
    var logo = document.querySelector('ytm-home-logo');
    if (!logo || !logo.parentNode) return;
    var b = document.createElement('button');
    b.id = 'yougo-about-btn';
    b.type = 'button';
    b.setAttribute('aria-label', 'Despre YouGo');
    b.style.cssText = 'background:#ff0033;color:#fff;border:0;border-radius:10px;font:700 11px Roboto,Arial,sans-serif;padding:5px 8px;margin:0 6px;align-self:center;flex:none';
    b.textContent = 'YouGo';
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
      report();
    } catch (e) {}
  }, 400);

  log('filter ' + window.__YOUGO_FILTER__.version + ' active');
})();
