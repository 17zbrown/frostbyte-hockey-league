/* v3.65: roster players come first in a lineup (Q14). The database half was rehearsed in Postgres (recorded
   at the foot of the SQL file); this pins the record and the book, and RUNS the lineup builder's check. */
const fs = require("fs"), vm = require("vm"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 260))); } };
const sql = R("sql/2026-09-28-roster-first-v365.sql"), sqlF = sql.replace(/\n--\s*/g, " ");
const hub = R("src/live/part6_hub.js");

console.log("\n— the ruling is quoted");
A("Q14", /training camp player availability does matter\. They can play up to 3 games a week while roster players can play up to 6\. Roster players also must be prioritized in a lineup when available\./.test(sqlF));

console.log("\n— the database");
A("available means an explicit yes for this exact game", /n\.value->'games'->>p_game::text = 'yes'/.test(sql) && /when 'preseason' then 'pre' when 'playoff' then 'po' else 'w' end \|\| g\.week/.test(sql));
A("...not callable from the API", /revoke all on function public\.available_for_game\(uuid, uuid\) from public, anon, authenticated;/.test(sql));
A("skaters against skaters, goaltenders against goaltenders", /foreach v_kind in array array\[''skater'',''goal''\] loop/.test(sql) && /case when v_kind = ''goal'' then rs\.position::text = ''G'' else rs\.position::text <> ''G'' end/.test(sql));
A("eligible means available, not suspended, playoff-eligible and within his limit (or excepted)", /public\.available_for_game\(rs\.profile_id, p_game\)/.test(sql) && /not public\.is_suspended\(rs\.profile_id\)/.test(sql) && /public\.regular_gp\(v_game\.season_id, rs\.profile_id\) >= public\.playoff_min_gp/.test(sql) && /or public\.has_cap_exception\(p_game, rs\.profile_id\)\);/.test(sql));
A("counted against the open spots of that kind", /if coalesce\(array_length\(v_left, 1\), 0\) > v_empty then/.test(sql));
A("the anchor is asserted unique", /set_game_lineup: the anchor is not unique/.test(sql));
A("the rehearsal and the refile notice are recorded", /Result: REHEARSAL OK \(all five\)/.test(sql) && /Only DAL had any/.test(sql));

console.log("\n— v3.80: withdrawn (commissioner, 2026-10-02: \"I know this is a rule, but remove the mechanic for it\")");
/* the v3.65 record above stays: it is the history of the rule. What is pinned now is that nothing applies it. */
A("the lineup builder no longer applies it", !/Roster players come first \(Rule 5\.2\)/.test(hub) && /the v3\.65 roster-first check \(Q14\) is withdrawn/.test(hub));
A("set_game_lineup no longer applies it (the v3.80 record removes the block whole)", /v380_camp_players_dress_freely/.test(R("sql/2026-10-02-camp-players-dress-freely-v380.sql")));
global.window = {}; global.CG = {}; eval(R("src/live/part3_content.js"));
const rb = global.CG.CONTENT.rulebook, secs = {};
rb.chapters.forEach((ch) => ch.sections.forEach((s) => { secs[s.id] = s; }));
A("changelog keeps 3.65 as history", !!rb.changelog.find((c) => c.version === "3.65"));
/* v5.77 (commissioner 2026-12-17, "Delete them"): club camps are deleted, so "training-camp players included" is gone; every rostered player submits availability (a pool player answers each request instead, Rule S2.5) */
A("5.1.1: every rostered player submits availability, and the camp clause is gone", /Every rostered player must submit weekly availability/.test(secs["5.1"].paragraphs[0]) && !/training-camp players included/.test(secs["5.1"].paragraphs[0]));
/* v5.77 (commissioner 2026-12-17, "Delete them"): the camp paragraph (old 5.2 paragraph 3, "whether or not an active-roster player is left out of it") is deleted; 5.2 paragraph 1 admits an accepted pool player, no more than three (3) to a lineup, with no roster-first condition */
A("5.2 no longer says roster players come first, in either format", !/Roster players come first/.test(secs["5.2"].paragraphs.join(" ")) && !/given preference over training-camp players/.test((secs["5.2"].full || []).join(" "))
  && /is a training camp pool player who has accepted the club's request for that game \(Rule S2\.5\)/.test(secs["5.2"].paragraphs[0]) && /the lineup includes no more than three \(3\) training camp pool players and fills all six positions/.test(secs["5.2"].paragraphs[0])
  && !/whether or not an active-roster player is left out of it/.test(secs["5.2"].paragraphs.join(" ")));
/* v5.80 (commissioner, 2026-12-17: "A team MUST play a roster player over a training camp player regardless of position as
   long as they are available"): the precedence is a rule again, in new words (Rule 5.1 paragraph 3, and Rules S2.5 and
   5.3), and still not a mechanic: v3.80's "remove the mechanic for it" stands, so set_game_lineup does not apply it */
A("5.1: since v5.80 an eligible rostered player who said Available takes precedence over any pool player, in the new words; the v3.65 phrase stays gone",
  /* v6.14 (audit of 2026-12-22, rulesB-19): wording only, "nonetheless takes precedence" now reads "still takes precedence" */
  /An eligible rostered player who has said they are available for a game still takes precedence in that game over any training camp pool player/.test(secs["5.1"].paragraphs.join(" "))
  && !/comes before a training-camp player/.test(secs["5.1"].paragraphs.join(" ")));


console.log("\n" + (fail ? fail + " of " + n + " FAILED" : "all " + n + " passed"));
process.exit(fail ? 1 : 0);
