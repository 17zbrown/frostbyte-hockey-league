/* v5.31 (2026-12-11): the Season page loads when the site shows Season 1.
   Run: node tools/season-page-site-season-v531.test.cjs
   Since v5.25 a bare address opens on the site season (public.site_season_number()), and that is Season 1 while Season 2
   is upcoming and any of its clubs has no Owner: the commissioner's ruling of 2026-12-10, "If it is the off season, the
   pages should show the previous season until the new owners have been set". The Season page's draft door read the rules
   of the season on screen, and Season 1's (M.RULES.s1) are group maximums with no draft rounds, all-season limit or
   minimums, so R.min.F threw and every visitor's Season page read "This page could not be drawn". Production was not in
   that state when this shipped (all eight Season 2 clubs had Owners); a Season 2 seat left empty before puck drop on
   December 16 would have put it there. The stats suite's health crawl 1 (node tools/ui/run.cjs stats) draws the page on
   Season 1 in a browser; this file pins the guard in the source so npm test keeps it. It also pins the two other suites
   fixed alongside it (live: draft night staged on the current season since v5.23; ports: Rule 1.5's heading set aside).
   When a check fails, fix the code, never the check. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const REPO = path.resolve(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(REPO, f), "utf8");
let n = 0, fail = 0;
const A = (name, cond, info) => { n++; if (cond) console.log("PASS " + name); else { fail++; console.log("FAIL " + name + (info !== undefined ? " :: " + JSON.stringify(info).slice(0, 400) : "")); } };
/* code with its comments taken out, so a check on what the code does is not met or broken by a comment about it */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/[^\n]*/g, "$1");

console.log("## why: Season 1's rules set no draft rounds, all-season limit or minimums");
const model = code(R("src/s2/js/model.js"));
const s1 = (/ s1: \{[^\n]*\},?\n/.exec(model) || [""])[0];
A("Season 1's rules are its group maximums (Rule 2.1), with no minimums of their own", /composition: \{ F: 7, D: 5, G: 3, total: 15 \}/.test(s1) && !/\bmin:|\blimit:|\bdraftRounds:/.test(s1), s1);
A("...and they are what a season's rules give for Season 1", /M\.rulesFor = \(n\) => \(num\(n\) === 1 \? M\.RULES\.s1 :/.test(model));

console.log("## the Season page's draft door states only the rules the season sets");
const league = code(R("src/s2/js/pages/league.js"));
A("the door names the rounds only when the season's rules set them",
  league.includes('line: (R.draftRounds ? cap(word(R.draftRounds)) + " rounds, live, " : "Live, ") + (draft ? draft.time : "9:00 PM") + " ET. Anyone can watch."') &&
  league.includes('R.draftRounds ? ["Rounds", String(R.draftRounds)] : null'));
A("...the all-season limit only when set", league.includes('R.limit ? ["Roster", R.limit + " all season"] : null'));
A("...the minimums only when set, and the facts left out are dropped from the list",
  league.includes('R.min ? ["Minimums", R.min.F + " F, " + R.min.D + " D, " + R.min.G + " G"] : null, ["Not drafted", "Joins the camp pool"]].filter(Boolean) }'));
A("no other read of a season's minimums on the page", (league.match(/\bR\.min\.[FDG]\b/g) || []).length === 3 && !/\bRv\.min\./.test(league), league.match(/\bR\.min\.[FDG]\b/g));
A("the door's Details: the paragraph with the season's rounds and limit only when the season sets both",
  league.includes('draft: ["Draft room", (Rv.draftRounds && Rv.limit ? ["The draft is " + word(Rv.draftRounds) + " rounds.') &&
  league.includes(' (Rule S2.4)."] : []).concat(["Players not selected join the league-wide training camp pool (Rule S2.5).", '));
A("...and the rest of the sheet as before, its list closed", league.includes('". Anyone can watch it live there."])],'));

console.log("## the suites stage what they check");
const stats = R("tools/ui/stats.test.cjs");
A("stats: the Season page is still drawn on Season 1's model (the page a visitor gets while Season 1 is the site season)",
  /p = await page\("#\/standings"\);\n  r = await p\.evaluate\(\(\) => \{\n    const d = document\.createElement\("div"\); d\.innerHTML = S2\.pages\.season\.render\(\{ name: "season", q: \{\} \}\);/.test(stats));
A("stats: About's count line is pinned in v5.25's words, an earlier season, never the old Season 1 literal",
  (stats.match(/of whom played in an earlier season\.\"\) > 0/g) || []).length === 2 && !/of whom played in Season 1\.\"\)/.test(stats));
A("stats: the archive's hero is pinned in v5.25's words, naming the season whose sign-ups it states, never the old unnamed line",
  stats.includes('/Sign-ups for Season 2 (are open until|closed) [^.]+\\.$/.test(r.lede)') && !stats.includes('/Sign-ups (are open until|closed) '));
const live = R("tools/ui/live.test.cjs");
const dn = (/  x = await page\("#\/standings", \{ persona: "member", random: 0 \}\);[\s\S]*?A\("draft night: [^\n]*\n/.exec(live) || [""])[0];
A("live: draft night is staged on the current season's page (no ?season), and the check proves the room is on screen",
  /S2\.M\.draft = \{ state: \{ status: "live" \} \}; location\.hash = "#\/draft";/.test(dn) && /r\.rr === 0 && r\.room && r\.q === ""/.test(dn) && !/\?season=/.test(dn), dn.slice(0, 200));
const ports = R("tools/ui/ports.test.cjs");
A("ports: Rule 1.5's heading is set aside before the ban, built from pieces, and the ban itself is unchanged",
  ports.includes('const rule15 = new RegExp(["Club ab", "andonment"].join(""), "gi");') && ports.includes('fs.readFileSync(S2_ROOT + "/" + f, "utf8").replace(rule15, "")') &&
  ports.includes('const banned = new RegExp(["Rule 7\\\\.", "8|ab", "andon|cancel", "led"].join(""), "i");'));
{
  const banned = new RegExp(["Rule 7\\.", "8|ab", "andon|cancel", "led"].join(""), "i"), rule15 = new RegExp(["Club ab", "andonment"].join(""), "gi");
  const after = (t) => banned.test(t.replace(rule15, ""));
  A("ports: the scan still catches the inactive-player rule's number and its word anywhere but Rule 1.5's heading",
    !after("Club " + "Ab" + "andonment (Rule 1.5)") && after("Rule 7." + "8") && after("the ab" + "andonment watch") && after("can" + "celled") && after("Club " + "ab" + "andonment and an ab" + "andoned club"));
}

console.log("## the changelog");
const ctx = { CG: {}, window: {} }; vm.createContext(ctx); vm.runInContext(R("src/live/part3_content.js"), ctx);
const e = ctx.CG.CONTENT.rulebook.changelog.find((c) => c.version === "5.31");
A("a 5.31 entry, keys in order", !!e && JSON.stringify(Object.keys(e)) === '["version","dateIso","summary","items"]' && e.dateIso === "2026-12-11", e && Object.keys(e));
const words = e ? [e.summary].concat(e.items).join(" ") : "";
A("...it says the Season page loads again, and why", /Season page/.test(words) && /Season 1/.test(words) && /Owner/.test(words), words.slice(0, 300));
A("...in the house style: no dashes as punctuation, no code names", !/[\u2013\u2014]| - /.test(words) && !/R\.min|M\.RULES|doorList|site_season/.test(words));

console.log(n + " checks, " + (fail ? fail + " FAILED" : "ALL PASSED"));
process.exit(fail ? 1 : 0);
