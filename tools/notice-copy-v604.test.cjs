/* v6.04 (2026-12-22): notice copy, from the full audit of 2026-12-22.
   Commissioner, 2026-12-22: "I am not a fan of automated messages with too many words or AI sounding dialouge. I dont
   like "-" or ";" in my sentences as it make it feel like AI."
   The record (sql/2026-12-22-notice-copy-v604.sql) swaps text inside live function bodies: dashes, arrows and
   semicolons out of the notices, Season 1 wording out of the suspension and lineup notices, allowed_mentions on the ops
   alerts, the EA poller's own heartbeat on the watchdog, and no contract enforcement in a market season. The database
   half is proved by the record's own self-check and by its rolled-back rehearsal. This file pins what a later edit of
   the record could break without anyone noticing:
   1. The database change protocol: every swap anchored on an exact text that must match once, bodies only, a closing
      self-check that raises, a rehearsal that ends in an uncaught raise with no handler.
   2. What a new text may never write: a dash, an arrow, a semicolon inside a sentence, a retired word.
   3. What the record may never touch: the four functions the position rulings release owns, grant_cap_exception and
      the champion story (the commissioner's to decide) and the dormant abandonment work (Rule 7.8).
   4. The fixes that are more than punctuation. */
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const ch = (n) => String.fromCharCode(n), EM = ch(0x2014), EN = ch(0x2013), ARROW = ch(0x2192);

const rec = R("sql/2026-12-22-notice-copy-v604.sql"), reh = R("sql/2026-12-22-notice-copy-v604.rehearsal.sql");
const sqlOf = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");
/* the swaps, as the record lists them: (order, function, why, $o$old$o$, $n$new$n$) */
const rows = [];
const rowRe = /\n  \((\d+), '(public\.([a-z0-9_]+)\([a-z0-9_ ,\[\]]*\))', '([a-z]+)', \$o\$([\s\S]*?)\$o\$, \$n\$([\s\S]*?)\$n\$\)(?=[,;]\n)/g;
let m;
while ((m = rowRe.exec(rec))) rows.push({ ord: +m[1], fn: m[2], name: m[3], why: m[4], old: m[5], new: m[6] });
const fns = Array.from(new Set(rows.map((r) => r.fn)));
const of = (name) => rows.filter((r) => r.name === name);
const head = rec.slice(0, rec.indexOf("set local lock_timeout")), i0 = rec.indexOf("insert into pg_temp.notice_copy_rows"), i1 = rec.indexOf("-- 2) every patched function");
const around = sqlOf(rec.slice(0, i0) + rec.slice(i1));          // every statement but the rows
const patch = rec.slice(rec.indexOf("do $patch$"), rec.indexOf("end $patch$;")), chk = rec.slice(rec.indexOf("do $chk$"), rec.indexOf("end $chk$;"));
const AM = "'allowed_mentions', jsonb_build_object('parse', jsonb_build_array())";
const PROSE = ["dash", "semicolon", "rule", "name", "trim"];

console.log("1. The database change protocol");
A("the header quotes the commissioner and keeps the house rules: no dash, no spaced hyphen",
  head.includes("\"Make any changes you need without asking unless it is a large scale change, addition, or") && head.includes("I dont like \"-\" or")
  && !head.includes(EM) && !head.includes(EN) && !/ - /.test(head));
A("the record opens with a two second lock timeout, and its only tables are two temporary ones dropped at commit",
  around.trim().indexOf("set local lock_timeout = '2s';") === 0 && count(around, "create temp table") === 2 && count(around, "on commit drop") === 2
  && !/create\s+table/i.test(around));
A("the rows parse, numbered 1 to N with no gap, and the patch refuses any other count of rows or of functions",
  rows.length > 100 && rows.every((r, i) => r.ord === i + 1) && count(rec, "$o$") === 2 * rows.length && count(rec, "$n$") === 2 * rows.length
  && patch.includes("if v_rows <> " + rows.length + " or v_fns <> " + fns.length + " or "), rows.length + " rows, " + fns.length + " functions");
A("every row has an old and a new text that differ, a known tag, and no dollar tag the record uses",
  rows.every((r) => r.old && r.new && r.old !== r.new && PROSE.concat(["mentions", "watchdog", "contracts", "dedupe"]).indexOf(r.why) >= 0
    && !/\$(o|n|patch|chk|probe|pre|am|function)\$/.test(r.old + r.new)), JSON.stringify(rows.filter((r) => !r.old || !r.new || r.old === r.new).map((r) => r.ord)));
