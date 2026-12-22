/* v5.32 (2026-12-11): the second-tagging network check (Rule 1.1).
   Commissioner, 2026-12-10: "set up the second tag tracking and send alerts to the staff notifications." On consent:
   "Can we build into our standard privacy policy so we do not have to have people manually click an agree button?"
   Commissioner, 2026-12-11: "Make sure the second tag check is togglable on and off in the control center. Push it
   silently when ready and do not mention any checker except in the privacy policy page." Asked again about the staff
   reports that day: "Yes, keep them".
   Pins the SQL record (the marks, the network definition, the sweep, the sign-up capture, the Control Center's switch,
   the job, the watchdog lists, the self-checks and the recorded rehearsal), the removal script, grant audit checks 4b,
   13 and 13b, the Control Center's System tab, the Privacy page on both sites (the one place a member reads about the
   check), the line beside the sign-up button, and where the check must NOT be named: Your data, Rule 1.1 in the RENDERED
   book (both formats) and the Season 2 site's copy, any other served file, and the changelog entry, found by version.
   Run: node tools/second-tag-network-check-v532.test.cjs
   When a check fails, fix the code or the text, never the check. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const noDash = (t) => !DASHES.test(t) && !/ - /.test(t);
/* SQL with its comments taken out, so a check on what the code does is not met by a comment about it */
const sqlCode = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*/g, "");
const count = (s, sub) => s.split(sub).length - 1;

/* ------------------------------------------------------------------ the SQL record */
console.log("## the SQL record");
const sql = R("sql/2026-12-11-second-tag-network-check-v532.sql");
/* the header's prose, its list bullets taken off (a bullet is not a spaced hyphen) */
const head = sql.split("\n").filter((l) => l.startsWith("--")).map((l) => l.replace(/^--\s?/, "").replace(/^\s*-\s+/, "")).join(" ").replace(/\s+/g, " ");
const code = sqlCode(sql);
A("it quotes the request, the consent ruling, the cost question and the rulings of December 11",
  head.includes('"set up the second tag tracking and send alerts to the staff notifications."')
  && head.includes('"Can we build into our standard privacy policy so we do not have to have people manually click an agree button?"')
  && head.includes("will it be easy to turn off/remove if needed?")
  && head.includes('"Make sure the second tag check is togglable on and off in the control center. Push it silently when ready and do not mention any checker except in the privacy policy page."')
  && head.includes('"Yes, keep them"'));
A("the marks: one row per member and network, a keyed hash, never the address; RLS on and every API role revoked",
  /create table public\.network_marks \(\s*profile_id uuid not null,\s*mark\s+bytea not null,/.test(code)
  && code.includes("primary key (profile_id, mark)") && code.includes("alter table public.network_marks enable row level security;")
  && code.includes("revoke all on table public.network_marks from public, anon, authenticated, service_role;")
  && !/\b(inet|cidr)\b[^\n]*,?\s*$/m.test(code.slice(code.indexOf("create table public.network_marks"), code.indexOf("create index network_marks_mark"))));
A("...no foreign key (it would lock profiles here and in the removal): the sweep deletes a deleted account's marks, and a self-check holds it",
  !/references\s+public\.profiles/.test(code.slice(code.indexOf("create table public.network_marks"), code.indexOf("create index network_marks_mark")))
  && code.includes("delete from public.network_marks m where not exists (select 1 from public.profiles p where p.id = m.profile_id);")
  && code.includes("where c.conrelid = 'public.network_marks'::regclass and c.contype = 'f') then")
  && code.includes("raise exception 'v5.32 check: network_marks has a foreign key"));
A("the key is made in Vault, once, and never leaves the database",
  code.includes("if not exists (select 1 from vault.secrets where name = 'network_check_key') then")
  && code.includes("perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'network_check_key',"));
A("the switch starts on, and the window opens at the install (nothing from before the notice)",
  code.includes("insert into public.app_config(key, value) values ('network_check_enabled', 'on') on conflict (key) do nothing;")
  && code.includes("insert into public.app_config(key, value) values ('network_check_since', now()::text)"));
const mk = code.slice(code.indexOf("create or replace function public._network_mark"), code.indexOf("revoke all on function public._network_mark"));
A("one definition of a network: IPv4 address, a mapped address read as IPv4, otherwise the IPv6 /64; HMAC-SHA256 under the key",
  /language sql\s+immutable\s+strict\s+set search_path to ''/.test(mk)
  && mk.includes("extensions.hmac(case when family(n.addr) = 4 then host(n.addr) else network(set_masklen(n.addr, 64))::text end,")
  && mk.includes("p_key, 'sha256')") && mk.includes("when p_ip <<= '::ffff:0:0/96'::inet then '0.0.0.0'::inet + (p_ip - '::ffff:0.0.0.0'::inet)"));
A("one provider's registered address space is a relay, wider than its published list (its edges pinned)",
  mk.includes("'104.16.0.0/12'") && mk.includes("'2a09:bac0::/29'") && mk.includes("'2606:4700::/32'") && mk.includes("'162.158.0.0/15'")
  && sql.includes('never "sync" it with that page'));
A("an address is turned into text only inside the network definition, and no text into an address (an error could quote it)",
  count(code, "host(") === 1 && count(mk, "host(") === 1 && !/\bip\s*::\s*text/.test(code) && !/\bip\s*\|\|/.test(code)
  && !/regexp_replace|\)\s*::\s*inet/.test(code));

