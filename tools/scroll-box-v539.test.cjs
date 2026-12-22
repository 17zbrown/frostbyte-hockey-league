/* v5.39 (2026-12-12): the ONE scroll box. Commissioner, 2026-12-12: "can you fix the scrolling mechanics on the site where it
   separates the scrolling mechanics for the entire page, and the lists inside the page so you dont have to scroll down entire
   lists just to see items under those lists on the same page?"
   A long list scrolls inside its own box past a cap (at most 640px, in small-viewport units), so what sits under it is a
   short page scroll away; a short list keeps its own height. One definition: S2.sbox (src/s2/js/core.js) draws the box and
   keeps its spot through every repaint (one capture scroll listener, one MutationObserver, row anchors on data-row), and
   .sbox (src/s2/css/ui.css) styles it: overscroll auto down the page (no trap on a phone), contain sideways, a quiet mask
   fade at an edge with more to read (no glass), dropped while the box itself has the focus ring.
   Pins: the styles, the helper and its traps (a box that stayed and was scrolled on purpose keeps that scroll; no scroll write
   when nothing moved), the router's forget on a real visit, every list that uses the box (the draft room's pool, picks and
   board; every league table through Table(), the Stats tables among them; the profile's game log and club lines; a club's
   games; the camp pool; the drop-in tables; the Staff Desk's cases and members), their row anchors and the calls that send a
   box to its top on a new order, filter or search, the kit fix that keeps a row's own name cell from pinning to the top of a
   box, the comments' writing rules, the browser suites that drive it, and the changelog entry, found by version.
   UI only: no rule changes, so the rulebook's rules are untouched (checked against the v5.37 rule text this test pins).
   Browser checks: tools/ui/scrollbox.test.cjs (the Stats table) and tools/ui/draftroom.test.cjs ("the pool scrolls in its
   own box (v5.39)").
   Run: node tools/scroll-box-v539.test.cjs
   When a check fails, fix the code or the text, never the check. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const noDash = (t) => !DASHES.test(t) && !/ - /.test(t);
const count = (s, sub) => s.split(sub).length - 1;
/* the comments of a file that carry v5.39, so the writing rules are checked on what this change wrote */
const v539Comments = (s) => (s.match(/\/\*[\s\S]*?\*\//g) || []).filter((c) => /v5\.39/.test(c));

/* ------------------------------------------------------------------ the styles */
console.log("## the styles (src/s2/css/ui.css)");
const ui = R("src/s2/css/ui.css");
const sbox = (ui.match(/\n\.sbox \{[^}]*\}/) || [""])[0];
A("one .sbox rule: capped at min(62svh, 640px) unless a box sets --sbox-max, scrolling down",
  count(ui, "\n.sbox {") === 1 && /max-height: var\(--sbox-max, min\(62svh, 640px\)\)/.test(sbox) && /overflow-y: auto/.test(sbox), sbox);
A("no scroll trap: overscroll auto down the page, contain sideways", /overscroll-behavior-y: auto/.test(sbox) && /overscroll-behavior-x: contain/.test(sbox), sbox);
A("the edge fades are a mask on a box that scrolls, eased through two registered lengths",
  /@property --sb-t \{ syntax: "<length>"; inherits: false; initial-value: 0px; \}/.test(ui) && /@property --sb-b \{ syntax: "<length>"; inherits: false; initial-value: 0px; \}/.test(ui) &&
  /\.sbox\.sb-on \{ -webkit-mask-image: linear-gradient\(180deg, transparent, #000 var\(--sb-t\)/.test(ui) && /\.sbox\.sb-up \{ --sb-t: var\(--sb-top, 20px\); \}/.test(ui) && /\.sbox\.sb-dn \{ --sb-b: 40px; \}/.test(ui));
A("no glass: the box draws no blur behind it", !/backdrop-filter/.test(ui.slice(ui.indexOf("the ONE scroll box"), ui.indexOf("@media print { .sbox"))));
A("the fade steps aside while the box has the focus ring, and print shows every row",
  /\.sbox:focus-visible \{ -webkit-mask-image: none; mask-image: none; \}/.test(ui) && /@media print \{ \.sbox \{ max-height: none; overflow: visible;/.test(ui));
A("a table in a box: the header row rides over the rows (z 2, under a page's own pinned corner), no top fade, Tab stops below it",
  /:where\(\.sbox\) \.tbl thead th \{ z-index: 2; \}/.test(ui) && /\.sbox:has\(> \.tbl\) \{ scroll-padding-top: 56px; --sb-top: 0px; \}/.test(ui));
A("only the header row sticks: a row's own name cell (th scope=row) never pins to the top of a box", /\.tbl tbody th, \.tbl tfoot th \{ top: auto; \}/.test(ui));
const lg = R("src/s2/css/league.css"), pf = R("src/s2/css/profile.css");
A("the draft room's boxes: the pool under its rule, the club's picks with a pinned rule, the board",
  /\.lg-dr-pbox \{ border-top: 2px solid var\(--ink\); --sb-top: 0px; \}/.test(lg) && /\.lg-dr-rbox \{ --sbox-max: min\(40svh, 420px\); --sb-top: 0px;/.test(lg) &&
  /\.lg-dr-rbox::before \{ content: ""; position: sticky; top: 0;/.test(lg) && /\.lg-dr-bbox \{ --sbox-max: min\(36svh, 360px\); \}/.test(lg), lg.match(/\.lg-dr-[prb]box[^\n]*/g));
/* v6.15: the side fade moved to the kit (ui.css .x-more, core.js S2.edges), so every scroll box that scrolls both ways wears both */
A("a league table that scrolls both ways wears both fades at once (composited)", /\.sbox\.x-more\.sb-on:not\(:focus-visible\) \{[\s\S]*?mask-composite: intersect;/.test(ui) && !/lg-more\.sb-on/.test(lg));
A("the profile tables' pinned header corner rises over the header cells in a box", /\.sbox \.pf-tbl thead th:first-child \{ z-index: 3; \}/.test(pf));

/* ------------------------------------------------------------------ the helper */
console.log("\n## the helper (src/s2/js/core.js)");
const core = R("src/s2/js/core.js");
const helper = core.slice(core.indexOf("v5.39: the ONE scroll box"), core.indexOf("observe(document.documentElement, { childList: true, subtree: true });   /* the root"));
A("one definition: S2.sbox draws a region with its key and label, every value escaped",
  count(core, "S2.sbox = function (o)") === 1 && /data-sbox="' \+ S2\.esc\(o\.key\)/.test(helper) && /role="region" aria-label="' \+ S2\.esc\(o\.label\)/.test(helper) && /' id="' \+ S2\.esc\(o\.id\)/.test(helper));
A("its names are declared once in core.js's scope (a second var would silently overwrite the first)",
  ["var SB = ", "function sbRow(", "function sbNote(", "function sbEdges(", "function sbGive("].every((d) => count(core, d) === 1));
A("S2.sbox.top, S2.sbox.drop and S2.sbox.forget", /S2\.sbox\.drop = function \(el\)/.test(helper) && /S2\.sbox\.top = function \(el\) \{ var box = S2\.sbox\.drop\(el\); if \(box\) \{ box\.scrollTop = 0;/.test(helper) && /S2\.sbox\.forget = function \(\) \{ SB\.spots = \{\}; \}/.test(helper));
A("one capture listener notes each box's spot, passive", /document\.addEventListener\("scroll", function \(e\) \{[\s\S]*?hasAttribute\("data-sbox"\)[\s\S]*?sbNote\(b\); sbEdges\(b\);[\s\S]*?\{ capture: true, passive: true \}\);/.test(helper));
A("one MutationObserver on the root gives a spot back in the same task, before paint (a sheet on the body counts too)",
  /if \(window\.MutationObserver\) new MutationObserver\(function \(recs\)/.test(helper) && /SB\.seen\.add\(b\); SB\.ro\.observe\(b\); \}[^\n]*\n\s*sbGive\(b\);/.test(helper) &&
  /\}\)\.observe\(document\.documentElement, \{ childList: true, subtree: true \}\);   \/\* the root, so a sheet on the body counts too \*\//.test(core));
A("a spot is the box, its offset and the first row the reader sees (data-row), found by a binary search",
  /\{ el: box, y: y, row: row \? row\.getAttribute\("data-row"\) : null/.test(helper) && /while \(lo <= hi\) \{ var mid = \(lo \+ hi\) >> 1;/.test(helper));
A("a box that stayed and was scrolled on purpose in the same task keeps that scroll (the desk's J and K, a row brought into view)",
  /if \(s && s\.el === box && box\.scrollTop !== s\.y\) sbNote\(box\);/.test(helper));
A("the row the reader had at the top goes back to its place; no scroll write when nothing moved (a write stops a smooth scroll)",
  /box\.querySelector\('\[data-row="' \+ CSS\.escape\(s\.row\) \+ '"\]'\)/.test(helper) && /if \(Math\.abs\(d\) >= 1\) box\.scrollTop \+= d;/.test(helper));
A("a box is a tab stop only while it scrolls (down, or sideways for a wide table), with the fades told by sb-on, sb-up, sb-dn",
  /if \(h > 1 \|\| w > 1\) \{ if \(!box\.hasAttribute\("tabindex"\)\) box\.setAttribute\("tabindex", "0"\); \}/.test(helper) && /else if \(box\.getAttribute\("tabindex"\) === "0"\) box\.removeAttribute\("tabindex"\);/.test(helper) &&
  /classList\.toggle\("sb-on", h > 1\)/.test(helper) && /classList\.toggle\("sb-up", h > 1 && y > 1\)/.test(helper) && /classList\.toggle\("sb-dn", h > 1 && y < h - 1\)/.test(helper));
A("a box that grows or shrinks updates its fades (ResizeObserver), let go when the box leaves the page",
  /ro: window\.ResizeObserver \? new ResizeObserver/.test(helper) && /SB\.ro\.unobserve\(b\)/.test(core));
A("the router forgets every spot on a real visit and keeps them on a soft route (the pulse)", /if \(!soft\) S2\.sbox\.forget\(\);/.test(core));

/* ------------------------------------------------------------------ every list that uses it */
console.log("\n## every list that uses it");
const dr = R("src/s2/js/pages/draft.js"), lj = R("src/s2/js/pages/league.js"), pj = R("src/s2/js/pages/profile.js"), cj = R("src/s2/js/pages/camp.js"),
  pu = R("src/s2/js/pages/pickups.js"), dk = R("src/s2/js/pages/desk.js");
A("the draft room: the pool, the followed club's picks and your board, each its own box",
  /S2\.sbox\(\{ key: "drPool", id: "drPoolList", cls: "lg-dr-pbox", label: "Draft pool", html: drPoolHtml\(\) \}\)/.test(dr) &&
  /S2\.sbox\(\{ key: "drClub", cls: "lg-dr-rbox", label: M\.team\(code\)\.full \+ " draft"/.test(dr) && /S2\.sbox\(\{ key: "drBoard", cls: "lg-dr-bbox", label: "Your board"/.test(dr) && count(dr, "S2.sbox({") === 3);
A("the draft room's rows anchor on the player (pool and board)", /'<li class="lg-dr-pr" data-row="' \+ esc\(p\.id\) \+ '">/.test(dr) && /data-row="' \+ esc\(pid\) \+ '"/.test(dr));
A("the draft room sends a box to its top on a search, a position group or another club to follow", count(dr, "S2.sbox.top(") === 3);
A("the v5.37 draft card still works (drPkLinks, DR_PK_OPEN, drPkRelink)", /drPkLinks/.test(dr) && /DR_PK_OPEN/.test(dr) && /drPkRelink/.test(dr));
A("every league table through Table(): one box keyed by the table, labeled by its caption, rows anchored by rowKey",
  /T\.html = function \(\) \{ return S2\.sbox\(\{ key: T\.id, id: T\.id, cls: "tbl-wrap lg-tw " \+ \(T\.cls \|\| ""\), label: T\.caption \|\| "Table"/.test(lj) && count(lj, "S2.sbox({") === 1 &&
  /\(T\.rowKey \? ' data-row="' \+ esc\(T\.rowKey\(r\)\) \+ '"' : ""\)/.test(lj) && count(lj, "rowKey: function (l) { return l.pid; }") === 2 && /rowKey: function \(r\) \{ return r\.code; \}/.test(lj));
A("no table draws its own region by hand any more (the box is the one region, a tab stop only while it scrolls)", !/tbl-wrap[^"]*" tabindex="0" role="region"/.test(lj));
A("a league table's sort, search and skater group send its box to its top; Find me drops the spot before it scrolls to the row",
  /T\.repaint\(\); S2\.sbox\.top\(wrap\);/.test(lj) && count(lj, "S2.sbox.top(T.table)") === 2 && /S2\.sbox\.drop\(row\);/.test(lj));
A("the profile's tables (game log, club lines) are boxes keyed by the table, and a sort opens them at their top",
  /return S2\.sbox\(\{ key: id, id: id, cls: "tbl-wrap pf-tbl-wrap", label: label,/.test(pj) && /S2\.sbox\.top\(document\.getElementById\(a\.dataset\.tbl\)\)/.test(pj) && /S2\.sbox\.top\(document\.getElementById\(id\)\)/.test(pj));
A("a club's games are a box keyed by what it lists (Results, To play)", /S2\.sbox\(\{ key: "pfcGames-" \+ s\.games, id: "pfcGamesB"/.test(pj) && count(pj, "S2.sbox({") === 2);
A("the camp pool is a box keyed by its order and filters, rows anchored on the player",
  /S2\.sbox\(\{ key: "cpPool-" \+ CP\.sort \+ CP\.dir \+ CP\.unit \+ CP\.elig, cls: "tbl-wrap cp-tblw", label: "Training camp pool"/.test(cj) && /data-row="' \+ esc\(x\.pid\) \+ '"><td class="cp-c-who">/.test(cj));
A("the drop-in tables (games on file, a member's log per role) are boxes with rows anchored on the game",
  /S2\.sbox\(\{ key: "puList", cls: "tbl-wrap", label: "Drop-in games on file"/.test(pu) && /S2\.sbox\(\{ key: "puProf" \+ \(goalie \? "G" : "S"\), cls: "tbl-wrap"/.test(pu) &&
  /'<tr data-row="' \+ esc\(g\.id\) \+ '">/.test(pu) && /"<tr" \+ \(gm\.id \? ' data-row="' \+ esc\(gm\.id\) \+ '"' : ""\)/.test(pu));
A("the Staff Desk's cases (keyed by the view) and members (keyed by the filter and the search) are boxes, rows anchored",
  /S2\.sbox\(\{ key: "dkCases-" \+ st\.scope, cls: "dk-cbox", label: "Case list", html: caseRows\(list, sel\) \}\)/.test(dk) &&
  /S2\.sbox\(\{ key: "dkPeople-" \+ f \+ "-" \+ \(q \|\| ""\), cls: "dk-pbox", label: "Members"/.test(dk) && /data-case="' \+ c\.id \+ '" data-row="' \+ c\.id \+ '"/.test(dk) && /data-person="' \+ p\.id \+ '" data-row="' \+ p\.id \+ '"/.test(dk));
A("the case listbox keeps its own role inside the region (the box wraps it, never replaces it)", /'<div class="dk-crows" id="dkCaseRows" role="listbox" aria-label="Cases" data-kbd-list>'/.test(dk));
/* v6.00: Today's race table is a box too, sideways only (never capped in height; tools/race-table-v600.test.cjs) */
const tdj = R("src/s2/js/pages/today.js");
A("Today's race table is a box keyed by its table, named for a screen reader", /S2\.sbox\(\{ key: "tdRace" \+ \(d\.division \|\| ""\), label: name, cls: "td-stw"/.test(tdj));
const all = { "core.js": core, "draft.js": dr, "league.js": lj, "profile.js": pj, "camp.js": cj, "pickups.js": pu, "desk.js": dk };
const pages = fs.readdirSync(path.join(__dirname, "../src/s2/js/pages")).filter((f) => f.endsWith(".js"));
const users = pages.filter((f) => /S2\.sbox\(\{/.test(R("src/s2/js/pages/" + f))).sort();
A("the box is used by exactly the pages pinned here (a new user joins this test)", users.join() === ["camp.js", "desk.js", "draft.js", "league.js", "pickups.js", "profile.js", "today.js"].join(), users);

/* ------------------------------------------------------------------ writing rules */
console.log("\n## writing rules");
const css = { "ui.css": ui, "league.css": lg, "profile.css": pf };
const bad = [];
Object.keys(all).concat(Object.keys(css)).forEach((k) => { v539Comments(all[k] || css[k]).forEach((c) => { if (!noDash(c)) bad.push(k + ": " + c.slice(0, 80)); }); });
A("every v5.39 comment is free of dashes as punctuation", bad.length === 0, bad);
A("the helper's comment quotes the commissioner", /Commissioner, 2026-12-12: "can you fix the scrolling mechanics on the site/.test(ui));

/* ------------------------------------------------------------------ the browser suites */
console.log("\n## the browser suites");
const sbUi = R("tools/ui/scrollbox.test.cjs"), drUi = R("tools/ui/draftroom.test.cjs");
A("tools/ui/scrollbox.test.cjs drives the Stats table's box (pinned header, wheel, soft route, sort, visit, phone)",
  /## a long table is its own box/.test(sbUi) && /S2\.route\(true\)/.test(sbUi) && /mouse\.wheel/.test(sbUi) && /page\("#\/stats\?tab=skaters", 390\)/.test(sbUi));
A("tools/ui/draftroom.test.cjs drives the pool's box (a pick above the reader, a search, an empty pool, a phone)",
  /## the pool scrolls in its own box \(v5\.39\)/.test(drUi) && /a pick taken above the reader/.test(drUi) && /setViewportSize\(\{ width: 390, height: 812 \}\)/.test(drUi));

/* ------------------------------------------------------------------ the changelog and the rules */
console.log("\n## the changelog and the rules");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const log = rb.changelog.find((e) => e.version === "5.39");
A("v5.39 (found by version): dated, plain words, no dashes, the scroll box named",
  !!log && log.dateIso === "2026-12-12" && [log.summary].concat(log.items).every(noDash) && /scroll/i.test(log.summary), log && JSON.stringify(log));
const s2book = R("src/s2/js/rulebook.js");
A("the Season 2 site's rulebook copy carries the v5.39 entry (tools/s2-rulebook-js-build.cjs)", /"version":\s*"5\.39"|version:\s*"5\.39"|\\"version\\":\\"5\.39\\"/.test(s2book));
A("UI only: the rule text says nothing of a scroll box (no rule changed)", !/scroll box/i.test(JSON.stringify(rb.chapters || rb.sections || rb.paragraphs || "")));

console.log("\n" + n + " checks, " + fail + " failed");
process.exit(fail ? 1 : 0);