A("the patch reads the live definition, raises unless the old text is in it exactly once, and replaces it (grants, definer and search_path are kept by CREATE OR REPLACE)",
  patch.includes("v_def := pg_get_functiondef(r.fn::regprocedure);") && patch.includes("n := (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text);")
  && /if n <> 1 then\s+raise exception/.test(patch) && patch.includes("execute replace(v_def, r.old_text, r.new_text);")
  && patch.includes("for r in select * from pg_temp.notice_copy_rows order by ord loop"));
A("bodies only: no grant, revoke, drop, alter, truncate, delete or update statement, and no handler",
  !/\b(grant|revoke|truncate)\b/i.test(around) && !/\b(drop|alter)\s+(table|function|policy|trigger|schema|role)\b/i.test(around)
  && !/\b(delete\s+from|update\s+\w)/i.test(around) && !/exception\s+when/i.test(rec));
A("the state before the first swap is copied (definer, settings, grants, owner, arguments, result, body) before the patch runs",
  rec.indexOf("create temp table notice_copy_before") > i0 && rec.indexOf("create temp table notice_copy_before") < rec.indexOf("do $patch$")
  && /p\.prosecdef, p\.proconfig, p\.proacl::text as acl, p\.proowner/.test(around) && around.includes("md5(p.prosrc) as src_md5"));
/* results recorded later go in comments, so the last statement is read with the comment lines taken out */
A("the closing self-check follows the patch, is the last statement, and raises on each thing that could be wrong",
  rec.indexOf("do $chk$") > rec.indexOf("end $patch$;") && sqlOf(rec).trim().endsWith("end $chk$;") && count(chk, "raise exception") >= 9
  && chk.includes("the new text is in the function % times, not once") && chk.includes("the old text is still in the function")
  && chk.includes("writes a banned fragment") && chk.includes("p.proacl::text is not distinct from b.acl")
  && chk.includes("p.prosecdef = b.prosecdef and p.proconfig is not distinct from b.proconfig") && chk.includes("md5(p.prosrc) <> b.src_md5")
  && chk.includes("if n <> " + fns.length + " then"));