const sw = code.slice(code.indexOf("create or replace function public.network_check_sweep()"), code.indexOf("revoke all on function public.network_check_sweep()"));
A("the sweep: SECURITY DEFINER, empty search_path, every lock waits at most five seconds",
  /returns integer\s+language plpgsql\s+security definer\s+set search_path to ''\s+set lock_timeout to '5s'/.test(sw));
A("it reads auth.sessions and never writes it", sw.includes("from auth.sessions s") && !/(insert\s+into|update|delete\s+from)\s+auth\.sessions/i.test(code));
A("a) a mark and its pair claims (all four kinds) go one (1) year after the last sighting, before the switch is read (so a pause keeps deleting)",
  sw.includes("delete from public.network_marks where last_seen < now() - interval '1 year';")
  && /delete from public\.discord_post_log\s+where kind in \('second_tag', 'second_tag_strong', 'second_tag_channel', 'second_tag_staffed'\)\s+and posted_at < now\(\) - interval '1 year';/.test(sw)
  && sw.indexOf("interval '1 year'") < sw.indexOf("from public.app_config a where a.key = 'network_check_enabled'"));
A("the staff check: a member named in an earlier channel report who joined league staff is told to the commissioners once (both members of the pair left out), while paused too",
  sw.includes("where c.kind = 'second_tag_channel' and p.role::text in ('staff', 'commissioner')")
  && sw.includes("join public.profiles p on p.id::text in (split_part(c.ref, ':', 1), split_part(c.ref, ':', 2))")
  && !/split_part\([^)]*\)\s*::\s*uuid/.test(sw)
  && sw.includes("insert into public.discord_post_log(kind, ref) values ('second_tag_staffed', r.id::text || '|' || r.ref) on conflict do nothing;")
  && sw.includes("select c.ref, c.posted_at, p.id, o.id as other_id,")
  && sw.includes("perform public.notify_commissioners(array_remove(array[r.id, r.other_id], null), 'flag', 'Second-tagging report names a staff member',")
  && sw.includes("', before they joined league staff, and can read it there now. Delete that post (Rule 1.1).', 'automations', null);")
  && sw.indexOf("('staff check: ' || sqlerrm)") < sw.indexOf("from public.app_config a where a.key = 'network_check_enabled'")
  && sql.includes("-- shortcut: the channel claim, and with it this notice, lasts one year while the Discord post stays, and the notice"));
A("b) the house switch: off, 0, false, no or paused (any case, any spaces) pause it; a pause clears the window start",
  sw.includes("select lower(btrim(a.value)) into v_switch from public.app_config a where a.key = 'network_check_enabled';")
  && sw.includes("if v_switch in ('off', '0', 'false', 'no', 'paused') then")
  && sw.includes("update public.app_config set value = '', updated_at = now() where key = 'network_check_since' and value <> '';"));
A("...a window start that will not read reopens the window now, and the run is written as failed",
  /begin\s+select nullif\(btrim\(a\.value\), ''\)::timestamptz into v_since from public\.app_config a where a\.key = 'network_check_since';\s+exception when others then\s+v_since := null;\s+v_errors := v_errors \|\| \('window start: ' \|\| sqlerrm\);\s+end;/.test(sw));
A("c) a sighting is the latest of created, updated and refreshed (UTC), inside the window, grouped before the upsert, an hour apart",
  count(sw, "greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'UTC')") === 3
  && sw.includes("> greatest(v_since, now() - interval '1 day')") && sw.includes("group by x.user_id, nm.mark) g")
  && sw.includes("o.last_seen >= g.last_seen - interval '1 hour'") && sw.includes("on conflict (profile_id, mark) do update set last_seen = excluded.last_seen"));
A("d) a newcomer is a member whose first-ever sign-up is in an upcoming or active season, removals counted",
  sw.includes("join public.seasons s on s.id = g.season_id and s.status in ('upcoming', 'active')")
  && sw.includes("from public.season_registration_removals x join public.seasons sx on sx.id = x.season_id"));
A("...a network five (5) or more members hold is never compared, nor a relay",
  sw.includes("select c.mark from public.network_marks c group by c.mark having count(*) >= 5") && sw.includes("and m1.mark not in (select c.mark from crowded c)")
  && sw.includes("and not m2.relay") && sw.includes("where not m1.relay"));
A("...strong: two shared networks used within seven (7) days of each other, or either account banned or suspended",
  sw.includes("count(distinct m1.mark) filter (where m1.first_seen <= m2.last_seen + interval '7 days'")
  && sw.includes("and m2.first_seen <= m1.last_seen + interval '7 days')::int as near")
  && sw.includes("coalesce(p.near >= 2 or pa.banned or pb.banned or public.is_suspended(p.a) or public.is_suspended(p.b), false) as strong"));
