/* v5.91 (2026-12-17): the 15-minute relink sweep links a member's EA account through the trusted door, so a line whose
   persona it stamps can no longer roll the whole sweep back. Found in a read-only review on 2026-12-17 (the review of
   the camp alert, v5.87, shipped as v5.90, whose record names this follow-up in a shortcut marker).
   The sweep (cron relink-unlinked-lines, public._relink_all_unlinked) runs in no trigger and with no JWT, so the persona
   stamp inside public._relink_member_lines reached guard_profile_role (v5.07) at trigger depth 1 as an untrusted writer
   and was refused, and the refusal rolled the whole run back. A member's identity change runs the same stamp inside a
   trigger, at depth 2, where it passes. The fix opens the trusted door (app.role_grant) for the one stamp and puts it back
   as it was, never to '', because decide_ea_id_change holds that door open around the relink and writes the sign-up
   after it.
   The behavior was proved on the live database by the record's rolled-back rehearsal (R0, R1, D0, D1, C1, G) and the
   apply; this file pins what a later change could break without anyone noticing:
   1. The premises, read from the records that made them: the sweep's cron line, the stamp as v4.08 wrote it, the depth
      test of v5.07, and decide_ea_id_change's door around the profile and the sign-up.
   2. The record follows the database change protocol: the md5 guard, the two full exact anchors each asserted once, the
      byte-for-byte put-back check, the self-checks, the rehearsal and the apply recorded.
   3. The new stamp: save, open, stamp, put back, in that order, with no reset to '' and no handler.
   4. The rehearsal carries the record byte for byte and ends in an uncaught raise; only the three refusal probes catch.
   5. The changelog entry, found by its version, and no dashes in what this release wrote. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

const rec = R("sql/2026-12-17-relink-stamp-door-v591.sql"), reh = R("sql/2026-12-17-relink-stamp-door-v591.rehearsal.sql");
const v408 = R("sql/2026-10-15-two-way-stats-v408.sql"), v507 = R("sql/2026-12-03-ea-identity-v507.sql");
const v529 = R("sql/2026-12-11-console-lock-v529.sql");
const sqlOf = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");
const patch = rec.slice(rec.indexOf("do $patch$"), rec.indexOf("end $patch$;"));
const dq = (s, tag) => [...s.matchAll(new RegExp(tag.replace(/[$]/g, "\\$") + "([\\s\\S]*?)" + tag.replace(/[$]/g, "\\$"), "g"))].map((m) => m[1]);
const OLD = dq(patch, "$a$"), NEW = dq(patch, "$b$");
const STAMP = "        update public.profiles set ea_player_id = r.ea_player_id where id = p_profile and ea_player_id is null;\n";
const DOOR = "        v_grant := current_setting('app.role_grant', true);\n"
  + "        perform set_config('app.role_grant', 'on', true);\n"
  + STAMP
  + "        perform set_config('app.role_grant', coalesce(v_grant, ''), true);\n";

console.log("1. The premises, from the records that made them");
A("the sweep is a cron line with no trigger and no JWT: relink-unlinked-lines runs select public._relink_all_unlinked() every 15 minutes (v4.08)",
  v408.includes("select cron.schedule('relink-unlinked-lines', '*/15 * * * *', 'select public._relink_all_unlinked()');"));
A("v5.87's record names this follow-up in its shortcut on the sweep, the marker this release answers",
  R("sql/2026-12-17-unrequested-camp-player-alert-v587.sql").includes("-- shortcut: the 15-minute relink sweep (cron relink-unlinked-lines, public._relink_all_unlinked) runs as no trusted")
  && R("sql/2026-12-17-unrequested-camp-player-alert-v587.sql").includes("stamp a scoped trusted door (saving and restoring app.role_grant: decide_ea_id_change holds that door open around"));
A("the second anchor is the persona stamp exactly as v4.08 wrote it, with its if around it",
  OLD.length === 2 && v408.includes(OLD[1]) && OLD[1] === "      if r.ea_player_id is not null then\n" + STAMP + "      end if;\n", OLD[1]);
