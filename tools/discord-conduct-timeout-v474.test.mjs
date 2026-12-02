// v4.74 (commissioner, 2026-12-01): "If a player is suspended due to discord violations like [a member] is, the should be set
// in timeout on the discord server until their suspension is complete as well as not able to sign up or apply for any
// positions." Run: node tools/discord-conduct-timeout-v474.test.mjs
//
// Drives the sweep's real member pass (jobs/discord-sync.js syncLinkedMembers) with the network stubbed, so nothing reaches
// Supabase or Discord: set, renew, leave alone and clear a timeout. Then pins the SQL record and its rolled-back rehearsal
// (the one test on suspensions.venue and suspension_running_at, the board, the insert guard on the five filing tables, the
// record the ruling names, guard_app_insert's text), Rules 1.1, 2.6 and 7.7 in the rendered book and the Season 2 copy, the
// Season 2 forms' note, and the changelog entry (found by version, never by position).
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
const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
const DAY = 864e5;

/* ---------------- 1. the member pass ---------------- */
console.log("\n1. The sweep's member pass sets, renews and clears the timeout");
let sent = [];
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url), m = (opts.method || "GET").toUpperCase();
  if (u.includes("discord.com/api") && m === "PATCH" && /\/members\//.test(u)) {
    const b = JSON.parse(opts.body);
    if ("communication_disabled_until" in b) sent.push(b.communication_disabled_until);
    return J({});
  }
  if (u.includes("/rest/v1/")) return m === "GET" ? J([]) : new Response(null, { status: 204 });
  return J({});
};
const { _internals: I } = await import(new URL("../jobs/discord-sync.js", import.meta.url).pathname);
A("the constants: Discord's 28-day ceiling less five minutes, renewal under 21 days, an open-ended marker",
  I.TIMEOUT_MAX_MS === 28 * DAY - 5 * 60e3 && I.TIMEOUT_RENEW_MS === 21 * DAY && typeof I.TIMEOUT_OPEN === "string");

/* v4.75 moved the timeout out of the member pass into its own pass (syncTimeouts) and keyed the ledger by member, then
   account (tools/discord-conduct-fixes-v475.test.mjs). These v4.74 cases hold unchanged: pass() hands the new pass the
   v4.74 ledger shape ({ <discord_id>: until }, read by readTimeoutLedger) and reads the member's accounts back in it */
const links1 = [{ profile_id: "p1", gamertag: "Frosty", role: "member", discord_id: "d1", team_id: null, discord_username: "frosty" }];
const accountsOf = (L) => Object.fromEntries(Object.entries(L.byProfile.p1 || {}).map(([d, e]) => [d, e.until]));
async function pass(want, cur, ledger, board = true) {
  sent = [];
  const mem = { user: { id: "d1", username: "frosty", global_name: "Frosty" }, roles: [],
                communication_disabled_until: cur ? new Date(cur).toISOString() : null };
  const L = I.readTimeoutLedger(JSON.stringify(ledger), links1);
  const ctx = { links: links1, memberById: new Map([["d1", mem]]), memberListOk: true,
    timeoutUntil: board ? new Map(want ? [["p1", want]] : []) : null, timeoutLedger: L };
  const sum = { checked: 0, renamed: 0, roleUpdated: 0, notInServer: 0, errors: [] };
  await I.syncTimeouts(ctx, sum);
  return { sent: sent.slice(), ledger: accountsOf(L), sum };
}
const near = (iso, t) => iso && Math.abs(Date.parse(iso) - t) < 5000;
{
  const t0 = Date.now();
  let r = await pass(I.TIMEOUT_OPEN, 0, {});
  A("a suspension with no fixed end (games or a season): timed out to the ceiling, and the ledger records it",
    r.sent.length === 1 && near(r.sent[0], t0 + I.TIMEOUT_MAX_MS) && r.ledger.d1 === r.sent[0], JSON.stringify(r.sent));
  r = await pass(I.TIMEOUT_OPEN, Date.now() + 25 * DAY, { d1: "x" });
  A("...a timeout with more than 21 days left is not sent again (no request every tick)", r.sent.length === 0, JSON.stringify(r.sent));
  r = await pass(I.TIMEOUT_OPEN, Date.now() + 20 * DAY, {});
  A("...one with under 21 days left is renewed to the ceiling", r.sent.length === 1 && near(r.sent[0], Date.now() + I.TIMEOUT_MAX_MS));
  const end = new Date(Date.now() + 3 * DAY).toISOString();
  r = await pass(end, 0, {});
  A("a date suspension: timed out to its last moment exactly", r.sent.length === 1 && Date.parse(r.sent[0]) === Date.parse(end), JSON.stringify(r.sent));
  r = await pass(end, Date.parse(end), { d1: end });
  A("...and left alone once it is set", r.sent.length === 0);
  const far = new Date(Date.now() + 40 * DAY).toISOString();
  r = await pass(far, 0, {});
  A("a date beyond 28 days: the ceiling now, the rest on a later renewal", r.sent.length === 1 && near(r.sent[0], Date.now() + I.TIMEOUT_MAX_MS));
  const mine = new Date(Date.now() + 10 * DAY).toISOString();
  r = await pass(null, Date.parse(mine), { d1: mine });
  A("served or lifted: the timeout this sync set is cleared, and the ledger forgets it",
    r.sent.length === 1 && r.sent[0] === null && !("d1" in r.ledger) && r.sum.timeoutCleared === 1, JSON.stringify(r));
  r = await pass(null, Date.parse(mine) + 5 * DAY, { d1: mine });
  A("...a longer timeout a moderator set over it is left alone", r.sent.length === 0 && !("d1" in r.ledger));
  r = await pass(null, 0, { d1: new Date(Date.now() - DAY).toISOString() });
  A("...one that already ran out costs no request", r.sent.length === 0 && !("d1" in r.ledger));
  r = await pass(null, Date.parse(mine), {});
  A("...a timeout this sync never set is never cleared", r.sent.length === 0);
  r = await pass(null, Date.parse(mine), { d1: mine }, false);
  A("a failed board read (timeoutUntil null) touches no timeout at all", r.sent.length === 0 && r.ledger.d1 === mine);
}

