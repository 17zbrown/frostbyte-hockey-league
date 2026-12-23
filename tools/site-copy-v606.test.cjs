/* v6.06 (2026-12-22): the site copy part of the full audit. The commissioner: "I am not a fan of automated messages with
   too many words or AI sounding dialouge. I dont like \"-\" or \";\" in my sentences as it make it feel like AI."
   This file pins the logic that changed with the wording (the reworded sentences themselves are pinned by the tests
   that already quoted them): one reading of a signed-up member with no roster spot, a member on waivers on their own
   page, clubs in search, the footer, the League moves view, the Run now toast, the date under Privacy and Terms, and
   the dead code that went. The code run here is this repository's own source text, the same code the browser runs.
   Not here, held for another release: js/pages/lineups.js and js/pages/deskav.js (their sentences still join with a
   semicolon), and the About text of js/pages/camp.js. v6.18 took them, and tools/site-copy-v618.test.cjs reads every
   Season 2 script's strings for a semicolon or a dash in a sentence.
   Run: node tools/site-copy-v606.test.cjs */
const fs = require("fs"), path = require("path");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 300))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const J = (f) => R("src/s2/js/" + f + ".js");
const core = J("core"), model = J("model"), market = J("market"), survey = J("survey"), search = J("search"), flows = J("flows"),
  league = J("pages/league"), you = J("pages/you"), control = J("pages/control"), office = J("pages/office"), hq = J("pages/hq"), profile = J("pages/profile"), desk = J("pages/desk"), pickups = J("pages/pickups"), today = J("pages/today");
/* a function's own text, from its first line to the first line that closes it at the same indent */
const block = (src, start) => { const i = src.indexOf(start); if (i < 0) return ""; const ind = /^ */.exec(src.slice(src.lastIndexOf("\n", i) + 1, i + start.length))[0], j = src.indexOf("\n" + ind + "}", i); return j < 0 ? "" : src.slice(i, j + ind.length + 2); };

console.log("# one reading of a signed-up member with no roster spot (M.signupState)");
const ssSrc = block(model, "  M.signupState = function (p) {");
A("M.signupState is found", ssSrc.length > 100, ssSrc.length);
const mk = (season, done) => { const M = { view: { season: season }, draftDone: () => done }; new Function("M", ssSrc)(M); return M; };
const su = (status) => ({ signup: { status: status } });
A("Season 2, before the draft is complete: Signed up", JSON.stringify(mk(2, false).signupState(su("approved"))) === '{"key":"signup","label":"Signed up"}');
A("Season 2, after it: Training camp pool", JSON.stringify(mk(2, true).signupState(su("approved"))) === '{"key":"pool","label":"Training camp pool"}');
A("a declined or withdrawn sign-up, a member with none, and a Season 1 view answer nothing (the caller keeps its own words)",
  [mk(2, true).signupState(su("declined")), mk(2, true).signupState(su("withdrawn")), mk(2, true).signupState({}), mk(2, true).signupState(null), mk(1, true).signupState(su("approved"))].every((x) => x === null));
A("the Players directory reads it before its Season 1 labels, and offers the pool tab only from Season 2 on",
  league.includes("var ss = M.signupState(p);\n    if (ss) return { key: ss.key, label: ss.label, sub: null };\n    if (p.signup) return") && league.includes('["pool", "Training camp pool"]') && league.includes('return s[0] !== "pool" || M.view.season >= 2;'));
A("the You page reads it too, and types the pool's name nowhere else", you.includes("var ss = M.signupState(p);") && you.includes("if (ss) return { where: ss.label, say:") && !you.includes('where: "Training camp pool"'));

console.log("# a member on waivers reads that on their own page");
const stamp = (ms) => "T" + ms, team = (c) => ({ city: { BOS: "Boston" }[c] });
const youFns = (waiver, o) => new Function("M", "S2", "team", "stamp", block(you, "  function onWaivers(p) {") + "\n" + block(you, "  function unrostered(p) {") + "\nreturn { onWaivers: onWaivers, unrostered: unrostered };")(
  Object.assign({ view: { season: 2 }, currentSeason: 2, signupState: () => ({ key: "pool", label: "Training camp pool" }) }, o), { market: { waiver: () => waiver } }, team, stamp);
const P = { id: "p1", rostered: false };
A("an open waiver with a club on turn", youFns({ claimable: true, onTurn: "BOS", turnEnds: 5, until: 9 }).unrostered(P).say === "You are on waivers. Boston has until T5 to claim you. If no club claims you, you join the training camp pool (Rule S2.5)."
  && youFns({ claimable: true, onTurn: "BOS", turnEnds: 5, until: 9 }).unrostered(P).where === "On waivers");
