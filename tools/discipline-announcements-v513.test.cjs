/* v5.13 (2026-12-05): a suspension from play, an expulsion and the lifting of an expulsion are announced in #league-moves.
   Commissioner: "Add suspension announcements to be sent to the #league-moves channel", and of the other events, only
   "Expulsions (bans)"; then, asked about a suspension vacated on appeal: "Leave the post up, and an overturned ruling from
   an appeal shall also be posted in the league-moves channel". Also pins the review's fixes (the quiet expulsion switch
   for a hacked account, the Rule 2.5 door, audit rows for every quiet skip, a post door that never raises, the gamertag
   beside an expelled member's pill, the confirm dialogs, the grant audit's list). Pins the SQL record and its rolled-back rehearsal (the two triggers and the cases they leave out,
   the webhook read inside the database, flags 4, no pings, no written grounds, the once-only claim on discord_post_log,
   the revokes), the headings shared with the public record, Rule 7.2 in the rendered book (basic and full) and the
   Season 2 copy, and the changelog entry, found by version.
   Run: node tools/discipline-announcements-v513.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

console.log("\n1. The SQL record");
const REC = "sql/2026-12-05-discipline-announcements-v513.sql";
const rec = R(REC), reh = R(REC.replace(/\.sql$/, ".rehearsal.sql"));
const M = "\n-- record body\n";
const body = rec.slice(rec.indexOf(M) + 1);
const fnText = (name) => { const i = body.indexOf("create or replace function public." + name + "("); return i < 0 ? "" : body.slice(i, body.indexOf("end $fn$;", i) + 9); };
const post = fnText("_league_moves_post"), susp = fnText("announce_suspension_move"), expel = fnText("announce_expulsion_move");
const lenf = fnText("_league_moves_len"), over = fnText("_announce_suspension_overturn"), overTrg = fnText("announce_overturn_move");
A("the record has its body marker exactly once and six functions", rec.split(M).length === 2 && post && susp && expel && lenf && over && overTrg);
A("the record quotes the overturn ruling", flat(rec).includes('"Leave the post up, and an overturned ruling from an appeal shall also be posted in the league-moves channel"')
  && over.includes('"Leave the post up, and an overturned ruling from an appeal shall also be posted in the league-moves channel"'));
A("the record quotes the request and the choice", flat(rec).includes('"Add suspension announcements to be sent to the #league-moves channel"') && flat(rec).includes('"Expulsions (bans)"'));
A("the record quotes Rule 7.2's limit on the public record", flat(rec).includes("whether it is running or served; the written grounds are shown only to the member and to league staff"));

console.log("\n2. Where it hooks: one definition every door reaches");
A("a suspension posts from AFTER INSERT on public.suspensions",
  body.includes("create trigger announce_suspension_move_trg after insert on public.suspensions\n  for each row execute function public.announce_suspension_move();"));
A("an expulsion and its lift post from AFTER UPDATE OF banned on public.profiles, only when the value flips",
  body.includes("create trigger announce_expulsion_move_trg after update of banned on public.profiles\n  for each row when (old.banned is distinct from new.banned) execute function public.announce_expulsion_move();"));
A("an overturn posts from the lift (AFTER UPDATE OF status on suspensions) and from the grant (AFTER UPDATE OF status, last_decision on an appeal)",
  body.includes("create trigger announce_overturn_move_trg after update of status on public.suspensions\n  for each row when (new.status = 'lifted' and old.status is distinct from new.status) execute function public.announce_overturn_move();")
  && body.includes("create trigger announce_overturn_move_trg after update of status, last_decision on public.action_requests\n  for each row when (new.type = 'appeal' and new.suspension_id is not null and (new.status = 'resolved' or new.last_decision = 'resolved')")
  && overTrg.includes("perform public._announce_suspension_overturn(new.id);") && overTrg.includes("perform public._announce_suspension_overturn(new.suspension_id);"));
A("only the four new triggers are dropped (to be re-created); no table, function or other trigger is dropped",
  (body.match(/\bdrop\b/gi) || []).length === 4 && body.includes("drop trigger if exists announce_suspension_move_trg on public.suspensions;")
  && body.includes("drop trigger if exists announce_expulsion_move_trg on public.profiles;")
  && body.includes("drop trigger if exists announce_overturn_move_trg on public.suspensions;")
  && body.includes("drop trigger if exists announce_overturn_move_trg on public.action_requests;"));
A("notify_suspension, notify_ban_event, ban_player, unban_player, lift_suspension and the appeal guards are not redefined",
  !/create (or replace )?function public\.(notify_suspension|notify_ban_event|ban_player|unban_player|lift_suspension|link_appeal|guard_appeal_decider)\(/.test(body));

console.log("\n3. What posts, and what never does");
A("excluded: a formal warning, a staff-duties-only suspension, a row that is not active, a departure suspension",
  susp.includes("if new.mode = 'warning'") && susp.includes("or new.scope not in ('play', 'both')")
  && susp.includes("or new.status <> 'active'") && susp.includes("or coalesce(new.grounds, '') = 'departure'"));
A("excluded: a suspension with no venue (the Rule 2.5 contract door), with a v5.13 comment naming the door",
  susp.includes("     or new.venue is null\n") && /v5\.13 \(review, item 2\)[\s\S]*enforce_unsigned_contracts/.test(susp));
A("the no-heading branch is gone: every post has a heading line", !susp.includes("when v_head is not null")
  && susp.includes("|| case when cardinality(new.reason_codes) > 1 then ' Headings: ' else ' Heading: ' end || v_head || '.');"));
A("excluded: the dormant Rule 7.8 work", susp.includes("or coalesce(current_setting('app.abandonment_ruling', true), '') = '1' then"));
const QUIET = "perform public.log_admin_action('league_moves_post_skipped', 'discord_post', 'suspension:' || new.id,\n      jsonb_build_object('why', 'app.mgmt_quiet is on'));";
A("a quiet run (app.mgmt_quiet) posts nothing and leaves a league_moves_post_skipped audit row naming the reason, on every trigger",
  susp.includes("if coalesce(current_setting('app.mgmt_quiet', true), '') = 'on' then") && susp.includes(QUIET)
  && expel.includes("when coalesce(current_setting('app.mgmt_quiet', true), '') = 'on' then 'app.mgmt_quiet is on' end;")
  && over.includes("jsonb_build_object('why', 'app.mgmt_quiet is on')"));
A("the comment says who sets app.mgmt_quiet: only _close_club_season, which saves and restores it",
  flat(rec).includes("Only _close_club_season sets it, and it saves and restores it") && susp.includes("set only by _close_club_season, which saves and restores it")
  && !flat(rec).includes("so a commissioner-ordered records fix stays quiet"));
A("the quiet expulsion switch: app.quiet_expulsion = 'on' posts nothing and is logged; documented in the header with the set_config line",
  expel.includes("v_why := case when coalesce(current_setting('app.quiet_expulsion', true), '') = 'on' then 'app.quiet_expulsion is on'")
  && expel.includes("perform public.log_admin_action('league_moves_post_skipped', 'discord_post',")
  && rec.includes("--   perform set_config('app.quiet_expulsion', 'on', true);\n-- before ban_player(old)") && flat(rec).includes("merging-member-accounts.md"));
A("an expulsion lift posts only when its expulsion was announced (lifting a ban from before v5.13 posts nothing)",
  expel.includes("if exists (select 1 from public.discord_post_log l where l.kind = 'league_moves' and l.ref = 'expelled:' || v_ref) then"));
A("on an UPDATE of suspensions only the lift-to-overturn trigger fires; an extension or a served row posts nothing",
  (body.match(/after update[^;]*on public\.suspensions/gi) || []).length === 1 && /after update of status on public\.suspensions\n  for each row when \(new\.status = 'lifted'/.test(body)
  && !/after insert or update[^;]*on public\.suspensions/i.test(body));
A("overturned on appeal: lifted, an appeal of it granted (lift_suspension's v5.09 test), and its start announced; else nothing",
  over.includes("if s.id is null or s.status <> 'lifted' then return false; end if;")
  && over.includes("select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = p_id\n                  and (a.status = 'resolved' or a.last_decision = 'resolved')")
  && over.includes("select 1 from public.discord_post_log l where l.kind = 'league_moves' and l.ref = 'suspension:' || p_id"));
A("the overturn post: member, club, the suspension's length, overturned on appeal (Rule 7.6), claimed once as suspension_overturned:<id>",
  over.includes("return public._league_moves_post('suspension_overturned:' || p_id,") && over.includes("'↩️ ' || public._mention(s.profile_id)")
  && over.includes("case when s.team_id is not null then ' of ' || public._team_tag(s.team_id) else '' end")
  && over.includes("|| ': the suspension ' || public._league_moves_len(s) || ' is overturned on appeal (Rule 7.6).');")
  && !/s\.reason(?![_a-z])/.test(over));
A("the expulsion lift says overturned on appeal when the ban's own marked appeal is granted, else lifted",
  expel.includes("a.suspension_id is null and a.appeal_of = old.banned_at") && expel.includes("then '↩️ The expulsion of ' || v_who || ' is overturned on appeal (Rule 7.6).'")
  && expel.includes("else '↩️ The expulsion of ' || v_who || ' is lifted (Rule 7.2).' end);"));
A("the expulsion post fires on a flip to true, the lift post on a flip to false",
  expel.includes("if new.banned and not old.banned then") && expel.includes("elsif old.banned and not new.banned then")
  && expel.includes("'🚫 ' || v_who || ' is expelled from the league (Rule 7.2).'"));
A("the expelled member's pill carries the gamertag in bold beside it (a non-member's pill can render as an unknown user)",
  expel.includes("v_who := public._mention(new.id);") && expel.includes("if v_who like '<@%' then v_who := v_who || ' (**' || coalesce(nullif(new.gamertag, ''), 'a member') || '**)'; end if;"));

console.log("\n4. What a post says (Rule 7.2: length and headings, never the written grounds)");
A("the suspension post never reads the written grounds (suspensions.reason holds the labels AND the grounds)",
  !/new\.reason(?![_a-z])/.test(susp) && susp.includes("public.conduct_reason_text(new.reason_codes, null)"));
A("the expulsion post never reads the ban's grounds or who banned", !/ban_reason|banned_by/.test(expel) && !/ban_reason|banned_by/.test(post));
A("the member through public._mention (pill if linked, else bold gamertag); the club through public._team_tag from team_id",
  susp.includes("public._mention(new.profile_id)") && susp.includes("case when new.team_id is not null then ' of ' || public._team_tag(new.team_id) else '' end"));
A("the length: games, a date at 11:59 PM Eastern, or the season wording notify_suspension uses; one definition for both posts",
  lenf.includes("when 'games' then 'for ' || coalesce(s.games_total::text, '?') || ' game'")
  && lenf.includes("to_char(s.ends_at at time zone 'America/New_York', 'FMDay, FMMonth FMDD, YYYY')") && lenf.includes("' at 11:59 PM Eastern'")
  && lenf.includes("'for the rest of Season ' || v_snum || ' and all of Season ' || s.until_season") && lenf.includes("'for all of Season ' || v_snum")
  && susp.includes("|| ' is suspended ' || public._league_moves_len(new) || ' (Rule 7.2).'") && !/v_snum/.test(susp));
/* the heading fallback is the public record's: CG.suspensionHeadings (src/live/part5a_public.js) */
const pub = R("src/live/part5a_public.js");
const h0 = pub.indexOf("CG.suspensionHeadings = function"), hd = pub.slice(h0, pub.indexOf("\n};", h0));
A("the heading fallback words are the public record's (CG.suspensionHeadings)",
  hd.includes('"Discord conduct"') && hd.includes('"Conduct on the ice"')
  && susp.includes("case new.venue when 'discord' then 'Discord conduct' when 'ice' then 'Conduct on the ice' end"));
