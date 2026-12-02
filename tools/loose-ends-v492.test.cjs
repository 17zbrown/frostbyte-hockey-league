/* v4.92 (2026-12-01): the loose ends a read-only review of v4.87 and v4.89 found in those releases. Commissioner: "Yes,
   send fixes". Pins the SQL record and its rolled-back rehearsal (L3 to L7 and E1, and P5's route lock), Rules S2.8, 7.2
   and 1.3 in the rendered book and the Season 2 copy, the desk's Lift and Extend offer (L2), the casework nudge (L4, L8),
   the classic copies (L8), the "Applied as" lines (L8) and the changelog entry, found by version. Rule 7.1 is held for
   the commissioner and must not change here.
   Run: node tools/loose-ends-v492.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");

console.log("\n1. The SQL record");
const rec = R("sql/2026-12-01-loose-ends-v492.sql"), reh = R("sql/2026-12-01-loose-ends-v492.rehearsal.sql");
const body = rec.slice(rec.indexOf("do $patch$"));
A("the record quotes the go-ahead and says Rule 7.1 and the self-ruling checks are held", flat(rec).includes('"Yes, send fixes"') && /HELD for the commissioner/.test(flat(rec)));
A("eight anchors, each matched exactly once, and the three lists must be the same length",
  (body.match(/\$o\$/g) || []).length === 16 && body.includes("if n <> 1 then raise exception 'v4.92: anchor % in % matched % times'") && body.includes("raise exception 'v4.92: % functions, % anchors, % replacements'"));
A("E1: both created_by tests in lift_suspension are NULL-safe", (body.match(/coalesce\(s\.created_by = auth\.uid\(\), false\)/g) || []).length >= 2
  && body.includes("v4.92 check: lift_suspension still has a NULL-unsafe created_by test"));
A("E1: the sweep is recorded: the two refusal uses elsewhere stay, since NULL there rightly means nobody imposed it",
  /guard_appeal_decider and discipline_from_case use it only to REFUSE the official who imposed a/.test(flat(rec)));
A("L5: a lift says what it gives back by kind: staff duties, sign up again after a season, dressed only in games with a roster spot, signed otherwise",
  body.includes("when s.mode = 'seasons' then ' You may sign up for a season again; a roster spot, seat, contract or sign-up you lost is restored only if the league office decides to.'")
  && body.includes("when s.mode = 'games' and exists (select 1 from public.roster_spots rs") && body.includes("else ' You may be signed by a club and scheduled again.' end"));
A("L5: a staffer's Discord-conduct lift names their staff powers; a withdrawn warning's second press says it was already withdrawn",
  body.includes("or (s.scope = 'play' and coalesce(s.venue, 'ice') = 'discord'") && body.includes("'Nothing was withdrawn: that warning was already withdrawn. Reload the page.'"));
A("L5: the served notice branches the same way, and a staff-duties suspension rings no club bell",
  body.includes("when r.mode = 'seasons' or r.grounds = 'departure' then ' You may sign up for a season again.'")
  && body.includes("if v_team is not null and r.scope <> 'staff' then") && !/You may be scheduled and play again \(Rule 7\.2\)\.'/.test(body.slice(body.indexOf("v_new text[]"))));
A("L4: anyone who is not office staff changes only status, answer and updated_at",
  body.includes("(to_jsonb(new) - 'status' - 'response' - 'updated_at') is distinct from (to_jsonb(old) - 'status' - 'response' - 'updated_at')"));
A("P5 (part): route, club and a retype into a kind a club reads are a commissioner's to correct",
  body.includes("if new.route is distinct from old.route or new.team_id is distinct from old.team_id") && body.includes("new.type in ('stats_correction', 'forfeit_appeal')"));
A("...and the v4.89 appeal lock is kept word for word", body.includes("raise exception 'An appeal''s filer, suspension and route are fixed once it is filed (Rule 7.6). A commissioner can correct one.'"));
A("L3: a case message's history follows can_see_request for staff; commissioners keep every row",
  body.includes("or exists (select 1 from public.action_messages m where m.id = message_id and public.can_see_request(m.request_id))") && body.includes("and (public.is_commissioner()"));
A("L7: suspension-served is on the not-firing list, and a missing or inactive dependency alerts the commissioners",
  body.includes("('suspension-served', interval '1 hour'),   -- v4.92") && body.includes("v_marker := 'wd_cronmissing_'||v_stale.jobname;")
  && body.includes("perform public.notify_commissioners(null, 'flag', 'Database job missing: '||v_stale.jobname,"));
A("no Rule 7.8 job is touched and nothing posts at apply time", !/abandonment/.test(body.replace(/--[^\n]*/g, "")) && !/discord_dms/.test(body));