A("v5.07's guard refuses an EA account link changed at trigger depth 1, after the trusted and commissioner return",
  v507.includes("  if new.ea_player_id is distinct from old.ea_player_id and pg_trigger_depth() = 1 then\n    raise exception 'The league links your EA account from your games; it is not set by hand (Rule 1.1).'")
  && v507.indexOf("$n$if public.trusted_writer() or public.is_commissioner() then return new; end if;") < v507.indexOf("pg_trigger_depth() = 1 then"));
(() => {
  const d = v529.slice(v529.indexOf("create or replace function public.decide_ea_id_change("), v529.indexOf("$function$;", v529.indexOf("create or replace function public.decide_ea_id_change(")));
  const at = (s) => d.indexOf(s);
  A("decide_ea_id_change (v5.29, its newest record) opens the door, updates the profile, then writes the sign-up, then shuts the door: the stamp runs inside that door, so it must put the door back, not reset it",
    at("perform set_config('app.role_grant', 'on', true);") > 0 && at("perform set_config('app.role_grant', 'on', true);") < at("update public.profiles")
    && at("update public.profiles") < at("update public.season_registrations") && at("update public.season_registrations") < at("perform set_config('app.role_grant', '', true);"));
})();

console.log("\n2. The database change protocol");
A("the guard refuses any live definition but the one v5.87 left (md5), before the patch, so the file fails on a second run",
  /if v_md5 <> '[0-9a-f]{32}' then\n    raise exception 'v5.91: _relink_member_lines is not the definition this patch was written against \(md5 %\)', v_md5;/.test(rec)
  && rec.indexOf("do $guard$") < rec.indexOf("do $patch$"));
A("the patch has two full exact anchors, raises unless each is found once, and raises unless each change, put back, gives the old body byte for byte",
  OLD.length === 2 && NEW.length === 2
  && patch.includes("if n <> 1 then raise exception 'v5.91: _relink_member_lines anchor % found % times, expected exactly 1', i, n; end if;")
  && patch.includes("for i in reverse array_length(a, 1) .. 1 loop") && patch.includes("v_back := replace(v_back, b[i], a[i]);")
  && patch.includes("if v_back <> v_old then") && patch.includes("execute v_new;"));
A("the first change only declares v_grant, on its own line after the declare line the anchor names whole",
  OLD[0] === "declare v_season uuid; v_names text[]; v_eapid text; r record; n int := 0;\nbegin\n"
  && NEW[0] === "declare v_season uuid; v_names text[]; v_eapid text; r record; n int := 0;\n        v_grant text;   /* v5.91: app.role_grant as it stood before the persona stamp opened the door (below) */\nbegin\n");
A("the self-checks raise when the stamp is not inside the door once, a profile is written outside it, the door is reset to '', the grants or definer moved, or trusted_writer() no longer opens on the door",
  rec.includes("raise exception 'v5.91 check: the persona stamp is not inside the door exactly once';")
  && rec.includes("raise exception 'v5.91 check: _relink_member_lines writes a profile outside the door';")
  && rec.includes("raise exception 'v5.91 check: the door is reset to an empty string instead of put back (an approval would lose its sign-up write)';")
  && rec.includes("raise exception 'v5.91 check: _relink_member_lines is not SECURITY DEFINER with an empty search_path, or a client role may execute it';")
  && rec.includes("raise exception 'v5.91 check: trusted_writer() no longer opens on app.role_grant, so the stamp would still be refused';"));
A("...and the self-check that opens the door to test it puts it back as it was",
  rec.includes("  perform set_config('app.role_grant', 'on', true);\n  if not public.trusted_writer() then") && rec.includes("  perform set_config('app.role_grant', coalesce(v_was, ''), true);\nend $chk$;"));
A("the record says how the rehearsal went, that the migration was applied and read back, and that the grant audit found nothing of this version's",
  rec.includes("Result: REHEARSAL OK") && rec.includes("Applied as migration v591_relink_stamp_door")
  && rec.includes("the live body's md5 is\n-- 5e23e2b25df5788b6a8e4e1d6947a64d (the rehearsal's G)")
  && rec.includes("Grant audit (tools/sql/grant-audit.sql") && rec.includes("zero rows for this version's objects"));

