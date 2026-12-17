/* Rulebook v2.22 — the rules that changed, pinned against the code that enforces them.
   Run: node tools/rulebook-222.test.cjs   (build index.html first)

   Every assertion here exists because the claim lives in more than one place: the published
   rulebook, the site's own copy, and the code that decides. v2.7 abolished the five-game
   pre-season requirement in the UI but left it standing in the database, and the two disagreed
   for a season. That is the failure this file is here to prevent. */
const fs = require("fs"), vm = require("vm"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const html = R("index.html");
const content = R("src/live/part3_content.js");
const live = R("src/live/part_live.js");
/* v4.42: the playoff draw moved into the database (public._draw_playoff_round); its field and round-1 pins read the SQL record */
const draw = fs.readFileSync(path.join(__dirname, "..", "sql/2026-11-01-playoff-autopilot-v442.sql"), "utf8");
const fmtBlockOf = (src) => src.slice(src.indexOf("CG.FORMAT_RULES = {"), src.indexOf("CG.FORMAT_NAME"));
const engine = R("src/live/part2_engine.js");
const hub = R("src/live/part6_hub.js");

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };

const rb = JSON.parse(content.match(/CG\.CONTENT = (\{[\s\S]*?\});\n/)[1]).rulebook;
const sec = (id) => {
  for (const ch of rb.chapters) for (const s of ch.sections) if (s.id === id) return s.paragraphs.join(" ");
  throw new Error("no section " + id);
};
/* v2.48: basic is the league standard and `paragraphs` now carries its text; the FULL-format
   wording this file used to pin lives verbatim in `full` (or, for a section the format split
   never touched, `full` is absent and paragraphs still carries it). */
const secFull = (id) => {
  for (const ch of rb.chapters) for (const s of ch.sections) if (s.id === id) return (s.full || s.paragraphs).join(" ");
  throw new Error("no section " + id);
};

console.log("— the rulebook says what the announcement says");
{
  /* presence, not position: a later version legitimately takes the top slot, and this file is
     here to prove v2.22's rules are recorded — not to pin the newest release forever */
  A("the changelog records v2.22", rb.changelog.some((c) => c.version === "2.22"));
  A("...and the newest entry sits first", rb.changelog[0].version >= "2.22", rb.changelog[0].version);
  /* v2.48: basic abolished the pre-season outright (Rule 0.4 basic: "There is no pre-season in
     the basic format"), so the three-game requirement is FULL-format-only now — shelved, not
     retired. Pin it there, and pin the basic replacement: registered by the cutoff is the test. */
  A("Rule 2.8 (full format, shelved) still carries the three-game pre-season requirement (v2.46)",
    /at least three \(3\) pre-season games to remain draft-eligible/.test(secFull("2.8")));
  A("...with returning players and management exempt",
    /Returning players and club management are exempt/.test(secFull("2.8")));
  A("...and the management obligation to spread ice time",
    /obligated to distribute pre-season appearances as widely as it can/.test(secFull("2.8")));
  A("Rule 2.8 (basic) has no pre-season requirement — registered by the cutoff is the whole test",
    /There is no appearance requirement and no exemption: registration by the cutoff is the sole test/.test(sec("2.8")));
  A("Chapter 0.4 (basic) has no pre-season at all",
    /The basic format has no pre-season/.test(sec("0.4")));
  A("...and the shelved full-format text no longer sweeps management into the random assignment",
    !/management included in the split/.test(secFull("0.4")) &&
    /management group plays for its own club/.test(secFull("0.4")));
  A("Rule 8.1 orders the table by total points",
    /ordered by total points earned/.test(sec("8.1")) &&
    !/ordered by points percentage/.test(sec("8.1")));
  A("...and says games in hand are not adjusted for",
    /not adjusted for games in hand/.test(sec("8.1")));
  A("...and scores a forfeit as an ordinary result", /A forfeit counts for points as an ordinary result/.test(sec("8.1")));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the basic 8.1 takes the top four of one table, in place of the top three in each division */
  A("Rule 8.1 (basic) takes the top four of a single table, with no division field",
    /The clubs are ranked in a single table\./.test(sec("8.1")) && /the top four \(4\) clubs in the table qualify for the CGHL playoffs/.test(sec("8.1")) &&
    !/top three \(3\) clubs in each division/.test(sec("8.1")) && !/six-club field/.test(sec("8.1")));
  A("...and the shelved full-format text still holds the top four, eight-club field",
    /top four \(4\) clubs in each division/.test(secFull("8.1")) && /eight-club field/.test(secFull("8.1")));
  /* v3.55 (commissioner, 2026-09-28): the basic format's camp is capped at eight */
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the basic 2.1 has no club training camps, so the camp of ten (v3.58) is gone */
  A("Rule 2.1 (basic) has no club training camps, so no camp of ten",
    /no club training camps \(Rules S2\.4 and S2\.5\)/.test(sec("2.1")) && !/may carry up to ten \(10\) training-camp players/.test(sec("2.1")) && !/up to three \(3\) training-camp players/.test(sec("2.1")));
  A("...while the shelved full-format text still caps camp at three", /up to three \(3\) training-camp players/.test(secFull("2.1")));
  A("Rule 2.4 (basic) puts the deadline at midnight Friday of the fourth game week",
    /closes at midnight Eastern Time at the end of the Friday of the fourth \(4th\) game-week/.test(sec("2.4")));
  A("...and the shelved full-format text still says midnight Friday of the deadline week",
    /midnight at the end of the Friday of the league-posted deadline week/.test(secFull("2.4")));
  /* v4.85 wording (commissioner, 2026-12-01 rulings: discipline is appealed at any time, a game decision within 48 hours of the final score; the ready club decides the ten-minute forfeit; the trade block is private). This replaces the v2.22 rule that only an uninvolved staff member could waive it. */
  A("Rule 3.2 leaves the ten-minute forfeit to the club that was ready (v4.85)",
    /The decision to take or to waive the ten-minute forfeit belongs to the club that was ready alone/.test(sec("3.2")) && !/waived by a member of league staff who is not playing in/.test(sec("3.2")) &&
    !/is a hard rule and is not waivable/.test(sec("3.2")));
  /* v2.35 pinned "written against NHL 26 … until reissued for NHL 27"; v2.53 IS that reissue */
  A("Rule 4.5 carries the NHL 27 list (v2.53): six abilities banned at every tier, three at Red tier only (No Contest since v5.46)",
    /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed); v5.46 (commissioner, 2026-12-12:
       "can you also ban Red No Contest?") added No Contest to the Red-tier list */
    /written for NHL 27 and apply as written/.test(sec("4.5")) &&
    /banned at every tier the game offers them: Truculence, Spark Plug, Hipster, Pressure\+, Unstoppable Force and Big Rig/.test(sec("4.5")) &&
    /Three \(3\) further abilities are banned at the Red tier only: Stick ’Em Up, Big Tipper and No Contest, each of which may be equipped below that tier/.test(sec("4.5")));
  A("...and bans every pre-built loadout and every special-character cosmetic",
    /Every pre-built loadout the game offers is banned/.test(sec("4.5")) && /every special-character cosmetic is banned/.test(sec("4.5")));
  A("...with Wheels and the Elite-tier blanket gone from the binding text",
    !/Wheels/.test(sec("4.5")) && !/Elite-tier/.test(sec("4.5")));
}