A("...at most three (3) reports and ten (10) attempts a run, strong first, the rest unclaimed for the next minute",
  sw.includes("order by strong desc, a, b") && sw.includes("exit when v_sent >= 3 or v_tries >= 10;")
  && sw.indexOf("exit when v_sent >= 3 or v_tries >= 10;") < sw.indexOf("insert into public.discord_post_log(kind, ref) values ('second_tag', v_ref)"));
A("...a pair already told is passed over without an attempt; a channel report waits unclaimed while no staff hook is set (as notify_staff_ch reads them)",
  sw.includes("continue when exists (select 1 from public.discord_post_log c where c.kind = 'second_tag' and c.ref = v_ref)")
  && sw.includes("where a.key in ('discord_staff_casework_webhook', 'discord_staff_webhook') and coalesce(a.value, '') <> '');")
  && sw.includes("if not r.office and not v_hook then v_held := v_held + 1; continue; end if;")
  && sw.indexOf("v_held := v_held + 1; continue;") < sw.indexOf("v_tries := v_tries + 1;")
  && sw.includes("v_errors := v_errors || ('reports: no staff webhook is set, so ' || v_held || ' staff report'"));
A("...each pair once, and once more when it turns strong (the claims are the ledger)",
  sw.includes("insert into public.discord_post_log(kind, ref) values ('second_tag', v_ref) on conflict do nothing;")
  && sw.includes("insert into public.discord_post_log(kind, ref) values ('second_tag_strong', v_ref) on conflict do nothing;")
  && sw.includes("if not v_first and not (r.strong and v_n = 1) then continue; end if;"));
A("...league staff in the staff notifications channel with no ping; a pair with a staffer or a commissioner to the commissioners alone, the pair left out",
  sw.includes("pa.role::text in ('staff', 'commissioner') or pb.role::text in ('staff', 'commissioner') as office")
  && sw.includes("perform public.notify_commissioners(array[r.a, r.b], 'flag', v_title,")
  && sw.includes("' Sent to the commissioners alone, because one of them is on league staff or is a commissioner.', 'users', null);")
  && sw.includes("perform public.notify_staff_ch(null, '**' || v_title || '**: ' || v_body, false);")
  && sw.indexOf("perform public.notify_staff_ch(") < sw.indexOf("values ('second_tag_channel', v_ref) on conflict do nothing;")
  && !/net\.http_post|discord_http_post/.test(sw));
A("...the report names the two members, never an address, and calls a match a lead",
  sw.includes("|| ' A match is a lead, not a finding (Rule 1.1).';") && sw.includes("'a sign-in network'") && !/v_body[^;]*\b(ip|mark)\b/.test(sw));
A("e) the two silent failures told to the commissioners, each at most every six hours",
  sw.includes("'Network check not recording'") && sw.includes("'Network check: shared networks'") && count(sw, "interval '6 hours'") === 2
  && sw.includes("from (select count(*) as n from public.network_marks group by mark having count(*) >= 5) c;"));
