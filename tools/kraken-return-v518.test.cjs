/* v5.18 (commissioner, 2026-12-08): "Bring back the Kraken team, logo, discord channel and role for season 2. New ownership
   goes to Zurion, supported by Saqoy at the General Manager Position." Asked, they chose the usual notices and to relink
   the Kraken's Season 1 EA club. The S2.9 text itself is pinned word for word in tools/season-clubs-rulebook-v511.test.cjs;
   this file pins the record, the rendered rule and the changelog entry.
   Run: node tools/kraken-return-v518.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fails = 0;
function A(name, cond, got) { if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } }
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

console.log("# the database record");
const sql = R("sql/2026-12-08-kraken-return-v518.sql");
const p1 = sql.slice(sql.indexOf("do $p1$"), sql.indexOf("end $p1$;"));
const p2 = sql.slice(sql.indexOf("do $p2$"), sql.indexOf("end $p2$;"));
A("two parts, in order", p1.length > 0 && p2.length > 0 && sql.indexOf("do $p1$") < sql.indexOf("do $p2$"));
A("part 1 adds the Kraken to the season with no division", /insert into public\.team_seasons \(season_id, team_id, division\) values \(s2, sea, null\)/.test(p1));
A("part 1 relinks the saved EA club, then keeps it in one place", /from public\.team_private p where p\.team_id = t\.id and t\.id = sea/.test(p1) && /delete from public\.team_private where team_id = sea/.test(p1) && p1.indexOf("update public.teams t set ea_club_id") < p1.indexOf("delete from public.team_private"));
A("part 1 refuses an EA club another club holds, and checks for seven clubs", /another club holds the Kraken''s EA club/.test(p1) && /<> 7/.test(p1));
A("part 2 waits for the Discord role and room", /discord_role_id is null or discord_channel_id is null/.test(p2) && /wait for the discord-sync sweep/.test(p2));
A("part 2 seats the Owner and GM through the office door", /_set_team_seat\(sea, 'owner', v_owner, 'office'\)/.test(p2) && /_set_team_seat\(sea, 'gm', v_gm, 'office'\)/.test(p2));
A("the usual notices: nothing switches them off", !/mgmt_quiet/.test(p1 + p2) && !/delete from public\.(notifications|transactions)/.test(sql));
A("part 2 checks both are signed up and hold no other seat", /both must be signed up for Season 2/.test(p2) && /already holds a seat/.test(p2));

console.log("\n# the rule, as members read it");
const ctx = { CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const RENDER = R("src/live/part5b_public2.js").match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/g) || [];
A("the renderer is found once", RENDER.length === 1);
vm.runInContext(RENDER[0], ctx);
const rb = ctx.CG.CONTENT.rulebook;
const book = ctx.CG.rulebookForFormat(rb, "basic");
const s29 = (book.chapters.flatMap((c) => c.sections).find((s) => s.id === "S2.9") || { paragraphs: [] }).paragraphs.join(" ");
/* v5.21: the St. Louis Blues joined after the Kraken (2026-12-10), so S2.9 names eight clubs; the count and the words are
   pinned in tools/season-clubs-rulebook-v511.test.cjs and tools/st-louis-blues-v521.test.cjs, and this file keeps the Kraken */
A("S2.9 names the Seattle Kraken among Season 2's clubs", /Season 2 is played by [a-z]+ \(\d+\) clubs: [^.]*the Seattle Kraken/.test(s29), s29);
A("...and ranks the clubs in one table", /the [a-z]+ \(\d+\) clubs are ranked in a single table/.test(s29));
A("the stale counts are gone from S2.9", !/six \(6\) clubs/.test(s29) && !/seven \(7\) clubs/.test(s29));
A("the Season 2 site's copy says the same", /clubs: [^"]*the Seattle Kraken/.test(R("src/s2/js/rulebook.js")) && !/Season 2 is played by (six \(6\)|seven \(7\)) clubs/.test(R("src/s2/js/rulebook.js")));

console.log("\n# the changelog");
const e = rb.changelog.find((x) => x.version === "5.18");
const ej = JSON.stringify(e || {});
A("5.18 has an entry naming the Kraken and Rule S2.9", !!e && /Kraken/.test(ej) && /S2\.9/.test(ej), ej);
A("...in the house register (no dashes, no gendered pronouns, no ids)", !/[—–]| - /.test(ej) && !/\b(he|him|his|she|her)\b/i.test(ej) && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(ej));

console.log(fails ? "\n" + fails + " FAILED" : "\nall passed");
process.exit(fails ? 1 : 0);
