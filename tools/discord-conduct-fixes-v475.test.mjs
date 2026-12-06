// v4.75 (2026-12-01): the nine defects a read-only review of v4.74 confirmed (#1 #5 #6 #7 #9 #11 #14 #20 #28). Commissioner,
// asked whether to send the fixes: "Yes, send fixes". Run: node tools/discord-conduct-fixes-v475.test.mjs
//
// Drives the sweep's real timeout pass (jobs/discord-sync.js syncTimeouts) and dApi with the network stubbed, so nothing
// reaches Supabase or Discord: the ledger keyed by member then account (#6), written before each call with a checked
// write (#5), a refusal recorded and backed off (#9), a moderator's earlier timeout put back (#20). The database half
// (#1 #7 #11 #14 #28) was rehearsed on production and rolled back; this pins the record, the rehearsal and its result,
// then the Staff Desk form, the rulebook, the changelog (found by version) and the grant audit's client list.
process.env.SUPABASE_URL ||= "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "k";
process.env.DISCORD_BOT_TOKEN ||= "t";
process.env.DISCORD_GUILD_ID ||= "guild1";

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

/* fileURLToPath, not .pathname: .pathname keeps %20 and the repo path has a space (ENOENT, 2026-12-02). */
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const DAY = 864e5;

/* ---------------- the stubbed network ---------------- */
let calls = [], patchStatus = 200, patchBody = "{}", saveStatus = 204, patchThrows = false;
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url), m = (opts.method || "GET").toUpperCase();
  if (u.includes("discord.com/api") && m === "PATCH" && /\/members\//.test(u)) {
    const did = u.split("/members/")[1], b = JSON.parse(opts.body);
    calls.push({ kind: "patch", did, until: b.communication_disabled_until });
    if (patchThrows) throw new TypeError("network down");
    return new Response(patchBody, { status: patchStatus, headers: { "content-type": "application/json" } });
  }
  if (u.includes("/rest/v1/app_config") && m === "POST") {
    calls.push({ kind: "save", value: JSON.parse(JSON.parse(opts.body).value) });
    return new Response(saveStatus === 204 ? null : "boom", { status: saveStatus });
  }
  if (u.includes("/rest/v1/")) return new Response("[]", { status: 200 });
  return new Response("{}", { status: 200 });
};
const { _internals: I } = await import(new URL("../jobs/discord-sync.js", import.meta.url).pathname);

const mem = (did, cur) => ({ user: { id: did }, roles: [], communication_disabled_until: cur ? new Date(cur).toISOString() : null });
async function run({ board, ledger, members, links, listOk = true }) {
  calls = [];
  const L = ledger.v === 2 ? ledger : I.readTimeoutLedger(JSON.stringify(ledger), links);
  const sum = { errors: [] };
  await I.syncTimeouts({ links, memberById: new Map(members), memberListOk: listOk, timeoutUntil: board, timeoutLedger: L }, sum);
  return { L, sum, patches: calls.filter((c) => c.kind === "patch"), saves: calls.filter((c) => c.kind === "save"), calls: calls.slice() };
}
const near = (iso, t) => !!iso && Math.abs(Date.parse(iso) - t) < 5000;
const linkA = [{ profile_id: "p1", discord_id: "dA" }], linkB = [{ profile_id: "p1", discord_id: "dB" }];

console.log("\n1. dApi keeps Discord's status and error code on what it throws (#9)");
{
  patchStatus = 403; patchBody = JSON.stringify({ message: "Missing Permissions", code: 50013 });
  let err = null;
  try { await I.dApi("PATCH", "/guilds/guild1/members/dX", { communication_disabled_until: null }); } catch (e) { err = e; }
  A("a 403 throws with status 403, code 50013, and the old message", err && err.status === 403 && err.code === 50013 && /PATCH \/guilds\/guild1\/members\/dX -> 403/.test(err.message), err && err.message);
  patchStatus = 200; patchBody = "{}";
}

