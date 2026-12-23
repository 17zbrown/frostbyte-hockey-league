/* v6.14 (audit of 2026-12-22): the leftover rulebook wording fixes of the first audit pass. Commissioner, 2026-12-22:
   "I want the rulebook to sound like a team of lawyers wrote it but it needs to be simple to read and easy to
   understand." Each row below was written against the site and the SQL records by one reader and checked by a second,
   and each makes the book say what the Season 2 site does today: its page names (Season page, Front office tab, Game
   nights tab, Game Center, Game desk, Action Center), no Season 1 date or "In Season 2" in a standing rule, one name
   for league staff, and plain words where the book said "nonetheless", "likewise" and "notwithstanding".
   HELD rows change what a rule promises, so they wait for the commissioner and this file pins that they did NOT land.
   The four database notices that used the old names follow in sql/2026-12-22-page-names-notices-v614.sql.
   Rows are [finding id, rule, where, old text, new text]. */
const fs = require("fs"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fails = 0, n = 0;
function A(name, cond, extra) { n++; if (cond) console.log("ok   " + name); else { fails++; console.log("FAIL " + name + (extra ? "  (" + JSON.stringify(extra).slice(0, 300) + ")" : "")); } }
const count = (hay, needle) => hay.split(needle).length - 1;

const src = R("src/live/part3_content.js");
const C = JSON.parse(src.slice("CG.CONTENT = ".length, src.lastIndexOf(";")));
const SEC = {};
(function walk(o) { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") { if (Array.isArray(o.paragraphs) && (o.num != null || o.id != null)) SEC[String(o.num != null ? o.num : o.id)] = o; Object.keys(o).forEach((k) => { if (k !== "changelog") walk(o[k]); }); } })(C.rulebook);
const para = (rule, where) => { const m = /^(paragraphs|full)\[(\d+)\]$/.exec(where), s = SEC[rule]; return s && m && s[m[1]] ? String(s[m[1]][+m[2]] || "") : ""; };

const VER = "6.14";
const ROWS = [
 [
  "rulesA-4",
  "2.8",
  "paragraphs[6]",
  "A club uses its own selection in every round or defers it; a deferred selection is not forfeited and remains the club's to use at any time before the draft is concluded.",
  "A club uses its own selection in every round and may not defer one. A selection that is not made on the clock is skipped and is replaced under paragraph 8."
 ],
 [
  "rulesA-5",
  "2.8",
  "paragraphs[7]",
  "The commissioner conducts the draft from the Control Center and may pause and resume it, reset the selection clock, skip a selection, reverse a completed selection, make the selection on the clock on a club's behalf, or conclude the draft.",
  "A commissioner conducts the draft from the draft room and may pause and resume it, reset the selection clock, skip a selection, reverse a completed selection, make the selection on the clock on a club's behalf, or conclude the draft. The manager of Draft and Bidding may pause and resume the draft, reset the selection clock, skip a selection and make the selection on the clock on a club's behalf (Rule S2.8)."
 ],
 [
  "rulesA-5",
  "2.8",
  "paragraphs[7]",
  "a selection the commissioner skipped,",
  "a selection the league office skipped,"
 ],
 [
  "rulesA-6",
  "0.1",
  "paragraphs[2]",
  "(on the Seasons page, in the draft room",
  "(on the Season page, in the draft room"
 ],
 [
  "rulesA-6",
  "0.3",
  "paragraphs[2]",
  "their own registration from the Register page (Rule 1.1)",
  "their registration from their own page on the league's website (Rule 1.1)"
 ],
 [
  "rulesA-6",
  "0.8",
  "paragraphs[1]",
  "appears on the Seasons page, and Team HQ",
  "appears on the Season page, and Team HQ"
 ],
 [
  "rulesA-6",
  "1.1",
  "paragraphs[2]",
  "their own sign-up from the Register page at any time",
  "their sign-up from their own page on the league's website at any time"
 ],
 [
  "rulesA-6",
  "1.1",
  "full[2]",
  "their own sign-up from the Register page at any time",
  "their sign-up from their own page on the league's website at any time"
 ],
 [
  "rulesA-6",
  "2.1",
  "paragraphs[0]",
  "appear on the Seasons page and in Team HQ.",
  "appear on the Season page and in Team HQ."
 ],
 [
  "rulesA-6",
  "2.6",
  "paragraphs[1]",
  "From the Management page of Team HQ",
  "From the Front office tab of Team HQ"
 ],
 [
  "rulesA-6",
  "2.6",
  "paragraphs[1]",
  "the schedule’s server picks",
  "the server picks for each game"
 ],
 [
  "rulesA-6",
  "2.6",
  "paragraphs[1]",
  "with one exception: the Management page (the front office, this permissions table",
  "with one exception: the Front office tab (the club's seats, this permissions table"
 ],
 [
  "rulesA-6",
  "2.6",
  "paragraphs[1]",
  "The Management page carries no roster or cap moves",
  "The Front office tab carries no roster or cap moves"
 ],
 [
  "rulesA-6",
  "2.9",
  "paragraphs[0]",
  "with the league office from the league office page.",
  "with the league office in the Action Center on the league's website."
 ],
 [
  "rulesA-6",
  "4.1",
  "paragraphs[0]",
  "shown in the Lobby settings box of each game's match card",
  "shown under Lobby settings in each game's Game Center"
 ],
 [
  "rulesA-6",
  "10.1",
  "paragraphs[0]",
  "shown in the Lobby settings box of each game's match card",
  "shown under Lobby settings in each game's Game Center"
 ],
 [
  "rulesA-6",
  "4.2",
  "paragraphs[4]",
  "from Team HQ, on the schedule desk.",
  "on the Game nights tab of Team HQ."
 ],
 [
  "rulesA-6",
  "4.2",
  "paragraphs[7]",
  "on the game's matchup page, to every member",
  "in the game's Game Center, to every member"
 ],
 [
  "rulesA-6",
  "4.2",
  "paragraphs[7]",
  "and on the schedule desk in Team HQ, to each club's front office",
  "and on the Game nights tab of Team HQ, to each club's front office"
 ],
 [
  "rulesA-6",
  "4.2",
  "paragraphs[8]",
  "in their site settings",
  "as the suggested server in their league profile"
 ],
 [
  "rulesA-7",
  "4.5",
  "paragraphs[4]",
  "verified by the officials against the box score. A club that declines to restart forfeits the game under Rule 3.2. The league office maintains the banned-ability list in this rule and announces any change to it with that week’s schedule and in the changelog.",
  "verified by league staff against the box score. A club that declines to restart forfeits the game under Rule 3.2."
 ],
 [
  "rulesA-10",
  "4.3",
  "paragraphs[5]",
  "within the final five (5) minutes. These provisions govern games played from October 8, 2026. A disconnection in overtime",
  "within the final five (5) minutes. A disconnection in overtime"
 ],
 [
  "rulesA-11",
  "2.3",
  "paragraphs[0]",
  "In Season 2, a club may trade a player",
  "A club may trade a player"
 ],
 [
  "rulesA-11",
  "2.3",
  "paragraphs[3]",
  "and from Season 2 a request may not be filed",
  "and a request may not be filed"
 ],
 [
  "rulesA-11",
  "2.5",
  "paragraphs[3]",
  "removes from a club's roster in Season 2 joins",
  "removes from a club's roster joins"
 ],
 [
  "rulesA-12",
  "2.3",
  "paragraphs[2]",
  "A reversal returns every player to the club that held them, where the player is placed by the same rule.",
  "A reversal returns every player to the club that held them, and a reversal that would leave either club over its roster limit is refused (Rule 2.1)."
 ],
 [
  "rulesA-13",
  "0.1",
  "paragraphs[1]",
  "and every player returned to the draft pool at its end.",
  "and every contract expiring at its end."
 ],
 [
  "rulesA-13",
  "2.2",
  "paragraphs[0]",
  "and every contract expires with its season, returning every player to the following season's draft pool (Rule 2.5).",
  "and every contract expires with its season (Rule 2.5)."
 ],
 [
  "rulesA-13",
  "2.5",
  "paragraphs[2]",
  "Every contract expires when its season ends; the player returns to the draft pool and enters the following season's draft on the same footing as every other registered player (Rule 2.8).",
  "Every contract expires when its season ends. A player who registers for the following season enters its draft on the same footing as every other registered player (Rule 2.8)."
 ],
 [
  "rulesA-14",
  "2.1",
  "paragraphs[3]",
  "a bidding event, a trade, a contract rollover or a reinstatement), they wear it there",
  "a bidding event, a trade or a reinstatement), they wear it there"
 ],
 [
  "rulesA-14",
  "2.1",
  "paragraphs[3]",
  "on a trade, the number they were wearing; on a contract rollover, the number they wore the season before; and on a reinstatement, the number they wore when they were removed.",
  "on a trade, the number they were wearing, and on a reinstatement, the number they wore when they were removed."
 ],
 [
  "rulesA-15",
  "1.5",
  "paragraphs[2]",
  "rather than to waive or release the player.",
  "rather than to waive the player."
 ],
 [
  "rulesA-17",
  "1.4",
  "paragraphs[0]",
  "a position-change request (Rule 2.9) and a statistics correction (Rule 6.3).",
  "a position-change request (Rule 2.9), a request to change an EA ID, console or console name (Rule 1.1) and a statistics correction (Rule 6.3)."
 ],
 [
  "rulesA-18",
  "3.2",
  "paragraphs[5]",
  "approved by the league office's staff under Rule 3.3",
  "approved by league staff under Rule 3.3"
 ],
 [
  "rulesA-18",
  "4.3",
  "paragraphs[8]",
  "The officials are notified each time.",
  "League staff are notified each time."
 ],
 [
  "rulesA-20",
  "2.4",
  "paragraphs[2]",
  "Minimum service binds a club's own management: the league office,",
  "Minimum service binds a club's own management only. The league office,"
 ],
 [
  "rulesA-20",
  "2.5",
  "paragraphs[3]",
  "immediately. A player returning from a league suspension is reinstated at their pre-suspension salary. A waived player",
  "immediately. A waived player"
 ],
 [
  "rulesA-20",
  "2.5",
  "paragraphs[3]",
  "but not back on the club from which the player was removed.",
  "but not back on the club from which the player was removed. A player returning from a league suspension is reinstated at their pre-suspension salary."
 ],
 [
  "rulesB-7",
  "8.3",
  "paragraphs[3]",
  "appears on the Seasons page.",
  "appears on the Season page."
 ],
 [
  "rulesB-8",
  "5.1",
  "paragraphs[0]",
  "games that week, with an optional note per night.",
  "games that week."
 ],
 [
  "rulesB-9",
  "5.1",
  "paragraphs[0]",
  "The system automatically records the time of every answer and marks a post-deadline answer late, and the record cannot be back-dated.",
  "The system automatically records when a player first answers for the week and when the player last changes an answer. The system marks the week’s availability late once an answer is given or changed after the deadline, and the record cannot be back-dated."
 ],
 [
  "rulesB-11",
  "5.1",
  "paragraphs[1]",
  "A club that discovers an availability shortfall after the deadline must notify the league office without delay; a reschedule",
  "A club whose availability does not support an eligible lineup for a game must notify the league office without delay. A reschedule"
 ],
 [
  "rulesB-11",
  "5.1",
  "paragraphs[3]",
  "as they can play. A club whose availability is insufficient to ice an eligible lineup must notify the league office at once; a reschedule is approved only in special circumstances (Rule 3.3). At 9:00 PM",
  "as they can play. For an unusual week, the commissioner may set a minimum number of games for which each player must mark themselves available, by announcing that minimum in the changelog. At 9:00 PM"
 ],
 [
  "rulesB-11",
  "5.1",
  "paragraphs[3]",
  "in a release from the player's club. The commissioner may impose a floor for an unusual week by announcing it with that week's schedule.",
  "in the player's removal from the club's roster (Rule S2.4)."
 ],
 [
  "rulesB-12",
  "S2.4",
  "paragraphs[0]",
  "(a waiver, a trade or a release)",
  "(a waiver or a trade)"
 ],
 [
  "rulesB-13",
  "S2.2",
  "paragraphs[0]",
  "Registration for Season 2 and owner applications opened at Season 1's original movement deadline, midnight Eastern Time at the end of Friday, October 16, 2026 (Rule 2.4); Rule S2.1 sets the date on which each closes. Every club's ownership is decided again for Season 2: a sitting Owner keeps their seat through the end of Season 1 and applies for Season 2 like any other member. An application is made for one season, and an application for an earlier season carries no weight. Only a member signed up to play in Season 2 may apply. A player still playing out Season 1 signs up for Season 2 like any other member, and doing so does not affect their Season 1 club.",
  "Every club's ownership is decided again for Season 2: a sitting Owner applies for Season 2 like any other member. An application is made for one season, and an application for an earlier season carries no weight. Only a member signed up to play in Season 2 may apply."
 ],
 [
  "rulesB-18",
  "10.1",
  "paragraphs[2]",
  "The playoff eligibility floor is not a season setting: Rule 8.3 fixes it at twelve (12) regular-season games.",
  "Minimum service is also a season setting (Rule 2.4). The playoff eligibility floor is not a season setting: Rule 8.3 fixes it at twelve (12) regular-season games."
 ],
 [
  "rulesB-19",
  "5.1",
  "paragraphs[2]",
  "for a game nonetheless takes precedence",
  "for a game still takes precedence"
 ],
 [
  "rulesB-19",
  "6.1",
  "paragraphs[4]",
  "is on no roster in it nonetheless has a full profile",
  "is on no roster in it still has a full profile"
 ],
 [
  "rulesB-19",
  "7.1",
  "paragraphs[1]",
  "as a commissioner may act on any matter; a commissioner who is involved in a matter shall nonetheless hand it",
  "as a commissioner may act on any matter. A commissioner who is involved in a matter shall still hand it"
 ],
 [
  "rulesB-19",
  "7.1",
  "paragraphs[1]",
  "A member of league staff may nonetheless withdraw a formal warning they issued (Rule S2.8).",
  "A member of league staff may still withdraw a formal warning they issued (Rule S2.8)."
 ],
 [
  "rulesB-19",
  "7.2",
  "paragraphs[6]",
  "Notwithstanding the preceding sentence, a commissioner may lift it at any time.",
  "A commissioner may, however, lift it at any time."
 ],
 [
  "rulesB-19",
  "7.6",
  "paragraphs[1]",
  "An appeal of an expulsion is likewise decided only by a commissioner",
  "An appeal of an expulsion is also decided only by a commissioner"
 ],
 [
  "rulesB-19",
  "7.7",
  "paragraphs[4]",
  "It includes, without limitation, repeated or nearly identical messages; messages, images, GIFs, emoji, stickers or reactions posted in rapid succession; repeated or needless mentions of members or roles; and unsolicited advertising, links included.",
  "Spamming includes, among other things, repeated or nearly identical messages, repeated or needless mentions of members or roles, and unsolicited advertising, links included. It also includes messages, images, GIFs, emoji, stickers or reactions posted in rapid succession."
 ],
 [
  "rulesB-19",
  "8.3",
  "paragraphs[3]",
  "is playoff-eligible notwithstanding the floor and the date on which the goaltender joined.",
  "is playoff-eligible even if the goaltender has not reached the floor, whatever the date on which the goaltender joined."
 ],
 [
  "rulesB-19",
  "S2.3",
  "paragraphs[0]",
  "a General Manager is likewise nominated only from",
  "a General Manager is also nominated only from"
 ],
 [
  "rulesB-19",
  "S2.8",
  "paragraphs[1]",
  "Notwithstanding the preceding sentences, a commissioner may appoint",
  "As an exception, a commissioner may appoint"
 ],
 [
  "rulesB-7-companion",
  "5.3",
  "paragraphs[1]",
  "it is marked on the game's matchup page.",
  "it is marked in the game's Game Center."
 ],
 [
  "main-1",
  "6.2",
  "paragraphs[0]",
  "is filed by the league's statistics staff from the Stats manager rather than imported automatically.",
  "is filed by the league's statistics staff from the game's Game desk on the Staff Desk rather than imported automatically."
 ]
];

const HELD = [
 [
  "rulesA-7",
  "4.5",
  "paragraphs[1]",
  "and any change is posted with that week’s schedule and in the changelog.",
  "and any change is posted in the changelog."
 ],
 [
  "rulesA-19",
  "2.4",
  "paragraphs[0]",
  "game-week, which is the league-posted deadline week announced before the season.",
  "game-week, which is the deadline week the commissioner has set for Season 2. The commissioner sets the deadline week for each season and publishes it before the season begins."
 ],
 [
  "rulesB-6",
  "5.3",
  "paragraphs[2]",
  "Every rostered player can also see, from My Hub, the lineups their club's management has set for the week and which six (6) players are dressed for each game.",
  "Every rostered player can also see, on their own page on the league's website, whether they are dressed for each of their club's upcoming games in the current game-week."
 ],
 [
  "rulesB-7",
  "6.1",
  "paragraphs[3]",
  "keeps one season line, shown on the main page of the player's profile, and the Honors and history tab of that profile divides it by club, each club's line counting only the games played for that club and the club lines together making up the season line.",
  "keeps one season line, shown on the player's profile. The Clubs section of that profile lists each stint the player has had with a club and the number of regular-season games played in that stint. Each club's line counts only the games played for that club, and the club lines together make up the season line."
 ]
];

console.log("## the applied rows: each new text is in its paragraph once, and its old text is gone");
A("59 rows over 33 rules", ROWS.length === 59 && new Set(ROWS.map((r) => r[1])).size === 33, [ROWS.length, new Set(ROWS.map((r) => r[1])).size]);
ROWS.forEach((r) => {
  const p = para(r[1], r[2]);
  A(r[0] + ", Rule " + r[1] + " " + r[2] + ": " + r[4].slice(0, 60), count(p, r[4]) === 1 && (r[4].includes(r[3]) || !p.includes(r[3])), [count(p, r[4]), p.includes(r[3])]);
});

console.log("## the Season 2 site's copy of the book carries them (src/s2/js/rulebook.js is generated)");
const s2 = R("src/s2/js/rulebook.js");
const inS2 = (t) => s2.includes(JSON.stringify(t).slice(1, -1)) || s2.includes(t);
A("every new basic text is in the generated file", ROWS.filter((r) => r[2].startsWith("paragraphs") && !inS2(r[4])).length === 0, ROWS.filter((r) => r[2].startsWith("paragraphs") && !inS2(r[4])).map((r) => r[0] + " " + r[1]));

console.log("## the old names are gone from the basic text of every rule");
const basic = Object.keys(SEC).map((k) => SEC[k].paragraphs.join("\n")).join("\n");
["Seasons page", "Register page", "Management page", "league office page", "matchup page", "schedule desk", "match card", "Stats manager",
  "nonetheless", "Notwithstanding", "notwithstanding", "These provisions govern games played from October 8, 2026", "contract rollover", "optional note per night"]
  .forEach((w) => A('no basic paragraph says "' + w + '"', !basic.includes(w)));
A("the book still has no second person (the site's You page is named as the member's own page)", !/\b(you|your)\b/i.test(basic));
A("no row added a dash or a semicolon", ROWS.every((r) => !/[\u2014\u2013]| - /.test(r[4]) && count(r[4], ";") <= count(r[3], ";")));

/* v6.16 (2026-12-22): these four changed what a rule promises, so v6.14 held them for the commissioner. He read them
   with the six of v6.08 and answered "Ship the ten". They are in the book now, so this block pins the new text once
   and the old text gone. Two took a narrower wording on the way: Rule 5.3 says "their own page on the league's
   website" (the book has no second person) and stops at what a player sees about themselves, and Rule 6.1 says "the
   number of regular-season games", which is what the profile's Clubs section prints.
   v6.17 (2026-12-22, "Ship both"): the rulesB-11 row above for Rule 5.1 paragraphs[3] now ends "by announcing that
   minimum in the changelog." The pin moved with the wording (tools/rules-followups-v617.test.cjs). */
console.log("## the four rows held at v6.14 are in the book since v6.16 (the commissioner: \"Ship the ten\")");
A("four rows were held (Rules 2.4, 4.5, 5.3 and 6.1)", HELD.length === 4 && HELD.every((r) => ["2.4", "4.5", "5.3", "6.1"].includes(r[1])), HELD.map((r) => r[0] + " " + r[1]));
HELD.forEach((r) => { const p = para(r[1], r[2]); A(r[0] + ", Rule " + r[1] + " " + r[2] + " reads the approved text once and the old text is gone", count(p, r[4]) === 1 && !p.includes(r[3]), [count(p, r[4]), p.includes(r[3])]); });
A("the generated Season 2 copy carries all four", HELD.every((r) => inS2(r[4])), HELD.filter((r) => !inS2(r[4])).map((r) => r[0]));

console.log("## the four database notices that used the old names (sql/2026-12-22-page-names-notices-v614.sql)");
const sql = R("sql/2026-12-22-page-names-notices-v614.sql");
A("four rows in four functions, each pinned to the body read before the patch", count(sql, "$o$") === 8 && count(sql, "$n$") === 8 && (sql.match(/'[0-9a-f]{32}'/g) || []).length === 4);
[["public.reset_mgmt_on_owner_change()", "with the Front office tab the Owner''s alone (Rule 2.6)."], ["public.office_withdraw_registration(uuid,text)", "Sign up again from the Season page if registration is still open."],
  ["public._watch_season_switch()", "Check the Season page and #season."], ["public.availability_nudge_tick()", "Review them under Rule 5.1: a warning, or removal from the club''s roster (Rule S2.4)."]]
  .forEach((x) => A(x[0] + " says: " + x[1].slice(0, 50), sql.includes("'" + x[0] + "'") && sql.includes("$n$" + x[1] + "$n$")));
A("each old text must be in the live definition exactly once, or the record stops", sql.includes("if n <> 1 then") && sql.includes("the old text is in the live definition % times, not once"));
A("a function that moved since it was read stops the record", sql.includes("is distinct from r.before_md5") && sql.includes("is not the body read on 2026-12-22"));
A("the self-check: new text once, old text gone, no old name left in any function, nothing but four bodies changed",
  sql.includes("v6.14 check: row % (%): the new text is there % times") && sql.includes("still use an old page name") && sql.includes("of 4 functions changed their body and nothing else"));
A("no handler swallows an error, and no table is altered", !/exception\s+when/i.test(sql) && !/alter table|drop table|truncate/i.test(sql));
A("the record says it was rehearsed and applied", /REHEARSED on production/.test(sql) && /APPLIED .* as v614_page_names_notices/.test(sql) && !sql.includes("@RESULTS@"));

console.log("## the changelog");
const e = (C.rulebook.changelog || []).find((x) => x.version === VER);
A("the changelog has a " + VER + " entry that names the rules changed", !!e && /Rule/.test(JSON.stringify(e)) && !/[\u2014\u2013;]/.test(e.summary + e.items.join(" ")), e && e.summary);

console.log(fails ? "\n" + fails + " of " + n + " FAILED" : "\nall " + n + " passed");
process.exit(fails ? 1 : 0);