console.log("\n— the code agrees with the rulebook");
{
  A("standings sort on total points, not percentage",
    /clubs are ordered by TOTAL POINTS EARNED/i.test(engine) && !/group by points percentage first/.test(engine));
  /* the field size became a Control Center setting; Rule 8.1's "top four" is now the DEFAULT,
     and the bracket shape is derived from it rather than hardcoded (see playoff-shape.test.cjs) */
  A("the rulebook's four-per-division is the shipped default", /CG\.PLAYOFF_PER_DIV_DEFAULT = 4/.test(live));
  A("...the qualifier count is read as a setting", /CG\.playoffPerDiv = function/.test(live));
  A("...the bracket needs a full field before it will build", /the %s division has %s clubs and the bracket takes %s from each/.test(draw));
  A("...frozen seeds are validated against that field size", /v\.length===CG\.playoffFieldSize\(\)/.test(live));
  A("...round 1 is derived per division, not hardcoded to four", /v_block := v_seeds\[v_blk \* v_per \+ 1 : v_blk \* v_per \+ v_per\];/.test(draw) && /v_hi := v_hi \|\| v_block\[v_byes \+ v_i \+ 1\];/.test(draw));
  A("...and the round names are derived too", /CG\.playoffRoundName = function/.test(live));
  A("the pre-season requirement is mirrored client-side", /CG\.PRESEASON_MIN_GP = 3/.test(live));
  A("...the draft desk filters the pool by it", /pool\.filter\(function\(r\)\{ return CG\.isDraftEligible\(r\.profile_id\); \}\)/.test(live));
  A("...and says the DB is the authority", /is_draft_eligible, enforced inside/.test(live));
  A("no surface still claims there is no games-played minimum",
    !/no games-played minimum/.test(live) && !/no games-played minimum/.test(hub) &&
    !/there is no games-played requirement \(Rule 2\.8\)/.test(live));
  /* v2.48: the caption no longer hardcodes "3 and 6" — both numbers are format-dependent, so it
     reads them live. v2.51: the playoff figure is its own rule (Rule 8.3's series cap — 4 for
     everyone in basic), so the caption reads CG.seriesCap, which falls back to the playoff-stage
     weekly cap where a format sets no series cap of its own (full). */
  A("the playoff caps caption reads its numbers live from CG.seriesCap, not a hardcoded literal",
    /a skater may play in at most '\+CG\.seriesCap\(\{ pos:"C" \}\)\+' games of a series and a goaltender in at most '\+CG\.seriesCap\(\{ pos:"G" \}\)/.test(hub) &&
    /every player may play in at most '\+CG\.seriesCap\(\{ pos:"C" \}\)\+' games of a series/.test(hub) &&
    !/goaltenders are exempt and can play all seven/.test(hub));
  A("...and CG.seriesCap gives 4 in basic (Rule 8.3, v2.51)",
    /series_cap:4,/.test(fmtBlockOf(live)) && /CG\.seriesCap = function/.test(live));
  const fmtBlock = fmtBlockOf(live);
  A("...which gives 6 and 6 in basic (v2.51: one six-game week for everyone)",
    /basic: \{[\s\S]*?cap_skater:6, cap_goalie:6,/.test(fmtBlock));
  A("...and 3 and 6 in the shelved full format",
    /full: *\{[\s\S]*?cap_skater:3, cap_goalie:6,/.test(fmtBlock));
}

console.log("\n— the bundle still boots with these changes in it");
{
  A("index.html contains the new eligibility helper", /CG\.isDraftEligible = function/.test(html));
  A("...and the divisional playoff default", /CG\.PLAYOFF_PER_DIV_DEFAULT = 4/.test(html));
  const scripts = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  A("every inline script parses", scripts.every((s) => { try { new vm.Script(s); return true; } catch { return false; } }));
}

console.log(`\n${ok ? "PASS" : "FAIL"}`);
process.exit(ok ? 0 : 1);
