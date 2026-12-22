/* v5.03 (2026-12-02; the SQL record keeps its v5.02 comments, see its header): the rest of the review of v4.91 to v4.93 (commissioner: "Yes, send all"). Pins the SQL record and its
   rolled-back rehearsal (trade request notices and club, privacy filters, the archive helper, expulsion appeals, the
   suspension record's extended_at, the Rule 7.1 involvement helper, the lift notices, ban grounds), the grant audit's new
   checks, the site (forms, ban screen, inbox, Staff Desk), the UI mock's profiles grants, Rule 7.1 in the rendered book and
   the Season 2 copy, and the changelog entry, found by version.
   Run: node tools/review-rest-v503.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

console.log("\n1. The SQL record");
const rec = R("sql/2026-12-02-review-rest-v503.sql"), reh = R("sql/2026-12-02-review-rest-v503.rehearsal.sql");
const body = rec.slice(rec.indexOf("create or replace function public._official_involved_in_suspension"));
A("the record quotes the go-ahead and names what is held", flat(rec).includes('"Yes, send all"') && /Held, and not touched here: the rest of db\/s2-deadline/.test(flat(rec)));
A("twenty anchors, each matched exactly once", (body.match(/\$o\$/g) || []).length >= 40 && body.includes("if n <> 1 then raise exception 'v5.02: anchor % in % matched % times'"));
A("trade-requests 3: one definition, no seat other than the filer, this season's request only, calls by schema",
  body.includes("where t.id = r.team_id and x.seat is not null and x.seat <> r.profile_id) then") && body.includes("r.season_id = public.current_season_id()")
  && body.includes("perform public.notify_commissioners(array[new.author_id]"));
A("trade-requests 4: the club is read from the filer's roster spot", body.includes("select rs.team_id into new.team_id from public.roster_spots rs"));
A("privacy: the history and internal notes, the weekly report, the rap sheet and the staff activity leave clubs' trade requests out",
  body.includes("where m.id = message_history.message_id and coalesce(r.route, '') <> 'manager'") && body.includes("exists (select 1 from public.action_requests r where r.id = request_id and coalesce(r.route, '') <> 'manager')")
  && (body.match(/and coalesce\(route, ''\) <> 'manager'/g) || []).length >= 3 && body.includes("where public.is_commissioner() or not jsonb_path_exists(coalesce(a0.detail, '{}'::jsonb)"));
A("audit-thread-privacy 5: the role helpers are scalar subqueries in the policies", (body.match(/\(select public\.is_commissioner\(\)\)/g) || []).length >= 3);
A("audit-thread-privacy 3: one archive helper stores the whole row", body.includes("jsonb_build_object('row', to_jsonb(r),") && body.includes("revoke all on function public._archive_case(uuid, text, jsonb)"));
A("F5 and ban-grounds 4: one expulsion appeal per ban, past the open-case cap",
  body.includes("You have already appealed this expulsion. It may be appealed once (Rule 7.6)") && body.includes("a.created_at >= coalesce(bp.banned_at, '-infinity'::timestamptz)")
  && body.includes("or (new.type = 'appeal' and new.suspension_id is null and exists (select 1 from public.profiles bp where bp.id = new.profile_id and bp.banned))"));
A("appeals-cases 3: the record view carries extended_at, which the league read takes from it (not from the table: v5.00b)",
  body.includes("create or replace view public.suspension_record with (security_invoker = false) as") && body.includes("    s.extended_at   -- v5.02")
  && body.includes("'extended_at', x.extended_at)") && !/from public\.suspensions s where s\.id = x\.id/.test(body));
A("Rule 7.1: the case of a request, and one helper for lift, extend and the appeal decision",
  body.includes("if exists (select 1 from public.action_requests c where c.id = v_req.case_id and v_uid in (c.profile_id, c.target_profile_id)) then")
  && (body.match(/if public\._official_involved_in_suspension\(/g) || []).length === 3 && body.includes("revoke all on function public._official_involved_in_suspension(uuid, uuid)"));
A("lift-served-rule71 7: the refusals name another official or a commissioner, with no dash in the record itself",
  body.includes("'This case involves you, so another official or a commissioner takes it (Rule 7.1).'") && body.includes("'This is your own request, so another official or a commissioner decides it (Rule 7.1).'")
  && body.includes("'This case involves you, so another official or a commissioner rules on it (Rule 7.1).'") && body.includes("|| chr(8212) ||"));
A("notices: a lift reads the roster spot in any mode and rings the club's seats", body.includes("                     when exists (select 1 from public.roster_spots rs")
  && body.includes("'They may be dressed again from the club''s next game (Rule 7.2).', null, 'manager', null, null, false)"));
A("ban-grounds 5: any non-space character", body.includes("if coalesce(p_reason, '') !~ '\\S' then"));
A("nothing posts at apply time", !/discord_http_post|insert into public\.discord_dms/.test(body));
A("no dashes in the record or the rehearsal", !DASHES.test(rec) && !DASHES.test(reh));

console.log("\n2. The rehearsal");
const between = reh.slice(reh.indexOf("-- >>> record\n") + "-- >>> record\n".length, reh.indexOf("-- <<< record\n"));
A("the rehearsal carries the record byte for byte", between === body, between.length + " vs " + body.length);
A("R0 shows every hole open first", reh.includes("if got <> 'TR3 the only seat''s own reply rang the commissioner 0; TR4 a request naming another club 42501;"));
A("the probes run as the roles the site uses, a guest's league read included", reh.includes("execute 'set local role anon';") && reh.includes("AC3 a guest''s league read carries extended_at"));
A("R2 checks what must keep working", reh.includes("pg_temp.rh_opposite()") && reh.includes("the commissioner reads the note 1, the archived requests in the activity true, the commissioner lifts it true"));
A("the rehearsal ends in an uncaught raise and never commits",
  reh.trimEnd().split("\n").pop() === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("both files record the result", [rec, reh].every((s) => flat(s).includes("R71-4 the lift says dressed again true, the club's Owner told 1") && !/filled in after the run/.test(s)));

console.log("\n3. The grant audit");
const ga = R("tools/sql/grant-audit.sql");
/* v5.49 (review of v5.48): the names are matched in any case, ban_grounds, ban_player and unban_player stay passed, and
   11b's whole code is pinned in tools/grant-audit-column-grants-v549.test.cjs */