console.log("\n2. The rehearsal");
const between = reh.slice(reh.indexOf("-- >>> record\n") + "-- >>> record\n".length, reh.indexOf("-- <<< record\n"));
A("the rehearsal carries the record byte for byte", between === body, between.length + " vs " + body.length);
A("R0 shows every hole open first", reh.includes("if got <> 'a plain staffer withdrew a paragraph 5 warning lifted; the Owner set an assignee 1; a staffer reads the trade request history 1;"));
A("it switches the job off through pg_cron's own door, inside the transaction", reh.includes("perform cron.alter_job(job_id := (select jobid from cron.job where jobname = 'suspension-served'), active := false);"));
A("the rehearsal ends in an uncaught raise and never commits",
  reh.trimEnd().split("\n").pop() === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("both files record the result", [rec, reh].every((s) => flat(s).includes("L4 the Owner's assignee refused 42501, subject refused 42501, the club still decides it 1")
  && flat(s).includes("L7 with suspension-served off the commissioner is told 1, once in six hours 1") && !/filled in after the run/.test(s)));

console.log("\n3. The rulebook");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const L1 = "A committee manager shall not lift a suspension of their own or a suspension of a commissioner or a member of league staff; only a commissioner may lift such a suspension. A member of league staff who issued a formal warning may withdraw it.";
const L5 = "A suspension for the remainder of a season ends when that season is completed.";
const L3 = "League staff do not see or delete the messages on a trade request, which are private to the player and their club's front office (Rule 2.3).";
for (const fmt of ["basic", "full"]) {
  const book = ctx.CG.rulebookForFormat(rb, fmt);
  const sec = (id) => (book.chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((s) => s.id === id) || { paragraphs: [] }).paragraphs;
  if (fmt === "basic") A("basic: Rule S2.8 states the lifting limits and the withdrawal of one's own warning", sec("S2.8").join(" ").includes(L1));
  A(fmt + ": Rule 7.2 paragraph 3: a season-long suspension ends with its season; the 11:59 PM sentence no longer says every suspension",
    sec("7.2")[2].includes(L5) && !/Every suspension ends at 11:59 PM/.test(sec("7.2")[2]));
  A(fmt + ": Rule 1.3 paragraph 5 keeps staff out of trade request messages and their history", sec("1.3")[4].includes(L3)
    && sec("1.3")[4].includes("and the commissioners, and league staff other than on a trade request, may read them."));
  /* v4.93 (commissioner, 2026-12-01: "Reword the rule"): the hold v4.92 kept ended; paragraph 2 now says what the tools refuse */
  A(fmt + ": Rule 7.1 paragraph 2 says the tools refuse an involved official's ruling where they can tell", /Where the league's tools can tell that an official is involved/.test(sec("7.1").join(" ")) && !/do not stop an official mechanically/.test(sec("7.1").join(" ")));
}
const s2 = R("src/s2/js/rulebook.js");
A("the Season 2 site's copy is rebuilt", s2.includes(L1) && s2.includes(L5) && s2.includes(L3));

console.log("\n4. The site, the job and the classic copy");
const desk = R("src/s2/js/pages/desk.js"), sched = R("jobs/discord-scheduler.js"), hub = R("src/live/part6_hub.js"), classic = R("src/live/part_live.js");
A("L2: a non-commissioner is offered no Lift or Extend on a staff member's or a commissioner's record (Withdraw on a warning they gave stays)",
  desk.includes("var office = staffRole(p) || (LV.staff || []).some(function (x) { return x.id === p.id; });")
  && desk.includes("(cm || (p.id !== myId() && (!office || mine(r))))") && desk.includes("canSusp && (cm || (p.id !== myId() && !office))"));
A("L4: the casework nudge skips any case routed to a club", sched.includes("&or=(route.is.null,route.neq.manager)&select=id,subject,type,assigned_to"));
A("L8: the broad ping branch and its advice are gone", !/opts\.ping/.test(sched) && !/Pass \{ ping: true \} only when/.test(sched));
A("L8: the classic copies say discipline may be appealed at any time and a lift does not say served",
  !/appeals within 48 hours \(Rule 7\.6\)/.test(hub) && !/Appeals within 48 hours of a ruling/.test(hub) && !/The record stays on their profile as served/.test(classic));
A("L8: the v4.87 and v4.91 records say they were applied", /-- Applied as migration v487_season_flip_serves_none/.test(R("sql/2026-12-01-season-flip-serves-none-v487.sql"))
  && /-- Applied as migration v491_private_ban_grounds/.test(R("sql/2026-12-01-private-ban-grounds-v491.sql")));

console.log("\n5. The changelog");
const log = rb.changelog.find((e) => e.version === "4.92");
A("v4.92 (found by version), plain words, no dashes", log && log.dateIso === "2026-12-01" && [log.summary].concat(log.items).every((t) => !/—|–| - /.test(t)));
A("...with the three corrections to v4.87 and v4.89", log && log.items.some((i) => /^Corrections to earlier notes\./.test(i) && /v4\.87: before v4\.84/.test(i)
  && /a commissioner still sees Lift on their own record/.test(i) && /a member who is not on the league staff starts unassigned/.test(i)));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
