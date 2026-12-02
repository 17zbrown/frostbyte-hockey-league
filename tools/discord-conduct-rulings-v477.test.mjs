// v4.77 (2026-12-01): the commissioner's rulings on the questions the v4.74 review left open. Commissioner: "1. Remove the
// application entirely if a player is suspended or banned. everything else can go with your recommendations."
// Run: node tools/discord-conduct-rulings-v477.test.mjs
//
// The database half was rehearsed on production and rolled back (the record carries the result): open filings removed at
// a Discord-conduct suspension or a ban, the draft hold, game nights, staff powers paused, the commissioner's way through
// every door, and the EA ID check. This drives the site's one warning read (S2.officeWarnings) with a stubbed client, then
// pins the record and its rehearsal, every office door, the draft room, the rulebook in both formats, the changelog (found
// by version) and the grant audit's client list.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

/* fileURLToPath, not .pathname: .pathname keeps %20 and the repo path has a space (ENOENT, 2026-12-02). */
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };

/* ---------------- 1. the site's one warning read ---------------- */
console.log("\n1. S2.officeWarnings: the same test for every office door (ruling 5)");
const live = R("src/s2/js/live.js");
const w0 = live.indexOf("  S2.officeWarnings = function (pids) {"), w1 = live.indexOf("\n  };", w0) + 5;
A("it is defined once, in live.js", w0 > 0 && live.indexOf("S2.officeWarnings = function", w0 + 10) < 0);
{
  const make = (sb) => { const S2 = { ensureSb: () => sb }; new Function("S2", "fromDb", live.slice(w0, w1))(S2, (e) => Object.assign(new Error(e.message), { code: e.code })); return S2; };
  let asked = null;
  const sb = { rpc: async (name, args) => { asked = { name, args }; return { data: [{ profile_id: "p2", warning: "P2 is serving a suspension." }], error: null }; } };
  const r = await make(sb).officeWarnings(["p1", "p2", "p1", null]);
  A("it asks filing_warnings once, for each member once", asked && asked.name === "filing_warnings" && JSON.stringify(asked.args) === '{"p_profiles":["p1","p2"]}', JSON.stringify(asked));
  A("...and answers { member: warning } for those with one", JSON.stringify(r) === '{"p2":"P2 is serving a suspension."}');
  A("no members, or no connection: no warnings and no request", JSON.stringify(await make(sb).officeWarnings([])) === "{}" && JSON.stringify(await make(null).officeWarnings(["p1"])) === "{}");
  let err = null;
  try { await make({ rpc: async () => ({ data: null, error: { message: "boom", code: "42501" } }) }).officeWarnings(["p1"]); } catch (e) { err = e; }
  A("a failed read rejects, so no door goes ahead on silence", err && err.message === "boom" && err.code === "42501");
}

/* ---------------- 2. the doors ---------------- */
console.log("\n2. Every office door warns, then the commissioner may go ahead");
const ctl = R("src/s2/js/pages/control.js"), flows = R("src/s2/js/flows.js"), hq = R("src/s2/js/pages/hq.js"), draft = R("src/s2/js/pages/draft.js");
A("Control Center seat picker: the warning first, a second press goes ahead, a failed read saves nothing",
  ctl.includes("S2.officeWarnings(seatIds).then(function (w) {") && ctl.includes('return say(said.join(" ") + " Press Save changes again to go ahead.");')
  && ctl.includes('say("The warnings could not be read, so nothing was saved: " + e.message);') && ctl.indexOf("S2.officeWarnings(seatIds)") < ctl.indexOf('S2.write("set_team_manager"'));
A("Control Center staff role: the sheet opens with the warning", ctl.includes('S2.officeWarnings(role === "member" ? [] : [pid]).then(function (w) {') && ctl.includes("why: (w[pid] ? [w[pid]] : []).concat("));
const appoint = flows.slice(flows.indexOf("    committeeAppoint: {"), flows.indexOf("\n    },", flows.indexOf("    committeeAppoint: {")));
A("committee appointment: the warnings are read when the form opens and shown for the chosen member",
  appoint.includes("return S2.officeWarnings((L && L.staff || []).map(function (x) { return x.id; })).then(function (w) { ctx.warn = w; });")
  && appoint.includes("if (d.member && ctx && ctx.warn && ctx.warn[d.member]) out.push(ctx.warn[d.member]);")
  && appoint.includes("One serving a suspension for conduct in the league Discord may be, after the warning"));