A("the label list is the database's one list, the twin of CG.CONDUCT_REASONS", R("src/live/part_live.js").includes("The SQL twin is\n   public.conduct_reasons()"));
A("one heading or several", susp.includes("case when cardinality(new.reason_codes) > 1 then ' Headings: ' else ' Heading: ' end"));

console.log("\n5. The one door to #league-moves");
A("the webhook is read inside the database from discord_transactions_webhook, never written in the record",
  post.includes("select c.value into v_url from public.app_config c where c.key = 'discord_transactions_webhook' and c.value <> '';")
  && !/discord(app)?\.com\/api\/webhooks/.test(rec + reh));
A("the post goes through public.discord_http_post (grant audit check 7), never net.http_post",
  post.includes("perform public.discord_http_post(url := v_url,") && !/net\.http_post/.test(body));
A("flags 4 and no pings", post.includes("body := jsonb_build_object('content', left(p_content, 1900), 'flags', 4,")
  && post.includes("'allowed_mentions', jsonb_build_object('parse', jsonb_build_array())));"));
const claimAt = post.indexOf("insert into public.discord_post_log (kind, ref) values ('league_moves', p_ref) on conflict do nothing;");
A("exactly once: a claim on discord_post_log before the enqueue; no claim taken, no post",
  claimAt > 0 && claimAt < post.indexOf("perform public.discord_http_post(") && post.includes("get diagnostics v_claimed = row_count;")
  && post.includes("if v_claimed = 0 then return false; end if;"));
