/* v2.39 — in pre-season games a club's Owner/GM/AGM may be dressed at any position (Rules 0.4, 2.1, 5.2);
   position groups are checked by the database at dress time (rehearsed in rollback on the live DB).
   Run: node tools/preseason-mgmt-flex.test.cjs */
const fs = require("fs"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const hub = R("src/live/part6_hub.js"), content = R("src/live/part3_content.js");
let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };

console.log("— the per-game builder");
/* v3.40 wrapped this in the position-lock setting: with the lock off flex() is true for everybody,
   and the pre-season management exception is what survives for a season that turns the lock on. */
A("a pre-season game lets management fill any slot (camp players always could)",
  /function flex\(p\)\{ return !locksOn \|\| p\.squad==="tc" \|\| \(preGame && !!p\.mgmt\); \}/.test(hub));
A("...and with the lock lifted, everybody fills any slot", /var locksOn = !CG\.posLocksOn \|\| CG\.posLocksOn\(\);/.test(hub));
A("...validate, the bench hint, the slot targets and auto-fill all use the one test", (hub.match(/flex\(p\)/g) || []).length >= 4);
A("...auto-fill ranks a rostered player at his own position first, then a borrowed manager, then camp (Rule 5.2 P2 kept)", /var rank = function\(p\)\{ var a = avState\(p\); return \(a==="no"\?8:a==="nr"\?4:0\) \+ \(p\.squad==="tc"\?2:0\) \+ \(CG\.posGroup\(p\.pos\)!==CG\.posGroup\(pos\)\?1:0\); \};/.test(hub));   /* v2.76: availability ranks ahead of the squad order */
A("...the roster page's pre-season note names the exception too", /and in pre-season games so do your Owner, GM and AGM \(Rule 2\.1\)/.test(hub));
A("the shelved full-format briefings carry the exception (v2.48: Season 1 runs the basic format, which has no pre-season)", /in \*\*pre-season games\*\* your Owner, GM and AGM can be dressed at any position/.test(R("docs/CGHL-Season1-Owners-Briefing-FULL-FORMAT.md")) && /in \*\*pre-season games\*\* your Owner, GM and AGM can be dressed at any position/.test(R("docs/CGHL-Season1-Owners-Briefing-DISCORD-FULL-FORMAT.txt")));
A("...and the basic briefings state the single exception (camp)", /One exception: training-camp players fill any position/.test(R("CGHL-Season1-Owners-Briefing.md")) && /One exception: training-camp players fill any position/.test(R("CGHL-Season1-Owners-Briefing-DISCORD.txt")));
A("...and the refusal names the pre-season exception only when it applies", /Only training-camp players"\+\(preGame\?" and, in the pre-season, the Owner, GM and AGM":""\)\+" fill any position \(Rule 2\.1\)/.test(hub));
A("...with a note on the page for a pre-season game", /Pre-season game\.<\/b> No weekly caps, and your Owner, GM and AGM can be dressed at any position/.test(hub));

console.log("\n— the line creator");
A("while the club's next game is a pre-season game, management sits anywhere on a line", /var preAhead = !!\(CG\.preseasonOnlyAhead && CG\.preseasonOnlyAhead\(club\)\);/.test(hub) && /if \(\(!CG\.posLocksOn \|\| CG\.posLocksOn\(\)\) && p\.squad!=="tc" && !\(preAhead && p\.mgmt\)\)\{/.test(hub));
A("...and the bar says the line dresses in pre-season games only", /a line carrying one out of position dresses in pre-season games only \(Rule 5\.2\)/.test(hub));

console.log("\n— the rulebook says it (rendered JSON)");
{
  const rb = JSON.parse(content.match(/CG\.CONTENT = (\{[\s\S]*?\});\n/)[1]).rulebook;
  const sec = (id) => { for (const ch of rb.chapters) for (const s of ch.sections) if (s.id === id) return s.paragraphs.join(" "); };
  const secFull = (id) => { for (const ch of rb.chapters) for (const s of ch.sections) if (s.id === id) return (s.full || s.paragraphs).join(" "); };
  /* FULL format: pre-season management flexibility is preserved word for word in Appendix A */
  A("[full] 0.4: management may be dressed at any position in pre-season games, to get players into games", /in pre-season games its Owner, General Manager and Assistant General Manager may be dressed at any position/.test(secFull("0.4")));
  A("[full] 2.1: two exceptions to the groups — camp, and management in the pre-season", /There are two exceptions/.test(secFull("2.1")) && /in pre-season games only, the club’s Owner, General Manager and Assistant General Manager may be dressed at any position/.test(secFull("2.1"))); /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
  A("[full] 5.2: the exception ends with the pre-season and a saved line will not dress into a regular-season game", /the exception ends with the pre-season, and a saved line that places a manager outside their group will not be dressed in a regular-season or playoff game/.test(secFull("5.2"))); /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
  /* v5.84 (commissioner, 2026-12-17, approving the position-ruling list: "Approve all (a)"; the ruling: "there is no position lock, so any player can play any position at the end of the day"): Q1 (a) deletes the lock and the group paragraph of basic Rule 5.2 (edit 10), so no group rule is left for the
     lineup tools to apply at filing; the full format's own Rule 5.2 (Appendix A, checked above) is untouched */
  A("[basic] 5.2: no group rule is left for the lineup tools to apply when a lineup is filed", !/apply whatever is in force when a lineup is filed, not only when it is built/.test(sec("5.2")) && /Any player may be dressed at any position, goal included/.test(sec("5.2")));
  /* BASIC format has no pre-season, so management gets no dressing exception — camp is the only one */
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the club camp player who fills any position while carried in camp became a training camp pool player who may play any position in a game they have accepted (Rule S2.5) */
  /* v5.84 (commissioner, 2026-12-17, approving the position-ruling list: "Approve all (a)"; the ruling: "there is no position lock, so any player can play any position at the end of the day"): with no lock there are no groups to make an exception to: Rule 2.1 lets any rostered player, and Rule S2.5 any
     accepted pool player, be dressed at any position (edit 3) */
  A("[basic] 2.1: no exception to the groups is needed, because any player on a club's roster may be dressed at any position", !/the sole exception is a training camp pool player/.test(sec("2.1")) && /any player on a club's roster may be dressed at any position, goal included/.test(sec("2.1")) && !/who fills any position for as long as they are carried in camp/.test(sec("2.1")));
  const cl239 = rb.changelog.find((c) => c.version === "2.39");
  A("changelog 2.39", !!cl239 && /Pre-season flexibility for management/.test(cl239.summary));
  A("...American spelling", !/practis|colour|centre|organis|defence/i.test((cl239 ? cl239.summary : "") + sec("5.2") + sec("2.1") + secFull("5.2") + secFull("2.1")));
}
console.log(`\n${ok ? "PASS" : "FAIL"}`);
process.exit(ok ? 0 : 1);
