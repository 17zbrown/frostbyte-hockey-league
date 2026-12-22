/* v6.11 (2026-12-22): watchdog upkeep, from the full audit of 2026-12-22 (automations-3, 4, 8, 15 and discordsql-16).
   Commissioner, 2026-12-22: "This needs to be a full audit to ensure everything is as close to perfect as possible."
   and "I dont like "-" or ";" in my sentences as it make it feel like AI."
   The record (sql/2026-12-22-watchdog-upkeep-v611.sql) swaps text inside live function bodies: eight jobs join the
   watchdog's hand list and a new check says when that list and cron.job stop agreeing, a failed run that a clean run
   followed is reported, every database heartbeat writer sets updated_at with its value, and #transactions stops making
   mentions by substring. The database half is proved by the record's own self-check and by its rolled-back rehearsal.
   This file pins what a later edit of the record could break without anyone noticing:
   1. The database change protocol, the same shape as sql/2026-12-22-notice-copy-v604.sql.
   2. The job list: the eight jobs and their limits, the one name on the ignore list, the daily hold.
   3. The schedule record (sql/2026-12-22-cron-schedule-record-v611.sql): never applied, 33 jobs, and every job the
      watchdog lists is in it.
   4. A failed run: the new branch only adds, shares the six hour hold and leaves an old result alone.
   5. Heartbeats: 18 writes in 15 functions gain updated_at and nothing else, and no later record may take it back.
   6. #transactions: both loops gone, with the reason they may go checked on the database.
   7. What the record may never do, and the rehearsal. */
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const ch = (n) => String.fromCharCode(n), EM = ch(0x2014), EN = ch(0x2013), ARROW = ch(0x2192);

const REC = "sql/2026-12-22-watchdog-upkeep-v611.sql", REH = "sql/2026-12-22-watchdog-upkeep-v611.rehearsal.sql", CRON = "sql/2026-12-22-cron-schedule-record-v611.sql";
const rec = R(REC), reh = R(REH), cron = R(CRON);
const sqlOf = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");
/* the swaps, as the record lists them: (order, function, why, $o$old$o$, $n$new$n$) */
const rows = [];
const rowRe = /\n  \((\d+), '(public\.([a-z0-9_]+)\([a-z0-9_ ,\[\]]*\))', '([a-z]+)', \$o\$([\s\S]*?)\$o\$, \$n\$([\s\S]*?)\$n\$\)(?=[,;]\n)/g;
let m;
while ((m = rowRe.exec(rec))) rows.push({ ord: +m[1], fn: m[2], name: m[3], why: m[4], old: m[5], new: m[6] });
const fns = Array.from(new Set(rows.map((r) => r.fn)));
const of = (name, why) => rows.filter((r) => r.name === name && (!why || r.why === why));
const head = rec.slice(0, rec.indexOf("set local lock_timeout")), i0 = rec.indexOf("insert into pg_temp.watchdog_upkeep_rows"), i1 = rec.indexOf("-- 2) every patched function");
const around = sqlOf(rec.slice(0, i0) + rec.slice(i1));          // every statement but the rows
const aroundCode = around.replace(/\$(am|q|re)\$[\s\S]*?\$\1\$/g, "''");   // ...and with the self-check's dollar-quoted patterns blanked: they are text, not statements
const patch = rec.slice(rec.indexOf("do $patch$"), rec.indexOf("end $patch$;")), chk = rec.slice(rec.indexOf("do $chk$"), rec.indexOf("end $chk$;"));
/* the code of a row with its comments taken out, and the text literals of that code */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--.*$/gm, "");
const literals = (s) => (code(s).match(/'(?:[^']|'')*'/g) || []).map((x) => x.slice(1, -1).split("''").join("'"));

console.log("1. The database change protocol");
A("the header quotes the commissioner and keeps the house rules: no dash, no spaced hyphen",
  head.includes("\"This needs to be a full audit to ensure everything is as close to perfect as possible.") && head.includes("I dont like \"-\" or")
  && !head.includes(EM) && !head.includes(EN) && !/ - /.test(head));
