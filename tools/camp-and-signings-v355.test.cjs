/* v3.55: training camp capped at eight; a signing or a trade that does not fit the active roster lands
   in camp; the book's waiver rule matches the site. The database half was rehearsed in Postgres
   (recorded at the foot of the SQL file); this pins the record, the site and the book. */
const fs = require("fs"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 220))); } };
const sql = R("sql/2026-09-28-camp-and-signings-v355.sql"), sqlF = sql.replace(/\n--\s*/g, " ");
const live = R("src/live/part_live.js"), hub = R("src/live/part6_hub.js");

console.log("\n— the rulings are quoted");
A("Q1", /Waived players should be a free agent immediately instead of the claim period/.test(sqlF));
A("Q2", /Allow a claimed player to be placed on the team's training camp if the team already has a full roster\. Cap the Training camps at 8 players each though/.test(sqlF));
A("trades", /If the active rosters are full, they can go to the training camp and the team management can bring them up to active roster if they choose/.test(sqlF));

console.log("\n— the database");
A("the basic format's camp limit is 8", /replace\(d0, '"camp_max":999', '"camp_max":8'\)/.test(sql));
A("every camp player counts toward it", /select count\(\*\) into n_tc from roster_spots\s+where season_id = NEW\.season_id and team_id = NEW\.team_id and status = ''active'' and squad = ''tc'';/.test(sql));
A("both full is refused in words", /its training camp is full \(% players\)\. Make room on one of them first/.test(sql));
A("depth placement draws only a camp with room", /v3\.55: only a club whose training camp has room/.test(sql));
A("a signing with a full active roster goes to camp", /v_to_camp := true;/.test(sql) && /case when v_to_camp then ''tc'' end/.test(sql) && /so is your training camp/.test(sql));
A("a trade overflows after EVERY move", /perform public\._overflow_to_camp\(t\.season_id, t\.to_team_id, t\.offered_profile_ids\);\s+perform public\._overflow_to_camp\(t\.season_id, t\.from_team_id, t\.requested_profile_ids\);/.test(sql));
A("...the over-full group first, the latest incoming first", /v_grp := case when f > qf then 'F' when d > qd then 'D' when g > qg then 'G' end;/.test(sql) && /order by array_position\(p_incoming, rs\.profile_id\) desc/.test(sql));
A("...as the league's own move, camp limit still applied", /set_config\('app\.role_grant', 'on', true\)/.test(sql) && /set_config\('app\.mgmt_approved', p_team::text, true\)/.test(sql));
A("...and the club is told", /'Traded into training camp: '/.test(sql));
A("...reversals too", /v3\.55: a player going back to a club that has since filled up joins its camp/.test(sql));
A("the overflow helper is not callable from the API", /revoke all on function public\._overflow_to_camp\(uuid, uuid, uuid\[\]\) from public, anon, authenticated;/.test(sql));
A("the rehearsal is recorded", /T4\s+DET sends two forwards to UTA for one: exactly one incoming forward is placed in UTA's camp/.test(sql) && /T6\s+DET sends two forwards to PIT \(camp 10\) for one: the trade is refused/.test(sql));

console.log("\n— the site");
A("the client mirror carries the camp limit (10 since v3.58)", /basic: \{ format:"basic", roster_max:15, quota:\{ F:7, D:5, G:3 \}, lines:null, flex:null, camp_max:10,/.test(live));
A("Sign stays open with a full active roster while camp has room", /var full = activeFull && campN >= \(CG\.CAMP_MAX\|\|10\);/.test(live) && /he would join your training camp \(Rule 2\.1\)/.test(live));
A("the sign dialog says he joins camp", /"He joins your "\+\(toCamp \? "training camp, because your active roster is full, " : "roster "\)/.test(live));
A("no 'league minimum' left in the waive dialog or the roster footer", !/sign them at the league minimum/.test(hub) && !/sign him at the league minimum/.test(hub));
A("...they say the salary travels", /at the "\+CG\.fmtMoney\(p\.salary\)\+" they were already earning/.test(hub) && /at the salary they were already earning, to the end of the season/.test(hub));

console.log("\n— the book");
global.window = {}; global.CG = {}; eval(R("src/live/part3_content.js"));
const rb = CG.CONTENT.rulebook, secs = {};
rb.chapters.forEach((ch) => ch.sections.forEach((s) => { secs[s.id] = s; }));
/* v5.77: the whole binding book (Chapters 0 to 10 and S2; Appendix A is the renderer's shelf and not in rb.chapters) */
const BOOK = rb.chapters.flatMap((ch) => ch.sections.flatMap((s) => s.paragraphs)).join("\n");
const e = rb.changelog.find((c) => c.version === "3.55");
A("changelog records 3.55", !!e);
/* v5.77 (commissioner 2026-12-17, "Delete them"): no club training camps (2.1.1), so the camp of ten is gone from the binding book */
A("2.1: no club training camps, so no camp of ten (v3.58) and no unlimited camp", /no club training camps \(Rules S2\.4 and S2\.5\)/.test(secs["2.1"].paragraphs[0]) && !/up to ten \(10\) training-camp players/.test(BOOK) && !/camp is unlimited/.test(BOOK));
/* v3.72 replaced "joins ... on the active roster where it has room" with a place-for-place rule; the overflow to
   camp and the like-for-like case both survive it (tools/trade-placement-v372.test.cjs pins the rest). */
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
/* v5.77 (commissioner 2026-12-17, "Delete them"): with no club camp a trade places no one in camp; the overflow and like-for-like sentences are gone */
A("2.1: no trade overflows to camp, and the like-for-like sentence is gone", !/a player who would be so placed joins the training camp instead/.test(BOOK) && !/The front office is notified of every player a trade places in the club's camp/.test(BOOK) && !/two full clubs exchanging like for like send nobody to camp/.test(BOOK));
/* v5.00 swap, the staffing flip (commissioner, 2026-10-19: "we will remove the different departments"): league staff, not
   the transactions department, make the move in special circumstances */
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
/* v5.77 (commissioner 2026-12-17, "Delete them"): the roster to camp move league staff made in special circumstances went with the club camps */
A("2.1: no roster to camp move by league staff is left", !/in special circumstances a member of league staff may make that move for a club/.test(BOOK));
/* v5.77 (commissioner 2026-12-17, "Delete them"): no signings (2.2.1), so the signing into camp of the old 2.2.3 is gone */
A("2.2: no signings, so none lands in camp", secs["2.2"].paragraphs[0].includes("The basic format has no free agency and no signings:") && !/the player joins its training camp, which must have room under Rule 2\.1/.test(BOOK));
/* v5.77 (commissioner 2026-12-17, "Delete them"): 2.5.4 offers a waived player in waiver order with a claim (Rule S2.5) in place of no waiver period and no claim */
A("2.5.4: waivers in waiver order with a claim, no longer no waiver period", /^Waiving a player removes the player's cap hit from the club immediately\./.test(secs["2.5"].paragraphs[3]) && secs["2.5"].paragraphs[3].includes("A waived player is offered to the other clubs in waiver order for up to twenty-four (24) hours of waiver clock and may be claimed as Rule S2.5 provides; no club signs a waived player.") && !/There is no waiver period and no claim/.test(BOOK));
/* v5.77 (commissioner 2026-12-17, "Delete them"): 2.5.1 holds a claim and a bid to the cap, in place of a signing */
A("2.5.1: claim, not sign", /complete a trade, claim a waived player or make a bid/.test(secs["2.5"].paragraphs[0]) && !/sign a waived player/.test(secs["2.5"].paragraphs[0]));
A("no em dashes or spaced hyphens in the 3.55 entry", !/—| - /.test(JSON.stringify(e)));

console.log("\n" + (fail ? fail + " of " + n + " FAILED" : "all " + n + " passed"));
process.exit(fail ? 1 : 0);