A("check 11b: a view or a definer function that exposes a ban's grounds", ga.includes("-- 11b) (v5.03") && ga.includes("  and (p.prosrc ~* '(ban_reason|banned_by)' or ")
  && ga.includes("  and p.proname not in ('ban_grounds', 'ban_player', 'unban_player', "));
/* v5.48: the console name joined the private list (Rule 1.1, sql/2026-12-12-private-console-name-v548.sql) */
A("check 12: a column a signed-in member cannot read, outside the private list", ga.includes("select 'column-not-granted'") && ga.includes("'profiles.ban_reason', 'profiles.banned_by', 'profiles.platform_gamertag', 'roster_spots.on_block')"));
A("checks 9 and 10 stay the last two", ga.lastIndexOf("-- 10)") > ga.lastIndexOf("-- 9)") && ga.lastIndexOf("-- 9)") > ga.indexOf("-- 12)"));

console.log("\n4. The site and the test mock");
const flows = R("src/s2/js/flows.js"), live = R("src/s2/js/live.js"), desk = R("src/s2/js/pages/desk.js"), mockjs = R("tools/ui/mock/index.cjs");
A("the forms: no trade request card for a seat, no club sent, a true confirmation, Rule 7.2's words, a decision already appealed left out, Which one? shows",
  flows.includes('(c[0] !== "trade_request" || !(S2.session && S2.session.seat))') && !/row\.team_id = S2\.session\.teamId/.test(flows)
  /* v5.08 (ruling R11): the commissioners may read and answer any request (Rule 2.6), not only where a club has no front office */
  && flows.includes("The commissioners can also read and answer it. League staff never see it (Rule 2.3).")
  && !/"Permanent ban"|"Season ban"/.test(flows.replace(/\/\*[\s\S]*?\*\//g, "")) && flows.includes("!appealed(x)")
  && flows.includes('show: is("type", "appeal"), refresh: true },'));
A("the ban screen shows the appeal filed or its decision, and a failed read with Try again",
  live.includes('sb.from("action_requests").select("id,status,response,created_at").eq("profile_id", uid).eq("type", "appeal").is("suspension_id", null)')
  && live.includes('id="banRetry"') && live.includes("Your appeal was "));
A("appeals-cases 4: a unique-index refusal on an appeal is said in the rule's words", live.includes("action_requests_one_appeal_per_decision: \"You have already appealed this decision.") && live.includes('err.code === "23505"'));
A("a seat's inbox holds the club's statistics corrections and forfeit appeals", live.includes('.eq("team_id", S2.session.teamId).in("type", ["stats_correction", "forfeit_appeal"])'));
A("the Staff Desk: the appeal's ruling and earlier appeals, the request mirror, no Extend at the ceiling, no Lift on a vote, tools gated",
  desk.includes("function appealMeta(a)") && desk.includes("&& !caseInvolvesMe(x.case_id)") && desk.includes("&& (cm || !atCeiling(r))") && desk.includes("&& (cm || !votedRow(r))")
  && desk.includes('if (may("warn") && mayRule)') && desk.includes("if (canSusp && mayRule) tools.push("));
A("the UI mock refuses a star read and the private columns of profiles, as production does (column-revoke-blast 0)",
  mockjs.includes('if (table === "profiles") {') && mockjs.includes("message: \"permission denied for table profiles\"") && !/ban_reason: null, discord_id/.test(mockjs));

console.log("\n5. The rulebook and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
/* v6.14 (audit of 2026-12-22, rulesB-19): wording only, "may nonetheless withdraw" now reads "may still withdraw" */
const T = "A member of league staff may still withdraw a formal warning they issued (Rule S2.8).";
for (const fmt of ["basic", "full"]) {
  const s71 = (ctx.CG.rulebookForFormat(rb, fmt).chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((s) => s.id === "7.1") || { paragraphs: [] }).paragraphs.join(" ");
  A(fmt + ": Rule 7.1 names the own-warning withdrawal", s71.includes(T));
}
A("the Season 2 site's copy is rebuilt", R("src/s2/js/rulebook.js").includes(T));
const log = rb.changelog.find((e) => e.version === "5.03");
A("v5.03 (found by version), plain words, no dashes, Rule 7.1", log && log.dateIso === "2026-12-02" && [log.summary].concat(log.items).every((t) => !DASHES.test(t) && !/ - /.test(t))
  && log.items.some((i) => i === "Rule 7.1."));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