/* v6.11 (main session, 2026-12-22): the record went in. The header now carries the rehearsal result and the apply, as the
   database change protocol asks, in place of the builder's "NOT rehearsed and NOT applied". */
A("the header records the production rehearsal and the apply, with the migration name and the audit result",
  head.includes("REHEARSED on production on 2026-12-22") && head.includes("REHEARSAL OK") && head.includes("Bodies md5 a22ebda83804ce70ef6b2201bffa27b8")
  && head.includes("APPLIED on 2026-12-22") && head.includes("v611_watchdog_upkeep (migration 20261222210511)") && head.includes("tools/sql/grant-audit.sql after it")
  && !head.includes("NOT rehearsed and NOT applied") && head.includes(REH) && head.includes(CRON) && head.includes("tools/watchdog-upkeep-v611.test.cjs"));
A("the record opens with a two second lock timeout, and its only tables are two temporary ones dropped at commit",
  around.trim().indexOf("set local lock_timeout = '2s';") === 0 && count(around, "create temp table") === 2 && count(around, "on commit drop") === 2
  && !/create\s+table/i.test(around));
A("the rows parse, numbered 1 to N with no gap, and the patch refuses any other count of rows or of functions",
  rows.length === 25 && fns.length === 16 && rows.every((r, i) => r.ord === i + 1) && count(rec, "$o$") === 2 * rows.length && count(rec, "$n$") === 2 * rows.length
  && patch.includes("if v_rows <> " + rows.length + " or v_fns <> " + fns.length + " or "), rows.length + " rows, " + fns.length + " functions");
A("every row has an old and a new text that differ, a known tag, and no dollar tag the record uses",
  rows.every((r) => r.old && r.new && r.old !== r.new && ["list", "failure", "heartbeat", "mention"].indexOf(r.why) >= 0
    && !/\$(o|n|patch|chk|probe|am|q|re|function)\$/.test(r.old + r.new)), JSON.stringify(rows.filter((r) => !r.old || !r.new || r.old === r.new).map((r) => r.ord)));
A("the patch reads the live definition, raises unless the old text is in it exactly once, and replaces it (grants, definer and search_path are kept by CREATE OR REPLACE)",
  patch.includes("v_def := pg_get_functiondef(r.fn::regprocedure);") && patch.includes("n := (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text);")
  && /if n <> 1 then\s+raise exception/.test(patch) && patch.includes("execute replace(v_def, r.old_text, r.new_text);")
  && patch.includes("for r in select * from pg_temp.watchdog_upkeep_rows order by ord loop"));
/* the handler of the new section 4c is function text, inside a row. The record's own blocks have none. */
A("bodies only: no grant, revoke, drop, alter, truncate, delete or update statement, no trigger, and no handler in the record's own blocks",
  !/\b(grant|revoke|truncate)\b/i.test(around) && !/\b(drop|alter)\s+(table|function|policy|trigger|schema|role)\b/i.test(around)
  && !/\bcreate\s+(or\s+replace\s+)?(trigger|function|policy|index)\b/i.test(around)
  && !/\b(delete\s+from|update\s+\w)/i.test(aroundCode) && !/exception\s+when/i.test(around));
A("no row holds table DDL either: the rehearsal-lock trap of 2026-12-17",
  rows.every((r) => !/\b(alter|create|drop)\s+(table|trigger|index|policy)\b/i.test(code(r.new))));
A("the state before the first swap is copied (definer, settings, grants, owner, arguments, result, body) before the patch runs",
  rec.indexOf("create temp table watchdog_upkeep_before") > i0 && rec.indexOf("create temp table watchdog_upkeep_before") < rec.indexOf("do $patch$")
  && /p\.prosecdef, p\.proconfig, p\.proacl::text as acl, p\.proowner/.test(around) && around.includes("md5(p.prosrc) as src_md5"));
