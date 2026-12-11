/* v5.27 (commissioner, 2026-12-11): "Change The Ottawa Senators to the Utah Mammoth." Then: "Keep their position in the
   draft." and "You can use the Mammoth's logo and Club ID from last year as well." The Mammoth played Season 1, so their own
   teams row (code UTA, crest, colors, the EA club saved in team_private at the Season 2 switch) joins Season 2 and takes
   everything Ottawa held: the front office with its spots, contracts and access settings, the Discord role and room, the
   ten picks and the sixth slot in the draft order, the ownership snapshot row and the GM applications. Done quietly (no
   notice, feed line or post), then Ottawa's emptied row is deleted. Rule S2.9 names the Mammoth in Ottawa's place. S2.9's
   exact words are pinned in tools/season-clubs-rulebook-v511.test.cjs; the map's no-overlap measure for the eight, the
   Mammoth beside Colorado, is in tools/season-clubs-site-v511.test.cjs. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let n = 0, fails = 0;
const A = (name, cond, info) => { n++; if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name + (info !== undefined ? " :: " + JSON.stringify(info).slice(0, 400) : "")); } };

console.log("# the SQL record");
const sql = R("sql/2026-12-11-utah-mammoth-v527.sql");
const body = sql.slice(sql.indexOf("do $uta$"), sql.indexOf("end $uta$;"));
A("the record quotes the three requests", /"Change The Ottawa Senators to the Utah Mammoth\."/.test(sql) && /"Keep their position in the draft\."/.test(sql)
  && /"You can use the Mammoth's logo and Club ID from last year as well\."/.test(sql));
A("both rows are found by code, name and city", /where code = 'OTT' and name = 'Senators' and city = 'Ottawa'/.test(body) && /where code = 'UTA' and name = 'Mammoth' and city = 'Utah'/.test(body));
A("it refuses a season that is not the upcoming Season 2, or eight clubs other than Ottawa's", /is distinct from 'upcoming'/.test(body)
  && /season_club_ids\(s2\)\) <> 8/.test(body) && /Season 2 is not the eight clubs with Ottawa and without the Mammoth/.test(body));
A("it refuses once the draft has begun, or an order without Ottawa sixth of eight, ids and codes agreeing",
  /is distinct from 'setup'/.test(body) && /season_number = 2 and used/.test(body) && /v_slot is distinct from 5/.test(body) && /'codes' ->> v_slot\) is distinct from 'OTT'/.test(body));
A("it refuses picks other than Ottawa's own ten (overall 6, 11, 22, 27, 38, 43, 54, 59, 70, 75)", /array\[6, 11, 22, 27, 38, 43, 54, 59, 70, 75\]/.test(body)
  && /original_team_id <> current_team_id/.test(body));
A("it refuses a Mammoth row with a seat, a Discord role or room, an EA club or no crest, and a saved EA club another club holds",
  /the Mammoth row is not as expected/.test(body) && /logo_url is null/.test(body) && /another club holds the Mammoth''s EA club/.test(body));
A("it refuses an Ottawa roster other than its seated front office, and history other than one open stint each",
  /Ottawa''s roster is not exactly its front office/.test(body) && /one open Season 2 stint per front-office member/.test(body) && /squad_move_history where team_id = ott/.test(body));
A("every table with a foreign key to teams is counted for Ottawa, before and after, from pg_constraint",
  (body.match(/k\.contype = 'f' and k\.confrelid = 'public\.teams'::regclass/g) || []).length === 2 && /continue when r\.tbl = any\(v_handled\)/.test(body));
A("quiet: the management-move flag is on, and no seat goes through _set_team_seat", /set_config\('app\.mgmt_quiet', 'on', true\)/.test(body) && !/_set_team_seat/.test(body));
A("the Mammoth join Season 2 with no division before a seat is filled", body.indexOf("insert into public.team_seasons (season_id, team_id, division) values (s2, uta, null)") > 0
  && body.indexOf("insert into public.team_seasons") < body.indexOf("set owner_profile_id = v_owner"));
A("the Discord role and room move, off Ottawa first (a role id is unique)", body.indexOf("set discord_role_id = null, discord_channel_id = null where id = ott") > 0
  && body.indexOf("set discord_role_id = null, discord_channel_id = null where id = ott") < body.indexOf("set discord_role_id = v_role, discord_channel_id = v_room where id = uta"));
A("the front office is seated straight onto the Mammoth, and the access settings put back after the Owner-change reset",
  /set owner_profile_id = v_owner, gm_profile_id = v_gm, agm_profile_id = v_agm where id = uta/.test(body)
  && body.indexOf("insert into public.team_mgmt_policy") > body.indexOf("set owner_profile_id = v_owner"));
A("one stint each on the Mammoth, from the day each was assigned (the trigger's new stint deleted, the first reopened)",
  /delete from public\.roster_tenures\s+where season_id = s2 and team_id = uta and left_at is null and joined_how = 'moved from another club'/.test(body)
  && /update public\.roster_tenures set team_id = uta, left_at = null, left_how = null/.test(body));
A("the picks move, original and current club alike, and the slot in order_meta, ids and codes", /original_team_id = case when original_team_id = ott then uta/.test(body)
  && /current_team_id  = case when current_team_id  = ott then uta/.test(body) && /array\['order', v_slot::text\], to_jsonb\(uta::text\)/.test(body) && /array\['codes', v_slot::text\], '"UTA"'::jsonb/.test(body));
A("the GM applications move with app_decide on (guard_mgmt_app would put them back), then off", /set_config\('app\.app_decide', 'on', true\);\s+update public\.management_applications set team_id = uta where team_id = ott;\s+perform set_config\('app\.app_decide', '', true\)/.test(body));
A("the ownership snapshot row moves, exactly one", /update public\.season_owner_baseline set team_id = uta where season_id = s2 and team_id = ott/.test(body));
A("the Season 1 EA club comes back from team_private, which is then deleted", /set ea_club_id = p\.ea_club_id, ea_club_name = p\.ea_club_name\s+from public\.team_private p/.test(body)
  && /delete from public\.team_private where team_id = uta/.test(body));
A("an audit row keeps Ottawa's row, then the row is deleted, exactly one", /log_admin_action\('club_replaced', 'team', uta::text/.test(body) && /'ottawa_row', \(select to_jsonb\(t\)/.test(body)
  && /delete from public\.teams where id = ott;\s+get diagnostics n = row_count;\s+if n <> 1/.test(body));
A("self-checks: spots unchanged (number, position, salary, squad, origin, status), contracts, stints, picks, order, snapshot, settings, applications",
  /a front-office roster spot changed on the way/.test(body) && /the management contracts are not on the Mammoth/.test(body) && /from the day they were assigned/.test(body)
  && /do not hold Ottawa''s ten Season 2 picks/.test(body) && /its codes and ids disagree/.test(body) && /v_apps_uta \+ v_apps/.test(body));
A("self-checks: nothing told and nothing queued for Discord by this transaction", /xmin::text = tx/.test(body) && /from public\.discord_dms where/.test(body)
  && /from net\.http_request_queue where id > q0\) <> 0/.test(body));
A("nothing is posted from the record (no webhook, no notify, no announce)", !/discord_http_post|_league_moves_post|_announce_once|notify_|club_notify|net\.http_(post|get)/.test(body));
A("no handler in the block (a caught error would let a rehearsal commit)", !/exception\s+when/i.test(body));
A("the rehearsal result is recorded", /Result: REHEARSAL OK: clubs BOS,CHI,COL,FLA,NYI,SEA,STL,UTA; draft order NYI,CHI,COL,SEA,BOS,UTA,FLA,STL; Mammoth picks\n-- 6,11,22,27,38,43,54,59,70,75; spots 2, stints 2/.test(sql));
A("no Discord id or member name in the record", !/\b\d{17,20}\b/.test(sql));
A("the record says it was applied and the grant audit returned zero rows", /Applied as migration v527_utah_mammoth \(2026-12-11, 17:13 UTC\); tools\/sql\/grant-audit\.sql returned zero rows\./.test(sql));

console.log("\n# the Season 2 home map");
const today = R("src/s2/js/pages/today.js");
const lit = (name) => { const m = new RegExp("var " + name + " = (\\{[\\s\\S]*?\\});").exec(today); return m ? vm.runInNewContext("(" + m[1] + ")") : null; };
const CITY = lit("CITY"), NUDGE = lit("NUDGE");
A("Utah keeps its Season 1 city and crest place, and Colorado its own", JSON.stringify(CITY.UTA) === "[40.768,-111.901]" && JSON.stringify(NUDGE.UTA) === "[45,95]" && JSON.stringify(NUDGE.COL) === "[0,-90]");

console.log("\n# Rule S2.9, as members read it");
const ctx = { CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const RENDER = R("src/live/part5b_public2.js").match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/g) || [];
A("the renderer is found once", RENDER.length === 1);
vm.runInContext(RENDER[0], ctx);
const rb = ctx.CG.CONTENT.rulebook;
const s29 = (ctx.CG.rulebookForFormat(rb, "basic").chapters.flatMap((c) => c.sections).find((s) => s.id === "S2.9") || { paragraphs: [] }).paragraphs.join(" ");
A("S2.9 names the Utah Mammoth among the eight, last", /Season 2 is played by eight \(8\) clubs: [^.]*the St\. Louis Blues and the Utah Mammoth\./.test(s29), s29);
A("...and no longer names Ottawa", !/Ottawa|Senators/.test(s29), s29);
const s2book = R("src/s2/js/rulebook.js");
A("the Season 2 site's book says the same", s2book.includes("the St. Louis Blues and the Utah Mammoth.") && !s2book.includes("the Ottawa Senators, the Seattle Kraken"));

console.log("\n# the changelog");
const e = rb.changelog.find((x) => x.version === "5.27");
const ej = JSON.stringify(e || {});
A("5.27 has an entry naming the Mammoth, Ottawa, the draft place and Rule S2.9", !!e && /Utah Mammoth/.test(ej) && /Ottawa/.test(ej) && /draft/.test(ej) && /S2\.9/.test(ej), ej);
A("...in the house register (no dashes, no gendered pronouns, no ids)", !/[—–]| - /.test(ej) && !/\b(he|him|his|she|her)\b/i.test(ej) && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(ej) && !/\d{6,}/.test(ej));

console.log(fails ? "\n" + fails + " FAILED" : "\nall " + n + " passed");
process.exit(fails ? 1 : 0);
