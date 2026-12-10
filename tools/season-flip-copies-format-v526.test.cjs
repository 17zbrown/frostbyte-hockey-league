/* v5.26 (commissioner, 2026-12-10: "Yes, fix the flip"): flip_season_status carries the draft rounds, the playoff games-played
   floor and the playoff format into the season it inserts. Run: node tools/season-flip-copies-format-v526.test.cjs
   Before, they were inserted NULL (no column default): the next season had no rounds and no floor, and a NULL playoff_field
   reads as the two-division format (v5.11). This file reads the SQL record and its rehearsal; the rehearsal on production
   (rolled back) is recorded in the record's header. When a check fails, fix the code, never the check. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const REPO = path.resolve(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(REPO, f), "utf8");
let n = 0, fail = 0;
const A = (name, cond, info) => { n++; if (cond) console.log("PASS " + name); else { fail++; console.log("FAIL " + name + (info !== undefined ? " :: " + JSON.stringify(info).slice(0, 400) : "")); } };

console.log("## the record");
const sql = R("sql/2026-12-10-season-flip-copies-format-v526.sql");
const body = sql.slice(sql.indexOf("\ndo $patch$\n") + 1);
A("it quotes the commissioner and says why", sql.includes('"Yes, fix the flip"') && /reads as the two-division format/.test(sql) && sql.includes("Nothing here posts to Discord."));
A("the insert names the three columns and copies them from the season that triggers it",
  body.includes("          owner_salary, gm_salary, agm_salary, skip_holidays,\n          draft_rounds, playoff_min_gp, playoff_field)") &&
  body.includes("          v_s.draft_rounds, v_s.playoff_min_gp, v_s.playoff_field);$b$;"));
A("the old insert is the anchor, asserted to match once, and the patch changes nothing else",
  body.includes("          v_s.owner_salary, v_s.gm_salary, v_s.agm_salary, v_s.skip_holidays);$a$;") &&
  body.includes("if n <> 1 then raise exception 'v5.26: the flip_season_status insert anchor matched % times', n; end if;") &&
  body.includes("if replace(v_new, b, a) <> v_old then raise exception 'v5.26: flip_season_status changed by more than the insert'; end if;"));
A("the self-checks raise when the copy, the transitions, SECURITY DEFINER or the cron job is missing",
  /v5\.26 check: the flip does not copy the draft rounds, the floor and the playoff format/.test(body) && /v5\.26 check: the flip lost its transitions/.test(body) &&
  /v5\.26 check: flip_season_status is no longer SECURITY DEFINER/.test(body) && /jobname = 'season-status-flip' and active/.test(body));
A("dates, Season 1's floor ruling and the per-season switches are not copied", !/v_s\.(draft_at|starts_at|registration_deadline|owner_app_deadline|playoff_floor_ruled|position_locks|moves_lock_override)/.test(body));
A("it was applied, audited and rehearsed (rolled back), with the result recorded",
  sql.includes("Applied as migration v526_season_flip_copies_format (2026-12-10); its self-checks passed and tools/sql/grant-audit.sql") &&
  /REHEARSAL OK\n-- \(rolled back\): R0 before: the insert names none of the three; R1 record ran; R2 one tick: Season 2 active/.test(sql) &&
  /rounds 10, floor 6, field 4 \(Season 2's\), 8 of 8 clubs/.test(sql) && /nothing stuck/.test(sql));

console.log("## the rehearsal carries the record byte for byte");
const reh = R("sql/2026-12-10-season-flip-copies-format-v526.rehearsal.sql");
const START = "-- ===== the record, byte for byte =====\n", carried = reh.slice(reh.indexOf(START) + START.length, reh.indexOf("-- ===== end of the record ====="));
A("the text between the markers is the record's from do $patch$ on", carried === body, [carried.length, body.length]);
A("it runs one flip tick and checks the three values against the season before", /v_n := public\.flip_season_status\(\);/.test(reh) &&
  /s3\.draft_rounds <> s2\.draft_rounds or s3\.playoff_min_gp <> s2\.playoff_min_gp or s3\.playoff_field <> s2\.playoff_field/.test(reh));
A("it ends in an uncaught raise, so it rolls back, and has no exception handler that would commit", /raise exception 'REHEARSAL OK \(rolled back\): %'/.test(reh) && !/exception\s+when/i.test(reh));

console.log("## the changelog");
const ctx = { CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const e = ctx.CG.CONTENT.rulebook.changelog.find((x) => x.version === "5.26"), ej = JSON.stringify(e || {});
A("5.26 has an entry for the season flip", !!e && /draft rounds/.test(ej) && /playoff/.test(ej), ej);
A("...in the house register (no em dash, no spaced hyphen)", !!e && !/—| - /.test(ej));

console.log("\n" + (fail ? fail + " of " + n + " FAILED" : "all " + n + " passed"));
process.exit(fail ? 1 : 0);
