/* CGHL Season 2: core. One global (S2), no framework, no build. Pages register with S2.page(name, {title,
   render, after}). Motion follows Apple's fluid-interface rules: springs start from the on-screen value, carry the
   finger's velocity, project a flick to where it is going, and rubber-band at edges.
   v5.00 swap (i3f, 2026-11-25): demo mode is gone. The role is who is signed in (S2.session), never a choice on the page:
   the dock, its View as and its rule override, the concept's automatic-update carry and the sample clock went with
   js/demo.js, js/share.js and the concept's About page. */
(function () {
  "use strict";
  var S2 = window.S2 = window.S2 || {};
  S2.pages = {};
  S2.reduce = matchMedia("(prefers-reduced-motion: reduce)");

  /* v5.00 swap contract (frozen 2026-11-23; owner f from wave 2). Pages call only these. */
  S2.session = S2.session || { user: null, profileId: null, accessToken: null, isStaff: false, isCommissioner: false, teamId: null, seat: null };
  S2.write = function (rpc, args, opts) { /* opts: {approval: "owner"|null, repaint: fn}; resolves {data} or rejects Error{code, hint, message} */
    if (!S2._writeImpl) return Promise.reject(new Error("S2.write is not wired (no client and no test mock)"));
    return S2._writeImpl(rpc, args || {}, opts || {});
  };
  S2.live = S2.live || (function () { var h = {}; return {
    on: function (d, fn) { (h[d] = h[d] || []).push(fn); },
    off: function (d, fn) { h[d] = (h[d] || []).filter(function (x) { return x !== fn; }); },
    emit: function (d, p) { (h[d] || []).forEach(function (fn) { fn(p); }); } }; })();
  /* v5.00 swap (f, 2026-11-24): live mode is the real league site: the league data is live (js/load.js read s2_league,
     S2.load.source "live") and the sign-in library is on the page, which the site build puts there. window.S2_MODE = "live"
     forces it (tools/ui/live.test.cjs runs the live client over the fixture data that way). Fixture data, or live data with
     no sign-in library (a read-only rehearsal), is not live: no sign-in, no writes, no pulse. ONE flag for every file */
  S2.LIVE = window.S2_MODE === "live" || !!(S2.load && S2.load.source === "live" && window.supabase && window.supabase.createClient);
  /* the role always follows S2.session (i3f: the switch that let the demo pick its own is gone). j1's page mock
     injects a persona's S2.session before this file runs, so a page suite sees that persona's pages */

  /* ---------- tiny DOM helpers ---------- */
  S2.$ = function (sel, root) { return (root || document).querySelector(sel); };
  S2.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  /* v5.36 (commissioner, 2026-12-11: "Keep record, erase name", Rule 1.1): a deleted account's record stays under the name
     "Former member" and is never linked. Pages draw member links in many places, so the rule is kept here, once: a link to
     a deleted member's page that reaches the document becomes the same words with no link, whichever page drew it. The
     element stays, so every layout written for it holds (a card, a Cup names row, a club color stripe): it loses its address
     and is marked data-gone, which css/ui.css draws as plain text with no hover or press. An <a> with no address is not a
     link and takes no focus. (The first build swapped in a span and dropped the layout; review 2026-12-11.) Nothing runs
     while no account is deleted (S2.M.anyGone, js/model.js) */
  S2.unlinkGone = function (root) {
    var M0 = S2.M; if (!M0 || !M0.anyGone || !M0.isGone || !root || root.nodeType !== 1) return;
    var sel = 'a[href^="#/player/"]', list = (root.matches(sel) ? [root] : []).concat(S2.$$(sel, root));
    list.forEach(function (a) {
      var m = /^#\/player\/([^?\/#]+)/.exec(a.getAttribute("href") || ""), id = m ? m[1] : "";
      try { id = decodeURIComponent(id); } catch (e) { /* a cut-short address: compared as written */ }
      if (!M0.isGone(id)) return;
      ["href", "target", "rel", "tabindex"].forEach(function (k) { a.removeAttribute(k); });
      a.setAttribute("data-gone", "");
    });
  };
  if (window.MutationObserver) new MutationObserver(function (recs) {
    if (!S2.M || !S2.M.anyGone) return;
    recs.forEach(function (r) { Array.prototype.forEach.call(r.addedNodes, S2.unlinkGone); });
  }).observe(document.documentElement, { childList: true, subtree: true });
  S2.esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  S2.fmt = function (n, d) { if (n == null || isNaN(n)) return "–"; return Number(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); };
  S2.pct = function (n, d) { return n == null || isNaN(n) ? "–" : (n * 100).toFixed(d == null ? 1 : d) + "%"; };
  /* one ordinal and one plural for every page (review 2026-10-19: four pages each kept a copy, and pctBar printed "1th") */
  S2.ord = function (n) { n = Math.round(n); var t = Math.abs(n) % 100, u = Math.abs(n) % 10; return S2.fmt(n) + (t >= 11 && t <= 13 ? "th" : u === 1 ? "st" : u === 2 ? "nd" : u === 3 ? "rd" : "th"); };
  /* v5.57: a database time to the microsecond, for ordering and comparing the Inbox's items as the league does (Postgres keeps
     microseconds and Date.parse milliseconds, so two answers in one millisecond, or an answer and the mark that read it,
     compared wrong). Takes the ISO text PostgREST and Realtime send ("2026-12-13T19:06:01.123456+00:00"; a space for the T
     and a bare "+00" are read too). -> microseconds since 1970, or 0 for no time or one that does not parse */
  S2.us = function (s) {
    if (!s) return 0;
    var t = String(s).replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"), m = /\.(\d+)/.exec(t), whole = Date.parse(t.replace(/\.\d+/, ""));
    return isNaN(whole) ? 0 : whole * 1000 + (m ? +(m[1] + "000000").slice(0, 6) : 0);
  };
  S2.plural = function (n, one, many) { return S2.fmt(n) + " " + (n === 1 ? one : many || one + "s"); };
  /* the ONE test for a database id (a uuid) in an address or a notification's parameter, so a page can refuse a mistyped
     id before it asks PostgREST, which answers 22P02 and logs a 400 (health crawl 9, 2026-11-25: core.js, today.js and
     trade.js each kept a copy of the pattern, and pickups.js read with none) */
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  S2.isUuid = function (x) { return UUID.test(String(x == null ? "" : x)); };
  /* a count in words, as prose spells a small number: "eight"; zero is "no" unless the caller names its own word ("none",
     "zero"), and from 13 up the numeral (QA round 2, 2026-11-25: the footer said "Eight clubs" by hand, and seven pages
     each kept their own list of these words) */
  var NUM_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
  S2.words = function (n, zero) { return n === 0 && zero != null ? zero : NUM_WORDS[n] || S2.fmt(n); };
  /* a member's initials for an avatar: the first two letters or digits of the name (QA worst-case 2026-11-25: moved here
     from js/pages/desk.js, whose copy js/pages/control.js repeated, so the header avatar shows the member, not a role) */
  S2.initials = function (t) { var c = String(t || "").replace(/[^\p{L}\p{N}]/gu, ""); return (c.slice(0, 2) || "?").toUpperCase(); };
  /* an address on another season (?season=<n>), or on the current season when n is null, keeping the rest of the query
     (QA functional 2026-11-25: the Season menu's Season 1 kept Season 2's page; "#/season" alone keeps whatever season
     the address already names) */
  S2.seasonHref = function (n, hash) {
    var q = new URLSearchParams(location.search); if (n == null) q.delete("season"); else q.set("season", n);
    /* no query left: the bare hash while the address has none, else the path, which drops the old query */
    var s = q.toString(); return (s ? "?" + s : location.search ? location.pathname : "") + hash;
  };
  /* a stored color as "#rrggbb", or null when it is none or unreadable: a bare hex gets its #, and a short one ("#c00")
     is spelled out, so the club keeps its own color (QA round 2 nit: "#fff" fell back to the ink band) */
  function hex6(x) {
    var m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(x || ""); if (!m) return null;
    var h = m[1]; return "#" + (h.length === 3 ? h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2) : h);
  }
  /* text on a club color: black or white, whichever has the higher WCAG contrast (BOS gold takes black, DET red white).
     shortcut: league.js and today.js still keep their own copies of this (hq.js folded its into this one), and four
     places still write the band's fallback by hand (league.js's club tiles, today.js's, tradebuild.js's trade header and
     hq.js's Team HQ band object); QA round 2 Phase B moves every one onto S2.clubBand */
  S2.inkOn = function (hex) {
    var h = hex6(hex); if (!h) return "#fff";
    var n = parseInt(h.slice(1), 16), c = [n >> 16 & 255, n >> 8 & 255, n & 255].map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    var L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    return (L + 0.05) / 0.05 > 1.05 / (L + 0.05) ? "#000" : "#fff";
  };
  /* a club's band, as a style attribute's declarations ("--club:#00205b;--club-ink:#fff", escaped), which .band.club and
     every club tile read: the club's own color with the ink S2.inkOn picks for it, or the ink band with its light text for
     a club with no color, or a color the contrast test cannot read (QA round 2, 2026-11-25: league.js, today.js,
     tradebuild.js and hq.js each wrote the fallback by hand, and a color the test could not read, like a short "#fff",
     would have kept white text on white; a short hex is now spelled out and keeps the club's color) */
  S2.clubBand = function (t) {
    var c = hex6(t && t.color);
    return "--club:" + (c || "var(--ink-band)") + ";--club-ink:" + S2.inkOn(c);
  };
  S2.store = { get: function (k, d) { try { var v = localStorage.getItem("s2." + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
               set: function (k, v) { try { localStorage.setItem("s2." + k, JSON.stringify(v)); } catch (e) { /* private window: the choice simply is not remembered */ } } };

  /* ---------- icons: SF-Symbols-like strokes, 24 grid, currentColor ---------- */
  var P = {
    today: '<path d="M4 9h16M8 3v3M16 3v3"/><rect x="4" y="5" width="16" height="15" rx="3"/><circle cx="12" cy="14" r="2.2" fill="currentColor" stroke="none"/>',
    scores: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M12 5v14M3 12h18"/>',
    games: '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M10.5 13.2l4 2.3-4 2.3z" fill="currentColor" stroke="none"/>',
    standings: '<path d="M4 6h10M4 12h16M4 18h7"/><circle cx="18" cy="6" r="1.6" fill="currentColor" stroke="none"/>',
    stats: '<path d="M5 20V11M10 20V5M15 20v-7M20 20V8"/>',
    clubs: '<path d="M12 3l7 3v6c0 4.2-3 7.4-7 9-4-1.6-7-4.8-7-9V6z"/>',
    you: '<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c1.2-3.6 4-5.4 7-5.4s5.8 1.8 7 5.4"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    bell: '<path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 004 0"/>',
    inbox: '<path d="M3 13l3-8h12l3 8v6H3z"/><path d="M3 13h5l1.5 2.5h5L16 13h5"/>',
    wrench: '<path d="M14.5 6.5a4 4 0 00-5.3 5.3L4 17l3 3 5.2-5.2a4 4 0 005.3-5.3l-2.6 2.6-2.4-.6-.6-2.4z"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    gavel: '<path d="M14 4l6 6M11 7l6 6M12.5 5.5l-6 6 3 3 6-6M8 15l-5 5"/>',
    chart: '<path d="M4 19h16"/><path d="M5 15l4-4 3 3 7-7"/>',
    people: '<circle cx="9" cy="9" r="3.2"/><path d="M3.5 19c.9-3 3-4.6 5.5-4.6s4.6 1.6 5.5 4.6"/><circle cx="17" cy="8" r="2.4"/><path d="M16 13.2c2.4 0 4 1.4 4.6 3.8"/>',
    calendar: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8 3v4M16 3v4"/>',
    pulse: '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
    doc: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    chev: '<path d="M9 5l7 7-7 7"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z"/>',
    swatch: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M3.5 12h17" opacity=".0"/><path d="M12 3.5a8.5 8.5 0 010 17z" fill="currentColor" stroke="none" opacity=".35"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    bolt: '<path d="M13 3L5 13.5h6L10 21l8-10.5h-6z"/>',
    map: '<path d="M9 4L3 6.5v13.5L9 17.5l6 2.5 6-2.5V4L15 6.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 01-8 0z"/><path d="M8 6H4.5a3 3 0 003.6 3M16 6h3.5a3 3 0 01-3.6 3M12 13v4M8.5 20h7"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    shield: '<path d="M12 3l7 3v6c0 4.2-3 7.4-7 9-4-1.6-7-4.8-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
    link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
    /* v5.37: the way out of the site (the draft card's ChelHead link): an arrow up and to the right, as Apple marks a link that opens elsewhere */
    out: '<path d="M7 17L17 7"/><path d="M9 7h8v8"/>',
    /* S2.empty draws "lock" and "alert" (review 2026-11-23: they lived only in desk.js, so every lock state box drew an empty disc) */
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 018 0v2.5"/>',
    alert: '<path d="M12 4.2l8.6 15H3.4z"/><path d="M12 10v4"/><circle cx="12" cy="16.9" r=".7" fill="currentColor" stroke="none"/>'
  };
  S2.ic = function (name, cls) {
    return '<svg class="' + (cls || "") + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[name] || "") + "</svg>";
  };
  S2.chev = function () { return '<svg class="chev" viewBox="0 0 8 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 1.5l5 5-5 5"/></svg>'; };
  /* the league's C/G power-mark (light C, accent crossbar) drawn inline so it follows the finish */
  /* v4.67: /favicon.svg is this mark in its light colors (ink tile, white C, Glacier crossbar) and the three app
     icons are it on a full-bleed tile; change the paths or colors here and redraw them too (tools/favicon-glacier-v467.test.cjs) */
  S2.mark = function (size) {
    return '<svg viewBox="0 0 32 32" width="' + (size || 26) + '" height="' + (size || 26) + '" aria-hidden="true"><rect width="32" height="32" rx="8" fill="var(--ink)"/>' +
      '<path d="M22.5 10.2A8.4 8.4 0 1016 24.4a8.4 8.4 0 006.5-3.1" fill="none" stroke="var(--canvas)" stroke-width="3.2" stroke-linecap="round"/>' +
      '<path d="M15.5 16.2h8" stroke="var(--accent-2)" stroke-width="3.2" stroke-linecap="round"/></svg>';
  };

  /* ---------- springs: Apple's damping ratio + response, integrated per frame, retargetable mid-flight ---------- */
  S2.spring = function (opts) {
    var s = { x: opts.from || 0, v: opts.velocity || 0, target: opts.to || 0, damping: opts.damping == null ? 1 : opts.damping,
              response: opts.response || 0.35, onUpdate: opts.onUpdate, onRest: opts.onRest, raf: 0, last: 0 };
    function step(t) {
      if (!s.last) s.last = t;
      var dt = Math.min(0.032, (t - s.last) / 1000); s.last = t;
      var k = Math.pow(2 * Math.PI / s.response, 2), c = 4 * Math.PI * s.damping / s.response;   /* stiffness, damping coefficient */
      var sub = 4, h = dt / sub;
      for (var i = 0; i < sub; i++) { var a = -k * (s.x - s.target) - c * s.v; s.v += a * h; s.x += s.v * h; }
      s.onUpdate && s.onUpdate(s.x, s.v);
      /* rest at pixel scale (QA motion 2026-11-25): at 0.02 px/s and 0.05 px a spring kept a frame loop and a style write
         going for about half a second after the motion was visibly over, and every onRest (the phone sheet's removal)
         came that late. Every S2.spring animates pixels; the snap below hides the last half pixel */
      if (Math.abs(s.v) < 2 && Math.abs(s.x - s.target) < 0.5) {
        s.x = s.target; s.v = 0; s.onUpdate && s.onUpdate(s.x, 0); s.raf = 0; s.last = 0; s.onRest && s.onRest(); return;
      }
      s.raf = requestAnimationFrame(step);
    }
    s.to = function (target, velocity) {   /* retarget from the CURRENT value and velocity: no jump, no brick wall */
      s.target = target; if (velocity != null) s.v = velocity;
      if (S2.reduce.matches) { s.x = target; s.v = 0; s.onUpdate && s.onUpdate(s.x, 0); s.onRest && s.onRest(); return s; }
      if (!s.raf) { s.last = 0; s.raf = requestAnimationFrame(step); }
      return s;
    };
    s.set = function (x) { s.x = x; s.v = 0; if (s.raf) cancelAnimationFrame(s.raf); s.raf = 0; s.onUpdate && s.onUpdate(x, 0); return s; };
    s.stop = function () { if (s.raf) cancelAnimationFrame(s.raf); s.raf = 0; return s; };
    return s;
  };
  /* Apple's momentum projection (Designing Fluid Interfaces): where a flick would come to rest */
  S2.project = function (v, d) { d = d || 0.998; return (v / 1000) * d / (1 - d); };
  S2.rubber = function (over, dim, c) { c = c || 0.55; return (over * dim * c) / (dim + c * Math.abs(over)); };

  /* ---------- segmented control: one thumb element springs between options ---------- */
  S2.segmented = function (el, onChange) {
    var btns = S2.$$("button", el), thumb = document.createElement("span");
    thumb.className = "thumb"; el.insertBefore(thumb, el.firstChild);
    /* the pill (.seg) keeps its width (its columns are 1fr) and its 8px corners and shadow, which a scale would distort.
       An underline (.lg-utabs, .pfx-tabs) spans labels of different widths, so its width rides a second spring on the
       same timeline as a scaleX of a 100px bar (QA motion 2026-11-25: the width used to land at once while the bar still
       sat under the old label, so it overhung the next one for a frame and then slid). A 2 to 3px bar with square ends
       does not distort, and no frame lays out */
    var line = !el.classList.contains("seg");
    function paint() { thumb.style.transform = "translateX(" + sx.x + "px)" + (line ? " scaleX(" + sw.x / 100 + ")" : ""); }
    var sx = S2.spring({ response: 0.32, onUpdate: paint }), sw = S2.spring({ response: 0.32, onUpdate: paint });
    if (line) { thumb.style.width = "100px"; thumb.style.transformOrigin = "0 0"; thumb.style.transform = "scaleX(0)"; }
    function place(b, animate) {
      if (!line) thumb.style.width = b.offsetWidth + "px";
      if (animate) { sx.to(b.offsetLeft); if (line) sw.to(b.offsetWidth); }
      else { sx.set(b.offsetLeft); if (line) sw.set(b.offsetWidth); }
    }
    var cur = btns.filter(function (b) { return b.getAttribute("aria-pressed") === "true"; })[0] || btns[0];
    /* one observer per control instead of a window listener that outlived it: it places the thumb on first layout, after
       late font loads and on every resize, and lets go once the control leaves the page */
    var ro = new ResizeObserver(function () { if (!el.isConnected) { ro.disconnect(); return; } place(cur, false); });
    ro.observe(el);
    btns.forEach(function (b) {
      b.addEventListener("pointerdown", function () { b.style.opacity = ".7"; });
      ["pointerup", "pointerleave", "pointercancel"].forEach(function (ev) { b.addEventListener(ev, function () { b.style.opacity = ""; }); });
      b.addEventListener("click", function () {
        if (b === cur) return;
        btns.forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
        cur = b; place(b, true); onChange && onChange(b.dataset.v, b);
      });
    });
    return { set: function (v) { var b = btns.filter(function (x) { return x.dataset.v === v; })[0]; if (b) b.click(); } };
  };

  /* ---------- overlay stack: sheets and the palette are modal. While any is open the page behind is inert (no Tab, no
     clicks, no scroll), every layer but the top one is inert too, and Escape closes only the top layer (review
     2026-10-19: Tab walked out of a sheet, the page scrolled under the scrim, one Escape closed the palette AND the sheet) */
  var layers = [], leaving = [];   /* leaving: closed, but still on screen until gone (a sheet sliding out) */
  /* the open header menu (header v2). Module level, so a shell re-render resets it and adds no listener */
  var NAV = { id: null, by: null, pinned: false, press: false, y: 0, t: 0, hide: 0 };
  /* v5.57 (eleventh review of v5.57): the member a layer belongs to: the one its opener names (S2.sheet's opts.who: the Inbox,
     drawn for a new member at once, names its own sheets), else the member the page was drawn for (js/live.js S2.drawnFor),
     else the member signed in (no page drawn for a member yet, or no live.js). By the member signed in alone, a sheet opened
     from the last member's page in the seconds before the new member's page was drawn was named the new member's: it stayed
     open over their page, and its write went out as them once their page was drawn */
  function layerWho(l) { var d = S2.drawnFor && S2.drawnFor(); return (l.named !== undefined ? l.named : d || S2.session.profileId) || null; }
  /* v5.59: the member a press belongs to, read AT the press: the member the page was drawn for, else the member signed in
     (layerWho, with no window naming one). A write built or sent later than its press (a queue behind earlier writes, a
     debounce, a write chained behind a read or another write) passes this member as S2.write's opts.as, so a change of
     hands between the press and the send is refused by the write door (js/live.js, S2_CHANGED_HANDS). Read when the write
     went out instead, it named the new member: the availability queue saved the last member's answers to the new member's
     week, under the new member's account */
  S2.pressedBy = function () { return layerWho({}); };
  /* v5.76: the ban screen (js/live.js banScreen, #banScreen on the body) is modal too, and the whole site for an expelled
     member: while it is up, #app, every layer and the toasts are inert. Only an open sheet made the site inert, so Tab
     walked out of the screen into the site behind it, and into a sheet or a toast's button left under it (the screen is
     drawn over everything, so none of them could be seen). Decided here, the one place #app's inert is set: a sheet
     closed under the screen leaves the site asleep, and the screen going leaves #app inert while a sheet is still open.
     banScreen calls S2.layer.sync when the screen comes up and when it goes */
  function syncLayers() {
    var app = document.getElementById("app"), on = layers.length > 0, ban = !!document.getElementById("banScreen"), toasts = S2.$(".toast-root");
    if (app) app.inert = on || ban;
    if (toasts) toasts.inert = ban;
    document.documentElement.classList.toggle("locked", on);
    layers.forEach(function (l, i) { l.el.inert = ban || i < layers.length - 1; });
    if (on && NAV.id) S2.nav.close(true);   /* a sheet or the palette takes over: the header menu steps aside at once */
  }
  S2.layer = {
    /* each layer notes the page it was opened on (read at push, so a sheet opened right after S2.go belongs to the new
       page, whose hashchange has not fired yet), and (v5.57) the member it was opened for */
    push: function (l) { var j = leaving.indexOf(l); if (j >= 0) leaving.splice(j, 1); if (layers.indexOf(l) < 0) { l.at = S2.parse().name; l.who = layerWho(l); layers.push(l); } syncLayers(); },
    /* stays: closed, but still on screen until S2.layer.gone (a sheet sliding out, which a grab can open again) */
    pop: function (l, stays) { var i = layers.indexOf(l); if (i >= 0) layers.splice(i, 1); if (stays && leaving.indexOf(l) < 0) leaving.push(l); syncLayers(); },
    gone: function (l) { var j = leaving.indexOf(l); if (j >= 0) leaving.splice(j, 1); },
    /* v5.57 (eleventh review of v5.57): a first sign-in names the layers opened for no one before it landed (a page load paints
       before the sign-in is read) for the member who signed in (js/live.js apply). No closeFor runs there, so they stay
       open: left for no one, a later sign-out kept them open over the next visitor, and the grip refused the member's own
       sheet flicked away */
    adopt: function (who) { layers.concat(leaving).forEach(function (l) { if (!l.who) l.who = who || null; }); },
    top: function () { return layers[layers.length - 1] || null; },
    /* v5.76: the ban screen came up or went (js/live.js banScreen): what is inert is decided again (syncLayers) */
    sync: function () { syncLayers(); },
    /* v5.57 (eighth review of v5.57): a layer belongs to the member it was opened for, as it belongs to its page (the
       hashchange below). A sign-out, or another member signing in on this browser, closes the last member's (js/live.js
       apply): an open thread stayed up over the next member's page, its Send and Remove acting as them, and stayed readable
       after a sign-out. v5.57 (ninth review of v5.57): a layer closed so takes no input while it slides out (inert): a press
       on its Send in that moment, or a grab that opens a closing sheet again on a phone (S2.sheet's grip), acted for the next
       member. Each layer of the walk is closed: closing one takes it out of the list (pop), so the walk goes over a copy */
    /* v5.57 (tenth review of v5.57): and a layer of another member's already sliding out (leaving) takes no input either: the
       member closed it a moment before, so the walk over the open ones never met it, and a tap on its Send, or a grab that
       opened it again (pushed again, so named for the member signed in by then), acted for the next member */
    /* v5.57 (fifteenth review of v5.57): a close that throws is reported and the rest still close. A phone sheet opened with
       motion on and closed after Reduce Motion was turned on runs the page's onClose inside this call (S2.spring's to ends
       at once), and a throw there stopped the walk: the last member's other windows stayed open and live, and at a sign-out
       js/live.js apply threw before it returned its promise. v5.57 (sixteenth review of v5.57): S2.sheet reports a page's
       onClose itself now (its done); this guard stays for any other close that throws */
    closeFor: function (who) {
      layers.slice().forEach(function (l) { if (l.who !== (who || null)) { try { l.close(); } catch (e) { console.error("S2.layer.closeFor: a window's close failed", e); } l.el.inert = true; } });
      leaving.forEach(function (l) { if (l.who !== (who || null)) l.el.inert = true; });
    }
  };

  /* ---------- sheet: bottom sheet on phones (drag, flick, rubber-band, velocity handoff), centered card on desktop ---------- */
  S2.sheet = function (opts) {
    var scrim = document.createElement("div"), el = document.createElement("section"), wide = matchMedia("(min-width: 900px)").matches;
    /* the desktop card and Reduce Motion (any width) open and close with a class transition (a cross-fade under Reduce
       Motion); the phone sheet is driven by the spring */
    var fade = wide || S2.reduce.matches;
    scrim.className = "scrim"; el.className = "sheet"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", opts.label || opts.title || "Details");
    el.innerHTML = '<div class="grabber" aria-hidden="true"></div><header class="sheet-h"><h2 class="t-title2" style="margin:0">' + S2.esc(opts.title || "") + '</h2>' +
      '<button class="icon-btn" data-close aria-label="Close">' + S2.ic("x") + '</button></header><div class="sheet-b">' + (opts.html || "") + "</div>";
    document.body.appendChild(scrim); document.body.appendChild(el);
    var prevFocus = document.activeElement, h = 0, closing = false, timer = 0, layer = { el: el, close: function () { close(); }, named: opts.who };   /* v5.57: opts.who (layerWho) */
    /* v5.65: the opener is noted the way a repaint notes focus (focusKey), with the address it was on: a widget the sheet's
       own write redraws (Today's hero after a sign-up, a Control Center stepper behind its sheet) takes the opener with it,
       and the close's focus return found nothing and left focus on BODY. See done() */
    var openPage = S2.$("#page"), openAt = location.hash, openKey = null;
    if (openPage) { try { openKey = focusKey(openPage); } catch (e) { console.error("S2.sheet: the control that opened the sheet could not be noted", e); } }
    var sp = S2.spring({ response: 0.34, damping: 1, onUpdate: function (y) {
      el.style.transform = "translateY(" + y + "px)"; scrim.style.opacity = String(Math.max(0, 1 - y / Math.max(1, h)));
    } });
    /* the phone keyboard (QA phone 2026-11-25; moved here from js/survey.js, which held the only copy, after the
       2026-10-20 device review where it covered Next): dvh does not shrink for the iOS keyboard, so every other sheet with
       a field kept its action row under it. The sheet is lifted onto the keyboard and fits what is left of the screen. Not
       while zoomed in, where the smaller visual viewport is the zoom. Android Chrome resizes the page for its keyboard
       (interactive-widget=resizes-content in demo.html), so innerHeight shrinks with the visual viewport there and the
       lift is 0: nothing is lifted twice.
       shortcut: the desktop card (900px and up, an iPad in landscape) is not lifted; lift it too if tablets show up */
    var vv = !wide && window.visualViewport;
    function lift() {
      var kb = vv.scale > 1.01 ? 0 : Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop));
      el.style.bottom = kb ? kb + "px" : ""; el.style.maxHeight = kb ? Math.round(vv.height - 8) + "px" : "";
    }
    /* a field focused low in a long sheet scrolls into the sheet's own list once the keyboard is up (never the page
       behind, which the open sheet holds still) */
    if (vv) el.addEventListener("focusin", function (e) {
      if (!e.target.matches("input, textarea, select")) return;
      setTimeout(function () {
        var b = S2.$(".sheet-b", el); if (!b || !e.target.isConnected) return;
        var r = e.target.getBoundingClientRect(), br = b.getBoundingClientRect();
        if (r.bottom > br.bottom) b.scrollTop += r.bottom - br.bottom + 8; else if (r.top < br.top) b.scrollTop -= br.top - r.top + 8;
      }, 300);
    });
    /* open, or reopened mid-close: the scrim takes taps again */
    function shown() { closing = false; clearTimeout(timer); sp.onRest = null; scrim.style.pointerEvents = ""; S2.layer.push(layer); }
    function open() {
      shown();
      if (vv) { vv.addEventListener("resize", lift); vv.addEventListener("scroll", lift); }
      if (fade) { requestAnimationFrame(function () { scrim.classList.add("on"); el.classList.add("open"); }); }
      /* the scrim follows the spring frame for frame: its 280ms CSS fade (the desktop and Reduce Motion path) restarted on
         every frame's write, so the dim trailed far behind the sheet (QA motion 2026-11-25) */
      else { h = el.offsetHeight; scrim.style.transition = "none"; sp.set(h); scrim.style.opacity = "0"; scrim.classList.add("on"); sp.to(0); }
      setTimeout(function () { var f = S2.$("[data-autofocus]", el) || S2.$("[data-close]", el); f && f.focus(); }, 30);
    }
    function close(v) {
      if (closing) return; closing = true; S2.layer.pop(layer, true);   /* v5.57: on screen until done (S2.layer.closeFor) */
      /* v5.57 (eleventh review of v5.57): a close by code while the member drags the sheet (a confirm whose write lands, a
         change of member) ends the drag: the next move stopped the exit spring (sp.set), and the release either left the
         sheet frozen where it was let go (close returns once closing) or sprang it open before it vanished */
      dragging = false;
      /* the page is live again at once, so the fading scrim must not take the next tap (QA motion 2026-11-25: on a phone it
         stayed hit-testable until the spring came to rest, and a tap on a page link 300ms after a close was lost) */
      scrim.style.pointerEvents = "none";
      if (prevFocus && prevFocus.isConnected && prevFocus.focus) prevFocus.focus({ preventScroll: true });   /* keyboard users carry on at once */
      /* v5.57 (sixteenth review of v5.57): a page's onClose that throws is reported and the close still ends. With Reduce
         Motion turned on after the sheet opened, done runs inside close (S2.spring's to ends at once), so the throw left every
         caller mid-walk: the hashchange below skipped S2.route (the address changed, the page was not drawn, and the page
         left's other sheets stayed open), and Escape, S2.confirm and the Inbox's own closes threw into the page */
      var done = function () { S2.layer.gone(layer); if (vv) { vv.removeEventListener("resize", lift); vv.removeEventListener("scroll", lift); } el.remove(); scrim.remove();
        if (opts.onClose) { try { opts.onClose(); } catch (e) { console.error("S2.sheet: the page's onClose failed", e); } }
        /* v5.65: an opener drawn again while the sheet was open, or one that could not take focus at the close (disabled
           while the sheet's write ran), gets it back as a repaint gives it (focusLand: the same control, else its row, its
           container, #page). After the page's onClose, whose own landing stands: focusLand moves only focus that fell to
           BODY, as it does when the sheet leaves with focus inside it. On the same address only: a sheet that ended in a
           visit leaves focus to the visit */
        if (openKey && location.hash === openAt && openPage.isConnected) {
          try { focusLand(openPage, openKey); } catch (e) { console.error("S2.sheet: focus could not be put back on the page after the sheet closed", e); }
        } };
      if (fade) { scrim.style.opacity = ""; scrim.classList.remove("on"); el.classList.remove("open"); timer = setTimeout(done, 220); return; }
      h = el.offsetHeight; sp.onRest = done; sp.to(h, v || 0);     /* exits the way it came in: down */
    }
    /* opts.holdScrim: a sheet mid-task keeps a stray tap above it (review 2026-10-20: the tap that puts a phone keyboard
       away closed the survey mid-way); X, Escape and a flick down still close it */
    scrim.addEventListener("click", function () { if (!(opts.holdScrim && opts.holdScrim())) close(); });
    S2.$("[data-close]", el).addEventListener("click", function () { close(); });
    if (!wide) {   /* direct manipulation: the sheet tracks the finger 1:1 from where it was grabbed */
      var startY = 0, base = 0, hist = [], dragging = false;
      var grip = function (e) {
        if (e.target.closest("button, a, input, select, textarea")) return;
        /* grabbed while it was closing: it is open again under the finger, so the close callback must not fire when the
           spring comes to rest (review 2026-10-19: it sprang back, then vanished) */
        /* v5.57 (tenth review of v5.57): never one of another member's: a sheet the last member closed, still sliding out
           when the next member signed in, stays closed (S2.layer.closeFor makes it inert too). Opened again, it was pushed
           again, so named for the new member, kept by every later closeFor, and its Send, Withdraw and Remove acted for them
           on what was drawn for the last member */
        /* v5.57 (eleventh review of v5.57): nor one closed by a change of page (the hashchange below): opened again, it was
           modal over the next page, its buttons acting on the page left. v5.57 (twelfth review of v5.57): known by that close
           (left), not by the page's name at the grab: S2.route rewrites an old link's address in place (replaceState, no
           hashchange), and the member's own sheet, opened while the link was opening, was refused */
        if (closing && (layer.who !== (S2.session.profileId || null) || layer.left)) return;
        if (closing) { if (fade) { scrim.classList.add("on"); el.classList.add("open"); } shown(); }
        h = el.offsetHeight;
        dragging = true; startY = e.clientY; base = sp.x; hist = [{ y: e.clientY, t: performance.now() }]; sp.stop();
        el.setPointerCapture(e.pointerId);
      };
      var move = function (e) {
        if (!dragging) return;
        var y = base + (e.clientY - startY);
        if (y < 0) y = -S2.rubber(-y, h || 400);     /* soft ceiling instead of a wall */
        sp.set(y); hist.push({ y: e.clientY, t: performance.now() }); if (hist.length > 5) hist.shift();
      };
      var end = function () {
        if (!dragging) return; dragging = false;
        var a = hist[0], b = hist[hist.length - 1], dt = Math.max(1, b.t - a.t), v = (b.y - a.y) / dt * 1000;   /* px/s */
        var rest = sp.x + S2.project(v);
        if (rest > h * 0.5 || v > 900) close(v); else sp.to(0, v);
      };
      [S2.$(".grabber", el), S2.$(".sheet-h", el)].forEach(function (g) { g.addEventListener("pointerdown", grip); });
      el.addEventListener("pointermove", move); el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
    }
    open();
    return { el: el, body: S2.$(".sheet-b", el), close: close };
  };

  /* ---------- toast: enters and leaves the same way, pauses while the tab is hidden ---------- */
  /* the live region exists before the first message (S2.boot), because screen readers often miss one born with its text */
  /* an error is announced at once (role="alert") and stays long enough to read: at least six seconds, longer for a long
     refusal, and a tap closes it (WCAG 2.2.1; audit 2026-11-09: a joined list of refusal reasons left after 2.6 s).
     Both regions share one stack, so a confirmation and an error never overlap */
  function toastRoot() {
    var r = S2.$(".toast-root"); if (r) return r;
    r = document.createElement("div"); r.className = "toast-root"; document.body.appendChild(r);
    ["status", "alert"].forEach(function (role) {
      var x = document.createElement("div"); x.className = "toast-lane"; x.setAttribute("role", role); x.setAttribute("aria-live", role === "alert" ? "assertive" : "polite"); r.appendChild(x);
    });
    return r;
  }
  /* opts (audit 2026-11-09, so the desk's Undo toast is this toast and not a copy): action { label, run } puts one
     text button in the capsule and keeps it six seconds; group names a kind of toast that replaces its own earlier
     one (one Undo at a time); onGone runs when it leaves. Returns { close }. v5.00 (f): sticky keeps it until its action
     or close runs (the "new version" and "new updates" offers, which must not vanish while the reader finishes a form).
     v5.57 (second review of v5.57, the Inbox's Undo): the time stops while the toast holds the pointer or the focus, and
     action.key (a letter) lets Ctrl or Cmd with it take the action of the newest toast that offers it, outside a text
     field: the toast sits at the foot of the page, which a keyboard user could not reach in six seconds.
     v5.57 (third review of v5.57): it listens on window, so a page's own shortcut, which listens on the document, answers
     first, and a key the page took (defaultPrevented) is not taken again. On the document it ran first, and Ctrl+Z on the
     Desk undid an Inbox removal and not the Desk's own edit (desk.js gives way to a key already taken) */
  var keyed = [];
  window.addEventListener("keydown", function (e) {
    if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !e.key || !keyed.length) return;
    var el = e.target, k = e.key.toLowerCase();
    if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;   /* the field's own undo */
    for (var i = keyed.length - 1; i >= 0; i--) if (keyed[i].key === k) { e.preventDefault(); keyed[i].fire(); return; }
  });
  S2.toast = function (msg, kind, opts) {
    opts = opts || {};
    var root = toastRoot(), err = kind === "err", act = !err && opts.action, lane = root.children[err ? 1 : 0];
    if (opts.group) S2.$$('.toast[data-group="' + opts.group + '"]', root).forEach(function (x) { x.remove(); });
    var t = document.createElement(err ? "button" : "div"); t.className = "toast enter" + (err ? " err" : "");
    if (opts.group) t.setAttribute("data-group", opts.group);
    if (err) { t.type = "button"; t.setAttribute("aria-label", msg + ". Close"); }
    var key = act && act.key ? String(act.key).toLowerCase() : "";
    t.innerHTML = (kind === "ok" ? '<span class="toast-ic ok">' + S2.ic("check") + "</span>" : err ? '<span class="toast-ic err">' + S2.ic("x") + "</span>" : "") + "<span>" + S2.esc(msg) + "</span>" +
      (act ? '<button type="button" class="toast-act"' + (key ? ' aria-keyshortcuts="Control+' + key.toUpperCase() + " Meta+" + key.toUpperCase() + '"' : "") + ">" + S2.esc(act.label) + "</button>" +
        (key ? '<span class="sr"> ' + S2.esc(act.label) + " with Control or Command " + key.toUpperCase() + ".</span>" : "") : "");
    lane.appendChild(t); requestAnimationFrame(function () { requestAnimationFrame(function () { t.classList.remove("enter"); }); });
    var left = opts.sticky ? Infinity : err ? Math.max(6000, String(msg).length * 70) : act ? 6000 : 2600, last = performance.now(), timer = 0, gone = false, over = false;
    var entry = key ? { key: key, fire: function () { leave(); act.run(); } } : null;
    if (entry) keyed.push(entry);
    function leave() { if (gone) return; gone = true; clearInterval(timer); if (entry && keyed.indexOf(entry) >= 0) keyed.splice(keyed.indexOf(entry), 1); t.classList.add("leave"); setTimeout(function () { t.remove(); }, 200); if (opts.onGone) opts.onGone(); }
    if (err) t.addEventListener("click", leave);
    if (act) S2.$(".toast-act", t).addEventListener("click", function () { leave(); act.run(); });
    /* v5.57 (third review of v5.57): a pointer that moves on it, not one it appeared under (a toast rises where Remove was just
       pressed, and a pointer resting there held its time until the pointer moved away). The browser updates the hover of an
       element that appears under a still pointer without a pointermove */
    t.addEventListener("pointermove", function () { over = true; });
    t.addEventListener("pointerleave", function () { over = false; });
    timer = setInterval(function () {
      var n = performance.now(); if (!document.hidden && !over && !t.contains(document.activeElement)) left -= n - last; last = n;
      if (left <= 0 || !t.isConnected) leave();
    }, 100);
    return { close: leave };
  };

  /* ---------- the one orchestrated reveal per page ---------- */
  S2.reveal = function (root) {
    var els = S2.$$(".reveal", root);
    els.forEach(function (e, i) { e.style.setProperty("--i", Math.min(i, 6)); });
    requestAnimationFrame(function () { requestAnimationFrame(function () { els.forEach(function (e) { e.classList.add("in"); }); }); });
  };
  /* the ONE way a repainted region skips its entrances (QA motion 2026-11-25; promoted from js/pages/profile.js settle and
     the Control Center's hydrateQuiet): every reveal is shown, and every entrance already started under root (the chart
     draw-ins of S2.charts.hydrate, a page's after() WAAPI calls, CSS keyframes on new markup, a reveal's transition)
     finishes in this frame. getAnimations flushes style first, so it sees them all. An endless one (the live dot's ring,
     a skeleton's shimmer) is left running: finish() throws on an infinite effect. A soft route (the pulse, S2.quietRepaint)
     is an edit, not a visit, so S2.route settles instead of replaying the page (the standing rule: an edit never resets
     the page) */
  S2.settle = function (root) {
    if (!root) return;
    S2.$$(".reveal", root).forEach(function (e) { e.classList.add("in"); });
    if (root.getAnimations) root.getAnimations({ subtree: true }).forEach(function (a) { var t = a.effect && a.effect.getComputedTiming(); if (t && isFinite(t.endTime)) a.finish(); });
  };
  /* numbers that count up when they first appear (stat moments, not every number). The markup already holds the final
     number, so a page that skips this (a soft route) shows the right one */
  S2.countUp = function (root) {
    S2.$$("[data-count]", root).forEach(function (el) {
      var to = parseFloat(el.dataset.count), d = parseInt(el.dataset.dec || "0", 10), suf = el.dataset.suf || "";
      if (S2.reduce.matches) { el.textContent = S2.fmt(to, d) + suf; return; }
      var t0 = performance.now(), dur = 500;   /* QA motion 2026-11-25: inside the half second a page's entrance takes */
      (function tick(t) { var p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 4); el.textContent = S2.fmt(to * e, d) + suf; if (p < 1) requestAnimationFrame(tick); })(t0);
    });
  };

  /* ---------- v5.39: the ONE scroll box (styles: .sbox in ui.css) ----------
     Commissioner, 2026-12-12: "can you fix the scrolling mechanics on the site where it separates the scrolling mechanics
     for the entire page, and the lists inside the page so you dont have to scroll down entire lists just to see items under
     those lists on the same page?" A list that can grow long is drawn inside S2.sbox: past the cap it scrolls inside its own
     box, so whatever sits under it is a short page scroll away; a list under the cap keeps its own height, as before.
     o: key (the box's name on its page, one box per key), label (the region's name for a screen reader), html, and
     optionally id and cls (extra classes, so a table's own wrapper can be the box). Callers escape their own data. A row
     may carry data-row="<stable id>" (a player's id, a message's id): the box then keeps THAT row where the reader had it.
     The region takes the keyboard (tabindex 0) only while it scrolls (sbEdges), so a short list adds no empty tab stop */
  S2.sbox = function (o) {
    return '<div class="sbox' + (o.cls ? " " + o.cls : "") + '"' + (o.id ? ' id="' + S2.esc(o.id) + '"' : "") + ' data-sbox="' + S2.esc(o.key) +
      '" role="region" aria-label="' + S2.esc(o.label) + '">' + (o.html || "") + "</div>";
  };
  /* A box keeps its spot through every repaint, solved once here for every page: a widget's host.innerHTML or outerHTML,
     the router's soft route (the pulse, S2.quietRepaint) and the draft room's Realtime picks all draw new markup, and a new
     box opens at its top. The page holds its place the same way (S2.route keeps window.scrollY); without this a box would
     snap to the top on every repaint, on draft night on every pick. One capture listener notes where each box was scrolled
     to, and one MutationObserver gives that spot back to the box drawn in its place (or to a box whose rows were drawn
     again), in the same task, before the browser paints. With a data-row anchor the row the reader had at the top stays
     there, so a row taken out above them (a player drafted) moves nothing they are reading; without one the box keeps its
     offset. The spots last one visit: a real navigation (S2.route not soft) starts every box at its top, as it does the
     page. A user's own change to a list (a sort, a filter, a search) is a new list, so the page sends that box to its top
     with S2.sbox.top(el), or keys the box by what it shows, so a new list is a new box. A box that stayed in the page and
     was scrolled in the same task as the repaint (a row brought into view at once, the desk's J and K) keeps that scroll; a
     page that scrolls a box drawn anew, or smoothly (Find me's scrollIntoView), first calls S2.sbox.drop(el), or the spot
     given back would undo its scroll */
  var SB = { spots: {}, seen: window.WeakSet ? new WeakSet() : null,
    ro: window.ResizeObserver ? new ResizeObserver(function (es) { es.forEach(function (e) { sbEdges(e.target); }); }) : null };
  /* the first row the reader sees: rows run in reading order, so a binary search reads a handful of positions, not 300 */
  function sbRow(box) {
    var rows = box.querySelectorAll("[data-row]"), top = box.getBoundingClientRect().top, lo = 0, hi = rows.length - 1, hit = null;
    while (lo <= hi) { var mid = (lo + hi) >> 1; if (rows[mid].getBoundingClientRect().bottom > top + 1) { hit = rows[mid]; hi = mid - 1; } else lo = mid + 1; }
    return hit;
  }
  function sbNote(box) {
    var y = box.scrollTop, row = y > 0 ? sbRow(box) : null;
    SB.spots[box.getAttribute("data-sbox")] = { el: box, y: y, row: row ? row.getAttribute("data-row") : null, off: row ? row.getBoundingClientRect().top - box.getBoundingClientRect().top : 0 };
  }
  /* the edge fades follow the scroll (sb-up: rows above, sb-dn: rows below), and the region is a tab stop only while it
     scrolls, either way (a wide table sideways too) */
  /* v6.15 (components-12): the ONE sideways edge. A box wider than its column wears x-more while columns sit past its
     right edge (the kit fades that edge, ui.css: macOS hides the scrollbar, so a number cut short read as the number)
     and x-slid once it has been scrolled (a page draws its pinned column's hairline from that). It was built three
     times (league.js lg-slid and lg-more, today.js td-slid and td-more, desk.js is-clipped) and every other wide table
     had no hint at all. Every scroll box (sbEdges) and every .tbl-wrap on the site gets it now, from the scroll, the
     resize and the repaint this file already watches. It returns whether the box overflows, for a page that pins a
     column only while its table scrolls (today.js raceEdges) */
  S2.edges = function (box) {
    if (!box || !box.classList) return false;
    var over = box.scrollWidth > box.clientWidth + 1;
    box.classList.toggle("x-slid", over && box.scrollLeft > 2);
    box.classList.toggle("x-more", over && box.scrollLeft + box.clientWidth < box.scrollWidth - 2);
    return over;
  };
  /* a .tbl-wrap that is not a scroll box: watched for a resize of the box or of its table (a font that lands late widens
     the columns), since nothing else reads it */
  var XE = { seen: window.WeakSet ? new WeakSet() : null,
    ro: window.ResizeObserver ? new ResizeObserver(function (es) { es.forEach(function (e) { S2.edges(e.target.nodeName === "TABLE" ? e.target.parentNode : e.target); }); }) : null };
  function xeWatch(b) {
    if (!b || !b.isConnected) return;
    var t = b.firstElementChild;
    if (XE.ro && XE.seen) [b, t && t.nodeName === "TABLE" ? t : null].forEach(function (x) { if (x && !XE.seen.has(x)) { XE.seen.add(x); XE.ro.observe(x); } });
    S2.edges(b);
  }
  function sbEdges(box) {
    S2.edges(box);
    var y = box.scrollTop, h = box.scrollHeight - box.clientHeight, w = box.scrollWidth - box.clientWidth;
    box.classList.toggle("sb-on", h > 1);
    box.classList.toggle("sb-up", h > 1 && y > 1);
    box.classList.toggle("sb-dn", h > 1 && y < h - 1);
    if (h > 1 || w > 1) { if (!box.hasAttribute("tabindex")) box.setAttribute("tabindex", "0"); }
    else if (box.getAttribute("tabindex") === "0") box.removeAttribute("tabindex");
  }
  function sbGive(box) {
    var s = SB.spots[box.getAttribute("data-sbox")];
    if (s && s.el === box && box.scrollTop !== s.y) sbNote(box);   /* the same box, moved since: scrolled on purpose, so that stands */
    else if (s && (s.y || box.scrollTop)) {
      var r = s.row ? box.querySelector('[data-row="' + CSS.escape(s.row) + '"]') : null;
      var d = r ? r.getBoundingClientRect().top - box.getBoundingClientRect().top - s.off : s.y - box.scrollTop;
      if (Math.abs(d) >= 1) box.scrollTop += d;   /* no write when nothing moved: a write stops a smooth scroll on its way */
      sbNote(box);
    }
    sbEdges(box);
  }
  S2.sbox.drop = function (el) {
    var box = el && el.closest ? el.closest("[data-sbox]") : null; if (box) delete SB.spots[box.getAttribute("data-sbox")];
    return box;
  };
  S2.sbox.top = function (el) { var box = S2.sbox.drop(el); if (box) { box.scrollTop = 0; sbEdges(box); } };
  S2.sbox.forget = function () { SB.spots = {}; };   /* S2.route, on a real navigation */
  document.addEventListener("scroll", function (e) {
    var b = e.target; if (!b || b.nodeType !== 1) return;
    if (!b.hasAttribute("data-sbox")) { if (b.classList.contains("tbl-wrap")) S2.edges(b); return; }   /* v6.15: a plain table wrapper has only its sideways edge */
    sbNote(b); sbEdges(b);   /* a scroll event comes once a frame at most, while layout is clean, so the reads are cheap */
  }, { capture: true, passive: true });
  if (window.MutationObserver) new MutationObserver(function (recs) {
    var boxes = [], add = function (b) { if (b && boxes.indexOf(b) < 0) boxes.push(b); };
    var wraps = [], addX = function (b) { if (b && wraps.indexOf(b) < 0) wraps.push(b); };   /* v6.15: every .tbl-wrap drawn or drawn into (S2.edges) */
    var each = function (n, f) { if (n.nodeType !== 1) return; if (n.hasAttribute("data-sbox")) f(n); Array.prototype.forEach.call(n.querySelectorAll("[data-sbox]"), f); };
    recs.forEach(function (r) {
      if (r.target.closest) { add(r.target.closest("[data-sbox]")); addX(r.target.closest(".tbl-wrap")); }   /* rows drawn again inside a box that stays */
      Array.prototype.forEach.call(r.addedNodes, function (n) { if (n.nodeType !== 1) return; if (n.classList.contains("tbl-wrap")) addX(n); Array.prototype.forEach.call(n.querySelectorAll(".tbl-wrap"), addX); });
      Array.prototype.forEach.call(r.addedNodes, function (n) { each(n, add); });   /* a box drawn in place of another */
      if (SB.ro) Array.prototype.forEach.call(r.removedNodes, function (n) { each(n, function (b) { if (!b.isConnected) { SB.ro.unobserve(b); if (SB.seen) SB.seen.delete(b); } }); });
    });
    boxes.forEach(function (b) {
      if (!b.isConnected) return;
      if (SB.ro && SB.seen && !SB.seen.has(b)) { SB.seen.add(b); SB.ro.observe(b); }   /* a resize or a font load can change whether it scrolls */
      sbGive(b);
    });
    wraps.forEach(xeWatch);
  }).observe(document.documentElement, { childList: true, subtree: true });   /* the root, so a sheet on the body counts too */

  /* ---------- website furniture shared by every page (review 2026-10-19: five pages drew "About this data" five ways and
     three drew breadcrumbs three ways). Styles: .about and .crumbs in ui.css ---------- */
  /* the ONE sources-and-method disclosure. body: an html string, or an array of html strings (one paragraph each;
     falsy entries are dropped). Callers escape their own data, as with any html they pass */
  /* ---------- the ONE section head (audit 2026-11-09: control, desk, today and league each built their own) ----------
     A kicker (sentence case, the topic), a .d-2 headline and one sentence, with an optional aside on the right (a control,
     a figure or an arrow link). o: kicker (text, escaped) or kh (kicker HTML already escaped); h (text, escaped) or hh (HTML already built from escaped parts); id; lvl
     (heading level, default 2); size (default "d-2"); sm (one step down for a narrow column); p (sentence, HTML);
     aside (HTML); href + link (an arrow link); cls (extra classes on the head); focus (tabindex -1, a focus target
     after a repaint); swap (data-swap on the heading).
     v6.15 (components-18): copyId and pid put an id on the copy and on the sentence, for a page that repaints one of
     them in place, and S2.secHead.copy(o) draws the copy alone for that repaint. With them the profile's and Team HQ's
     own heads and the bid room's, which each wrote this markup again for want of an id, are this one */
  function secCopy(o) {
    var h = "h" + (o.lvl || 2), esc = S2.esc;
    return '<div class="copy"' + (o.copyId ? ' id="' + esc(o.copyId) + '"' : "") + ">" + (o.kh || o.kicker ? '<span class="kicker">' + (o.kh || esc(o.kicker)) + "</span>" : "") +
      "<" + h + ' class="' + (o.size || "d-2") + (o.sm ? " sec-h-sm" : "") + '"' + (o.id ? ' id="' + esc(o.id) + '"' : "") + (o.focus ? ' tabindex="-1"' : "") + (o.swap ? ' data-swap="' + esc(o.swap) + '"' : "") + ">" +
        (o.hh != null ? o.hh : esc(o.h)) + "</" + h + ">" + (o.p ? "<p" + (o.pid ? ' id="' + esc(o.pid) + '"' : "") + ">" + o.p + "</p>" : "") + "</div>";
  }
  S2.secHead = function (o) {
    return '<div class="sec-head' + (o.cls ? " " + o.cls : "") + '">' + secCopy(o) + (o.aside || "") +
      (o.href ? S2.arrow(o.href, S2.esc(o.link)) : "") + "</div>";
  };
  S2.secHead.copy = secCopy;
  /* v6.15 (components-25): the ONE arrow link, "Label >" that goes somewhere. Eight pages each had a helper for it, with
     the arguments in two orders, and two of them did not escape the address. href is plain text (escaped here). label
     is HTML the caller built from escaped parts (the Control Center passes markup). attrs is extra attributes for the
     link, already escaped (the Staff Desk's data-pane, the Control Center's data-cc-go) */
  S2.arrow = function (href, label, attrs) { return '<a class="arrow" href="' + S2.esc(href) + '"' + (attrs || "") + "><span>" + label + "</span>" + S2.ic("chev") + "</a>"; };
  /* ---------- the ONE empty or state box (audit 2026-11-09: the desk's stateBox, the Control Center's .cc-empty and
     Team HQ's .hqx-empty were three designs for "nothing here") ----------
     kind: "none" (nothing to show), "ok" (all clear), "err" (a failure; announced), "lock" (not open to this role),
     "wait" (loading: the small wheel in place of the icon).
     title is plain text; text is HTML the caller built from escaped parts. actions is HTML the caller built (its own
     buttons, as before), or one action or a list of them, { t: label, href } for a link or { t: label, data: { key:
     value } } for a button the page binds by its data-key, which the box draws in the furniture of the page it is on:
     the website button (.btn.site.outline) on a public page, the app's small gray pill in a workspace (QA round 2,
     2026-11-25: every public page's caller had to remember the website button, and the gray pill kept turning up there) */
  function emptyAct(a) {
    var cls = document.documentElement.getAttribute("data-mode") === "app" ? "btn secondary sm" : "btn site outline", d = a.data || {};
    var attrs = Object.keys(d).map(function (k) { return " data-" + k + '="' + S2.esc(d[k]) + '"'; }).join("");
    return a.href != null ? '<a class="' + cls + '" href="' + S2.esc(a.href) + '"' + attrs + ">" + S2.esc(a.t) + "</a>"
      : '<button type="button" class="' + cls + '"' + attrs + ">" + S2.esc(a.t) + "</button>";
  }
  S2.empty = function (kind, title, text, actions) {
    var icon = kind === "err" ? "alert" : kind === "ok" ? "check" : kind === "lock" ? "lock" : "eye";
    if (actions && typeof actions === "object") actions = [].concat(actions).map(emptyAct).join("");
    /* v6.15 (components-1): kind "wait" is a block that is loading. The small wheel stands where the icon goes and the
       box is a status, so a wait no longer wears the eye of "nothing to show" over the words "One moment." */
    return '<div class="empty-state ' + (kind || "none") + '"' + (kind === "err" ? ' role="alert"' : kind === "wait" ? ' role="status"' : "") + '><span class="empty-ic">' + (kind === "wait" ? S2.wheel(true) : S2.ic(icon)) + '</span><div class="empty-t"><p class="t-head">' + S2.esc(title) + "</p>" +
      (text ? '<p class="t-foot">' + text + "</p>" : "") + (actions ? '<div class="empty-acts">' + actions + "</div>" : "") + "</div></div>";
  };
  /* v6.15 (components-9): the ONE busy button, lifted from the Staff Desk (desk.js busyBtn). While a write is out the
     button is disabled (the native disabled, which the focus keeping of v5.66 answers), marked aria-busy and says what
     it is doing, and it takes its own words back when the answer lands. The look is one rule, .btn[aria-busy] in
     ui.css. Not S2.busy: that name is live.js's "is the member in the middle of something" */
  S2.busyBtn = function (b, on, label) {
    if (!b) return;
    if (on) { b.dataset.idle = b.innerHTML; b.disabled = true; b.setAttribute("aria-busy", "true"); b.textContent = label || "Saving…"; }
    else { b.disabled = false; b.removeAttribute("aria-busy"); if (b.dataset.idle != null) { b.innerHTML = b.dataset.idle; delete b.dataset.idle; } }
  };
  /* v6.15 (components-4): the ONE sort arrow on a table heading, a chevron that points down for descending and up for
     ascending (dir "asc"). It was the league table's own (league.js sortIcon, .lg-sort), while the Control Center and a
     profile typed an arrow into a span, training camp kept an always-there span and the trade builder drew one in CSS.
     Styles: .sort-ic in ui.css. It is drawn only on the sorted column, inside the heading's button */
  S2.sortIcon = function (dir) { return '<svg class="sort-ic' + (dir === "asc" ? " up" : "") + '" viewBox="0 0 10 10" aria-hidden="true"><path d="M2.5 3.8L5 6.3l2.5-2.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'; };
  /* a small count drawn as dots (one per item waiting), read aloud by its label; one look on the desk and the Control
     Center (audit 2026-11-09: one drew dots, the other gray bars). cls adds a class (a page's narrow-pane copy) */
  S2.shapes = function (n, label, cls) {
    var s = ""; for (var i = 0; i < n; i++) s += "<i></i>";
    return '<span class="shapes' + (cls ? " " + cls : "") + '" role="img" aria-label="' + S2.esc(label) + '">' + s + "</span>";
  };
  S2.about = function (body, title) {
    var html = Array.isArray(body) ? body.filter(Boolean).map(function (p) { return "<p>" + p + "</p>"; }).join("") : body || "";
    return '<details class="about reveal"><summary><span class="kicker">' + S2.esc(title || "About this data") + '</span><span class="about-x" aria-hidden="true"></span></summary>' +
      '<div class="about-b">' + html + "</div></details>";
  };
  /* breadcrumbs for deep pages: [[href, label], ...]; the LAST entry is the page itself (its href is ignored), so the
     trail always ends where the reader is.
     v6.15 (nav-11): the one way a trail is drawn. cls is the page's own class beside .crumbs (its margins in its
     band), and a crumb's third entry is extra attributes for its link (the Staff Desk's data-pane, which swaps the
     section in place). The desk, the Game desk, a profile and a game each built their own nav, in four more looks */
  S2.crumbs = function (trail, cls) {
    var last = trail.length - 1;
    return '<nav class="crumbs' + (cls ? " " + cls : "") + '" aria-label="Breadcrumb">' + trail.map(function (c, i) {
      return i === last ? '<span aria-current="page">' + S2.esc(c[1]) + "</span>" : '<a href="' + S2.esc(c[0]) + '"' + (c[2] || "") + ">" + S2.esc(c[1]) + '</a><span aria-hidden="true">/</span>';
    }).join("") + "</nav>";
  };

  /* ---------- router + shell ---------- */
  S2.page = function (name, def) { S2.pages[name] = def; };
  S2.go = function (hash) { location.hash = hash; };
  /* the one query parser for S2.parse and S2.alias: a malformed escape is kept as typed and said in the console, never
     thrown (review 2026-11-23: "%E0%A4%A" in an old link stopped the page from routing) */
  function dec(x) { try { return decodeURIComponent(x); } catch (e) { console.warn("S2: a malformed escape in the address was kept as typed:", x); return x; } }
  S2.query = function (s) { var q = {}; (s || "").split("&").forEach(function (kv) { if (!kv) return; var p = kv.split("="); q[dec(p[0])] = dec(p[1] || ""); }); return q; };
  S2.parse = function () {
    var h = (location.hash || "#/today").slice(2), parts = h.split("?"), path = parts[0].split("/");
    return { name: path[0] || "today", arg: path[1] || "", sub: path[2] || "", q: S2.query(parts[1]) };
  };
  /* header v2 (commissioner, 2026-10-23: "Create what you think would be the best for organization and for any future
     expansion", after "I dont see an action center button in the header tab"). ONE map of the site: the desktop bar and
     its menus, the phone menu and the wayfinding in S2.route all read it, so a new page, tab or menu is one line here.
     The league is on the left, what is yours on the right: the bar holds five league items for everyone, then the
     workspaces a person holds, then the Action Center beside search. New pages fold into a menu; the bar does not widen.
     An entry is a page link { id, t, href, here } or a menu { id, t, here, cols }. here: the route names that light it.
     side "work" sits after the divider, "end" in the right-hand cluster; align "end" sets a menu's columns under its
     trigger; count names an S2.nav.info entry for the trigger's badge. A column is { h, lead (big links), wide | fit,
     draw (an S2.nav.draw list above its links), links (an array, or a function read at each open), tabs (a workspace id:
     its page's views) }. A link is { t, href, flow?, type?, small?, arrow?, accent?, info? }. hat and not (on an entry,
     column or link) go through S2.has, and a guest-only link is not: "member".
     v6.15: a menu link to another tab of the workspace already open is drawn in place by the page (S2.route's update
     hook), on the Staff Desk and the Control Center.
     shortcut: Team HQ and You have no update, so the router draws their sections again from the top (hq.js skips the
     entrance itself). Give them one if a section there ever has to keep its place across a menu link */
  /* the current season's page, read each time a link is drawn: a bare "#/season" keeps whatever ?season= the address
     names, so on an archive Register, Own a club, Join the staff and Full calendar opened the archive's season page,
     which counted nobody signed up (health crawl 1, 2026-11-25). A NAV link reads it through a getter (get href) */
  function seasonNow() { return S2.seasonHref(null, "#/season"); }
  /* v6.15: a public page's views as menu links, read from its own page definition at each open (views: [id, tab label,
     full name]), under the full name where the page gives one. key is the page's query word (view or tab) */
  function pageViews(page, key) {
    return function () {
      var v = (S2.pages[page] || {}).views;
      if (!v) { console.error("S2.nav: the " + page + " page lists no views"); return []; }
      return v.map(function (x) { return { t: x[2] || x[1], href: "#/" + page + "?" + key + "=" + x[0] }; });
    };
  }
  S2.WORKSPACES = [["hq", "Team HQ", "office", "Front office"], ["desk", "Staff Desk", "staff", "League staff"], ["control", "Control Center", "commish", "Commissioners"]];
  function heldWorkspaces() { return S2.WORKSPACES.filter(function (w) { return S2.has(w[2]); }); }
  S2.NAV = [
    { id: "today", t: "Today", href: "#/today", here: ["today"] },
    { id: "games", t: "Games", href: "#/games", here: ["games", "game"] },
    /* News came back 2026-11-23 (the cutover list's live features: "go ahead on all of these") */
    { id: "league", t: "League", here: ["standings", "stats", "clubs", "club", "player", "news"], cols: [
      { h: "Explore the league", lead: 1, links: [{ t: "Standings", href: "#/standings" }, { t: "Stats", href: "#/stats" }, { t: "Clubs", href: "#/clubs" }, { t: "News", href: "#/news" }] },
      /* v5.77 (commissioner, 2026-12-17, "Delete them"): one table and no divisions (Rule 8.1), so the Division view is offered only on a season that had them.
         v6.15: the two pages list their own views (js/pages/league.js ST_VIEWS and SX_TABS, each with its full name), and
         these columns read them, as a workspace's tabs are read. The names were typed here a second time and had
         drifted from the tabs', and the no-divisions rule had a copy here: it is the page's own stViews now */
      { h: "Standings", links: pageViews("standings", "view") },
      { h: "Stats", links: pageViews("stats", "tab") },
      { h: "Clubs", fit: 1, draw: "crests", links: [{ t: "League moves", href: "#/clubs?view=moves" }, { t: "Trades", href: "#/clubs?view=moves&kind=trade" }] }] },
    { id: "season", t: "Season", here: ["season", "draft", "bidding", "camp"], cols: [
      /* the current season, then each finished season's archive (QA functional 2026-11-25: "Season 1" opened Season 2's
         page with only its calendar switched, and the real archive was linked from nowhere) */
      { h: "Seasons", lead: 1, links: function () { return seasonLinks().concat([{ t: "Draft room", href: "#/draft" },
        /* Season 2 player market (commissioner, 2026-11-02): the Saturday bid room and the league-wide training camp pool */
        { t: "Bid room", href: "#/bidding" }, { t: "Training camp", href: "#/camp" }]); } },
      { h: "Take part", links: [{ t: "Join with Discord", href: "#/you", not: "member" }, { t: "Register", get href() { return seasonNow(); }, flow: "register", accent: 1 },
        /* only while owner applications are open (QA functional 2026-11-25: after the close the database refuses them) */
        { t: "Own a club", get href() { return seasonNow(); }, flow: "owner", not: "staff", when: function () { return !S2.forms || S2.forms.ownerAppsOpen(); } },
        { t: "Join the staff", get href() { return seasonNow(); }, flow: "staff", not: "staff" },
        /* v4.72: #/pickup-import left the Season menu and claims no tab; the page stays, reached only from the LFG bot's
           lobby rooms (commissioner, 2026-11-30: "The only place a link to that page should be displayed is in the automated discord messages to custom Pickup Game lobby channels") */
        /* v4.95 (FAQ rewrite audit, item 25): this opens the club's own bid board in Team HQ; the public Bid room is the link
           above, so the two never share a name (the camp page calls this one Your bid board too) */
        { t: "Your bid board", href: "#/hq?tab=bidding", hat: "office" }] },
      { h: "Key dates", wide: 1, draw: "dates", links: [{ t: "Full calendar", get href() { return seasonNow(); }, arrow: 1 }] }] },
    { id: "rulebook", t: "Rulebook", href: "#/rulebook", here: ["rulebook"] },
    { id: "work", side: "work", count: "work", here: ["hq", "trade", "desk", "control"],   /* trade: the Team HQ trade builder (js/pages/tradebuild.js) */
      t: function () { var w = heldWorkspaces(); return w.length === 1 ? w[0][1] : "Workspaces"; },
      cols: function () { return heldWorkspaces().map(function (w) { return { h: w[3], lead: 1, tabs: w[0], links: [{ t: w[1], href: "#/" + w[0], info: w[0] }] }; }); } },
    /* the Action Center is back (the live rulebook names it): the door to the league office, beside search. A utility
       menu, so its case types are plain links, not the big type of a destination; your cases sit under the trigger */
    { id: "action", side: "end", align: "end", t: "Action Center", hat: "member", count: "action", here: [], cols: [
      { h: "File a case", links: function () { return S2.caseTypes().map(function (c) { return { t: c[1], href: "#/you?tab=inbox", flow: "case", type: c[0] }; })
        /* a message goes to the member the sender picks, so the door says so (QA functional 2026-11-25: "Message the league
           office" opened a form asking which member to write to). A case is the door to the league office */
        .concat([{ t: "New message", href: "#/you?tab=inbox", flow: "message", small: 1 }]); } },
      { h: "Your cases", wide: 1, draw: "cases", links: [{ t: "All your cases", href: "#/you?tab=inbox&show=cases", arrow: 1 }] }] }
  ];
  /* hats: "member" is anyone signed in; "office" a club's Owner, GM or AGM (and a commissioner); "staff" every staffer
     and a commissioner; "manager" a commissioner or a staffer who HOLDS a committee manager seat now (who may issue a
     suspension, 2026-11-23); "draftbid" a commissioner or the staffer who holds the Draft and Bidding seat now (who may
     pause Saturday bidding and run the draft room); "awards" a commissioner or the staffer who holds the Statistics and
     imports seat now (v5.88: the Staff Desk's Awards pane, commissioner, 2026-12-17: "only visible to the commissioners and
     the statistics manager"; public.awards_desk_may). A seat is the member's own (public.committees.manager_profile_id,
     read at sign-in into S2.session.committees, js/live.js), so moving a seat moves the powers. A display hint: the
     database decides every power. An unknown hat is a mistake, said in the console */
  S2.has = function (hat) {
    var r = S2.state.role;
    if (hat === "member") return r !== "guest";
    if (hat === "office") return r === "office" || r === "commish";
    if (hat === "staff") return r === "staff" || r === "commish";
    if (hat === "manager" || hat === "draftbid" || hat === "awards") {
      if (r === "commish") return true;
      var mine = S2.session.committees || [];
      return r === "staff" && (hat === "manager" ? mine.length > 0 : mine.indexOf(hat === "awards" ? "statistics" : "draft") >= 0);
    }
    if (hat === "commish") return r === "commish";
    console.error("S2.has: no hat named " + hat); return true;
  };
  S2.state = { role: "guest", theme: S2.store.get("theme", "light"), finish: "glacier" };   /* commissioner, 2026-11-23: "I prefer glacier and keep the current fonts shown on the concept site": Glacier is the one finish; a stored Gold or Ember from an earlier visit is ignored */
  /* v5.00 swap (f, 2026-11-24): the role is who is signed in, never a choice on the page or a role kept in storage. The
     order is the current site's (CG.computeRole): a commissioner, then a club seat (league office and club front office
     never overlap, Rule 2.7), then staff, then any signed-in member; the database decides every permission either way */
  S2.roleOf = function (s) {
    if (!s || !s.user) return "guest";
    return s.isCommissioner ? "commish" : s.seat ? "office" : s.isStaff ? "staff" : "player";
  };
  /* hint: the first paint's guess before the session lands (js/live.js: a stored sign-in paints as a member, not a guest).
     S2.roleGuessed says the role on screen is that guess, so an old link whose page depends on the role waits for the
     real one (S2.route) */
  S2.applyRole = function (hint) { S2.state.role = hint || S2.roleOf(S2.session); S2.roleGuessed = !!hint; };
  S2.applyRole();
  /* the look changes in place: every color is a token, so nothing re-renders (review 2026-10-19: a re-render blanked the
     page for four frames, replayed every entrance and dropped focus). An element that scopes the look locally (a dark band
     with data-theme="dark") marks itself data-look-scope and keeps following the chosen finish. Pages that print the
     look (a settings row) listen for "s2:look" on document. */
  /* the status bar wears the header's color. --bar depends on the theme AND the page mode (white site bar, gray workspace
     bar), so it is read again whenever either changes (review 2026-10-19: set once at boot, before S2.route had set the
     mode, it gave a white site header a gray status bar) */
  function syncBar() {
    var m = S2.$('meta[name="theme-color"]'); if (m) m.setAttribute("content", getComputedStyle(document.documentElement).getPropertyValue("--bar").trim());
  }
  /* a theme change cross-fades the whole page in one 200ms view transition (QA motion 2026-11-25: only the body faded, so
     the header and the bands went black on frame one over a body still gray, with gray headlines between). A solid
     cross-fade of the two pictures, no glass. The first paint and Reduce Motion switch at once */
  S2.applyLook = function () {
    var r = document.documentElement, st = S2.state, was = r.getAttribute("data-theme");
    /* everything that reads the new look runs inside the switch, so the status bar and the chart ink read the new colors */
    var go = function () {
      r.setAttribute("data-theme", st.theme); r.setAttribute("data-finish", st.finish);
      S2.$$("[data-look-scope]").forEach(function (e) { e.setAttribute("data-finish", st.finish); });
      syncBar();
      S2.charts && S2.charts.ink(document);
      document.dispatchEvent(new CustomEvent("s2:look", { detail: { theme: st.theme, finish: st.finish } }));
    };
    /* -> a promise that settles once the new look is applied (a caller that measures it waits for it) */
    if (was && was !== st.theme && document.startViewTransition && !S2.reduce.matches) return document.startViewTransition(go).updateCallbackDone;
    go(); return Promise.resolve();
  };
  function paras(x) { return (Array.isArray(x) ? x : x ? [x] : []).filter(Boolean).map(function (t) { return '<p class="lk-why">' + S2.esc(t) + "</p>"; }).join(""); }
  /* a door this reader does not hold: who may use it and the rule behind it, then Close. v5.00 swap (i3f, 2026-11-25): a
     plain statement; the concept's View as and Carry on are gone (the role is who is signed in), and the database decides
     every permission whatever the page shows. o: { title, who: "A club's Owner, GM or AGM", why: rule text (string or array) } */
  S2.locked = function (o) {
    o = o || {};
    var sh = S2.sheet({ title: o.title || "Not open to you", html: '<div class="lk"><p class="lk-who"><span class="kicker">Who may do this</span><span class="lk-whot">' +
      S2.esc(o.who || "Another member") + "</span></p>" + paras(o.why) + '<div class="fl-actions"><button type="button" class="btn secondary" data-lk data-autofocus>Close</button></div></div>' });
    S2.$("[data-lk]", sh.el).addEventListener("click", function () { sh.close(); });
    return sh;
  };
  /* ---------- the ONE confirm sheet (audit 2026-11-09: core, the desk and the Control Center each built their own, and
     all three put focus on the action). Focus lands on the SAFE button, as Apple's alerts do: Return or Space never runs
     a destructive or rule-breaking action by accident.
     o: { title; why (string or array, escaped); html (more HTML, already escaped); ok (the action's label); cancel
     (default "Cancel"); danger (red action); note (HTML under the buttons); open (a page's own sheet opener, for its
     focus return; default S2.sheet); onOk(sh) (return false to keep the sheet open); onClose(ok) } */
  S2.confirm = function (o) {
    var done = false, open = o.open || S2.sheet;
    var sh = open({ title: o.title, label: o.title, who: o.who, onClose: function () { if (o.onClose) o.onClose(done); },
      html: '<div class="cf">' + paras(o.why) + (o.html || "") + '<div class="fl-actions cf-acts"><button type="button" class="btn' + (o.danger ? " danger" : "") + '" data-cf="ok">' + S2.esc(o.ok || "Confirm") + "</button>" +
        '<button type="button" class="btn secondary" data-cf="no" data-autofocus>' + S2.esc(o.cancel || "Cancel") + "</button></div>" + (o.note || "") + "</div>" });
    sh.el.addEventListener("click", function (e) {
      var b = e.target.closest("[data-cf]"); if (!b) return;
      if (b.dataset.cf === "no") { sh.close(); return; }
      done = true; if (!o.onOk || o.onOk(sh) !== false) sh.close(); else done = false;
    });
    return sh;
  };
  /* the site footer (league website v2): the sitemap, the league office, the Discord door and the small print */
  S2.footer = function () {
    var col = function (h, links) { return '<div class="foot-col"><span class="foot-h">' + h + "</span>" + links.map(function (l) { return '<a href="' + l[1] + '"' + (l[2] ? ' data-flow="' + l[2] + '"' : "") + ">" + l[0] + "</a>"; }).join("") + "</div>"; };
    var G = {}; S2.navGroups().forEach(function (g) { G[g.id] = g; });
    var top = function (id) { var g = G[id]; return g && g.href ? [[g.label, g.href]] : []; };
    /* v6.06: a column whose links are a function (the Season menu's first) is read too. It was skipped, so the footer
       never offered the Draft room, the Bid room or Training camp */
    var links = function (id, i) { var c = G[id] && G[id].cols && G[id].cols[i]; return c ? colLinks(G[id], c).map(function (l) { return [l.t, l.href, l.flow]; }) : []; };   /* colLinks: the menu's own reading of a column */
    /* the clubs counted from the league read (QA round 2, 2026-11-25: "Eight clubs" was typed in, and would have outlived an
       added franchise); a read with no clubs leaves the count out rather than saying "No clubs" */
    var nc = S2.M && Array.isArray(S2.M.clubsNow) ? S2.M.clubsNow.length : 0, cw = S2.words(nc);   /* v5.11: the current season's clubs */
    var nSeasons = seasonLinks().length;   /* v6.06: the Season menu's first column opens with these (the season, then each archive) */
    return '<footer class="site-foot" data-theme="dark" data-look-scope><div class="foot-in">' +
      '<div class="foot-brand">' + S2.mark(40) + '<p class="d-2">Chel Gaming<br>Hockey League</p><p class="foot-line">Competitive 6v6 EA Sports NHL. ' +
        (nc ? cw.charAt(0).toUpperCase() + cw.slice(1) + (nc === 1 ? " club" : " clubs") + ", one league office" : "One league office") + ", every line counted.</p>" +
        '<span data-foot-door>' + footDoor() + "</span></div>" +
      '<div class="foot-cols">' +
        /* drawn from S2.NAV through may(), so the footer never offers a door the menu hides from this role (audit
           2026-11-09: it showed Own a club and Join the staff to staff, and its File a case went somewhere else) */
        /* v6.06: Players and Awards are Stats tabs, so they sit under League (they were typed in under League office),
           and the Season column carries the season's own pages after the season itself. Both are read from the menu.
           The archives stay in the menu only, as before */
        col("League", top("today").concat(top("games"), links("league", 0), links("league", 2).filter(function (l) { return /tab=(players|awards)$/.test(l[1]); }))) +
        col("Season", links("season", 0).filter(function (l, i) { return !i || i >= nSeasons; }).concat(links("season", 1))) +
        col("League office", top("rulebook").concat(G.action ? [["File a case", "#/you?tab=inbox", "case"]] : [])) +
      "</div></div>" +
      /* the small print. Commissioner, 2026-10-21, for the concept only: "Keep the fact that none of the edits on the
         concept site actually change anything for the actual league on the current site". That note and the concept's
         About link are gone (i2 hid them on the real site, i3f deleted them): everything done here changes the league */
      /* Terms and Privacy wrap as a pair (QA phone 2026-11-25: at 390 and 430 Privacy dropped alone onto a second line) */
      '<div class="foot-small"><span>Chel Gaming Hockey League</span><span>All times Eastern</span><span class="foot-legal"><a href="#/terms">Terms</a><a href="#/privacy">Privacy</a></span></div></footer>';
  };
  /* the footer's Discord door, only where it is the reader's next step (QA visual 2026-11-25: every signed-in member was
     asked to join a server most are already in): a guest joins with Discord (the header's and the hero's words, since it
     opens the sign-in), and a member the league reads as outside the server is sent to the re-check in Settings. Website
     furniture wears the website button (review 2026-10-19) */
  function footDoor() {
    if (!S2.has("member")) return '<a class="btn site discord" href="#/you">Join with Discord</a>';
    var pr = S2.auth && S2.auth.profile;
    return pr && pr.in_guild === false ? '<a class="btn site discord" href="#/you?tab=settings">Join the Discord</a>' : "";
  }
  /* ---------- the announcement strip (QA visual and functional 2026-11-25: it was a literal "Season 2 · Sign-ups are open
     · Sign up" on every page for every role, never read from the calendar, and it opened the sign-up form for members
     already signed up). ONE reading of the season taking sign-ups (S2.forms.regSeason: the seasons row with
     registration_open) and its dates against the moment the league was read (M.now, as the Today band reads it):
     - signed up for it: "You are signed up" and the next date (the draft, then puck drop), to their sign-up, never the form;
     - not signed up (or a guest): before signup_deadline_at the day sign-ups close; after it, late sign-ups join the
       training camp pool (the rulebook's cutoff is for the draft, not a close); the strip opens the sign-up form;
       v6.20: read from M.signupWindow, and a season with no cutoff yet says sign-ups are open. With no date it called every
       sign-up late, which Season 3's first day would have said (its row opens at the movement deadline with no dates);
     - on another season's page the member's sign-up is not in the read, so the strip links the season without the form;
     - no season taking sign-ups: the next date of the current season, or no strip.
     S2.paintChrome repaints it in place on every route and soft repaint, and after a filed sign-up; never the router */
  S2.stripHtml = function () {
    var M = S2.M, F = S2.forms; if (!M || !F || !M.etDate) return "";
    var now = (M.now || new Date()).getTime(), fut = function (iso) { return iso && Date.parse(iso) > now ? iso : null; };
    var nextOf = function (s) { var d = fut(s.draft_at), p = fut(s.starts_at); return d ? "Draft " + M.etDate(d) : p ? "Puck drop " + M.etDate(p) : ""; };
    var strip = function (s, line, go, href, flow) {
      return '<a class="topstrip" href="' + S2.esc(href) + '"' + (flow ? ' data-flow="' + flow + '"' : "") + "><span>" + S2.esc(s.name || "Season " + s.number) + '</span><span class="dot" aria-hidden="true"></span><span>' +
        S2.esc(line) + '</span><span class="go">' + S2.esc(go) + S2.ic("chev") + "</span></a>";
    };
    var s = F.regSeason();
    if (s) {
      var mine = S2.has("member") ? F.signedUp() : false, w = M.signupWindow(s.number);
      var line = w.late ? "Late sign-ups join the training camp pool" : w.last ? "Sign-ups close " + M.etDate(w.last) : "Sign-ups are open";
      if (mine) return strip(s, "You are signed up", nextOf(s) || "Your sign-up", "#/you?tab=season");
      if (mine == null) return strip(s, line, "See the season", S2.seasonHref(null, "#/season"));
      return strip(s, line, "Sign up", seasonNow(), "register");
    }
    var cur = currentSeason(), nx = cur ? nextOf(cur) : "";
    return nx ? strip(cur, nx, "See the season", S2.seasonHref(null, "#/season")) : "";
  };
  /* the parts of the shell that follow the league and the session, repainted in place when they changed (S2.route runs
     it on every route and every soft repaint; a filed sign-up and a Discord re-check run it too) */
  S2.paintChrome = function () {
    var host = S2.$("#stripHost"), html = call(S2.stripHtml, "the announcement strip");
    if (host && html != null && host.innerHTML !== html) {
      var had = host.contains(document.activeElement); host.innerHTML = html;
      /* v5.71: a strip that goes while it holds focus (the calendar moved past what it announced) left nothing to land on,
         so focus fell to BODY and the next Tab started over at the top of the document. Focus goes to the next stop, the
         header's brand link, as the footer door's goes to the footer's first link (v5.65) */
      if (had) { var a = S2.$(".topstrip", host) || S2.$("#navbar .brand"); if (a) a.focus({ preventScroll: true }); }
    }
    /* v5.65: the footer's Discord door keeps focus the same way, scoped to the footer (outside #page, so the router's
       keeping never saw it): a member who signs in from the door, or is read back into the server, had focus on the door
       when it changed or went, and it fell to BODY. Focus goes to the new door, else the footer's first link, the next stop */
    var door = S2.$("[data-foot-door]"), d = footDoor();
    if (door && door.innerHTML !== d) S2.keepFocus(function () { door.innerHTML = d; }, door.closest(".site-foot") || door);
  };
  document.addEventListener("s2:filed", function (e) { if (e.detail && e.detail.flow === "register") S2.paintChrome(); });
  /* the phone and tablet menu: a full-screen panel under the header (Apple.com), links arrive in a short stagger */
  S2.menu = function (open) {
    var m = S2.$("#siteMenu"), b = S2.$("#menuBtn"); if (!m || !b) return;
    if (open == null) open = m.hidden;
    b.setAttribute("aria-expanded", String(open)); b.setAttribute("aria-label", open ? "Close menu" : "Menu");
    document.documentElement.classList.toggle("menu-open", open);
    /* the menu is modal: Tab and VoiceOver stay inside it, not in the page hidden behind it (review 2026-10-19). Not
       S2.layer, which inerts #app, and #app holds the menu and the header with its close button */
    [S2.$("#page"), S2.$(".site-foot"), S2.$(".topstrip")].forEach(function (e) { if (e) e.inert = open; });
    /* the panel starts where the header ends: below the announcement strip when the page sits at the top */
    var nb = S2.$("#navbar"); if (nb) m.style.top = Math.max(0, nb.getBoundingClientRect().bottom) + "px";
    if (open) { m.hidden = false; requestAnimationFrame(function () { m.classList.add("on"); var f = S2.$("#smRoot .sm-a", m); f && f.focus({ preventScroll: true }); }); }
    else { m.classList.remove("on"); setTimeout(function () { if (!m.classList.contains("on")) { m.hidden = true; smReset(); } }, S2.reduce.matches ? 0 : 220); }
  };

  /* ---------- header v2 menus: S2.NAV drawn as WAI-ARIA disclosure navigation (buttons with aria-expanded, never
     role="menu"). One solid band in the bar's own color grows out of the bar's edge and each panel is clipped to that
     same edge, so the surface and its content move as one (transform and clip-path only, no glass). A mouse opens a
     menu after 150ms of intent and moves between menus in 60ms; a click or tap pins it; a keyboard open never animates.
     Not modal: the page stays live under a light dim. ---------- */
  S2.nav = { info: {}, draw: {} };
  /* the Workspaces trigger counts what waits in every workspace this role holds, each workspace's own count (hq.js
     wsInfo), so staff see their queue from any page (audit 2026-11-09: only the Action Center carried a badge) */
  S2.nav.info.work = function () {
    var n = heldWorkspaces().reduce(function (a, w) { var f = S2.nav.info[w[0]], o = f ? f() : null; return a + ((o && o.n) || 0); }, 0);
    return { n: n, label: n === 1 ? "1 item waiting" : n + " items waiting" };
  };
  var HATS = { member: 1, office: 1, staff: 1, commish: 1 };
  /* S2.has answers true for a hat it does not know, so a typo would show a door to everyone: refuse it, loudly */
  /* when (on a link): a condition read at each draw, for a door that opens and closes with the calendar */
  function may(o) {
    var bad = [o.hat, o.not].filter(function (h) { return h && !HATS[h]; });
    if (bad.length) { console.error("S2.NAV: no hat named " + bad.join(", ")); return false; }
    return (!o.hat || S2.has(o.hat)) && (!o.not || !S2.has(o.not)) && (!o.when || !!call(o.when, "a link's condition"));
  }
  /* the league's seasons (the league read's seasons rows), newest first */
  function seasonRows() { var c = S2.M && S2.M.control; return (c ? c.seasons.map(function (s) { return s.settings; }) : []).filter(Boolean).sort(function (a, b) { return b.number - a.number; }); }
  /* v5.25 (commissioner, 2026-12-10: "the pages should follow the season currently running. If it is the off season, the
     pages should show the previous season until the new owners have been set, then it should move to the upcoming
     season"): two seasons, each the model's one reading, never a second rule here (this file kept its own "active, else
     the nearest upcoming" until v5.25).
       siteSeason     the season a bare address opens on (M.siteSeason, the database's site_season_number())
       currentSeason  the season every write acts on (M.currentSeason, current_season_id()); a door that writes reads it
     They differ only between seasons, before the next season's owners are set */
  function rowFor(n) { return seasonRows().filter(function (s) { return s.number === n; })[0] || null; }
  function currentSeason() { var m = S2.M; return m ? rowFor(m.currentSeason) : null; }
  function siteSeason() { var m = S2.M; return m ? rowFor(m.siteSeason) : null; }
  S2.currentSeason = currentSeason;   /* -> the seasons row (settings) writes act on */
  S2.siteSeason = siteSeason;   /* -> the seasons row (settings) a bare address opens on */
  /* where a write's season is on screen, for a refusal that sends the reader there: the bare address, or ?season=n
     between seasons, when the bare address shows the season just finished */
  /* v6.06: a whole sentence a member can follow (it read "open Team HQ without ?season in the address"). The Season
     menu's first link is the season a bare address opens on (seasonLinks, below). Between seasons the season a write
     acts on has no menu link yet, so the address is still named there */
  S2.currentSeasonAt = function () {
    var c = currentSeason(), s = siteSeason(), n = c ? c.name || "Season " + c.number : "the current season";
    return !c || (s && s.number === c.number) ? "Open " + n + " from the Season menu, then try again." : "Add ?season=" + c.number + " to the address, then try again.";
  };
  function seasonLinks() {
    var cur = siteSeason(), out = [{ t: cur ? cur.name || "Season " + cur.number : "This season", href: S2.seasonHref(null, "#/season") }];
    /* v5.25: the season a bare address shows is not listed again as an archive (between seasons it is a complete one) */
    seasonRows().filter(function (s) { return s.status === "complete" && !(cur && s.number === cur.number); }).forEach(function (s) { out.push({ t: (s.name || "Season " + s.number) + " archive", href: S2.seasonHref(s.number, "#/standings") }); });
    return out;
  }
  function call(f, what) { try { return f(); } catch (e) { console.error("S2.nav: " + what + " failed", e); return null; } }
  function later(fn, ms) { clearTimeout(NAV.t); NAV.t = setTimeout(fn, ms); }
  function navReset() { clearTimeout(NAV.t); clearTimeout(NAV.hide); NAV.id = null; NAV.by = null; NAV.pinned = false; NAV.press = false; document.documentElement.classList.remove("nav-open"); }
  /* the map resolved for the role now viewing: labels and columns that are functions are read, gated entries dropped */
  S2.navGroups = function () {
    return S2.NAV.filter(may).map(function (g) {
      var cols = typeof g.cols === "function" ? call(g.cols, g.id + " columns") || [] : g.cols;
      return { id: g.id, href: g.href, here: g.here || [], side: g.side, align: g.align, count: g.count,
        label: typeof g.t === "function" ? call(g.t, g.id + " label") || g.id : g.t, cols: cols ? cols.filter(may) : null };
    }).filter(function (g) { return g.href || (g.cols && g.cols.length); });
  };
  function navGroup(id) { return S2.navGroups().filter(function (g) { return g.id === id; })[0] || null; }
  /* a workspace's tabs come from its own page definition (views), so a new tab shows in the menu by itself; the first
     view is the bare route, which the workspace's big link already is. v5.88: a view may name a hat (its third entry),
     and only a reader who wears it sees that tab (the Staff Desk's Awards pane: S2.has("awards")) */
  function navTabs(ws) {
    var v = (S2.pages[ws] || {}).views;
    if (!v) { console.error("S2.nav: the " + ws + " page lists no views"); return []; }
    return v.slice(1).filter(function (x) { return !x[2] || S2.has(x[2]); }).map(function (x) { return { t: x[1], href: "#/" + ws + "?tab=" + x[0], small: 1 }; });
  }
  /* v6.15: a column's links as this role sees them: its own (an array, or a function read at each call), gated by may(),
     then its workspace's tabs. ONE reading for the menu, the footer and the search (S2.navIndex, below). Each read a
     column its own way, and the footer skipped a column whose links are a function */
  function colLinks(g, c) {
    return (typeof c.links === "function" ? call(c.links, g.id + " links") || [] : c.links || []).filter(may).concat(c.tabs ? navTabs(c.tabs) : []);
  }
  /* v6.15 (commissioner, 2026-12-22: "Make sure nothing on the site looks bolted on", "Items like extra menus added or ways
     different items are used can be checked first"): the search's page rows, built from this one map and each workspace's
     own views for the role now viewing, so what the menus offer is what the search finds, under the same name. The
     search kept a list of its own in js/model.js, typed by hand, and it had drifted: no Your season, Front office,
     Availability, Transactions, Newsroom or Staff tab, no League moves, Register, Own a club or Join the staff, an
     Applications tab offered to staff who have none, and second names for doors the menu already named ("Stat leaders",
     "Roster and cap", "Games desk", "Awards desk", "Clubs (Control Center)", "Your inbox").
     -> [{ label, hint, href, flow, type }], in the map's order. hint is where the row lives: "Page" for a page on the bar
     or a menu's lead column, the workspace's name for a workspace and its tabs, else the column's heading. A door that
     opens a form (flow) is a row too, and the palette opens that form. An arrow link is its menu's own page (the Action
     Center's "All your cases"), so it takes the menu's name, and it is left out when that page already has a row (the
     Season menu's "Full calendar"). extra: pages the map does not hold ([label, href]), added unless a row has the address */
  S2.navIndex = function (extra) {
    var out = [], at = function (href) { return out.some(function (x) { return x.href === href && !x.flow; }); };
    var add = function (label, hint, l) { out.push({ label: label, hint: hint, href: l.href, flow: l.flow || null, type: l.type || null }); };
    S2.navGroups().forEach(function (g) {
      if (g.href) return add(g.label, "Page", g);
      g.cols.forEach(function (c) {
        var ws = c.tabs ? S2.WORKSPACES.filter(function (w) { return w[0] === c.tabs; })[0] : null;
        colLinks(g, c).forEach(function (l) {
          if (l.arrow) { if (!at(l.href)) add(g.label, c.h, l); }
          else add(l.t, ws ? ws[1] : c.lead ? "Page" : c.h, l);
        });
      });
    });
    (extra || []).forEach(function (x) { if (!at(x[1])) add(x[0], "Page", { href: x[1] }); });
    /* You's own sections, from its page definition as a workspace's are (js/pages/you.js) */
    if (S2.has("member")) ((S2.pages.you || {}).views || []).forEach(function (v) { add(v[1], "You", { href: "#/you?tab=" + v[0] }); });
    return out;
  };
  function navLink(l, big) {
    var cls = l.arrow ? "arrow" : big && !l.small ? "big" : "nav-s" + (l.accent ? " accent" : ""), info = null;
    if (l.info) { var f = S2.nav.info[l.info]; if (!f) console.error("S2.nav: no info named " + l.info); info = f ? call(f, "the " + l.info + " info") : null; }
    var sub = info ? [info.sub, info.n ? info.label : ""].filter(Boolean).join("\u00a0· ") : "";   /* a wrap never starts a line with the dot */
    return '<li><a class="' + cls + '" href="' + S2.esc(l.href) + '"' + (l.flow ? ' data-flow="' + S2.esc(l.flow) + '"' + (l.type ? ' data-type="' + S2.esc(l.type) + '"' : "") : "") + ">" +
      (l.arrow ? "<span>" + S2.esc(l.t) + "</span>" + S2.ic("chev") : '<span class="nav-lt">' + S2.esc(l.t) + "</span>" + (sub ? '<span class="nav-sub">' + S2.esc(sub) + "</span>" : "")) + "</a></li>";
  }
  /* titled: the id of a heading already naming a menu's ONLY column (a phone level), so that column prints no heading of its own */
  function navCols(g, where, titled) {
    return '<div class="nav-cols' + (g.align === "end" ? " end" : "") + '">' + g.cols.map(function (c, i) {
      var hid = titled || "navH-" + where + "-" + g.id + "-" + i, body = "";
      var links = colLinks(g, c);
      if (c.draw) {
        var f = S2.nav.draw[c.draw];
        if (!f) console.error("S2.nav: no list named " + c.draw);
        body = f ? call(function () { return f(where); }, "the " + c.draw + " list") : null;
        if (body == null) body = '<p class="nav-empty">This list could not be drawn. Reload the page and try again.</p>';
      }
      return '<div class="nav-col' + (c.lead ? " lead" : "") + (c.wide ? " wide" : "") + (c.fit ? " fit" : "") + '">' + (titled ? "" : '<p class="nav-h" id="' + hid + '">' + S2.esc(c.h) + "</p>") + body +
        (links.length ? '<ul aria-labelledby="' + hid + '">' + links.map(function (l) { return navLink(l, c.lead); }).join("") + "</ul>" : "") + "</div>";
    }).join("") + "</div>";
  }
  /* you are here, inside a menu: worked out at each open, because in-page tabs change the address with replaceState and
     never run S2.route. The exact address first, else the first big link to the page showing */
  function navMark(root) {
    var at = location.hash || "#/today", name = S2.parse().name, links = S2.$$("a[href]:not([data-flow]):not(.arrow):not(.nav-req)", root);
    var hit = links.filter(function (a) { return a.getAttribute("href") === at; });
    if (!hit.length) hit = links.filter(function (a) { return a.classList.contains("big") && a.getAttribute("href").slice(2).split(/[?\/]/)[0] === name; }).slice(0, 1);
    hit.forEach(function (a) { a.setAttribute("aria-current", "page"); });
  }
  var COUNT = '<span class="nav-count" aria-hidden="true" hidden></span><span class="sr nav-cnt-sr"></span>';
  function navItem(g, tag) {
    var here = ' data-here="' + g.here.join(" ") + '"';
    if (g.href) return "<" + tag + '><a class="nav-a" href="' + g.href + '"' + here + '><span class="nav-l">' + S2.esc(g.label) + "</span></a></" + tag + ">";
    return "<" + tag + ' class="nav-g' + (g.side === "work" ? " work" : "") + '"><button type="button" class="nav-t" id="navT-' + g.id + '" data-g="' + g.id + '"' + here +
      (g.count ? ' data-count="' + g.count + '"' : "") + ' aria-expanded="false" aria-controls="navP-' + g.id + '"><span class="nav-l">' + S2.esc(g.label) + "</span>" + (g.count ? COUNT : "") +
      S2.chev().replace('class="chev"', 'class="chev nav-caret"') + '</button><div class="nav-p" id="navP-' + g.id + '" hidden></div></' + tag + ">";
  }
  /* the phone menu's root rows: a page is a link, a menu is a button that opens its own level (apple.com) */
  function smRow(g, i) {
    var sd = ' style="--sd:' + Math.min(150, 25 * i) + 'ms"', here = ' data-here="' + g.here.join(" ") + '"';
    if (g.href) return '<a class="sm-a" href="' + g.href + '"' + here + sd + ">" + S2.esc(g.label) + "</a>";
    return '<button type="button" class="sm-a sm-g" data-g="' + g.id + '"' + here + (g.count ? ' data-count="' + g.count + '"' : "") + ' aria-expanded="false" aria-controls="smL-' + g.id + '"' + sd +
      "><span>" + S2.esc(g.label) + "</span>" + (g.count ? COUNT : "") + S2.chev() + "</button>";
  }
  /* how: "hover" (a mouse resting on the trigger), "click" (pins it) or "key" (no motion) */
  S2.nav.open = function (id, how) {
    clearTimeout(NAV.t);
    var nb = S2.$("#navbar"), fly = S2.$("#navFly"), band = fly && S2.$(".nav-band", fly), dim = S2.$("#navDim"), p = S2.$("#navP-" + id), t = S2.$("#navT-" + id), g = navGroup(id), was = NAV.id;
    if (!nb || !band || !dim || !p || !t || !g) { console.error("S2.nav.open: the header has no menu named " + id); return; }
    if (how !== "hover") NAV.pinned = true; else if (!was) NAV.pinned = false;
    if (was !== id || how !== "hover") NAV.by = how;   /* how THIS menu came open: a click on one a hover opened pins it, never closes it */
    if (was === id) return;
    clearTimeout(NAV.hide);
    /* Apple: start from the presentation value. The surface's height on screen now, so a switch or a reopen mid-close
       grows or shrinks from where it is instead of jumping */
    var x = fly.hidden ? 0 : Math.max(0, band.getBoundingClientRect().bottom - fly.getBoundingClientRect().top);
    S2.$$(".nav-t", nb).forEach(function (o) { if (o !== t) o.setAttribute("aria-expanded", "false"); });
    S2.$$(".nav-p", nb).forEach(function (o) { if (o !== p) { o.classList.remove("on"); o.hidden = true; } });
    p.innerHTML = navCols(g, "bar"); navMark(p);   /* drawn at each open, so counts and cases are never stale */
    nb.classList.toggle("fly-kb", how === "key"); nb.classList.toggle("fly-swap", x > 0);
    fly.hidden = false; dim.hidden = false; p.hidden = false; p.inert = false;
    /* one read: the start styles commit here, so every change below transitions (no requestAnimationFrame, which stalls
       in a hidden window) */
    var h = p.offsetHeight;
    if (x > 0 && how !== "key" && !S2.reduce.matches) {   /* both from the measured edge, so the band never runs ahead of the panel's clip */
      band.style.transition = "none"; band.style.transform = "translateY(calc(" + x + "px - 100%))";
      p.style.transition = "none"; p.style.clipPath = "inset(0 0 " + Math.max(0, h - x) + "px 0)";
      p.getBoundingClientRect(); band.style.transition = ""; p.style.transition = ""; p.style.clipPath = "";
    }
    band.style.transform = "translateY(calc(" + h + "px - 100%))";
    p.classList.add("on"); dim.classList.add("on"); document.documentElement.classList.add("nav-open");
    t.setAttribute("aria-expanded", "true");
    NAV.id = id; NAV.y = window.scrollY;
  };
  S2.nav.close = function (instant) {
    clearTimeout(NAV.t);
    var id = NAV.id; if (!id) return;
    var nb = S2.$("#navbar"), fly = S2.$("#navFly"), band = fly && S2.$(".nav-band", fly), dim = S2.$("#navDim"), p = S2.$("#navP-" + id), t = S2.$("#navT-" + id);
    NAV.id = null; NAV.by = null; NAV.pinned = false;
    document.documentElement.classList.remove("nav-open");
    if (t) t.setAttribute("aria-expanded", "false");
    if (nb) { nb.classList.toggle("fly-kb", !!instant); nb.classList.remove("fly-swap"); }
    if (p && t && p.contains(document.activeElement)) t.focus({ preventScroll: true });   /* a scroll or resize close never drops focus to the page's top */
    if (p) { p.classList.remove("on"); p.inert = true; }   /* a fast Tab never lands in a closing panel */
    if (dim) dim.classList.remove("on");
    if (band && !S2.reduce.matches) band.style.transform = "";   /* Reduce Motion: the surface keeps its height while it fades */
    function done() { if (p) p.hidden = true; if (NAV.id) return; if (fly) fly.hidden = true; if (dim) dim.hidden = true; if (band) band.style.transform = ""; }
    clearTimeout(NAV.hide);
    /* an instant close commits its end state, then lets the bar's own hover motion back (fly-kb would freeze it) */
    if (instant) { done(); if (nb) { void nb.offsetWidth; nb.classList.remove("fly-kb"); } } else NAV.hide = setTimeout(done, S2.reduce.matches ? 150 : 180);
  };
  /* the badges on the triggers (bar and phone menu); a page calls it when what they count changes */
  S2.nav.sync = function () {
    S2.$$("#navbar [data-count], #siteMenu [data-count]").forEach(function (b) {
      var name = b.dataset.count, f = S2.nav.info[name], o = f ? call(f, "the " + name + " count") : null;
      if (!f) console.error("S2.nav.sync: no count named " + name);
      var n = (o && o.n) || 0, c = S2.$(".nav-count", b), s = S2.$(".nav-cnt-sr", b);
      c.textContent = n ? String(n) : ""; c.hidden = !n; s.textContent = n ? ", " + o.label : "";
    });
  };
  /* the phone menu's levels: the root slides left and the menu's own level comes in from the right; Back mirrors it */
  function smDrill(id) {
    var m = S2.$("#siteMenu"), root = S2.$("#smRoot"), lv = S2.$("#smL-" + id), b = S2.$('.sm-g[data-g="' + id + '"]', m), g = navGroup(id);
    if (!lv || !g || !b) { console.error("S2.menu: no menu named " + id); return; }
    /* a menu with one column (a single workspace) is titled by that column, so its name is not printed twice in a row */
    var solo = g.cols.length === 1;
    lv.innerHTML = '<button type="button" class="sm-back" aria-label="Back to the menu">' + S2.chev() + 'Menu</button><p class="sm-title" id="smT-' + id + '" tabindex="-1">' + S2.esc(solo ? g.cols[0].h : g.label) + "</p>" +
      navCols(g, "menu", solo ? "smT-" + id : null);
    navMark(lv); lv.hidden = false; lv.inert = false; lv.className = "sm-level right"; void lv.offsetWidth;
    lv.className = "sm-level on"; root.className = "sm-level left"; root.inert = true;
    b.setAttribute("aria-expanded", "true"); m.scrollTop = 0; S2.$(".sm-title", lv).focus({ preventScroll: true });
    setTimeout(function () { if (root.classList.contains("left")) root.hidden = true; }, S2.reduce.matches ? 0 : 240);
  }
  function smBack() {
    var m = S2.$("#siteMenu"), root = S2.$("#smRoot"), lv = S2.$(".sm-level.on:not(#smRoot)", m); if (!lv) return;
    var b = S2.$('.sm-g[data-g="' + lv.id.slice(4) + '"]', m);
    root.hidden = false; void root.offsetWidth; root.className = "sm-level on"; root.inert = false; lv.className = "sm-level right"; lv.inert = true;
    if (b) { b.setAttribute("aria-expanded", "false"); b.focus({ preventScroll: true }); } m.scrollTop = 0;
    setTimeout(function () { if (lv.classList.contains("right")) lv.hidden = true; }, S2.reduce.matches ? 0 : 240);
  }
  function smReset() {
    var root = S2.$("#smRoot"); if (!root) return;
    root.hidden = false; root.inert = false; root.className = "sm-level on";
    S2.$$("#siteMenu .sm-level:not(#smRoot)").forEach(function (l) { l.hidden = true; l.className = "sm-level right"; l.innerHTML = ""; });
    S2.$$("#siteMenu .sm-g").forEach(function (b) { b.setAttribute("aria-expanded", "false"); });
  }
  S2.shell = function () {
    var role = S2.state.role;
    navReset();   /* the markup is about to be replaced: no timer or open state may outlive it */
    /* header v2: everything the bar and the phone menu list comes from S2.NAV, resolved for this role */
    var groups = S2.navGroups(), main = groups.filter(function (g) { return !g.side; }), work = groups.filter(function (g) { return g.side === "work"; }),
      end = groups.filter(function (g) { return g.side === "end"; }), mine = work.concat(end);
    var bar = main.concat(work).map(function (g) { return navItem(g, "li"); }).join(""), act = end.map(function (g) { return navItem(g, "div"); }).join("");
    var phone = main.map(smRow).join("") + '<span class="sm-sep" aria-hidden="true"></span>' + mine.map(function (g, i) { return smRow(g, main.length + i); }).join("") +
      '<a class="sm-a site-menu-you" href="#/you" data-here="you" style="--sd:150ms">' + (role === "guest" ? "Join the league" : "You") + "</a>";
    var levels = groups.filter(function (g) { return !g.href; }).map(function (g) { return '<div class="sm-level right" id="smL-' + g.id + '" role="group" aria-labelledby="smT-' + g.id + '" hidden></div>'; }).join("");
    /* .nav-in holds the bar's contents to the page column, so the brand and the controls line up with the page on wide
       screens; the collapsed title is a flex item that takes only the free space, so it never moves the links or pushes
       a control off a phone screen */
    /* league website v2 (commissioner, 2026-10-19: "feels too much like a dashboard and not a League Website"; references
       liftfoils.com and juventus.com): an announcement strip, a website header with uppercase links, an Apple.com-style
       full-screen menu on phones and tablets instead of an app tab bar, and a full footer under every page */
    /* the member's initials, never a role letter (QA worst-case 2026-11-25: a GM saw "O"); the person glyph until the
       profile is read */
    var pr = S2.auth && S2.auth.profile, who = pr && (pr.gamertag || pr.display_name);
    document.getElementById("app").innerHTML =
      /* the first stop for a keyboard: straight to the page, past the strip and the header's dozen stops (QA visual
         2026-11-25). A button, not a "#page" link, which the hash router would read as a page name */
      '<button type="button" class="skip-link" id="skipLink">Skip to content</button>' +
      /* season sign-ups lead the site, ahead of owner applications (commissioner, 2026-10-19: "I would rather have season
         signups at the top of the landing page instead of owner applications"); S2.stripHtml reads the calendar */
      '<div id="stripHost">' + (call(S2.stripHtml, "the announcement strip") || "") + "</div>" +
      /* the band (.nav-fly) is the menus' one surface, first in the header so it paints under the bar's own contents */
      '<header class="navbar" id="navbar"><div class="nav-fly" id="navFly" aria-hidden="true" hidden><div class="nav-band"></div></div>' +
      '<div class="nav-in"><a class="brand" href="#/today" aria-label="CGHL home">' + S2.mark(28) + '<span class="wordmark">CGHL</span></a>' +
      '<span class="inline-title" id="inlineTitle" aria-hidden="true"></span>' +
      '<nav class="nav-links" aria-label="Primary"><ul class="nav-ul">' + bar + '</ul></nav><span class="nav-spacer"></span>' +
      '<div class="nav-act">' + act + '<button class="icon-btn" id="openSearch" aria-label="Search (Command K)">' + S2.ic("search") + "</button>" +
      (role === "guest" ? '<a class="btn discord sm nav-join" href="#/you"><span class="long">Join with Discord</span><span class="short">Join</span></a>' :
        /* v6.15: the bell is named for the page it opens, You's Inbox tab (it said Notifications, a fourth name for one page) */
        '<button class="icon-btn" id="openBell" aria-label="Inbox">' + S2.ic("bell") + '</button><a class="avatar nav-avatar" href="#/you" data-here="you" aria-label="You">' + (who ? S2.esc(S2.initials(who)) : S2.ic("you")) + "</a>") +
      '<button class="menu-btn" id="menuBtn" aria-label="Menu" aria-expanded="false" aria-controls="siteMenu"><span></span><span></span></button></div></div></header>' +
      '<div class="nav-dim" id="navDim" aria-hidden="true" hidden></div>' +
      '<nav class="site-menu" id="siteMenu" aria-label="Menu" hidden><div class="site-menu-in"><div class="sm-level on" id="smRoot">' + phone + "</div>" + levels + "</div></nav>" +
      '<main class="page" id="page" tabindex="-1"></main>' + S2.footer();
    S2.$("#menuBtn").addEventListener("click", function () { S2.menu(); });
    S2.$("#skipLink").addEventListener("click", function () { S2.$("#page").focus(); });
    /* a link to the page already showing fires no hashchange, so S2.route never closed the menu and the page stayed
       scroll-locked under it (review 2026-10-19: TODAY on Today). Any link in the menu, or the home mark, closes it on
       the tap itself; focus goes to the page as a route would leave it */
    var menuLink = function (e) {
      var g = e.target.closest(".sm-g"); if (g) return smDrill(g.dataset.g);
      if (e.target.closest(".sm-back")) return smBack();
      if (!document.documentElement.classList.contains("menu-open") || !e.target.closest("a")) return;
      S2.menu(false); S2.$("#page").focus({ preventScroll: true });
    };
    S2.$("#siteMenu").addEventListener("click", menuLink); S2.$("#navbar .brand").addEventListener("click", menuLink);
    /* the desktop menus. Element listeners die with the shell, so a role switch adds no document listener */
    var nb = S2.$("#navbar");
    nb.addEventListener("pointerover", function (e) {
      if (e.pointerType !== "mouse") return;   /* a trackpad is a mouse; touch and pen use the click */
      var t = e.target.closest(".nav-t"), open = NAV.id && S2.$("#navP-" + NAV.id);
      if ((open && open.contains(e.target)) || (t && t.dataset.g === NAV.id)) return clearTimeout(NAV.t);
      if (t && e.relatedTarget && t.contains(e.relatedTarget)) return;   /* moving within a trigger is not arriving: a menu just closed stays closed */
      if (t) {
        if (open && open.contains(document.activeElement)) return;   /* a keyboard reader is inside the open menu: hover never moves it */
        var id = t.dataset.g; return later(function () { S2.nav.open(id, "hover"); }, NAV.id ? 60 : 150);
      }
      clearTimeout(NAV.t); if (NAV.id && !NAV.pinned) later(function () { S2.nav.close(); }, 150);
    });
    nb.addEventListener("pointerleave", function (e) { if (e.pointerType !== "mouse") return; clearTimeout(NAV.t); if (NAV.id && !NAV.pinned) later(function () { S2.nav.close(); }, 250); });
    /* the press that moves focus: the focus change and its focusout run in this same task (a right-click or a drag that
       never clicks must not leave it set) */
    nb.addEventListener("pointerdown", function () { NAV.press = true; setTimeout(function () { NAV.press = false; }, 0); });
    /* keyboard focus inside an open panel pins it: a mouse wandering off never closes it under the reader */
    nb.addEventListener("focusin", function (e) { if (NAV.id && e.target.closest("#navP-" + NAV.id)) NAV.pinned = true; });
    nb.addEventListener("click", function (e) {
      NAV.press = false;
      var t = e.target.closest(".nav-t");
      if (t) {
        var id = t.dataset.g, how = e.detail === 0 ? "key" : "click";
        if (NAV.id === id && (how === "key" || NAV.by !== "hover")) return S2.nav.close(how === "key");
        return S2.nav.open(id, how);   /* a click on a menu that hover opened pins it: it never closes under the pointer */
      }
      var a = e.target.closest(".nav-p a[href]");
      if (a) {
        var tr = NAV.id && S2.$("#navT-" + NAV.id); S2.nav.close(true);
        if (a.hasAttribute("data-flow")) { if (tr) tr.focus({ preventScroll: true }); }   /* before the delegated data-flow listener in js/flows.js opens the sheet, so it hands focus back here */
        else if (a.getAttribute("href") === (location.hash || "#/today")) S2.$("#page").focus({ preventScroll: true });   /* the same page: no route runs */
        return;
      }
      if (NAV.id && !e.target.closest("#navP-" + NAV.id)) S2.nav.close(true);
    });
    /* Tab out of the open menu closes it; a press on another trigger does not (the click switches menus, keeping the morph) */
    nb.addEventListener("focusout", function (e) {
      var r = e.relatedTarget, t = NAV.id && S2.$("#navT-" + NAV.id);
      if (!t || !r || t.parentNode.contains(r) || (NAV.press && r.closest && r.closest(".nav-t"))) return;
      S2.nav.close(true);
    });
    nb.addEventListener("keydown", function (e) {
      var k = e.key, t = e.target.closest(".nav-t"), p = e.target.closest(".nav-p");
      if (t && k === "ArrowDown") { e.preventDefault(); S2.nav.open(t.dataset.g, "key"); var f = S2.$("a[href]", S2.$("#navP-" + t.dataset.g)); if (f) f.focus(); return; }
      if (!p || (k !== "ArrowDown" && k !== "ArrowUp" && k !== "Home" && k !== "End")) return;
      var all = S2.$$("a[href]", p), i = all.indexOf(document.activeElement); if (!all.length) return;
      e.preventDefault();
      if (k === "ArrowUp" && i <= 0) { var tr = S2.$("#navT-" + NAV.id); if (tr) tr.focus(); return; }
      all[k === "Home" ? 0 : k === "End" ? all.length - 1 : Math.min(all.length - 1, i + (k === "ArrowDown" ? 1 : -1))].focus();
    });
    S2.$("#navDim").addEventListener("click", function () { S2.nav.close(); });
    S2.$("#openSearch").addEventListener("click", S2.palette);
    /* v5.57 (commissioner, 2026-12-13: "the mark all as read button seems to allow old messages to appear as unread after a
       next load"): the bell opens the Inbox and reads nothing on its own. It marked every alert read the moment it was
       pressed (v5.00 (f), after the current site's CG.openBell, whose bell is the list itself), so the Inbox it opened never
       showed which alerts were new; each item is read when it is opened, or by Mark all read (js/inbox.js) */
    var bell = S2.$("#openBell"); if (bell) bell.addEventListener("click", function () { S2.go("#/you?tab=inbox"); });
    document.dispatchEvent(new CustomEvent("s2:shell"));
  };
  /* Back returns to where you were (review 2026-10-19: Back from a player always landed at the top of the stats table).
     Each history entry carries a key; the scroll position is noted when the entry is left (hashchange, before the new
     page renders) and given back when Back or Forward returns to it. A new entry has no key yet, so it starts at the top. */
  var spots = {}, here = "";
  /* v6.15 (nav-5): the page definition S2.route last drew into #page, so a move inside that page can be told from a
     visit to it (S2.route's update hook) */
  var drawn = null;
  function entryKey() {
    var s = history.state; if (s && s.k) return s.k;
    var k = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    history.replaceState(Object.assign({}, s, { k: k }), "");
    return k;
  }
  /* v6.15 (components-19): the ONE page that is only a state (it failed, it is waiting, it is moving on). The site's
     page header: the display headline and one sentence, as a page that loaded has. Six of these wore the old app's
     large title (.page-head and .t-large) while training camp drew the same failure as a hero. title is plain text;
     text is HTML the caller built from escaped parts. o: id and role for the sentence (a status that changes, an
     alert), acts (buttons, HTML), reveal (the page entrance) */
  S2.pageState = function (title, text, o) {
    o = o || {};
    return '<header class="hero page-state' + (o.reveal ? " reveal" : "") + '"><h1 class="d-1">' + S2.esc(title) + '</h1><p class="lede-l"' + (o.id ? ' id="' + S2.esc(o.id) + '"' : "") +
      (o.role ? ' role="' + S2.esc(o.role) + '"' : "") + ">" + text + "</p>" + (o.acts ? '<div class="acts">' + o.acts + "</div>" : "") + "</header>";
  };
  /* a page that throws must not leave the previous page on screen under the new title: say so on the page and in the console */
  function failed(where, e) {
    console.error("S2 page " + where + " failed:", e);
    return S2.pageState("This page could not be drawn", S2.esc(where) + " stopped with: <span class=\"mono\">" + S2.esc(e && e.message || e) + "</span>. Reload the page and try again.",
      { reveal: true, acts: '<a class="btn secondary" href="#/today">Back to Today</a>' });
  }
  /* ---------- the page a person meets at a workspace that is not theirs (S2.route draws it for a workspace the role does
     not hold, js/pages/tradebuild.js for Team HQ's trade builder): a site page in the website type, saying who it is for and
     what to do next (review 2026-10-19: it was the old app layout, centered, with demo instructions in the copy). What a
     signed-in member reads and the real next step for them (audit 2026-11-09: a member already signed in read "opens ...
     after they sign in" and had nowhere to go but Today). v5.00 swap (i3f, 2026-11-25): moved here from the concept page's
     file, without its View as door (the role is who is signed in). A row: [title, headline, a guest's sentence, a member's
     sentence, the member's next step [label, href, form]] ---------- */
  /* QA functional 2026-11-25: Team HQ's lock kept inviting owner applications after they closed (the database refuses
     them), so its sentence and door follow S2.forms.ownerAppsOpen and name the season taking sign-ups; the Control Center's
     door is a case, the one way to the league office (a message goes to a member the sender picks) */
  function locks() {
    var F = S2.forms, s = F && F.regSeason(), sn = s ? s.name || "Season " + s.number : "", open = !!(F && F.ownerAppsOpen()), M = S2.M;
    var hq = open ? ["Team HQ is for a club's Owner, GM and AGM. " + sn + " owner applications are open to every member who signed up.", ["Apply to own a club", seasonNow(), "owner"]]
      : s && s.owner_app_deadline && M && M.etDate ? ["Team HQ is for a club's Owner, GM and AGM. " + sn + " owner applications closed on " + M.etDate(s.owner_app_deadline) + ".", ["See the " + sn + " calendar", S2.seasonHref(null, "#/season"), ""]]
      : ["Team HQ is for a club's Owner, GM and AGM.", ["See the season", S2.seasonHref(null, "#/season"), ""]];
    return {
      hq: ["Team HQ", "Front offices only", "Team HQ opens for a club's Owner, GM and AGM after they sign in.", hq[0], hq[1]],
      desk: ["Staff Desk", "Staff only", "The Staff Desk opens for the league's staff after they sign in.",
        "The Staff Desk is for the league's staff." + (sn ? " Staff applications for " + sn + " are open." : ""), ["Apply to join the staff", seasonNow(), "staff"]],
      control: ["Control Center", "Commissioners only", "The Control Center opens for the league's commissioners after they sign in.",
        "The Control Center is for the league's commissioners. To reach the league office, file a case.", ["File a case", "#/you?tab=inbox", "case"]]
    };
  }
  S2.page("locked", {
    title: function (r) { var L = locks(); return (L[r.name] || L.hq)[0]; }, mode: "site",
    render: function (r) {
      var L = locks(), l = L[r.name] || L.hq, mem = S2.has("member"), next = l[4];
      return '<section class="hero ws-lock reveal"><span class="kicker">' + l[0] + '</span><h1 class="d-1">' + l[1] + '</h1><p class="lede-l">' + S2.esc(mem ? l[3] : l[2]) + "</p>" +
        '<div class="ws-lock-acts">' + (mem ? '<a class="btn site outline" href="' + S2.esc(next[1]) + '"' + (next[2] ? ' data-flow="' + next[2] + '"' : "") + ">" + S2.esc(next[0]) + "</a>" + '<a class="arrow" href="#/today"><span>Back to Today</span>' + S2.ic("chev") + "</a>"
          : '<a class="btn site discord" href="#/you">Join with Discord</a>') + "</div></section>";
    }
  });
  /* v4.93 (review of v4.89, P6): one case by its id. The case's own row decides where it opens, and RLS decides who may
     read it at all: the filer's own case opens their inbox's cases; a trade request (route "manager", Rule 2.3) opens Team
     HQ's Trades for a seat of the club, and for a commissioner previewing that club; any other case opens on the Staff
     Desk for the office; a case the reader cannot read says so, and nothing else */
  S2.page("case", {
    title: "Case", mode: "site",
    render: function () { return S2.pageState("Opening the case", "Finding where this case is kept.", { id: "caseWhere", role: "status" }); },
    after: function (page, r) {
      var id = r && r.q && r.q.id, me = S2.session && S2.session.profileId;
      var root = page && page.querySelector ? page : document;
      var say = function (t) { var el = root.querySelector("#caseWhere"); if (el) el.textContent = t; };
      /* v4.97 (review of v4.93, site-book-tests 2): the reader may have moved on while the case was read; only a reader
         still here is sent on. A not-found line points staff to the Staff Desk, not to their inbox */
      var here = function () { return S2.parse().name === "case"; };
      var gone = function () {
        say("This case is not one you can open, or it has been removed. " + (S2.has("staff") ? "The league office's cases are on the Staff Desk." : "Your own cases are in your Inbox."));
      };
      /* v4.97 (review of v4.93, site-book-tests 1 and trade-requests 1): "no one signed in yet" is not "signed out". The first
         route runs before a stored session lands, and sending that reader to #/you lost the case; while the role is only
         the first paint's guess the page waits (js/live.js routes again once the session has landed), whether or not a
         session id is already in hand: where the case opens depends on the reader's role (S2.has). A settled guest signs
         in here, so the sign-in comes back to this case (S2.signIn keeps the address it started on) */
      if (S2.roleGuessed) return;
      if (!me) {
        var head = root.querySelector(".page-state");
        if (head) head.outerHTML = S2.pageState("Sign in to open this case", "A case is private to the member who filed it and to whoever handles it. Sign in with Discord and this page opens it.",
          { id: "caseWhere", role: "status", acts: '<button type="button" class="btn discord" data-case-signin>Sign in with Discord</button>' });
        var go = root.querySelector("[data-case-signin]");
        if (go) go.addEventListener("click", function () {
          if (S2.signIn) S2.signIn(); else S2.toast("Sign-in is not connected on this page. Reload it and try again.", "err");
        });
        return;
      }
      if (!id) { say("This link names no case. Your own cases are in your Inbox."); return; }
      /* core's one uuid test (S2.isUuid): a malformed id is not read, so Postgres's 22P02 text never reaches the reader */
      if (!S2.isUuid(id)) { gone(); return; }
      S2.rd(function (c) { return c.from("action_requests").select("id,profile_id,route,team_id").eq("id", id).maybeSingle(); },
        { offline: "Not connected to the league, so the case cannot be opened. Reload the page and try again." }).then(function (row) {
        if (!here()) return;
        if (!row) { gone(); return; }
        var to;
        if (row.profile_id === me) to = "#/you?tab=inbox&show=cases";
        else if (row.route === "manager") {
          /* v4.97 (site-book-tests 2): a commissioner opens the request's own club; when the season on screen does not
             list it, the page says so instead of opening whichever club was chosen last */
          if (S2.has("commish")) {
            var tm = ((S2.M && S2.M.teams) || []).filter(function (x) { return x.id === row.team_id; })[0];
            if (!tm || !S2._hq || !S2._hq.setClub) { say("This trade request is with a club the season on screen does not list, so Team HQ cannot open it here."); return; }
            S2._hq.setClub(tm.code);
          }
          to = "#/hq?tab=overview";   /* v5.00 (ruling R7): trade requests are on the Overview, outside the Trade Hub setting */
        } else to = S2.has("staff") ? "#/desk?tab=cases&case=" + encodeURIComponent(row.id) : "#/you?tab=inbox&show=cases";
        location.replace(to);
      }, function (e) { if (here()) say(e && e.message ? e.message : "The case could not be read. Reload the page and try again."); });
    }
  });
  /* ---------- old addresses (commissioner, 2026-11-23, on the cutover list's "permanent aliases for old links": "go ahead
     and fix"). Discord posts, twelve database functions (staff_vote_create, declare_forfeit, notify_action_request,
     staff_briefing, availability_nudge_tick, notify_trade_proposed, post_night_recap, notify_suspension,
     notify_role_change, weekly_staff_report, undo_forfeit, report_ruling_mistake), the LFG bot (#/pickup-import) and about
     18,500 notifications point at the live site's addresses. ONE table maps each old address to its page here, so none of
     them falls through to Today. A key is the old route name, or name/arg for a page under it (hub/staffdesk); a value is
     the new address, or fn(r) -> address where it depends on the old address or the role (a case opens in the Staff
     Desk for staff and in the member's inbox for everyone else). A name this table does not hold and no page holds still
     lands on Today, as before. Test: tools/ui/aliases.test.cjs walks every entry, and tools/s2-site-modes.test.cjs checks
     every route the backend writes (jobs/, bot/, shared/, netlify/functions, sql/ and the database functions) resolves. ---------- */
  /* an alias whose page depends on a hat the reader holds (S2.has): yes for a holder, no for anyone else, each an address
     or fn(r) -> address that reads the old route. f.byRole marks it for S2.route, which holds it until the role is known.
     Health links 0 to 3 (2026-11-25): the old helper took no route, so every case and application link lost its id */
  function byHat(hat, yes, no) {
    var f = function (r) { var v = S2.has(hat) ? yes : no; return typeof v === "function" ? v(r) : v; };
    f.byRole = true; return f;
  }
  /* a case link keeps its case: the Staff Desk opens ?case=<id> (a staffer told about a case opened the first one in the
     list instead); the member's inbox has no address per case. The id-less old pages (complaints, archive) open the tab */
  /* v4.93 (review of v4.89, P6): a link to one case opens #/case, which reads the case and sends the reader where it is
     kept for them (the page below). By the reader's hat alone, a club seat's trade request notice opened the seat's own
     inbox and a staffer's or a commissioner's opened the Staff Desk, neither of which holds a trade request */
  var caseById = function (r) { var id = r && r.q && r.q.id; return id ? "#/case?id=" + encodeURIComponent(id) : null; };
  var casesFor = byHat("staff", function (r) { return caseById(r) || "#/desk?tab=cases"; },
    /* v4.97 (review of v4.93, trade-requests 1): a guest goes to #/case too, which asks them to sign in there, so the
       sign-in comes back to the case; from the inbox it came back to the inbox, which holds no club seat's trade request */
    function (r) { return caseById(r) || "#/you?tab=inbox&show=cases"; });
  /* an application link (link_param "id=<uuid>&type=owner|staff|management|committee") opens that application's own desk
     page for staff; a type the desk does not know stays on the board rather than a not-found page */
  var APP_TYPES = /^(owner|staff|management|committee)$/;
  var appFor = byHat("staff", function (r) {
    var q = r && r.q || {};
    return q.id && APP_TYPES.test(q.type || "") ? "#/desk/application/" + encodeURIComponent(q.type + "-" + q.id) : "#/desk?tab=applications";
  }, "#/you?tab=applications");
  /* a club room's lineup and availability notices are read by every player on the club (club_notify): a front office plans
     the night in Team HQ, a player reads their own week there (Team HQ is front offices only, so it locked players out) */
  var lineupsFor = byHat("office", "#/hq?tab=lineups", "#/you?tab=week");
  function arg(base, list) { return function (r) { return r.arg ? base + encodeURIComponent(r.arg) : list; }; }
  S2.ALIASES = {
    /* the twelve database functions' links */
    "hub/staffdesk": "#/desk", "schedule": "#/games", "hub/complaint": casesFor, "hub/availability": "#/you?tab=week", "hub/tradehub": "#/hq?tab=trades",
    "hub/actions": "#/you?tab=inbox&show=cases", "matchup": arg("#/game/", "#/games"),
    /* the rest of the live hub: the member's own pages to You, the front office's to Team HQ, the staff's to the Staff Desk */
    "hub": "#/you", "hub/complaints": casesFor, "hub/archive": casesFor, "hub/officials": "#/desk", "hub/messages": "#/you?tab=inbox", "hub/notifications": "#/you?tab=inbox",
    "hub/settings": "#/you?tab=settings", "hub/application": appFor,
    "hub/draft": "#/draft", "hub/lineups": lineupsFor, "hub/lineup": lineupsFor, "hub/lines": lineupsFor, "hub/roster": "#/hq?tab=roster",
    "hub/clubrequests": "#/hq?tab=roster", "hub/management": "#/hq?tab=office", "hub/schedule": "#/hq?tab=nights", "hub/freeagents": "#/camp",
    "hub/statsmgr": "#/desk?tab=games", "hub/statsentry": "#/desk?tab=games", "hub/gamestats": "#/desk?tab=games",
    /* v5.00 swap (i2): the department desks bot/staff-alerts.mjs links (DESK_PATH). Season 2 has no departments (ruling
       2026-10-19): each desk's work is a Staff Desk tab and the draft room is the draft page. They used to fall through
       to You, which is wrong for staff.
       The Newsroom was NOT retired: the 2026-10-22 ruling that dropped the Media role kept it (power rankings and the
       night recap are automatic, stories are any staffer's), as the Staff Desk's Newsroom pane. So the old media desk link opens that
       pane for staff and the public news page for anyone else, as casesFor does (review fix: it had sent staff to #/news) */
    "hub/reviewboard": "#/desk?tab=applications", "hub/opsdesk": "#/desk?tab=games", "hub/draftroom": "#/draft", "hub/transdesk": "#/desk?tab=transactions",
    "hub/community": "#/desk?tab=cases", "hub/newsroom": byHat("staff", "#/desk?tab=newsroom", "#/news"),
    /* the live public pages, merged here (the concept's "Where things go" list) */
    "home": "#/today", "team": function (r) { return r.arg ? "#/club/" + encodeURIComponent(r.arg.toUpperCase()) : "#/clubs"; }, "teams": "#/clubs", "awards": "#/stats?tab=awards",
    "players": "#/stats?tab=players", "rankings": "#/standings?view=power", "register": "#/season", "owner": "#/season", "staffapply": "#/season",
    "signin": "#/you", "messages": "#/you?tab=inbox", "search": "#/today", "brand": "#/today", "legal": "#/terms",
    /* a classic story link carries the bare news id; a story's address here is n-<id> (js/pages/office.js), so the bare id
       always said Story not found (health links 2, 2026-11-25). Finding a story from another season is office.js's */
    "article": arg("#/news/n-", "#/news"),
    /* a pickup game's box score (the classic CG.ROUTES.pickup, linked from profiles' Pickup tab and the LFG bot's posts)
       opens that game on the pickups page (js/pages/pickups.js S2.pickups.href); a bare #/pickup the list (g5's hand-over,
       i3f 2026-11-25; it used to land on Games) */
    "pickup": arg("#/pickups/", "#/pickups"),
    /* v4.78: one name, drop-in (commissioner, 2026-12-01: "yes rename everything"): the classic site's new drop-in
       game address lands on the same page as the pickup one (the import page answers to both names in js/pages/office.js) */
    "drop-in": arg("#/pickups/", "#/pickups"),
    /* forums are retired (commissioner, 2026-11-23): their old links land on Today */
    "forums": "#/today", "thread": "#/today", "forum": "#/today",
    /* the live Control Center's twelve tabs, folded into Control Center and the Staff Desk */
    "admin": "#/control", "admin/automations": "#/control?tab=system", "admin/audit": "#/control?tab=system", "admin/preseason": "#/control?tab=setup",
    "admin/seasons": "#/control?tab=setup", "admin/schedule": "#/control?tab=setup", "admin/codes": "#/control?tab=tonight", "admin/teams": "#/control?tab=clubs",
    "admin/clubs": "#/control?tab=clubs", "admin/users": "#/control?tab=staff", "admin/complaints": "#/desk?tab=cases", "admin/eastats": "#/desk?tab=games",
    "admin/results": "#/desk?tab=games", "admin/players": "#/desk?tab=people", "admin/awards": "#/stats?tab=awards"
  };
  /* -> the new address for an old one, or null when the address is already a page here */
  /* -> { hit, r } for an old address (hit: the table's value), or null */
  function aliasOf(hash) {
    var h = String(hash || "").replace(/^#?\/?/, ""), parts = h.split("?"), path = parts[0].split("/"), q = S2.query(parts[1]);
    var r = { name: path[0] || "", arg: path[1] || "", sub: path[2] || "", q: q };
    if (!r.name || S2.pages[r.name]) return null;
    var hit = S2.ALIASES[r.name + "/" + r.arg];
    if (hit) r = { name: r.name, arg: r.sub, sub: "", q: q };   /* hub/lineup?game=..: what follows the page name is its own argument */
    else hit = S2.ALIASES[r.name] || (r.name === "hub" ? "#/you" : r.name === "admin" ? "#/control" : null);
    return hit ? { hit: hit, r: r } : null;
  }
  S2.alias = function (hash) { var a = aliasOf(hash); return a ? (typeof a.hit === "function" ? a.hit(a.r) : a.hit) : null; };
  /* a notification row names a view and a parameter (public.notifications link_view and link_param), not an address. The
     live site turns them into addresses in CG.notifRoute (src/live/part_live.js, read 2026-11-23 from origin/main); this
     is that switch word for word, ending in the alias table, so a bell written before the switch opens the same thing */
  /* v5.00 (f, 2026-11-24), four views the switch above got wrong or never had, read from production's notifications:
     - discord (378 rows, "sign-up withdrawn" after leaving the server): the live site opens the server invite
       (site_config.discord_invite, in the league read's config); without one, You, which holds the Discord door here;
     - teams (12 rows, owner_remove_manager's notice to commissioners that a club's seat is empty): the Control Center's
       Clubs tab, where the seat is filled; both sites sent it to the default page;
     - manager (5,251 rows) carries the Team HQ page it is about (roster, lines, management, freeagents); the live site
       dropped it and opened the dashboard, so here it opens that tab, and Team HQ when there is none;
     - hub with "schedule" (27 rows, a game moved): the schedule, not the dashboard.
     v6.19: hub with "nomination" (notify_mgmt_application): the member's Inbox, where they accept or decline. */
  S2.notifRoute = function (view, param) {
    var p = String(param == null ? "" : param).trim();
    if (view === "discord") { var inv = S2.siteConfig("discord_invite"); return /^https:\/\//.test(inv || "") ? inv : "#/you"; }
    if (view === "teams") return S2.alias("#/admin/teams");
    if (view === "manager") return S2.ALIASES["hub/" + p] ? S2.alias("#/hub/" + p) : "#/hq";
    if (view === "hub" && p === "schedule") return S2.alias("#/schedule");
    if (view === "hub" && p === "nomination") return "#/you?tab=inbox";
    var isId = S2.isUuid(p), isQs = p.indexOf("id=") === 0;
    var caseUrl = isId ? "#/hub/complaint?id=" + encodeURIComponent(p) : null, appUrl = isQs ? "#/hub/application?" + p : null;
    var old = ({
      team: p ? "#/team/" + encodeURIComponent(p) : "#/teams", game: p ? "#/matchup/" + encodeURIComponent(p) : "#/schedule", draft: "#/hub/draft",
      availability: "#/hub/availability", lineups: "#/hub/lineups", lineup: p ? "#/hub/lineup?game=" + encodeURIComponent(p) : "#/hub/lineups", manager: "#/hub",
      mgmtapprovals: "#/hub/management",
      /* a trade notice (completed, reversed): the league's trades, public to every recipient (the live site opened its home,
         which says nothing about the trade; health links 4, 2026-11-25) */
      transactions: "#/clubs?view=moves&kind=trade", automations: "#/admin/automations", preseason: "#/admin/preseason", rulebook: "#/rulebook",
      /* v4.89 (review of v4.84, item A2): "actions" with no case id is the member's own notice ("You have been suspended"
         says to use File a case in your inbox), so it opens the reader's own cases for every role (hub/actions); through
         hub/complaints a staffer landed on the desk's case queue instead */
      stafftasks: "#/hub/staffdesk", actions: caseUrl || "#/hub/actions", complaints: caseUrl || "#/hub/complaints",
      admin: caseUrl || (p ? "#/admin/" + encodeURIComponent(p) : "#/hub/staffdesk"), application: appUrl || "#/hub/staffdesk", staffdesk: appUrl || "#/hub/staffdesk",
      users: appUrl || "#/admin/users", hub: p === "staffdesk" ? "#/hub/staffdesk" : "#/hub", offers: "#/hub", ownerapp: "#/owner", staffapp: "#/staffapply",
      forum: isId ? "#/thread?id=" + encodeURIComponent(p) : "#/forums",
      /* v5.28: "The league office updated your details" (office_set_member_details) opens the member's own profile page */
      you: "#/you",
      /* v5.83 (review of v5.79, 2026-12-17): "Your turn on waivers" (_market_waiver_advance since v5.34; 12 bells by Dec 17,
         all unread) names the training camp, where the club claims or passes. With no case here it fell to "#/hub", which
         opens You. */
      camp: "#/camp"
    })[view] || "#/hub";
    return S2.alias(old) || old;
  };
  /* one value from site_config (the league read's config.site), or null when this copy has none (the demo, a partial load) */
  S2.siteConfig = function (key) { var c = S2.M && S2.M.config, v = c && c.site ? c.site[key] : null; return v == null ? null : typeof v === "string" ? v : String(v); };
  /* every link_view a notification can carry: the 23 kinds production holds (read-only SELECT, 2026-11-24 evening: 17,251
     rows with a link_view, plus 1,222 with none) and the switch's other cases. v5.00 swap (i2): "teams" joins
     (owner_remove_manager's 12 rows). v5.83: "camp" joins, the waiver turn bells, the one link_view production held that
     this list lacked (read-only SELECT, 2026-12-17). It sits before "teams", "you", which
     tools/member-details-v528.test.cjs reads as the end of the list. */
  S2.NOTIF_VIEWS = ["team", "game", "draft", "availability", "lineups", "lineup", "manager", "mgmtapprovals", "transactions", "automations", "preseason", "rulebook",
    "stafftasks", "actions", "complaints", "admin", "application", "staffdesk", "users", "hub", "offers", "ownerapp", "staffapp", "forum", "discord", "camp",
    "teams", "you"];
  /* v5.00 (f): what a Discord sign-in sends back. Supabase answers with a bare fragment, #access_token=... on success or
     #error=...&error_description=... on failure, that is not a route. -> null, { pending: true } or { error, desc } */
  S2.authFragment = function (hash) {
    var h = String(hash || "");
    if (!/^#(error|access_token|provider_token|code)=/.test(h) && h.indexOf("error_description=") < 0) return null;
    var f = new URLSearchParams(h.slice(1));
    if (f.get("error") || f.get("error_description"))
      return { error: f.get("error_code") || f.get("error") || "sign_in_failed", desc: f.get("error_description") || "Discord sign-in did not complete." };
    return { pending: true };
  };
  /* the ONE way a page names itself (QA round 2, 2026-11-25: the router, the Staff Desk's and News's in-place repaints each
     wrote document.title, and You and Team HQ named a tab with no section): the tab and history title "<page> · <section>
     · CGHL" and the bar's collapsed title, from the parts given, page first. An empty part drops out, so a page with no
     section reads "<page> · CGHL" and a page with no name "CGHL" (the router once wrote "CGHL · CGHL") */
  S2.setTitle = function () {
    var t = Array.prototype.slice.call(arguments).filter(Boolean).join(" · ");
    document.title = t ? t + " · CGHL" : "CGHL";
    var it = S2.$("#inlineTitle"); if (it) it.textContent = t;
    return t;
  };
  /* the page head while the router is about to move on: no motion and no wheel, since what follows (a session landing, or
     the next page's own boot screen) shows its own */
  function opening(head, line) {
    var page = S2.$("#page"); if (!page) return;
    page.innerHTML = S2.pageState(head || "Opening the link", S2.esc(line || "Checking who is signed in. This page moves on by itself."));
    S2.setTitle("Opening");
  }
  /* the Season page is the current season's: its title, its doors and its sign-up count are that season's (the Season
     menu's own design, where a finished season's archive opens on its standings). A bare "#/season" keeps whatever
     ?season= the address names, so from an archive the page drew Season 2's doors over Season 1's data and said "0
     members are in so far" (health crawl 1, 2026-11-25; second pass: you.js, bidding.js, today.js and the search palette
     still link it bare, and so might any later page, so the router owns the rule instead of each link). -> the current
     season's address, or null. Only an address that names a season is moved, so the move cannot repeat: the address it
     goes to names none.
     v5.23 (commissioner, 2026-12-10: "the draft room is still showing the season 1 draft. After the end of the season, the
     draft room should show the upcoming draft info."): the draft room is the current season's too, and every link to it
     is a bare "#/draft", so from the Season 1 archive it drew Season 1's finished draft under Season 2's dates and rules.
     A page that belongs to the current season says so in its definition (def.current, the sentence shown while it
     moves), and the rule reads only that, so a later page opts in the same way */
  function seasonPageMove(r, def) {
    var named = S2.load && S2.load.season != null, cur = siteSeason(), view = S2.M && S2.M.view;   /* v5.25: the site season (the bare address the move goes to) */
    if (!def || !def.current || !named || (cur && view && view.season === cur.number)) return null;
    return { to: S2.seasonHref(null, location.hash), name: cur ? cur.name || "Season " + cur.number : "the current season", why: def.current };
  }
  function completing() {
    var page = S2.$("#page"); if (!page) return;
    page.innerHTML = S2.pageState("Completing sign-in", "Finishing up with Discord. This page moves on by itself.");
    S2.setTitle("Signing in");
  }
  /* v5.63: a soft route keeps the reader's place for the keyboard, as it keeps window.scrollY for the eye. page.innerHTML
     takes the focused element with it, so every pulse repaint (S2.quietRepaint) dropped focus to BODY and a keyboard or
     screen reader user started again from the top of the page: on the Staff Desk's Camp list, 10 to 27 seconds after an
     assignment, focus left the Assign it had just been given back to (found by the reviews of v5.60). The standing rule
     (commissioner, 2026-08-10): "Add a seamless feel to the editor so you dont lose your spot on the page. This goes for
     everywhere across the website." So it is solved once here, for every page that repaints from live data.
     Before the repaint, focus inside #page is noted by what names it in the markup: its id; else the row it sits in
     (data-row, the stable id S2.sbox anchors on) with its own data-* and href, and the containers above it that carry an
     id. After the repaint, focus goes to the same element drawn again, else to the same kind of control (its tag and
     data-act) in the same row, else to that row; with the row gone, to the same kind of control in the row now in its
     place (as the desk's campLand does), else to that row; then to the innermost of those containers still on the page,
     then #page, where a visit puts it. Focus outside #page (the header, a toast) is never noted or moved, and focus is
     put back only when the repaint took it (it fell to BODY): focus a page's after() placed stands, and nothing is taken
     from where the reader went (the second review of v5.60 found a landing that took a search box mid-typing for a row's
     Assign, which the next Space pressed). preventScroll throughout: the router has already kept the scroll.
     The selector: the tag and the data-* attributes, href and name (what the page draws from its data); never a class,
     which carries state (on, sel, is-unread) that a repaint can change. The kind: the tag and data-act (the action), and
     only for a control: a focusable row or box (a div) has no kind, as any div is no landing */
  function focusSel(el, full) {
    var s = el.tagName.toLowerCase();
    if (!full && !el.hasAttribute("data-act") && !/^(a|button|input|select|textarea|summary)$/.test(s)) return null;
    Array.prototype.forEach.call(el.attributes, function (x) {
      if (full ? /^(data-.+|href|name)$/.test(x.name) : x.name === "data-act") s += "[" + CSS.escape(x.name) + '="' + CSS.escape(x.value) + '"]';
    });
    return s;
  }
  function focusKey(page) {
    var a = document.activeElement, row, box = page, p, k, at = function (root, s, el) { return Array.prototype.indexOf.call(root.querySelectorAll(s), el); };
    if (!a || a === page || !page.contains(a)) return null;
    row = a.closest("[data-row]"); if (row && !page.contains(row)) row = null;
    k = { id: a.id, ti: a.getAttribute("tabindex"), row: row ? row.getAttribute("data-row") : null, self: a === row, sel: focusSel(a, true), kind: focusSel(a, false), ids: [] };
    /* the containers, innermost first: those above the row (its list), else those above the element */
    for (p = (row || a).parentElement; p && p !== page; p = p.parentElement) if (p.id) { if (!k.ids.length) box = p; k.ids.push(p.id); }
    k.ri = row ? at(box, "[data-row]", row) : -1; k.n = at(row || box, k.sel, a); k.kn = k.kind ? at(row || box, k.kind, a) : -1;
    return k;
  }
  /* focus that sticks is anything but BODY: a page's own focus handler may hand it on, and that stands. An element made
     focusable after it was drawn (the desk's landOn on a row, a scroll box's tab stop from sbEdges) is drawn again without
     its tabindex, so it gets the one it had (ti; a scroll box's "0", or sbEdges would never make it a tab stop again) */
  function focusTake(el, ti) {
    var on = function () { return !!document.activeElement && document.activeElement !== document.body; };
    el.focus({ preventScroll: true });
    if (on() || el.hasAttribute("tabindex")) return on();   /* hidden, inert or disabled: the next place */
    el.setAttribute("tabindex", ti || "-1"); el.focus({ preventScroll: true });
    if (!on()) el.removeAttribute("tabindex");
    return on();
  }
  function focusLand(page, k) {
    var a = document.activeElement, box = page, same = !k.ids.length, c = [], i, b, row, rows, hr;
    var nth = function (root, s, n) { var l = root.querySelectorAll(s); return l[Math.max(0, Math.min(n, l.length - 1))] || null; };
    if (a && a !== document.body && a.isConnected) return;
    if (k.id) c.push(document.getElementById(k.id));
    for (i = 0; i < k.ids.length; i++) { b = document.getElementById(k.ids[i]); if (b && page.contains(b)) { box = b; same = i === 0; break; } }
    /* positions (n, kn, ri) count inside the container they were read in, so they are used only when it is still there */
    if (k.row !== null) {
      row = box.querySelector('[data-row="' + CSS.escape(k.row) + '"]');
      if (row) c.push(k.self ? row : nth(row, k.sel, k.n));
      else if (same) { rows = box.querySelectorAll("[data-row]"); row = rows[Math.min(k.ri, rows.length - 1)] || null; }
      if (row && !k.self && k.kind) c.push(nth(row, k.kind, k.kn));
      c.push(row);
    } else { c.push(nth(box, k.sel, same ? k.n : 0)); if (same && k.kind) c.push(nth(box, k.kind, k.kn)); }
    c.push(box, page);
    for (i = 0; i < c.length; i++) {
      if (!c[i] || !page.contains(c[i])) continue;
      /* v5.66: drawn again still busy (disabled while its write runs, with aria-busy, the site's mark for a write on its way):
         focus waits for it (busyNote, below) instead of going to its row, as its write is about to land. Only where a wait
         can be kept (busyRoot): a part outside it (the footer's door) goes on to its row as before. A control drawn
         disabled for good (no aria-busy) is passed over as before */
      if (c[i].getAttribute("aria-busy") === "true" && c[i].matches(":disabled") && (hr = busyRoot()) && hr.contains(page)) { busyNote(page, k, c[i]); return; }
      if (focusTake(c[i], c[i].matches(k.sel) ? k.ti : null)) return;
    }
  }
  /* v5.65: a details the reader opened (an About this data, a Show all, the game desk's Restarted game?) stays open through
     a repaint, as focus does. Drawn again closed, it shut on them, the page under it rose by its height, and focus inside
     it had nowhere to land (the inside of a closed details is no tab stop). A details is named by its id, else by its own
     summary's words, with any count in them read as # ("Show all 12" is still itself at 13), and by which of that name it
     is. Opened again only, never closed: a page that draws one open (from its own state, or to show something new) is never
     overruled, and the page's after() still runs later and may set it. The precedent is the Control Center's repaintPane */
  function detKeys(root) {
    var seen = {};
    return Array.prototype.map.call(root.querySelectorAll("details"), function (d) {
      var s = Array.prototype.filter.call(d.children, function (c) { return c.tagName === "SUMMARY"; })[0];
      var w = d.id ? "#" + d.id : s ? s.textContent.replace(/\d+/g, "#").replace(/\s+/g, " ").trim() : "";
      seen[w] = (seen[w] || 0) + 1;
      return { d: d, k: w + "|" + seen[w] };
    });
  }
  function openNote(root) {
    return detKeys(root).filter(function (x) { return x.d.open; }).map(function (x) { return x.k; });
  }
  function openLand(root, keys) {
    if (keys.length) detKeys(root).forEach(function (x) { if (!x.d.open && keys.indexOf(x.k) >= 0) x.d.open = true; });
  }
  /* v5.66: a control a write disables while it runs (busy) keeps the reader's place, as a repaint does. Chromium moves focus
     off a focused control the frame after it is disabled (its focus fixup: blur and focusout fire, focus is on BODY), and
     enabling it again does not bring focus back, so a keyboard or screen reader user who pressed the Staff Desk's Claim or
     the Control Center's Save vote, picked a player on a ballot or pressed the game desk's Clear was back at the top of the
     page when the league answered. S2.keepFocus never saw it: by the repaint, focus was already on BODY (the case v5.65 left open). The standing
     rule (commissioner, 2026-08-10): "Add a seamless feel to the editor so you dont lose your spot on the page. This goes for
     everywhere across the website."
     Solved once here: the observer at the end of this file sees a focused control in #page or the top sheet become disabled
     and notes it (busyNote, by focusKey). When it can take focus again, enabled where it was or drawn again by any repaint,
     focus goes back to it (busyLook, by focusLand). Focus that goes anywhere (a page's own landing included, and a visit,
     which puts it on #page) or a press elsewhere forgets the note, and so does the close of the sheet it was in: the
     reader's move stands.
     Why not aria-disabled with a guard in each handler (the control never disabled, as pickups.js's Reading the members
     does): about seventy controls are disabled by a write today; each would need its guard and its style, one guard missed
     sends a write twice, and each new control would have to remember. Here the native disabled still refuses the second
     press, and every busy control, today's and the next, is covered with no change where it is drawn. The limit of the
     native disabled: while the write runs, focus is on BODY (the browser moved it there), so a Tab then starts from the top
     of the page, and forgets the note */
  var held = null;   /* the busy control focus waits for: its root, its key and the element */
  /* where a wait can be kept: the top sheet, else #page (the rest is inert under a sheet, and a closing sheet is no longer
     the top one, so focus is never put back inside it) */
  /* v5.71: the ban screen first while it is up (js/live.js banScreen: drawn on the body over everything, any sheet
     included, and the whole site for an expelled member), so its Try again and Send the appeal keep the member's place
     as a sheet's buttons do. It lives outside #page and is no sheet, so its buttons were never noted, and focus stayed on
     BODY behind the screen when the league answered */
  function busyRoot() { var ban = document.getElementById("banScreen"), top; if (ban) return ban; top = S2.layer.top(); return top ? top.el : S2.$("#page"); }
  function busyNote(root, k, el) { held = { root: root, k: k, el: el }; }
  function busyLook() {
    var a = document.activeElement, root = busyRoot(), h = held;
    if (root && a !== root && root.contains(a) && a.matches(":disabled")) { busyNote(root, focusKey(root), a); return; }
    if (!h) return;
    /* a sheet opened over it, or its sheet closed; h.root may be a part inside root (S2.keepFocus's root, a sheet's row). A
       visit needs no test here: S2.route puts focus on #page, and that focusin forgets the note. The address is never
       compared, as pages rewrite their own (replaceState) after a write without leaving */
    if (!root || !root.contains(h.root)) { held = null; return; }
    if (h.el.isConnected && h.el.matches(":disabled")) return;   /* still busy where it was */
    /* enabled where it was, or drawn again: one landing, so a place that cannot take focus is never tried again at every later
       change of the page (a control drawn again still busy is noted again, inside focusLand) */
    held = null; focusLand(h.root, h.k);
  }
  /* v5.63: the same keeping for a page's own in-place repaint of a part of #page: S2.keepFocus(draw) notes focus, runs
     draw(), and puts focus back. The Staff Desk's swapTo redraws #dk this way when its reads land, which every route more
     than a minute after the last read starts (its mount), so the pulse's repaint was followed a moment later by a second
     that dropped focus again. Logged, never thrown, as in the router: focus bookkeeping never stops a repaint.
     v5.65: a widget that redraws itself in place under the reader goes through here (the sweep of v5.65 wrapped the ones it
     found; a new one should too), and root names a part outside #page that repaints the same way: the footer's Discord door
     (S2.paintChrome), a sheet's own row. Open details are kept with focus, opened again before focus lands, so focus inside
     one finds it */
  S2.keepFocus = function (draw, root) {
    var page = root || S2.$("#page"), k = null, o = null;
    if (page) { try { k = focusKey(page); } catch (e) { console.error("S2.keepFocus: the focused element could not be noted before the repaint", e); } }
    if (page) { try { o = openNote(page); } catch (e) { console.error("S2.keepFocus: the open sections could not be noted before the repaint", e); } }
    draw();
    if (o) { try { openLand(page, o); } catch (e) { console.error("S2.keepFocus: the open sections could not be opened again after the repaint", e); } }
    if (k) { try { focusLand(page, k); } catch (e) { console.error("S2.keepFocus: focus could not be put back after the repaint", e); } }
  };
  /* a page whose last element (at any depth) is a full-width band runs straight into the footer, no white seam */
  function endsBand(page) {
    var tail = page, ends = false;
    while (tail && tail.lastElementChild) { tail = tail.lastElementChild; if (tail.classList.contains("band")) { ends = true; break; } }
    page.classList.toggle("ends-band", ends);
  }
  /* soft: repaint in place and keep the scroll; restore: a history move, so give back the entry's scroll position;
     moved (v6.15): the address changed (a link, Back, S2.enter), so a page that can draw the move itself may (update) */
  S2.route = function (soft, restore, moved) {
    var was = drawn; drawn = null;
    /* v5.00 (f, 2026-11-24): the sign-in intercept, the twin of the current site's CG.router (memory
       discord-account-switching, 2026-08-11: the router once treated Supabase's #error= fragment as a route, the error
       evaporated, and the cached OLD session survived looking like a wrong-account sign-in; "NEVER remove this
       intercept"). An error is said in Supabase's own words over the You page, which holds the Discord door. A success
       fragment stays in the address, because supabase-js reads it after this first paint and clears it itself; until the
       session lands the page says so, and then S2._authReturn (js/live.js) sends the reader back where they started. */
    if (S2.LIVE) {
      var oa = S2.authFragment(location.hash);
      if (oa && oa.error) { S2._oauthErr = oa; history.replaceState(history.state, "", location.pathname + location.search + "#/you"); }
      else if (oa) { S2._oauthPending = true; completing(); return; }
      else if (S2._authReturn && !/^#\/./.test(location.hash)) { history.replaceState(history.state, "", S2._authReturn); S2._authReturn = null; }
    }
    /* an old live address becomes its page here, in place, so Back never returns to the old one (S2.ALIASES). One whose
       page depends on the role waits while the role is only the first paint's guess (i3f, 2026-11-25: a staffer's
       #/hub/complaint link from Discord opened their own inbox, resolved for the guessed member before the session
       landed); js/live.js routes again once it has, and the address is resolved then */
    var old = aliasOf(location.hash);
    if (old && old.hit.byRole && S2.roleGuessed) { opening(); return; }
    var to = S2.alias(location.hash); if (to) history.replaceState(history.state, "", to);
    var r = S2.parse(), def = S2.pages[r.name] || S2.pages.today;
    var sm = seasonPageMove(r, S2.pages[r.name]);
    if (sm) { opening("Opening " + sm.name, sm.why + " This page moves on by itself."); location.replace(sm.to); return; }
    /* an address no page and no alias holds lands on Today and says so once (QA visual 2026-11-25: a mistyped or stale
       link silently drew Today with the bad address left in the bar) */
    if (!S2.pages[r.name] && r.name !== "today") {
      history.replaceState(history.state, "", location.pathname + location.search + "#/today"); r = S2.parse();
      if (!soft) S2.toast("That page does not exist, so here is Today.");
    }
    var ws = S2.WORKSPACES.filter(function (w) { return w[0] === r.name; })[0]; if (ws && !S2.has(ws[2])) def = S2.pages.locked || def;
    var page = S2.$("#page"), key = entryKey(), y = soft ? window.scrollY : restore ? spots[key] || 0 : 0;
    here = key;
    if (!soft) S2.sbox.forget();   /* v5.39: a visit starts every scroll box at its top, as it starts the page; a soft route keeps their spots */
    /* wayfinding (header v2): each bar item, phone row and the avatar lists the routes it holds (data-here, from S2.NAV),
       so a deep page lights the menu it lives under. Swept inside the header and the menu only: pages keep their own
       data-tab (control.js, hq.js). A menu trigger is current, not a page, so it says aria-current="true" */
    var at = def === S2.pages.locked ? "locked" : S2.pages[r.name] ? r.name : "today";   /* a locked workspace is not the viewer's place */
    S2.$$("#navbar [data-here], #siteMenu [data-here]").forEach(function (el) {
      if ((" " + el.dataset.here + " ").indexOf(" " + at + " ") >= 0) el.setAttribute("aria-current", el.tagName === "A" ? "page" : "true"); else el.removeAttribute("aria-current");
    });
    /* public pages are a white website; workspaces keep the gray app canvas (tokens.css, data-mode) */
    document.documentElement.setAttribute("data-mode", def.mode || (/^(hq|desk|control)$/.test(r.name) ? "app" : "site"));
    syncBar();
    if (document.documentElement.classList.contains("menu-open")) S2.menu(false);
    S2.nav.close(true); S2.nav.sync();
    /* v6.15 (nav-5): one rule for a workspace's sections. Each is one history entry, drawn in place, and Back walks
       them. A move inside the page already on screen (its own tab strip, a menu link, the search, Back or Forward) is
       the page's to draw: a page that can repaint one section says so with update(r), which returns true once the
       section the address names is on screen. Anything else (false, a throw) is drawn in full below. Before this hook
       every hashchange was a full route, so the Control Center kept its tabs out of history (Back left the workspace)
       and Back on the Staff Desk ran the page's entrance again. Never for S2.route() with no move: that is a caller
       asking for the whole page again (js/live.js after sign-in, a Try again button) */
    if (moved && !soft && def.update && was === def) {
      var took = false, ut = "";
      try { took = def.update(r) === true; if (took) ut = typeof def.title === "function" ? def.title(r) : def.title || ""; }
      catch (e) { took = false; console.error("S2 page update() failed, so the page is drawn again in full:", e); }
      if (took) {
        drawn = def;
        S2.setTitle(ut); endsBand(page); S2.paintChrome();
        if (spots[key] != null) window.scrollTo(0, spots[key]);   /* Back or Forward to a section already visited: where the reader was */
        S2.onScroll();
        return;
      }
    }
    var title, html;
    try { title = typeof def.title === "function" ? def.title(r) : def.title || ""; html = def.render(r); }
    catch (e) { title = "Page error"; html = failed("render", e); def = { }; }
    /* v5.63: what holds focus is noted before its markup goes (focusKey). A throw here or at the landing is said in the
       console and the page is still drawn: focus bookkeeping never stops a repaint */
    var fk = null, fo = null;
    if (soft) { try { fk = focusKey(page); } catch (e) { console.error("S2.route: the focused element could not be noted before the repaint", e); } }
    /* v5.65: and the details the reader opened (openNote), opened again before the page's after() runs, so after() may
       still set one and focus that lands below finds what was inside */
    if (soft) { try { fo = openNote(page); } catch (e) { console.error("S2.route: the open sections could not be noted before the repaint", e); } }
    page.innerHTML = html;
    if (fo) { try { openLand(page, fo); } catch (e) { console.error("S2.route: the open sections could not be opened again after the repaint", e); } }
    S2.setTitle(title);
    if (def.after) { try { def.after(page, r); } catch (e) { console.error("S2 page after() failed:", e); S2.toast("Part of this page did not load. Reload the page and try again.", "err"); } }
    S2.charts && S2.charts.hydrate(page);
    endsBand(page);
    drawn = def;
    if (soft) S2.settle(page); else { S2.reveal(page); S2.countUp(page); }
    S2.paintChrome();
    window.scrollTo(0, y);
    if (!soft) page.focus({ preventScroll: true });
    else if (fk) { try { focusLand(page, fk); } catch (e) { console.error("S2.route: focus could not be put back after the repaint", e); } }   /* v5.63 */
    if (S2._oauthErr && S2.showAuthError) { var oe = S2._oauthErr; S2._oauthErr = null; S2.showAuthError(oe); }
  };
  /* large title collapses into the bar as it scrolls under (iOS) */
  S2.onScroll = function () {
    var nb = S2.$("#navbar"); if (!nb) return;
    var lt = S2.$(".page-head .t-large, .page-head .t-hero, .page-head .d-1, .page-head .d-hero, .hero .d-hero, .hero .d-1"), y = window.scrollY;
    nb.classList.toggle("scrolled", y > 4);
    nb.classList.toggle("titled", !!lt && lt.getBoundingClientRect().bottom < 60);
    if (NAV.id && Math.abs(y - NAV.y) > 24) S2.nav.close();   /* reading on: the menu gets out of the way */
  };

  /* ---------- command palette: keyboard first, so no open animation. A combobox: the input keeps focus while the arrow
     keys move the selection, which screen readers follow through aria-activedescendant ---------- */
  S2.palette = function () {
    if (S2.$(".palette")) return;
    var prev = document.activeElement, scrim = document.createElement("div"), el = document.createElement("div");
    scrim.className = "scrim on"; scrim.style.transition = "none"; el.className = "palette";
    el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Search");
    /* phones (review 2026-10-19): a visible Cancel (with the keyboard up, the scrim strip above the panel was the only way
       out), a return key that says Go, and no solid "selected" fill on the first result until an arrow key moves the
       selection (.kb), because on touch it read as already pressed */
    el.innerHTML = '<div class="pal-h"><input type="search" enterkeyhint="go" role="combobox" aria-expanded="true" aria-controls="palRes" aria-autocomplete="list" placeholder="Players, clubs, games, rules, tools" aria-label="Search" autocomplete="off" spellcheck="false">' +
      '<button type="button" class="btn plain pal-cancel" data-close>Cancel</button></div>' +
      '<div class="res" id="palRes" role="listbox" aria-label="Results"></div>';
    document.body.appendChild(scrim); document.body.appendChild(el);
    var inp = S2.$("input", el), res = S2.$(".res", el), sel = 0, items = [], layer = { el: el, close: close };
    S2.$("[data-close]", el).addEventListener("click", close);
    function close() { if (vv) { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); } S2.layer.pop(layer); el.remove(); scrim.remove(); if (prev && prev.isConnected && prev.focus) prev.focus({ preventScroll: true }); }
    /* the phone keyboard (QA phone 2026-11-25): vh does not shrink for it, so the results list is sized from its own top to
       what the keyboard leaves of the screen, and every result can be scrolled into view while typing */
    var vv = window.visualViewport && matchMedia("(pointer: coarse)").matches ? window.visualViewport : null;
    function fit() { res.style.maxHeight = Math.max(120, Math.round(vv.offsetTop + vv.height - res.getBoundingClientRect().top - 8)) + "px"; }
    /* the results come grouped from S2.search (js/search.js: role-gated, the rulebook included, matched words marked);
       the arrow keys walk one flat list across the groups */
    function draw() {
      if (!S2.search) { console.error("S2.palette: js/search.js is not loaded"); res.innerHTML = '<p class="t-sub pal-none">Search did not load. Reload the page and try again.</p>'; return; }
      var groups = S2.search(inp.value.trim()), n = 0;
      items = []; groups.forEach(function (g) { g.items.forEach(function (x) { items.push(x); }); });
      sel = Math.min(sel, Math.max(0, items.length - 1));
      res.innerHTML = items.length ? groups.map(function (g) {
        return '<div class="pal-g" role="group" aria-labelledby="palG-' + g.g + '"><p class="pal-gh" id="palG-' + g.g + '" role="presentation">' + S2.esc(g.label) + "</p>" + g.items.map(function (x) {
          var i = n++;
          return '<button role="option" id="palO' + i + '" tabindex="-1" aria-selected="' + (i === sel) + '" data-i="' + i + '">' + S2.ic(x.icon || "search") + '<span class="grow"><span class="pal-l">' + x.html + '</span><span class="t-foot pal-s">' + x.sub + "</span></span></button>";
        }).join("") + "</div>";
      }).join("") : '<p class="t-sub pal-none">Nothing matches “' + S2.esc(inp.value) + '”.</p>';
      inp.setAttribute("aria-expanded", String(items.length > 0));
      var cur = S2.$('[aria-selected="true"]', res);
      if (!cur) { inp.removeAttribute("aria-activedescendant"); return; }
      inp.setAttribute("aria-activedescendant", cur.id);
      /* keep the selection in view inside the list only (scrollIntoView could also move the locked page) */
      var top = cur.offsetTop, bot = top + cur.offsetHeight;
      if (top < res.scrollTop) res.scrollTop = top - 6; else if (bot > res.scrollTop + res.clientHeight) res.scrollTop = bot - res.clientHeight + 6;
    }
    /* v6.15: a result is a page, or a door from the menus (S2.navIndex). A door that opens a form opens it here, as its
       menu link does (Register, Own a club, a case type), and an address on another season (the Season menu's archive, a
       query before the hash) is loaded, since S2.go writes only the hash */
    function pick(i) {
      var x = items[i]; if (!x) return; close();
      if (x.flow) { if (S2.flow) S2.flow(x.flow, x.type ? { type: x.type } : {}); else { console.error("S2.palette: js/flows.js is not loaded, so the " + x.flow + " form cannot open"); S2.toast("That form did not load. Reload the page and try again.", "err"); } }
      else if (x.href.charAt(0) === "#") S2.go(x.href); else location.assign(x.href);
    }
    inp.addEventListener("input", function () { sel = 0; draw(); });
    inp.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown") { el.classList.add("kb"); sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { el.classList.add("kb"); sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
      /* the Enter is the palette's: pick() hands focus back to the opener (the header's search button) inside this keydown,
         and an Enter left to its default then pressed that button, so the palette opened again, empty, over the result
         (health crawl 4, 2026-11-25). A composing Enter (an input method's) only confirms the characters */
      else if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); pick(sel); }
    });
    res.addEventListener("click", function (e) { var b = e.target.closest("[data-i]"); if (b) pick(+b.dataset.i); });
    scrim.addEventListener("click", close);
    S2.layer.push(layer); draw(); inp.focus();
    if (vv) { vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit); fit(); }
  };

  /* ONE ordered Escape, registered once (S2.shell runs again on every role switch, and a listener added there piled up
     one more copy per switch, review 2026-10-20): the top layer only, else the open header menu, else the phone menu.
     Two listeners let one Escape close the palette AND the phone menu under it (header v2). #menuBtn and the triggers are
     redrawn by each shell, so they are looked up each time */
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !e.isComposing) {
      if (layers.length) { e.preventDefault(); e.stopImmediatePropagation(); layers[layers.length - 1].close(); return; }
      if (NAV.id) {
        e.preventDefault();
        var t = S2.$("#navT-" + NAV.id), inside = t && t.parentNode.contains(document.activeElement);
        S2.nav.close(true); if (inside) t.focus({ preventScroll: true });   /* never a focus ring on a trigger the reader never touched */
        return;
      }
      if (document.documentElement.classList.contains("menu-open")) { S2.menu(false); var b = S2.$("#menuBtn"); if (b) b.focus(); }
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      /* the palette hands focus back to where it was opened: the trigger, never a link in a panel about to hide */
      if (NAV.id) { var tk = S2.$("#navT-" + NAV.id); if (tk && tk.parentNode.contains(document.activeElement)) tk.focus({ preventScroll: true }); S2.nav.close(true); }
      S2.palette();
    }
  });
  /* crossing the bar's width closes whichever menu belongs to the other side (the phone menu stayed open and scroll
     locked when a window widened past 1180); a resize moves the panel's edge, so an open desktop menu closes too */
  matchMedia("(min-width: 1180px)").addEventListener("change", function () { S2.nav.close(true); if (document.documentElement.classList.contains("menu-open")) S2.menu(false); });
  window.addEventListener("resize", function () { if (NAV.id) S2.nav.close(true); });
  window.addEventListener("scroll", S2.onScroll, { passive: true });
  /* v5.66: the busy hold (busyLook, beside focusLand) looks again whenever a control is disabled or enabled, or markup is
     drawn, anywhere (the root, so a sheet on the body counts too). Focus going anywhere, or a press anywhere but on the
     control waited for, forgets it. Wired here, once, with the site's other listeners: the focus helpers also run in the
     stand-in pages of tools/quiet-repaint-focus-v563.test.cjs and its siblings, which have no observer */
  if (window.MutationObserver) new MutationObserver(function () {
    try { busyLook(); } catch (e) { console.error("S2: focus could not be kept on a control busy with a write", e); }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
  document.addEventListener("focusin", function () { held = null; }, true);
  document.addEventListener("pointerdown", function (e) { if (held && !held.el.contains(e.target)) held = null; }, true);
  /* a sheet belongs to the page it opened on: leaving that page (Back, a swipe back, a link) closes it, or it stayed
     modal over the next page with #app inert and its buttons acting on the page that was left (review 2026-10-19). Keyed
     on the route NAME, so in-page hash updates and the desk's member record (#/desk/person/<id>) keep their sheets */
  window.addEventListener("hashchange", function () {
    if (here) spots[here] = window.scrollY;
    var n = S2.parse().name;
    /* v5.57 (twelfth review of v5.57): each layer of the page left is marked so (left), those closed here and those already
       sliding out (leaving), and S2.sheet's grip never opens one again over the next page */
    leaving.forEach(function (l) { if (l.at !== n) l.left = true; });
    layers.slice().forEach(function (l) { if (l.at !== n) { l.left = true; l.close(); } });
    S2.route(false, true, true);
  });
  /* v6.15 (nav-5): a visit a page starts from one of its own controls, where what follows the click needs the section
     drawn first (the Control Center opens a setup step right after its tab). A new history entry, as a link makes, routed
     at once: the scroll of the entry being left is noted as the hashchange listener notes it */
  S2.enter = function (hash) {
    if (here) spots[here] = window.scrollY;
    try { history.pushState(null, "", hash); }
    catch (e) { location.hash = hash; return; }   /* file:// in some browsers: the hashchange routes it a moment later */
    S2.route(false, false, true);
  };
  S2.boot = function () {
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    toastRoot(); S2.applyLook(); S2.shell(); S2.route(); S2.onScroll();
    document.dispatchEvent(new CustomEvent("s2:boot"));   /* the first page is drawn */
  };
})();
