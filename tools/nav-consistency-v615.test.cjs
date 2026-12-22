/* v6.15 (2026-12-22): the navigation and wayfinding part of the full audit. The commissioner: "Make sure nothing on the
   site looks bolted on or doesnt seem integrated well, and fix it. Items like extra menus added or ways different items
   are used can be checked first."
   This file pins each thing that package made one, and three page bugs it fixed with them:
   - the search's pages come from the menus' one map and each page's own views (S2.navIndex, S2.searchPages), never a
     second list;
   - the League menu's Standings and Stats columns read the pages' own view lists (one name for the tab's place);
   - one rule for a workspace's sections: a history entry each, drawn in place (S2.route's update hook, S2.enter);
   - one breadcrumb (S2.crumbs), one set of tab strip metrics (--utab-*), the desk's one row of views on the Awards desk;
   - You's second Workspaces list only where the bar has none, and the bell named Inbox;
   - the ban screen on a short phone, the play style map's median label, and stored state kept per member (the lobby,
     the ban appeal).
   Where it can, it runs this repository's own source text (the same code the browser runs) on small stand-ins. What
   needs a browser is in tools/ui/nav.test.cjs ("the second navigation package") and tools/ui/live.test.cjs.
   Run: node tools/nav-consistency-v615.test.cjs */
const fs = require("fs"), path = require("path");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 400))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const J = (f) => R("src/s2/js/" + f + ".js"), C = (f) => R("src/s2/css/" + f + ".css");
const core = J("core"), model = J("model"), search = J("search"), live = J("live"), lobby = J("lobby"),
  league = J("pages/league"), you = J("pages/you"), hq = J("pages/hq"), control = J("pages/control"), desk = J("pages/desk"), gamedesk = J("pages/gamedesk"),
  deskawards = J("pages/deskawards"), profile = J("pages/profile"), today = J("pages/today");
/* a function's (or a multi-line var's) own text, from its first line to the first line that closes it at the same indent */
const block = (src, start) => { const i = src.indexOf(start); if (i < 0) return ""; const ind = /^ */.exec(src.slice(src.lastIndexOf("\n", i) + 1, i + start.length))[0], j = src.indexOf("\n" + ind + "}", i); return j < 0 ? "" : src.slice(i, src.indexOf("\n", j + 1)); };
/* one whole line that starts with this text */
const line = (src, start) => { const i = src.indexOf(start); return i < 0 ? "" : src.slice(i, src.indexOf("\n", i)); };
const quiet = { error() {} };

console.log("# the search's pages are the menus' own (nav-3)");
const navSrc = [line(core, "  function call(f, what) {"), block(core, "  function may(o) {"), block(core, "  S2.navGroups = function () {"), block(core, "  function navTabs(ws) {"),
  block(core, "  function colLinks(g, c) {"), block(core, "  S2.navIndex = function (extra) {")];
A("the map's readers are found in js/core.js", navSrc.every((s) => s.length > 40), navSrc.map((s) => s.length));
const nav = (hats) => {
  const S2 = { has: (h) => hats.includes(h), WORKSPACES: [["desk", "Staff Desk", "staff", "League staff"]],
    pages: { desk: { views: [["today", "Today"], ["cases", "Cases"], ["awards", "Awards", "awards"]] }, you: { get views() { return [["week", "Your week"], ["inbox", "Inbox"]]; } } },
    NAV: [{ id: "today", t: "Today", href: "#/today" },
      { id: "league", t: "League", cols: [{ h: "League", lead: 1, links: [{ t: "Standings", href: "#/standings" }] }, { h: "Stats", links: function () { return [{ t: "Club stats", href: "#/stats?tab=teams" }]; } }] },
      { id: "season", t: "Season", cols: [{ h: "Season", lead: 1, links: [{ t: "Season 2", href: "#/season" }] },
        { h: "Take part", links: [{ t: "Register", href: "#/season", flow: "register" }, { t: "Join with Discord", href: "#/you", not: "member" }, { t: "Full calendar", href: "#/season", arrow: 1 }] }] },
      { id: "work", t: "Workspaces", hat: "member", cols: [{ h: "Staff Desk", hat: "staff", tabs: "desk", links: [{ t: "Staff Desk", href: "#/desk" }] }] },
      { id: "inbox", t: "Action Center", hat: "member", cols: [{ h: "Your cases", links: [{ t: "All your cases", href: "#/you?tab=inbox&show=cases", arrow: 1 }] },
        { h: "File a case", links: [{ t: "Complaint", href: "#/you?tab=inbox", flow: "case", type: "complaint" }] }] }] };
  new Function("S2", "HATS", "console", navSrc.join("\n"))(S2, { member: 1, staff: 1, awards: 1 }, quiet);
  return S2;
};
const rows = (hats, extra) => nav(hats).navIndex(extra).map((x) => [x.label, x.hint, x.href, x.flow, x.type].filter(Boolean).join(" | "));
const guest = rows([]), staff = rows(["member", "staff"]), stats = rows(["member", "staff", "awards"]);
A("a bar page and a menu's lead link are pages, a column's link sits under its heading, a column that is a function is read",
  guest.includes("Today | Page | #/today") && guest.includes("Standings | Page | #/standings") && guest.includes("Club stats | Stats | #/stats?tab=teams"), guest);