console.log("\n2. The ledger follows the member, not one account (#6)");
{
  const until = new Date(Date.now() + 25 * DAY).toISOString();
  const L = I.readTimeoutLedger(JSON.stringify({ dA: until, dZ: until }), linkA);
  A("a v4.74 ledger is read into the member's accounts; an account nobody is linked to goes under ?",
    L.v === 2 && L.byProfile.p1.dA.until === until && L.byProfile.p1.dA.prior === null && L.byProfile["?"].dZ.until === until, JSON.stringify(L));
  A("a v2 ledger reads back as it is", JSON.stringify(I.readTimeoutLedger(JSON.stringify(L), [])) === JSON.stringify(L));
  // the member switched from dA to dB while suspended: both stay muted
  let r = await run({ board: new Map([["p1", I.TIMEOUT_OPEN]]), ledger: { v: 2, byProfile: { p1: { dA: { until, prior: null } } } },
    members: [["dA", mem("dA", Date.parse(until))], ["dB", mem("dB", 0)]], links: linkB });
  A("after a switch, the new account is timed out and the old one stays on the books", r.patches.length === 1 && r.patches[0].did === "dB" && !!r.L.byProfile.p1.dA && !!r.L.byProfile.p1.dB, JSON.stringify(r.patches));
  const old = Date.now() + 20 * DAY;
  r = await run({ board: new Map([["p1", I.TIMEOUT_OPEN]]), ledger: { v: 2, byProfile: { p1: { dA: { until: new Date(old).toISOString(), prior: null } } } },
    members: [["dA", mem("dA", old)]], links: linkB });
  A("...and the old account is renewed while the suspension runs", r.patches.length === 1 && r.patches[0].did === "dA" && near(r.patches[0].until, Date.now() + I.TIMEOUT_MAX_MS));
  const mine = Date.now() + 10 * DAY, iso = new Date(mine).toISOString();
  r = await run({ board: new Map(), ledger: { v: 2, byProfile: { p1: { dA: { until: iso, prior: null }, dB: { until: iso, prior: null } } } },
    members: [["dA", mem("dA", mine)], ["dB", mem("dB", mine)]], links: linkB });
  A("lifted: both accounts are cleared and the member leaves the ledger", r.patches.length === 2 && r.patches.every((p) => p.until === null) && !r.L.byProfile.p1 && r.sum.timeoutCleared === 2, JSON.stringify(r.patches));
}

console.log("\n3. Written before the call, with a checked write (#5)");
{
  let r = await run({ board: new Map([["p1", I.TIMEOUT_OPEN]]), ledger: {}, members: [["dA", mem("dA", 0)]], links: linkA });
  A("the ledger save comes BEFORE the timeout call, and holds the timeout it is about to set",
    r.calls[0].kind === "save" && r.calls[1].kind === "patch" && r.calls[0].value.byProfile.p1.dA.until === r.patches[0].until, JSON.stringify(r.calls.map((c) => c.kind)));
  saveStatus = 503;
  r = await run({ board: new Map([["p1", I.TIMEOUT_OPEN]]), ledger: {}, members: [["dA", mem("dA", 0)]], links: linkA });
  A("a refused save sends no timeout, says so in the run's errors, and keeps no unrecorded entry",
    r.patches.length === 0 && r.sum.errors.some((e) => e.timeoutsLedger && /503/.test(e.timeoutsLedger)) && !(r.L.byProfile.p1 && r.L.byProfile.p1.dA), JSON.stringify(r.sum.errors));
  saveStatus = 204;
  patchThrows = true;
  r = await run({ board: new Map([["p1", I.TIMEOUT_OPEN]]), ledger: {}, members: [["dA", mem("dA", 0)]], links: linkA });
  A("a call whose answer is lost is said, and its entry stands (it may have landed)", r.sum.errors.some((e) => e.timeout === "dA") && !!r.L.byProfile.p1.dA.until);
  patchThrows = false;
  const iso = r.L.byProfile.p1.dA.until;
  r = await run({ board: new Map(), ledger: r.L, members: [["dA", mem("dA", Date.parse(iso))]], links: linkA });
  A("...so when the suspension ends that timeout is still cleared", r.patches.length === 1 && r.patches[0].until === null);
}