A("Team HQ appointment by the office: the warning, then Appoint again", hq.includes("(office_ ? S2.officeWarnings([chosen]) : Promise.resolve({})).then(function (w) {")
  && hq.includes('err(w[chosen] + " Press Appoint again to go ahead."); return; }') && hq.includes("var warned = null;"));
A("the draft room leaves a held-out player out of the pool and says how many",
  draft.includes('if (x.running && x.venue === "discord" && (x.scope === "play" || x.scope === "both")) barred[x.profile_id] = true;')
  && draft.includes("if (barred[s.pid]) { held++; return false; }") && draft.includes("held out of the draft while serving a suspension for conduct in the league Discord (Rule 7.7)"));
A("the UI suites' mock answers the warning read with none by default", /filing_warnings: ok\(\[\]\),/.test(R("tools/ui/mock/index.cjs")));
A("the grant audit's client list carries filing_warnings", /'filing_warnings'/.test(R("tools/sql/grant-audit.sql")));

/* ---------------- 3. the SQL record and its rehearsal ---------------- */
console.log("\n3. The SQL record and its rehearsal");
const rec = R("sql/2026-12-01-discord-conduct-rulings-v477.sql"), reh = R("sql/2026-12-01-discord-conduct-rulings-v477.rehearsal.sql");
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");
A("the record quotes the ruling", flat(rec).includes('"1. Remove the application entirely if a player is suspended or banned. everything else can go with your recommendations."'));
A("ruling 8: one test, the member then every account with the same EA ID", rec.includes("where p.id = p_profile or (v_ea is not null and lower(btrim(p.ea_id)) = v_ea)") && rec.includes("order by (p.id <> p_profile), p.id"));
A("...a ban, a Discord-conduct suspension from playing, and for a sign-up a suspension through that season",
  rec.includes("if r.banned then return jsonb_build_object('kind', 'ban'") && rec.includes("public.discord_conduct_running(x, now())") && rec.includes("x.mode = 'seasons' and x.until_season >= v_num"));
A("ruling 5: the filing guard passes a commissioner, and only after the test", rec.includes("if b is null or public.is_commissioner() then return new; end if;"));
A("...the v3.85 sign-up guard is folded in and dropped", rec.includes("drop trigger if exists guard_registration_suspended_trg on public.season_registrations;") && rec.includes("drop function if exists public.guard_registration_suspended();")
  && rec.includes("'You are suspended through Season %, so you cannot register for Season % (Rule 7.2).'"));
A("...an account sharing the EA ID is named only as 'another league account' to the member", rec.includes("'Another league account with your EA ID is %, so you cannot % (Rule 1.1).'"));
A("...filing_warnings is a commissioner's, in the same test's words", rec.includes("if not public.is_commissioner() then\n    raise exception 'Only a commissioner reads the warnings")
  && rec.includes("public._filing_bar_words(b.b) || '. As a commissioner you may still go ahead.'") && rec.includes("grant execute on function public.filing_warnings(uuid[]) to authenticated;"));
A("ruling 1: open filings archived whole, then deleted, the application row first", rec.includes("'row', v_row, 'ballots', v_ballots, 'messages', v_msgs")
  && rec.indexOf("if r.t = 'owner' then delete from public.owner_applications") < rec.indexOf("delete from public.application_ballots x where x.app_type = r.t"));
A("...at a Discord-conduct suspension's start (issued, or made one later) and at a ban", rec.includes("create trigger remove_open_filings_trg after insert or update of venue, status, scope on public.suspensions")
  && rec.includes("create trigger remove_open_filings_trg after update of banned on public.profiles") && rec.includes("(tg_op = 'INSERT' or not public.discord_conduct_running(old, now()))"));
A("...and the notice says so (the only message)", (rec.match(/any application or nomination of yours that was still open has been removed \(Rule 7\.7\)\./g) || []).length === 2 && !/create_notification|discord_dms/.test(rec.slice(rec.indexOf("create or replace function public._remove_open_filings"), rec.indexOf("-- 4) staff and committee powers"))));
A("ruling 2: the draft hold in is_draft_eligible and draft_make_pick's own words", rec.includes("not public.is_discord_suspended(p_profile) and\n    exists (select 1 from public.season_registrations sr, cur")
  && rec.includes("'That player is serving a suspension for conduct in the league Discord, so they are held out of the draft until it ends (Rule 7.7).'"));
