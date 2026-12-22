/* v6.09 (2026-12-22): rule gates for game night, the record and rosters, from the full audit of 2026-12-22.
   The commissioner asked that the site's league operations mirror the rulebook and the rulebook the site. The record
   (sql/2026-12-22-rule-gates-games-v609.sql) closes the small gaps the two-way check found in eleven database
   functions: a guard, a corrected read, a missing audit row or a refusal's text, each by an anchored swap inside the
   live body. The database half is proved by the record's own self-check and by its rolled-back rehearsal. This file
   pins what a later edit of the record could break without anyone noticing:
   1. The database change protocol: every swap anchored on an exact text that must match once, bodies only, a closing
      self-check that raises, a rehearsal that holds the record byte for byte and ends in an uncaught raise.
   2. The writing rules for every word the record adds: no dash, no spaced hyphen, no semicolon in a sentence a
      member or a staffer reads, American spelling, they and them.
   3. What the record may never touch: the functions other live sessions own, and the dormant work of Rule 7.8.
   4. Each fix, finding by finding, and the findings left out on purpose. */
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const ch = (n) => String.fromCharCode(n), EM = ch(0x2014), EN = ch(0x2013), ARROW = ch(0x2192);

const REC = "sql/2026-12-22-rule-gates-games-v609.sql", REH = "sql/2026-12-22-rule-gates-games-v609.rehearsal.sql";
/* review, 2026-12-22: the notice-copy record shipped as v6.04 (sql/2026-12-22-notice-copy-v604.sql on main) while this
   package was written on a branch that still holds it under its placeholder name. The record names the shipped file,
   and this test reads whichever of the two the tree holds. */
