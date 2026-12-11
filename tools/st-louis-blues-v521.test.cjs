/* v5.21 (commissioner, 2026-12-10): "add the St Louis Blues to the league." The Blues are a new club (they never played
   in Season 1), added the way the league's own door adds one (office_found_owner_club): the teams row from
   public.nhl_franchises, Season 2 membership with no division, and an empty ownership snapshot row, with every seat empty so
   nothing posts. Rule S2.9 names eight clubs, and the Season 2 home map has a pin for St. Louis. S2.9's exact words are
   pinned in tools/season-clubs-rulebook-v511.test.cjs; the map's no-overlap measure for the eight is in
   tools/season-clubs-site-v511.test.cjs. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let n = 0, fails = 0;
const A = (name, cond, info) => { n++; if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name + (info !== undefined ? " :: " + JSON.stringify(info).slice(0, 400) : "")); } };

console.log("# the SQL record");
const sql = R("sql/2026-12-10-st-louis-blues-v521.sql");
const body = sql.slice(sql.indexOf("do $stl$"));
A("the record quotes the commissioner's request", /"add the St Louis Blues to the league\."/.test(sql));
A("the club comes from the franchise list, checked as St. Louis Blues", /select \* into v_f from public\.nhl_franchises where code = 'STL'/.test(body) && /v_f\.club_name <> 'Blues' or v_f\.city <> 'St\. Louis'/.test(body));
A("it refuses a second STL or Blues row, a season that is not the upcoming Season 2, and a count other than seven", /upper\(code\) = 'STL' or name = v_f\.club_name/.test(body) && /<> 'upcoming'/.test(body) && /season_club_ids\(s2\)\) <> 7/.test(body));
A("it refuses once Season 2 has draft picks (the board would need the Blues)", /from public\.draft_picks where season_number = 2/.test(body));
A("the row: franchise code, name, city and color, Blues gold second, no division, founded in Season 2, every seat empty",
  /insert into public\.teams \(code, name, city, division, color, color2, founded_season, league_id\)\s+values \(v_f\.code, v_f\.club_name, v_f\.city, null, v_f\.color, '#fcb514', 2, v_league\)/.test(body) && !/owner_profile_id,|gm_profile_id,/.test(body.slice(body.indexOf("insert into public.teams"), body.indexOf("returning id into v_team"))));
A("Season 2 membership with no division, and the empty ownership snapshot row", /insert into public\.team_seasons \(season_id, team_id, division\) values \(s2, v_team, null\)/.test(body) && /insert into public\.season_owner_baseline \(season_id, team_id, owner_profile_id\) values \(s2, v_team, null\)/.test(body));
A("an audit row names the club", /log_admin_action\('club_added', 'team', v_team::text/.test(body));
A("self-checks: eight clubs with the Blues, one season and no division, seats empty, the snapshot row, no queued management move",
  /season_club_ids\(s2\)\) <> 8/.test(body) && /a Blues seat is filled/.test(body) && /ownership snapshot has no Blues row/.test(body) && /from public\.mgmt_move_pending where team_id = v_team/.test(body));
A("nothing is posted from the record (no webhook, no notify, no announce)", !/discord_http_post|_league_moves_post|_announce_once|notify_|club_notify|net\.http/.test(body));
A("the rehearsal result is recorded", /Result: REHEARSAL OK: T1 row STL\/Blues\/St\. Louis/.test(sql));

console.log("\n# the Season 2 home map");
const today = R("src/s2/js/pages/today.js");
const lit = (name) => { const m = new RegExp("var " + name + " = (\\{[\\s\\S]*?\\});").exec(today); return m ? vm.runInNewContext("(" + m[1] + ")") : null; };
const CITY = lit("CITY"), NUDGE = lit("NUDGE");
A("St. Louis has its arena's place and a crest below it", JSON.stringify(CITY.STL) === "[38.627,-90.203]" && JSON.stringify(NUDGE.STL) === "[0,95]");
A("the Season 1 pins are untouched", JSON.stringify(NUDGE.DAL) === "[0,-100]" && JSON.stringify(NUDGE.BOS) === "[0,-105]" && JSON.stringify(NUDGE.SEA) === "[-60,95]");

console.log("\n# Rule S2.9, as members read it");
const ctx = { CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const RENDER = R("src/live/part5b_public2.js").match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/g) || [];
A("the renderer is found once", RENDER.length === 1);
vm.runInContext(RENDER[0], ctx);
const rb = ctx.CG.CONTENT.rulebook;
const book = ctx.CG.rulebookForFormat(rb, "basic");
const s29 = (book.chapters.flatMap((c) => c.sections).find((s) => s.id === "S2.9") || { paragraphs: [] }).paragraphs.join(" ");
/* v5.27 (commissioner, 2026-12-11: "Change The Ottawa Senators to the Utah Mammoth."): the Mammoth now close the list, after the Kraken and the Blues */
A("S2.9 names eight clubs, the Kraken and the Blues, then the Mammoth last (v5.27)", /Season 2 is played by eight \(8\) clubs: [^.]*the Seattle Kraken, the St\. Louis Blues and the Utah Mammoth\./.test(s29) && !/Ottawa/.test(s29), s29);
A("...ranks the eight in one table", /the eight \(8\) clubs are ranked in a single table/.test(s29));
A("...and the seven-club count is gone", !/seven \(7\) clubs/.test(s29));
const s2book = R("src/s2/js/rulebook.js");
A("the Season 2 site's book says the same", s2book.includes("the Seattle Kraken, the St. Louis Blues and the Utah Mammoth.") && !/Season 2 is played by seven \(7\) clubs/.test(s2book));
A("the built page carries it when present", !fs.existsSync(path.join(ROOT, "index.html")) || R("index.html").includes("the Seattle Kraken, the St. Louis Blues and the Utah Mammoth."));

console.log("\n# the changelog");
const e = rb.changelog.find((x) => x.version === "5.21");
const ej = JSON.stringify(e || {});
A("5.21 has an entry naming the Blues, eight clubs and Rule S2.9", !!e && /St\. Louis Blues/.test(ej) && /S2\.9/.test(ej) && /eight clubs/.test(ej), ej);
A("...in the house register (no dashes, no gendered pronouns, no ids)", !/[—–]| - /.test(ej) && !/\b(he|him|his|she|her)\b/i.test(ej) && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(ej));

console.log(fails ? "\n" + fails + " FAILED" : "\nall " + n + " passed");
process.exit(fails ? 1 : 0);
