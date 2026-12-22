/* v6.10 (2026-12-22): rule gates for club management and discipline, from the full audit of 2026-12-22.
   The commissioner asked that the site's league operations mirror the rulebook and the rulebook the site. The record
   (sql/2026-12-22-rule-gates-office-v610.sql) makes six anchored swaps in five database functions. The database half
   is proved by the record's own self-check, its md5 pin and its rolled-back rehearsal. This file pins what a later
   edit of the record could break without anyone noticing:
   1. The database change protocol: every swap anchored on an exact text that must match once, bodies only, a closing
      self-check and pin that raise, a rehearsal that holds the record byte for byte and ends in an uncaught raise.
   2. The writing rules for every word the record adds.
   3. Each fix, and the four changes held for the commissioner, which this record must never carry. */
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const ch = (n) => String.fromCharCode(n), EM = ch(0x2014), EN = ch(0x2013), ARROW = ch(0x2192);

const REC = "sql/2026-12-22-rule-gates-office-v610.sql", REH = "sql/2026-12-22-rule-gates-office-v610.rehearsal.sql";
const rec = R(REC), reh = R(REH);
const sqlOf = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");
const rows = [];
const rowRe = /\n  \((\d+), '(public\.([a-z0-9_]+)\([a-z0-9_ ,\[\]]*\))', '([a-z0-9-]+)', \$o\$([\s\S]*?)\$o\$, \$n\$([\s\S]*?)\$n\$\)(?=[,;]\n)/g;
let m;
while ((m = rowRe.exec(rec))) rows.push({ ord: +m[1], fn: m[2], name: m[3], finding: m[4], old: m[5], new: m[6] });
const fns = Array.from(new Set(rows.map((r) => r.fn)));
const row = (n) => rows[n - 1] || { old: "", new: "", finding: "", name: "" };
const head = rec.slice(0, rec.indexOf("set local lock_timeout")), i0 = rec.indexOf("insert into pg_temp.rule_gates_office_rows"), i1 = rec.indexOf("-- 2) every patched function");
const around = sqlOf(rec.slice(0, i0) + rec.slice(i1));          // every statement but the rows
const bare = around.replace(/'(?:[^']|'')*'/g, "''");          // ...with its quoted strings emptied
const pre = rec.slice(rec.indexOf("do $pre$"), rec.indexOf("end $pre$;")), patch = rec.slice(rec.indexOf("do $patch$"), rec.indexOf("end $patch$;")), chk = rec.slice(rec.indexOf("do $chk$"), rec.indexOf("end $chk$;"));
const comments = (s) => (s.match(/\/\*[\s\S]*?\*\//g) || []).concat(s.split("\n").filter((l) => /^\s*--/.test(l)));
const strings = (s) => (s.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*--/.test(l)).join("\n").match(/'(?:[^']|'')*'/g) || []).map((x) => x.slice(1, -1).replace(/''/g, "'"));
const added = (r) => strings(r.new).filter((x) => strings(r.old).indexOf(x) < 0);
/* held for the commissioner (the audit's decision list): the sign-up lock and the account delete door */
const HELD = ["_ever_signed_up", "_archive_signup", "office_delete_member", "office_withdraw_registration", "withdraw_registration", "guard_registration_columns", "office_set_member_details"];

console.log("1. The database change protocol");
A("the header says why, quotes the commissioner, and keeps the house rules: no dash, no spaced hyphen",
  head.includes("asked that the website's league operations mirror the rulebook") && head.includes("\"Make any changes you need without") && head.includes("\"No staff role is exempt from this rule.\"")
  && head.includes("\"we will not have that role next season\"") && !head.includes(EM) && !head.includes(EN) && !head.includes(ARROW) && !/ - /.test(head));
A("the header names each finding fixed and each one held",
  ["mirror-management-8", "mirror-management-v1", "mirror-discipline-14", "mirror-discipline-v2", "mirror-signup-v1", "mirror-signup-v4", "mirror-management-2", "mirror-discipline-8"].every((id) => head.includes(id)));
A("the record opens with a two second lock timeout, and its only tables are two temporary ones dropped at commit",
  around.trim().indexOf("set local lock_timeout = '2s';") === 0 && count(around, "create temp table") === 2 && count(around, "on commit drop") === 2 && !/create\s+table/i.test(around));
A("six rows in five functions, numbered 1 to 6, and the patch refuses any other count",
  rows.length === 6 && fns.length === 5 && rows.every((r, i) => r.ord === i + 1) && count(rec, "$o$") === 12 && count(rec, "$n$") === 12
  && patch.includes("if v_rows <> 6 or v_fns <> 5 or "), rows.length + " rows, " + fns.length + " functions");
A("the five functions are the two application doors, the staff profile door, the suspension writer and the appearance check",
  fns.map((f) => f.slice(7, f.indexOf("("))).join() === "apply_application_decision,decide_owner_application,set_staff_profile,_issue_suspension,check_suspended_appearances", fns.join(" "));
A("every row has an old and a new text that differ, and no new text keeps its old one (a second run stops at the patch)",
  rows.every((r) => r.old && r.new && r.old !== r.new && r.new.indexOf(r.old) < 0 && !/\$(o|n|patch|chk|probe|pre|function)\$/.test(r.old + r.new)));
A("the patch reads the live definition, raises unless the old text is in it exactly once, and replaces it",
  patch.includes("v_def := pg_get_functiondef(r.fn::regprocedure);") && patch.includes("n := (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text);")
  && /if n <> 1 then\s+raise exception/.test(patch) && patch.includes("execute replace(v_def, r.old_text, r.new_text);"));
A("bodies only: no grant, revoke, drop, alter, truncate, delete or update statement, no new function, and no handler",
  !/\b(grant|revoke|truncate)\b/i.test(bare) && !/\b(drop|alter)\s+(table|function|policy|trigger|schema|role)\b/i.test(bare)
  && !/\b(delete\s+from|update\s+\w)/i.test(bare) && !/create\s+(or\s+replace\s+)?function/i.test(bare) && !/exception\s+when/i.test(rec));
A("before anything changes the record stops if the reading it stands on is missing, or if anyone holds an exemption",
  rec.indexOf("do $pre$") < i0 && pre.includes("to_regprocedure('public.suspension_was_running_at(public.suspensions,timestamp with time zone)') is null")
  && /select count\(\*\) into n from public\.role_conflict_exemptions;\s+if n > 0 then\s+raise exception/.test(pre));
A("the closing self-check raises unless every new text landed once, every old one is gone, and only the five bodies changed",
  /n := \(length\(v_def\) - length\(replace\(v_def, r\.new_text, ''\)\)\) \/ length\(r\.new_text\);\s+if n <> 1 then\s+raise exception/.test(chk)
  && /if position\(r\.old_text in v_def\) > 0 then\s+raise exception/.test(chk)
  && chk.includes("p.prosecdef = b.prosecdef and p.proconfig is not distinct from b.proconfig and p.proacl::text is not distinct from b.acl")
  && chk.includes("and md5(p.prosrc) <> b.src_md5;") && /if n <> 5 then\s+raise exception/.test(chk));
{ const pin = chk.slice(chk.indexOf("stops it here. */"));
  const pins = pin.match(/\('public\.[a-z0-9_]+\([a-z0-9_ ,\[\]]*\)', '[0-9a-f]{32}'\)/g) || [];
  A("the closing pin names each of the five functions once with the md5 of its proved body, and raises on any other",
    pins.length === 5 && fns.every((f) => count(pin, "('" + f + "', '") === 1) && pin.includes(") t(fn, body_sum) loop")
    && /if \(select md5\(p\.prosrc\) from pg_proc p where p\.oid = r\.fn::regprocedure\) is distinct from r\.body_sum then\s+raise exception/.test(pin), pins.length); }
A("every function a self-check names is one a row patches", (chk.match(/'public\.[a-z0-9_]+\([a-z0-9_ ,\[\]]*\)'/g) || []).every((s) => fns.indexOf(s.slice(1, -1)) >= 0));
A("the header holds the rehearsal result and the apply, and names this test",
  head.includes("REHEARSED on production, 2026-12-22 3:42 PM ET") && head.includes("REHEARSAL OK (rolled back): P2_owner_denial office_door true")
  && head.includes("P5b_unflagged_pairs 0") && head.includes("APPLIED 2026-12-22 3:43 PM ET with apply_migration as v610_rule_gates_office")
  && !head.includes("NOT rehearsed") && head.includes("tools/rule-gates-office-v610.test.cjs") && head.includes("tools/sql/grant-audit.sql after the apply"));

console.log("\n2. The rehearsal");
{ const body = rec.slice(rec.indexOf("set local lock_timeout"));
  const probe = reh.slice(reh.indexOf("do $probe$"));
  A("it holds the record's statements byte for byte, before the probes", reh.indexOf(body) > 0 && reh.indexOf(body) + body.length < reh.indexOf("do $probe$") && count(reh, "do $probe$") === 1);
  A("there is no begin, commit or rollback at the top level", !/^\s*(begin|commit|rollback|start transaction)\s*;/im.test(reh));
  A("it probes each fix, P2 to P5, and none of the held ones", [2, 3, 4, 5].every((n) => new RegExp("-- P" + n + " ").test(probe)) && !/-- P[167] /.test(probe) && HELD.every((h) => probe.indexOf(h) < 0));
  A("it ends in an uncaught raise either way",
    /\n  if array_length\(bad, 1\) is null then\n    raise exception 'REHEARSAL OK \(rolled back\): %', out;\n  end if;\n  raise exception 'REHEARSAL FAILED \(rolled back\): % \| %', bad, out;\nend \$probe\$;\n$/.test(reh));
  const handlers = probe.match(/exception\s+when[^\n]*/g) || [];
  A("no handler can catch the closing raise: each names one SQLSTATE (P0001 for an expected refusal, ZZ001 for a pass that undoes itself), none says others",
    handlers.length > 0 && handlers.every((h) => /^exception when sqlstate '(P0001|ZZ001)' then/.test(h)) && !/when\s+others/i.test(sqlOf(reh)), handlers.join(" | "));
  A("every pass that acts as a person undoes itself", count(probe, "raise exception using errcode = 'ZZ001';") === count(probe, "exception when sqlstate 'ZZ001' then null;") && count(probe, "ZZ001';") >= 3);
  A("it never runs the forfeit path or a discipline door that writes outside a pass that undoes itself, and sends nothing",
    !/net\.http_post|discord_http_post|notify_|club_notify|_announce_once/.test(sqlOf(probe)) && count(sqlOf(probe), "public.suspend_player(") === 1); }

console.log("\n3. Every word the record adds");
{ const words = rows.map((r) => comments(r.new).join("\n") + "\n" + added(r).join("\n")).join("\n");
  A("no dash, no spaced hyphen and no arrow in a comment or a sentence the record adds", !words.includes(EM) && !words.includes(EN) && !words.includes(ARROW) && !/ - /.test(words));
  const said = rows.reduce((a, r) => a.concat(added(r).filter((x) => / /.test(x) && /[.:]$/.test(x.trim()))), []);
  A("no semicolon in a sentence a member or a staffer reads", said.length >= 4 && said.every((x) => x.indexOf(";") < 0), said.join(" | "));
  A("American spelling, and they and them for people", !/\b(colour|centre|defence|cancelled|grey|favour|honour)\b/i.test(words) && !/\b(he|she|his|her|him)\b/i.test(words));
  A("every added comment carries the version and the finding", rows.every((r) => comments(r.new).length >= 1 && r.new.includes("v6.10 (audit of 2026-12-22, mirror-" + r.finding))); }

console.log("\n4. Club management (Rules 2.6 and 2.7)");
A("a denied owner applicant is told when they may apply again, by both doors, in the same words (Rule 2.6)",
  row(1).finding === "management-8" && row(3).finding === "management-8" && row(1).old.includes("You can reapply any time.") && row(3).old.includes("You can reapply any time.")
  && [row(1), row(3)].every((r) => added(r).length === 1 && /You may apply again when owner applications open for a later season \(Rule 2\.6\)\.$/.test(added(r)[0]) && !/reapply any time/.test(added(r)[0])));
A("the staff denial keeps its sentence, and the self-check holds it there",
  !rows.some((r) => r.old.includes("did not approve your staff application")) && chk.includes("'did not approve your staff application this time. You can reapply any time.'") && chk.includes("the staff denial lost its sentence"));
A("the club seat test stands alone in both doors: no Media pass and no exemption pass (Rule 2.7)",
  row(2).finding === "management-v1" && row(4).finding === "management-v1"
  && [row(2), row(4)].every((r) => r.old.includes("public.is_role_exempt(") && r.old.includes("public.is_media_only_list(") && !sqlOf(r.new).includes("is_role_exempt") && !sqlOf(r.new).includes("is_media_only_list"))
  && sqlOf(row(2).new).trim() === "elsif public.holds_club_seat(v_app.profile_id) then"
  && /if v_role = 'staff'\s+and public\.holds_club_seat\(p_target\) then/.test(sqlOf(row(4).new)));
A("the staff profile refusal no longer offers Media as the way out, and cites the rule",
  added(row(4)).join() === "That staff member holds a club seat. No league staff role may be held alongside a club seat (Rule 2.7). Vacate the seat first.");

console.log("\n5. Discipline (Rule 7.2)");
A("a formal warning states its grounds: the test no longer leaves a warning out, and the refusal names both rules",
  row(5).finding === "discipline-14" && row(5).old.includes("if v_mode <> 'warning' and coalesce(btrim(v_text),'') = '' then")
  && sqlOf(row(5).new).includes("if coalesce(btrim(v_text),'') = '' then") && !sqlOf(row(5).new).includes("v_mode <> 'warning'")
  && added(row(5)).join() === "Say why. A warning or a suspension has to state its grounds: the member is told them and may appeal at any time (Rules 7.2 and 7.6).");
A("the appearance check reads the suspension as it stood at puck drop, one definition shared with the camp alert",
  row(6).finding === "discipline-v2" && row(6).old.includes("public.suspension_running_at(") && row(6).old.includes("x.status = 'active'")
  && sqlOf(row(6).new).includes("and public.suspension_was_running_at(s, coalesce(g.scheduled_at, now()))") && !sqlOf(row(6).new).includes("public.suspension_running_at("));
A("a served suspension is read only for a game that began before it was marked served, so it can never run past its end",
  sqlOf(row(6).new).includes("and (s.status = 'active' or coalesce(g.scheduled_at, now()) < s.served_at)")
  && chk.includes("a.attname = 'served_at'") && row(6).new.includes("A served suspension with no served time on it is left out."));

console.log("\n6. Held for the commissioner, and the release");
A("the record carries none of the held changes: no sign-up lock, no sign-up archive, no account delete door",
  HELD.every((h) => sqlOf(rec).indexOf(h) < 0) && !/signup-v[14]/.test(rows.map((r) => r.finding).join()), HELD.filter((h) => sqlOf(rec).indexOf(h) >= 0).join());
A("it touches nothing of the dormant Rule 7.8 work", !/abandon/i.test(sqlOf(rec)));
{ const src = R("src/live/part3_content.js");
  const book = JSON.parse(src.slice(src.indexOf("{"), src.lastIndexOf("}") + 1)).rulebook;
  const cl = (book.changelog || []).filter((e) => e.version === "6.10")[0];
  A("the changelog has the v6.10 entry, dated 2026-12-22, naming Rules 2.6, 2.7 and 7.2", !!cl && cl.dateIso === "2026-12-22" && ["Rule 2.6", "Rule 2.7", "Rule 7.2"].every((r) => JSON.stringify(cl.items).includes(r)), cl && cl.summary);
  A("the entry keeps the house rules: no dash, no spaced hyphen, no semicolon", !!cl && !/[\u2014\u2013;]| - /.test(cl.summary + cl.items.join(" ")));
  const rb = R("src/s2/js/rulebook.js");
  A("the published rules already say what the gates now enforce",
    rb.includes("No staff role is exempt from this rule.") && rb.includes("the notice states the length and the grounds")); }

console.log("\n" + (fail ? "FAILED " + fail + " of " + (pass + fail) : "PASS " + pass));
process.exit(fail ? 1 : 0);