const sync = R("jobs/discord-sync.js");
A("the sweep reads the board, not its own filter on suspensions",
  /for \(const r of await sbGet\("rpc\/discord_timeout_board"\)\) timeoutUntil\.set\(r\.profile_id, r\.ends_at \|\| TIMEOUT_OPEN\);/.test(sync)
  && !/suspensions\?status=eq\.active&venue=eq\.discord/.test(sync));
A("a failed board read nulls the map and says so", /\} catch \(e\) \{ timeoutUntil = null; sum\.errors\.push\(\{ timeouts: /.test(sync));
A("the ledger is read with sbGet (which throws), never sbCfgMany (which swallows), and a failed read is said",
  /await sbGet\(`app_config\?key=eq\.\$\{TIMEOUTS_KEY\}&select=value`\)/.test(sync) && /const TIMEOUTS_KEY = "discord_timeouts_applied";/.test(sync)
  && !/sbCfgMany\(\[(TIMEOUTS_KEY|"discord_timeouts_applied")\]\)/.test(sync)
  && /sum\.errors\.push\(\{ timeoutsLedger: /.test(sync));
/* v4.75: the pass that writes the ledger stops at once when it was not read */
A("the ledger is written only when it was read", /if \(!timeoutUntil \|\| !L\) return;/.test(sync));
A("the ruling is quoted in the job", sync.includes('"If a player is suspended due to discord violations like [a member] is, the should\n     be set in timeout on the discord server until their suspension is complete"'));

/* ---------------- 2. the SQL record and its rehearsal ---------------- */
console.log("\n2. The SQL record and its rehearsal");
const rec = R("sql/2026-12-01-discord-conduct-timeout-v474.sql"), reh = R("sql/2026-12-01-discord-conduct-timeout-v474.rehearsal.sql");
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");
A("the record quotes the ruling", flat(rec).includes('"If a player is suspended due to discord violations like [a member] is, the should be set in timeout on the discord server until their suspension is complete as well as not able to sign up or apply for any positions."'));
A("the one test: venue discord, a playing scope, and suspension_running_at (the one definition of running)",
  rec.includes("select coalesce(s.venue = 'discord' and s.scope in ('play', 'both') and public.suspension_running_at(s, ts), false);"));
A("no free-text reason is read", !/\.reason\b|reason ilike|reason ~/.test(rec.slice(rec.indexOf("-- 1) the one test"))));
const fns = ["discord_conduct_running(s public.suspensions, ts timestamptz)", "is_discord_suspended(p_profile uuid)", "discord_timeout_board()", "guard_discord_suspended_filing()"];
A("four definer functions, each with search_path '' and the API roles revoked",
  fns.every((f) => rec.includes("create or replace function public." + f)) && (rec.match(/security definer set search_path to ''/g) || []).length === 4
  && (rec.match(/from public, anon, authenticated;/g) || []).length === 4);
A("only service_role may read the board", rec.includes("grant execute on function public.discord_timeout_board() to service_role;") && (rec.match(/^grant /gm) || []).length === 1);
A("the board: no fixed end unless every running one is a dated suspension", rec.includes("case when bool_and(s.mode = 'date' and s.ends_at is not null) then max(s.ends_at) end"));
const tables = ["season_registrations", "owner_applications", "staff_applications", "committee_applications", "management_applications"];
A("the guard is BEFORE INSERT on all five filing tables", tables.every((t) => rec.includes("create trigger a_guard_discord_suspension before insert on public." + t + "\n")));
A("the applicant is profile_id, the nominee on a management application", rec.includes("v_who uuid := coalesce(v->>'nominee_id', v->>'profile_id')::uuid;"));
A("its three refusals cite Rule 7.7 and are 42501",
  /cannot sign up while the suspension runs \(Rule 7\.7\)\.'\n\s+using errcode = '42501'/.test(rec)
  && /cannot be named to a club''s front office while the suspension runs \(Rule 7\.7\)\.',\n\s+coalesce\(v_name, 'That member'\) using errcode = '42501'/.test(rec)
  && /cannot apply for any position while the suspension runs \(Rule 7\.7\)\.'\n\s+using errcode = '42501'/.test(rec));
A("nobody is exempt (no commissioner or trusted-writer pass in the guard)", !/is_commissioner|trusted_writer|current_setting/.test(rec.slice(rec.indexOf("-- 4) no sign-up"), rec.indexOf("drop trigger if exists"))));
/* Postgres fires BEFORE triggers of one event in name order (byte order): this one speaks first */
const others = ["aa_stamp_owner_app_season", "ab_guard_owner_app_signed_up", "guard_owner_app_insert", "guard_staff_app_insert", "guard_registration_columns_insert",
  "guard_registration_suspended_trg", "guard_mgmt_nominee_ins", "require_registration_details", "autoassign_new_reg"];
A("the guard's name sorts before every other trigger on those tables", others.every((o) => "a_guard_discord_suspension" < o));
A("the record the ruling names is corrected by id, exactly one row, with an audit row carrying the undo",
  rec.includes("v_sid constant uuid := '1f5424fc-8dc1-425d-8aa2-268d596201b8';") && rec.includes("where id = v_sid and venue = 'ice' and status = 'active' and mode = 'seasons';")
  && rec.includes("if n <> 1 then raise exception 'v4.74: the venue correction matched % rows (expected 1)', n; end if;")
  && rec.includes("'suspension_venue_corrected'") && rec.includes("'undo', 'update public.suspensions set venue = ''ice'' where id = '''"));
A("its headings are left to the official (reason_codes untouched)", !/reason_codes\s*=/.test(rec));
A("guard_app_insert's stale text is replaced by an anchor matched once, nothing else changed",
  rec.includes("Only the staff vote or a commissioner decides it.'$a$;") && rec.includes("A commissioner decides an owner application, and the staff vote or a commissioner decides a staff application.'$b$;")
  && rec.includes("if n <> 1 then raise exception 'v4.74: the guard_app_insert anchor matched % times', n; end if;")
  && rec.includes("if replace(v_new, b, a) <> v_old then raise exception"));
A("self-checks: running, on the board, grants, triggers, the old text gone",
  ["the corrected suspension does not read as running", "the board does not list the corrected suspension", "the API roles can run %",
   "discord-sync (service_role) cannot read the board", "% has no BEFORE INSERT guard", "guard_app_insert still says"].every((s) => rec.includes(s)));
const body = rec.slice(rec.indexOf("-- 1) the one test"));
const between = reh.slice(reh.indexOf("-- >>> record\n") + "-- >>> record\n".length, reh.indexOf("-- <<< record\n"));
A("the rehearsal carries the record byte for byte between its markers", between === body, between.length + " vs " + body.length);
const last = reh.trimEnd().split("\n").pop();
A("the rehearsal ends in an uncaught raise and never commits",
  last === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("it probes as the member through RLS, the table owner's inserts, and a pass-through control",
  /execute 'set local role authenticated';/.test(reh) && /R4 committee/.test(reh) && /R5 sign-up/.test(reh) && /staff stored pending/.test(reh));
A("both files record the result", [rec, reh].every((s) => /-- REHEARSAL \(2026-12-01, main session, one execute_sql transaction, rolled back\): raised "REHEARSAL OK/.test(s) && !/filled in after the run/.test(s)));

/* ---------------- 3. the rulebook ---------------- */
console.log("\n3. The rulebook (rendered) and the Season 2 copy");
const ctx = { window: {} }; ctx.CG = {}; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
for (const fmt of ["basic", "full"]) {
  const book = ctx.CG.rulebookForFormat(rb, fmt);
  const sec = (id) => (book.chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((s) => s.id === id) || { paragraphs: [] }).paragraphs.join(" ");
  A(fmt + ": Rule 7.7 times out every Discord-conduct suspension for as long as it runs",
    sec("7.7").includes("whatever the form or length of the suspension, is also placed in a timeout in the league Discord for as long as the suspension runs; the timeout is renewed as often as the Discord requires and ends when the suspension is served or lifted."));
  A(fmt + ": ...and bars sign-ups, applications and front-office nominations while it runs",
    sec("7.7").includes("While such a suspension runs, the member may not sign up for a season, may not file an owner, staff or committee manager application, and may not be nominated as a General Manager or Assistant General Manager (Rules 1.1 and 2.6)."));
  A(fmt + ": the old date-only, no-roster-spot timeout sentence is gone", !sec("7.7").includes("A member who holds no roster spot is also placed, while the suspension runs, in a timeout"));
  /* v4.75 (review #12, the wording of a sentence v4.75 touches): "from playing", as Rule 7.7 and the database have it */
  /* v4.80 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
  A(fmt + ": Rule 1.1 says no registration while it runs", sec("1.1").includes("A member serving a suspension from playing for conduct in the league Discord or another league space may not register while the suspension runs (Rule 7.7)."));
  A(fmt + ": Rule 2.6 says no application or nomination while it runs", sec("2.6").includes("While a suspension from playing for conduct in the league Discord or another league space runs (Rule 7.7), or while the member is expelled from the league (Rule 7.2), the member may not file an owner, staff or committee manager application, and may not be nominated as a General Manager or Assistant General Manager."));
}
const added = [rb.chapters.flatMap((c) => c.sections).find((s) => s.id === "7.7").paragraphs[1]];
A("the new text keeps the house register: no dashes, they/them, no bare numerals", added.every((t) => !/—|–| - /.test(t) && !/\b(he|his|him|she|her)\b/i.test(t) && !/(^|[^(])\b\d+ (days?|games?|hours?)\b/.test(t)));
const s2rb = R("src/s2/js/rulebook.js");
A("the Season 2 site's copy carries Rule 7.7's new text", s2rb.includes("is also placed in a timeout in the league Discord for as long as the suspension runs") && !s2rb.includes("A member who holds no roster spot is also placed, while the suspension runs"));
const spec = JSON.parse(R("tools/s2-rulebook/rulebook-s2.json"));
const e77 = spec.edits.find((e) => e.id === "7.7" && e.now && /timeout/.test(e.now));
A("the Season 2 splice data's text in force for Rule 7.7 is the new paragraph, with a v4.74 note",
  e77 && e77.now === added[0] && /v4\.74 \(commissioner, 2026-12-01\)/.test(e77.nowNote));
const log = rb.changelog.find((e) => e.version === "4.74");
A("the changelog has v4.74 (found by version)", log && log.dateIso === "2026-12-01" && /timed out/.test(log.summary) && log.items.some((i) => /Rules 1\.1, 2\.6 and 7\.7/.test(i)));
A("...in plain words, no dashes", log && [log.summary].concat(log.items).every((t) => !/—|–| - /.test(t)));

/* ---------------- 4. the Season 2 forms ---------------- */
console.log("\n4. The Season 2 forms say it first");
const flows = R("src/s2/js/flows.js");
A("one client test, the twin of the database's: own row, running, venue discord, a playing scope",
  flows.includes('return x.profile_id === id && x.running && x.venue === "discord" && (x.scope === "play" || x.scope === "both");'));
A("the note cites Rule 7.7 and names the timeout", /var DISCORD_SUSPENDED = "You are suspended for conduct in the league Discord\. While the suspension runs you cannot sign up or apply for any position, and you are in a timeout in the Discord \(Rule 7\.7\)\.";/.test(flows));
const uses = (flows.match(/discordSuspended\(\) \? \[DISCORD_SUSPENDED\] : \[\]/g) || []).length;
A("the sign-up, owner, staff and committee seat forms show it", uses === 4, uses);
const formOf = (k) => { const i = flows.indexOf("\n    " + k + ": {"); return flows.slice(i, flows.indexOf("\n    },", i)); };
A("...each in its own notes", ["register", "owner", "staff", "committee"].every((k) => /discordSuspended\(\) \? \[DISCORD_SUSPENDED\]/.test(formOf(k))));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