A("ruling 3: game nights count as many games as the busiest club played, in every season", rec.includes("cross join lateral (values (g.home_team_id), (g.away_team_id)) as t(team_id)")
  && rec.includes("v_add := least(v_k - v_have, coalesce(s.games_total, 0) - v_total);") && (rec.match(/perform public\._discord_suspension_night\(new\.season_id/g) || []).length === 2
  && rec.includes("and not (s.venue = 'discord' and s.scope in ('play', 'both'))"));
A("ruling 4: is_staff_suspended reads the Discord-conduct suspension; the ruling-only test stays for the committee door",
  rec.includes("select p_profile is not null and (public._staff_scope_suspended(p_profile) or public.is_discord_suspended(p_profile));") && rec.includes("  if public._staff_scope_suspended(p_profile) then$n$"));
A("every patch is anchored to match once and checked to change nothing else", rec.includes("if n <> 1 then raise exception 'v4.77: the % anchor matched % times'") && rec.includes("changed by more than its patch"));
A("no member is named in the record", !/Tager/i.test(rec + reh));
const body = rec.slice(rec.indexOf("-- 1) the one test"));
const between = reh.slice(reh.indexOf("-- >>> record\n") + "-- >>> record\n".length, reh.indexOf("-- <<< record\n"));
A("the rehearsal carries the record byte for byte", between === body, between.length + " vs " + body.length);
A("the rehearsal ends in an uncaught raise and never commits", reh.trimEnd().split("\n").pop() === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("both files record the result", [rec, reh].every((s) => /-- REHEARSAL \(2026-12-01, main session, one execute_sql transaction, rolled back\): raised "REHEARSAL OK \(rolled back\): R0/.test(s) && !/filled in after the run/.test(s)));

/* ---------------- 4. the rulebook ---------------- */
console.log("\n4. The rulebook and the changelog");
const ctx = { window: {} }; ctx.CG = {}; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
for (const fmt of ["basic", "full"]) {
  const book = ctx.CG.rulebookForFormat(rb, fmt);
  const sec = (id) => (book.chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((s) => s.id === id) || { paragraphs: [] }).paragraphs.join(" ");
  A(fmt + ": Rule 7.7 removes open filings, holds the member out of the draft, pauses staff powers and lets a commissioner through after a warning",
    ["every application of theirs still pending and every pending nomination of them to a club's front office is removed",
     "held out of the draft and of any placement until the suspension ends",
     "holds none of their staff or committee powers and casts no staff vote while it runs",
     "after a warning that names the suspension"].every((t) => sec("7.7").includes(t)));
  A(fmt + ": Rule 7.2 serves such a games suspension on game nights, and pauses staff duties", sec("7.2").includes("is served on the league's game nights instead: each night counts as many games as the club that played the most games that night played")
    && sec("7.2").includes("and a suspension from playing for conduct in a league space also suspends their staff duties (Rule 7.7); a suspension from staff duties removes"));
  A(fmt + ": Rule 1.1: the EA ID is the person", sec("1.1").includes("A member's EA ID identifies the person"));
  A(fmt + ": Rule 2.6: pending filings removed, and the commissioner's way through", sec("2.6").includes("any such application or nomination still pending is removed (Rule 7.7)"));
  A(fmt + ": Rule S2.8: a commissioner may appoint a paused staffer after a warning", sec("S2.8").includes("a commissioner may appoint a member whose staff duties are suspended only by a suspension from playing for conduct in a league space (Rule 7.7), after a warning that names it, and the seat holds no power until that suspension ends."));
}
const s2rb = R("src/s2/js/rulebook.js");
A("the Season 2 site's copy is rebuilt", s2rb.includes("A member's EA ID identifies the person") && s2rb.includes("held out of the draft and of any placement"));
const log = rb.changelog.find((e) => e.version === "4.77");
A("the changelog has v4.77 (found by version), plain words, no dashes, no member named", log && log.dateIso === "2026-12-01" && log.items.some((i) => /Rules 1\.1, 2\.6, 7\.2, 7\.7 and S2\.8/.test(i))
  && [log.summary].concat(log.items).every((t) => !/—|–| - /.test(t) && !/Tager/i.test(t)));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
