/* v6.18 (2026-12-22): the copy the v6.06 site pass held for another release, taken. The commissioner, 2026-12-22: "I am
   not a fan of automated messages with too many words or AI sounding dialouge. I dont like "-" or ";" in my sentences as
   it make it feel like AI." v6.06 held the lineup sheet (pages/lineups.js), the Staff Desk's availability pane
   (pages/deskav.js) and the About text of the training camp page (pages/camp.js). This release rewrites them, with the
   two game desk captions (pages/gamedesk.js) and the schedule generator's toast (src/live/part_live.js, copied into
   src/s2/js/cg-engine.js) that the same sweep found beside them.
   A page's sentences are pinned by the tests that already quoted them. This file holds the rule itself: it reads the
   string literals of every Season 2 script, the same source the browser runs, and fails on a semicolon in a sentence, a
   list joined with one, an em dash, or a hyphen or en dash between spaces. It also runs the three sentences that changed
   beyond their punctuation: "eligible" in the availability headings of Team HQ and the Staff Desk ("a suspended player
   who said Available sits lawfully", Rule 7.2), "1 camp player" on the lineup sheet, and the toast of File all lineups.
   And four lines of the lineup sheet that the Opening Night session brought to this release (commissioner, 2026-12-22,
   "Yes, ship them"): the opponent is told of a change after the lock only when players change (set_game_lineup, "if
   v_locked and v_diff > 0"), while every save after the lock counts, so no line claims a report the league may not send.
   Not read here: src/s2/js/rulebook.js, the book and its changelog. The book's own semicolons wait on the commissioner's
   yes for a whole-book pass, and a past changelog entry keeps the words its release shipped with. Text no member reads is
   not read either: a console line, an Error message that opens with a file or a function's name, CSS. Every other Error
   message is read, since a member sees it: File all lineups shows a refusal's message in its toast.
   Run: node tools/site-copy-v618.test.cjs */
const fs = require("fs"), path = require("path");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 400))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const line = (src, start) => { const i = src.indexOf(start); return i < 0 ? "" : src.slice(i, src.indexOf("\n", i)); };
const block = (src, start) => { const i = src.indexOf(start); if (i < 0) return ""; const ind = /^ */.exec(src.slice(src.lastIndexOf("\n", i) + 1, i + start.length))[0], j = src.indexOf("\n" + ind + "}", i); return j < 0 ? "" : src.slice(i, j + ind.length + 2); };

/* the string literals of a script, each with the calls it sits inside. Comments are skipped. A "/" where an expression may
   start (after an operator, a bracket, a comma or a keyword) opens a regular expression, read whole. A template literal
   stops the reading: the site has none, and this reader would misread one */
