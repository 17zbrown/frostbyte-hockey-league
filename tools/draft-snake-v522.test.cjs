/* v5.22 (commissioner, 2026-12-10): "make sure the draft is Snake format." The Season 2 draft already snakes: Season 2 is a
   basic season, public.format_rules('basic') carries draft_snake true, and generate_draft_board numbers an even round in
   reverse. A rolled-back rehearsal on 2026-12-10 built the real Season 2 board (generate_draft_board(2, 10, 'random') as a
   commissioner): 80 picks numbered 1 to 80, round 2 the exact reverse of round 1 in all ten rounds, all eight clubs, order_meta
   snake true, nothing queued to pg_net; a read afterward found no Season 2 pick. What was wrong was the draft room before a
   board exists: with no picks to read it said the order was "the same every round". It now states the season's format rule.
   The browser check is in tools/ui/draftroom.test.cjs ("v5.22: before the board ..."). */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let n = 0, fails = 0;
const A = (name, cond, info) => { n++; if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name + (info !== undefined ? " :: " + JSON.stringify(info).slice(0, 300) : "")); } };

console.log("# the draft room");
const dr = R("src/s2/js/pages/draft.js");
A("with a board, the snake is read from the picks (round two opens with round one's last club)", /var snake = r2\.length \? r1\.length > 1 && r2\[0\]\.orig === r1\[r1\.length - 1\]\.orig :/.test(dr));
A("with no board, it is the season's format rule, never a bare false", /: !!S2\.CG\.FORMAT_RULES\[srow\.format === "full" \? "full" : "basic"\]\.draft_snake;/.test(dr));
A("the season row is the draft's season", /M\.control\.season\(st \? st\.season_number : drSeasonNo\(\)\)/.test(dr));
A("the facts and the board heading read it", /DR\.snake \? ", reversed every other round" : ", the same every round"/.test(dr));

console.log("\n# the format rule the room and the board share");
const eng = R("src/s2/js/cg-engine.js");
const fr = /CG\.FORMAT_RULES = (\{[\s\S]*?\n\});/.exec(eng);
const FR = fr ? vm.runInNewContext("(" + fr[1] + ")") : null;
A("the site's mirror: a basic season snakes, a full one does not", !!FR && FR.basic.draft_snake === true && FR.full.draft_snake === false);
/* generate_draft_board is built up by text patches; the snake lines were written in the v2.48 format record (the rehearsal
   above confirmed the live function numbers the board this way) */
const fsql = R("sql/2026-09-15-season-format.sql");
A("generate_draft_board numbers an even round in reverse when the format snakes", /case when v_snake and r % 2 = 0 then \(r-1\)\*v_n \+ \(v_n - i \+ 1\) else \(r-1\)\*v_n \+ i end/.test(fsql));
A("...and takes the snake from the season's format", /v_snake := \(public\.format_rules\(v_fmt\)->>'draft_snake'\)::boolean;/.test(fsql));

console.log("\n# the rule and the changelog");
const ctx = { CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const txt = JSON.stringify(rb.chapters);
A("Rule 2.8 states the snake: the drawn order, reversed in the second round, alternated", /in a snake order\. The drawn order is followed in the first round, reversed in the second, and alternated thereafter/.test(txt));
const e = rb.changelog.find((x) => x.version === "5.22"), ej = JSON.stringify(e || {});
A("5.22 has an entry naming the snake and Rule 2.8", !!e && /reversed every other round/.test(ej) && /Rule 2\.8/.test(ej), ej);
A("...in the house register", !/[—–]| - /.test(ej) && !/\b(he|him|his|she|her)\b/i.test(ej));

console.log(fails ? "\n" + fails + " FAILED" : "\nall " + n + " passed");
process.exit(fails ? 1 : 0);