console.log("\n3. The new stamp");
A("save, open, stamp, put back, in that order, inside the same if, and the stamp itself unchanged",
  NEW.length === 2 && NEW[1].startsWith("      if r.ea_player_id is not null then\n") && NEW[1].endsWith(DOOR + "      end if;\n") && count(NEW[1], STAMP) === 1);
A("the door is put back with coalesce(v_grant, ''), never reset to an empty string, and the change has no exception handler",
  !NEW[1].includes("set_config('app.role_grant', '', true)") && !/\bexception\b/i.test(sqlOf(NEW[1])) && NEW[1].includes("coalesce(v_grant, '')"));
A("the comment says why: depth 1 from the sweep, put back for decide_ea_id_change's sign-up write, no handler, the second pass from the sweep",
  NEW[1].includes("at depth 0 with no JWT") && NEW[1].includes("PUT BACK, NEVER RESET TO '': decide_ea_id_change opens this same")
  && NEW[1].includes("guard_registration_columns refuses unless the door is still open") && NEW[1].includes("No handler")
  && NEW[1].includes("profiles_relink_lines (depth 1) relinks this member once more"));
A("the record names the incident that was not: the job's 366 runs all succeeded, and v5.87's shortcut is the follow-up",
  rec.includes("cron.job_run_details held 366 runs of the job since") && rec.includes("revisit\n-- with the follow-up that gives the relink's one stamp a scoped trusted door"));

console.log("\n4. The rehearsal");
const body = rec.slice(0, rec.indexOf("end $chk$;") + "end $chk$;".length);   /* the SQL as rehearsed; the notes follow it */
A("it carries the record byte for byte, opens a transaction with a lock timeout, and ends in an uncaught raise",
  reh.includes(body) && /^begin;\nset local lock_timeout = '2s';$/m.test(reh) && reh.trim().endsWith("end $t$;")
  && reh.includes("case when ok then 'REHEARSAL OK' else 'REHEARSAL CHECK FAILED' end") && !/\bcommit\b/i.test(sqlOf(reh)));
A("only the three refusal probes catch an error (R0, D0, C1), each in its own block, and the closing raise is outside every handler",
  count(sqlOf(reh), "exception when others then") === 3
  && reh.lastIndexOf("exception when others then") < reh.indexOf("do $t$")
  && reh.indexOf("do $r0$") < reh.indexOf(body) && reh.indexOf(body) < reh.indexOf("do $r1$"));
A("the verdict asks the approval to be decided by staff who are not a commissioner, so its sign-up write proves the door was put back open",
  reh.includes("'decider staff true, commissioner false | request resolved | profile EA ID true | sign-up EA ID true | K to N true | Q on N true | stamp audit 1 | door after '''' | trusted false'")
  && reh.includes("refused 42501 A sign-up keeps the EA ID it was made with."));
A("the verdict asks the sweep to be refused before the record and to link and stamp after it, with the door shut again",
  reh.includes("'refused 42501 The league links your EA account from your games; it is not set by hand (Rule 1.1)., L still unlinked true'")
  && reh.includes("'returned 1 | L to M true | P on M true | L2 to M true | door after '''' (before '''') | trusted false | stamp audit 1 | sweep row 1 | second pass row 1 | relink failed 0'"));

console.log("\n5. The changelog entry, and the writing rules");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const e = (ctx.CG.CONTENT.rulebook.changelog || []).find((x) => x.version === "5.91");
A("the changelog has a 5.91 entry dated 2026-12-17, its keys in the order the build reads, with items",
  !!e && e.dateIso === "2026-12-17" && JSON.stringify(Object.keys(e)) === JSON.stringify(["version", "dateIso", "summary", "items"]) && e.items.length >= 2, JSON.stringify(e && Object.keys(e)));
A("...it says the check runs every 15 minutes, that one line can no longer stop it, and that members still cannot set their own link (Rules 1.1 and 6.3)",
  !!e && /15 minutes/.test(e.summary + e.items.join(" ")) && /Rules 1\.1 and 6\.3/.test(e.items.join(" ")));
A("no em or en dash in the record, the rehearsal, this file or the entry",
  !DASHES.test(rec) && !DASHES.test(reh) && !DASHES.test(fs.readFileSync(__filename, "utf8")) && !(e && DASHES.test(JSON.stringify(e))));

console.log("\n" + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
