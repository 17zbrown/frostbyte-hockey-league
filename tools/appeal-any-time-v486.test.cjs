/* v4.86: the database's suspension notices follow Rule 7.6, and Rule 2.6 loses a phrase that named nothing.
   Commissioner, 2026-12-01: "remove the phrase. fix the suspension notices to the recently defined format. If it is a
   player infraction that results in the individual's suspension or ban, they can appeal at any time. Game infraction
   appeals have a 48 hour deadline." The phrase was Rule 2.6's "(and any additional tertiary management contract)": a club
   has three seats (Owner, General Manager, Assistant General Manager), so it referred to a contract that does not exist.
   Run: node tools/appeal-any-time-v486.test.cjs */
const fs = require("fs");
const path = require("path");
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
let fails = 0;
function A(name, cond) { if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name); } }

console.log("\n1. The SQL record");
const sql = R("sql/2026-12-01-appeal-any-time-v486.sql");
A("the ruling is quoted", /they can appeal at any time\. Game infraction appeals have a 48 hour\n-- deadline\./.test(sql));
A("every patch asserts its anchor matches exactly once", /<> 1 then\s+raise exception 'v4\.86 patch %: the anchor in % does not match exactly once'/.test(sql));
A("the suspension notice says at any time, once", sql.includes("$n$' You may appeal at any time, once, and must state your grounds:$n$"));
A("the extension notice says at any time", sql.includes("$n$' You may appeal at any time (Rule 7.6).'$n$"));
A("the staff refusal no longer cites 48 hours", sql.includes("$n$the member may appeal them at any time (Rule 7.6).$n$"));
A("link_appeal links a suspension of any age, and keeps the window in the fallback only", /no 48-hour window here \*\/\n       and not exists\$n\$/.test(sql) && /link_appeal keeps the window in the fallback only/.test(sql));
A("it ends in self-checks that raise", /do \$chk\$[\s\S]*raise exception 'v4\.86 check: notify_suspension'[\s\S]*end \$chk\$;\s*$/.test(sql));
A("the rehearsal and the migration are recorded", /Result: REHEARSAL OK \(rolled back\)/.test(sql) && /Applied as migration v486_appeal_any_time/.test(sql) && /grant-audit\.sql returned zero rows/.test(sql));
A("no secret, no dash as punctuation", !/https?:\/\/discord|—|–/.test(sql));

console.log("\n2. Rule 2.6");
const C = JSON.parse(R("src/live/part3_content.js").replace(/^CG\.CONTENT = /, "").replace(/;\s*$/, ""));
const rb = C.rulebook; let s26;
rb.chapters.forEach((ch) => ch.sections.forEach((s) => { if (s.id === "2.6") s26 = s; }));
A("the phrase is gone from the whole rulebook", !/tertiary/i.test(JSON.stringify(rb.chapters)));
A("the basic text names the three seats and their figures", /the Owner and the General Manager each count \$0 against the salary cap, and the Assistant General Manager counts a flat \$2,000,000\./.test(s26.paragraphs[2]));
A("the full format likewise", /the General Manager and Assistant General Manager each count a flat \$3,000,000\./.test(s26.full[2]));

console.log("\n3. The changelog");
const e = rb.changelog.find((c) => c.version === "4.86");
A("4.86 has its entry", !!e && /Rule 7\.6/.test(JSON.stringify(e)) && /Rule 2\.6/.test(JSON.stringify(e)));
A("in the house style", !!e && !/[—–]| - /.test(JSON.stringify(e)));

console.log(fails ? "\n" + fails + " FAILED" : "\nall passed");
process.exit(fails ? 1 : 0);
