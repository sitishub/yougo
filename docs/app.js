/* YouGo web app (iPhone / any browser). Ad-free YouTube via public Invidious servers. */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var view = $('#view');
  var LS = window.localStorage;

  /* ---------------- storage helpers ---------------- */
  function get(k, d) { try { var v = LS.getItem('yg_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function set(k, v) { try { LS.setItem('yg_' + k, JSON.stringify(v)); } catch (e) {} }

  var settings = Object.assign({ quality: 720, sponsorblock: true, region: 'RO', server: 'auto' }, get('settings', {}));
  function saveSettings() { set('settings', settings); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(m) {
    var t = $('#toast'); t.textContent = m; t.hidden = false;
    clearTimeout(t._h); t._h = setTimeout(function () { t.hidden = true; }, 2600);
  }
  function fmtDur(s) {
    s = Math.max(0, Math.floor(s || 0));
    var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0');
  }
  function fmtViews(n) {
    n = Number(n) || 0;
    if (n >= 1e9) return (n / 1e9).toFixed(1).replace('.0', '') + ' mld. vizionări';
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.0', '') + ' mil. vizionări';
    if (n >= 1e3) return Math.round(n / 1e3) + ' K vizionări';
    return n + ' vizionări';
  }
  function thumb(id) { return 'https://i.ytimg.com/vi/' + encodeURIComponent(id) + '/mqdefault.jpg'; }

  /* ---------------- servers (Invidious) ---------------- */
  var FALLBACK = ['https://yt.chocolatemoo53.com'];
  var serverList = get('servers', null);

  function refreshServers() {
    var last = get('servers_t', 0);
    if (serverList && Date.now() - last < 6 * 3600e3) return Promise.resolve(serverList);
    return timeoutFetch('https://api.invidious.io/instances.json?sort_by=health', 10000)
      .then(function (r) { return r.json(); })
      .then(function (list) {
        var found = list.filter(function (x) {
          var i = x[1] || {};
          return i.api === true && i.cors === true && i.type === 'https' && i.uri;
        }).map(function (x) { return x[1].uri.replace(/\/$/, ''); });
        var merged = [];
        (serverList || []).concat(found, FALLBACK).forEach(function (u) { if (merged.indexOf(u) < 0) merged.push(u); });
        serverList = merged; set('servers', merged); set('servers_t', Date.now());
        return merged;
      })
      .catch(function () { serverList = serverList || FALLBACK.slice(); return serverList; });
  }

  function timeoutFetch(url, ms) {
    var ctl = window.AbortController ? new AbortController() : null;
    var h = setTimeout(function () { if (ctl) ctl.abort(); }, ms);
    return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) {
      clearTimeout(h);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r;
    }, function (e) { clearTimeout(h); throw e; });
  }

  // Calls the API, moving to the next server automatically when one fails.
  function api(path) {
    return refreshServers().then(function (list) {
      var order = list.slice();
      if (settings.server !== 'auto') order = [settings.server].concat(order.filter(function (u) { return u !== settings.server; }));
      var i = 0;
      function next() {
        if (i >= order.length) return Promise.reject(new Error('Niciun server nu răspunde acum. Încearcă peste câteva minute.'));
        var base = order[i++];
        return timeoutFetch(base + '/api/v1/' + path, 15000)
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (d && d.error) throw new Error(d.error);
            if (settings.server === 'auto' && order[0] !== base) {
              serverList = [base].concat(serverList.filter(function (u) { return u !== base; }));
              set('servers', serverList);
            }
            return { data: d, base: base };
          })
          .catch(function () { return next(); });
      }
      return next();
    });
  }

  /* ---------------- rendering helpers ---------------- */
  function loading() { view.innerHTML = '<div class="spin"></div>'; }
  function errorBox(e, retry) {
    view.innerHTML = '<div class="empty">' + esc(e && e.message || 'A apărut o problemă.') +
      '<br><br><button class="btn red" id="retry">Încearcă din nou</button></div>';
    $('#retry').onclick = retry;
  }
  function card(v) {
    if (!v || !v.videoId) return '';
    var len = v.lengthSeconds ? '<span class="dur">' + fmtDur(v.lengthSeconds) + '</span>' : '';
    var sub = [v.author, v.viewCount != null ? fmtViews(v.viewCount) : '', v.publishedText || ''].filter(Boolean).map(esc).join(' • ');
    return '<a class="vid" href="#/watch?v=' + encodeURIComponent(v.videoId) + '">' +
      '<div class="thumb"><img loading="lazy" src="' + thumb(v.videoId) + '" alt="">' + len + '</div>' +
      '<div class="meta"><div><div class="t">' + esc(v.title) + '</div><div class="s">' + sub + '</div></div></div></a>';
  }
  function list(videos) {
    var html = (videos || []).filter(function (v) { return v && (v.type === 'video' || !v.type) && v.videoId; }).map(card).join('');
    return html ? '<div class="grid">' + html + '</div>' : '<div class="empty">Nu am găsit nimic.</div>';
  }
  function setTab(name) {
    document.querySelectorAll('.tabs a').forEach(function (a) { a.classList.toggle('on', a.dataset.tab === name); });
  }

  /* ---------------- pages ---------------- */
  function pageHome() {
    setTab('home'); loading();
    var install = '';
    api('trending?region=' + encodeURIComponent(settings.region)).then(function (r) {
      view.innerHTML = install + '<h2>În tendințe</h2>' + list(r.data);
    }).catch(function () {
      return api('popular').then(function (r) { view.innerHTML = install + '<h2>Populare</h2>' + list(r.data); });
    }).catch(function (e) { errorBox(e, pageHome); });
  }

  function pageSearch(q) {
    setTab(''); $('#q').value = q; loading();
    api('search?type=video&q=' + encodeURIComponent(q)).then(function (r) {
      view.innerHTML = '<h2>Rezultate pentru „' + esc(q) + '”</h2>' + list(r.data);
    }).catch(function (e) { errorBox(e, function () { pageSearch(q); }); });
  }

  function subs() { return get('subs', []); }
  function isSub(id) { return subs().some(function (s) { return s.id === id; }); }
  function toggleSub(id, name) {
    var s = subs();
    if (isSub(id)) { s = s.filter(function (x) { return x.id !== id; }); toast('Abonament anulat'); }
    else { s.push({ id: id, name: name }); toast('Te-ai abonat la ' + name); }
    set('subs', s); set('feed_t', 0);
  }

  function pageSubs() {
    setTab('subs');
    var s = subs();
    if (!s.length) {
      view.innerHTML = '<div class="empty">Nu ai încă abonamente.<br>Apasă „Abonează-te” la un clip sau importă-le din contul tău YouTube, din <a href="#/settings" style="color:var(--red)">Setări</a>.</div>';
      return;
    }
    var cached = get('feed', null);
    if (cached && Date.now() - get('feed_t', 0) < 20 * 60e3) { view.innerHTML = '<h2>Abonamente</h2>' + list(cached); return; }
    loading();
    var all = [], done = 0, chans = s.slice(0, 60);
    var queue = chans.slice();
    function worker() {
      var c = queue.shift(); if (!c) return Promise.resolve();
      return api('channels/' + encodeURIComponent(c.id) + '/videos').then(function (r) {
        var vids = (r.data && r.data.videos) || r.data || [];
        all = all.concat(vids.slice(0, 8));
      }).catch(function () {}).then(function () { done++; return worker(); });
    }
    Promise.all([worker(), worker(), worker(), worker()]).then(function () {
      all.sort(function (a, b) { return (b.published || 0) - (a.published || 0); });
      all = all.slice(0, 120);
      set('feed', all); set('feed_t', Date.now());
      view.innerHTML = '<h2>Abonamente</h2>' + list(all);
    });
  }

  function pageHistory() {
    setTab('history');
    var h = get('history', []);
    view.innerHTML = h.length
      ? '<h2>Istoric <button class="btn" id="clearH" style="float:right;font-size:13px;padding:6px 12px">Șterge</button></h2>' + list(h)
      : '<div class="empty">Istoricul e gol.</div>';
    var b = $('#clearH'); if (b) b.onclick = function () { set('history', []); pageHistory(); };
  }

  function pageChannel(id) {
    setTab(''); loading();
    api('channels/' + encodeURIComponent(id)).then(function (r) {
      var c = r.data;
      var av = (c.authorThumbnails || []).slice(-1)[0];
      view.innerHTML = '<div class="chanhead">' + (av ? '<img src="' + esc(av.url.indexOf('//') === 0 ? 'https:' + av.url : av.url) + '" alt="">' : '') +
        '<div style="flex:1"><div class="n">' + esc(c.author) + '</div><div class="s" style="color:var(--mut);font-size:13px">' + (c.subCount ? esc(fmtViews(c.subCount).replace('vizionări', 'abonați')) : '') + '</div></div>' +
        '<button class="btn ' + (isSub(id) ? '' : 'white') + '" id="subBtn">' + (isSub(id) ? 'Abonat' : 'Abonează-te') + '</button></div>' +
        '<div id="cv"><div class="spin"></div></div>';
      $('#subBtn').onclick = function () { toggleSub(id, c.author); pageChannel(id); };
      return api('channels/' + encodeURIComponent(id) + '/videos').then(function (r2) {
        $('#cv').innerHTML = list((r2.data && r2.data.videos) || r2.data);
      });
    }).catch(function (e) { errorBox(e, function () { pageChannel(id); }); });
  }

  /* ---------------- settings ---------------- */
  function pageSettings() {
    setTab('settings');
    var servers = (serverList || FALLBACK);
    view.innerHTML = '<div class="set"><h2 style="margin-left:0">Setări</h2>' +
      '<div class="row"><div class="l">Calitate video<small>Mai mică = merge mai bine pe date mobile</small></div><select id="sq">' +
      [360, 480, 720, 1080].map(function (q) { return '<option value="' + q + '"' + (settings.quality == q ? ' selected' : '') + '>' + q + 'p</option>'; }).join('') + '</select></div>' +
      '<div class="row"><div class="l">Sari peste reclamele din clip<small>Porțiunile în care youtuberul face reclamă</small></div><label class="sw"><input type="checkbox" id="ssb"' + (settings.sponsorblock ? ' checked' : '') + '><span></span></label></div>' +
      '<div class="row"><div class="l">Țara pentru „În tendințe”</div><select id="sr">' +
      ['RO', 'MD', 'US', 'GB', 'DE', 'IT', 'ES', 'FR'].map(function (c) { return '<option' + (settings.region === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></div>' +
      '<div class="row"><div class="l">Server<small>„Automat” trece singur pe altul dacă unul cade</small></div><select id="ss"><option value="auto">Automat</option>' +
      servers.map(function (u) { return '<option value="' + esc(u) + '"' + (settings.server === u ? ' selected' : '') + '>' + esc(u.replace('https://', '')) + '</option>'; }).join('') + '</select></div>' +
      '<div class="row"><div class="l">Importă abonamentele din YouTube<small>Fișierul „subscriptions.csv” din Google Takeout</small></div><label class="btn">Alege<input type="file" id="imp" accept=".csv,.json,text/csv" hidden></label></div>' +
      '<div class="row"><div class="l">Salvează abonamentele<small>Ca să le muți pe alt telefon</small></div><button class="btn" id="exp">Salvează</button></div>' +
      '<div class="row"><div class="l">Abonamente<small>' + subs().length + ' canale</small></div></div>' +
      '<h2 style="margin:24px 0 0">Susține YouGo</h2>' +
      '<div class="row"><div class="l">Buy Me A Coffee<small>❤️ Dacă îți place YouGo, ne poți cinsti cu o cafea</small></div><a class="btn red" href="https://whop.com/sitis/yougo-coffee/" target="_blank" rel="noopener">Deschide</a></div>' +
      '<h2 style="margin:24px 0 0">Linkuri</h2>' +
      '<div class="row"><div class="l">GitHub<small>github.com/sitishub/yougo</small></div><a class="btn" href="https://github.com/sitishub/yougo" target="_blank" rel="noopener">Deschide</a></div>' +
      '<div class="row"><div class="l">Website SITIS<small>sitis.ro/yougo</small></div><a class="btn" href="https://sitis.ro/yougo" target="_blank" rel="noopener">Deschide</a></div>' +
      '<h2 style="margin:24px 0 0">Jurnal redare</h2>' +
      '<pre style="white-space:pre-wrap;font-size:11px;line-height:1.5;opacity:.75;margin:8px 0 0">' + esc(PLOG.slice(0, 25).join('\n') || '—') + '</pre>' +
      '<p class="empty" style="padding:20px 0">YouGo 1.27 • fără reclame<br>Creat de Paul Gog și echipa SITIS cu ❤️</p></div>';
    $('#sq').onchange = function () { settings.quality = +this.value; saveSettings(); };
    $('#ssb').onchange = function () { settings.sponsorblock = this.checked; saveSettings(); };
    $('#sr').onchange = function () { settings.region = this.value; saveSettings(); };
    $('#ss').onchange = function () { settings.server = this.value; saveSettings(); };
    $('#imp').onchange = function () { importSubs(this.files[0]); };
    $('#exp').onclick = exportSubs;
  }

  function importSubs(file) {
    if (!file) return;
    var rd = new FileReader();
    rd.onload = function () {
      var txt = String(rd.result || ''), found = [];
      try {
        if (/^\s*[\[{]/.test(txt)) {
          var j = JSON.parse(txt);
          (Array.isArray(j) ? j : (j.subscriptions || [])).forEach(function (x) {
            var id = x.id || x.channelId || (x.snippet && x.snippet.resourceId && x.snippet.resourceId.channelId);
            var nm = x.name || x.author || (x.snippet && x.snippet.title) || id;
            if (id) found.push({ id: id, name: nm });
          });
        } else {
          txt.split(/\r?\n/).forEach(function (line) {
            var m = line.match(/(UC[\w-]{22})\s*,\s*[^,]*,\s*(.+)$/) || line.match(/(UC[\w-]{22})/);
            if (m) found.push({ id: m[1], name: (m[2] || m[1]).replace(/^"|"$/g, '').trim() });
          });
        }
      } catch (e) {}
      if (!found.length) { toast('Nu am găsit canale în fișier'); return; }
      var s = subs(), n = 0;
      found.forEach(function (f) { if (!s.some(function (x) { return x.id === f.id; })) { s.push(f); n++; } });
      set('subs', s); set('feed_t', 0);
      toast('Am adăugat ' + n + ' canale'); pageSettings();
    };
    rd.readAsText(file);
  }
  function exportSubs() {
    var blob = new Blob([JSON.stringify(subs(), null, 1)], { type: 'application/json' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'yougo-abonamente.json';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /* ---------------- player ---------------- */
  var P = null; // current player state

  /* One video element for the whole visit: when one clip ends and the next starts on its own, iPhone lets it
     play without a new tap only if it is the same element the person already started once. */
  var VID = null;
  function videoEl(poster) {
    if (!VID) {
      VID = document.createElement('video');
      VID.id = 'pv'; VID.controls = true; VID.preload = 'auto';
      VID.setAttribute('playsinline', ''); VID.setAttribute('webkit-playsinline', '');
      VID.addEventListener('playing', function () { VID._started = true; });
    }
    VID.poster = poster;
    return VID;
  }

  function destroyPlayer() {
    if (!P) return;
    try { clearInterval(P.sync); clearInterval(P.longRetry); clearTimeout(P.watch); if (P.mse) P.mse.dead = true; if (P.ctl) P.ctl.abort(); } catch (e) {}
    try { P.v.pause(); P.v.removeAttribute('src'); P.v.load(); } catch (e) {}
    try { if (P.a && !P.carried) { P.a.pause(); P.a.removeAttribute('src'); P.a.load(); } } catch (e) {}
    P = null;
  }

  function pickFormats(d, muxedOnly) {
    var q = settings.quality || 720;
    var muxed = (d.formatStreams || []).filter(function (f) { return /mp4/.test(f.type || ''); })
      .sort(function (a, b) { return parseInt(b.qualityLabel || b.resolution || 0) - parseInt(a.qualityLabel || a.resolution || 0); });
    var vids = (d.adaptiveFormats || []).filter(function (f) { return /^video\/mp4/.test(f.type || '') && /avc1/.test(f.type || ''); })
      .map(function (f) { f._h = parseInt(f.qualityLabel || f.resolution || '0'); return f; })
      .sort(function (a, b) { return b._h - a._h; });
    var auds = (d.adaptiveFormats || []).filter(function (f) { return /^audio\/mp4/.test(f.type || ''); })
      .sort(function (a, b) { return (parseInt(b.bitrate) || 0) - (parseInt(a.bitrate) || 0); });
    var v = vids.filter(function (f) { return f._h <= q; })[0] || vids[vids.length - 1];
    var a = auds.filter(function (f) { return String(f.itag) === '140'; })[0] || auds[0];
    if (muxedOnly) return muxed.length ? { video: muxed[0].url, audio: null, label: muxed[0].qualityLabel } : null;
    if (v && a) return { video: v.url, audio: a.url, label: v.qualityLabel, vf: v, af: a };
    if (muxed.length) return { video: muxed[0].url, audio: null, label: muxed[0].qualityLabel };
    return null;
  }

  function absolutize(u, base) {
    if (!u) return u;
    if (u.indexOf('//') === 0) return 'https:' + u;
    if (u.charAt(0) === '/') return base + u;
    return u;
  }

  /* Playback tries three ways, each one only if the previous did not load in time:
     0 = direct link (separate picture + sound), 1 = the same through the server,
     2 = one file with picture and sound together through the server (what iPhone plays most reliably). */
  function pageWatch(id, stage) {
    stage = stage || 0;
    // iPhone downloads the pieces itself, and only the server's own links allow that from a web page
    if (stage === 0 && onePlayer()) stage = 1;
    var viaProxy = stage === 1 || stage === 2;
    setTab(''); destroyPlayer(); hideMini(); loading();
    var path = 'videos/' + encodeURIComponent(id) + (viaProxy ? '?local=true' : '');
    var pre = ahead[path]; delete ahead[path];
    var main = pre && Date.now() - pre.t < 10 * 60e3 ? Promise.resolve(pre.r) : api(path);
    // Android: the picture comes straight from YouTube (quick, as before); only the sound goes through the stream
    var direct = !isIOS() && onePlayer() && stage === 1 ? api('videos/' + encodeURIComponent(id)).catch(function () { return null; }) : Promise.resolve(null);
    Promise.all([main, direct]).then(function (rs) {
      var r = rs[0], rd = rs[1];
      var d = r.data, base = r.base;
      var fd = rd && pickFormats(rd.data), dv = fd && fd.vf && !isLocked(fd) ? absolutize(fd.video, rd.base) : null;
      var f = pickFormats(d, stage === 2) || (stage === 2 ? pickFormats(d) : null);
      var locked = stage !== 3 && isLocked(f);
      // Android: a clip the server locks for the stream still plays from its direct link in the plain player
      if (locked) { plog('blocat pe flux, merge direct: ' + id); pageWatch(id, 3); return; }
      if (locked) {
        f = null; plog('blocat de server: ' + id);
        // started by itself: go on with the next clip that works
        if (autoChain) { autoChain = false; findNext(d).then(function (x) { if (location.hash.indexOf(id) >= 0) { autoChain = true; location.hash = '#/watch?v=' + x.id; } }); }
      }
      addHistory(d); PLAYED.push(id); PLAYED = PLAYED.slice(-20);
      view.innerHTML = '<div class="player"><div id="pvslot"></div>' +
        (f ? '' : '<div class="msg">' + (locked ? 'Clipul ăsta nu poate fi redat în YouGo: serverul îl dă doar după o verificare pe care aplicația n-o poate trece.' : 'Clipul nu poate fi redat acum (poate fi cu restricție de vârstă sau live).') + '</div>') + '</div>' +
        infoHtml(d, f) + '<h2>Următoarele</h2><div class="rel">' + (d.recommendedVideos || []).map(card).join('') + '</div>';
      $('#pvslot').replaceWith(videoEl('https://i.ytimg.com/vi/' + encodeURIComponent(id) + '/hqdefault.jpg'));
      bindInfo(id, d);
      if (f && f.vf && useMse(d) && stage !== 3) startMse(id, d, f, base, stage, dv);
      else if (f) startPlayer(id, d, absolutize(f.video, base), absolutize(f.audio, base), stage);
      window.scrollTo(0, 0);
    }).catch(function (e) { errorBox(e, function () { pageWatch(id); }); });
  }
  function infoHtml(d, f) {
    return '<div class="info"><h1>' + esc(d.title) + '</h1><div class="s">' + esc(fmtViews(d.viewCount)) + ' • ' + esc(d.publishedText || '') + '</div>' +
        '<div class="chan"><a class="n" href="#/channel?id=' + encodeURIComponent(d.authorId) + '">' + esc(d.author) + '</a>' +
        '<button class="btn ' + (isSub(d.authorId) ? '' : 'white') + '" id="subBtn">' + (isSub(d.authorId) ? 'Abonat' : 'Abonează-te') + '</button></div>' +
        '<div class="opts"><button class="btn" id="shareBtn">Distribuie</button><span class="btn" style="cursor:default">' + esc(f && f.label || '') + '</span></div>' +
        (d.description ? '<div class="desc" id="desc">' + esc(d.description) + '</div>' : '') + '</div>';
  }
  function bindInfo(id, d) {
      $('#subBtn').onclick = function () {
        toggleSub(d.authorId, d.author);
        var on = isSub(d.authorId); this.textContent = on ? 'Abonat' : 'Abonează-te'; this.className = 'btn ' + (on ? '' : 'white');
      };
      $('#shareBtn').onclick = function () {
        var u = 'https://youtu.be/' + id;
        if (navigator.share) navigator.share({ title: d.title, url: u }).catch(function () {});
        else if (navigator.clipboard) navigator.clipboard.writeText(u).then(function () { toast('Link copiat'); });
      };
      var de = $('#desc'); if (de) de.onclick = function () { de.classList.toggle('open'); };
  }
  // the player goes on with the next clip: only the title, channel and list under it change
  function showInfo(id, d) {
    var inf = $('.info'), rel = $('.rel');
    if (!inf || !rel) return;
    var t = document.createElement('div'); t.innerHTML = infoHtml(d, null);
    inf.replaceWith(t.firstChild);
    rel.innerHTML = (d.recommendedVideos || []).map(card).join('');
    bindInfo(id, d);
  }

  function startPlayer(id, d, vUrl, aUrl, stage) {
    var v = $('#pv');
    // one sound element for the whole visit; when a clip ended it already went on with this clip's sound
    var a = aUrl ? (AUD || (AUD = new Audio())) : null;
    var handed = !!(a && carry && carry.id === id && carry.url === aUrl);
    carry = null;
    plog('pornește ' + id + ' (calea ' + stage + (handed ? ', sunetul merge deja' : '') + ')');
    P = { id: id, d: d, v: v, a: a, segs: [], done: {}, hidden: false, ctl: new AbortController() };
    var me = P;
    var on = function (t, fn) { v.addEventListener(t, fn, { signal: me.ctl.signal }); };
    me.auto = autoChain; autoChain = false;
    on('playing', function () { clearTimeout(me.watch); if (stage === 3) retry3[id] = 0; }); // it really plays: the 'stuck' check is over
    v.src = vUrl;
    try { v.load(); } catch (e) {} // iPhone ignores preload; this makes it fetch the start of the clip now
    if (a) {
      // iPhone only lets a sound start from a tap: the first tap anywhere unlocks it
      var unlock = function () {
        document.removeEventListener('touchend', unlock, true);
        document.removeEventListener('click', unlock, true);
        if (P !== me || !a.paused) return;
        a.play().then(function () { if (v.paused) a.pause(); }).catch(function () {});
      };
      // (Android has its own play button for that: this would start and stop the sound under it)
      if (isIOS()) {
        document.addEventListener('touchend', unlock, true);
        document.addEventListener('click', unlock, true);
      }
      v.muted = true;
      if (!handed) { try { a.load(); } catch (e) {} a.src = aUrl; a.preload = 'auto'; }
      // keep the sound locked to the picture; with the screen off the sound leads and the picture follows later.
      // Android: the sound always leads and is never stopped or moved for the picture (that made it choppy);
      // the picture catches up by speed (see below).
      var lead = !isIOS();
      var near = function () { return Math.abs(a.currentTime - v.currentTime) < 1; };
      on('play', function () {
        if (P && P.a === a) {
          if (!document.hidden && !(lead && near())) a.currentTime = v.currentTime;
          // Android: the phone wants a tap for the sound: the picture waits with it, the play button shows
          a.play().catch(function (e) { if (e && e.name === 'NotAllowedError' && lead && P === me && a.paused && !me.waitTap) { me.waitTap = true; v.pause(); if (me.pb) me.pb.wait(); plog('Android a cerut atingere: apasă pornire'); } });
        }
      });
      on('pause', function () { if (P && P.a === a && !document.hidden && (!lead || touchedNow())) a.pause(); });
      on('seeking', function () { if (P && P.a === a && !(lead && near())) a.currentTime = v.currentTime; });
      on('waiting', function () { if (P && P.a === a && !document.hidden && !lead) a.pause(); });
      on('playing', function () { if (P && P.a === a) { if (!document.hidden && !lead) a.currentTime = v.currentTime; a.play().catch(function () {}); } });
      on('ratechange', function () { if (!lead) a.playbackRate = v.playbackRate; });
      on('volumechange', function () { if (!v.muted) { a.volume = v.volume; v.muted = true; } });
      on('ended', function () { a.pause(); });
      P.sync = setInterval(function () {
        if (!P || P.a !== a) return;
        if (document.hidden) return; // in background only the sound keeps going
        if (lead) {
          if (!v.paused && !a.paused) {
            var drift = a.currentTime - v.currentTime;
            if (Math.abs(drift) > 3) { v.playbackRate = 1; v.currentTime = a.currentTime; }
            else v.playbackRate = Math.abs(drift) < 0.1 ? 1 : Math.max(0.8, Math.min(1.5, 1 + drift * 0.5));
          }
        } else if (!v.paused && Math.abs(a.currentTime - v.currentTime) > 0.35) a.currentTime = v.currentTime;
        sbTick(v);
      }, 500);
    } else {
      P.sync = setInterval(function () { sbTick(v); }, 500);
    }
    on('timeupdate', function () { sbTick(v); });
    var failed = function () {
      if (P !== me || P.failed) return;
      P.failed = true;
      clearTimeout(me.watch);
      // this way did not work: move to the next one
      plog('calea ' + stage + ' n-a mers');
      if (stage < 2) { autoChain = me.auto; pageWatch(id, stage + 1); return; }
      // direct link of a clip the server locks for the stream: that server sometimes does not answer (503),
      // so it is tried again twice with fresh links, then the chain goes on / a clear message is shown
      if (stage === 3) {
        retry3[id] = (retry3[id] || 0) + 1;
        if (retry3[id] <= 2) { plog('linkul direct n-a mers, încerc din nou'); setTimeout(function () { if (P === me) { autoChain = me.auto; pageWatch(id, 3); } }, 2500 * retry3[id]); return; }
        retry3[id] = 0;
        var bx = document.createElement('div'); bx.className = 'msg';
        bx.innerHTML = 'Serverul nu dă clipul ăsta acum. Încearcă peste câteva minute.<br><br><button class="btn red">Încearcă din nou</button>';
        bx.querySelector('button').onclick = function () { pageWatch(id); };
        v.parentNode.appendChild(bx);
        skipIfAuto(me);
        return;
      }
      var box = document.createElement('div'); box.className = 'msg';
      var code = 'cod ' + stage + '-' + (v.error ? v.error.code : 0) + (a && a.error ? a.error.code : 0) + '-' + v.readyState + v.networkState;
      box.innerHTML = 'Clipul nu s-a putut încărca de pe acest server.<br><br><button class="btn red">Încearcă alt server</button><br><small style="opacity:.5">' + code + '</small>';
      box.querySelector('button').onclick = function () {
        if (serverList && serverList.length > 1) { serverList.push(serverList.shift()); set('servers', serverList); }
        pageWatch(id);
      };
      v.parentNode.appendChild(box);
      skipIfAuto(me);
    };
    on('error', failed);
    if (a) a.addEventListener('error', failed, { signal: me.ctl.signal });
    // a link that neither fails nor loads counts as failed after 12 seconds.
    // iPhone loads nothing before a tap, so there the clock starts only when the person presses play.
    // With the screen off only the sound matters: the phone does not load the picture then.
    var ready = function () {
      if (document.hidden && a) return a.readyState >= 1;
      return v.readyState >= (isIOS() ? 2 : 1) && (!a || a.readyState >= 1);
    };
    var armWatch = function () {
      clearTimeout(me.watch);
      me.watch = setTimeout(function () { if (P === me && !ready()) failed(); }, 12000);
    };
    if (!isIOS()) armWatch();
    // lock screen / control center
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: d.title, artist: d.author,
          artwork: [{ src: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg', sizes: '480x360', type: 'image/jpeg' }]
        });
        var media = a || v;
        navigator.mediaSession.setActionHandler('play', function () { me.userPaused = false; if (document.hidden && a) a.play(); else v.play(); });
        navigator.mediaSession.setActionHandler('pause', function () { me.userPaused = true; v.pause(); if (a) a.pause(); });
        navigator.mediaSession.setActionHandler('seekbackward', function () { v.currentTime = Math.max(0, v.currentTime - 10); if (a) a.currentTime = media.currentTime - 10; });
        navigator.mediaSession.setActionHandler('seekforward', function () { v.currentTime += 10; if (a) a.currentTime = v.currentTime; });
      } catch (e) {}
    }
    loadSegments(id);
    {
      if (isIOS()) { on('play', armWatch); iosAutoPlay(v); }
      else v.play().catch(function () {});
      // screen off: the picture does not start, so the sound starts by itself
      if (a && document.hidden && !handed) {
        a.currentTime = 0;
        a.play().then(function () { plog('sunetul a pornit'); }, function (e) { plog('sunetul refuzat: ' + (e && e.name)); });
      }
    }
    // a pause the person did not ask for: start again
    var isOff = function () {
      if (v.ended || (a && a.ended)) return false;
      return a ? (document.hidden ? a.paused : v.paused || a.paused) : v.paused;
    };
    var onPause = function () {
      if (P !== me || me.userPaused || me.waitTap || v.ended || (a && a.ended)) return;
      if (touchedNow()) { me.userPaused = true; return; } // the person paused it
      retryPlay(me, isOff, function () { if (a && document.hidden) a.play().catch(function () {}); else v.play().catch(function () {}); });
    };
    on('play', function () { me.userPaused = false; });
    on('pause', onPause);
    [v, a].forEach(function (m) {
      if (!m) return;
      ['playing', 'pause'].forEach(function (t) {
        m.addEventListener(t, function () { if (P === me && (m === a || !document.hidden)) nowPlaying(id, d, a || v, 0); }, { signal: me.ctl.signal });
      });
    });
    if (a) a.addEventListener('pause', onPause, { signal: me.ctl.signal });
    if (a) watchStops(a, me, 'sunet');
    if (a && !isIOS()) me.pb = pauseButton(me, a, v);
    autoNext(me, d);
  }
  // iPhone: the clip starts by itself. If the phone refuses sound without a tap, it starts silent
  // and the sound comes on with the first touch anywhere in the app.
  function iosAutoPlay(v) {
    v.play().catch(function (e) {
      plog('iPhone a cerut atingere: pornește fără sunet');
      v.muted = true;
      v.play().catch(function () { plog('iPhone nu l-a lăsat să pornească singur: așteaptă butonul'); });
      var un = function () {
        document.removeEventListener('touchend', un, true); document.removeEventListener('click', un, true);
        v.muted = false; if (v.paused) v.play().catch(function () {});
      };
      document.addEventListener('touchend', un, true); document.addEventListener('click', un, true);
    });
  }
  /* What the phone shows on the lock screen and in the notification bar. It is told again each time a clip
     starts playing (also the second, third... clip in the same player), with that clip's own length and second,
     so the phone keeps showing that something plays. off = where this clip begins inside the player (iPhone joins). */
  function nowPlaying(id, d, media, off) {
    if (!('mediaSession' in navigator) || !d) return;
    var ms = navigator.mediaSession;
    try {
      if (!ms.metadata || ms.metadata.title !== d.title) {
        ms.metadata = new MediaMetadata({
          title: d.title || '', artist: d.author || '',
          artwork: [{ src: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg', sizes: '480x360', type: 'image/jpeg' }]
        });
      }
      ms.playbackState = media && media.paused ? 'paused' : 'playing';
    } catch (e) {}
    try {
      var len = Number(d.lengthSeconds) || 0, pos = media ? media.currentTime - (off || 0) : 0;
      if (len > 0 && ms.setPositionState) ms.setPositionState({ duration: len, playbackRate: (media && media.playbackRate) || 1, position: Math.max(0, Math.min(len, pos)) });
    } catch (e) {}
  }
  /* Android: Chrome hides the pause button on a picture without sound (the sound plays from its own element),
     so the app shows its own: a tap on the picture shows it for 3 seconds, while paused it stays. */
  var PLAY_SVG = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
  var PAUSE_SVG = '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>';
  function pauseButton(me, c, v) {
    var box = v.parentNode;
    if (!box || isIOS()) return;
    var b = document.createElement('button');
    b.className = 'pp'; b.hidden = true; b.setAttribute('aria-label', 'Pauză / pornire');
    var hideT = 0;
    var draw = function () { b.innerHTML = c.paused ? PLAY_SVG : PAUSE_SVG; };
    var show = function () {
      draw(); b.hidden = false; clearTimeout(hideT);
      hideT = setTimeout(function () { if (!c.paused) b.hidden = true; }, 3000);
    };
    b.onclick = function (e) {
      e.stopPropagation(); lastTouch = Date.now();
      if (c.paused) { me.userPaused = false; me.waitTap = false; c.play().catch(function () {}); v.play().catch(function () {}); }
      else { me.userPaused = true; c.pause(); v.pause(); }
      show();
    };
    // the phone's own controls take the click on the picture, so the touch itself is listened to
    ['pointerup', 'click'].forEach(function (t) {
      box.addEventListener(t, function (e) { if (e.target !== b && !b.contains(e.target) && P === me) show(); }, { signal: me.ctl.signal, capture: true });
    });
    c.addEventListener('play', function () { draw(); }, { signal: me.ctl.signal });
    c.addEventListener('pause', function () { if (P === me) { draw(); b.hidden = false; clearTimeout(hideT); } }, { signal: me.ctl.signal });
    me.ctl.signal.addEventListener('abort', function () { b.remove(); });
    box.appendChild(b);
    return { wait: function () { draw(); b.hidden = false; clearTimeout(hideT); } };
  }
  var retry3 = {}; // tries of a direct link per clip
  var AUD = null, carry = null; // carry: the next clip whose sound the element already plays
  // a short record of what happened while playing, shown in Settings (to find out what a phone does with the screen off)
  var PLOG = get('plog', []);
  function plog(t) {
    var n = new Date();
    PLOG.unshift(('0' + n.getHours()).slice(-2) + ':' + ('0' + n.getMinutes()).slice(-2) + ':' + ('0' + n.getSeconds()).slice(-2) + (document.hidden ? ' · ecran stins · ' : ' · ') + t);
    PLOG = PLOG.slice(0, 40); set('plog', PLOG);
  }
  var lastVis = 0;
  document.addEventListener('visibilitychange', function () { lastVis = Date.now(); plog(document.hidden ? 'ecranul s-a stins' : 'ecranul s-a aprins'); });
  // A pause the person did not ask for (a notification sound, a short system sound) is undone:
  // the person's own pauses come from a touch in the app or from the lock screen / notification controls.
  var lastTouch = 0;
  ['pointerdown', 'touchstart', 'keydown'].forEach(function (t) {
    document.addEventListener(t, function () { lastTouch = Date.now(); }, true);
  });
  function touchedNow() { return Date.now() - lastTouch < 1500; }
  // headphones taken off / Bluetooth turned off: that pause stays (otherwise the music would come out of the speaker)
  var lastDevice = 0;
  try { navigator.mediaDevices.addEventListener('devicechange', function () { lastDevice = Date.now(); }); } catch (e) {}
  // the phone also reports a change of sound device when the screen turns off or on: that one does not count
  function deviceChanged() { return Date.now() - lastDevice < 5000 && Math.abs(lastDevice - lastVis) > 3000; }
  function retryPlay(me, isOff, play) {
    if (deviceChanged()) { me.userPaused = true; plog('căștile s-au schimbat: rămâne pe pauză'); return; }
    [700, 1500, 3000, 5000, 8000, 12000].forEach(function (ms) {
      setTimeout(function () {
        if (P !== me || me.userPaused || touchedNow() || !isOff()) return;
        if (deviceChanged()) { me.userPaused = true; return; }
        play();
      }, ms);
    });
    // a longer stop, like a phone call: keep trying quietly every 3 s, so it goes on from the same second
    // once the call is over (for up to 2 hours)
    if (me.longRetry) return;
    var until = Date.now() + 2 * 3600e3;
    me.longRetry = setInterval(function () {
      var stop = P !== me || me.userPaused || Date.now() > until || deviceChanged();
      if (stop || !isOff()) { if (!stop && me.longRetried) plog('a pornit din nou după o pauză lungă'); clearInterval(me.longRetry); me.longRetry = null; me.longRetried = false; return; }
      if (touchedNow()) return;
      me.longRetried = true;
      play();
    }, 3000);
  }

  /* ---------------- next clip ----------------
     When a clip ends, the first clip under "Următoarele" starts by itself. Its details are fetched
     ~40 s before the end, so the switch is quick even with the screen locked. */
  var ahead = {};
  var PLAYED = []; // clips played since the app was opened, so the chain does not go round in a circle
  // notes in the playback record why the sound stopped, when the screen is off
  function watchStops(m, me, what) {
    ['waiting', 'stalled', 'pause', 'error', 'emptied'].forEach(function (t) {
      m.addEventListener(t, function () {
        if (P === me && document.hidden) plog(what + ': ' + t + ' la ' + Math.round(m.currentTime) + 's' + (m.error ? ' (eroare ' + m.error.code + ')' : '') + ' încărcat ' + m.readyState);
      }, { signal: me.ctl.signal });
    });
  }
  // Some clips come from the server only behind an anti-robot check page (its 'sabr' links): a phone app cannot
  // pass it, so such a clip cannot be played and is left out of the chain
  function isLocked(f) {
    return !!f && [f.video, f.audio].some(function (u) { return u && /sabr/.test(u); });
  }
  // the next clip that can really be played: tries the clips under "Următoarele" in order (at most 5)
  function findNext(d) {
    if (d._find) return d._find;
    var seen = {}; PLAYED.forEach(function (x) { seen[x] = 1; });
    var list = (d.recommendedVideos || []).filter(function (x) { return x.videoId && !x.liveNow && x.lengthSeconds > 0; });
    var order = list.filter(function (x) { return !seen[x.videoId]; }).concat(list.filter(function (x) { return seen[x.videoId]; })).slice(0, 5);
    var i = 0;
    function tryOne() {
      if (i >= order.length) return Promise.reject(new Error('niciun clip următor nu merge'));
      var id = order[i++].videoId, path = 'videos/' + encodeURIComponent(id) + (onePlayer() ? '?local=true' : '');
      var pre = ahead[path];
      return (pre && Date.now() - pre.t < 10 * 60e3 ? Promise.resolve(pre.r) : api(path)).then(function (r) {
        ahead[path] = { r: r, t: Date.now() };
        if (isLocked(pickFormats(r.data))) { plog('sărit (blocat de server): ' + id); return tryOne(); }
        return { id: id, r: r };
      }, function () { return tryOne(); });
    }
    d._find = tryOne();
    d._find.catch(function () { d._find = null; });
    return d._find;
  }
  function nextOf(d) {
    var seen = {}; PLAYED.forEach(function (x) { seen[x] = 1; });
    var list = (d.recommendedVideos || []).filter(function (x) { return x.videoId && !x.liveNow && x.lengthSeconds > 0; });
    return (list.filter(function (x) { return !seen[x.videoId]; })[0] || list[0] || {}).videoId;
  }
  function autoNext(me, d) {
    var v = me.v, next = nextOf(d), asked = false;
    if (!next) return;
    // with the screen off on Android the picture stands still and only the sound plays,
    // so the end of the clip is watched on whichever of the two is moving
    var els = me.a ? (me.mse ? [me.a] : [v, me.a]) : [v];
    els.forEach(function (m) {
      m.addEventListener('timeupdate', function () {
        if (asked || P !== me || !m.duration || m.duration - m.currentTime > 40) return;
        asked = true;
        findNext(d).then(function (x) {
          var r = x.r; next = x.id; me.next = next;
          // Android: the next clip's sound link is kept, so at the end the same element switches to it at once
          var f2 = me.a && !me.mse && pickFormats(r.data);
          if (f2 && f2.audio) { me.prep = { id: next, url: absolutize(f2.audio, r.base) }; plog('următorul e pregătit'); }
        }).catch(function (e) { plog('următorul n-a venit: ' + (e && e.message)); });
      }, { signal: me.ctl.signal });
      m.addEventListener('ended', function () {
        if (P === me && !me.wentNext) {
          me.wentNext = true; autoChain = true;
          plog('s-a terminat ' + me.id);
          var h = me.prep;
          if (h && h.id === me.next) {
            // same element, new clip, right away: the sound never stops, so the phone keeps the app awake
            carry = h; me.carried = true;
            var nd = (d.recommendedVideos || []).filter(function (x) { return x.videoId === h.id; })[0];
            if (nd) nowPlaying(h.id, { title: nd.title, author: nd.author, lengthSeconds: nd.lengthSeconds }, null, 0);
            me.a.src = h.url;
            me.a.play().then(function () { plog('următorul cântă'); }, function (e) { plog('următorul refuzat: ' + (e && e.name)); });
          }
          location.hash = '#/watch?v=' + me.next;
        }
      }, { signal: me.ctl.signal });
    });
    me.next = next;
  }
  // a clip started by itself that cannot be played is skipped, so the chain does not stop
  var autoChain = false;
  function skipIfAuto(me) {
    if (!me.auto) return;
    setTimeout(function () { if (P === me && me.next) { autoChain = true; location.hash = '#/watch?v=' + me.next; } }, 2000);
  }

  /* ---------------- iPhone player ----------------
     iPhone refuses YouTube's files when they are given straight to the player (the server does not say how big
     the file is), so here the app downloads the clip itself, piece by piece, picture and sound separately,
     and hands the pieces to the player (MediaSource, the same way YouTube's own site plays). */
  var MSE = window.ManagedMediaSource || window.MediaSource;
  // Phones (iPhone and Android) play through one continuous stream: the next clip is joined to it, so with the
  // screen off the phone never has to start a new sound (Android lets nothing new be heard with the screen off)
  function onePlayer() { return !!MSE && (isIOS() || /Android/i.test(navigator.userAgent)); }
  function useMse(d) { return onePlayer() && !d.liveNow; }

  function parseSidx(buf, indexStart) {
    var dv = new DataView(buf), o = 0;
    while (o + 8 <= dv.byteLength) {
      var size = dv.getUint32(o), type = String.fromCharCode(dv.getUint8(o + 4), dv.getUint8(o + 5), dv.getUint8(o + 6), dv.getUint8(o + 7));
      if (type === 'sidx') {
        var ver = dv.getUint8(o + 8), p = o + 12 + 4, scale = dv.getUint32(p); p += 4;
        var t, first;
        if (ver === 0) { t = dv.getUint32(p); first = dv.getUint32(p + 4); p += 8; }
        else { t = dv.getUint32(p) * 4294967296 + dv.getUint32(p + 4); first = dv.getUint32(p + 8) * 4294967296 + dv.getUint32(p + 12); p += 16; }
        var count = dv.getUint16(p + 2); p += 4;
        var off = indexStart + size + first, segs = [];
        for (var i = 0; i < count; i++) {
          var rsize = dv.getUint32(p) & 0x7fffffff, dur = dv.getUint32(p + 4); p += 12;
          segs.push({ a: off, b: off + rsize - 1, t0: t / scale, t1: (t + dur) / scale });
          off += rsize; t += dur;
        }
        return segs;
      }
      if (size < 8) break;
      o += size;
    }
    return null;
  }

  function startMse(id, d, f, base, stage, dv) {
    var v = $('#pv');
    // Android lets only a sound element play with the screen off (a picture element is paused by the phone),
    // so there the sound has its own element with its own stream and the picture follows it on screen.
    // iPhone: one element for both, as before.
    var ae = isIOS() ? null : (AUD || (AUD = new Audio()));
    var c = ae || v; // the element that is heard: it leads the time
    P = { id: id, d: d, v: v, a: ae, segs: [], done: {}, hidden: false, mse: { dead: false }, ctl: new AbortController() };
    var me = P, st = me.mse;
    var on = function (t, fn) { v.addEventListener(t, fn, { signal: me.ctl.signal }); };
    var onC = function (t, fn) { c.addEventListener(t, fn, { signal: me.ctl.signal }); };
    me.auto = autoChain; autoChain = false;
    carry = null;
    plog('pornește ' + id + ' (flux, calea ' + stage + ')');
    onC('playing', function () { clearTimeout(me.watch); }); // it really plays: the 'stuck' check is over
    // Android with a direct picture link: the picture is a plain link, only the sound is a stream
    var vStream = !(ae && dv);
    var vOff = 0, vId = id; // the clip the picture shows and where it begins in the sound's time
    var ms = vStream ? new MSE() : null, msA = ae ? new MSE() : null;
    v.disableRemotePlayback = true; // required by iPhone for this kind of player
    v.src = vStream ? URL.createObjectURL(ms) : dv;
    me.vOff = 0;
    if (ae) { v.muted = true; try { ae.pause(); } catch (e) {} ae.src = URL.createObjectURL(msA); }

    var failed = function (why) {
      if (P !== me || me.failed) return;
      me.failed = true; st.dead = true; clearTimeout(me.watch);
      plog('calea ' + stage + ' n-a mers: ' + (why || ''));
      if (ae) { plog('trec pe linkul direct'); autoChain = me.auto; pageWatch(id, 3); return; }
      if (stage < 1) { autoChain = me.auto; pageWatch(id, stage + 1); return; }
      var box = document.createElement('div'); box.className = 'msg';
      box.innerHTML = 'Clipul nu s-a putut încărca de pe acest server.<br><br><button class="btn red">Încearcă alt server</button><br><small style="opacity:.5">cod m' + stage + '-' + esc(why || '') + '</small>';
      box.querySelector('button').onclick = function () {
        if (serverList && serverList.length > 1) { serverList.push(serverList.shift()); set('servers', serverList); }
        pageWatch(id);
      };
      v.parentNode.appendChild(box);
      skipIfAuto(me);
    };

    function get(url, a, b, tries) {
      tries = tries || 0;
      return fetch(url + (url.indexOf('?') < 0 ? '?' : '&') + 'range=' + a + '-' + b).then(function (r) {
        if (!r.ok) throw new Error('h' + r.status);
        return r.arrayBuffer();
      }).catch(function (e) {
        if (st.dead) throw e;
        if (tries < (ae && document.hidden ? 5 : 2)) return new Promise(function (ok) { setTimeout(ok, 800 * (ae ? tries + 1 : 1)); }).then(function () { return get(url, a, b, tries + 1); });
        throw e;
      });
    }
    function appendTo(sb, buf) {
      if (sb.updating) return new Promise(function (ok) { sb.addEventListener('updateend', ok, { once: true }); }).then(function () { return appendTo(sb, buf); });
      return new Promise(function (ok, bad) {
        var done = function () { sb.removeEventListener('updateend', done); sb.removeEventListener('error', err); ok(); };
        var err = function () { sb.removeEventListener('updateend', done); sb.removeEventListener('error', err); bad(new Error('append')); };
        sb.addEventListener('updateend', done); sb.addEventListener('error', err);
        try { sb.appendBuffer(buf); } catch (e) { sb.removeEventListener('updateend', done); sb.removeEventListener('error', err); bad(e); }
      });
    }

    var tracks = [];
    function track(fmt) {
      var tr = { url: absolutize(fmt.url, base), type: fmt.type, init: fmt.init, index: fmt.index, segs: null, sb: null, busy: false, ended: false, gen: 0 };
      tracks.push(tr); return tr;
    }
    var tv = vStream ? track(f.vf) : null, ta = track(f.af);
    if (tv) tv.ms = ms;
    ta.ms = msA || ms;
    var nTr = tracks.length;

    function setup(tr) {
      var ie = parseInt(tr.init.split('-')[1], 10), xs = parseInt(tr.index.split('-')[0], 10), xe = parseInt(tr.index.split('-')[1], 10);
      return get(tr.url, 0, xe).then(function (buf) {
        tr.segs = parseSidx(buf.slice(xs), xs);
        if (!tr.segs || !tr.segs.length) throw new Error('sidx');
        tr.initBuf = buf.slice(0, ie + 1);
      });
    }
    function bufferedEnd(tr, t) {
      var b = tr.sb.buffered;
      for (var i = 0; i < b.length; i++) if (t >= b.start(i) - 0.3 && t <= b.end(i) + 0.3) return b.end(i);
      return t;
    }
    function pump(tr) {
      if (st.dead || tr.busy || !tr.sb || tr.ms.readyState !== 'open') return;
      var t = c.currentTime, ahead = bufferedEnd(tr, t);
      // with the screen locked the phone wakes the app rarely, so keep a few minutes ready instead of 30 s
      if (ahead - t > (document.hidden ? (ae && tr === tv ? 20 : 180) : 30)) return;
      var seg = null;
      for (var i = 0; i < tr.segs.length; i++) if (tr.segs[i].t1 > ahead + 0.05) { seg = tr.segs[i]; break; }
      var bEnd = seg && seg.b;
      if (seg && ae && ahead - t > 2) { // the very first piece comes alone, so the clip starts sooner
        for (var j = i + 1; j < tr.segs.length && j - i < 8 && tr.segs[j].a === bEnd + 1 && bEnd - seg.a < 1500000; j++) bEnd = tr.segs[j].b;
      }
      if (!seg) {
        var k = tr === tv ? 0 : 1;
        if (me.next && !prepFailed) {
          if (!nx) prepNext();
          if (nx && !nx.used[k]) { joinTrack(tr, k); return; }
          if (chainBusy) return; // the next clip is still on its way: do not close the stream yet
        }
        tr.ended = true; maybeEnd(); return;
      }
      tr.busy = true;
      var gen = tr.gen;
      get(tr.url, seg.a, bEnd).then(function (buf) {
        if (st.dead || gen !== tr.gen) return; // the person jumped elsewhere meanwhile
        // keep memory low: drop what is far behind
        if (c.currentTime > 60 && !tr.sb.updating) {
          return appendTo(tr.sb, buf).then(function () { try { tr.sb.remove(0, c.currentTime - 40); } catch (e) {} });
        }
        return appendTo(tr.sb, buf);
      }).then(function () { if (gen === tr.gen) { tr.busy = false; pump(tr); } }, function (e) {
        if (gen !== tr.gen) return;
        tr.busy = false;
        if (document.hidden) plog('bucata n-a venit: ' + (e && (e.name + ' ' + e.message)));
        if (!st.dead && c.readyState < 2) failed(e && e.message);
      });
    }
    function maybeEnd() {
      [ms, msA].forEach(function (m) {
        var ts = tracks.filter(function (x) { return x.ms === m; });
        if (m && ts.every(function (x) { return x.ended && !x.sb.updating; }) && m.readyState === 'open') { try { m.endOfStream(); } catch (e) {} }
      });
    }
    function pumpAll() { tracks.forEach(pump); }

    /* When a clip ends the iPhone (screen off) puts the app to sleep before the next clip can load.
       So the next clip is fetched a couple of minutes early and joined to the end of this one, in the
       same player, and it simply goes on, with the screen on or off. Only the title under the player changes. */
    var cur = { id: id, d: d, off: 0 }, nx = null, chainBusy = false, prepFailed = false;
    function idle(sb) {
      return sb.updating ? new Promise(function (ok) { sb.addEventListener('updateend', ok, { once: true }); }).then(function () { return idle(sb); }) : Promise.resolve();
    }
    // the two clips rarely meet to the millisecond: a small hole at the seam is jumped over
    function overSeam() {
      if (nx && nx.joined === nTr && c.currentTime < nx.off && nx.off - c.currentTime < 2) {
        var ends = tracks.map(function (x) { return bufferedEnd(x, c.currentTime); });
        if (Math.min.apply(null, ends) - c.currentTime < 0.3) { try { c.currentTime = nx.off + 0.05; } catch (e) {} }
      }
    }
    onC('waiting', overSeam);
    function lastT1(tr) { return tr && tr.segs && tr.segs.length ? tr.segs[tr.segs.length - 1].t1 : 0; }
    function prepNext() {
      if (nx || chainBusy || prepFailed || !me.next || st.dead) return;
      chainBusy = true;
      var nid = me.next;
      findNext(cur.d).then(function (x) {
        var r = x.r; nid = x.id; me.next = nid;
        var f2 = pickFormats(r.data);
        if (!f2 || !f2.vf || !f2.af || r.data.liveNow) throw new Error('fmt');
        var t2 = [f2.vf, f2.af].map(function (x) { return { url: absolutize(x.url, r.base), type: x.type, init: x.init, index: x.index }; });
        return Promise.all(t2.filter(function (x, i) { return i === 1 || vStream; }).map(setup)).then(function () {
          if (st.dead || P !== me) return;
          plog('următorul e pregătit');
          nx = { id: nid, d: r.data, t: t2, used: [false, false], joined: 0, off: Math.max(lastT1(tv), lastT1(ta)) };
        });
      }).catch(function (e) { plog('următorul n-a venit: ' + (e && e.message)); prepFailed = true; }).then(function () { chainBusy = false; if (P === me) pumpAll(); });
    }
    function joinTrack(tr, k) {
      var n = nx.t[k], off = nx.off, mine = nx;
      mine.used[k] = true; tr.busy = true;
      idle(tr.sb).then(function () {
        if (n.type !== tr.type && tr.sb.changeType) tr.sb.changeType(n.type);
        tr.sb.timestampOffset = off;
        return appendTo(tr.sb, n.initBuf);
      }).then(function () {
        tr.url = n.url; tr.type = n.type;
        tr.segs = n.segs.map(function (s) { return { a: s.a, b: s.b, t0: s.t0 + off, t1: s.t1 + off }; });
        tr.ended = false; tr.busy = false;
        mine.joined++;
        pump(tr);
      }, function (e) { plog('lipirea n-a mers: ' + (e && e.message)); prepFailed = true; tr.busy = false; tr.ended = true; maybeEnd(); });
    }
    // the joined clip has started playing: it becomes the current one
    function becomeNext() {
      var n = nx; nx = null; prepFailed = false;
      plog('cântă următorul ' + n.id + ' (lipit)');
      cur = { id: n.id, d: n.d, off: n.off };
      me.id = n.id; me.d = n.d; me.segs = []; me.done = {}; me.chained = true; me.wentNext = false;
      me.next = nextOf(n.d);
      addHistory(n.d); PLAYED.push(n.id); PLAYED = PLAYED.slice(-20);
      if (!inMini()) { try { history.replaceState(null, '', location.pathname + location.search + '#/watch?v=' + n.id); } catch (e) {} }
      if ('mediaSession' in navigator) {
        try {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: n.d.title, artist: n.d.author,
            artwork: [{ src: 'https://i.ytimg.com/vi/' + n.id + '/hqdefault.jpg', sizes: '480x360', type: 'image/jpeg' }]
          });
        } catch (e) {}
      }
      nowPlaying(n.id, n.d, c, n.off);
      if (!inMini()) showInfo(n.id, n.d);
      showPic();
    }
    onC('timeupdate', function () {
      if (P !== me) return;
      if (nx && nx.joined === nTr && c.currentTime >= nx.off) becomeNext();
      else if (me.next && lastT1(tracks[0]) - c.currentTime < 150) prepNext();
    });

    var opened = function (m) {
      return new Promise(function (ok) { if (m.readyState === 'open') ok(); else m.addEventListener('sourceopen', ok, { once: true }); }).then(function () {
        try { m.duration = Number(d.lengthSeconds) || 0; } catch (e) {}
      });
    };
    (function () {
      Promise.all([ms && opened(ms), msA && opened(msA)]).then(function () {
        if (st.dead) return;
        return Promise.all(tracks.map(setup));
      }).then(function () {
        if (st.dead) return;
        // both channels must exist before anything is added to either of them
        tracks.forEach(function (x) { x.sb = x.ms.addSourceBuffer(x.type); });
        return Promise.all(tracks.map(function (x) { return appendTo(x.sb, x.initBuf); }));
      }).then(function () {
        if (st.dead) return;
        pumpAll();
        me.sync = setInterval(function () {
          if (P !== me) return;
          pumpAll(); sbTick(v); overSeam();
          // Android, on screen: the picture leads (as in the plain player) and the sound keeps up with it,
          // by a touch faster or slower; it jumps only when it is a second or more off
          if (ae) {
            if (document.hidden || !picOk()) { if (ae.playbackRate !== 1) ae.playbackRate = 1; }
            else if (!v.paused && !ae.paused && v.readyState >= 3) {
              var drift = (ae.currentTime - vOff) - v.currentTime;
              if (Math.abs(drift) > 1) { ae.playbackRate = 1; ae.currentTime = v.currentTime + vOff; }
              else ae.playbackRate = Math.abs(drift) < 0.05 ? 1 : Math.max(0.95, Math.min(1.05, 1 - drift * 0.5));
            }
          }
        }, 700);
      }).catch(function (e) { failed(e && e.message); });
    })();
    // Android: with the screen on the picture leads, as in the plain player: the phone's own buttons
    // (play, pause, time bar, sound) work on the picture and the sound follows. With the screen off only
    // the sound plays and leads; back on screen the picture is put where the sound is.
    // picOk: the picture shows the clip that is heard (after a join it is loaded again first)
    var picLoaded = true, pb = null, followAt = 0;
    // the sound is paused because the picture stopped: that pause must not stop the picture back
    var follow = function () { followAt = Date.now(); ae.pause(); };
    var following = function () { return Date.now() - followAt < 400; };
    function picOk() { return vStream || (picLoaded && vId === cur.id); }
    var tapWait = function () { if (P === me && !me.waitTap) { me.waitTap = true; v.pause(); if (pb) pb.wait(); plog('Android a cerut atingere: apasă pornire'); } };
    var soundOn = function () {
      if (P !== me || document.hidden) return;
      if (picOk() && Math.abs(ae.currentTime - vOff - v.currentTime) > 1) { try { ae.currentTime = v.currentTime + vOff; } catch (e) {} }
      if (ae.paused) ae.play().catch(function (e) { if (e && e.name === 'NotAllowedError') tapWait(); });
    };
    if (ae) {
      on('seeking', function () { if (P === me && !document.hidden && picOk() && Math.abs(ae.currentTime - vOff - v.currentTime) > 0.5) ae.currentTime = v.currentTime + vOff; });
      on('play', function () { if (picOk()) soundOn(); });
      on('playing', function () { if (picOk()) soundOn(); });
      // the picture stops (the person's pause, or it waits for its next piece): the sound waits with it;
      // not when its clip simply ended (the sound goes on into the next one) and not with the screen off
      on('pause', function () { if (P === me && !document.hidden && picOk() && !v.ended && !ae.paused) follow(); });
      on('waiting', function () { if (P === me && !document.hidden && picOk() && !ae.paused) follow(); });
      // the sound is stopped or started by the phone (a notification, a call): the picture does the same
      onC('pause', function () { if (P === me && !document.hidden && !v.paused && !following()) v.pause(); });
      onC('playing', function () { if (P === me && !document.hidden && v.paused && !me.userPaused && !me.waitTap && picOk()) v.play().catch(function () {}); });
      // the phone's sound button is on the picture, which has no sound of its own: it works on the sound
      on('volumechange', function () { if (!v.muted) { ae.muted = false; ae.volume = v.volume; v.muted = true; } });
      ae.addEventListener('error', function () { failed('a' + (ae.error ? ae.error.code : 0)); }, { signal: me.ctl.signal });
    }
    onC('seeking', function () {
      tracks.forEach(function (x) {
        x.ended = false;
        // a jump outside what is already loaded: stop waiting for the old piece and fetch from the new place
        if (x.sb && bufferedEnd(x, c.currentTime) === c.currentTime) { x.gen++; x.busy = false; }
      });
      pumpAll();
    });
    onC('timeupdate', function () { sbTick(v); if (!c.paused) lastPlay = Date.now(); if (document.hidden) pumpAll(); });
    onC('playing', function () { if (P === me) nowPlaying(cur.id, cur.d, c, cur.off); });
    onC('pause', function () { if (P === me) nowPlaying(cur.id, cur.d, c, cur.off); });
    on('error', function () { if (!vStream) { plog('imaginea n-a mers'); return; } failed('v' + (v.error ? v.error.code : 0)); });

    // Locking the screen makes iPhone pause the clip by itself. If the person did not ask for the pause
    // (from the app or the lock screen controls), start it again right away.
    var userPaused = false, lastPlay = 0, visiblePauseAt = 0, hiddenAt = 0;
    var resume = function () {
      if (P !== me || userPaused || me.userPaused || !c.paused || c.ended) return;
      // paused while the app was still on screen, well before the lock: that was the person
      if (visiblePauseAt && hiddenAt - visiblePauseAt > 1500) return;
      if (pauseAt - lastPlay > 3000) return; // it was not playing just before: leave it alone
      c.play().catch(function () {});
    };
    var pauseAt = 0;
    onC('play', function () { userPaused = false; me.userPaused = false; visiblePauseAt = 0; });
    onC('pause', function () {
      pauseAt = Date.now();
      if (c.ended || userPaused) return;
      if (ae && following()) { if (touchedNow()) { userPaused = true; me.userPaused = true; } return; } // it follows the picture
      if (document.hidden) { setTimeout(resume, 250); retryPlay(me, function () { return c.paused && !c.ended && !userPaused; }, resume); }
      else if (touchedNow()) { visiblePauseAt = Date.now(); userPaused = true; me.userPaused = true; } // the person's own pause
      else retryPlay(me, function () { return c.paused && !c.ended && !userPaused; }, resume); // a notification
    });
    function showPic() {
      if (vStream || document.hidden || vId === cur.id || P !== me) return;
      var want = cur;
      vId = want.id; picLoaded = false; // the old picture is still in place until the new one loads
      api('videos/' + encodeURIComponent(want.id)).then(function (r) {
        var f3 = pickFormats(r.data);
        if (P !== me || cur !== want || !f3 || isLocked(f3)) return;
        vOff = want.off; me.vOff = vOff;
        v.addEventListener('loadedmetadata', function () {
          if (P !== me) return;
          try { v.currentTime = Math.max(0, ae.currentTime - vOff); } catch (e) {}
          picLoaded = true;
          if (!me.userPaused && !me.waitTap) { v.play().catch(function () {}); if (ae.paused) soundOn(); }
        }, { once: true, signal: me.ctl.signal });
        v.src = absolutize(f3.video, r.base);
      }).catch(function () { vId = null; picLoaded = true; });
    }
    me.showPic = showPic;
    var onVis = function () {
      if (P !== me) { document.removeEventListener('visibilitychange', onVis); return; }
      if (document.hidden) { hiddenAt = Date.now(); setTimeout(resume, 250); setTimeout(resume, 1200); pumpAll(); }
      else showPic();
    };
    document.addEventListener('visibilitychange', onVis);
    // a tap on the picture while the app is open is the person's own pause
    on('click', function () { if (!v.paused) { userPaused = true; me.userPaused = true; } });

    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: d.title, artist: d.author,
          artwork: [{ src: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg', sizes: '480x360', type: 'image/jpeg' }]
        });
        navigator.mediaSession.setActionHandler('play', function () { userPaused = false; me.userPaused = false; c.play(); });
        navigator.mediaSession.setActionHandler('pause', function () { userPaused = true; me.userPaused = true; c.pause(); if (ae) v.pause(); });
        navigator.mediaSession.setActionHandler('seekbackward', function () { c.currentTime = Math.max(0, c.currentTime - 10); });
        navigator.mediaSession.setActionHandler('seekforward', function () { c.currentTime += 10; });
      } catch (e) {}
    }
    loadSegments(id);

    var armWatch = function () {
      clearTimeout(me.watch);
      me.watch = setTimeout(function () { if (P === me && c.readyState < 2) failed('t' + c.readyState); }, ae ? 10000 : 15000);
    };
    // the 'not loading' clock starts only when the clip really starts: if the phone does not let it start
    // by itself, it waits for the play button instead of being marked as broken
    onC('play', armWatch);
    watchStops(c, me, ae ? 'sunet' : 'player');
    if (ae) {
      // Android: picture and sound start together; if the phone wants a tap for the sound, the play button waits
      pb = pauseButton(me, ae, v);
      v.play().catch(function () {});
      ae.play().catch(function (e) { if (e && e.name === 'NotAllowedError') tapWait(); });
    } else iosAutoPlay(c);
    autoNext(me, d);
  }

  // When the app goes to background the picture stops but the sound keeps playing;
  // when it comes back the picture jumps to where the sound is.
  document.addEventListener('visibilitychange', function () {
    if (!P || !P.a) return;
    if (!document.hidden) {
      try { P.v.currentTime = Math.max(0, P.a.currentTime - (P.vOff || 0)); if (!P.a.paused) P.v.play().catch(function () {}); } catch (e) {}
    }
  });

  /* ---------------- SponsorBlock ---------------- */
  function loadSegments(id) {
    if (!settings.sponsorblock) return;
    var cats = encodeURIComponent('["sponsor","selfpromo","interaction"]');
    timeoutFetch('https://sponsor.ajay.app/api/skipSegments?videoID=' + id + '&categories=' + cats, 8000)
      .then(function (r) { return r.json(); })
      .then(function (s) {
        if (P && P.id === id && Array.isArray(s)) P.segs = s.filter(function (x) { return x.actionType !== 'full'; }).map(function (x) { return [x.segment[0], x.segment[1], x.UUID]; });
      }).catch(function () {});
  }
  function sbTick(v) {
    if (!P || !P.segs.length) return;
    var t = P.a && document.hidden ? P.a.currentTime : v.currentTime;
    P.segs.forEach(function (s) {
      if (t >= s[0] && t < s[1] - 0.3 && !P.done[s[2]]) {
        P.done[s[2]] = 1; v.currentTime = s[1]; if (P.a) P.a.currentTime = s[1];
        toast('Am sărit peste reclama din clip');
      }
    });
  }

  function addHistory(d) {
    var h = get('history', []).filter(function (x) { return x.videoId !== d.videoId; });
    h.unshift({ videoId: d.videoId, title: d.title, author: d.author, authorId: d.authorId, lengthSeconds: d.lengthSeconds, viewCount: d.viewCount });
    set('history', h.slice(0, 200));
  }

  /* ---------------- router ---------------- */
  function isIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function isStandalone() { return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches; }

  /* Small player: while the person looks at other pages the clip keeps playing in a small window in the corner.
     A tap on it goes back to the clip's page (same player, nothing reloads); the X stops it. */
  var mini = document.createElement('div');
  mini.className = 'mini'; mini.hidden = true;
  mini.innerHTML = '<div class="mt" role="button" aria-label="Înapoi la clip"></div><button class="mx" aria-label="Închide">✕</button>';
  document.body.appendChild(mini);
  mini.querySelector('.mt').onclick = function () { if (P) location.hash = '#/watch?v=' + P.id; };
  mini.querySelector('.mx').onclick = function (e) { e.stopPropagation(); destroyPlayer(); hideMini(); };
  function toMini() {
    if (!P || P.failed || !VID) return false;
    if (VID.parentNode !== mini) { VID.controls = false; mini.insertBefore(VID, mini.firstChild); }
    mini.hidden = false;
    return true;
  }
  function hideMini() { mini.hidden = true; if (VID) VID.controls = true; }
  function inMini() { return !!VID && VID.parentNode === mini; }
  // back to the page of the clip that plays, around the same player
  function backFromMini() {
    var d = P.d; setTab('');
    view.innerHTML = '<div class="player"><div id="pvslot"></div></div>' + infoHtml(d, null) +
      '<h2>Următoarele</h2><div class="rel">' + (d.recommendedVideos || []).map(card).join('') + '</div>';
    $('#pvslot').replaceWith(VID); hideMini();
    bindInfo(P.id, d);
    window.scrollTo(0, 0);
  }

  function route() {
    var h = location.hash.replace(/^#/, '') || '/';
    var path = h.split('?')[0], qs = new URLSearchParams(h.split('?')[1] || '');
    if (path !== '/watch') { if (!toMini()) destroyPlayer(); }
    else if (P && P.d && qs.get('v') === P.id && inMini()) { backFromMini(); return; }
    try {
      if (path === '/watch' && qs.get('v')) pageWatch(qs.get('v'));
      else if (path === '/search' && qs.get('q')) pageSearch(qs.get('q'));
      else if (path === '/channel' && qs.get('id')) pageChannel(qs.get('id'));
      else if (path === '/subs') pageSubs();
      else if (path === '/history') pageHistory();
      else if (path === '/settings') pageSettings();
      else pageHome();
    } catch (e) { errorBox(e, route); }
  }

  $('#searchForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var q = $('#q').value.trim(); if (!q) return;
    $('#q').blur();
    var m = q.match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/);
    location.hash = m ? '#/watch?v=' + m[1] : '#/search?q=' + encodeURIComponent(q);
  });
  window.addEventListener('hashchange', route);
  window.addEventListener('unhandledrejection', function (e) { try { e.preventDefault(); } catch (x) {} });

  /* ---------------- install bar ----------------
     Shown only when YouGo is not installed. Checked on every visit, in this order:
     1. running inside the installed app -> installed;
     2. Android Chrome answers getInstalledRelatedApps() (true even if installed from another tab,
        false again after it was removed) -> we trust it and fix our own note;
     3. 'appinstalled' seen earlier on this phone -> note kept in storage until step 2 says it is gone;
     4. Chrome raises 'beforeinstallprompt' only when the app is NOT installed -> the bar gets a real Install button.
     iPhone has no such signal: the hint shows whenever YouGo is opened in Safari instead of the app.
     Closing the bar hides it only for this visit, so whoever comes back still sees it. */
  // ?i=1 = opened from the install button on sitis.ro
  var fromSite = /[?&]i=1(&|$)/.test(location.search), waitedForPrompt = false;
  if (fromSite) {
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}
    setTimeout(function () { waitedForPrompt = true; decideBar(); }, 3500);
  }
  var deferredPrompt = null, barClosed = false, knownInstalled = get('installed', false), relatedAnswer = null;
  function hideBar() { var b = $('#instBar'); if (b) b.remove(); }
  function showBar(html) {
    hideBar();
    var b = document.createElement('div'); b.id = 'instBar'; b.className = 'instbar'; b.innerHTML = html +
      '<button class="x" aria-label="Închide">×</button>';
    var top = $('header.top'); top.parentNode.insertBefore(b, top.nextSibling);
    b.querySelector('.x').onclick = function () { barClosed = true; b.remove(); };
    var go = b.querySelector('#instGo');
    if (go) go.onclick = function () {
      if (!deferredPrompt) return;
      var req = deferredPrompt; deferredPrompt = null; b.remove();
      req.prompt();
      req.userChoice.then(function (c) {
        if (c && c.outcome === 'accepted') { knownInstalled = true; set('installed', true); }
      }).catch(function () {});
    };
  }
  function decideBar() {
    if (barClosed || isStandalone() || knownInstalled || relatedAnswer === true) { hideBar(); return; }
    if (deferredPrompt) {
      showBar('<img src="icons/icon-192.png" alt=""><div class="tx"><b>Instalează YouGo</b><span>Pe ecranul telefonului, fără reclame</span></div>' +
        '<button class="btn red" id="instGo">Instalează</button>');
      return;
    }
    if (isIOS()) {
      showBar('<img src="icons/icon-192.png" alt=""><div class="tx"><b>Instalează YouGo</b><span>Apasă <b>Partajare</b> (pătratul cu săgeată) în Safari, apoi <b>Adaugă pe ecranul principal</b></span></div>');
      return;
    }
    // came from the Android button on sitis.ro but the browser gives no install button (Firefox, Samsung, Chrome
    // still deciding): after a few seconds tell the person where the install command is in the browser menu
    if (fromSite && waitedForPrompt && /Android/i.test(navigator.userAgent)) {
      showBar('<img src="icons/icon-192.png" alt=""><div class="tx"><b>Instalează YouGo</b><span>Apasă meniul <b>⋮</b> al browserului, apoi <b>Instalează aplicația</b> sau <b>Adaugă pe ecranul de pornire</b></span></div>');
      return;
    }
    hideBar(); // nothing that can install: better no bar than a button that does nothing
  }
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); deferredPrompt = e;
    // Chrome only offers this when YouGo is not on the phone, so an old note is wrong
    if (knownInstalled && relatedAnswer !== true) { knownInstalled = false; set('installed', false); }
    decideBar();
  });
  window.addEventListener('appinstalled', function () {
    knownInstalled = true; set('installed', true); deferredPrompt = null; hideBar();
  });
  if (navigator.getInstalledRelatedApps) {
    navigator.getInstalledRelatedApps().then(function (list) {
      relatedAnswer = !!(list && list.length);
      if (relatedAnswer) { knownInstalled = true; set('installed', true); }
      else if (knownInstalled) { knownInstalled = false; set('installed', false); }
      decideBar();
    }).catch(function () {});
  }
  if (isStandalone()) { knownInstalled = true; set('installed', true); }
  decideBar();

  // registered right away (not on 'load') so Chrome can offer the install as soon as possible
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
  route();
})();