/* results recorded later go in comments, so the last statement is read with the comment lines taken out */
A("the closing self-check follows the patch, is the last statement, and raises on each thing that could be wrong",
  rec.indexOf("do $chk$") > rec.indexOf("end $patch$;") && sqlOf(rec).trim().endsWith("end $chk$;") && count(chk, "raise exception") >= 14
  && chk.includes("the new text is in the function % times, not once") && chk.includes("the old text is still in the function")
  && chk.includes("p.proacl::text is not distinct from b0.acl")
  && chk.includes("p.prosecdef = b0.prosecdef and p.proconfig is not distinct from b0.proconfig") && chk.includes("md5(p.prosrc) <> b0.src_md5")
  && chk.includes("if n <> " + fns.length + " then"));
A("no file here holds a webhook address, a key or a token",
  [rec, reh, cron].every((s) => !/discord(app)?\.com\/api\/webhooks/.test(s) && !/eyJ[A-Za-z0-9_-]{20,}/.test(s) && !/service_role/.test(s) && !/Bot [A-Za-z0-9._-]{30,}/.test(s)));

console.log("\n2. The job list (automations-3)");
const wdList = of("automation_watchdog", "list");
const added = wdList.filter((r) => r.new.includes("('flush-mgmt-moves', interval '"))[0] || { new: "", old: "" };
const sec4c = wdList.filter((r) => r.new.includes("-- 4c) "))[0] || { new: "", old: "" };
const EIGHT = { "flush-mgmt-moves": "1 hour", "club-season-close": "1 hour", "availability-nudge": "1 hour", "night-recap": "1 hour", "owner-app-resolve": "1 hour",
  "owner-decision-watch": "3 hours", "cron-history-purge": "26 hours", "member-deletions-purge": "26 hours" };
/* one insertion: what the row found is still there, whole and in order, around the new lines */
const addsOnly = (r) => { let p = 0; while (p < r.old.length && r.old[p] === r.new[p]) p++; return r.new.length > r.old.length && r.new.endsWith(r.old.slice(p)); };
A("four rows keep the list, and each one only adds: the text it found is still there, whole and in order, around the new lines",
  wdList.length === 4 && wdList.every(addsOnly), wdList.filter((r) => !addsOnly(r)).map((r) => r.ord).join(","));