A("an open waiver before the first turn opens", youFns({ claimable: true, onTurn: null, until: 9 }).unrostered(P).say === "You are on waivers. The waiver ends by T9 at the latest. If no club claims you, you join the training camp pool (Rule S2.5).");
A("a closed waiver is not a waiver (the market answers with the latest one, open or closed): the pool line", youFns({ claimable: false, onTurn: null }).unrostered(P).where === "Training camp pool" && youFns(null).onWaivers(P) === null);
A("never for a rostered member, and never on another season's view", youFns({ claimable: true }).onWaivers({ id: "p1", rostered: true }) === null && youFns({ claimable: true }, { view: { season: 1 } }).onWaivers(P) === null);
A("the page asks for the market for a member off every roster, and repaints the pane in place when the line changed",
  you.includes("if (me && !me.rostered && S2.market && S2.market.ensure) S2.market.ensure();") && you.includes("if (where === WV.drawn ||") && you.includes("keep(pane, function () { pane.innerHTML = '<h2 class=\"sr\" id=\"hqxPaneT\">'") && !/S2\.route\(|S2\.router\(/.test(block(you, "  if (S2.market) S2.market.on(function (ev) {")));

console.log("# search, the footer, League moves");
const groupOf = new Function("WS_HINT", block(search, "  function groupOf(x) {") + "\nreturn groupOf;")({});
A("a club is grouped by its address, with or without a division in its hint", groupOf({ href: "#/club/BOS", icon: "clubs", hint: "" }) === "club" && groupOf({ href: "#/club/BOS", hint: "East Division" }) === "club" && groupOf({ href: "#/clubs", icon: "clubs" }) === "page" && groupOf({ href: "#/player/x" }) === "player");
const foot = block(core, "  S2.footer = function () {");
/* the second audit package: the footer reads a column through the menu's own reading (colLinks), which reads a function */
A("the footer reads a menu column whose links are a function", foot.includes("return c ? colLinks(G[id], c).map(function (l) { return [l.t, l.href, l.flow]; }) : [];")
  && core.includes('return (typeof c.links === "function" ? call(c.links, g.id + " links") || [] : c.links || []).filter(may).concat(c.tabs ? navTabs(c.tabs) : []);'));
A("Players and Awards sit under League, read from the menu's Stats column", foot.includes('links("league", 2).filter(function (l) { return /tab=(players|awards)$/.test(l[1]); })') && !foot.includes('[["Players", "#/stats?tab=players"]'));
A("the Season column carries the season and its own pages, never the archives", foot.includes('col("Season", links("season", 0).filter(function (l, i) { return !i || i >= nSeasons; }).concat(links("season", 1)))') && foot.includes("var nSeasons = seasonLinks().length;"));
A("League moves names itself in the tab title and its heading takes focus only when the visit has just landed",
  league.includes('title: function (r) { return r.q.view === "moves" ? "League moves" : "Clubs"; },') && league.includes('secHead({ kicker: "League moves", id: "hmv", focus: true,') && league.includes("focus: o.focus,") &&
  league.includes('if (document.activeElement !== root) return; m.scrollIntoView({ block: "start" }); var h = S2.$("#hmv", m); if (h) h.focus({ preventScroll: true });'));
const defs = [core, league, you, control, office, hq, profile, desk, pickups, today, J("pages/draft"), J("pages/bidding"), J("pages/camp"), J("pages/tradebuild")].join("\n");
A("no page definition passes a tab field (nothing read it)", !/\n {4}(title: [^\n]*?, )?tab: "[a-z]*",/.test(defs) && !/S2\.page\("[a-z-]+", \{ title: "[^"]*", tab: /.test(defs));

console.log("# names and receipts");
A("the Staff Desk's link to the drop-in games says Drop-in games", desk.includes('arrowLink(S2.pickups.href(), "Drop-in games")') && !desk.includes('"Pickup games"'));
A("the public Drop-in games page is not headed Statistics desk", pickups.includes('<span class="kicker">Not league play</span><h1 class="d-hero">Drop-in games</h1>'));
A("the Games kicker is written as its siblings' (Page, Season)", today.includes("<span class=\"kicker\">Games, ' + esc(M.view.name) + \"</span>\""));
A("a published story's receipt names the News page and opens it", flows.includes('lines: ["It is on the News page now and posted to the Discord news channel."], go: ["#/news", "See the News page"]') && !flows.includes("Top stories on Today"));
A("the Control Center's awards block and the Awards desk link to each other", control.includes('arrowLink("#/desk?tab=awards&aw=season", "Awards desk")') && J("pages/deskawards").includes("(S2.has(\"commish\") ? ' <a href=\"#/control\">The vote count is in the Control Center.</a>' : \"\")"));

console.log("# the System tab");
A("live, the database jobs line says what the read holds (each job's last run), and the 7 day line stays for the sample data",
  control.includes(': J.live ? "Every database job ran on schedule and its last run succeeded." : "Every pg_cron job ran on schedule, with no failures in the last 7 days.")'));
const run = block(control, "  function bindRun(pane, b) {");
A("Run now says what happened in plain words, for each answer the door gives", run.includes('if (o.started === false) finish("A sync is already running. Try again in a moment.");') && run.includes('else finish(o.started === true ? "Discord sync started." : "Discord sync ran.", "ok");'));
A("...and no raw answer reaches the toast", !/JSON\.stringify/.test(run));
/* review of v6.06: the split at a semicolon left this sentence without its verb ("The sign-ups of the season taking them from the league's own sign-up list.") */
A("the Control Center's About says where the sign-ups come from in a whole sentence", control.includes("The sign-ups of the season taking them come from the league's own sign-up list.") && !control.includes("taking them from the league's own"));

console.log("# Privacy and Terms each carry their own date");
A("each page's date sits beside its text", /terms: \{ k: "League office", t: "Terms of play", upd: "December 11, 2026",/.test(office) && /privacy: \{ k: "League office", t: "Privacy", upd: "December 17, 2026",/.test(office));
A("the page prints its own date, and no date is typed into the shared line", office.includes("Last updated ' + esc(L.upd) + \". Applies to chelgamingleague.com and the league Discord.</p>\"") && !/Last updated [A-Z][a-z]+ \d/.test(office));

console.log("# dead code that went");
A("the market's three inert stand-ins", !/\bmountClock\b|_due: function|_waived: function/.test(market.replace(/\/\*[\s\S]*?\*\//g, "")));
A("the survey's sample maker", !/function sample\(|sample: sample/.test(survey));
A("Team HQ's unread sent list and its $0 guard", !/\bsent: \[\]/.test(hq) && hq.includes("function money(n) { return M.money(n); }") && /M\.money = \(n\) => \(n == null \? "–" : n === 0 \? "\$0"/.test(model));
A("the model's three empty staff lists", !model.includes("staff: [], commissioners: [], activity: []"));
A("the club page's stand-in test", profile.includes('var inCamp = function (p) { return p.squad === "tc"; };') && !/s2Standin/.test(profile.replace(/\/\*[\s\S]*?\*\//g, "")));

/* the Staff Desk's own console map went (the forms' list, S2.CONSOLES, names a console everywhere). The record of a
   member on file still read the removed map and threw, so the sheet never opened: every reader is checked here, and the
   one that broke is run on the list as flows.js writes it */
console.log("# one console list");
A("the Staff Desk keeps no console map of its own, and nothing reads the old one", !/DET_CONSOLE/.test(desk) && flows.includes("S2.CONSOLES = CONSOLES;"));
{
  const list = new Function("return " + /var CONSOLES = (\[\[[^;]*\]\]);/.exec(flows)[1])();
  const detConsole = new Function("S2", "return " + /function detConsole\(k\) \{[^\n]*\}/.exec(desk)[0])({ CONSOLES: list });
  const said = new Function("detConsole", "m", "return " + /row\("Console", ([^\n]*?)\) \+ row\("Games on file"/.exec(desk)[1]);
  A("a member on file reads PlayStation, Xbox, the code itself when the list does not hold it, or Not given",
    said(detConsole, { platform: "PS5" }) === "PlayStation" && said(detConsole, { platform: "XSX" }) === "Xbox" && said(detConsole, { platform: "NSW" }) === "NSW" && said(detConsole, {}) === "Not given",
    [said(detConsole, { platform: "PS5" }), said(detConsole, {})]);
}

console.log("# sentences joined at run time");
const pages = ["core", "flows", "trade", "market", "model", "pages/camp", "pages/hq", "pages/league", "pages/profile", "pages/today", "pages/tradebuild", "pages/desk", "pages/control", "pages/you", "pages/draft", "pages/bidding", "pages/office"];
const joins = pages.filter((f) => /join\("; "\)|\+ "; " \+|\? "; " :/.test(J(f)));
A("no list or sentence is joined with a semicolon on these pages", joins.length === 0, joins);

console.log(fail ? "\n" + fail + " of " + n + " FAILED" : "\nALL " + n + " PASSED");
process.exit(fail ? 1 : 0);
