/* v5.06 (2026-12-03): FIX FIRST of the independent review of v4.97 to v5.03 (commissioner: "Yes, send all"). Pins the SQL
   record and its rolled-back rehearsal (trade requests that could never close and the filer's withdrawal, the expulsion
   appeal's mark, a club's filings in a seat's inbox, the extender, the ban at every door, ban_player's safeguards), the
   site (ban screen, inbox, Staff Desk), the two Netlify functions, the rulebook (Rules 2.3, 7.2 and 7.6, rendered) and the
   changelog entry, found by version.
   Run: node tools/fix-first-v506.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

console.log("\n1. The SQL record");
const rec = R("sql/2026-12-03-fix-first-v506.sql"), reh = R("sql/2026-12-03-fix-first-v506.rehearsal.sql");
const body = rec.slice(rec.indexOf("create or replace function public._club_this_season"));
A("the record quotes the go-ahead and names what is held", flat(rec).includes('"Yes, send all"') && /Held, and not touched here: the rest of db\/s2-deadline/.test(flat(rec)));
A("every anchor is matched exactly once", body.includes("if n <> 1 then raise exception 'v5.06: anchor % in % matched % times'") && (body.match(/\$o\$/g) || []).length >= 46);
A("R5 counts only the open request with the club the player is on, this season", body.includes("and a.season_id = public.current_season_id() and a.team_id = public._club_this_season(p_profile)")
  && body.includes("if public._open_trade_request(new.profile_id, null) is not null then") && body.includes("new.team_id := public._club_this_season(new.profile_id);"));
A("the filer withdraws their own open request, with a statement, and the seats are told", body.includes("create or replace function public.withdraw_trade_request(p_request uuid)")
  && body.includes("'Only the player who filed a trade request may withdraw it (Rule 2.3).'") && body.includes("'Trade request withdrawn'")
  && body.includes("grant execute on function public.withdraw_trade_request(uuid) to authenticated;") && body.includes("if new.profile_id is distinct from (select auth.uid()) then"));
A("a reply never leaves two open requests", body.includes("and public._open_trade_request(r.profile_id, new.request_id) is null)) then"));
A("the expulsion appeal is marked with the ban it contests, one per ban by index", body.includes("new.appeal_of := (select bp.banned_at from public.profiles bp where bp.id = new.profile_id and bp.banned);")
  && body.includes("create unique index if not exists action_requests_one_expulsion_appeal") && body.includes("if new.suspension_id is null and new.appeal_of is not null then"));
A("a seat's reply on the club's filing reaches the office, and seats read this season's filings only",
  body.includes("v_club_side := new.author_id = r.profile_id") && body.includes("and public.is_gm_of(team_id) and (season_id = (select public.current_season_id()))));")
  && body.includes("and public.is_gm_of(r.team_id) and r.season_id = (select public.current_season_id()))"));
A("the extender keeps extend and lift and never decides the appeal of their extension", body.includes("'You imposed this extension, so another official decides its appeal (Rule 7.6).'")
  && body.includes("and a.target_id = new.suspension_id::text and a.actor = auth.uid() and a.created_at = new.appeal_of) then") && body.includes("raise exception 'v5.06 check: _official_involved_in_suspension still counts the extender'"));
A("the ban reaches every door", body.includes("and ((p.role = 'commissioner' and not p.banned)") && body.includes("and ((role = 'commissioner' and not banned)")
  && body.includes("where id = p_profile and role = 'commissioner' and not banned") && body.includes("where role = 'commissioner' and not banned /* v5.06")
  && body.includes("and role = 'commissioner' and not banned) then return 'office'") && body.includes("or (select public.is_staff())"));
A("guard_profile_role refuses the expelled member before the trusted return", (() => { const i = body.indexOf("$n$raise exception 'Your access to the league has been revoked"); const j = body.indexOf("if public.trusted_writer() or public.is_commissioner() then return new; end if;$n$"); return i > 0 && j > i; })());
A("ban_player refuses the caller and the last commissioner not expelled", body.includes("'A commissioner may not expel themselves (Rule 7.2).'")
  && body.includes("'That would leave the league with no commissioner who is not expelled (Rule 7.2).'") && body.includes("where role = 'commissioner' and not banned) <= 1 then"));
A("the rate refusal loses its em dash, written by code point in the anchor", body.includes("'You''re filing requests too quickly $o$ || chr(8212) || $o$ please wait") && body.includes("'You''re filing requests too quickly. Please wait a few minutes and try again.'"));
A("new definer functions run with an empty search path; internal helpers are revoked", (body.match(/security definer set search_path to ''/g) || []).length >= 4
  && body.includes("revoke all on function public._club_this_season(uuid) from public, anon, authenticated;") && body.includes("revoke all on function public._open_trade_request(uuid, uuid) from public, anon, authenticated;"));
A("nothing posts at apply time", !/discord_http_post|insert into public\.discord_dms/.test(body));
A("no dashes in the record or the rehearsal", !DASHES.test(rec) && !DASHES.test(reh));

console.log("\n2. The rehearsal");
const between = reh.slice(reh.indexOf("-- >>> record\n") + "-- >>> record\n".length, reh.indexOf("-- <<< record\n"));
A("the rehearsal carries the record byte for byte", between === body, between.length + " vs " + body.length);
A("probes run as the roles that call each door", reh.includes("execute 'set local role authenticated';") && reh.includes("pg_temp.rh_as(bs)") && reh.includes("pg_temp.rh_as(cm)"));
A("R2 checks what must keep working", reh.includes("pg_temp.rh_opposite()") && reh.includes("a reply reopens the decided request"));
A("the rehearsal ends in an uncaught raise and never commits",
  reh.trimEnd().split("\n").pop() === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("both files record the result, every hole closed", [rec, reh].every((s) => flat(s).includes("R2 TR5 a new request beside last season's open one went in")
  && flat(s).includes("SWB an expelled member switches their Discord account refused 42501") && flat(s).includes("BC an expelled commissioner holds the draft department false")
  && !/filled in after the run/.test(s)));

console.log("\n3. The site and the Netlify functions");
const live = R("src/s2/js/live.js"), inbox = R("src/s2/js/inbox.js"), desk = R("src/s2/js/pages/desk.js");
const ing = R("netlify/functions/ingest-stats.js"), pick = R("netlify/functions/pickup-import.js");
A("the ban screen reads this ban's appeal by its mark", live.includes('sb.from("profiles").select("banned_at").eq("id", uid).maybeSingle()') && live.includes('.eq("appeal_of", at)')
  && live.includes("action_requests_one_expulsion_appeal: \"You have already appealed this expulsion."));
/* v5.57 (ninth review of v5.57): the withdrawal names the member who pressed (opts.as) */
A("the inbox draws a club filing under its filer and offers Withdraw on one's own open trade request",
  live.includes('+ ",profile_id", THREAD_COLS') && inbox.includes("author_id: i.rec.profile_id || me") && inbox.includes("m.author_id !== c.profile_id")
  && inbox.includes('S2.write("withdraw_trade_request", { p_request: i.rec.id }, { as: who })') && inbox.includes("function withdrawHtml(i)"));
