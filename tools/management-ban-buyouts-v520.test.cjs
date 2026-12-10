/* v5.20 (commissioner, 2026-12-09): "1. build it. Also all suspensions/bans to be edited on the player tab in the staff
   desk. 2. ... Since the appeal reduced the sentence to one season, and a management ban, announce that. ... Can you make
   sure to read the roles so you can automatically allow him to act as an non-suspended member like signing up for the
   season and whatnot?" Asked, they chose: the management ban bars the club front office; the announcement leaves out "for
   life"; a buy-out ends every suspension (Discord conduct and its timeout included); a buy-out is announced, "but keep it
   silent for this one". Pins the SQL record, the sweep's buy-out read, the Staff Desk tools, the rule text and the entry.
   Run: node tools/management-ban-buyouts-v520.test.cjs */
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let fails = 0;
const A = (name, cond, info) => { if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name + (info ? "  " + String(info).slice(0, 300) : "")); } };

/* ---- the SQL record ---- */
const sql = R("sql/2026-12-09-management-ban-buyouts-v520.sql");
A("management_bans: RLS on and every API grant revoked", /alter table public\.management_bans enable row level security;\s*revoke all on table public\.management_bans from public, anon, authenticated;/.test(sql));
A("suspension_buyouts: RLS on and every API grant revoked", /alter table public\.suspension_buyouts enable row level security;\s*revoke all on table public\.suspension_buyouts from public, anon, authenticated;/.test(sql));
A("one ban in force per member", /create unique index management_bans_one_active on public\.management_bans \(profile_id\) where lifted_at is null;/.test(sql));
A("one purchase row per member and role, ever (a spent role is not collected twice by leaving and rejoining)", /unique \(profile_id, role_id\)/.test(sql) && /on conflict \(profile_id, role_id\) do update set last_seen_at = now\(\)/.test(sql));
A("the repurchase limit carries a shortcut marker", /shortcut: a second purchase of a role the member still wears is invisible/.test(sql));
A("the guard sits on all three tables every seat route writes", (sql.match(/create trigger a_guard_management_ban/g) || []).length === 3 &&
  /before insert or update of owner_profile_id, gm_profile_id, agm_profile_id\s+on public\.teams/.test(sql));
A("...an application is refused only when filed or moved into pending or approved", /elsif new\.status in \('pending', 'approved'\) and \(tg_op = 'INSERT' or new\.status is distinct from old\.status\) then/.test(sql));
A("...in the rule's words, with Rule 7.2", /is banned from club management, so they may not hold or apply for an Owner, General Manager or Assistant General Manager seat \(Rule 7\.2\)\./.test(sql));
const banDoor = sql.slice(sql.indexOf("create or replace function public._ban_from_management"), sql.indexOf("create or replace function public.ban_from_management"));
A("the ban empties the member's seat through the one seat writer", /perform public\._set_team_seat\(r\.id, r\.role, null, 'office'\);/.test(banDoor));
A("...and withdraws pending applications under app.app_decide, with no handler (a refusal stops the ban)", /set_config\('app\.app_decide', 'on', true\)/.test(banDoor) && !/exception when/.test(banDoor));
A("...tells the member, audits, and announces by name only (never the grounds)", /create_notification\(p_profile, 'flag', 'You are banned from club management'/.test(banDoor) &&
  /'management_ban', 'profile'/.test(banDoor) && /'🚫 ' \|\| public\._mention\(p_profile\) \|\| ' is banned from club management \(Rule 7\.2\)\.'\);/.test(banDoor));
A("ban_from_management and lift_management_ban are a commissioner's alone, and never on themselves", (sql.match(/if not public\.is_commissioner\(\) then/g) || []).length >= 3 && (sql.match(/You can''t rule on yourself \(Rule 7\.1\)\./g) || []).length >= 3);
A("the desk's read gives the grounds to the member and league staff only", /'reason', case when auth\.uid\(\) = p_profile or public\.is_staff\(\) or public\.is_commissioner\(\) then b\.reason end/.test(sql));
const edit = sql.slice(sql.indexOf("create or replace function public.edit_suspension"), sql.indexOf("-- ================================================================================================= part 3"));
A("edit_suspension: commissioner only, a suspension in force, in its own mode (no mode argument)", /Only a commissioner changes the length of a suspension \(Rule 7\.2\)\./.test(edit) && /if s\.status <> 'active' or s\.mode = 'warning' then/.test(edit) && !/p_mode/.test(edit));
A("...a reason is required, the member is told the old and new length, the audit keeps both, and nothing is announced",
  /Say why the length is changing/.test(edit) && /'Your suspension has been changed'/.test(edit) && /'was', v_old, 'now', v_len/.test(edit) && !/_league_moves_post/.test(edit));
