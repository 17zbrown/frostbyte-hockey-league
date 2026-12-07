/* v5.17 (commissioner, 2026-12-07): the Blue Jackets withdrawn and their Owner and GM seated on the Blackhawks, all done
   quietly ("Do not make any announcements about the switch"; "Fully silent"); Rule S2.9 lists the six clubs ("List the
   six clubs now but keep it quiet"). The rule text itself is pinned in tools/season-clubs-rulebook-v511.test.cjs.
   Run: node tools/season2-six-clubs-v517.test.cjs */
const fs = require("fs");
const path = require("path");
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
let fails = 0;
function A(name, cond) { if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name); } }
const sql = R("sql/2026-12-07-columbus-withdrawn-v517.sql");
A("the record runs quiet and seats both on Chicago", /set_config\('app\.mgmt_quiet', 'on', true\)/.test(sql) && /_set_team_seat\(chi, 'owner', v_owner, 'office'\)/.test(sql) && /_set_team_seat\(chi, 'gm', v_gm, 'office'\)/.test(sql));
A("the Discord role and room are queued for the reap", /'discord_reap'/.test(sql) && /discord_role_icons_applied/.test(sql));
A("the seat notices and feed lines it wrote are deleted, counted", /expected 2 seat notices/.test(sql) && /expected 2 feed lines/.test(sql) && /something was queued for Discord/.test(sql));
A("no member name or profile id in the public record", !/Some Fat Kid|LogicalSense|[0-9a-f]{8}-[0-9a-f]{4}-/.test(sql));
const C = JSON.parse(R("src/live/part3_content.js").replace(/^CG\.CONTENT = /, "").replace(/;\s*$/, ""));
const e = C.rulebook.changelog.find((x) => x.version === "5.17");
A("5.17 has a plain entry that announces no switch", !!e && /S2\.9/.test(JSON.stringify(e)) && !/Blue Jackets|Columbus|Blackhawks|owner/i.test(JSON.stringify(e)) && !/[—–]| - /.test(JSON.stringify(e)));
console.log(fails ? "\n" + fails + " FAILED" : "\nall passed");
process.exit(fails ? 1 : 0);
