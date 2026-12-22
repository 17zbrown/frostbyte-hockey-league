/* S2 concept: the header search, grouped and role-aware, with the rulebook in it.
   Commissioner, 2026-11-09: "The main search box should be able to search anything available to the player searching
   based on their league role. This includes showing rulebook items."
   - What may be found is S2.searchIndex (js/model.js): the league's clubs, players and games, and the pages and doors,
     which are S2.searchPages below (v6.15: read from the menus' one map, js/core.js S2.navIndex, already gated for the
     role; they were a list typed by hand in js/model.js). This file adds one more gate in front of every result: an
     entry whose address is a workspace the role cannot open is dropped, so the search never shows a door the menu hides
     (S2.WORKSPACES, the gate S2.route uses).
   - The rules are read from S2.RB (js/rulebook.js, the live rulebook; v5.00 swap, one book): every section in force, its
     number, title and text for a short snippet around the match, with the book's tokens filled as the rulebook page fills
     them (S2._league.rbText). Appendix A's shelved text is not offered: a search leads to the rules in force. No second
     copy of the rulebook lives here.
   - Results come in groups (Pages, Players, Clubs, Rules, Workspaces, Games), each word of the query marked; the
     palette's combobox (js/core.js S2.palette) draws them and keeps the arrow keys, Enter and Escape. */