A("one reference per event: the suspension's id; the expulsion and its lift by the ban's banned_at",
  susp.includes("perform public._league_moves_post('suspension:' || new.id,")
  && expel.includes("'expelled:' || new.id || ':' || extract(epoch from coalesce(new.banned_at, now()))")
  && expel.includes("v_ref := new.id || ':' || extract(epoch from coalesce(old.banned_at, now()));")
  && expel.includes("perform public._league_moves_post('expulsion_lifted:' || v_ref,"));
A("never raises: a call with no reference or message is logged as league_moves_post_skipped and returns false",
  !/raise\s+exception/i.test(post) && post.includes("if p_ref is null or p_content is null then\n    perform public.log_admin_action('league_moves_post_skipped', 'discord_post', coalesce(p_ref, '(no reference)'),")
  && body.includes("or d ~ 'net\\.http_post' or d ~* 'raise\\s+exception' then"));
A("a missing webhook is recorded in admin_audit, and takes no claim", post.indexOf("perform public.log_admin_action('league_moves_post_skipped'") > 0
  && post.indexOf("perform public.log_admin_action('league_moves_post_skipped'") < claimAt);
A("no silent catch: the record catches nothing", !/exception\s+when/i.test(body.slice(0, body.indexOf("do $check$"))));

console.log("\n6. Grants and self-checks");
A("every new function is SECURITY DEFINER with an empty search_path",
  [post, susp, expel, lenf, over, overTrg].every((f) => f.includes("\nsecurity definer\nset search_path to ''\n")));
