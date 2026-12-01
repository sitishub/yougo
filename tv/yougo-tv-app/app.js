// YouGo for Tizen TVs without background services (licensed "Tizen OS" TVs included).
// Loads YouTube for TV into this app's own document and injects the TizenTube ad filter
// (auto-updated from github.com/sitishub/yougo-tv through jsDelivr).
(function () {
  'use strict';
  var YT = 'https://www.youtube.com/tv';
  var FILTER_URL = 'https://cdn.jsdelivr.net/gh/sitishub/yougo-tv/dist/userScript.js';
  var statusEl = document.getElementById('status');

  function status(t) { if (statusEl) statusEl.textContent = t; }

  function timeoutFetch(url, opts, ms) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; reject(new Error('timeout')); } }, ms);
      fetch(url, opts).then(function (r) { if (!done) { done = true; clearTimeout(t); resolve(r); } },
        function (e) { if (!done) { done = true; clearTimeout(t); reject(e); } });
    });
  }

  function registerKeys() {
    try {
      var want = ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaFastForward', 'MediaRewind',
        'MediaTrackPrevious', 'MediaTrackNext', 'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue',
        'ChannelUp', 'ChannelDown', 'Info', 'Caption'];
      var sup = tizen.tvinputdevice.getSupportedKeys().map(function (k) { return k.name; });
      want.forEach(function (k) { if (sup.indexOf(k) >= 0) { try { tizen.tvinputdevice.registerKey(k); } catch (e) {} } });
    } catch (e) {}
  }

  // newest filter from GitHub; falls back to the last good copy, then to the one in the package
  function getFilter() {
    return timeoutFetch(FILTER_URL, { cache: 'no-cache' }, 12000).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.text();
    }).then(function (js) {
      if (js.length < 20000) throw new Error('short');
      try { localStorage.setItem('yg_filter', js); localStorage.setItem('yg_filter_at', String(Date.now())); } catch (e) {}
      return js;
    }).catch(function () {
      var saved = null;
      try { saved = localStorage.getItem('yg_filter'); } catch (e) {}
      if (saved) return saved;
      return timeoutFetch('userScript.js', {}, 8000).then(function (r) { return r.text(); }).catch(function () { return ''; });
    });
  }

  // runs inside YouTube's page before its own scripts
  var GUARD = '(' + function () {
    // the page runs on file://, so URL() with a relative address needs the real base
    try {
      var OU = window.URL;
      var PU = function URL(u, b) {
        if (arguments.length > 1 && b !== undefined) { try { return new OU(u, b); } catch (e) { return new OU(u, document.baseURI); } }
        try { return new OU(u); } catch (e) { return new OU(u, document.baseURI); }
      };
      PU.prototype = OU.prototype;
      Object.getOwnPropertyNames(OU).forEach(function (k) { if (!(k in PU)) { try { PU[k] = OU[k]; } catch (e) {} } });
      window.URL = PU;
    } catch (e) {}
    // cookies do not work on file://: keep them in localStorage
    try {
      var key = 'yg_cookies', jar = {};
      try { jar = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (e) { jar = {}; }
      var saveJar = function () { try { localStorage.setItem(key, JSON.stringify(jar)); } catch (e) {} };
      Object.defineProperty(document, 'cookie', {
        configurable: true,
        get: function () { var t = Date.now(); return Object.keys(jar).filter(function (k) { return !jar[k].e || jar[k].e > t; }).map(function (k) { return k + '=' + jar[k].v; }).join('; '); },
        set: function (str) {
          var parts = String(str).split(';'), first = parts.shift(), i = first.indexOf('=');
          var name = (i < 0 ? '' : first.slice(0, i)).trim(), val = (i < 0 ? first : first.slice(i + 1)).trim(), exp = 0;
          parts.forEach(function (pt) {
            var m = pt.split('='), k = (m[0] || '').trim().toLowerCase(), v = (m.slice(1).join('=') || '').trim();
            if (k === 'expires') { var d = Date.parse(v); if (!isNaN(d)) exp = d; }
            if (k === 'max-age') { var n = parseInt(v, 10); if (!isNaN(n)) exp = Date.now() + n * 1000; }
          });
          if (exp && exp <= Date.now()) delete jar[name]; else jar[name] = { v: val, e: exp };
          saveJar();
        }
      });
      Object.defineProperty(navigator, 'cookieEnabled', { configurable: true, get: function () { return true; } });
    } catch (e) {}
    // YouTube closes itself with window.close(): exit the TV app instead
    window.close = function () { try { (window.tizen || window.parent.tizen).application.getCurrentApplication().exit(); } catch (e) {} };
  } + ')();';

  // the filter needs <body>: run it as soon as the page structure exists
  // our credits and links in the settings screens
  var WHOP = 'https://whop.com/sitis/yougo-coffee/', GH = 'https://github.com/sitishub/yougo', SITE = 'https://sitis.ro/yougo';
  function brand(js) {
    js = js.replace(/madeByText:"([^"]*)"/g, function (m, t) {
      return 'madeByText:"' + (/^Creat de/.test(t) ? 'Creat de Paul Gog și echipa SITIS cu ❤️' : 'Made by Paul Gog and the SITIS team with ❤️') + '"';
    });
    js = js.split('https://www.buymeacoffee.com/reisxd').join(WHOP);
    js = js.replace(/GitHub Sponsors: https:\/\/github\.com\/sponsors\/reisxd/g, 'GitHub: ' + GH);
    js = js.split('https://github.com/sponsors/reisxd').join(GH);
    var a = js.indexOf('options:[{name:"GitHub",link:"https://github.com/reisxd/TizenTube"}');
    var b = a < 0 ? -1 : js.indexOf('].map(', a);
    if (a >= 0 && b > a) {
      js = js.slice(0, a) + 'options:[{name:"GitHub",link:"' + GH + '"},{name:"Website SITIS",link:"' + SITE + '"},' +
        '{name:"Buy Me A Coffee",link:"' + WHOP + '"}' + js.slice(b);
    }
    // 4K videos: H.264 stops at 1080p. Only 4K at 50/60 fps switches to VP9 (smooth on these TVs);
    // 4K at 24/25/30 fps stays on H.264 1080p, which is the one that plays smoothly
    js = js.replace(/var ([\w$]+)=([\w$]+)\("preferredVideoCodec"\);([\w$]+)\.streamingData/,
      'var $1=$2("preferredVideoCodec");try{var yA=$3.streamingData.adaptiveFormats;if($1==="avc1"&&yA.some(function(f){return f.height>=2160&&f.fps>=50&&(f.mimeType||"").indexOf("vp9")>=0})){' +
      // HDR 4K is heavier (~31 Mbps) and breaks up on these TVs: keep the SDR streams only
      '$3.streamingData.adaptiveFormats=yA.filter(function(f){var m=f.mimeType||"",t=(f.colorInfo||{}).transferCharacteristics||"";' +
      'return m.indexOf("audio/")===0||!(/2084|B67/.test(t)||/vp09\.02|av01\.\d\.\d+M\.10/.test(m))});' +
      'window.__ygUHD=($3.videoDetails||{}).videoId||"";$1="vp9"}}catch(yE){}$3.streamingData');
    return js;
  }

  // a moment after a 4K video starts in H.264, ask the player for 2160p (once per video,
  // so a quality the viewer picks afterwards stays)
  var UHD = 'var ygDone="";setInterval(function(){try{var p=document.querySelector(".html5-video-player");if(!p||!p.getVideoData)return;' +
    'var v=p.getVideoData().video_id;if(!v||v===ygDone||v!==window.__ygUHD)return;' +
    'var q=p.getAvailableQualityLevels?p.getAvailableQualityLevels():[];if(q.indexOf("hd2160")<0)return;' +
    'ygDone=v;p.setPlaybackQualityRange("hd2160","hd2160")}catch(e){}},700);';

  function wrapFilter(js) {
    // show our name on screen (links to the original project stay as they are)
    js = brand(String(js)).replace(/(^|[^\/])TizenTube(?!Cobalt)/g, '$1YouGo');
    return '(function(){function run(){try{(new Function(' + JSON.stringify(String(js)) + '))()}catch(e){console.error("YouGo filter",e)}}' +
      'if(document.body)run();else document.addEventListener("DOMContentLoaded",run);' + UHD + '})();';
  }

  function inline(js) { return '<script>' + String(js).replace(/<\/script/gi, '<\\/script') + '<\/script>'; }

  function build(html, filter) {
    html = html.replace(/<meta[^>]+http-equiv=["']?content-security-policy[^>]*>/gi, '');
    html = html.replace(/<base[^>]*>/gi, '');
    var head = '<base href="' + YT + '">' +
      '<style>yt-debug-watermark,#debug-access-domain,.debug-access-domain{display:none!important}</style>' +
      inline(GUARD) + (filter ? inline(wrapFilter(filter)) : '');
    if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, function (h) { return h + head; });
    return head + html;
  }

  // YouTube runs in a full-screen frame: on a cold start the TV does not run scripts
  // written over the app's own page, but it does in a fresh frame
  var frame = null, lastPage = '', rewrites = 0;
  function show(page) {
    var f = document.createElement('iframe');
    f.setAttribute('allow', 'autoplay; fullscreen; encrypted-media');
    f.setAttribute('allowfullscreen', '');
    // transparent all the way down: the TV draws the video underneath the page
    f.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;border:0;background:transparent;z-index:5';
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    var loader = document.querySelector('.c'); if (loader) loader.style.display = 'none';
    if (frame && frame.parentNode) frame.parentNode.removeChild(frame);
    document.body.appendChild(f);
    frame = f;
    var w = f.contentWindow, d = f.contentDocument;
    d.open();
    try { w.history.replaceState(null, '', location.href.split('#')[0].split('?')[0] + '#/'); } catch (e) {}
    d.write(page);
    d.close();
    try { w.focus(); } catch (e) {}
    // still blank after 20 s (slow start): write it again, at most 3 times
    setTimeout(function () {
      if (f !== frame) return;
      var c = null;
      try { c = f.contentDocument.getElementById('container'); } catch (e) {}
      if (c && c.innerHTML.length > 200) { rewrites = 0; return; }
      if (rewrites++ < 3) show(lastPage);
    }, 20000);
  }
  // keys pressed while the frame lost focus go back to it
  document.addEventListener('keydown', function () { try { if (frame) frame.contentWindow.focus(); } catch (e) {} }, true);

  var tries = 0;
  function start() {
    tries++;
    status(tries > 1 ? 'Reîncerc conexiunea...' : 'Se încarcă YouTube...');
    Promise.all([
      timeoutFetch(YT, { credentials: 'include' }, 20000).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.text(); }),
      getFilter()
    ]).then(function (res) {
      var noFilter = false; try { noFilter = localStorage.getItem('yg_nofilter') === '1'; } catch (e) {}
      lastPage = build(res[0], noFilter ? '' : res[1]); // yg_nofilter=1: plain YouTube, for troubleshooting
      show(lastPage);
    }).catch(function () {
      status('Nu găsesc internetul. Reîncerc în câteva secunde...');
      setTimeout(start, Math.min(30000, 3000 * tries));
    });
  }

  // VP9 and AV1 judder on these TVs (25/30 fps videos shown at 60 Hz); H.264 plays smoothly
  // up to 1080p. Applied once, so a codec the user picks later in the settings stays.
  function tuneDefaults() {
    try {
      if (localStorage.getItem('yg_tuned') === '2') return;
      var c = {};
      try { c = JSON.parse(localStorage.getItem('ytaf-configuration') || '{}') || {}; } catch (e) { c = {}; }
      c.preferredVideoCodec = 'avc1';
      localStorage.setItem('ytaf-configuration', JSON.stringify(c));
      localStorage.setItem('yg_tuned', '2');
    } catch (e) {}
  }

  registerKeys();
  tuneDefaults();
  start();
})();
