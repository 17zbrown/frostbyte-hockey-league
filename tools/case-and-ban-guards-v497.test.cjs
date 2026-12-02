/* v4.97 (2026-12-02): the security and data holes a read-only review of v4.91 to v4.93 put first. Commissioner: "Yes, send
   all". Pins the SQL record and its rolled-back rehearsal (ban_player's one door, guard_case_fields for office staff, an
   expelled member's self-edits, is_commissioner reading the ban, a member's case under the current season), the Staff
   Desk reading office casework by route, the #/case page waiting for the session and signing a guest in there, Rule 7.2
   in the rendered book and the Season 2 copy, and the changelog entry, found by version.
   Run: node tools/case-and-ban-guards-v497.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

console.log("\n1. The SQL record");
const rec = R("sql/2026-12-02-case-and-ban-guards-v497.sql"), reh = R("sql/2026-12-02-case-and-ban-guards-v497.rehearsal.sql");
const body = rec.slice(rec.indexOf("do $patch$"));
A("the record says it shipped as v4.97 though applied as v495_case_and_ban_guards", /Shipped as v4\.97: a parallel session pushed v4\.95 and v4\.96/.test(rec) && /Applied as migration v495_case_and_ban_guards/.test(rec));
A("the record quotes the go-ahead and names what is held", flat(rec).includes('"Yes, send all"') && /Held, and not touched here: the rest of db\/s2-deadline/.test(flat(rec)));
A("four anchors, each matched exactly once, and the three lists must be the same length",
  (body.match(/\$o\$/g) || []).length === 8 && body.includes("if n <> 1 then raise exception 'v4.95: anchor % in % matched % times'")
  && body.includes("raise exception 'v4.95: % functions, % anchors, % replacements'"));
const newBan = body.slice(body.indexOf("v_new text[]"), body.indexOf("$n$,", body.indexOf("v_new text[]")));
A("ban-grounds 0: ban_player keeps only the one door; no seat, roster or contract clean-up of its own",
  newBan.includes("perform public._remove_for_discipline(p_profile, 'banned');") && !/delete from public\.roster_spots|update public\.teams|update public\.contracts/.test(newBan)
  && body.includes("raise exception 'v4.95 check: ban_player still has its own clean-up'"));
A("critic 0: anyone but a commissioner changes only the decision, and office staff also who works the case",
  body.includes("if (to_jsonb(new) - 'status' - 'response' - 'updated_at' - 'assigned_to' - 'assigned_at')\n     is distinct from (to_jsonb(old) - 'status' - 'response' - 'updated_at' - 'assigned_to' - 'assigned_at') then")
  && body.includes("A case''s filer, kind, positions, target and words are fixed once it is filed. A commissioner can correct them."));
A("...and the v4.92 non-office lock stays after it", body.includes("  end if;\n  /* v4.92 (review of v4.89, L4): anyone who is not office staff$n$"));
A("ban-grounds 2: an expelled member's self-edit is refused after the commissioner and job exemption",
  body.includes("  if public.trusted_writer() or public.is_commissioner() then return new; end if;\n  /* v4.95 (review of v4.93, ban-grounds 2)")
  && body.includes("  if old.banned and old.id = (select auth.uid()) then\n    raise exception 'Your access to the league has been revoked, so your profile cannot be changed (Rule 7.2).' using errcode = '42501';"));
A("ban-grounds 2: the past sign-ups match is NOT done, and the record says why (the hacked-account recipe)",
  !/season_registration_removals x/.test(body) && /NOT done: the review also suggested that _filing_bar match/.test(flat(rec)) && /merge-jugg-accounts\.sql/.test(rec));
A("ban-grounds 3: is_commissioner reads the ban, search_path '', CREATE OR REPLACE keeps anon EXECUTE",
  body.includes("create or replace function public.is_commissioner()") && body.includes("set search_path to ''")
  && body.includes("select exists (select 1 from public.profiles where id = auth.uid() and role = 'commissioner' and not banned);")
  && !/drop function[^;]*is_commissioner/i.test(body) && body.includes("has_function_privilege('anon', 'public.is_commissioner()', 'execute')"));
A("F2: a trade request is the current season's, and a non-office filer's season is the current one",
  body.includes("  if new.type = 'trade_request'\n     or not (public.is_commissioner() or (public.is_staff() and not public.is_media_only_staff((select auth.uid())))) then\n    new.season_id := public.current_season_id();\n  else\n    new.season_id := coalesce(new.season_id, public.current_season_id());"));
A("nothing posts at apply time, and no dormant Rule 7.8 work is touched", !/discord_http_post|insert into public\.discord_dms|abandonment/.test(body.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*/g, "")));
A("no dashes in the record", !DASHES.test(rec) && !DASHES.test(reh));