/* the function-level bans of the self-check: ('public.fn(args)', 'fragment') */
const bans = [];
const banRe = /\('(public\.[a-z0-9_]+\([^']*\))', '([^']+)'\)/g;
const banBlock = chk.slice(chk.indexOf("and these are gone from the whole function"), chk.indexOf("are left with no dash and no arrow"));
while ((m = banRe.exec(banBlock))) bans.push({ fn: m[1], frag: m[2] });
A("each fragment the self-check bans from a whole function is one a row of that function removes, and no row writes it back",
  bans.length >= 20 && bans.every((b) => rows.some((r) => r.fn === b.fn && r.old.includes(b.frag)) && !rows.some((r) => r.fn === b.fn && r.new.includes(b.frag))),
  JSON.stringify(bans.filter((b) => !rows.some((r) => r.fn === b.fn && r.old.includes(b.frag)))));
A("...among them the weekly limit and the emergency call-up in clear_game_lineup, and the old brand line",
  ["weekly limit", "emergency call-up"].every((f) => bans.some((b) => b.fn === "public.clear_game_lineup(uuid,uuid)" && b.frag === f))
  && bans.some((b) => b.fn === "public.send_discord_test(text)" && b.frag === "Chel Gaming League")
  && bans.some((b) => b.fn === "public.staff_channel_test()" && b.frag === "#league-staff"));
const cleanBlock = chk.slice(chk.indexOf("are left with no dash and no arrow"), chk.indexOf("every ops post names what it may ping"));
const clean = (cleanBlock.match(/\('public\.[a-z0-9_]+\([^']*\)'\)/g) || []).map((s) => s.slice(2, -2));
A("the functions the self-check says hold no dash and no arrow are all patched here, and no row writes one into them",
  clean.length >= 50 && clean.every((f) => fns.indexOf(f) >= 0) && cleanBlock.includes("(values ('" + EM + "'), ('" + EN + "'), ('" + ARROW + "'))"),
  clean.filter((f) => fns.indexOf(f) < 0).join(" "));

console.log("\n2. What a new text may never write");
/* "-> " with its space is an arrow in a sentence. A row of code may hold the JSON operator ->> */
const BANNED = [EM, EN, ARROW, "-> ", " - ", "Chel Gaming League", "emergency call-up", "call-up", "weekly limit", "#league-staff", "#signups", "squad", "called up", "sent down", "send-down"];
const bad = rows.filter((r) => BANNED.some((b) => r.new.includes(b)));
A("no new text holds a dash, an arrow, a spaced hyphen or a retired word (weekly limit, call-up, squad, #league-staff, #signups, Chel Gaming League)",
  bad.length === 0, bad.map((r) => r.ord + " " + r.name).join(", "));
/* a statement may end a row (the sign-up withdrawn post ends in ");"), so only a semicolon inside the text counts */
const semi = rows.filter((r) => PROSE.indexOf(r.why) >= 0 && /;(?!$)/.test(r.new));
A("no notice text keeps a semicolon inside a sentence", semi.length === 0, semi.map((r) => r.ord + " " + r.name).join(", "));
A("every row tagged semicolon takes one out, and every row tagged dash takes a dash, an arrow or a spaced hyphen out",
  rows.filter((r) => r.why === "semicolon").every((r) => r.old.includes(";"))
  && rows.filter((r) => r.why === "dash").every((r) => [EM, EN, ARROW, "-> ", " - "].some((d) => r.old.includes(d))),
  rows.filter((r) => r.why === "dash" && ![EM, EN, ARROW, "-> ", " - "].some((d) => r.old.includes(d))).map((r) => r.ord).join(","));
A("neither file holds a webhook address, a key or a token",
  [rec, reh].every((s) => !/discord(app)?\.com\/api\/webhooks/.test(s) && !/eyJ[A-Za-z0-9_-]{20,}/.test(s) && !/service_role/.test(s) && !/Bot [A-Za-z0-9._-]{30,}/.test(s)));

console.log("\n3. What the record may never touch");
const KEEP_OUT = ["_post_lock_notices", "_post_lineup_notice", "set_game_lineup", "award_eligible", "grant_cap_exception"];
A("no row targets _post_lock_notices, _post_lineup_notice, set_game_lineup or award_eligible (the position rulings release owns them), or grant_cap_exception",
  rows.every((r) => KEEP_OUT.indexOf(r.name) < 0) && KEEP_OUT.every((f) => !around.includes(f)), rows.filter((r) => KEEP_OUT.indexOf(r.name) >= 0).map((r) => r.ord).join(","));
A("no row targets the dormant abandonment work, and no new text mentions it (Rule 7.8)",
  rows.every((r) => !/abandonment/.test(r.name) && !/Rule 7\.8|check-in/i.test(r.new)));
A("no row touches the champion story: its title and its two paragraphs stay as they are until the commissioner rules",
  rows.every((r) => !/It''s over|take the final|win the championship'|are champions of the league|Congratulations to the/.test(r.old + r.new)),
  rows.filter((r) => /It''s over|take the final|are champions of the league/.test(r.old + r.new)).map((r) => r.ord).join(","));
A("the record sends nothing: no post, no bell and no DM of its own",
  !/discord_http_post\(|notify_|create_notification|club_notify|discord_dms/.test(sqlOf(rec.slice(i1)).replace(/'[^']*'/g, "''")));

console.log("\n4. The fixes that are more than punctuation");
const one = (name, frag) => of(name).filter((r) => r.new.includes(frag)).length === 1;
A("a withdrawn lineup: the room notice names the lineup deadline and the forfeit (Rule 3.2), and the refusal after the lock names the ten minute window (Rule 5.3)",
  one("clear_game_lineup", "A club without a full lineup of six at the night''s lineup deadline, 30 minutes before the night''s first game") && one("clear_game_lineup", "forfeits the game (Rule 3.2).")
  && one("clear_game_lineup", "A locked lineup cannot be withdrawn. A player in it can still be changed until 10 minutes after puck drop (Rule 5.3)."));
A("a suspended player: the club may trade them and may not waive them, and no club may request, claim or bid on a member without a club (Rules 7.2 and S2.5)",
  one("notify_suspension", "Your club may still trade you. It may not waive you while the suspension runs (Rule 7.2).")
  && one("notify_suspension", "No club may request you from the training camp pool, claim you off waivers or bid on you while it runs (Rules 7.2 and S2.5).")
  && one("pull_suspended_from_lineups", "They may still be traded.") && one("pull_suspended_from_lineups", "Your club may not waive them while the suspension runs (Rule 7.2).")
  && ["mgmt_request_move", "waive_player", "guard_roster_waive"].every((f) => one(f, "The club may still trade them."))
  && one("lift_suspension", "A club may request you, claim you off waivers or bid on you again."));
A("names: #staff-notifications, the CGHL league office, #season, and Team HQ, Front office",
  one("staff_channel_test", "#staff-notifications is connected.") && one("send_discord_test", "the CGHL league office. This channel is connected.")
  && of("_watch_season_switch").filter((r) => r.why === "name" && r.new.includes("#season")).length === 2 && one("mgmt_request_move", "Approve or deny it in Team HQ, Front office."));
const final = of("notify_discord_game_final");
A("every #games score post has a colon after its bold label and a plain hyphen in the score",
  final.length === 4 && final.every((r) => /\*\*: %s/.test(r.new)) && final.filter((r) => /%s-%s/.test(r.new)).length === 3 && one("notify_discord_game_final", "'🏒 **Final**: %s %s-%s %s%s'"));
const am = rows.filter((r) => r.why === "mentions" && count(r.new, AM) === 1 && count(r.old, "allowed_mentions") === 0);
A("the nine ops alert payloads say they may ping no one: one in _wd_alert, _watch_live_pulse and _watch_season_switch, six in automation_watchdog",
  am.length === 9 && of("_wd_alert").filter((r) => am.indexOf(r) >= 0).length === 1 && of("_watch_live_pulse").filter((r) => am.indexOf(r) >= 0).length === 1
  && of("_watch_season_switch").filter((r) => am.indexOf(r) >= 0).length === 1 && of("automation_watchdog").filter((r) => am.indexOf(r) >= 0).length === 6
  && chk.includes("('public.automation_watchdog()', 6)"), am.length);
A("the sign-up post takes <, > and @ out of the EA ID a member types",
  one("notify_discord_signup", "select coalesce(nullif(translate(ea_id, '<>@', ''),''),'not provided'),") && chk.includes("notify_discord_signup does not strip the EA ID"));
const wd = of("automation_watchdog").filter((r) => r.why === "watchdog");
/* review, 2026-12-22: the ea-poll alert keeps "Check the Netlify function.". Between game windows only the Netlify
   fallback stamps rl_ea-poll (netlify/functions/ea-poll.js ranRecently, every 5 minutes), and the bot server's poller
   stamps it only after a real EA poll (bot/ea-poll.mjs), so a stale rl_ea-poll with a fresh rl_ea-poll-vm means the
   Netlify function stopped. Telling that alert's reader that box scores wait on the bot server would be false. */
A("the watchdog watches the EA poller's own heartbeat at 10 minutes and sends the reader of an ea-poll-vm or ea-lookup alert to the bot server, the list entry and the alert text only",
  wd.length === 2 && wd[0].new.includes("('ea-poll', interval '30 minutes'),") && wd[0].new.includes("('ea-poll-vm', interval '10 minutes'),")
  && wd[1].new.includes("when v_hb.fn in ('ea-poll-vm', 'ea-lookup')") && wd[1].new.includes("systemctl status chel-ea-poll")
  && wd[1].new.includes("Box scores and the site''s EA club search wait until the bot server''s EA service runs.") && !/then '[^\n]*Netlify/.test(wd[1].new));
A("...and the ea-poll alert keeps the Netlify line: no row puts ea-poll on the bot server's text or takes \"Check the Netlify function.\" away",
  !/in \('ea-poll',/.test(wd[1].new) && rows.every((r) => !r.old.includes("Check the Netlify function")) && chk.includes("when v_hb.fn in (''ea-poll-vm'', ''ea-lookup'')"));
const en = of("enforce_unsigned_contracts");
A("contract enforcement returns 0 in a market season, after its heartbeat and before its loop, with Rule 2.5 quoted beside it",
  en.length === 1 && en[0].why === "contracts" && en[0].new.indexOf(en[0].old) === 0 && en[0].new.trim().endsWith("if public.market_on(s.id) then return 0; end if;")
  && en[0].new.includes("Rule 2.5: \"Every contract\n     expires when its season ends\"") && chk.includes("enforce_unsigned_contracts does not return before its loop in a market season"));

/* review, 2026-12-22: staff_briefing posts only when md5(its sentence) differs from app_config staff_briefing_hash.
   Taking the arrow out of the sentence changes the hash, so an unchanged backlog would have posted a second time on
   the first run after the apply (with the staff ping when a case is past 48 hours). A wording change to a text a
   function hashes needs this pairing every time. */
const sb = of("staff_briefing");
A("the staff briefing loses its arrow without posting an unchanged backlog again: a stored hash of the old sentence still counts as posted",
  sb.length === 2 && sb[0].why === "dash" && sb[0].old.includes(ARROW) && sb[1].why === "dedupe" && sb[1].old === "if v_last = v_hash then return 0; end if;"
  && sb[1].new.trim().endsWith("if v_last = v_hash or v_last = md5(replace(msg, '. https://', '. ' || chr(8594) || ' https://')) then return 0; end if;")
  && !sb[1].new.includes(ARROW) && ARROW.charCodeAt(0) === 8594
  && (sb[0].new.replace(/'/g, "")).split(". https://").join(". " + ARROW + " https://") === sb[0].old.replace(/'/g, "")
  && chk.includes("staff_briefing would post an unchanged backlog again"), JSON.stringify(sb.map((r) => r.ord + " " + r.why)));
const hashed = fns.filter((f) => rows.some((r) => r.fn === f && /md5\(/.test(r.old + r.new)));
A("...and it is the only patched function whose row touches a hash", hashed.length === 1 && hashed[0] === "public.staff_briefing()", hashed.join(" "));

console.log("\n5. The rehearsal");
const stmts = rec.slice(rec.indexOf("set local lock_timeout"), rec.indexOf("end $chk$;") + "end $chk$;".length);
const probe = reh.slice(reh.indexOf("do $probe$"));
A("the rehearsal runs the old staff briefing once, then the record's statements byte for byte, then one probe block",
  count(reh, stmts) === 1 && reh.indexOf("do $probe$") > reh.indexOf(stmts) && count(reh, "do $probe$") === 1
  && count(reh, "do $pre$\nbegin\n  perform public.staff_briefing();\nend $pre$;") === 1 && reh.indexOf("do $pre$") < reh.indexOf(stmts));
A("it opens and closes no transaction of its own and has no handler anywhere, so nothing before the raise can commit",
  !/^\s*(begin|commit|rollback|start transaction)\s*;/im.test(reh) && !/exception\s+when/i.test(reh));
A("the probes run under tags T1 to T8 in order: the counts, the grants against the copy taken before the patch, definer and settings, the new strings, an ops alert that pings no one, contract enforcement, the watchdog, the staff briefing",
  [1, 2, 3, 4, 5, 6, 7, 8].every((n) => probe.includes("-- T" + n + " ") && probe.includes("v_out := v_out || 'T" + n + " "))
  && [1, 2, 3, 4, 5, 6, 7].every((n) => probe.indexOf("-- T" + n + " ") < probe.indexOf("-- T" + (n + 1) + " "))
  && probe.includes("v_ret := public.staff_briefing();") && probe.includes("if v_ret <> 0 or n <> 0 then")
  && probe.includes("p.proacl::text is distinct from b.acl") && probe.includes("p.prosecdef <> b.prosecdef or p.proconfig is distinct from b.proconfig")
  && probe.includes("r.j->'allowed_mentions'->'parse' = '[]'::jsonb") && probe.includes("perform public.automation_watchdog();")
  && probe.includes("v_ret := public.enforce_unsigned_contracts();"));
A("it ends in an uncaught raise that carries the results, with nothing after it",
  /raise exception 'REHEARSAL OK: % Bodies md5 %\. Each: %', v_out, v_def, v_each;\nend \$probe\$;\s*$/.test(sqlOf(reh)));
A("the probe reports whether an ops webhook is set, never its address", probe.includes("is not null into v_has_hook") && !/v_out := v_out \|\|[^;]*\bvalue\b/.test(probe) && !/select value into v_(out|titles)/.test(probe));

console.log("\n" + pass + "/" + (pass + fail) + " checks passed" + (fail ? "\n" + fail + " FAILED" : ""));
process.exit(fail ? 1 : 0);