A("the deletions, the staff check, steps c, d and e and each report run in their own block; a failed report is written without its pair",
  count(sw, "exception when others then") === 8 && /exception when others then\s+v_sent := 0;\s+v_errors := v_errors \|\| \('reports: '/.test(sw)
  && ["deletions: ", "staff check: ", "window start: ", "recording: ", "report: ", "reports: ", "health check: "].every((t) => sw.includes("v_errors := v_errors || ('" + t + "' || sqlerrm);"))
  && !/v_errors := v_errors \|\| \([^;]*(v_ref|r\.a|r\.b|_name)/.test(sw));
A("the run's result is written for watchdog section 2 on a failure, and once when it clears",
  sw.includes("values ('rl_network-check_result', jsonb_build_object('ok', false, 'lastError', left(array_to_string(v_errors, ' | '), 500),")
  && /begin\s+select a\.value::jsonb ->> 'ok' into v_ok from public\.app_config a where a\.key = 'rl_network-check_result';\s+exception when others then\s+v_ok := null;\s+end;/.test(sw)
  && sw.includes("elsif v_ok is distinct from 'true' then"));

const su = code.slice(code.indexOf("create or replace function public.network_check_signup()"), code.indexOf("revoke all on function public.network_check_signup()"));
A("the sign-up capture: SECURITY DEFINER, empty search_path, a lock waits at most one second",
  /returns trigger\s+language plpgsql\s+security definer\s+set search_path to ''\s+set lock_timeout to '1s'/.test(su));
A("...only a member's own sign-up, through the session their token names, inside the window, the switch honored",
  su.includes("if auth.uid() is distinct from new.profile_id then return null; end if;") && su.includes("v_sid := nullif(auth.jwt() ->> 'session_id', '')::uuid;")
  && su.includes("where s.id = v_sid and s.user_id = new.profile_id and s.ip is not null) x") && su.includes("where x.seen > v_since")
  && su.includes("if v_switch in ('off', '0', 'false', 'no', 'paused') then return null; end if;"));
A("...it never refuses a sign-up: the error goes to rl_network-check-signup_result, the last resort is a warning",
  count(su, "exception when others then") === 3 && su.includes("'rl_network-check-signup_result'") && su.includes("raise warning 'v5.32: the sign-up network capture failed")
  && su.includes("raise warning 'v5.32: the sign-up network capture was recorded, but its result could not be marked ok (%)', sqlerrm;")
  && /return null;\s*end;\s*\$fn\$/.test(su.slice(su.lastIndexOf("raise warning")) + "$fn$"));
A("...an AFTER INSERT OR UPDATE row trigger on season_registrations (it sees the row as written)",
  /create trigger network_check_signup_trg\s+after insert or update on public\.season_registrations\s+for each row execute function public\.network_check_signup\(\);/.test(code));
A("every function is revoked from the API roles; only the switch is granted back, to signed-in members, for the database to judge",
  ["public._network_mark(inet, text)", "public.network_check_sweep()", "public.network_check_signup()", "public.network_check_switch(boolean)"].every((f) => code.includes("revoke all on function " + f + " from public, anon, authenticated;"))
  && count(code, "grant execute on function") === 1 && code.includes("grant execute on function public.network_check_switch(boolean) to authenticated;"));
const nsw = code.slice(code.indexOf("create or replace function public.network_check_switch("), code.indexOf("revoke all on function public.network_check_switch(boolean)"));
A("the Control Center's switch: SECURITY DEFINER, empty search_path, five-second locks, commissioners only (42501 for anyone else)",
  /create or replace function public\.network_check_switch\(p_on boolean default null\)\s+returns jsonb\s+language plpgsql\s+security definer\s+set search_path to ''\s+set lock_timeout to '5s'/.test(nsw)
  && /begin\s+if not public\.is_commissioner\(\) then\s+raise exception 'commissioners only' using errcode = '42501';\s+end if;/.test(nsw));
A("...it reads the switch as the sweep does, writes only a change, and returns the state it holds",
  nsw.includes("select lower(btrim(a.value)) into v_was from public.app_config a where a.key = 'network_check_enabled';")
  && nsw.includes("v_on := v_was is null or v_was not in ('off', '0', 'false', 'no', 'paused');")
  && nsw.includes("if p_on is not null and p_on <> v_on then") && nsw.includes("return jsonb_build_object('enabled', v_on);")
  && nsw.includes("insert into public.app_config(key, value) values ('network_check_enabled', case when p_on then 'on' else 'off' end)"));
A("...off shuts the window (nothing from the time it was off is ever recorded), on opens it at that moment (the sign-up capture records at once), and every change leaves an audit row naming who, for the commissioners alone",
  /if p_on then\s+insert into public\.app_config\(key, value\) values \('network_check_since', now\(\)::text\)\s+on conflict \(key\) do update set value = excluded\.value, updated_at = now\(\);\s+else\s+update public\.app_config set value = '', updated_at = now\(\) where key = 'network_check_since' and value <> '';\s+end if;/.test(nsw)
  && nsw.includes("'network_check_enabled', jsonb_build_object('from', v_was, 'version', '5.32', 'audience', 'commissioners'));")
  && nsw.includes("insert into public.admin_audit (actor, action, target_type, target_id, detail)")
  && nsw.includes("values (auth.uid(), case when p_on then 'network_check_on' else 'network_check_off' end, 'app_config',")
  && nsw.indexOf("insert into public.admin_audit") > nsw.indexOf("if p_on is not null and p_on <> v_on then"));
const p2b = code.slice(code.indexOf("grant execute on function public.network_check_switch(boolean) to authenticated;"), code.indexOf("create or replace function public._network_mark("));
A("part 2b: an audit row meant for the commissioners stays from staff: the read policy, replaced only while it is still the v5.03 one",
  p2b.includes("raise exception 'v5.32: the \"office reads audit\" policy is not the v5.03 one: %', v_qual;")
  && p2b.includes("alter policy \"office reads audit\" on public.admin_audit")
  && /using \(\(select public\.is_commissioner\(\)\)\s+or \(\(select public\.is_staff\(\)\)\s+and not jsonb_path_exists\(coalesce\(detail, '\{\}'::jsonb\), '\$\.\*\* \? \(@\.route == "manager"\)'\)\s+and coalesce\(detail ->> 'audience', ''\) <> 'commissioners'\)\);/.test(p2b)
  && p2b.indexOf("is not the v5.03 one") < p2b.indexOf("alter policy"));
A("...and staff_activity(), patched by one exact anchor asserted to match once, the patch reversible (s2_desk reads through the policy)",
  sql.includes("|| ' and coalesce(a0.detail ->> ''audience'', '''') <> ''commissioners'' /* v5.32: no row for the commissioners alone */)';")
  && p2b.includes("if n <> 1 then raise exception 'v5.32: the staff_activity row filter anchor matched % times', n; end if;")
  && p2b.includes("execute replace(v_old, a, b);") && p2b.includes("raise exception 'v5.32: staff_activity changed by more than its row filter';")
  && code.includes("raise exception 'v5.32 check: the admin_audit read policy does not keep the commissioners'' rows from staff';")
  && code.includes("raise exception 'v5.32 check: staff_activity lists the commissioners'' rows to staff';")
  && code.includes("and p.tablename = 'admin_audit' and p.cmd in ('SELECT', 'ALL')) <> 1"));
A("...the self-checks count four functions and hold the switch's grant and lock wait",
  code.includes("raise exception 'v5.32 check: the Control Center cannot call network_check_switch';")
  && code.includes("(f.proname = 'network_check_switch' and not ('lock_timeout=5s' = any(f.proconfig)))")
  && code.includes("if v_n <> 4 then raise exception 'v5.32 check: % of the four functions exist (one each expected)', v_n; end if;"));
A("the job runs every minute (pg_cron, no Netlify, no Edge Function)",
  code.includes("select cron.schedule('network-check', '* * * * *', 'select public.network_check_sweep()');") && !/net\.http_(post|get)\s*\(/.test(code));
/* read from the raw record: the anchors are string literals that hold "--" */
A("the watchdog lists gain network-check by two exact anchors, each asserted once, the patch reversible",
  sql.includes("('network-check', interval '1 hour')) t(jobname, max_age)$b$;") && sql.includes("-- v5.32: the second-tagging network check (Rule 1.1)\\n';")
  && code.includes("raise exception 'v5.32: the automation_watchdog section 4b anchor matched % times', n;")
  && code.includes("raise exception 'v5.32: the automation_watchdog section 4 anchor matched % times', n;")
  && code.includes("raise exception 'v5.32: automation_watchdog changed by more than the two list entries';"));
A("the self-checks raise on a wrong definition, trigger, grant, key, network reading, job or watchdog list",
  code.includes("do $chk$") && code.includes("t.tgtype = 21 and t.tgenabled = 'O'") && code.includes("not (select nm.relay from public._network_mark('2a09:bac1::1', 'k') nm)")
  && code.includes("raise exception 'v5.32 check: a trigger sits on auth.sessions (the check only reads it)';")
  && code.includes("has_table_privilege('service_role', 'public.network_marks', 'SELECT')"));
A("each accepted limit carries its marker",
  ["-- shortcut: a session signed in and signed out between two sweeps (a minute apart) with no sign-up in it is never seen,",
   "-- shortcut: a gamertag that is a word of the report text",
   "-- shortcut: one first and last sighting per member and network",
   "-- shortcut: notify_commissioners leaves the pair out",
   "-- shortcut: step a deletes the marks of an account whose profiles row is gone; a deletion that keeps the row (a",
   "-- shortcut: the Season 1 backup site (chelgamingleague-classic.netlify.app, a frozen hand deploy of December 6, unlisted"].every((m) => sql.includes(m)));
A("the rehearsal is recorded: three transactions on the live database, each rolled back by its closing raise (C after the review's changes)",
  sql.includes("one transaction on the live database, rolled back by a closing raise")
  && /Result \(A\): REHEARSAL OK: T0-T20 passed; marks \d+, claims \d+, staff reports \d+, commissioner notices \d+, commissioners \d+; T19 swept \d+ real sessions; [\d.]+ s/.test(sql)
  && /Result \(B\): REHEARSAL OK: T21 passed; [\d.]+ s/.test(sql)
  && /Result \(C\): REHEARSAL OK: the record and its self-checks, T18b and T21 passed; [\d.]+ s/.test(sql));
A("no address, gamertag or Discord id in the record's text", !/\b(?!198\.51\.100\.|104\.(16|28)\.|0\.0\.)\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b(?!\/)/.test(sql.replace(/'[0-9.]+\/\d+'/g, "")) && !/\b\d{17,20}\b/.test(sql));
A("no em dashes or spaced hyphens in the record's prose", noDash(head));

/* ------------------------------------------------------------------ the removal script */
console.log("\n## the removal script");
const rm = R("tools/sql/network-check-remove.sql"), rmc = sqlCode(rm);
A("it says how to pause (one statement: the switch off and the window start cleared; never the Cron switch, never deleting the row) and removes only on the commissioner's word",
  rm.includes("update public.app_config set value = case key when 'network_check_enabled' then 'off' else '' end, updated_at = now() where key in ('network_check_enabled', 'network_check_since');")
  && rm.includes("never")
  && rm.includes("Cron switch") && rm.includes("only on the commissioner's word"));
A("it takes out the job and its history, the trigger, the watchdog entries, the functions, the table, the key, the settings and the claims",
  rmc.includes("select cron.unschedule(jobid) from cron.job where jobname = 'network-check';")
  && /delete from cron\.job_run_details\s+where command = 'select public\.network_check_sweep\(\)' and runid <= current_setting\('network_check\.runid'\)::bigint;/.test(rmc)
  && rmc.includes("drop trigger if exists network_check_signup_trg on public.season_registrations;")
  && rmc.includes("drop function if exists public.network_check_signup();") && rmc.includes("drop function if exists public.network_check_sweep();")
  && rmc.includes("drop function if exists public._network_mark(inet, text);") && rmc.includes("drop table if exists public.network_marks;")
  && rmc.includes("delete from vault.secrets where name = 'network_check_key';")
  && rmc.includes("'rl_network-check_result', 'rl_network-check-signup_result')") && rmc.includes("or key like 'wd\\_%network-check%' escape '\\';")
  && rmc.includes("delete from public.discord_post_log where kind in ('second_tag', 'second_tag_strong', 'second_tag_channel', 'second_tag_staffed');"));
A("the busy table last: the job and its history, the watchdog, the sweep, the stored values, then the trigger before its function; each lock waits one second",
  rmc.includes("select set_config('lock_timeout', '1s', true);")
  && [ "select cron.unschedule(jobid)", "delete from cron.job_run_details", "execute replace(replace(v_old, b1, a1), b2, a2)",
       "drop function if exists public.network_check_sweep();", "delete from vault.secrets where name = 'network_check_key';",
       "drop trigger if exists network_check_signup_trg", "drop function if exists public.network_check_signup()",
       "drop function if exists public._network_mark(inet, text);", "drop table if exists public.network_marks;"
     ].every((t, i, all) => rmc.indexOf(t) >= 0 && (i === 0 || rmc.indexOf(all[i - 1]) < rmc.indexOf(t)))
  && count(rm, "-- [drop]\n") === 1 && count(rm, "-- [/drop]\n") === 1 && /-- \[drop\]\n[\s\S]*drop table[\s\S]*-- \[\/drop\]/.test(rm));
A("the Control Center's switch is the pause door, and the removal drops it with the sweep and proves it gone",
  rm.includes("use\n-- the switch on the Control Center's System tab (network_check_switch, commissioners only)")
  && rmc.indexOf("drop function if exists public.network_check_switch(boolean);") > rmc.indexOf("drop function if exists public.network_check_sweep();")
  && rmc.indexOf("drop function if exists public.network_check_switch(boolean);") < rmc.indexOf("drop trigger if exists network_check_signup_trg")
  && rmc.includes("or to_regprocedure('public._network_mark(inet, text)') is not null or to_regprocedure('public.network_check_switch(boolean)') is not null then"));
A("it leaves part 2b in place (the switch's audit rows stay, read by the commissioners alone)",
  rm.includes("-- still read by the commissioners alone: the admin_audit read policy and staff_activity() keep the v5.32 rule that hides")
  && !/alter policy|staff_activity/i.test(rmc));
A("it ends by proving nothing is left", rmc.includes("removal: the job is still scheduled") && rmc.includes("removal: a network check setting is still in app_config")
  && rmc.includes("removal: a network check run started during the removal; run this again")
  && rmc.includes("removal: automation_watchdog still names network-check"));

/* ------------------------------------------------------------------ grant audit */
console.log("\n## grant audit checks 4b, 13 and 13b");
const ga = R("tools/sql/grant-audit.sql");
A("check 4b lists the switch among the functions the site calls (tools/sql/client-rpcs.cjs --write)", count(ga, "'my_discord_accounts','network_check_switch','offer_extension'") >= 1);
A("network_marks reachable by no API role, the service role included, a one-column grant included", ga.includes("'network-marks-reachable'") && ga.includes("unnest(array['anon','authenticated','service_role'])")
  && ga.includes("case when pv.priv in ('SELECT','INSERT','UPDATE') then has_any_column_privilege(r.role, c.oid, pv.priv)"));
A("the post ledger (whose claims name both members of a pair) readable by no API role, before check 4 so 9 and 10 stay last",
  ga.includes("'post-log-readable'") && ga.includes("where has_any_column_privilege(r.role, 'public.discord_post_log', 'SELECT')")
  && ga.indexOf("'post-log-readable'") < ga.indexOf("-- 4) client RPCs"));

/* ------------------------------------------------------------------ the notice, where members meet it */
console.log("\n## the notice");
const office = R("src/s2/js/pages/office.js"), you = R("src/s2/js/pages/you.js"), flows = R("src/s2/js/flows.js"), live = R("src/live/part_live.js");
const NET = ["<b>From your visits:</b> to enforce the one-account rule (Rule 1.1), the league records each network you use the site from while signed in, including the one you sign up from.",
  /* review, 2026-12-11: the nightly pg_dump (.github/workflows/db-backup.yml) copies auth.sessions, addresses included, so the
     page says so and scopes "never the address itself" to what the check keeps */
  "Our sign-in provider records the network address of each sign-in, as sign-in services do, and the league's nightly encrypted backups keep a copy of those records for 30 days.",
  "For the one-account check, the league keeps only a coded value made from that address with a secret key, never the address itself.",
  /* review, 2026-12-11: "may", since a shared network the check leaves out is never reported */
  /* v6.06: the Season 2 page's sentences no longer join with a semicolon. The classic page keeps its text, so a pair
     here is [the Season 2 page, the classic page] and each site is held to its own */
  ["If a member signing up for their first season shares a network with another member, league staff may see the two names, never an address. When either of the two is on league staff or is a commissioner, only the commissioners who are not one of the two see them.",
    "If a member signing up for their first season shares a network with another member, league staff may see the two names, never an address; when either of the two is on league staff or is a commissioner, only the commissioners who are not one of the two see them."],
  ["A shared network is a lead for staff to check, not proof. Each coded value is deleted one year after the last visit it records. Reports already made are kept with the league's records.",
    "A shared network is a lead for staff to check, not proof. Each coded value is deleted one year after the last visit it records; reports already made are kept with the league's records."]];
/* v6.06: the Season 2 pages each carry their own date beside their text (LEGAL's upd). Privacy last changed on
   December 17 (v5.70, the Twitch channel), so that is its date. The classic page keeps its one line */
A("Season 2: Privacy and Terms each print their own date", office.includes("Last updated ' + esc(L.upd) + \". Applies to chelgamingleague.com and the league Discord.</p>\"") && office.includes('t: "Terms of play", upd: "December 11, 2026",'));
for (const [site, src, upd, k] of [["Season 2", office, 't: "Privacy", upd: "December 17, 2026",', 0], ["classic", live, "Last updated December 11, 2026 · applies to chelgamingleague.com and the league Discord.", 1]]) {
  A(site + " Privacy: What we store names the check, the coded value, who sees a match, the year, and the kept reports", NET.every((t) => src.includes(Array.isArray(t) ? t[k] : t)) && !src.includes("(only the commissioners do when either one is on league staff)")
    && !src.includes("league staff see the two names") && !src.includes("as sign-in services do; the league keeps only"), site);
  A(site + " Privacy: the data's country, the right to see it, the values deleted with the account, the new date",
    src.includes("data lives in Supabase (Postgres) in the United States") && src.includes("to see what the league keeps about you or to delete your account.")
    && src.includes("applications, messages, and coded network values.") && src.includes(upd) && !src.includes("Last updated July 16, 2026"));
}
/* commissioner, 2026-12-11: "do not mention any checker except in the privacy policy page". The Your data sentence the
   build first wrote is gone from both sites (it never shipped) */
const YOURDATA = "To find second accounts (Rule 1.1), it also keeps a coded value for each network you use the site from while signed in and deletes each one a year after your last visit from it.";
A("Your data does not name the check on either site", ![you, live].some((t) => t.includes(YOURDATA) || t.includes("To find second accounts")));
/* commissioner, 2026-12-11, verbatim: remove the "including the network check for second accounts" */
const FINE = "By submitting, you accept the rulebook and the Privacy page.";
A("the sign-up form: one line beside the button, plain text (a link would close the sheet), no checkbox, naming no part of the check",
  flows.includes('fine: "' + FINE + '",') && ![flows, live].some((t) => /including the network check for second accounts/.test(t)) && !/network check|coded value|records each network/i.test(flows)
  && flows.includes("function fineHtml() { return def.fine ? '<p class=\"fl-help fl-fine\">' + esc(val(def.fine, d)) + \"</p>\" : \"\"; }")
  && flows.includes('"</dl>" + errHtml() + fineHtml() +') && flows.includes('(last && def.review === false ? errHtml() + fineHtml() : "") +'));
A("the classic sign-up caption keeps its wording from before v5.32", live.includes("Terms &amp; Privacy</a> and the rulebook.</p>'+"));
A("no em dashes or spaced hyphens in the new copy", [NET.join(" "), FINE].every(noDash));
/* every served file (src/): the check's own words appear only on the two Privacy pages, and its name and door only in the
   Control Center, which core.js shows to commissioners alone */
const walk = (d) => fs.readdirSync(path.join(__dirname, "..", d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(d + "/" + e.name) : /\.(js|html|css)$/.test(e.name) ? [d + "/" + e.name] : []);
const served = walk("src");
const where = (re) => served.filter((f) => re.test(R(f))).sort();
const legalFn = live.slice(live.indexOf("CG.ROUTES.legal = function"), live.indexOf("\n};", live.indexOf("CG.ROUTES.legal = function")));
const PRIV = /records each network|coded (network )?values?|one-account check/i, NAME = /second[- ]tag(ging)? check|sign-in network|network_check/i;
A("the Privacy pages alone say what is recorded (classic: inside its legal page only)",
  JSON.stringify(where(PRIV)) === JSON.stringify(["src/live/part_live.js", "src/s2/js/pages/office.js"]) && !PRIV.test(live.replace(legalFn, "")), where(PRIV));
A("the check's name, its words and its door appear in the Control Center alone, and \"network check\" in no served file",
  JSON.stringify(where(NAME)) === JSON.stringify(["src/s2/js/pages/control.js"]) && where(/network check/i).length === 0,
  where(NAME).concat(where(/network check/i)));

/* ------------------------------------------------------------------ the Control Center */
console.log("\n## the Control Center switch");
const cc = R("src/s2/js/pages/control.js");
const ccNet = cc.slice(cc.indexOf("function netHtml()"), cc.indexOf("/* ======", cc.indexOf("function netHtml()")));
A("it points to the ruling in the SQL record and reads the switch with the live read, once a visit (no argument: a read)",
  cc.includes("The commissioner's ruling of 2026-12-11 that put it here is quoted in the v5.32 SQL record")
  && cc.includes('rd(function (c) { return c.rpc("network_check_switch"); }).then(function (n) { if (!n || typeof n.enabled !== "boolean") throw new Error("network_check_switch returned no state"); L.net = { on: n.enabled }; }).then(null, function (e) { L.err.net = e.message; })'));
A("each live read checks its answer in a step of its own, so a bad answer is that read's error and never freezes the page",
  cc.includes('L.ctl = ctlOf(sc, now); }).then(null, function (e) { L.err.control = e.message; })')
  && cc.includes('L.jobs = jobsOf(jh, now); }).then(null, function (e) { L.err.jobs = e.message; })')
  && cc.includes("if (L.net) st.netErr = null;") && !/\}, function \(e\) \{ L\.err\./.test(cc));
A("the System tab draws it in a band of its own and binds it",
  cc.includes('band("w", netHtml(), first) +') && /bindSort\(pane, "ccHbs", HB_COLS, st\.hb, hbTable\);\s+bindNet\(pane\);/.test(cc));
A("the switch shows only the state the league answered; a refused or missing read says so, never a guessed position",
  ccNet.includes('role="switch" data-cc-net aria-checked="\' + N.on + \'"') && ccNet.includes("var N = st.live && st.live.net, err = liveErr(\"net\");")
  && ccNet.includes('could not be read: " + err + "."') && !ccNet.includes("esc(err)") && ccNet.includes("has not been read.")
  && ccNet.includes("(st.netBusy ? ' disabled aria-busy=\"true\"' : \"\")")
  && ccNet.includes("data-cc-neterr' + (st.netErr ? \">\" + esc(st.netErr) : \" hidden>\")"));
A("a move is written through the league's door and drawn from its answer into the block on the page then, focus kept; one move at a time; a refusal says Not saved and stays through repaints",
  ccNet.includes('S2.write("network_check_switch", { p_on: on }, {}).then(function (r) {') && ccNet.includes('if (!got || typeof got.enabled !== "boolean") {')
  && ccNet.includes("if (!b || b.disabled || st.netBusy || !(st.live && st.live.net)) return;")
  && ccNet.includes("st.live.net = { on: got.enabled };") && ccNet.includes('var root = S2.$("#page"), h = root && S2.$("#ccNet", root); if (!h) return;')
  && ccNet.includes("h.outerHTML = netHtml(); bindNet(root);")
  && ccNet.includes('st.netErr = "Not saved: " + e2.message;') && !/S2\.route|CG\.router/.test(ccNet));
A("no em dashes or spaced hyphens in the switch's copy", noDash((ccNet.match(/"[^"]*"/g) || []).join(" ")));

/* ------------------------------------------------------------------ Rule 1.1, rendered */
console.log("\n## Rule 1.1");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const book = (fmt) => ctx.CG.rulebookForFormat(rb, fmt).chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections);
const text = (fmt, id) => ((book(fmt).find((s) => s.id === id) || { paragraphs: [] }).paragraphs || []).join(" ");
/* commissioner, 2026-12-11: "do not mention any checker except in the privacy policy page". The Rule 1.1 sentences the
   build first wrote are gone (they never shipped): the rule keeps its text from before v5.32 */
const KEPT = "Second-tagging and account misrepresentation are disciplined under paragraph 9 of Rule 7.2. Players are responsible for keeping their gamertag";
const CHECK = /network|coded value|secret key|To enforce this paragraph/i;
for (const fmt of ["basic", "full"]) A(fmt + " format: Rule 1.1 keeps its text from before v5.32 and names no check", text(fmt, "1.1").includes(KEPT) && !CHECK.test(text(fmt, "1.1")), text(fmt, "1.1").slice(0, 300));
A("no rule in the rendered book names the check, in either format", ["basic", "full"].every((fmt) => !book(fmt).some((s) => /coded value|records each network/i.test((s.paragraphs || []).join(" ")))));
A("the Season 2 site's rulebook copy names no check either", R("src/s2/js/rulebook.js").includes(KEPT) && !/coded value|records each network|To enforce this paragraph, the league records/.test(R("src/s2/js/rulebook.js")));

/* ------------------------------------------------------------------ the changelog */
console.log("\n## the changelog");
const log = rb.changelog.find((e) => e.version === "5.32");
/* commissioner, 2026-12-11: "Push it silently": the entry names the Privacy page and the sign-up line, never the check,
   its switch or Rule 1.1 (the changelog is public), and nothing is posted to #software-updates */
A("v5.32 (found by version): dated, plain words, no dashes, the Privacy page and the sign-up line named, no check named",
  !!log && log.dateIso === "2026-12-11" && [log.summary].concat(log.items).every(noDash) && log.items.some((i) => /Privacy page/.test(i)) && log.items.some((i) => /sign-up form/.test(i))
  && ![log.summary].concat(log.items).some((t) => /network|second[- ]?(account|tag)|coded value|Rule 1\.1|switch|Control Center/i.test(t)),
  log && JSON.stringify(log).slice(0, 300));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log(fail + " FAILED"); process.exit(1); }