A("every new function is revoked from public, anon and authenticated",
  ["public._league_moves_post(text, text)", "public._league_moves_len(public.suspensions)", "public.announce_suspension_move()",
   "public._announce_suspension_overturn(uuid)", "public.announce_overturn_move()", "public.announce_expulsion_move()"]
    .every((f) => body.includes("revoke all on function " + f + " from public, anon, authenticated;")));
A("no grant to an API role", !/\bgrant\b[^;]*\bto\b[^;]*(anon|authenticated|public)/i.test(body));
A("the self-checks raise on a wrong grant, a wrong trigger, a read of the grounds, a lost exclusion or a lost claim",
  ["an API role or PUBLIC can execute %", "the suspension trigger is missing or wrong", "the expulsion trigger is missing or wrong",
   "the suspension post reads the written grounds", "an excluded case (warning, staff duties, departure, not active, no venue) is not excluded",
   "the quiet skip of a suspension leaves no audit row", "the overturn trigger on suspensions is missing or wrong",
   "the overturn trigger on action_requests is missing or wrong",
   "the overturn post lost its lifted, granted-appeal or announced-start test, or reads the grounds",
   "the expulsion post lost its quiet switch or the lift''s announced-expulsion test",
   "the expulsion post reads the ban''s grounds", "the post door lost its webhook read, claim, flags 4, empty mentions or the no-preview path, or can raise",
   "notify_suspension or notify_ban_event lost its trigger"].every((t) => body.includes("raise exception 'v5.13 check: " + t)));

console.log("\n7. The rehearsal");
const R0 = "-- ===== record (byte for byte from the record's \"-- record body\") =====\n", R1 = "\n-- ===== end of the record =====";
const carried = reh.slice(reh.indexOf(R0) + R0.length, reh.indexOf(R1));
A("the rehearsal carries the record body byte for byte", carried === body, carried.length + " vs " + body.length);
A("one transaction that ends in an uncaught raise", /\nbegin;\n/.test(reh) && reh.trimEnd().endsWith("do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;"));
A("a baseline before the record, then every probe the brief names",
  ["R0 before: a suspension and a ban queued 0 #league-moves posts", "P1 a games suspension queued 1, names the member true, the club true, the games true, the headings true, leaves out the written grounds true, flags 4 true, pings nobody true, one claim 1; posting it again went out false, queued 0; an extension and a lift queued 0",
   "P2 a formal warning went in 1, queued 0", "P3 a suspension from staff duties only went in 1, queued 0", "P4 a departure suspension queued 0",
   "P7 a ban queued 1, says expelled true, leaves out the grounds true; a second ban queued 0; the unban queued 1, says lifted true; claims 1 and 1",
   "P8 under the quiet switch queued 0, recorded the skip 1", "P9 with no webhook queued 0, recorded the skip 1, took no claim true",
   "P10 an appeal granted then the lift queued 1, says overturned true, one claim 1; deciding it again queued 0",
   "P11 a lift then the grant queued 0 then 1, says overturned true", "P12 an appeal denied then an early lift queued 0",
   "P13 a quiet suspension granted on appeal and lifted queued 0", "P14 a Rule 2.5 contract suspension went in 1, queued 0",
   "P15 a quiet expulsion queued 0, recorded the skip 1; its lift queued 0",
   "P16 a ban, its appeal granted, the unban queued 1 then 1, says overturned on appeal true"].every((t) => reh.includes(t)));