console.log("\n4. A refusal is recorded, backed off and said once; nothing else in the run stops (#9)");
{
  patchStatus = 403; patchBody = JSON.stringify({ message: "Missing Permissions", code: 50013 });
  let r = await run({ board: new Map([["p1", I.TIMEOUT_OPEN]]), ledger: {}, members: [["dA", mem("dA", 0)]], links: linkA });
  const e = r.L.byProfile.p1 && r.L.byProfile.p1.dA;
  A("the refusal is recorded with Discord's status and code, and no timeout is claimed", e && e.refused && e.refused.status === 403 && e.refused.code === 50013 && !e.until, JSON.stringify(e));
  A("...said once in the run's errors and listed as refused", r.sum.errors.filter((x) => x.timeoutRefused === "dA").length === 1 && r.sum.timeoutRefused.length === 1);
  let r2 = await run({ board: new Map([["p1", I.TIMEOUT_OPEN]]), ledger: r.L, members: [["dA", mem("dA", 0)]], links: linkA });
  A("the next tick asks nothing, adds no error, and still lists it", r2.patches.length === 0 && r2.sum.errors.length === 0 && r2.sum.timeoutRefused.length === 1);
  r.L.byProfile.p1.dA.refused.at = new Date(Date.now() - I.TIMEOUT_REFUSAL_RETRY_MS - 1000).toISOString();
  r2 = await run({ board: new Map([["p1", I.TIMEOUT_OPEN]]), ledger: r.L, members: [["dA", mem("dA", 0)]], links: linkA });
  A("after the back-off it is asked again, and a second refusal is not said again", r2.patches.length === 1 && r2.sum.errors.length === 0, JSON.stringify(r2.sum.errors));
  A("...and that second refusal starts the back-off again", Date.now() - Date.parse(r2.L.byProfile.p1.dA.refused.at) < 60e3);
  patchStatus = 200; patchBody = "{}";
  r2.L.byProfile.p1.dA.refused.at = new Date(Date.now() - I.TIMEOUT_REFUSAL_RETRY_MS - 1000).toISOString();
  r2 = await run({ board: new Map([["p1", I.TIMEOUT_OPEN]]), ledger: r2.L, members: [["dA", mem("dA", 0)]], links: linkA });
  A("once Discord accepts it, the refusal is gone from the record", r2.patches.length === 1 && !r2.L.byProfile.p1.dA.refused && !!r2.L.byProfile.p1.dA.until);
  const sync = R("jobs/discord-sync.js"), body = sync.slice(sync.indexOf("async function syncLinkedMembers"), sync.indexOf("async function syncUnlinkedMembers"));
  A("the member pass no longer times anyone out, so a refusal cannot skip a member's name, avatar or roles", !/communication_disabled_until/.test(body));
  A("the sweep runs the timeout pass on its own, before the member passes, and says if it throws",
    /try \{ await syncTimeouts\(ctx, sum\); \}\n  catch \(e\) \{ sum\.errors\.push\(\{ timeoutPass: /.test(sync) && sync.indexOf("await syncTimeouts(ctx, sum)") < sync.indexOf("await syncLinkedMembers(ctx, sum, outOfTime)"));
}

console.log("\n5. A moderator's timeout already on the account is put back at the end (#20)");
{
  const mod = Date.now() + 5 * DAY;
  let r = await run({ board: new Map([["p1", I.TIMEOUT_OPEN]]), ledger: {}, members: [["dA", mem("dA", mod)]], links: linkA });
  A("the league's longer timeout goes on, and the moderator's is remembered", r.patches.length === 1 && Date.parse(r.L.byProfile.p1.dA.prior) === mod, JSON.stringify(r.L));
  const ours = Date.parse(r.patches[0].until);
  r = await run({ board: new Map(), ledger: r.L, members: [["dA", mem("dA", ours)]], links: linkA });
  A("served: the moderator's timeout is put back, not cleared", r.patches.length === 1 && Date.parse(r.patches[0].until) === mod && r.sum.timeoutRestored === 1, JSON.stringify(r.patches));
  r = await run({ board: new Map(), ledger: { v: 2, byProfile: { p1: { dA: { until: new Date(ours).toISOString(), prior: new Date(Date.now() - DAY).toISOString() } } } },
    members: [["dA", mem("dA", ours)]], links: linkA });
  A("...one that has run out meanwhile is not put back", r.patches.length === 1 && r.patches[0].until === null);
  const later = Date.now() + 9 * DAY;
  r = await run({ board: new Map([["p1", I.TIMEOUT_OPEN]]), ledger: { v: 2, byProfile: { p1: { dA: { until: new Date(later).toISOString(), prior: new Date(mod).toISOString() } } } },
    members: [["dA", mem("dA", later)]], links: linkA });
  A("a renewal keeps the moderator's timeout it found the first time", r.patches.length === 1 && Date.parse(r.L.byProfile.p1.dA.prior) === mod);
}

console.log("\n6. An account out of the server keeps its entry (#6)");
{
  const mine = Date.now() + 10 * DAY, iso = new Date(mine).toISOString();
  patchStatus = 404;
  let r = await run({ board: new Map(), ledger: { v: 2, byProfile: { p1: { dA: { until: iso, prior: null } } } }, members: [["dA", mem("dA", mine)]], links: linkA });
  A("a clear answered 404 (left just now) keeps the entry for their return", r.patches.length === 1 && !!r.L.byProfile.p1.dA && !r.sum.timeoutCleared);
  patchStatus = 200;
  r = await run({ board: new Map(), ledger: { v: 2, byProfile: { p1: { dA: { until: iso, prior: null } } } }, members: [], links: linkA });
  A("an account not in the listing is not asked and keeps its entry", r.patches.length === 0 && !!r.L.byProfile.p1.dA);
}

/* ---------------- the SQL record and its rehearsal ---------------- */
console.log("\n7. The SQL record and its rehearsal");
const rec = R("sql/2026-12-01-discord-conduct-fixes-v475.sql"), reh = R("sql/2026-12-01-discord-conduct-fixes-v475.rehearsal.sql");
A("the record quotes the commissioner and names the nine findings", rec.includes('"Yes, send fixes"') && ["#1", "#5", "#6", "#7", "#9", "#11", "#14", "#20", "#28"].every((x) => rec.includes(x)));
A("#1: the guard judges an UPDATE as a filing only when the row returns to pending or its applicant or nominee changes",
  rec.includes("if tg_op = 'UPDATE' and not (v->>'status' = 'pending'") && rec.includes("is distinct from coalesce(v_old->>'nominee_id', v_old->>'profile_id'))) then"));
A("#1: BEFORE UPDATE on the four application tables, named to sort after guard_*_decision",
  ["owner_applications", "staff_applications", "committee_applications"].every((t) => rec.includes("create trigger zy_guard_discord_suspension before update of status, profile_id on public." + t + "\n"))
  && rec.includes("create trigger zy_guard_discord_suspension before update of status, nominee_id on public.management_applications\n")
  && ["guard_owner_app_decision", "guard_staff_app_decision", "guard_mgmt_app_decision"].every((t) => t < "zy_guard_discord_suspension") && "zy_guard_discord_suspension" < "zz_stamp_staff_app_filed_at");
A("#1: an edit is told so: 'change your sign-up' and 'change your application'", rec.includes("case when v_edit then 'change your sign-up' else 'sign up' end") && rec.includes("case when v_edit then 'change your application' else 'apply for any position' end"));
A("#28: a ban is refused on every table, in Rule 7.2's words", rec.includes("v_ban := public.is_banned(v_who);") && rec.includes("'A member banned from the league cannot register (Rule 7.2).'")
  && rec.includes("'A member banned from the league cannot apply for any position (Rule 7.2).'") && rec.includes("is banned from the league, so they cannot be named to a club''s front office (Rule 7.2)."));
A("#14: only a commissioner or a trusted door moves a sign-up's season or member, out loud, before the staff early return",
  rec.includes("if tg_op = 'UPDATE' and (new.season_id is distinct from old.season_id or new.profile_id is distinct from old.profile_id)\n     and not (public.trusted_writer() or public.is_commissioner()) then")
  && rec.indexOf("Only a commissioner may move a sign-up") < rec.lastIndexOf("  if public.trusted_writer() or public.is_commissioner() or public.is_staff() then return new; end if;$n$"));
A("#7: extend_suspension takes headings (DROP + CREATE, grants re-applied) and makes the suspension Discord conduct",
  rec.includes("drop function public.extend_suspension(uuid, integer, integer, text);") && rec.includes("p_reason text default null, p_codes text[] default null)")
  && rec.includes("update public.suspensions set venue = 'discord',") && rec.includes("grant execute on function public.extend_suspension(uuid, integer, integer, text, text[]) to authenticated, service_role;"));
A("#7: an approved extension request passes its headings", rec.includes("perform public.extend_suspension(v_req.extends_id, v_req.games, v_req.days, v_req.reason, v_req.reason_codes);"));
A("#7: correct_suspension_venue is a commissioner's, audited with the undo, and tells nobody",
  rec.includes("if not public.is_commissioner() then\n    raise exception 'Only a commissioner corrects") && rec.includes("'undo', jsonb_build_object('rpc', 'correct_suspension_venue'")
  && !/create_notification|discord_dms|notify_/.test(rec.slice(rec.indexOf("create or replace function public.correct_suspension_venue"), rec.indexOf("-- 4) anchored patches"))));
A("#11: the notice and DM name the timeout for a Discord-conduct playing suspension, from now on only (AFTER INSERT, no catch-up)",
  rec.includes("if new.venue = 'discord' and new.scope in ('play', 'both') then\n    v_takes := v_takes||' While it runs you are also in a timeout in the league Discord")
  && !/insert into public\.notifications|perform public\.create_notification\(\s*'eabef508/.test(rec));
A("every patch is anchored to match once and checked to change nothing else", rec.includes("if n <> 1 then raise exception 'v4.75: the % anchor matched % times'") && rec.includes("changed by more than its patch"));
const body = rec.slice(rec.indexOf("-- 1) the filing guard"));
const between = reh.slice(reh.indexOf("-- >>> record\n") + "-- >>> record\n".length, reh.indexOf("-- <<< record\n"));
A("the rehearsal carries the record byte for byte between its markers", between === body, between.length + " vs " + body.length);
const last = reh.trimEnd().split("\n").pop();
A("the rehearsal ends in an uncaught raise and never commits", last === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("it proves each hole open before (the PATCH refile as the member through RLS, the season move, the banned filing)",
  reh.includes("if got <> array['ACCEPTED pending', 'ACCEPTED', 'ACCEPTED'] then raise exception 'R0: the holes were not open as found") && reh.includes("execute 'set local role authenticated';"));
A("both files record the result", [rec, reh].every((s) => /-- REHEARSAL \(2026-12-01, main session, one execute_sql transaction, rolled back\): raised "REHEARSAL OK \(rolled back\): R0/.test(s) && !/filled in after the run/.test(s)));

/* ---------------- the Staff Desk ---------------- */
console.log("\n8. The Staff Desk asks where, every time (#7)");
const desk = R("src/s2/js/pages/desk.js");
A("a required choice: the league Discord or another league space, or the ice", desk.includes('<input type="radio" name="dkLvVenue" value="discord">') && desk.includes('<input type="radio" name="dkLvVenue" value="ice">')
  && desk.includes('err("Choose where the conduct took place: the league Discord or another league space, or the ice."); return null;'));
/* v5.16 (commissioner, 2026-12-06: Club abandonment "Show it for both places"): the ice now sends only the headings it
   shows, which are the ones for any place (Club abandonment); a league space still needs a Rule 7.7 heading */
A("a league space needs a Rule 7.7 heading; the ice sends only a heading for any place", desk.includes('if (v.value === "ice") return { codes: codes.length ? codes : null };') && desk.includes("if (!spaceCodes(el).length) { err(\"Pick at least one heading"));
A("every discipline form asks it, extensions included", desk.includes('fields += venueField(kind === "extend" || kind === "extend-request") + headingField();') && desk.includes("var vx = readVenue(el, err); if (!vx) return null;"));
A("an extension and an extension request send the headings", desk.includes('S2.write("extend_suspension", { p_id: s0.id, p_games: x.p_games, p_days: x.p_days, p_reason: x.why || null, p_codes: x.codes }')
  && desk.includes('p_until_season: null, p_reason: x.why, p_codes: x.codes, p_scope: s0.scope || "play"'));
A("a commissioner's Correct where on each record row (not a departure), through correct_suspension_venue",
  desk.includes('var fix = cm && r.grounds !== "departure" ?') && desk.includes('S2.write("correct_suspension_venue", { p_id: row.id, p_venue: x.venue, p_codes: x.codes, p_reason: x.why }')
  && /REC_COLS = "[^"]*reason_codes/.test(desk));
A("the grant audit's client list carries the new door", /'correct_suspension_venue'/.test(R("tools/sql/grant-audit.sql")));

/* ---------------- the rulebook ---------------- */
console.log("\n9. The rulebook and the changelog");
const ctx = { window: {} }; ctx.CG = {}; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
for (const fmt of ["basic", "full"]) {
  const book = ctx.CG.rulebookForFormat(rb, fmt);
  const sec = (id) => (book.chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((s) => s.id === id) || { paragraphs: [] }).paragraphs.join(" ");
  /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
  A(fmt + ": Rule 7.7 tells the member, records where, lets an extension carry headings and a commissioner correct",
    ["The member is notified of the timeout and of these limits in the notice of the suspension (Rule 7.2).",
     "Every ruling records whether the conduct took place in a league space or on the ice",
     "An extension of a running suspension under Rule 7.2 may record headings of this rule",
     "A commissioner may correct a ruling's record of where the conduct took place"].every((t) => sec("7.7").includes(t)));
  A(fmt + ": Rule 1.1: only a commissioner moves a sign-up", sec("1.1").includes("A sign-up is made for one season, and only a commissioner may move it to another season or to another member."));
  A(fmt + ": Rule 2.6: an expelled member files nothing either", sec("2.6").includes("or while the member is expelled from the league (Rule 7.2), the member may not file"));
}
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
A("the Season 2 site's copy is rebuilt", R("src/s2/js/rulebook.js").includes("may correct a ruling's record of where the conduct took place"));
const log = rb.changelog.find((e) => e.version === "4.75");
A("the changelog has v4.75 (found by version), plain words, no dashes", log && log.dateIso === "2026-12-01" && log.items.some((i) => /Rules 1\.1, 2\.6 and 7\.7/.test(i))
  && [log.summary].concat(log.items).every((t) => !/—|–| - /.test(t)));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