A("...a date is taken to 11:59:59 PM Eastern on the chosen day", /time '23:59:59'\) at time zone 'America\/New_York'\)/.test(edit));
const buy = sql.slice(sql.indexOf("create or replace function public.sync_suspension_buyouts"), sql.indexOf("-- ================================================= part 3b"));
A("buy-outs: a missing role map raises", /raise exception 'app_config discord_buyout_roles is not set: no buy-out role is known';/.test(buy));
A("...the cheapest covering buy-out is spent first", /order by d\.did, case v_cfg ->> d\.rid when '1' then 1 when '2' then 2 else 3 end/.test(buy));
A("...every suspension in force, any venue, warnings excluded", /x\.status = 'active' and x\.mode <> 'warning'/.test(buy) && !/venue/.test(buy.slice(buy.indexOf("select x.* into s"), buy.indexOf("v_span := "))));
A("...an expulsion only with the any-length role, unbanned past guard_profile_role and recorded in ban_events",
  /if v_cover <> 'any' then/.test(buy) && /set_config\('app\.role_grant', 'on', true\)/.test(buy) && /insert into public\.ban_events \(profile_id, action, reason, actor_id\) values \(v_pid, 'unban', 'Bought out \(Rule 7\.2\)', null\);/.test(buy));
A("...the lift runs under app.buyout, so the overturn and expulsion posts stay out of it", (buy.match(/set_config\('app\.buyout', 'on', true\)/g) || []).length === 2);
A("...posted only where the sanction was announced and its id is not on the quiet list", /l\.ref = 'suspension:' \|\| s\.id\) then\s*if v_quiet then/.test(buy) && /'buyout:' \|\| s\.id, '💳 '/.test(buy));
A("...the member is told whether a management ban stands", /Your ban from club management stands\./.test(buy));
A("...one member failing is returned as an error, never a stop", /exception when others then\s*v_out := jsonb_set\(v_out, '\{errors\}'/.test(buy));
A("the three triggers defer to a buy-out, patched by an anchor found exactly once", (sql.match(/not found exactly once/g) || []).length === 3 && /'\*\*Suspension bought out\*\*: '/.test(sql));
A("grants: the sweep's door is the service role's alone; the desk's four are authenticated", /grant execute on function public\.sync_suspension_buyouts\(jsonb\) to service_role;/.test(sql) &&
  !/sync_suspension_buyouts\(jsonb\) to authenticated/.test(sql) &&
  ["ban_from_management(uuid, text, uuid)", "lift_management_ban(uuid, text)", "management_ban_record(uuid)", "edit_suspension(uuid, integer, timestamptz, integer, text)"].every((f) => sql.includes("grant execute on function public." + f + " to authenticated;")));
A("the buy-out roles are stored by id, never spelled in the public record, and the self-check proves all three", /\('discord_buyout_roles', :'buyout_roles_json'\)/.test(sql) && /they are not spelled in this public record/.test(sql) && /CHK: discord_buyout_roles does not name the three buy-out roles/.test(sql));
A("the commissioner's quiet buy-out is on the quiet list", /\('buyout_quiet', '\["b0ebc961-53e4-4ba6-a9cb-2e695c4eca7c"\]'\)/.test(sql));
const post = sql.slice(sql.indexOf("if not public._league_moves_post('mgmt_ban:' || v_id,"), sql.indexOf("raise exception 'DATA: the announcement was not queued'"));
A("the appeal announcement: both halves, Rules 7.2 and 7.6, and no \"for life\"", /appeal is decided: their suspension for club abandonment is reduced to all of Season 2, and they are banned from club management/.test(post) && /\(Rules 7\.2 and 7\.6\)/.test(post) && !/for life/i.test(post));
A("...posted once, under the ban's own reference, with the automatic one held (app.mgmt_quiet)", /set_config\('app\.mgmt_quiet', 'on', true\);\s*v_id := public\._ban_from_management/.test(sql));
A("the record carries its rehearsal and the self-checks", /Result: REHEARSAL OK: T1 ok; T2 ok; T3 ok; T4 ok/.test(sql) && /do \$chk\$/.test(sql));
A("the permissions audit lists the four desk doors", ["ban_from_management", "edit_suspension", "lift_management_ban", "management_ban_record"].every((n) => R("tools/sql/grant-audit.sql").includes("'" + n + "'")));

/* ---- the sweep ---- */
const sync = R("jobs/discord-sync.js");
const fn = sync.slice(sync.indexOf("async function syncBuyouts("), sync.indexOf("async function syncTimeouts("));
A("syncBuyouts reads only a census that loaded whole", /if \(!memberListOk\) \{ sum\.buyouts = "waiting: the member list did not load on this tick"; return; \}/.test(fn));
A("...reads the role map with a throwing read (sbCfgMany would swallow a failure)", /await sbGet\("app_config\?key=eq\.discord_buyout_roles&select=value"\)/.test(fn) && !/sbCfgMany/.test(fn) && /throw new Error\("app_config discord_buyout_roles is not set/.test(fn));
A("...sends every holder to the database door and reports its errors", /sbPost\("rpc\/sync_suspension_buyouts", \{ p_holders: holders \}, "return=representation"\)/.test(fn) && /for \(const err of r\.errors \|\| \[\]\) sum\.errors\.push\(\{ buyout:/.test(fn));
A("...and the saved run report carries the buy-out pass (a waiting purchase is visible)", /\n\s+buyouts: sum\.buyouts \|\| null,\n/.test(sync));
const iCall = sync.indexOf("await syncBuyouts(memberById, memberListOk, sum)"), iCensus = sync.indexOf("memberListOk = true;"), iBoard = sync.indexOf('sbGet("rpc/discord_timeout_board")');
A("...runs after the census and before the timeout board is read (a bought-out timeout ends the same tick)", iCensus > 0 && iCall > iCensus && iBoard > iCall);

/* ---- the Staff Desk ---- */
const desk = R("src/s2/js/pages/desk.js");
A("the record reads the management ban", /c\.rpc\("management_ban_record", \{ p_profile: pid \}\)/.test(desk) && /appeals: appeals, mgmtBan: mgmtBan \}/.test(desk));
A("Change length: a commissioner's, on any suspension in force, never on their own record", /if \(cm && r\.status === "active" && r\.mode !== "warning" && p\.id !== myId\(\)\) fix = '<button type="button" class="btn sm secondary" data-lv-tool="edit"/.test(desk));
A("...the form asks in the suspension's own terms and requires a reason", /if \(t === "edit" && row\) \{/.test(desk) && /S2\.write\("edit_suspension", x, \{ sections: DSECTIONS \}\)/.test(desk) && /Say why the length is changing: the member is told the reason\./.test(desk));
A("the management ban tools are a commissioner's, with a banner on the record", /if \(cm && p\.id !== myId\(\)\) tools\.push\(R0\.mgmtBan \? \["Lift the management ban", "mgmt-unban"/.test(desk) && /Banned from club management since /.test(desk));
A("...wired to their doors", /S2\.write\("ban_from_management", \{ p_profile: pid, p_reason: x\.why \}/.test(desk) && /S2\.write\("lift_management_ban", \{ p_id: R0\.mgmtBan\.id, p_reason: x\.why \}/.test(desk));
A("...the two Ban rows and two Lift rows are told apart for screen readers", /aria-label="' \+ esc\(t\[0\]\) \+ '"/.test(desk));

/* ---- the rulebook ---- */
const CONTENT = JSON.parse(R("src/live/part3_content.js").replace(/^CG\.CONTENT = /, "").replace(/;\s*$/, ""));
const rules = CONTENT.rulebook.chapters.flatMap((c) => c.sections || []);
const r72 = rules.find((x) => x.id === "7.2"), r76 = rules.find((x) => x.id === "7.6");
const t72 = r72.paragraphs.join("\n");
A("Rule 7.2: the ban from club management is a sanction decided by the vote, and paragraph 1 keeps its pinned text (splice edit 26)", /^A ban from club management is a sanction under this rule and is decided by the vote of paragraph 1 of this rule\./.test(r72.paragraphs[9]) && !/club management/.test(r72.paragraphs[0]));
A("...a commissioner changes a suspension's length in its own terms, and the member is told", /A commissioner may change the length of a suspension on the record, in the suspension's own terms/.test(t72));
A("...the ban's effect: no seat, application or nomination, the seat goes at once, play and sign-ups untouched", /A member banned from club management may not hold an Owner, General Manager or Assistant General Manager seat, and may not apply or be nominated for one/.test(t72) &&
  /It does not by itself suspend the member from play or bar the member from signing up for a season\./.test(t72));
A("...buy-outs: the three roles, one sanction a purchase, what is and is not restored, and the announcement", /The 1 Season Suspension Buy Out covers/.test(t72) && /3\+ Season Suspension\/Ban Buy Out covers any suspension and an expulsion/.test(t72) &&
  /Each purchase buys out one \(1\) sanction it covers/.test(t72) && /A buy-out does not lift a formal warning or a ban from club management\./.test(t72) && /its buy-out is announced there with the member's name, unless a commissioner directs otherwise\./.test(t72));
A("...the league moves channel announces the ban and the decision that imposed it; paragraph 6 keeps its v5.13 wording", /The ban, and the lifting of a ban so announced, are announced in the league moves channel of the league Discord with the member's name/.test(r72.paragraphs[9]) && !/club management/.test(r72.paragraphs[5]));
A("Rule 7.2 has eleven paragraphs", r72.paragraphs.length === 11, r72.paragraphs.length);
A("Rule 7.6: a reduction may replace part of a suspension with a ban from club management", /a reduction may replace part of a suspension with a ban from club management \(Rule 7\.2\)/.test(r76.paragraphs.join("\n")));
A("no dash punctuation in the new text", !/ - |—|–/.test(r72.paragraphs.slice(9).join(" ")));

/* ---- the changelog ---- */
const e = CONTENT.rulebook.changelog.find((x) => x.version === "5.20");
const ej = JSON.stringify(e || {});
A("5.20 has an entry naming the management ban, the length change and buy-outs, with the rules", !!e && /club management/i.test(ej) && /length/i.test(ej) && /buy.out/i.test(ej) && /7\.2/.test(ej), ej);

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