const NCF = ["sql/2026-12-22-notice-copy-v604.sql", "sql/2026-12-22-notice-copy-vAUDIT.sql"].find((f) => fs.existsSync(path.join(root, f))) || "sql/2026-12-22-notice-copy-v604.sql";
const rec = R(REC), reh = R(REH);
const sqlOf = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");
/* the swaps, as the record lists them: (order, function, finding, $o$old$o$, $n$new$n$) */
const rows = [];
const rowRe = /\n  \((\d+), '(public\.([a-z0-9_]+)\([a-z0-9_ ,\[\]]*\))', '(mirror-[a-z0-9-]+)', \$o\$([\s\S]*?)\$o\$, \$n\$([\s\S]*?)\$n\$\)(?=[,;]\n)/g;
let m;
while ((m = rowRe.exec(rec))) rows.push({ ord: +m[1], fn: m[2], name: m[3], finding: m[4], old: m[5], new: m[6] });
const fns = Array.from(new Set(rows.map((r) => r.fn)));
const of = (name) => rows.filter((r) => r.name === name);
const one = (name) => (of(name).length === 1 ? of(name)[0] : { old: "", new: "", finding: "" });
const head = rec.slice(0, rec.indexOf("set local lock_timeout")), i0 = rec.indexOf("insert into pg_temp.rule_gates_rows"), i1 = rec.indexOf("-- 2) every patched function");
const around = sqlOf(rec.slice(0, i0) + rec.slice(i1));          // every statement but the rows
const bare = around.replace(/'(?:[^']|'')*'/g, "''");          // ...with its quoted strings emptied: the self-check lists quote fragments of the functions
const pre = rec.slice(rec.indexOf("do $pre$"), rec.indexOf("end $pre$;")), patch = rec.slice(rec.indexOf("do $patch$"), rec.indexOf("end $patch$;")), chk = rec.slice(rec.indexOf("do $chk$"), rec.indexOf("end $chk$;"));
/* what a row adds: its comments and its quoted strings, as a reader of the function or of a refusal would see them */
const comments = (s) => (s.match(/\/\*[\s\S]*?\*\//g) || []).concat(s.split("\n").filter((l) => /^\s*--/.test(l)));
const strings = (s) => (s.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*--/.test(l)).join("\n").match(/'(?:[^']|'')*'/g) || []).map((x) => x.slice(1, -1).replace(/''/g, "'"));
const added = (r) => strings(r.new).filter((x) => strings(r.old).indexOf(x) < 0);
const RULING = "This game carries a forfeit or void ruling. Only a commissioner can change it: report the mistake to the commissioners from the game.";
const MINE = ["mirror-gamenight-2", "mirror-record-3", "mirror-record-5", "mirror-roster-1", "mirror-roster-14", "mirror-gamenight-v1", "mirror-gamenight-v2", "mirror-gamenight-v3", "mirror-gamenight-v5", "mirror-roster-v3"];
/* other live sessions own these (the audit's hand-over, 2026-12-22) */
const OWNED = ["available_for_game", "market_pool_request_asked", "market_pool_request_counts", "playoff_eligibility_board", "_rostered_at_deadline",
  "_post_lock_notices", "_post_lineup_notice", "set_game_lineup", "award_eligible", "clear_game_lineup"];

console.log("1. The database change protocol");
A("the header says why, quotes the commissioner's ruling on forfeits, and keeps the house rules: no dash, no spaced hyphen",
  head.includes("asked that the site's league operations mirror the rulebook") && head.includes("\"Do not allow a staffer to undo any") && head.includes("forfeits, if there is a mistake entered by staff, a commissioner must be notified to step in to")
  && !head.includes(EM) && !head.includes(EN) && !head.includes(ARROW) && !/ - /.test(head));
A("the header names every finding of the package, the ones fixed and the ones left out",
  MINE.concat(["mirror-roster-5", "mirror-gamenight-10", "mirror-record-v5", "mirror-roster-v1"]).every((id) => new RegExp("--   " + id + "\\s").test(head)));
A("the record opens with a two second lock timeout, and its only tables are two temporary ones dropped at commit",
  around.trim().indexOf("set local lock_timeout = '2s';") === 0 && count(around, "create temp table") === 2 && count(around, "on commit drop") === 2
  && !/create\s+table/i.test(around));
A("the rows parse, numbered 1 to 12 with no gap, and the patch refuses any other count of rows or of functions",
  rows.length === 12 && fns.length === 11 && rows.every((r, i) => r.ord === i + 1) && count(rec, "$o$") === 2 * rows.length && count(rec, "$n$") === 2 * rows.length
  && patch.includes("if v_rows <> " + rows.length + " or v_fns <> " + fns.length + " or "), rows.length + " rows, " + fns.length + " functions");
A("every row has an old and a new text that differ, a finding of this package, and no dollar tag the record uses",
  rows.every((r) => r.old && r.new && r.old !== r.new && MINE.indexOf(r.finding) >= 0 && !/\$(o|n|patch|chk|probe|pre|function)\$/.test(r.old + r.new)),
  JSON.stringify(rows.filter((r) => MINE.indexOf(r.finding) < 0).map((r) => r.ord)));
A("every finding fixed here has a row", MINE.every((id) => rows.some((r) => r.finding === id)), MINE.filter((id) => !rows.some((r) => r.finding === id)).join(","));
A("the patch reads the live definition, raises unless the old text is in it exactly once, and replaces it (grants, definer and search_path are kept by CREATE OR REPLACE)",
  patch.includes("v_def := pg_get_functiondef(r.fn::regprocedure);") && patch.includes("n := (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text);")
  && /if n <> 1 then\s+raise exception/.test(patch) && patch.includes("execute replace(v_def, r.old_text, r.new_text);")
  && patch.includes("for r in select * from pg_temp.rule_gates_rows order by ord loop"));
{ const kept = rows.filter((r) => r.new.indexOf(r.old) >= 0).map((r) => r.ord);
  A("a second run stops: seven rows keep their anchor inside the new text, so the patch raises when a new text is already there",
    kept.join() === "1,4,5,6,8,9,11" && patch.includes("/* seven rows keep their old text inside the new one,")
    && /if position\(r\.new_text in v_def\) > 0 then\s+raise exception 'v6.09: row % \(%\): the new text is already in the live definition\. This record has been applied\.'/.test(patch)
    && patch.indexOf("if position(r.new_text in v_def) > 0 then") < patch.indexOf("execute replace("), kept.join()); }
A("bodies only: no grant, revoke, drop, alter, truncate, delete or update statement, no new function, and no handler",
  !/\b(grant|revoke|truncate)\b/i.test(bare) && !/\b(drop|alter)\s+(table|function|policy|trigger|schema|role)\b/i.test(bare)
  && !/\b(delete\s+from|update\s+\w)/i.test(bare) && !/create\s+(or\s+replace\s+)?function/i.test(bare) && !/exception\s+when/i.test(rec));
A("the state before the first swap is copied (definer, settings, grants, owner, arguments, result, body) before the patch runs",
  rec.indexOf("create temp table rule_gates_before") > i0 && rec.indexOf("create temp table rule_gates_before") < rec.indexOf("do $patch$")
  && /p\.prosecdef, p\.proconfig, p\.proacl::text as acl, p\.proowner/.test(around) && around.includes("md5(p.prosrc) as src_md5"));
A("before anything changes the record checks that what the new code reads exists, and stops if a season sits under the new floor",
  rec.indexOf("do $pre$") < i0 && pre.includes("'public.market_on(uuid)'::regprocedure") && pre.includes("'public.night_lock_at(uuid)'::regprocedure")
  && pre.includes("'public.log_admin_action(text,text,text,jsonb)'::regprocedure") && count(pre, "('") === 18 && pre.includes("if n <> 18 then")
  && /select count\(\*\) into n from public\.seasons s where s\.roster_max < 11;\s+if n > 0 then\s+raise exception/.test(pre));
A("the closing self-check raises unless every new text landed once, each fix is in place, and only the eleven bodies changed",
  /n := \(length\(v_def\) - length\(replace\(v_def, r\.new_text, ''\)\)\) \/ length\(r\.new_text\);\s+if n <> 1 then\s+raise exception/.test(chk)
  && chk.includes("if position(r.old_text in r.new_text) = 0 and position(r.old_text in v_def) > 0 then")
  && count(chk, ") t(fn, frag) loop") === 2 && count(chk, ") t(fn, first_frag, then_frag) loop") === 1
  && chk.includes("p.prosecdef = b.prosecdef and p.proconfig is not distinct from b.proconfig and p.proacl::text is not distinct from b.acl")
  && chk.includes("and md5(p.prosrc) <> b.src_md5;") && /if n <> 11 then\s+raise exception/.test(chk));
A("every function a self-check names is one a row patches", (chk.match(/'public\.[a-z0-9_]+\([a-z0-9_ ,]*\)'/g) || []).every((s) => fns.indexOf(s.slice(1, -1)) >= 0),
  (chk.match(/'public\.[a-z0-9_]+\([a-z0-9_ ,]*\)'/g) || []).filter((s) => fns.indexOf(s.slice(1, -1)) < 0).join(" "));
/* v6.09: the main session rehearsed and applied the record on 2026-12-22, and the header now says so */
A("the header says how it was made, holds the rehearsal result and the apply, and names this test",
  head.includes("written offline against the live bodies read on 2026-12-22") && head.includes("REHEARSED on production, 2026-12-22")
  && head.includes("REHEARSAL OK (rolled back): T1 staff refused on a ruled game") && head.includes("T10 a roster limit of 10 is refused.")
  && head.includes("APPLIED 2026-12-22 3:32 PM ET with apply_migration as v609_rule_gates_games") && !head.includes("NOT rehearsed")
  && head.includes("tools/rule-gates-games-v609.test.cjs") && head.includes("tools/sql/grant-audit.sql after the apply"));

console.log("\n2. The rehearsal");
{ const body = rec.slice(rec.indexOf("set local lock_timeout"));
  const probe = reh.slice(reh.indexOf("do $probe$"));
  A("it holds the record's statements byte for byte, before the probes", reh.indexOf(body) > 0 && reh.indexOf(body) + body.length < reh.indexOf("do $probe$") && count(reh, "do $probe$") === 1);
  A("there is no begin, commit, rollback or role switch at the top level", !/^\s*(begin|commit|rollback|start transaction)\s*;/im.test(reh) && !/set\s+(local\s+)?role|reset\s+role/i.test(reh));
  A("it probes each fix, T1 to T10", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].every((n) => new RegExp("\\bT" + n + "\\b").test(probe)));
  A("it ends in one uncaught raise that carries the probe results",
    /\n  raise exception 'REHEARSAL OK \(rolled back\): %Requests queued for Discord inside the rehearsal, rolled back with it: %\.', v_out, v_q1 - v_q0;\nend \$probe\$;\n$/.test(reh)
    && count(reh, "REHEARSAL OK") === 2 /* the header's expected result, and the raise */);
  const handlers = probe.match(/exception\s+when[^\n]*/g) || [];
  A("no handler stands around the probes: each one names a single SQLSTATE, wraps one step and closes on its own line, and none says others",
    handlers.length > 0 && handlers.every((h) => /^exception when sqlstate '(42501|22023|P0002|P0001|23514)' then v_(got := sqlerrm|ok := false); end;$/.test(h))
    && !/when\s+others/i.test(sqlOf(reh)) && !/sqlstate\s+'(ZZ|00)/i.test(probe), handlers.filter((h) => !/^exception when sqlstate '(42501|22023|P0002|P0001|23514)' then v_(got := sqlerrm|ok := false); end;$/.test(h)).join(" | "));
  A("a call that is not refused fails the probe, so a missing guard cannot pass as a skip", count(probe, "v_got := 'not refused';") === count(probe, "then v_got := sqlerrm; end;") && count(probe, "v_got := 'not refused';") >= 11);
  A("the probes expect the refusals word for word", [RULING, "A league game cannot end level (Rule 4.1). Check the score.", "An overtime game is decided by one goal (Rule 4.1). Check the score or the overtime mark.",
    "Game not found.", "No such box-score line.", "Only a commissioner can undo a removal or a waiver (Rules S2.4 and S2.5).",
    "No such removal", "That removal has already been reinstated",
    "That time would move the lineup deadline for every club playing that night to a moment that has already passed. Pick a later time or another night.",
    "A % season carries an active roster of 11 to % players (Rule 2.1). A roster limit of 10 does not fit the format."].every((t) => probe.includes("'" + t + "'")));
  A("neither file holds a webhook, a key or a token", !/discord\.com\/api\/webhooks|hooks\.slack|service_role_key|eyJ[A-Za-z0-9_-]{20,}|Bot [A-Za-z0-9._-]{20,}/.test(rec + reh));
  A("the rehearsal posts nothing itself: no direct Discord call and no notify writer", !/discord_http_post|net\.http_post|club_notify\(|_announce_once/.test(probe));
}

console.log("\n3. Every word the record adds");
A("no new text holds a dash or an arrow, and the self-check says so too", rows.every((r) => !r.new.includes(EM) && !r.new.includes(EN) && !r.new.includes(ARROW))
  && chk.includes("position('" + EM + "' in t.new_text) > 0 or position('" + EN + "' in t.new_text) > 0 or position('" + ARROW + "' in t.new_text) > 0"));
A("no comment a row adds uses a spaced hyphen as punctuation", rows.every((r) => comments(r.new).every((c) => !/ - /.test(c))),
  rows.filter((r) => comments(r.new).some((c) => / - /.test(c))).map((r) => r.ord).join());
{ const prose = [];
  rows.forEach((r) => added(r).forEach((x) => { if (/[A-Za-z]{3,} [A-Za-z]{2,}/.test(x)) prose.push({ ord: r.ord, x: x }); }));
  /* 'removed by the league office' is not a sentence anyone is shown by this record: it is the reason the archive
     already stores for the league office's removal, which the new guard in reinstate_roster_spot reads */
  A("the sentences a member or a staffer reads are the ten the record means to write, beside one stored reason it reads", prose.map((p) => p.x).sort().join("\n") === [RULING, "removed by the league office",
    "Game not found.", "A league game cannot end level (Rule 4.1). Check the score.", "An overtime game is decided by one goal (Rule 4.1). Check the score or the overtime mark.",
    "No such box-score line.", "personal credit withdrawn by the league office", "Only a commissioner can undo a removal or a waiver (Rules S2.4 and S2.5).",
    "Over the salary cap: this move would put the club at %, and the cap is % (Rule 2.5).",
    "That time would move the lineup deadline for every club playing that night to a moment that has already passed. Pick a later time or another night.",
    "A % season carries an active roster of 11 to % players (Rule 2.1). A roster limit of % does not fit the format."].sort().join("\n"), prose.map((p) => p.ord + ": " + p.x).join(" | "));
  A("none of them holds a semicolon, a dash, a spaced hyphen or a British spelling", prose.every((p) => !/;| - |--/.test(p.x) && !/colour|centre|defence|cancelled|grey\b|favour|honour/i.test(p.x)));
}
A("the comments and the header use American spelling and they or them", !/colour|centre|defence|cancelled|\bgrey\b|favour|honour/i.test(head + rows.map((r) => r.new).join("\n"))
  && rows.every((r) => !/\b(he|she|his|her|him|hers)\b/i.test(comments(r.new).join(" ") + added(r).join(" "))));
A("every comment a row adds carries the version tag, and a ruling it rests on is quoted",
  rows.every((r) => /\/\* v6.09[ :(]/.test(r.new)) && one("declare_forfeit").new.includes("(commissioner, 2026-09-28: \"Do not allow a staffer to undo any forfeits,")
  && one("stats_game_set_result").new.includes("\"No game is published on a tied score (Rule 4.1).\"") && one("reinstate_roster_spot").new.includes("\"A commissioner may undo a removal\""));
A("no row deletes a comment that records history", rows.every((r) => comments(r.old).every((c) => r.new.includes(c))));

console.log("\n4. What the record may never touch");
A("no patch row names a function another live session owns, in its target or in its text",
  rows.every((r) => OWNED.indexOf(r.name) < 0 && OWNED.every((o) => !new RegExp("(^|[^a-z0-9_])" + o + "(?![a-z0-9_])").test(r.old + r.new))),
  rows.filter((r) => OWNED.indexOf(r.name) >= 0).map((r) => r.name).join());
A("neither file names one anywhere, nor the files those sessions own", OWNED.concat(["deskav.js", "pages/hq.js", "pages/lineups.js", "tc-request-asked-count-v585"]).every((o) => !new RegExp("(^|[^a-z0-9_])" + o.replace(/[.\/]/g, "\\$&") + "(?![a-z0-9_])").test(rec + reh)));
A("nothing here touches the dormant work of Rule 7.8", rows.every((r) => !/abandon/i.test(r.fn + r.old + r.new)) && !/abandon/i.test(sqlOf(rec)) && !/abandon/i.test(reh.slice(reh.indexOf("do $probe$"))));
A("the grant audit is not edited and no grant changes: the record names it only as the check to run", !/grant-audit/.test(sqlOf(rec)) && head.includes("tools/sql/grant-audit.sql"));
A("the findings left out on purpose have no row", ["enforce_unsigned_contracts", "ops_set_limit_week", "ops_exempt_game_limits", "_relink_member_lines", "check_suspended_appearances", "_market_expire_waivers", "_market_waiver_advance", "market_claim"]
  .every((n) => of(n).length === 0));
A("contract enforcement in a market season is closed by the notice-copy record, not twice",
  /\n  \(163, 'public\.enforce_unsigned_contracts\(\)', 'contracts', \$o\$if s\.id is null then return 0; end if;\$o\$/.test(R(NCF)) && head.includes("is row 163 of sql/2026-12-22-notice-copy-v604.sql")
  && !/notice-copy-vAUDIT/.test(rec + reh));
{ const nc = R(NCF), shared = [];
  const re = /\n  \((\d+), '(public\.([a-z0-9_]+)\([a-z0-9_ ,\[\]]*\))', '([a-z]+)', \$o\$([\s\S]*?)\$o\$, \$n\$([\s\S]*?)\$n\$\)(?=[,;]\n)/g;
  let x; while ((x = re.exec(nc))) if (fns.indexOf(x[2]) >= 0) shared.push({ name: x[3], old: x[5], new: x[6] });
  A("the one function shared with the notice-copy record is patched on other lines, so either order applies",
    shared.length === 3 && shared.every((s) => s.name === "declare_forfeit" && of("declare_forfeit").every((r) => r.old.indexOf(s.old) < 0 && r.new.indexOf(s.old) < 0 && r.new.indexOf(s.new) < 0 && s.old.indexOf(r.old) < 0 && s.new.indexOf(r.old) < 0)),
    shared.map((s) => s.name).join()); }

console.log("\n5. Game night");
{ const r = one("declare_forfeit");
  A("mirror-gamenight-2: declare_forfeit refuses a game that carries a forfeit or a void unless a commissioner calls, right after the game is read",
    r.finding === "mirror-gamenight-2" && r.old === "if g.id is null then raise exception 'Game not found.'; end if;" && r.new.indexOf(r.old) === 0
    && r.new.includes("if (g.forfeit_team_id is not null or coalesce(g.voided, false)) and not public.is_commissioner() then\n    raise exception '" + RULING + "'\n      using errcode = '42501';\n  end if;"));
  A("...with the sentence the result door already uses (one refusal for one ruling)", count(R("sql/2026-09-28-forfeit-rulings-v352.sql"), RULING) === 1); }
{ const a = of("ops_reschedule_game"), g1 = a[0] || { old: "", new: "" }, g5 = a[1] || { old: "", new: "" };
  A("mirror-gamenight-v1: a move that would put an open night's lock in the past is refused, in a market season only",
    a.length === 2 && g1.finding === "mirror-gamenight-v1" && g1.old === "if p_at < now() - interval '1 day' then" && g1.new.slice(-g1.old.length) === g1.old
    && g1.new.includes("if public.market_on(g.season_id) and p_at - interval '30 minutes' < now()\n     and exists (select 1 from public.games x")
    && g1.new.includes("x.season_id = g.season_id and x.id <> g.id and x.status = 'scheduled'::public.game_status")
    && g1.new.includes("and not coalesce(x.voided, false) and x.scheduled_at is not null")
    && g1.new.includes("(x.scheduled_at at time zone 'America/New_York')::date = (p_at at time zone 'America/New_York')::date")
    && g1.new.includes("and public.night_lock_at(x.id) > now()) then\n    raise exception 'That time would move the lineup deadline for every club playing that night to a moment that has already passed. Pick a later time or another night.'\n      using errcode = '22023';"));
  A("...and it reads the one definition of the night's lock, never its own thirty minutes of another game", count(g1.new, "public.night_lock_at(") >= 1 && !/x\.scheduled_at - interval/.test(g1.new));
  A("mirror-gamenight-v5: a moved game's settled server is cleared when its new night has not locked, by a qualified update before the transaction row",
    g5.finding === "mirror-gamenight-v5" && g5.old === "insert into public.transactions (season_id, type, description)" && g5.new.slice(-g5.old.length) === g5.old
    && g5.new.includes("update public.games set server = null\n   where id = p_game and server is not null and now() < public.night_lock_at(p_game);")); }
{ const r = one("resolve_due_servers");
  A("mirror-gamenight-v2: the settle job waits for the night's lock, and keeps the old moment only where no lock can be read",
    r.finding === "mirror-gamenight-v2" && r.old === "and now() >= scheduled_at - interval '30 minutes'"
    && r.new.includes("and now() >= coalesce(public.night_lock_at(id), scheduled_at - interval '30 minutes')") && r.new.indexOf(r.old) < 0); }
{ const r = one("resolve_game_server");
  A("mirror-gamenight-v3: a Home club's lone second choice is read as its first, straight after the picks are read",
    r.finding === "mirror-gamenight-v3" && r.new.indexOf(r.old) === 0 && /^select pref1, pref2\s+into v_p1,\s+v_p2\s+from public\.game_vetoes where game_id = p_game and team_id = v_home;$/.test(r.old)
    && /\n  if v_p1 is null then v_p1 := v_p2; v_p2 := null; end if;$/.test(r.new)); }

console.log("\n6. The record");
{ const r = one("stats_game_set_result"), n = r.new;
  A("mirror-record-3: the result door refuses a level final and an overtime margin other than one, before it writes",
    r.finding === "mirror-record-3" && n.includes("if p_home = p_away then\n        raise exception 'A league game cannot end level (Rule 4.1). Check the score.' using errcode = '22023';")
    && n.includes("if coalesce(p_ot, v_was.went_ot, false) and abs(p_home - p_away) <> 1 then\n        raise exception 'An overtime game is decided by one goal (Rule 4.1). Check the score or the overtime mark.' using errcode = '22023';")
    && n.indexOf("cannot end level") < n.indexOf("update public.games set") && n.indexOf("decided by one goal (Rule 4.1)") < n.indexOf("update public.games set"));
  A("...only for a game that is or becomes final, and never for a void or a forfeit (Rule 4.3: a forfeit may stand on a level score)",
    n.includes("if not coalesce(v_was.voided, false) and v_was.forfeit_team_id is null\n       and (coalesce(p_final, false) or v_was.status = 'final'::public.game_status) then")
    && n.includes("\"the combined score standing at the third disconnection\""));
  A("...the write itself is the one that stood there, and a game that does not exist is an error",
    n.replace(/\s+/g, " ").includes(r.old.replace(/\s+/g, " ").replace("'final'::game_status", "'final'::public.game_status"))
    && n.includes("select g.* into v_was from public.games g where g.id = p_game for update;") && n.includes("if v_was.id is null then raise exception 'Game not found.' using errcode = 'P0002'; end if;"));
  A("...and each correction writes the result_corrected audit row with the result before and after",
    n.includes("perform public.log_admin_action('result_corrected', 'game', p_game::text, jsonb_build_object(") && n.includes("'from', jsonb_build_object('home', v_was.home_score, 'away', v_was.away_score, 'ot', v_was.went_ot,")
    && n.includes("'to', jsonb_build_object('home', p_home, 'away', p_away, 'ot', coalesce(p_ot, v_was.went_ot),") && n.indexOf("'result_corrected'") > n.indexOf("update public.games set"));
  A("...the two pages already refuse both, in the words the database now uses with the rule number",
    R("src/s2/js/pages/gamedesk.js").includes("A league game cannot end level. Check the score.") && R("src/s2/js/pages/gamedesk.js").includes("An overtime game is decided by one goal.")
    && R("src/live/part_live.js").includes("A league game cannot end level. Check the score.") && /result_corrected: "Result corrected"/.test(R("src/s2/js/model.js"))); }
{ const r = one("stats_game_row_delete"), n = r.new;
  A("mirror-record-3: a deleted box-score line goes whole into an audit row, and a line that does not exist is an error",
    r.finding === "mirror-record-3" && r.old === "delete from public.game_stats where id = p_row_id;"
    && n.includes("delete from public.game_stats where id = p_row_id returning * into v_old;") && n.includes("if v_old.id is null then raise exception 'No such box-score line.' using errcode = 'P0002'; end if;")
    && n.includes("perform public.log_admin_action('box_score_line_deleted', 'game', v_old.game_id::text,\n      jsonb_build_object('row', v_old.id, 'team', v_old.team_id, 'line', to_jsonb(v_old)));"));
  A("...and the function names neither table the grant audit guards beside a row turned into JSON (checks 11b and 11d)",
    !/(^|[^a-z0-9_])(profiles|season_registrations)(?![a-z0-9_])/i.test(n) && chk.includes("if v_def ~* '(^|[^a-z0-9_])(profiles|season_registrations)\\M' then")); }
{ const w = one("withdraw_stat_credit"), s = one("restore_stat_credit");
  A("mirror-record-5: a withdrawal writes its audit row before it answers",
    w.finding === "mirror-record-5" && w.old === "return query select v_game, v_ea, v_name, v_prof;" && w.new.slice(-w.old.length) === w.old
    && w.new.includes("perform public.log_admin_action('stat_credit_withdrawn', 'game', v_game::text,\n    jsonb_build_object('ea_player_id', v_ea, 'profile_id', v_prof, 'line', v_name, 'lines', v_hit,"));
  A("...and a reversal writes what the withdrawal said before it deletes the row",
    s.finding === "mirror-record-5" && s.new.slice(-s.old.length) === s.old && /^delete from public\.stat_credit_withdrawals w\n   where w\.game_id = p_game and w\.ea_player_id = p_ea_player_id;$/.test(s.old)
    && s.new.includes("perform public.log_admin_action('stat_credit_restored', 'game', p_game::text,") && s.new.includes("'withdrawn_reason', w.reason,") && s.new.includes("'withdrawn_by', w.created_by, 'withdrawn_at', w.created_at)")
    && s.new.includes("from public.stat_credit_withdrawals w where w.game_id = p_game and w.ea_player_id = p_ea_player_id));") && s.new.indexOf("'stat_credit_restored'") < s.new.lastIndexOf("delete from public.stat_credit_withdrawals w")); }

console.log("\n7. Rosters");
{ const r = one("reinstate_roster_spot");
  A("mirror-roster-1: undoing the league office's removal or a waiver is a commissioner's (Rules S2.4 and S2.5), right after the row is read, and a staff member gets a plain refusal",
    r.finding === "mirror-roster-1" && r.old === "if r.id is null then raise exception 'No such removal'; end if;" && r.new.indexOf(r.old) === 0
    && r.new.includes("if r.reason in ('removed by the league office', 'waived') and not public.is_commissioner() then\n    raise exception 'Only a commissioner can undo a removal or a waiver (Rules S2.4 and S2.5).' using errcode = '42501';\n  end if;")
    && r.new.includes("\"A commissioner may undo a waiver while it\n     remains open\""));
  A("...the two reasons are the ones the site's undo doors take, word for word (the put-back of v5.97, the waiver of v4.58)",
    R("sql/2026-12-19-office-undo-waiver-v597.sql").includes("if r.reason is distinct from (case p_what when 'waiver' then 'waived' else 'removed by the league office' end) then")
    && R("sql/2026-11-24-s2-waivers-v458.sql").includes("perform set_config('app.roster_reason', 'waived', true);"));
  /* review, 2026-12-22: the first draft made every row a commissioner's. Rule 7.2 says "the league office reinstates a
     roster spot or a sign-up at its discretion" (discipline), so that draft changed a rule. The league office gate stays. */
  A("...Rule 7.2 is not changed: the league office gate stands, and a row made any other way stays with the league office",
    !/is_staff\(\)|NOT_AUTHORIZED/.test(r.old + r.new) && chk.includes("('public.reinstate_roster_spot(uuid)', 'if not (is_commissioner() or is_staff()) then'),")
    && !chk.includes("('public.reinstate_roster_spot(uuid)', 'is_staff()'),") && r.new.includes("as Rule 7.2 has it: \"the league office reinstates a roster spot or a sign-up at its discretion\"")
    /* the book itself, by its shorter words: this trips when Rule 7.2 gives the roster spot to someone else, and the gate is read again then */
    && R("src/s2/js/rulebook.js").includes("the league office reinstates a roster spot"));
  const pages = ["src/s2/js", "src/live", "jobs", "edge", "netlify/functions", "bot", "shared"].map((d) => path.join(root, d)).filter((d) => fs.existsSync(d));
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((a, e) => a.concat(e.isDirectory() ? walk(path.join(d, e.name)) : /\.(js|mjs|cjs|ts)$/.test(e.name) ? [path.join(d, e.name)] : []), []);
  const callers = pages.reduce((a, d) => a.concat(walk(d)), []).filter((f) => /reinstate_roster_spot|stats_game_row_delete|withdraw_stat_credit|restore_stat_credit/.test(fs.readFileSync(f, "utf8")));
  A("...no page, job or bot calls it, or the three stat doors, directly, so no caller sees a new refusal", callers.length === 0, callers.join(" "));
  A("...the header says why Rule 7.2 is left as it reads, and that no rule sentence is needed for this fix",
    !head.includes("RULE SENTENCE NEEDED") && head.includes("\"the league office reinstates a roster\n--                        spot or a sign-up at its discretion\"")
    && head.includes("mirror-signup-v3") && head.includes("no rule sentence is needed")); }
{ const r = one("guard_roster_cap");
  A("mirror-roster-14: the cap refusal names the cap and the rule, and no longer a club camp or an unsigned contract",
    r.finding === "mirror-roster-14" && r.old.includes("(training-camp and unsigned-contract salaries both count " + EM + " Rule 2.5)',")
    && /raise exception 'Over the salary cap: this move would put the club at %, and the cap is % \(Rule 2\.5\)\.',$/.test(r.new)
    && !/training-camp|unsigned-contract/.test(r.new) && count(added(r)[0] || "", "%") === 2); }
{ const r = one("guard_season_format");
  const q = /'\{"F":(\d+),"D":(\d+),"G":(\d+)\}'::jsonb/.exec(R("sql/2026-12-12-s2-league-quota-min-v545.sql")) || [];
  A("mirror-roster-v3: a season's roster limit cannot sit under the minimums of Rule S2.4, which add up to eleven",
    r.finding === "mirror-roster-v3" && +q[1] + +q[2] + +q[3] === 11 && r.old.includes("new.roster_max < 9 then") && r.new.includes("if new.roster_max is null or new.roster_max > v_max or new.roster_max < 11 then")
    && r.new.includes("raise exception 'A % season carries an active roster of 11 to % players (Rule 2.1). A roster limit of % does not fit the format.', new.format, v_max, new.roster_max using errcode = 'check_violation';")
    && !/roster_max < 9|roster of 9 to/.test(r.new), q.slice(1).join("+"));
  A("...the literal carries its shortcut marker, with the limit and the trigger to revisit it",
    r.new.includes("-- shortcut: the literal 11 is the Season 2 minimums summed (6 F, 4 D, 1 G in public.season_rules), revisit when a season sets other minimums")); }

console.log("\n8. The release (v6.09): the pin, Rule 3.3, the season form and the changelog");
{ /* the record is sent to the database inline, so it pins md5(prosrc) of every body it leaves */
  const pin = /stops it here\. \*\/\n  for r in select \* from \(values\n([\s\S]*?)\n    \) t\(fn, body_sum\) loop\n    if \(select md5\(p\.prosrc\) from pg_proc p where p\.oid = r\.fn::regprocedure\) is distinct from r\.body_sum then\n      raise exception/.exec(rec);
  const pinned = pin ? pin[1].split("\n").map((l) => /^    \('(public\.[a-z0-9_]+\([a-z0-9_ ,]*\))', '([0-9a-f]{32})'\),?$/.exec(l)) : [];
  A("the closing pin names each of the 11 patched functions once, with the md5 of its body",
    pinned.length === 11 && pinned.every(Boolean) && new Set(pinned.map((m) => m[1])).size === 11 && pinned.every((m) => fns.indexOf(m[1]) >= 0), pinned.length);
  A("...and the rehearsal holds the same pin", pin && reh.includes(pin[0])); }
{ const vm = require("vm"), box = { CG: {} }; vm.createContext(box);
  vm.runInContext(R("src/live/part3_content.js"), box);
  const book = box.CG.CONTENT.rulebook, secs = [];
  (function walk(o) { if (o && typeof o === "object") { if (o.id && Array.isArray(o.paragraphs)) secs.push(o); Object.keys(o).forEach((k) => walk(o[k])); } })(book);
  const r33 = secs.filter((s) => s.id === "3.3").map((s) => s.paragraphs.join("\n")).join("\n"), s2 = R("src/s2/js/rulebook.js");
  const S1 = "The league office shall not move a game to a time less than thirty (30) minutes away on a night whose lineup deadline has not passed, as the move would put that deadline in the past for every club playing that night (Rule 3.2).";
  const S2 = "Where the picks for the night to which a game is moved have not yet frozen, a server already settled for that game is set aside and settled again when they freeze, from the picks then on file (Rule 4.2).";
  A("Rule 3.3 states the move the database refuses (mirror-gamenight-v1)", count(r33, S1) === 1 && s2.includes(S1));
  A("Rule 3.3 states that a moved game's server is settled again from the picks then on file (mirror-gamenight-v5)", count(r33, S2) === 1 && s2.includes(S2));
  A("...and neither sentence carries a dash or a semicolon", !/[;\u2014\u2013]/.test(S1 + S2));
  const cl = (book.changelog || []).filter((e) => e.version === "6.09")[0];
  A("the changelog has the v6.09 entry, dated 2026-12-22, and it names Rule 3.3", !!cl && cl.dateIso === "2026-12-22" && /Rule 3\.3/.test(JSON.stringify(cl.items)), cl && cl.summary); }
{ const control = R("src/s2/js/pages/control.js"), live = R("src/live/part_live.js");
  A("the season form on both sites starts the roster limit at 11, the floor guard_season_format holds (mirror-roster-v3)",
    control.includes('rec.roster_max = int("roster_max", 11, FR.roster_max, "The roster limit");') && control.includes("' min=\"11\" max=\"' + FR.roster_max")
    && live.includes('id="ssRoster" type="number" min="11"') && live.includes("if (!(rosterMax >= 11 && rosterMax <= fr.roster_max))")
    && !/roster_max", 9,|rosterMax >= 9|id="ssRoster" type="number" min="9"/.test(control + live)); }

console.log("\n" + (fail ? "FAILED " + fail + " of " + (pass + fail) : "PASS " + pass));
process.exit(fail ? 1 : 0);