console.log("\n2. The rehearsal");
const between = reh.slice(reh.indexOf("-- >>> record\n") + "-- >>> record\n".length, reh.indexOf("-- <<< record\n"));
A("the rehearsal carries the record byte for byte", between === body, between.length + " vs " + body.length);
A("R0 shows every hole open first", reh.includes("if got <> 'a ban took the Season 1 spot true, closed the stint as banned 1, wrote a club notice 1; a staffer changed the filer 1,"));
A("R2 checks the opposite cases too", reh.includes("the Season 2 sign-up withdrawn true and archived true") && reh.includes("marks it reviewing 1, takes it true; the commissioner corrects the kind 1")
  && reh.includes("a commissioner edits it 1, a member who is not banned edits their own 1") && reh.includes("another commissioner passes true and lifts it true")
  && reh.includes("a staffer''s keeps Season 1 true"));
A("the rehearsal ends in an uncaught raise and never commits",
  reh.trimEnd().split("\n").pop() === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("the rehearsal names no member", !/'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'/.test(reh));
A("both files record the result", [rec, reh].every((s) => flat(s).includes("R2 ban-grounds 0 the Season 1 spot kept true, the Season 1 stint still open true, club notices 0")
  && flat(s).includes("F2 a trade request naming Season 1 42501") && !/filled in after the run/.test(s)));

console.log("\n3. The site");
const core = R("src/s2/js/core.js"), desk = R("src/s2/js/pages/desk.js"), live = R("src/s2/js/live.js"), classic = R("src/live/part_live.js");
const casePage = core.slice(core.indexOf('S2.page("case", {'), core.indexOf("/* ---------- old addresses"));
A("site-book-tests 1: #/case waits while the role is the first paint's guess, and never sends a reader to #/you",
  casePage.includes("      if (S2.roleGuessed) return;\n      if (!me) {") && !/location\.replace\("#\/you"\)/.test(casePage));
A("trade-requests 1: a settled guest signs in on #/case itself", casePage.includes('<h1 class="t-large">Sign in to open this case</h1>') && casePage.includes("if (S2.signIn) S2.signIn();")
  && core.includes('function (r) { return caseById(r) || "#/you?tab=inbox&show=cases"; });'));
A("site-book-tests 2: a uuid check, a reader who left is not moved, staff are pointed to the desk, an unlisted club is named",
  casePage.includes("if (!S2.isUuid(id)) { gone(); return; }") && casePage.includes("if (!here()) return;") && casePage.includes('var here = function () { return S2.parse().name === "case"; };')
  && casePage.includes("The league office's cases are on the Staff Desk.") && casePage.includes("the season on screen does not list"));
A("live-state 0: the Staff Desk reads office casework by route, not by kind",
  desk.includes('.or("route.is.null,route.neq.manager")') && desk.includes('function staffCase(a) { return !!a && a.route !== "manager"; }') && !/staffType|neq\("type", "trade_request"\)/.test(desk));
A("an expelled member's sign-in sends no profile refresh, on either site",
  live.includes("if (!patch || (A.profile && A.profile.banned)) return;") && classic.includes("if (idPatch && !(CG.auth.profile && CG.auth.profile.banned)){"));
const ui = R("tools/ui/aliases.test.cjs");
A("the UI suite opens #/case the real way (page: false) for a member and a guest", (ui.match(/\{ page: false \}/g) || []).length >= 2 && ui.includes("v4.97: a guest opening #/case stays on the case"));

console.log("\n4. The rulebook and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const T1 = "A season already completed keeps its rosters and records as they stood when it ended.";
const T2 = "An expelled member may not change their league profile while the expulsion stands, and an expelled commissioner holds no commissioner power while it stands.";
for (const fmt of ["basic", "full"]) {
  const s72 = (ctx.CG.rulebookForFormat(rb, fmt).chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((s) => s.id === "7.2") || { paragraphs: [] }).paragraphs.join(" ");
  A(fmt + ": Rule 7.2 keeps a completed season's rosters and bars an expelled member's edits and commissioner powers", s72.includes(T1) && s72.includes(T2));
}
A("the Season 2 site's copy is rebuilt", R("src/s2/js/rulebook.js").includes(T1) && R("src/s2/js/rulebook.js").includes(T2));
const log = rb.changelog.find((e) => e.version === "4.97");
A("v4.97 (found by version), plain words, no dashes, Rule 7.2", log && log.dateIso === "2026-12-02" && [log.summary].concat(log.items).every((t) => !DASHES.test(t) && !/ - /.test(t))
  && log.items.some((i) => i === "Rule 7.2."));
A("the entry names no member", log && !/Jugg|hacked/i.test(JSON.stringify(log)));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