A("the Staff Desk reads the expulsion appeal's mark", desk.includes('function expulsionAppeal(a) { return !!a && a.type === "appeal" && !a.suspension_id && !!a.appeal_of; }')
  && desk.includes("team_id,appeal_of,"));   /* v5.07 adds requested_ea_id after it */
A("ingest-stats and pickup-import refuse an expelled caller", ing.includes('select=role,banned&limit=1') && ing.includes('prof[0].role === "commissioner" && !prof[0].banned')
  && pick.includes("select=banned&limit=1") && pick.includes("if (who.banned) return reply("));
A("the grant audit lists the new client door", R("tools/sql/grant-audit.sql").includes("'withdraw_trade_request'"));

console.log("\n4. The rulebook and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const s = (id) => (ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections).find((x) => x.id === id) || { paragraphs: [] }).paragraphs.join(" ");
A("Rule 2.3: one open request with the current club this season, and the withdrawal", s("2.3").includes("one (1) open trade request at a time with the club they are rostered on in the current season")
  && s("2.3").includes("The player who filed a request may withdraw it at any time before it is decided.") && !s("2.3").includes("A player may have one open trade request at a time, and may file another once the front office has resolved or denied it."));
A("Rule 7.6: the extender never decides the appeal of the extension", s("7.6").includes("the official who extended a suspension never decides the appeal of that extension"));
A("Rule 7.2: no self-expulsion, never the last commissioner", s("7.2").includes("A commissioner may not expel themselves, and no expulsion may leave the league without a commissioner who is not expelled."));
A("the Season 2 site's copy is rebuilt", R("src/s2/js/rulebook.js").includes("The player who filed a request may withdraw it at any time before it is decided."));
const log = rb.changelog.find((e) => e.version === "5.06");
A("v5.06 (found by version), plain words, no dashes, the rules named", log && log.dateIso === "2026-12-03" && [log.summary].concat(log.items).every((t) => !DASHES.test(t) && !/ - /.test(t))
  && log.items.some((i) => i === "Rules 2.3, 7.2 and 7.6."));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