A("a door that opens a form is a row with its form, beside the page at the same address", guest.includes("Register | Take part | #/season | register") && guest.includes("Season 2 | Page | #/season"), guest);
A("an arrow link is left out when its page has a row, and takes its menu's name when it has none",
  !guest.some((x) => /Full calendar/.test(x)) && staff.includes("Action Center | Your cases | #/you?tab=inbox&show=cases") && !staff.some((x) => /All your cases/.test(x)), staff);
A("a guest finds no workspace, no section of You and no guest door is shown to a member", !guest.some((x) => /Staff Desk|\| You \|/.test(x)) && guest.includes("Join with Discord | Take part | #/you") && !staff.some((x) => /Join with Discord/.test(x)), guest);
A("a workspace and its tabs carry the workspace's name, from the page's own views", staff.includes("Staff Desk | Staff Desk | #/desk") && staff.includes("Cases | Staff Desk | #/desk?tab=cases"), staff);
A("a tab with a hat is found only by a reader who wears it (the Awards desk)", !staff.some((x) => /tab=awards/.test(x)) && stats.includes("Awards | Staff Desk | #/desk?tab=awards"), stats);
A("You's sections come from its own views, for a member", staff.includes("Your week | You | #/you?tab=week") && staff.includes("Inbox | You | #/you?tab=inbox"), staff);
A("a page no menu holds is added once, and never over a row the map already has", rows([], [["Privacy", "#/privacy"], ["Standings again", "#/standings"]]).filter((x) => /Privacy \| Page|Standings again/.test(x)).join() === "Privacy | Page | #/privacy");
A("the footer and the menu read a column through the same reader", core.includes("return c ? colLinks(G[id], c).map(function (l) { return [l.t, l.href, l.flow]; }) : [];") && core.includes("var links = colLinks(g, c);"));
A("js/model.js types no page: its search rows start from S2.searchPages", model.includes("const out = S2.searchPages ? S2.searchPages() : [];") && !/hint: "(Page|You|Team HQ|Staff Desk|Control Center)"/.test(model) && !/\[\["Today", "#\/today"/.test(model));
A("Team HQ and You list their sections as [id, name], as the menu's reader expects (a third entry is a hat)",
  hq.includes("get views() { return hqTabs().map(function (x) { return [x[0], x[1]]; }); },") && you.includes("get views() { return youTabs().map(function (x) { return [x[0], x[1]]; }); },"));

/* js/search.js on a stand-in S2: the icon and the extra words are looked up by address, never a second list of pages */
const SS = { palette() {}, WORKSPACES: [["hq", "Team HQ", "office", ""], ["desk", "Staff Desk", "staff", ""], ["control", "Control Center", "commish", ""]], COMMITTEE_DEFS: [{ name: "Officiating", charter: ["Forfeits"] }],
  navIndex: (extra) => [{ label: "Standings", hint: "Page", href: "#/standings" }, { label: "Season 1 archive", hint: "Season", href: "?season=1#/standings" }, { label: "Register", hint: "Take part", href: "#/season", flow: "register" },
    { label: "Inbox", hint: "You", href: "#/you?tab=inbox" }, { label: "Committees", hint: "Staff Desk", href: "#/desk?tab=committees" }, { label: "Rulebook", hint: "Page", href: "#/rulebook" }].concat(extra.map((x) => ({ label: x[0], hint: "Page", href: x[1] }))) };
let ran = "";
try { new Function("window", "document", search)({ S2: SS }, {}); } catch (e) { ran = String(e); }
A("js/search.js runs on a stand-in", ran === "" && typeof SS.searchPages === "function", ran);
const sp = ran || !SS.searchPages ? [] : SS.searchPages(), by = (l) => sp.filter((x) => x.label === l)[0] || {};
A("a row takes its icon from the page it opens, through a season in front of the hash, and a form's door the plus", by("Standings").icon === "stats" && by("Season 1 archive").icon === "stats" && by("Register").icon === "plus" && by("Rulebook").icon === "doc", sp.map((x) => x.label + ":" + x.icon));
A("...and its extra words by address or form: sign up finds Register, a committee's name finds Committees, me finds You's sections",
  /sign up/.test(by("Register").kw) && by("Register").flow === "register" && /officiating forfeits/.test(by("Committees").kw) && / me my$/.test(by("Inbox").kw), [by("Register").kw, by("Committees").kw, by("Inbox").kw]);
A("the pages no menu holds are named once, and the import page is not among them (v4.72: linked only from the lobby rooms)",
  ["Terms of play", "Privacy", "Drop-in games", "You"].every((l) => by(l).href) && !SS._search.OFF_MAP.some((x) => /import/.test(x[1])), SS._search && SS._search.OFF_MAP);
/* every address the words are keyed by is one the site offers: a registered page, and for a tab or a view, an id in that
   page's own list. A row for a tab that is gone fails here */
const allJs = fs.readdirSync(path.join(ROOT, "src/s2/js")).filter((f) => /\.js$/.test(f)).map((f) => J(f.replace(/\.js$/, ""))).concat(fs.readdirSync(path.join(ROOT, "src/s2/js/pages")).map((f) => J("pages/" + f.replace(/\.js$/, "")))).join("\n");
const list = (src, start) => { const i = src.indexOf(start); return i < 0 ? "" : src.slice(i, src.indexOf("];", i)); };   /* a list may run over several lines */
const LISTS = { standings: list(league, "  var ST_VIEWS = "), stats: list(league, "  var SX_TABS = "), desk: list(desk, "  var PANES = "), control: list(control, "  var TABS = "), hq: list(hq, "  var HQ_TABS = "), you: list(hq, "  var YOU_TABS_ALL = ") };
const stray = Object.keys(ran ? {} : SS._search.KW).filter((k) => {
  if (k.indexOf("flow:") === 0) return !core.includes('flow: "' + k.slice(5) + '"');
  const m = /^#\/([a-z-]+)(?:\?(tab|view)=([a-z]+))?(.*)$/.exec(k);
  if (!m || !allJs.includes('S2.page("' + m[1] + '"')) return true;
  if (m[4]) return !core.includes('href: "' + k + '"');   /* an address with more in it is one the map itself writes */
  return m[3] ? !(LISTS[m[1]] ? LISTS[m[1]].includes('["' + m[3] + '", "') : core.includes('href: "' + k + '"')) : false;
});
A("every address with extra words is a page the site has, and a tab or view its page lists", !ran && Object.keys(SS._search.KW).length > 40 && stray.length === 0, stray);
A("the page lists the words are checked against are found", Object.keys(LISTS).every((k) => LISTS[k].length > 30), Object.keys(LISTS).filter((k) => LISTS[k].length <= 30));

console.log("# one name for a view, on its tab and in the menu (nav-13)");
const views = (v) => new Function(line(league, "  var " + v + " = ") + "\nreturn " + v + ";")();
const pv = new Function("S2", "console", block(core, "  function pageViews(page, key) {") + "\nreturn pageViews;")({ pages: { standings: { views: views("ST_VIEWS") }, stats: { views: views("SX_TABS") } } }, quiet);
const menuSt = pv("standings", "view")(), menuSx = pv("stats", "tab")();
A("the League menu's Standings column is the page's own views, under each view's full name", menuSt.map((l) => l.t).join() === "Division,League table,Playoff race,Projected playoffs,Power rankings" && menuSt[1].href === "#/standings?view=league", menuSt);
A("...and its Stats column the page's own tabs: Club stats in the menu, Clubs on the tab under the Stats title", menuSx.map((l) => l.t).join() === "Leaders,Skaters,Goaltenders,Club stats,Players,Awards" && menuSx[3].href === "#/stats?tab=teams" && views("SX_TABS")[3][1] === "Clubs", menuSx);
A("the menu types neither list again, and the pages hand their lists to it", core.includes('{ h: "Standings", links: pageViews("standings", "view") },') && core.includes('{ h: "Stats", links: pageViews("stats", "tab") },') && !core.includes('t: "League table"') &&
  league.includes("get views() { return M ? stViews() : ST_VIEWS; },") && league.includes("views: SX_TABS,"));
A("a page with no list is said in the console, never a silent empty column", pv("nowhere", "tab")().length === 0 && /console\.error\("S2\.nav: the " \+ page \+ " page lists no views"\)/.test(core));
A("the tab strip takes only the id and the label, so a full name is never a tooltip on the tab", league.includes("utabs(id, items.map(function (it) { return [it[0], it[1]]; }), cur, label)"));

console.log("# a workspace's sections: one history entry each, drawn in place (nav-5)");
const route = block(core, "  S2.route = function (soft, restore, moved) {");
A("the router hands a move inside the page on screen to that page's update, and draws in full when it does not take it",
  route.includes("if (moved && !soft && def.update && was === def) {") && route.includes("took = def.update(r) === true;") && route.indexOf("def.update(r)") < route.indexOf("html = def.render(r);"), route.length);
A("...a throw in update is said in the console and the page is drawn in full (no silent catch)", /catch \(e\) \{ took = false; console\.error\("S2 page update\(\) failed, so the page is drawn again in full:", e\); \}/.test(route));
A("...only a move counts: the hashchange listener and S2.enter say so, S2.route() alone draws the whole page", core.includes("    S2.route(false, true, true);\n  });") && /S2\.enter = function \(hash\) \{[\s\S]{0,400}S2\.route\(false, false, true\);/.test(core) &&
  route.includes("var was = drawn; drawn = null;") && route.includes("    endsBand(page);\n    drawn = def;"));
A("...Back or Forward to a section gives back where the reader was", route.includes("if (spots[key] != null) window.scrollTo(0, spots[key]);"));
A("S2.enter notes the scroll of the entry it leaves, as the hashchange listener does", /S2\.enter = function \(hash\) \{\n    if \(here\) spots\[here\] = window\.scrollY;/.test(core));
A("Control Center: a tab is entered, never written over the entry (Back left the workspace), and the page draws it",
  control.includes('S2.enter("#/control" + (tab === "overview" ? "" : "?tab=" + tab));') && !control.includes('history.replaceState(null, "", "#/control"') &&
  control.includes('update: function (r) { var root = S2.$("#page"); if (!S2.$("#ccPane", root)) return false; showTab(root, tabOf(r)); return true; },'));
A("...and names its tab in the title, as the other workspaces name a section", control.includes('return t === "overview" ? "Control Center" : TABS.filter(function (x) { return x[0] === t; })[0][1] + " · Control Center"; },'));
A("Staff Desk: a new section is entered through the router and drawn by the page's update, a page under a section is drawn in full",
  desk.includes("if (push && !to) { if (location.hash !== hash) { S2.enter(hash); return; } push = false; }") && desk.includes('update: function (r) { if (!$("#dk") || r.arg) return false; swapTo(null, true, r); return true; },'));
A("...and a repaint in place keeps the entry's state, where the router's scroll key rides", desk.includes('if (!to) history.replaceState(history.state, "", hash);') && !desk.includes('history[push ? "pushState" : "replaceState"](null'));

console.log("# one breadcrumb (nav-11)");
const crumbs = new Function("S2", block(core, "  S2.crumbs = function (trail, cls) {") + "\nreturn S2.crumbs;")({ esc: (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;") });
A("S2.crumbs draws the trail, ending on the page itself, with a page's class and a link's own attributes",
  crumbs([["#/desk", "Staff Desk", ' data-pane="today"'], ["", "A <b>"]], "dk-crumbs") === '<nav class="crumbs dk-crumbs" aria-label="Breadcrumb"><a href="#/desk" data-pane="today">Staff Desk</a><span aria-hidden="true">/</span><span aria-current="page">A &lt;b></span></nav>' &&
  crumbs([["#/news", "News"], ["", "Story"]]).indexOf('<nav class="crumbs" aria-label="Breadcrumb"><a href="#/news">News</a>') === 0, crumbs([["#/desk", "Staff Desk", ' data-pane="today"'], ["", "A <b>"]], "dk-crumbs"));
const pagesDir = fs.readdirSync(path.join(ROOT, "src/s2/js/pages")), ownNav = pagesDir.filter((f) => /aria-label="Breadcrumb"/.test(J("pages/" + f.replace(/\.js$/, ""))));
A("no page builds a breadcrumb of its own", ownNav.length === 0, ownNav);
A("the desk, the Game desk, a profile and a game go through it", desk.includes('"dk-crumbs");') && gamedesk.includes('DESK.deskCrumbs("games", t)') && profile.includes('function crumb(links, here) { return S2.crumbs(links.concat([["", here]]), "pfx-crumb"); }') &&
  today.includes('S2.crumbs([["#/games", "Games"], [M.stageHref(g), M.stageText(g)], ["", g.away + " at " + g.home]], "td-crumbs")'));
const css = { ui: C("ui"), league: C("league"), profile: C("profile"), control: C("control"), desk: C("desk"), today: C("today"), hq: C("hq") };
A("...and no page styles its trail's links again: a page sets only the room around it", !/\.(dk-crumbs|td-crumbs|pfx-crumb) (a|\[aria-current\])/.test(css.desk + css.today + css.profile) && css.desk.includes(".crumbs.dk-crumbs { margin:") && css.today.includes(".crumbs.td-crumbs { margin: 0; min-height: 44px; }"));
A("the phone's back link is one look, set once: Team HQ's and the Staff Desk's keep only their place",
  css.ui.includes(".hqx-back, .dk-back { align-items: center; gap: 2px; min-height: 44px; padding: 0 10px 0 4px; font: 400 1.0625rem/1 var(--font); color: var(--accent-ink); }") && css.ui.includes(".hqx-back svg, .dk-back svg { width: 24px; height: 24px; }") &&
  !/\.(hqx|dk)-back(?: svg)? \{[^}]*(font:|width:|color:|min-height:)/.test(css.hq + css.desk));
A("a club's band still carries its trail at full ink (a faded white on Detroit red measured 3.8:1)", css.profile.includes(".pfx-hero .pfx-crumb, .pfx-hero .kicker { color: inherit; }") && css.ui.includes(".band.club .crumbs [aria-current] { color: inherit; }"));

console.log("# one set of tab strip metrics (nav-6), and the desk's one row of views (nav-20)");
const defs = Object.keys(css).filter((k) => /--utab-[a-z-]+:/.test(css[k]));
A("the strip's size, weight, tracking, height and line are set once, in the kit", defs.join() === "ui" && /:root \{ --utab-weight: 750; --utab-size: \.875rem; --utab-track: \.1em; --utab-h: 50px; --utab-line: 3px;\n  --utab-sm-size: \.75rem; --utab-sm-track: \.02em; --utab-sm-h: 44px; --utab-sm-line: 2px; \}/.test(css.ui), defs);
/* each strip's label rule, and the rule that draws its line */
const rule = (src, start) => { const i = src.indexOf(start); return i < 0 ? "" : src.slice(i, src.indexOf("}", i) + 1); };
const strip = { league: rule(css.league, ".lg-utabs button { position: relative;"), profile: rule(css.profile, ".pfx-tabs button { position: relative;"), control: rule(css.control, ".cc-tabs a { position: relative;"), desk: rule(css.desk, "  .dk-side a { min-height:") };
const mark = { league: rule(css.league, ".lg-utabs .thumb {"), profile: rule(css.profile, ".pfx-tabs .thumb {"), control: rule(css.control, ".cc-tabs a::after {"), desk: rule(css.desk, "  .dk-side a::after {") };
A("the league pages', the Control Center's and the desk's strips read the full set", ["league", "control", "desk"].every((k) => ["--utab-weight", "--utab-size", "--utab-track", "--utab-h"].every((v) => strip[k].includes("var(" + v + ")")) && mark[k].includes("height: var(--utab-line)")),
  Object.keys(strip).map((k) => strip[k].length + "/" + mark[k].length));
A("a profile's switch reads the small set, and a club's sections the full one", ["--utab-weight", "--utab-sm-size", "--utab-sm-track", "--utab-sm-h"].every((v) => strip.profile.includes("var(" + v + ")")) && mark.profile.includes("height: var(--utab-sm-line)") &&
  css.profile.includes(".pfx-tabs.lg button { min-height: var(--utab-h); font-size: var(--utab-size); letter-spacing: var(--utab-track); }\n.pfx-tabs.lg .thumb { height: var(--utab-line); }") &&
  css.league.includes(".lg-utabs.sm button { min-height: var(--utab-sm-h); font-size: var(--utab-sm-size); letter-spacing: var(--utab-sm-track); }\n.lg-utabs.sm .thumb { height: var(--utab-sm-line); }"), [strip.profile, mark.profile]);
A("...and none of the four writes a size, a tracking, a height or a line of its own", Object.keys(strip).every((k) => strip[k].length > 60 && !/font: \d|font-size: [.\d]|letter-spacing: [.\d]|min-height: \d/.test(strip[k]) && !/height: \d/.test(mark[k])),
  Object.keys(strip).filter((k) => /font: \d|font-size: [.\d]|letter-spacing: [.\d]|min-height: \d/.test(strip[k]) || /height: \d/.test(mark[k])));
A("the Awards desk switches its sections with the desk's own row of views, its id and data-v kept",
  deskawards.includes('\'<div class="dk-views" id="dkAwSeg" role="group" aria-label="Awards">\'') && deskawards.includes('class="dk-chip" data-v="') && !/S2\.segmented\(|class="seg /.test(deskawards) && !css.desk.includes(".dk-aw-tools"));
A("...a press marks the row and draws the section in place, focus kept", /function showSection\(v\) \{[\s\S]{0,400}setAttribute\("aria-pressed", String\(b\.dataset\.v === v\)\)[\s\S]{0,200}S2\.keepFocus\(/.test(deskawards) &&
  deskawards.includes('if (view) { if (view.getAttribute("aria-pressed") !== "true") showSection(view.dataset.v); return true; }'));

console.log("# You's second Workspaces list, and the bell's name (nav-7, nav-16)");
A("You draws its Workspaces list only below the width where the bar's own menu appears (1180px, the bar's breakpoint)",
  you.includes('<div class="hqx-ws-more">') && css.hq.includes("@media (min-width: 1180px) { .hqx-ws-more { display: none; } }") && core.includes('matchMedia("(min-width: 1180px)")'));
A("the bell is named Inbox, with its count, as the page it opens", core.includes('aria-label="Inbox"') && live.includes('"Inbox, "') && !/aria-label="Notifications/.test(core) && !/"Notifications/.test(live));

console.log("# stored state belongs to the member it was read for (debt-17)");
const lb = new Function("sess", [line(lobby, "  function lbFresh(who) {"), line(lobby, "  var LB = lbFresh(null);"), line(lobby, "  function lbNow() {")].join("\n") + "\nreturn lbNow;");
const who = { profileId: "a" }, now = lb(() => who), first = now();
first.codes.g1 = "ABC"; first.picks.g1 = { server: "east" };
A("the lobby's codes and picks are kept while the same member is signed in", now() === first && now().codes.g1 === "ABC");
who.profileId = "b";
A("...and start empty for the next member on the same tab", now() !== first && now().for === "b" && !now().codes.g1 && !now().picks.g1, now());
who.profileId = null;
A("...and for nobody after sign-out", now().for === null && Object.keys(now().codes).length === 0);
A("a read that lands after the member changed writes to the store it was asked for, and paints nothing", /var lb = lbNow\(\)/.test(lobby) && /lb !== lbNow\(\)/.test(lobby));
A("the ban screen's filed appeal is remembered for the member who filed it", live.includes("banAppealFiled === pid || ap") && live.includes("banAppealFiled = pid;") && !/banAppealFiled = true/.test(live));

console.log("# the ban screen on a short phone, and the play style map's label (mobile-1, mobile-3)");
const ban = live.slice(live.indexOf("position:fixed;inset:0;z-index:9999;"), live.indexOf("position:fixed;inset:0;z-index:9999;") + 400);
A("the ban screen scrolls inside itself and keeps clear of the notch and the home bar", /overflow:auto;overscroll-behavior:contain;/.test(ban) && ["top", "right", "bottom", "left"].every((s) => ban.includes("max(24px,env(safe-area-inset-" + s + "))")), ban);
A("its appeal field is the kit's input, 16px on a phone, so iOS does not zoom the page", live.includes('<textarea class="input" id="banAppealWhy" rows="5"') && !/id="banAppealWhy"[^>]*font:/.test(live));
A("the play style map lifts its median label off a corner name it would cover", league.includes('medX.setAttribute("y", t + ih - 22);') && /\.some\(function \(q\) \{ var o = q\.getBBox\(\);/.test(league));

console.log("# house rules");
const me = fs.readFileSync(__filename, "utf8");
A("no em or en dash in this file", !/[\u2013\u2014]/.test(me));

console.log(fail ? "\n" + fail + " of " + n + " FAILED" : "\nALL " + n + " PASSED");
process.exit(fail ? 1 : 0);