const addedJobs = (code(added.new.slice(added.old.length)).match(/\('([a-z0-9-]+)', interval '([^']+)'\),/g) || []).map((x) => x.slice(2, x.indexOf("',")));
A("the eight jobs nobody watched join the list, each with its limit, after the last job already on it",
  added.new.indexOf(added.old) === 0 && added.old.trim() === "('weekly-staff-report', interval '8 days')," && addedJobs.length === 8
  && Object.keys(EIGHT).every((j) => count(added.new, "('" + j + "', interval '" + EIGHT[j] + "'),") === 1) && addedJobs.every((j) => j in EIGHT), addedJobs.join(" "));
const ignore = ((code(sec4c.new).match(/<> all \(array\[([\s\S]*?)\]\)/) || [])[1] || "").match(/'[^']+'/g) || [];
A("the ignore list of section 4c holds one name, the watchdog's own job",
  ignore.length === 1 && ignore[0] === "'automation-watchdog'" && sec4c.new.includes("It cannot report its own silence"), ignore.join(" "));
A("section 4c reads the names from section 4's own loop, so there is one list, and it parses no cron string",
  wdList.some((r) => r.new.includes("v_listed := array_append(v_listed, v_stale.jobname::text);") && r.old.includes("  loop\n    select max(d.end_time) into v_last\n"))
  && sec4c.new.includes("<> all (v_listed)") && sec4c.new.includes("= any (v_listed)") && rows.every((r) => !/\bschedule\b/.test(code(r.new))));
A("it alerts once a day at most, through _wd_alert, for an unlisted active job or a listed job that is gone or switched off",
  count(sec4c.new, "if v_prev is null or now() - v_prev > interval '24 hours' then") === 1 && count(sec4c.new, "from public.app_config where key = 'wd_cronlist_alerted';") === 1
  && count(sec4c.new, "perform public._wd_alert('wd_cronlist_alerted', 'Database job list out of date',") === 1
  && sec4c.new.includes("' scheduled but not on the watchdog''s list. '") && sec4c.new.includes("' on the list but no longer scheduled, or switched off. '")
  && sec4c.new.includes("where j.active and") && sec4c.new.includes("and j.active)"));
A("a listed job counts as gone only once the check has seen it running, and that limit is marked",
  sec4c.new.includes("from public.app_config where key = 'wd_cronlist_seen';") && sec4c.new.includes("values ('wd_cronlist_seen', v_keep::text)")
  && /shortcut: a job put on the list before it is ever scheduled is not reported, revisit if /.test(sec4c.new));
A("section 4c runs in its own block before section 5, and a failure of it rings a bell and never stops the watchdog in silence",
  sec4c.old === "  -- 5) dead Discord webhooks (pg_net responses in the recent window)\n" && sec4c.new.endsWith(sec4c.old)
  && /\n  begin\n[\s\S]*\n  exception when others then\n    perform public\.notify_commissioners\(null, 'flag', 'Watchdog: the job list check failed', left\(sqlerrm, 300\), 'automations', null\);\n  end;\n/.test(sec4c.new)
  && rows.every((r) => !/when others then\s+null/.test(code(r.new))));
A("the record adds no ops post of its own to the watchdog: both new alerts go out through _wd_alert, which may ping no one",
  rows.every((r) => !code(r.new.split(r.old).join("")).includes("discord_http_post(")) && chk.includes("('public.automation_watchdog()', 6), ('public._wd_alert(text,text,text)', 1)")
  && chk.includes("$am$'allowed_mentions', jsonb_build_object('parse', jsonb_build_array())$am$"));
const said = rows.filter((r) => r.why === "list" || r.why === "failure").reduce((a, r) => a.concat(literals(r.new.split(r.old).join(""))), []);
const badSaid = said.filter((s) => s.includes(";") || s.includes(EM) || s.includes(EN) || s.includes(ARROW) || / - /.test(s) || /colour|centre|cancelled/.test(s));
A("no text a new alert says holds a dash, an arrow, a spaced hyphen or a semicolon", said.length >= 12 && badSaid.length === 0, badSaid.join(" | "));
A("the self-check stops the record when cron.job and the list disagree on the day it is applied, in both directions",
  chk.includes("cron.job runs a job that is on neither the watchdog''s list nor its ignore list: %") && chk.includes("the watchdog''s list names a job that is not scheduled, or is switched off: %")
  && chk.includes("<> all (v_jobs || 'automation-watchdog'::text)"));

console.log("\n3. The schedule record (automations-15)");
const cronLines = cron.split("\n");
const sched = cronLines.map((l) => /^-- select cron\.schedule\('([a-z0-9-]+)', '([^']+)', \$cmd\$(.+)\$cmd\$\);$/.exec(l)).filter(Boolean).map((x) => ({ job: x[1], when: x[2], cmd: x[3] }));
const byJob = {}; sched.forEach((s) => { byJob[s.job] = s; });
A("the schedule record is never applied: every line of it is a comment, and its header says so",
  cronLines.every((l) => l === "" || /^--/.test(l)) && cron.includes("THIS FILE IS A RECORD AND IS NEVER APPLIED. Every statement in it is a comment.") && sqlOf(cron).trim() === "");
A("it records 33 jobs, each once, with a schedule and a command",
  sched.length === 33 && Object.keys(byJob).length === 33 && count(cron, "cron.schedule('") === 33 && sched.every((s) => s.when && s.cmd), sched.length);
A("no command in it holds an address or a key, and every record it names is in sql/",
  sched.every((s) => !/https?:|Bearer|apikey|secret/i.test(s.cmd)) && (cron.match(/sql\/[0-9A-Za-z.-]+\.sql/g) || []).every((p) => fs.existsSync(path.join(root, p))),
  (cron.match(/sql\/[0-9A-Za-z.-]+\.sql/g) || []).filter((p) => !fs.existsSync(path.join(root, p))).join(" "));
const vJobs = (chk.slice(chk.indexOf("v_jobs text[] := array["), chk.indexOf("];")).match(/'([a-z0-9-]+)'/g) || []).map((x) => x.slice(1, -1));
A("every job name the watchdog lists is in the schedule record, and the record holds no job the watchdog neither lists nor ignores",
  vJobs.length === 32 && new Set(vJobs).size === 32 && vJobs.every((j) => j in byJob) && vJobs.indexOf("automation-watchdog") < 0
  && Object.keys(byJob).every((j) => vJobs.indexOf(j) >= 0 || ignore.indexOf("'" + j + "'") >= 0),
  vJobs.filter((j) => !(j in byJob)).concat(Object.keys(byJob).filter((j) => vJobs.indexOf(j) < 0 && ignore.indexOf("'" + j + "'") < 0)).join(" "));
A("the eight jobs added to the list are among them, and the self-check reads each of the 32 from section 4 exactly once",
  Object.keys(EIGHT).every((j) => vJobs.indexOf(j) >= 0) && chk.includes("for r in select x.job from unnest(v_jobs) as x(job) loop")
  && chk.includes("lists % % times, not once") && chk.includes("cardinality(v_jobs) <> 32"));
/* shortcut: three schedule shapes are told apart by their text, revisit if a job is added on any other shape */
const limitFor = (when) => (/^\*\/(5|10|15) \* \* \* \*$/.test(when) ? "1 hour" : /^\d+ \* \* \* \*$/.test(when) ? "3 hours" : /^\d+ \d+ \* \* \*$/.test(when) ? "26 hours" : "?");
A("each of the eight has the limit the list gives a job on its schedule: an hour up to every 15 minutes, three hours hourly, 26 hours daily",
  Object.keys(EIGHT).every((j) => byJob[j] && limitFor(byJob[j].when) === EIGHT[j]), Object.keys(EIGHT).filter((j) => !byJob[j] || limitFor(byJob[j].when) !== EIGHT[j]).join(" "));
A("the command of owner-app-resolve is the one its own record scheduled, and the header says where it came from",
  byJob["owner-app-resolve"] && R("sql/2026-10-13-owner-decision-week-v396.sql").includes("select cron.schedule('owner-app-resolve', '" + byJob["owner-app-resolve"].when + "', '" + byJob["owner-app-resolve"].cmd + "');")
  && cron.includes("Confirm it against cron.job"));

console.log("\n4. A failed run that a clean run followed (automations-4)");
const lf = of("automation_watchdog", "failure");
/* the row found the last statement of the old alert and the two "end if" that close it. It writes that statement
    back, then the stamp, then the first "end if", then the new branch, then the second "end if". */
const CLOSE = "        end if;\n      end if;\n";
const lfKept = lf.length ? lf[0].old.slice(0, -CLOSE.length) : "x";
const lfAt = lf.length ? lf[0].new.indexOf("      elsif ") : -1;
const lfStamp = lf.length && lfAt > 0 ? code(lf[0].new.slice(lfKept.length, lfAt)) : "", lfNew = lfAt > 0 ? lf[0].new.slice(lfAt) : "";
A("one row, and it only adds: the old alert for a failing job stands as it was, and the new branch is an elsif of the same if",
  lf.length === 1 && lf[0].old.endsWith(CLOSE) && lf[0].old.indexOf("          insert into public.app_config(key,value) values (v_marker, now()::text)") === 0
  && lf[0].new.indexOf(lfKept) === 0 && lf[0].new.endsWith(CLOSE) && count(code(lf[0].new), "elsif ") === 1
  && /^\s*if [^;]* then\s+insert into public\.app_config[^;]*;\s+end if;\s+end if;\s*$/.test(lfStamp) && lfNew.endsWith("        end if;\n      end if;\n")
  && lfNew.indexOf("      elsif (v_res.value::jsonb->'lastFailure'->>'at') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' then\n") === 0);
A("a result without lastFailure behaves as before: every read of the field sits behind the test that it holds a time",
  lf.length === 1 && count(lf[0].new, "(v_res.value::jsonb->'lastFailure'->>'at') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' then") === 2
  && count(code(lf[0].new).split("~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' then")[0], "lastFailure") === 1);
A("it alerts only on a failure newer than the last one alerted on, and remembers that failure's own time",
  lfNew.includes("select nullif(value,'')::timestamptz into v_prev from public.app_config where key = 'wd_lastfail_'||v_res.key;")
  && lfNew.includes("if v_prev is null or v_last > v_prev then") && count(lf[0].new, "values ('wd_lastfail_'||v_res.key, v_res.value::jsonb->'lastFailure'->>'at')") === 2);
A("it shares the six hour hold of the old alert, so a job that fails on and off posts at most once in six hours",
  lfNew.includes("into v_prev from public.app_config where key = 'wd_fail_'||v_res.key;") && lfNew.includes("if v_prev is null or now() - v_prev > interval '6 hours' then")
  && count(lfNew, "perform public._wd_alert('wd_fail_'||v_res.key, 'Automation failed a run',") === 1);
A("the alert says when it failed, that it then ran clean, how many errors and the last one, in short plain sentences",
  lfNew.includes("' failed at '||to_char(v_last at time zone 'America/New_York','Mon DD HH12:MI AM')||' ET, then ran clean. '") && lfNew.includes("then '1 error. '")
  && lfNew.includes("||' errors. '") && lfNew.includes("coalesce('Last error: '||left(nullif(v_res.value::jsonb->'lastFailure'->>'lastError',''), 500), 'It gave no detail.')"));
A("the old alert stamps the same memory when the failing result carries the field, so one failure is never reported twice",
  lf.length === 1 && lf[0].new.indexOf("values ('wd_lastfail_'||v_res.key") < lf[0].new.indexOf("elsif ") && chk.includes("'''wd_lastfail_''||v_res.key', ''))) / length('''wd_lastfail_''||v_res.key') <> 3"));

console.log("\n5. Heartbeats (automations-8)");
const hb = rows.filter((r) => r.why === "heartbeat");
const WRITERS = ["_deadline_sweep", "_place_for_unused_picks", "announce_lifecycle", "auto_assign_latecomers", "availability_nudge_tick", "close_season_awards", "compute_potw",
  "distribute_unproven_rookies", "enforce_unsigned_contracts", "night_recap_sweep", "owner_decision_watch", "playoff_autopilot", "staff_briefing", "weekly_staff_report", "automation_watchdog"];
const hbFns = Array.from(new Set(hb.map((r) => r.name)));
A("18 writes in 15 functions, two each in availability_nudge_tick, distribute_unproven_rookies and playoff_autopilot",
  hb.length === 18 && hbFns.length === 15 && WRITERS.every((w) => hbFns.indexOf(w) >= 0)
  && ["availability_nudge_tick", "distribute_unproven_rookies", "playoff_autopilot"].every((w) => of(w, "heartbeat").length === 2), hb.length + " in " + hbFns.length);
const hbBad = hb.filter((r) => !(/^\('rl_[a-z_-]+',/.test(r.old) && /on conflict \(key\) do update set value ?= ?excluded\.value;$/.test(r.old)
  && r.new.indexOf(r.old.slice(0, -1) + ", updated_at = now();") === 0
  && /^\s*\/\*[^*]*\*\/$/.test(r.new.slice(r.old.length - 1 + ", updated_at = now();".length))));
A("each of them is the upsert of one rl_ key and gains only \", updated_at = now()\" and a comment that says why",
  hbBad.length === 0, hbBad.map((r) => r.ord + " " + r.name).join(", "));
A("the System tab's read is left alone: no row targets ops_job_health, which keeps reading updated_at",
  rows.every((r) => r.name !== "ops_job_health") && !around.includes("ops_job_health") && head.includes("public.ops_job_health is not changed: it keeps reading updated_at and never a value."));
const RIGHT = ["public.market_tick()", "public._market_tick_result(text[])", "public.network_check_sweep()", "public.network_check_signup()"];
const beatBlock = chk.slice(chk.indexOf("-- heartbeats (automations-8)"), chk.indexOf("-- the watchdog's list (automations-3)"));
const beatFns = (beatBlock.match(/\('(public\.[a-z0-9_]+\([^']*\))', \d+\)/g) || []).map((x) => x.slice(2, x.indexOf("',")));
A("the self-check counts the stamped upserts of all 15, and reads the four writers that were already right so the header's claim is proved on the database",
  beatFns.length === 19 && fns.filter((f) => hb.some((r) => r.fn === f)).every((f) => beatFns.indexOf(f) >= 0) && RIGHT.every((f) => beatFns.indexOf(f) >= 0 && fns.indexOf(f) < 0)
  && ["market_tick", "_market_tick_result", "network_check_sweep", "network_check_signup"].every((w) => head.includes(w))
  && beatBlock.includes("if a <> 0 or b <> r.want then"), beatFns.length);
/* A later record that writes one of these functions out in full must carry the clause, or the age on the System tab
   freezes again and nothing says so. Later means a version above v604, a date after 2026-12-22, or another record of
   this audit. shortcut: a later record that patches by text swap is not read here, revisit if a swap ever rewrites a heartbeat upsert */
const PLAIN = /\('rl_[^']*',[^;]*on conflict \(key\) do update set value ?= ?excluded\.value;/;
const later = fs.readdirSync(path.join(root, "sql")).filter((f) => /\.sql$/.test(f) && !/\.rehearsal\.sql$/.test(f) && [REC, CRON].indexOf("sql/" + f) < 0)
  .filter((f) => { const v = /-v(\d+)[a-z]?\.sql$/.exec(f); return (v && +v[1] > 604) || /vAUDIT/.test(f) || f.slice(0, 10) > "2026-12-22"; });
const undone = later.filter((f) => { const s = R("sql/" + f); return WRITERS.some((w) => new RegExp("create\\s+or\\s+replace\\s+function\\s+public\\." + w + "\\s*\\(", "i").test(s)) && PLAIN.test(s); });
A("no later record redefines one of the 15 writers with a heartbeat upsert that stops at the value", undone.length === 0, undone.join(" "));

console.log("\n6. #transactions (discordsql-16)");
const tx = of("notify_discord_transaction", "mention");
const loops = tx.filter((r) => r.old.includes("end loop;"))[0] || { old: "", new: "" };
A("two rows: the two loop variables go, and both substring loops go with them",
  tx.length === 2 && tx.some((r) => r.old.includes("m record; t record; s record;") && r.new.trim() === "declare v_icon text; v_msg text; v_plain text; s record;")
  && count(loops.old, "end loop;") === 2 && loops.old.includes("position(gamertag in v_msg)") && loops.old.includes("position(name in v_msg)") && count(loops.old, "replace(v_msg") === 2);
/* v6.11 (main session, 2026-12-22): the first production rehearsal stopped on this pair. Each row is applied with its own
   CREATE OR REPLACE and plpgsql compiles the body every time, so the loops must go before the two variables they use. */
A("the loops go in an earlier row than the two variables they use, so every half-patched body still compiles",
  loops.ord > 0 && tx.some((r) => r.old.includes("m record; t record; s record;") && r.ord > loops.ord), tx.map((r) => r.ord).join(" "));
A("nothing else of the function is taken: the plain copy for the free agency post stays, and the row writes no code of its own",
  loops.old.indexOf("  v_plain := v_msg;\n") === 0 && loops.new.indexOf("  v_plain := v_msg;\n") === 0 && code(loops.new).trim() === "v_plain := v_msg;"
  && !loops.old.includes("notify_discord(") && !loops.old.includes("return new"));
A("the reason they may go is checked on the database: notify_discord pillifies what it posts, on word boundaries, for clubs and for gamertags",
  chk.includes("position('left(public._pillify(p_content), 1900)' in pg_get_functiondef('public.notify_discord(text,text,boolean)'::regprocedure)) = 0")
  && chk.includes("$q$pat := '(^|[^[:alnum:]_])' || $q$") && chk.includes("<> 2 then") && chk.includes("so the two loops may not be deleted")
  && chk.includes("$q$perform public.notify_discord('discord_transactions_webhook', v_icon || ' ' || v_msg);$q$"));

console.log("\n7. What the record may never do, and the rehearsal");
const DORMANT = new RegExp("aband" + "on", "i");
A("the dormant work is not touched and not named: no row targets it, and none of the three files holds its name",
  rows.every((r) => !DORMANT.test(r.fn + r.old + r.new)) && [rec, reh, cron].every((s) => !DORMANT.test(s)) && sched.every((s) => !DORMANT.test(s.job + s.cmd)));
A("the record sends nothing: no post, no bell and no DM of its own",
  !/discord_http_post\(|notify_|create_notification|club_notify|discord_dms/.test(sqlOf(rec.slice(i1)).replace(/\$(am|q|re)\$[\s\S]*?\$\1\$/g, "''").replace(/'(?:[^']|'')*'/g, "''")));
A("it deletes no config row and changes no search_path: those belong to other records",
  !/delete\s+from\s+public\.app_config/i.test(around) && rows.every((r) => !/delete\s+from\s+public\.app_config/i.test(code(r.new)) && !/search_path/i.test(r.old + r.new)));
const stmts = rec.slice(rec.indexOf("set local lock_timeout"), rec.indexOf("end $chk$;") + "end $chk$;".length);
const probe = reh.slice(reh.indexOf("do $probe$"));
A("the rehearsal runs the record's statements byte for byte, then one probe block",
  count(reh, stmts) === 1 && reh.indexOf("do $probe$") > reh.indexOf(stmts) && count(reh, "do $probe$") === 1);
A("it opens and closes no transaction of its own, and neither the record's own blocks nor the probe has a handler, so nothing before the raise can commit",
  !/^\s*(begin|commit|rollback|start transaction)\s*;/im.test(reh) && !/exception\s+when/i.test(probe) && !/exception\s+when/i.test(around));
A("the probes run under tags T1 to T8 in order: the counts, the grants against the copy taken before the patch, definer and settings, the new strings, the heartbeats, a failed run, the job list, a transaction post",
  [1, 2, 3, 4, 5, 6, 7, 8].every((n) => probe.includes("-- T" + n + " ") && count(probe, "'T" + n + " ") === 1)
  && [1, 2, 3, 4, 5, 6, 7].every((n) => probe.indexOf("-- T" + n + " ") < probe.indexOf("-- T" + (n + 1) + " ") && probe.indexOf("'T" + n + " ") < probe.indexOf("'T" + (n + 1) + " "))
  && [1, 2, 3, 4, 5, 6, 8].every((n) => probe.includes("v_out := v_out || 'T" + n + " ")) && /\n\s+\|\| 'T7 with nothing changed/.test(probe)
  && probe.includes("p.proacl::text is distinct from b.acl") && probe.includes("p.prosecdef <> b.prosecdef or p.proconfig is distinct from b.proconfig")
  && probe.includes("r.j->'allowed_mentions'->'parse' = '[]'::jsonb") && count(probe, "perform public.automation_watchdog();") === 3
  && probe.includes("c.updated_at = now()") && probe.includes("insert into public.transactions (season_id, type, description)"));
A("the drift it makes is its own and rolls back with it: one test job scheduled, one listed job switched off, nothing unscheduled",
  count(probe, "perform cron.schedule('wd-upkeep-rehearsal', '0 0 1 1 *', 'select 1');") === 1 && count(probe, "cron.schedule(") === 1
  && count(probe, "perform cron.alter_job(") === 1 && probe.includes("active := false") && !/cron\.unschedule/.test(reh) && !("wd-upkeep-rehearsal" in byJob));
A("its test results are three rows of jobs that do not exist, and it deletes nothing",
  ["a", "b", "c"].every((k) => probe.includes("('rl_wd-rehearsal-" + k + "_result', ")) && !/\bdelete\s+from\b/i.test(code(probe)) && !/\btruncate\b/i.test(code(probe)));
A("it ends in an uncaught raise that carries the results, with nothing after it",
  /raise exception 'REHEARSAL OK: % Bodies md5 %\. Each: %', v_out, v_def, v_each;\nend \$probe\$;\s*$/.test(sqlOf(reh)));
A("the probe reports whether a webhook is set, never its address, and names no member",
  probe.includes("is not null into v_has_hook") && !/v_out := v_out \|\|[^;]*\b(value|v_tag|v_did)\b/.test(probe) && !/select value into v_(out|titles)/.test(probe));

console.log("\n" + pass + "/" + (pass + fail) + " checks passed" + (fail ? "\n" + fail + " FAILED" : ""));
process.exit(fail ? 1 : 0);