(function () {
  "use strict";
  var S2 = window.S2;
  if (!S2 || !S2.palette) { console.error("js/search.js needs js/core.js first"); return; }
  var GROUPS = [["page", "Pages"], ["player", "Players"], ["club", "Clubs"], ["rule", "Rules"], ["work", "Workspaces"], ["game", "Games"]];
  var CAP = { page: 6, player: 5, club: 4, rule: 6, work: 6, game: 4 };
  var WS_HINT = {}; S2.WORKSPACES.forEach(function (w) { WS_HINT[w[1]] = 1; });   /* v6.15: the workspaces' names from their one list (they were typed again here) */

  /* ---------- the pages and doors, from the menus' one map (v6.15) ----------
     S2.navIndex (js/core.js) lists every page, tab and door the menus offer this role, under the menu's own name. This
     file adds only what a search needs on top of a menu link: an icon, by the page it opens, and the other words people
     type for it, by its address (a door that opens a form by "flow:<name>"). The words are never a second list of pages:
     a row exists because the map or a page's own views hold it, and tools/nav-consistency-v615.test.cjs pins that every
     address below is one the map, a workspace or OFF_MAP offers. OFF_MAP names the pages no menu holds, once */
  var OFF_MAP = [["Terms of play", "#/terms"], ["Privacy", "#/privacy"], ["Drop-in games", "#/pickups"], ["You", "#/you"]];
  var ICON = { today: "today", games: "scores", standings: "stats", stats: "stats", clubs: "clubs", season: "calendar", draft: "trophy", bidding: "bolt", camp: "people",
    pickups: "scores", you: "you", hq: "shield", desk: "wrench", control: "gear" };
  var KW = {
    "#/today": "home tonight", "#/games": "schedule scores results nights",
    "#/standings": "table", "#/standings?view=division": "divisions", "#/standings?view=league": "standings overall", "#/standings?view=race": "clinched magic number",
    "#/standings?view=playoffs": "bracket", "#/standings?view=power": "power",
    "#/stats": "statistics", "#/stats?tab=leaders": "stat leaders titles", "#/stats?tab=skaters": "skater stats points goals", "#/stats?tab=goalies": "goalie goaltender stats save percentage gaa",
    "#/stats?tab=teams": "teams", "#/stats?tab=players": "directory",
    "#/stats?tab=awards": "player of the week titles trophies trophy stanley cup champions presidents wales campbell bowl art ross rocket richard jennings",
    "#/clubs": "teams", "#/clubs?view=moves": "transactions signings waivers trades log", "#/clubs?view=moves&kind=trade": "completed trades",
    "#/news": "stories recaps night recap power rankings articles",
    "#/season": "dates draft playoffs calendar", "#/draft": "mock draft picks board", "#/bidding": "saturday bidding auction bids lots live room",
    "#/camp": "camp pool requests waivers games eligible bidding", "#/rulebook": "rules",
    "flow:register": "sign up signup join the season", "flow:owner": "owner application franchise", "flow:staff": "staff application league office committee",
    "flow:case": "file a case action center league office", "flow:message": "message conversation inbox",
    "#/you?tab=inbox&show=cases": "cases file a case complaint appeal trade request position change forfeit",
    "#/terms": "terms legal rules of play", "#/privacy": "privacy data stored delete account",
    "#/pickups": "drop-in drop-ins pickups pickup games lobby results box scores", "#/you": "profile account",
    "#/you?tab=inbox": "notifications alerts messages", "#/you?tab=applications": "owner staff application",
    "#/hq": "front office club", "#/hq?tab=roster": "roster and cap salary contracts", "#/hq?tab=trades": "trade offers block requests counter", "#/hq?tab=lineups": "lineup t-30 lock",
    "#/hq?tab=nights": "availability servers lobby codes", "#/hq?tab=bidding": "bid board saturday bidding ceilings targets waivers claims", "#/hq?tab=office": "seats gm agm permissions",
    "#/desk": "staff today attention", "#/desk?tab=cases": "complaints trade requests appeals tickets", "#/desk?tab=games": "games desk forfeits sittings box score stats manager",
    "#/desk?tab=availability": "lineups filed nights", "#/desk?tab=applications": "owner staff management vote", "#/desk?tab=people": "members discipline suspensions roles",
    "#/desk?tab=transactions": "moves waivers signings log", "#/desk?tab=newsroom": "news stories write publish",
    "#/desk?tab=awards": "awards desk players of the week player of the month finalists all-cghl teams playoff mvp gm owner of the year most improved publish",
    /* the six committees (2026-11-23), found by their names and their charters' words */
    "#/desk?tab=committees": function () { return "committee managers " + (S2.COMMITTEE_DEFS ? S2.COMMITTEE_DEFS.map(function (c) { return c.name + " " + c.charter.join(" "); }).join(" ").toLowerCase() : ""); },
    "#/control": "commissioner overview", "#/control?tab=tonight": "live ops", "#/control?tab=setup": "stepper holidays schedule draft", "#/control?tab=growth": "members funnel cohorts",
    "#/control?tab=clubs": "owners franchises", "#/control?tab=staff": "staffing committees managers", "#/control?tab=system": "automations cron jobs health"
  };
  /* an address as the map wrote it, less a path or a season before its hash (S2.seasonHref on an archive) */
  function hashOf(href) { var i = String(href || "").indexOf("#"); return i < 0 ? "" : href.slice(i); }
  S2.searchPages = function () {
    return S2.navIndex(OFF_MAP).map(function (x) {
      var kw = KW[x.flow ? "flow:" + x.flow : hashOf(x.href)];
      return { label: x.label, hint: x.hint, href: x.href, flow: x.flow, type: x.type, icon: x.flow ? "plus" : ICON[route(x.href)] || "doc",
        kw: (typeof kw === "function" ? kw() : kw || "") + (x.hint === "You" ? " me my" : "") };
    });
  };
  S2._search = { KW: KW, OFF_MAP: OFF_MAP };   /* for tools/nav-consistency-v615.test.cjs */

  /* ---------- the rules, read from the live book (once) ---------- */
  var RULES = null;
  function rules() {
    if (RULES) return RULES;
    var fill = S2._league && S2._league.rbText;
    if (!S2.RB) { console.error("S2 search: js/rulebook.js is not loaded, so rules cannot be searched"); return (RULES = []); }
    if (!fill) { console.error("S2 search: js/pages/league.js is not loaded, so the rulebook's tokens cannot be filled"); return (RULES = []); }
    RULES = [];
    S2.RB.chapters.forEach(function (c) {
      if (!c.shelved) c.sections.forEach(function (s) { RULES.push({ id: s.id, title: s.title, text: s.paragraphs.map(function (p) { return fill(p); }).join(" ") }); });
    });
    if (!RULES.length) console.error("S2 search: S2.RB holds no section in force");
    return RULES;
  }

  /* ---------- matching: every word must appear; marks wrap each word ---------- */
  function words(q) { return q.toLowerCase().split(/\s+/).filter(Boolean); }
  function hits(hay, ws) { hay = hay.toLowerCase(); return ws.every(function (w) { return hay.indexOf(w) >= 0; }); }
  function mark(text, ws) {
    var t = String(text || ""), lt = t.toLowerCase(), spans = [];
    ws.forEach(function (w) { var i = 0, j; while (w && (j = lt.indexOf(w, i)) >= 0) { spans.push([j, j + w.length]); i = j + w.length; } });
    spans.sort(function (a, b) { return a[0] - b[0]; });
    var out = "", at = 0;
    spans.forEach(function (s) { if (s[0] < at) return; out += S2.esc(t.slice(at, s[0])) + "<mark>" + S2.esc(t.slice(s[0], s[1])) + "</mark>"; at = s[1]; });
    return out + S2.esc(t.slice(at));
  }
  /* a short window of the rule's text around the first matched word, cut at word edges */
  function snippet(text, ws) {
    var lt = text.toLowerCase(), i = -1;
    ws.forEach(function (w) { var j = lt.indexOf(w); if (j >= 0 && (i < 0 || j < i)) i = j; });
    if (i < 0) return text.length > 110 ? text.slice(0, text.lastIndexOf(" ", 110)) + "…" : text;
    var a = Math.max(0, text.lastIndexOf(" ", Math.max(0, i - 40))), b = text.indexOf(" ", Math.min(text.length, i + 80));
    if (b < 0) b = text.length;
    return (a > 0 ? "…" : "") + text.slice(a, b).trim() + (b < text.length ? "…" : "");
  }
  function route(href) { var m = /^#\/([^?\/]*)/.exec(hashOf(href)); return m ? m[1] : ""; }
  function open(href) {   /* the same gate S2.route applies: a workspace this role does not hold is never offered */
    var ws = S2.WORKSPACES.filter(function (w) { return w[0] === route(href); })[0];
    return !ws || S2.has(ws[2]);
  }
  function groupOf(x) {
    if (WS_HINT[x.hint]) return "work";
    /* v6.06: by address, as players and games are. It read the word Division in the hint, and Season 2 has no
       divisions (Rule 8.1), so every club was filed under Pages and the Clubs group never showed */
    if (/^#\/club\//.test(x.href)) return "club";
    if (/^#\/player\//.test(x.href)) return "player";
    if (/^#\/game\//.test(x.href)) return "game";
    return "page";
  }

  /* the grouped results for a query: [{ g, label, items: [{ href, icon, html, sub }] }] */
  S2.search = function (q) {
    var ws = words(q || ""), by = {};
    GROUPS.forEach(function (g) { by[g[0]] = []; });
    var all = (S2.searchIndex ? S2.searchIndex() : []).filter(function (x) { return open(x.href); });
    if (!ws.length) {   /* nothing typed: the pages a role reaches most, as before */
      all.filter(function (x) { return groupOf(x) === "page"; }).slice(0, 8).forEach(function (x) { by.page.push({ href: x.href, flow: x.flow, type: x.type, icon: x.icon, html: S2.esc(x.label), sub: S2.esc(x.hint || "") }); });
    } else {
      all.forEach(function (x) {
        if (!hits(x.label + " " + (x.kw || "") + " " + (x.hint || ""), ws)) return;
        var g = groupOf(x);
        by[g].push({ href: x.href, flow: x.flow, type: x.type, icon: x.icon, html: mark(x.label, ws), sub: mark(x.hint || "", ws), first: x.label.toLowerCase().indexOf(ws[0]) === 0 });
      });
      rules().forEach(function (r) {
        if (!hits("rule " + r.id + " " + r.title + " " + r.text, ws)) return;
        var inHead = hits("rule " + r.id + " " + r.title, ws);
        /* v5.00 swap (e6): the whole book has many sections that mention a word in passing, so book order alone buried the
           rule that is about it ("waiver" listed 2.2 to S2.4 and cut S2.5, the waiver rule, at the cap): a rule whose text
           uses the words more often ranks higher */
        var lt = r.text.toLowerCase(), uses = ws.reduce(function (a, w) { return a + lt.split(w).length - 1; }, 0);
        by.rule.push({ href: "#/rulebook?rule=" + r.id, icon: "doc", html: "Rule " + mark(r.id, ws) + " · " + mark(r.title, ws),
          sub: inHead ? S2.esc(snippet(r.text, [])) : mark(snippet(r.text, ws), ws), first: inHead, uses: uses });
      });
      /* a label that starts with the first word comes first in its group, then (rules) the more uses, the index order otherwise */
      Object.keys(by).forEach(function (k) { by[k] = by[k].map(function (x, i) { x.i = i; return x; }).sort(function (a, b) { return (b.first - a.first) || (b.uses || 0) - (a.uses || 0) || a.i - b.i; }); });
    }
    return GROUPS.filter(function (g) { return by[g[0]].length; }).map(function (g) { return { g: g[0], label: g[1], items: by[g[0]].slice(0, CAP[g[0]]) }; });
  };
})();