function literals(src, file) {
  const out = [], calls = []; let i = 0, last = "";
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (c === "/" && d === "*") { const j = src.indexOf("*/", i + 2); i = j < 0 ? src.length : j + 2; continue; }
    if (c === "/" && d === "/") { const j = src.indexOf("\n", i); i = j < 0 ? src.length : j; continue; }
    if (c === "\x60") throw new Error(file + ": a template literal at line " + src.slice(0, i).split("\n").length + ", which this reader does not read");
    if (c === '"' || c === "'") {
      let j = i + 1, s = "";
      while (j < src.length && src[j] !== c) {
        if (src[j] !== "\\") { s += src[j++]; continue; }
        const e = src[j + 1];
        if (e === "u") { s += String.fromCharCode(parseInt(src.substr(j + 2, 4), 16)); j += 6; }
        else if (e === "x") { s += String.fromCharCode(parseInt(src.substr(j + 2, 2), 16)); j += 4; }
        else { s += { n: "\n", t: "\t", r: "\r" }[e] || e; j += 2; }
      }
      out.push({ at: i, s: s, calls: calls.slice() }); i = j + 1; last = c; continue;
    }
    if (c === "/" && (last === "" || /[(,=:\[!&|?{};+\-*%<>~^]/.test(last) || /\b(return|typeof|case|in|of|void)$/.test(src.slice(Math.max(0, i - 8), i).trimEnd()))) {
      let j = i + 1, cls = false;
      while (j < src.length && src[j] !== "\n") { const e = src[j]; if (e === "\\") { j += 2; continue; } if (e === "[") cls = true; else if (e === "]") cls = false; else if (e === "/" && !cls) break; j++; }
      i = j + 1; while (/[a-z]/.test(src[i] || "")) i++; last = "/"; continue;
    }
    if (c === "(") { const m = /([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*$/.exec(src.slice(Math.max(0, i - 80), i)); calls.push(m ? m[1].replace(/\s+/g, "") : ""); }
    else if (c === ")") calls.pop();
    if (!/\s/.test(c)) last = c; i++;
  }
  return out;
}
/* what a member never reads: a console line, or an Error message that opens with a file or a function's name
   ("js/model.js: ...", "S2.write: ..."), written for whoever reads the log. Any other Error message may reach a member's
   toast (File all lineups shows a refusal's message), so it is read as a sentence */
const DEV_ERR = /^(?:js\/|[\w$]+(?:\.[\w$]+)*:\s)/;
const devOnly = (L) => L.calls.some((f) => /^console\.[a-z]+$/.test(f) || (/(^|\.)([A-Z][a-z]*)?Error$/.test(f) && DEV_ERR.test(L.s)));
/* CSS inside a string is not a sentence: a whole declaration ("display:flex;", "--ca:#123;"), the semicolon of a style
   built in pieces (";width:" + w, w + "px;--d:"), and a calc term ("px - 100%") */
const CSS_PROP = "(?:--[\\w-]+|[a-z]+(?:-[a-z]+)+|color|display|width|height|margin|padding|border|background|font|top|left|right|bottom|position|opacity|transform|transition|gap|flex|grid|overflow|cursor|inset|outline|filter|animation|content|visibility|order|float|clear|stroke|fill|scale|rotate|translate|zoom|contain|isolation|resize|appearance|mask|columns|perspective|direction|quotes)";
const CSS_DECL = new RegExp("(?<=^|[\\s;\"'{])" + CSS_PROP + "\\s*:[^;\"'<>]*;", "g");
const CSS_SEMI = new RegExp(";(?=\\s*" + CSS_PROP + "\\s*:)|(?<=\\d|px|%|em|rem|vh|vw|deg|ms|\\))\\s*;(?=\\s*(?:$|[\"']))", "g");
const CSS_MATH = /\d(?:px|%|rem|em|vh|vw)\s-\s|(?:^|[^a-z])(?:px|%|rem|em|vh|vw)\s-\s|calc\(/;
const ENTITY = /&(?:[a-z]+|#\d+|#x[0-9a-f]+);/gi;
function faults(L) {
  if (devOnly(L)) return [];
  const s = L.s, f = [];
  if (/^\s*;\s+$/.test(s)) f.push("a list or sentence joined with a semicolon");
  /* a lone keyword and its semicolon ("hidden;", "auto;") is a CSS value built in pieces, never a sentence */
  else if (/[A-Za-z]{2}/.test(s) && !/^[a-z-]+;$/.test(s) && /;/.test(s.replace(ENTITY, "").replace(CSS_DECL, "").replace(CSS_SEMI, ""))) f.push("a semicolon in a sentence");
  /* a lone dash is a table's mark for no value (the engine's "—"), not punctuation */
  if (/\u2014/.test(s) && (/[A-Za-z]/.test(s) || /\s\u2014|\u2014\s/.test(s))) f.push("an em dash");
  if (/\s\u2013\s/.test(s)) f.push("an en dash between spaces");
  if (/\s-\s/.test(s) && !CSS_MATH.test(s)) f.push("a hyphen between spaces");
  return f;
}
const scan = (src, file) => { const hits = []; literals(src, file).forEach((L) => faults(L).forEach((what) => hits.push(file + ":" + src.slice(0, L.at).split("\n").length + " " + what + ": " + JSON.stringify(L.s.slice(0, 120))))); return hits; };

console.log("# the reader, on code written to trip it");
const T = (src) => scan(src, "t.js");
A("a sentence that joins with a semicolon is found, in either quote", T('S2.toast("The night is set; the club may swap.");').length === 1 && T("var p = '<p>Saved; it is on file.</p>';").length === 1);
A("a list joined with a semicolon is found (join and +)", T('x = held.join("; ");').length === 1 && T('x = a + "; " + b;').length === 1);
A("an em dash, a spaced en dash and a spaced hyphen are found", T('a = "One \u2014 two";').length === 1 && T('a = "One \\u2013 two";').length === 1 && T('a = "Game 3 - Boston";').length === 1);
A("...and not a compound word, an entity, or a lone dash for no value", T('a = "a one-game permission slip";').length === 0 && T('a = "Boston&nbsp;Bruins &amp; friends";').length === 0 && T('a = n == null ? "\u2013" : n;').length === 0);
A("a comment and a regular expression are not text, and the reading carries on after each", T('/* a; b \u2014 c */ var r = /["\';]/g; // x; y\nS2.toast("Saved; done.");').length === 1 && T('var r = /[\'"]; /.test(s);').length === 0);
A("a console line and an Error's message are not read, though nested or split", T('console.warn("bidding: the address (" + e.message + "); the night still changed");').length === 0 &&
  T('console.error(NEWS.rows ? "News: not read again; the earlier list stays:" : "News:", e);').length === 0 && T('throw new Error("js/model.js: no data; see load.js");').length === 0 && T('reject(new TypeError("S2.write: x; y"));').length === 0);
A("...but an Error message a member may see is read, as the toast would show it", T('return Promise.reject(new Error("The night is locked; ask the league office."));').length === 1);
A("CSS keywords are not sentences: a one-word property, a keyword value built in pieces", T('a = \' style="appearance:none;scale:1.02;"\';').length === 0 && T('a = "overflow:" + (x ? "hidden;" : "auto;");').length === 0);
A("...but a toast after a console call on the same line is read", T('console.warn(x); S2.toast("Filed; done.");').length === 1);
A("CSS in a string is not a sentence: declarations, custom properties, a style built in pieces, a calc term", T('a = \' style="display:inline-grid;place-items:center;border-radius:28%;"\';').length === 0 && T('a = "--ca:" + c + ";";').length === 0 &&
  T('a = \'<i style="left:\' + x + "%;top:" + y + "%;width:var(--p)\\"></i>";').length === 0 && T('a = w + "px;--d:" + d + "px";').length === 0 && T('a = "calc(" + x + "px - 100%))";').length === 0);
A("...a table's lone dash for no value is not punctuation, a dash between words is", T('a = n ? n : "\u2014";').length === 0 && T('a = name + " \u2014 " + team;').length === 1);
A("...while prose with a colon and a semicolon is still a sentence", T('a = "Note: the game is off; the club is told.";').length === 1);
let threw = ""; try { T("var s = \x60a ${b}\x60;"); } catch (e) { threw = e.message; }
A("a template literal stops the reading with its line", /template literal at line 1/.test(threw), threw);

console.log("# every Season 2 script");
const dir = path.join(ROOT, "src/s2/js"), files = [];
fs.readdirSync(dir).forEach((f) => { if (/\.js$/.test(f) && f !== "rulebook.js") files.push("src/s2/js/" + f); });
fs.readdirSync(path.join(dir, "pages")).forEach((f) => { if (/\.js$/.test(f)) files.push("src/s2/js/pages/" + f); });
const read = files.map((f) => ({ f: f, src: R(f) }));
A("it reads the site's scripts and every page (the engine copy included, the book left out)", files.length >= 30 && files.indexOf("src/s2/js/cg-engine.js") >= 0 && files.indexOf("src/s2/js/pages/lineups.js") >= 0 && files.indexOf("src/s2/js/rulebook.js") < 0, files.length);
let lits = 0; const hits = [];
read.forEach((x) => { lits += literals(x.src, x.f).length; scan(x.src, x.f).forEach((h) => hits.push(h)); });
A("each script reads to its end (thousands of strings)", lits > 5000, lits);
A("no sentence on the site joins with a semicolon or a dash, and no list joins with a semicolon", hits.length === 0, hits);
const src = (f) => read.filter((x) => x.f === "src/s2/js/pages/" + f + ".js")[0].src;
const av = src("deskav"), lu = src("lineups"), camp = src("camp"), gd = src("gamedesk"), hq = src("hq");
/* each old sentence put back finds one fault more than the page as it is */
const more = (s, a, b) => { if (s.split(a).length !== 2) return -1; return scan(s.split(a).join(b), "x.js").length - scan(s, "x.js").length; };
A("...and it would have found what v6.18 changed: a caption, a toast's list, the About text, a desk caption", more(av, "from the game's lock. A game under way", "from the game's lock; a game under way") === 1 &&
  more(lu, '"Nothing filed. " + (held.length ? "Not ready: " + held.join(", ")', '"Nothing filed. " + (held.length ? "Not ready: " + held.join("; ")') === 1 && more(camp, "a claim wins at once. A club", "a claim wins at once; a club") === 1 &&
  more(gd, "(Rule 4.3.3). A level score stays held (Rule 4.1).\",", "(Rule 4.3.3); a level score stays held (Rule 4.1).\",") === 1);

console.log("# eligible: the two availability headings say it as Rule S2.5 does");
A("Team HQ: no camp player plays while an eligible rostered player who said Available sits", hq.includes("Availability informs the lineup, and no camp player plays while an eligible rostered player who said Available sits, whatever their position (Rule S2.5).") && !hq.includes("while a player who said Available sits"));
A("the Staff Desk: one of the club's eligible rostered players", av.includes("No camp player may play while one of the club's eligible rostered players who said Available sits, whatever their position (Rule S2.5).") && !av.includes("one of the club's rostered players who said Available"));

console.log("# the lineup sheet's half rule, run with Team HQ's own plural");
const S2 = {}, plural = new Function("S2", line(hq, "  function plural(n, one, many) {") + "\nreturn plural;")(S2);
const half = new Function("SLOTS", "isGuest", "plural", block(lu, "  function halfProblem(code, g, L) {") + "\nreturn halfProblem;")(["LW", "C", "RW", "LD", "RD", "G"], (g, pid) => /^tc/.test(pid), plural);
const g = { stage: "regular" }, said = (slots) => { const r = half("BOS", g, { slots: slots }); return r ? r.text : null; };
A("one camp player alone on a sheet: 1 camp player", said({ C: "tc1" }) === "At least half of a lineup must be the club's own players: 1 camp player in a lineup of 1 is too many (Rule S2.5).", said({ C: "tc1" }));
A("four of six: 4 camp players", said({ C: "tc1", LW: "tc2", RW: "tc3", LD: "tc4", RD: "p1", G: "p2" }) === "At least half of a lineup must be the club's own players: 4 camp players in a lineup of 6 is too many (Rule S2.5).");
A("three of six is not too many, and the playoffs have no camp players to count", said({ C: "tc1", LW: "tc2", RW: "tc3", LD: "p0", RD: "p1", G: "p2" }) === null && half("BOS", { stage: "playoff" }, { slots: { C: "tc1" } }) === null);

console.log("# File all lineups: each refusal is a sentence, the sheets held back a list with commas");
const notFiled = new Function(line(lu, "  function notFiled(what, e) {") + "\nreturn notFiled;")();
/* the labels members see are HQ's own ("vs Boston Bruins", "at Dallas Stars"): no Season 2 game carries a number today */
const vsLabel = new Function("team", "opp", line(R("src/s2/js/pages/hq.js"), "  function vs(g, code) {") + "\nreturn vs;")((c) => ({ full: { BOS: "Boston Bruins", DAL: "Dallas Stars" }[c] }), (g, c) => (g.home === c ? g.away : g.home));
const atDal = vsLabel({ home: "DAL", away: "BOS" }, "BOS"), vsBos = vsLabel({ home: "DAL", away: "BOS" }, "DAL");
A("HQ's labels, as the toast gets them", atDal === "at Dallas Stars" && vsBos === "vs Boston Bruins", [atDal, vsBos]);
A("a refusal is a sentence that opens with a capital: the lineup, then its game, then the database's words", notFiled(atDal, new Error("The night is locked (Rule 5.3).")) === "The lineup at Dallas Stars was not filed: The night is locked (Rule 5.3)." &&
  notFiled(vsBos, new Error("That game is final.")) === "The lineup vs Boston Bruins was not filed: That game is final.");
A("...a message with no stop gets one, an error with no message says the league did not answer, and a numbered game needs no subject", notFiled(atDal, { message: "Failed to fetch" }) === "The lineup at Dallas Stars was not filed: Failed to fetch." &&
  notFiled(vsBos, null) === "The lineup vs Boston Bruins was not filed: The league did not answer." && notFiled("Game 4", { message: "Refused" }) === "Game 4 was not filed: Refused.");
A("a failed sheet is pushed through it", lu.includes("function (e) { failed.push(notFiled(what, e)); }); });"));
const i0 = lu.indexOf("      var msg = "), i1 = lu.indexOf("\n      S2.toast(msg.trim()", i0);
const msgOf = new Function("done", "sent", "failed", "held", "plural", "return " + lu.slice(i0 + "      var msg = ".length, i1).replace(/;\s*$/, "") + ";");
A("the night's toast: filed, sent, each refusal, then what was not ready", msgOf(["vs Boston Bruins"], ["at Dallas Stars"], [notFiled("vs Chicago Blackhawks", { message: "Locked." }), notFiled("at Utah Mammoth", { message: "Refused" })], ["vs Seattle Kraken (2 spots empty)", "at Vegas Golden Knights (1 spot empty)"], plural).trim() ===
  "Filed 1 lineup. Sent to your Owner for approval: at Dallas Stars. The lineup vs Chicago Blackhawks was not filed: Locked. The lineup at Utah Mammoth was not filed: Refused. Not ready: vs Seattle Kraken (2 spots empty), at Vegas Golden Knights (1 spot empty).");
const none = new Function("jobs", "held", "S2", line(lu, "    if (!jobs.length) return S2.toast(\"Nothing filed. \""));
A("nothing to file: the sheets held back, with commas", JSON.stringify(none([], ["Game 5 (2 spots empty)", "Game 6 (too many camp players for the half rule)"], { toast: (m, k) => [m, k] })) ===
  JSON.stringify(["Nothing filed. Not ready: Game 5 (2 spots empty), Game 6 (too many camp players for the half rule).", "err"]));

console.log("# after the lock: what is reported, and what the page says it saved");
const sqlB = R("sql/2026-09-17-audit-fixes-b.sql");
A("the rule the lines rest on: the opponent's notices go out only when players changed", sqlB.includes("  if v_locked and v_diff > 0 then\n    perform public._post_lock_notices(p_game, p_team, v_old, v_players, v_diff, v_uid);"));
const histLine = line(lu, "    if (row.post_lock && row.post_lock_at) h.unshift(");
const hist = new Function("row", "var h = []; " + histLine + " return h[0] && h[0].text;");
A("the sheet's history says what the column counts", hist({ post_lock: true, post_lock_at: "2026-12-22T01:00:00Z", post_lock_count: 1 }) === "Saved after the lock (Rule 5.3)" &&
  hist({ post_lock: true, post_lock_at: "2026-12-22T01:00:00Z", post_lock_count: 3 }) === "Saved 3 times after the lock (Rule 5.3)", histLine.slice(0, 200));
A("the locked banner: a change of players is reported the moment it is on file", lu.includes('"A change of players is reported to " + esc(opc) + " the moment it is on file (Rule 5.3). Changes close in " + cd(k.close) + "."'));
A("a save past the open state says Lineup saved", lu.includes('ls(g) === "open" ? "Lineup filed" : "Lineup saved", "ok");'));
A("the night heading's last sentence says the same", lu.includes("sits for a camp player (Rule S2.5). A change of players is reported to the opponent the moment it is on file (Rule 5.3).\" +"));
A("no line of the lineup sheet claims a report (the old changelog entries keep their own words, so only lineups.js is read)",
  [", reported to the opponent", "A swap now is reported", "Saved and reported to", "told of each swap"].every((x) => !lu.includes(x)) && /reported to the opponent the moment it is on file/.test(lu));

console.log("# the schedule generator's toast, at its source and in the Season 2 copy");
const engineToast = 'CG.toast(done+". Season ends "+lastWk.fri+". Playoffs start "+poWed+", the week after.","ok");';
A("src/live writes it as two sentences, and the copy carries it (tools/s2-engine-drift.test.cjs keeps them equal)", R("src/live/part_live.js").includes(engineToast) && R("src/s2/js/cg-engine.js").includes(engineToast) && !R("src/live/part_live.js").includes("; playoffs set to "));

console.log("# the changelog entry");
const p3 = R("src/live/part3_content.js"), i6 = p3.indexOf('{"version":"6.18","dateIso"'), e618 = i6 < 0 ? null : JSON.parse(p3.slice(i6, p3.indexOf('},{"version":"6.17"', i6) + 1));
A("v6.18 has an entry, written to the house rules (no semicolon, no dash), and it says no rule changed", !!e618 && /No rule changed\.$/.test(e618.summary) &&
  ![e618.summary].concat(e618.items).some((t) => /;|\u2014|\u2013|\s-\s/.test(t)), e618 && e618.summary);
A("...and it names the two headings' word and Rule S2.5, never the old count it fixed", !!e618 && /eligible rostered player/.test(e618.summary) && /Rule S2\.5/.test(e618.summary) && !/1 camp players/.test(JSON.stringify(e618)));
A("...it says the lineup sheet's change after the lock in Rule 5.3's terms, and quotes none of the old lines", !!e618 && /only when players come out or go in \(Rule 5\.3\)/.test(JSON.stringify(e618)) &&
  !/A swap now|Saved and reported|told of each swap|, reported to the opponent/.test(JSON.stringify(e618)));

console.log(fail ? "\n" + fail + " of " + n + " FAILED" : "\nALL " + n + " PASSED");
process.exit(fail ? 1 : 0);
