/* v5.16: Club abandonment is a discipline heading, offered whichever place is picked. Commissioner, 2026-12-06: "add a check
   box under the Headings section for Club Abandonment"; asked how, they chose "Show it for both places". Only a Rule 7.7
   heading makes a ruling one for a league space (a Discord timeout for its whole length); Club abandonment alone does not.
   Run: node tools/abandonment-heading-v516.test.cjs */
const fs = require("fs");
const path = require("path");
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
let fails = 0;
function A(name, cond) { if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name); } }

const sql = R("sql/2026-12-06-abandonment-heading-v516.sql"), reh = R("sql/2026-12-06-abandonment-heading-v516.rehearsal.sql");
const desk = R("src/s2/js/pages/desk.js"), live = R("src/live/part_live.js"), mock = R("tools/ui/mock/index.cjs");

console.log("\n— the database");
A("conduct_reasons() returns league_space, Club abandonment false, before Other", /returns table\(code text, label text, league_space boolean\)/.test(sql) &&
  /\('abandonment',   'Club abandonment',               false\)/.test(sql) && /'vulgar:true,slurs:true,inappropriate:true,spam:true,abandonment:false,other:true'/.test(sql));
A("its old grants are restored after the drop", /grant execute on function public\.conduct_reasons\(\) to public, anon, authenticated, service_role;/.test(sql));
A("one test, conduct_league_space, internal only", /create or replace function public\.conduct_league_space\(p_codes text\[\]\)/.test(sql) &&
  /revoke all on function public\.conduct_league_space\(text\[\]\) from public, anon, authenticated;/.test(sql));
A("_issue_suspension: only a league-space heading places it in the Discord", /v_venue := case when public\.conduct_league_space\(p_codes\) is not null or v_comonly then 'discord' else 'ice' end;/.test(sql));
A("a committee manager acting alone still names a Rule 7.7 heading", /if public\.conduct_league_space\(p_codes\) is null then\n      raise exception 'Pick at least one heading: what was it about the chat/.test(sql));
A("extend_suspension: abandonment alone keeps the venue", /set venue = case when public\.conduct_league_space\(v_codes\) is not null then 'discord' else venue end/.test(sql) &&
  /v_discord := \(public\.conduct_league_space\(v_codes\) is not null or s\.venue = 'discord'\)/.test(sql));
A("correct_suspension_venue: ice keeps abandonment and refuses a Rule 7.7 heading", /only Club abandonment may be kept/.test(sql) && /p_venue = 'discord' and public\.conduct_league_space\(v_codes\) is null/.test(sql));
A("every patch is anchored once and read back", /anchor % matched % times/.test(sql) && /did not read back as patched/.test(sql));
A("the rehearsal carries the record and ends in an uncaught raise", reh.includes(sql.slice(sql.indexOf("-- record body"), sql.lastIndexOf("commit;")).trim().slice(0, 4000)) &&
  /raise exception 'REHEARSAL OK \(rolled back\): %', got;/.test(reh));

console.log("\n— the Staff Desk form");
A("a heading marked league_space false carries no data-lv-space", /r\.league_space === false \? "" : " data-lv-space"/.test(desk));
A("the league-space headings hide on the ice", /\$\$\("\[data-lv-space\]", el\)\.forEach\(function \(l\) \{ l\.hidden = !space; \}\);/.test(desk));
A("a hidden heading is never sent", /b\.checked && !b\.parentNode\.hidden/.test(desk));
A("the ice sends Club abandonment when ticked", /if \(v\.value === "ice"\) return \{ codes: codes\.length \? codes : null \};/.test(desk));
A("a league space still needs a Rule 7.7 heading", /if \(!spaceCodes\(el\)\.length\) \{ err\("Pick at least one heading: conduct in a league space/.test(desk));
A("the caption names Rules 1.5 and 7.7", /Pick every one that applies \(Rules 1\.5 and 7\.7\)/.test(desk));
A("the mock gives the database's shape", /\{ code: "abandonment", label: "Club abandonment", league_space: false \}, \{ code: "other"/.test(mock));
A("the classic site's twin list labels it", /\{ code:"abandonment",   label:"Club abandonment" \}/.test(live));

console.log("\n— the rulebook and changelog");
const C = JSON.parse(R("src/live/part3_content.js").replace(/^CG\.CONTENT = /, "").replace(/;\s*$/, ""));
let r15 = null; C.rulebook.chapters.forEach((c) => c.sections.forEach((s) => { if (s.id === "1.5") r15 = s; }));
A("Rule 1.5 says the heading is recorded wherever the conduct took place", !!r15 && /A sanction for club abandonment is recorded under the heading of club abandonment, wherever the conduct took place; that heading alone does not make the sanction one for conduct in a league space under Rule 7\.7\./.test(r15.paragraphs[3]));
const e = C.rulebook.changelog.find((x) => x.version === "5.16");
A("5.16 has its entry, in the house style", !!e && /Club abandonment/.test(JSON.stringify(e)) && !/[—–]| - /.test(JSON.stringify(e)));
console.log(fails ? "\n" + fails + " FAILED" : "\nall passed");
process.exit(fails ? 1 : 0);