A("each probe counts only rows queued after the max(id) it captured, never a plain count by URL",
  !/where url = v_url/.test(reh) && (reh.match(/select coalesce\(max\(id\), 0\) into q0 from net\.http_request_queue;/g) || []).length >= 17
  && !/from net\.http_request_queue where (?!id > q0 and url = v_url)/.test(reh));
A("P5's no-club check compares the exact expected prefix with LIKE", reh.includes("|| ', no club ' || (c like '⛔ ' || public._mention(u1) || ' is suspended through %')") && !reh.includes("position(' of ' in c) = 0"));
A("P14 inserts a Rule 2.5-shaped row (no venue, codes, club or issuer)", reh.includes("insert into public.suspensions (profile_id, reason, mode, season_id, status, until_season)\n      values (u1, 'v513 rehearsal Rule 2.5 contract'"));
A("the webhook is compared, never printed", !/\|\|\s*v_url|v_url\s*\|\||raise[^;]*v_url/.test(reh));

console.log("\n8. Rule 7.2 in the rendered book and the Season 2 copy");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const SENT = "When a suspension from play is imposed, it is announced in the league moves channel of the league Discord with the member's name, the member's club if the member is rostered in the current season, and the suspension's length and headings; the expulsion of a member, and the lifting of an expulsion so announced, are announced there with the member's name. A suspension or an expulsion overturned on appeal is announced there as well, and the earlier announcement of the sanction is not withdrawn. The written grounds of a sanction are not announced.";
for (const fmt of ["basic", "full"]) {
  const book = ctx.CG.rulebookForFormat(rb, fmt);
  const p72 = (book.chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((s) => s.id === "7.2") || { paragraphs: [] }).paragraphs;
  A(fmt + ": Rule 7.2 paragraph 6 announces suspensions from play and expulsions, keeps the public-record limits",
    /* v5.14 (commissioner, 2026-12-05): club abandonment and second-tagging are paragraphs 8 and 9; paragraph 6 keeps its place */
    p72.length === 11 /* v5.20: paragraphs 10 and 11 added */ && p72[5].includes("a suspension vacated on appeal is removed from the public record. " + SENT + " A formal warning is not announced and is seen only by the member and the league office.")
    && !p72[5].includes("rostered in that season") && !p72[5].includes("and neither is a formal warning") && p72[5].split("formal warning").length === 2);
}
A("the sentence is plain: no dashes, American spelling, no pronoun for the member", !DASHES.test(SENT) && !/ - /.test(SENT) && !/\b(he|his|him|she|her)\b/i.test(SENT));
A("the Season 2 site's copy is rebuilt", R("src/s2/js/rulebook.js").includes(SENT));

console.log("\n9. The confirm dialogs, the grant audit and the merge recipe");
const desk = R("src/s2/js/pages/desk.js");
A("the Staff Desk's discipline sheet says a suspension is announced in #league-moves; never on a warning or an extension",
  desk.includes('var LM_SUSP = "A suspension is announced in #league-moves (Rule 7.2); a formal warning is not.";')
  && desk.includes('(kind === "warn" || kind === "extend" ? "" : " " + LM_SUSP),') && desk.includes('posts to the staff channel. " + LM_SUSP'));
A("the ban sheet and approving a new suspension request say it is announced in #league-moves",
  desk.includes('and lose access to the league. " + LM_NEW,') && desk.includes('(q.extends_id ? "" : " " + LM_NEW)')
  && desk.includes('var LM_NEW = "It is announced in #league-moves (Rule 7.2).";'));
A("the grant audit's check 5 lists _league_moves_post among the internal writers", /'notify_commissioners','_league_moves_post',   -- v5\.13: the #league-moves door\n\s+'_place_trade_arrivals','discord_http_post'\)/.test(R("tools/sql/grant-audit.sql")));

console.log("\n10. The changelog");
const log = rb.changelog.find((e) => e.version === "5.13");   /* by version: a later release takes changelog[0] */
A("the changelog has v5.13 (found by version), plain words, no dashes, names #league-moves",
  log && log.dateIso === "2026-12-05" && Array.isArray(log.items) && log.items.length >= 2
  && [log.summary].concat(log.items).every((t) => !DASHES.test(t) && !/ - /.test(t)) && [log.summary].concat(log.items).some((t) => /#league-moves/.test(t))
  && [log.summary].concat(log.items).some((t) => /overturned on appeal/.test(t)));

console.log("\n" + (fail ? "FAIL " + fail + " of " + n : "PASS " + n));
process.exit(fail ? 1 : 0);
