/* v5.48 (2026-12-12): a member's console name (profiles.platform_gamertag) is read through the API roles only by the
   member, their club's management and league staff, as Rule 1.1 says ("shown to the management of the player's club and
   to league staff rather than publicly"); the other ways it still reaches people are open, each marked in the record.
   Before, authenticated held column SELECT on it and every signed-in member could read all 195.
   Pins the SQL record and its rolled-back rehearsal (the column closed to both API roles, public.console_name the one
   door), grant audit check 11c and check 12's private list, the Season 2 readers (You, the sign-up and League profile
   forms, the Staff Desk) and the classic rollback build's, the test mock, Rule 1.1 and the Privacy page, and the changelog
   entry, found by version.
   Run: node tools/private-console-name-v548.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]| - ");

console.log("\n1. The SQL record and its rehearsal");
const rec = R("sql/2026-12-12-private-console-name-v548.sql"), reh = R("sql/2026-12-12-private-console-name-v548.rehearsal.sql");
const body = rec.slice(rec.indexOf("-- >>> part 1"));
const part = (k) => (body.split(new RegExp("-- >>> part " + k + "[^\\n]*\\n"))[1] || "").split("-- <<< part " + k)[0];
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");
A("the record quotes Rule 1.1 and says it was not a decision", flat(rec).includes('"is shown to the management of the player\'s club and to league staff rather than publicly"')
  && flat(rec).includes("never discussed console names, so this was not a decision"));
/* review of v5.48 (2026-12-12): the live v5.37 pages read the column directly and the v5.48 pages call console_name, so
   one migration before or after the push breaks one of them; open tabs keep the old pages for a while too */
A("two parts, so no page breaks: the door (v548_console_name_door) before the v5.48 pages ship, the revoke (v548_private_console_name) after they are live",
  body.startsWith("-- >>> part 1: the door (migration v548_console_name_door)\n") && body.includes("\n-- >>> part 2: the revoke (migration v548_private_console_name)\n")
  && part(1).includes("create or replace function public.console_name(") && !part(1).includes("revoke select (platform_gamertag)")
  && part(1).includes("raise exception 'v5.48 check: console_name grants'") && part(2).includes("do $check$") && body.trimEnd().endsWith("-- <<< part 2")
  && flat(rec).includes("Part 1, the door, goes on before the v5.48 pages ship"));
A("authenticated loses SELECT on the one column (anon never had it); UPDATE stays", part(2).startsWith("revoke select (platform_gamertag) on public.profiles from authenticated;")
  && !/revoke update|revoke all on table/.test(body));
A("console_name: definer, empty search_path, the member's own, staff, commissioners, or the management of their club this season",
  body.includes("create or replace function public.console_name(p_profile uuid) returns text\n  language plpgsql stable security definer set search_path to '' as $fn$")
  && body.includes("if v_me is null or not (p_profile = v_me or public.is_staff() or public.is_commissioner()")
  && body.includes("where rs.profile_id = p_profile and rs.season_id = public.current_season_id() and public.is_gm_of(rs.team_id))")
  && body.includes("using errcode = '42501'") && body.includes("using errcode = '22004'"));
/* review of v5.48 (2026-12-12): is_gm_of reads no ban, so a banned or management-barred seat holder passed the management
   branch; v5.37's draft pool door reads both (every new role gate reads the ban, v4.60). And with auth.uid() null every
   comparison was NULL, so `if not (...)` fell through to the read: v_me is null now refuses */
A("...the management branch reads the ban and the management ban, and a call with no user is refused",
  body.includes("declare v_me uuid := auth.uid(); v text;")
  && body.includes("and not public.is_banned(v_me) and not public.is_management_banned(v_me))) then")
  && /management barred refused 42501, banned manager refused 42501, no user refused 42501/.test(reh)
  && reh.includes("perform set_config('app.quiet_expulsion', 'on', true)"));
A("the door's grants: PUBLIC, anon and authenticated revoked, authenticated granted",
  body.includes("revoke all on function public.console_name(uuid) from public, anon, authenticated;\ngrant execute on function public.console_name(uuid) to authenticated;"));
A("self-checks: the column closed to both roles, UPDATE kept, no other column lost, the door's grants",
  ["an API role can still read profiles.platform_gamertag", "authenticated lost UPDATE on platform_gamertag", "authenticated lost a profiles column it read before", "console_name grants"]
    .every((t) => body.includes("raise exception 'v5.48 check: " + t)));
/* review of v5.48 (2026-12-12): guard_ea_id_change runs before the RLS check and compared a request for ANOTHER member with
   their profile (22023 on a right guess at the console name, 42501 on a wrong one); the rehearsal shows it before and after */
A("the change-request side door: one anchored patch in part 2 refuses a request for someone else first, and the self-check reads it",
  part(2).includes("do $patch$\ndeclare v_def text := pg_get_functiondef('public.guard_ea_id_change()'::regprocedure); n int;")
  && part(2).includes("if n <> 1 then raise exception 'v5.48: guard_ea_id_change anchor found % times', n; end if;")
  && part(2).includes("if new.profile_id is distinct from auth.uid() and not (public.trusted_writer() or public.is_staff() or public.is_commissioner()) then")
  && part(2).includes("raise exception 'v5.48 check: guard_ea_id_change still compares a request for another member'")
  && reh.includes("if rg <> '22023' or wg <> '42501' or ra <> '22023' or wa <> '42501' then")
  && reh.includes("'; a guess at another member''s console name in a change request: right 42501, wrong 42501; signed out: right 42501, wrong 42501; their own, unchanged, 22023'")
  && reh.includes("', another club''s management refused ' || e"));
/* second review of v5.48 (2026-12-12): the patch, part 2's self-check and grant audit 11d key on the one refusal line, so
   11d passes the guard only while the refusal is in it */
const COND = "if new.profile_id is distinct from auth.uid() and not (public.trusted_writer() or public.is_staff() or public.is_commissioner()) then";
A("...the patch, part 2's self-check and grant audit 11d read the same refusal line", part(2).split(COND).length === 3
  && part(2).includes("  if position('" + COND + "' in pg_get_functiondef('public.guard_ea_id_change()'::regprocedure)) = 0 then")
  && R("tools/sql/grant-audit.sql").includes("  and not (p.proname = 'guard_ea_id_change' and position('" + COND + "' in p.prosrc) > 0)"));
const carried = (reh.split("-- >>> record\n")[1] || "").split("-- <<< record")[0];
A("the rehearsal carries the record byte for byte", carried === body, carried.length + " vs " + body.length);
/* review of v5.48 (2026-12-12): `!/^exception/m` saw a handler only at column 0, and every handler here is indented; one
   catching the final raise would commit the record. So the closing line is pinned whole, and every handler in the code
   records its SQLSTATE inside a probe. Second review: the carried record is the migration itself, so it holds no handler
   at all (one would silence its self-checks, in the rehearsal and on apply), and PL/pgSQL keywords are any case. Third
   review: the code is read in one pass left to right (a string literal kept; a line or block comment, wherever it
   starts first, out), so prose in a block comment ("raises an exception when ...") is not counted as a handler */
const sqlCode = (t) => t.replace(/'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === "'" ? m : " "));
const rehCode = sqlCode(reh), handlers = rehCode.match(/\bexception\s+when\b/gi) || [];
const recCode = sqlCode(body);
A("the rehearsal ends in an uncaught raise and catches nothing outside its probes, and the record catches nothing",
  reh.trimEnd().endsWith("\ndo $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;")
  && handlers.length > 0 && handlers.length === (rehCode.match(/\bexception\s+when\s+others\s+then\s+get\s+stacked\s+diagnostics\s+(?:e|rg|wg|ra|wa)\s*=\s*returned_sqlstate\s*;/gi) || []).length
  && !/\bexception\s+when\b/i.test(recCode));
A("the rehearsal's result, every probe the rehearsal now has, is recorded in both files", [rec, reh].every((t) => flat(t).includes(
  "R0 before: a member reads another member's console name true; a guess at it in a change request: right 22023, wrong 42501; signed out: right 22023, wrong 42501; R1 record ran; R2 member column refused 42501, star read refused 42501, named columns read true, own row updates 1, league read true; "
  + "console_name: own true, another member refused 42501, the club's management true, another club's management refused 42501, staff true, the commissioner true, management barred refused 42501, banned manager refused 42501, no user refused 42501; anon reads the public columns true, anon refused 42501; "
  + "a guess at another member's console name in a change request: right 42501, wrong 42501; signed out: right 42501, wrong 42501; their own, unchanged, 22023") && flat(t).includes("nothing stuck")));
/* review of v5.48: the prose of both files, every comment (line or block) and every message, not only lines that start
   with a hyphen. Second review: a comment's lines are joined with spaces first, so a spaced hyphen at a line wrap shows */
const prose = (t) => t.split("\n").map((l) => (l.indexOf("--") >= 0 ? l.slice(l.indexOf("--") + 2) : "\n")).join(" ")
  + "\n" + (t.match(/\/\*[\s\S]*?\*\//g) || []).map((c) => c.replace(/\s+/g, " ")).join("\n")
  + "\n" + (t.match(/raise exception '(?:[^']|'')*'/gi) || []).join("\n");
A("no em dash or spaced hyphen in the prose of the record or the rehearsal (comments and messages)", ![rec, reh].some((t) => DASHES.test(prose(t))),
  [rec, reh].map((t) => (prose(t).match(new RegExp(".{0,40}(?:" + DASHES.source + ").{0,40}", "g")) || []).join(" | ")).join(" || "));

console.log("\n2. The grant audit");
const ga = R("tools/sql/grant-audit.sql");
A("check 11c: either API role reading profiles.platform_gamertag is a row", ga.includes("select 'console-name-readable', r.role || ' profiles.platform_gamertag', '', r.role = 'anon'")
  && ga.includes("where has_column_privilege(r.role, 'public.profiles', 'platform_gamertag', 'SELECT')"));
/* second review of v5.48 (2026-12-12): the view branch read has_table_privilege, false for a view granted by column as
   profiles is; a whole-row reference names no column; and guard_ea_id_change passed by name, refusal or not. Third
   review: the JSON test missed the repo's own whole-row spelling, to_jsonb(sr.*), an ordered or distinct jsonb_agg and a
   table named without public.; a view saw only the tables right under it. Fourth review: pinning clause by clause left
   the function branch's API roles and the view's relkind out, and a pinned line commented out still passed. So 11d's code
   is pinned whole, read with comments out (sqlCode): a clause deleted, changed, added or commented out fails here. This
   is the text run on production on 2026-12-12; a change to 11d is run there again and pinned anew */
const D11 = ga.slice(ga.indexOf("-- 11d)"), ga.indexOf("-- 12) "));
const D11_CODE = [
  "select 'console-name-readable', 'view ' || v.relname, '', has_any_column_privilege('anon', v.oid, 'SELECT')",
  "from pg_class v",
  "where v.relnamespace = 'public'::regnamespace and v.relkind in ('v', 'm')",
  "  and (has_any_column_privilege('anon', v.oid, 'SELECT') or has_any_column_privilege('authenticated', v.oid, 'SELECT'))",
  "  and (pg_get_viewdef(v.oid) ~* 'platform_gamertag'",
  "       or (not coalesce((select o.option_value::boolean from pg_options_to_table(v.reloptions) o where o.option_name = 'security_invoker'), false)",
  "           and v.oid in (with recursive up(oid) as (",
  "                           select rw.ev_class from pg_rewrite rw join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = rw.oid",
  "                            where d.refclassid = 'pg_class'::regclass and d.refobjid in ('public.profiles'::regclass, 'public.season_registrations'::regclass)",
  "                           union",
  "                           select rw.ev_class from up join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass and d.refobjid = up.oid",
  "                             join pg_rewrite rw on rw.oid = d.objid)",
  "                         select up.oid from up)))",
  "union all",
  "select 'console-name-readable', 'function ' || p.proname, pg_get_function_identity_arguments(p.oid), has_function_privilege('anon', p.oid, 'EXECUTE')",
  "from pg_proc p join pg_namespace n on n.oid = p.pronamespace",
  "where n.nspname = 'public' and p.prokind = 'f' and p.prosecdef and p.prorettype <> 'trigger'::regtype",
  "  and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))",
  "  and (p.prosrc ~* 'platform_gamertag' or p.prorettype in ('public.profiles'::regtype, 'public.season_registrations'::regtype)",
  "       or (p.prosrc ~* '(to_jsonb|row_to_json|to_json|jsonb_agg|json_agg)\\s*\\(\\s*(distinct\\s+)?[a-z_][a-z0-9_]*(\\.\\*)?\\s*([),]|order\\s+by\\M)'",
  "           and p.prosrc ~* '(^|[^a-z0-9_])(profiles|season_registrations)\\M'))",
  "  and p.proname not in ('console_name', 'draft_pool_console_names', 'decide_ea_id_change', 'staff_vote_board', 'office_withdraw_registration',",
  "      'sweep_roster_departures', 'office_member_search', 'office_set_member_details', 'office_delete_member', 'office_restore_member',",
  "      'abandonment_rule')",
  "union all",
  "select 'console-name-readable', 'trigger function ' || p.proname, '', false",
  "from pg_proc p join pg_namespace n on n.oid = p.pronamespace",
  "where n.nspname = 'public' and p.prorettype = 'trigger'::regtype",
  "  and (p.prosrc ~* 'platform_gamertag'",
  "       or (p.prosrc ~* '(to_jsonb|row_to_json|to_json)\\s*\\(\\s*(new|old)(\\.\\*)?\\s*\\)'",
  "           and exists (select 1 from pg_trigger t where t.tgfoid = p.oid and not t.tgisinternal",
  "                        and t.tgrelid in ('public.profiles'::regclass, 'public.season_registrations'::regclass))))",
  "  and p.proname not in ('guard_profile_role', 'guard_registration_columns', 'require_registration_details',",
  "      '_relink_on_identity_change', 'guard_discord_suspended_filing')",
  "  and not (p.proname = 'guard_ea_id_change' and position('if new.profile_id is distinct from auth.uid() and not (public.trusted_writer() or public.is_staff() or public.is_commissioner()) then' in p.prosrc) > 0)",
].join("\n") + "\nunion all";
A("check 11d: a view readable by any column that names the column, or runs with its owner's rights and reaches profiles or season_registrations through any views; a definer function or trigger function naming it or turning a row into JSON outside the lists read, is a row (its code, exactly)",
  ga.indexOf("-- 11d)") >= 0 && ga.indexOf("-- 11d)") < ga.indexOf("-- 12) ") && sqlCode(D11).trim() === D11_CODE
  && !/proname not in \([^)]*'guard_ea_id_change'/.test(ga),
  D11_CODE.split("\n").find((l) => !sqlCode(D11).includes(l)) || "the lines are there, but one was added, moved or split");
/* third review of v5.48: the JSON test, run here on the spellings it must catch and must not */
(() => {
  const m = D11.match(/p\.prosrc ~\* '(\(to_jsonb\|row_to_json[^']*)'/), re = m && new RegExp(m[1].replace(/\\M/g, "\\b"), "i");
  A("...and the function JSON test catches to_jsonb(sr), to_jsonb(sr.*), jsonb_agg(sr order by ...) and jsonb_agg(distinct sr), not to_jsonb(sr.id)",
    !!re && ["to_jsonb(sr)", "to_jsonb(sr.*)", "jsonb_agg(to_jsonb(sr.*))", "jsonb_agg(x order by x.n)", "json_agg(distinct r)", "row_to_json( p )"].every((s) => re.test(s))
    && !["to_jsonb(sr.id)", "jsonb_agg(sr.created_at order by 1)", "jsonb_build_object('n', 1)"].some((s) => re.test(s)));
})();
A("check 12 lists it as private on purpose", ga.includes("'profiles.ban_reason', 'profiles.banned_by', 'profiles.platform_gamertag', 'roster_spots.on_block')"));

console.log("\n3. The readers");
const live = R("src/s2/js/live.js"), you = R("src/s2/js/pages/you.js"), flows = R("src/s2/js/flows.js"), desk = R("src/s2/js/pages/desk.js"), classic = R("src/live/part_live.js");
A("one Season 2 door: S2.withConsoleName reads console_name by the row's id through S2.rd, and fails loud",
  live.includes('S2.rd(function (c) { return c.rpc("console_name", { p_profile: row.id }); }, o).then(function (t) { row.platform_gamertag = t; return row; });')
  && live.includes('if (!row || !row.id) return Promise.reject(new Error("No profile to read the console name of."));') && (live.match(/S2\.withConsoleName = /g) || []).length === 1);
A("You: the own-row read names no console name and goes through the door", you.includes('var PF_COLS = "id,ea_id,platform,preferred_server,jersey_number,ea_player_id";')
  && you.includes("return S2.withConsoleName(row, {"));
A("the sign-up and League profile forms: the same", flows.includes('var PROFILE_COLS = "id,ea_id,platform,preferred_server,jersey_number";')
  && flows.includes('if (kind === "profile") return S2.withConsoleName(r.data);'));
A("the Staff Desk's Console details: the same, and its error path still catches a refused door", desk.includes('var DET_COLS = "id,ea_id,platform,preferred_server";')
  && /return S2\.withConsoleName\(r, \{[^}]*\}\);\n    \}\)\.then\(function \(r\) \{\n      LV\.det\[pid\] = r; return r;\n    \}, function \(e\) \{/.test(desk));
A("the classic rollback build: its own-row list leaves the column out, and CG.withConsoleName fills it at sign-in and after a refused sign-up",
  /CG\.PROFILE_SELF_COLS = CG\.PROFILE_PUBLIC_COLS \+ "[^"]*";/.test(classic) && !/PROFILE_SELF_COLS = [^;]*platform_gamertag/.test(classic)
  && classic.includes('return CG.sb.rpc("console_name", { p_profile: p.id })') && classic.includes("oneProfile().then(CG.withConsoleName),")
  && classic.includes("await CG.withConsoleName(fp.data)"));
/* review of v5.48 (2026-12-12): a failed console_name read gave the classic rollback build a profile row WITHOUT the name;
   sign-in kept it, Settings drew the box blank and Save profile wrote null over the real one. Now one retry, then null
   (a failed profile read: sign-in keeps what it had). The real function, against a scripted rpc */
const c1 = classic.indexOf("CG.withConsoleName = function(p){"), c2 = classic.indexOf("\n};", c1) + 3;
const runClassic = async (answers, row) => {
  const calls = [], logged = [];
  const cx = { Promise, setTimeout: (f) => f(), console: { error: (...m) => logged.push(m.join(" ")) },
    CG: { sb: { rpc: (fn, a) => { calls.push([fn, a]); const x = answers.shift(); return x instanceof Error ? Promise.reject(x) : Promise.resolve(x); } } } };
  vm.createContext(cx); vm.runInContext(classic.slice(c1, c2), cx);
  return { out: await cx.CG.withConsoleName(row), calls, logged };
};
const later = (async () => {
  let r = await runClassic([{ data: "Tag1", error: null }], { id: "u1", ea_id: "e" });
  A("classic: the name joins the row", c1 > 0 && r.out && r.out.platform_gamertag === "Tag1" && r.out.ea_id === "e" && r.calls.length === 1 && r.calls[0][0] === "console_name" && r.calls[0][1].p_profile === "u1");
  r = await runClassic([{ data: null, error: { code: "503" } }, { data: "Tag2", error: null }], { id: "u1" });
  A("classic: one failure is retried", r.out && r.out.platform_gamertag === "Tag2" && r.calls.length === 2 && r.logged.length === 0);
  r = await runClassic([{ data: null, error: { code: "503" } }, new Error("offline")], { id: "u1", platform_gamertag: "Old" });
  A("classic: two failures answer null, never a row without the name, and say so", r.out === null && r.calls.length === 2 && r.logged.length === 1);
  r = await runClassic([], null);
  A("classic: no row, no call", r.out === null && r.calls.length === 0);
})();
/* review of v5.48 (2026-12-12): the first sweep matched the column only mid-list. Second review: shapes on one line
   missed a list split over two lines, a piece added onto a list (CG.PROFILE_SELF_COLS + ",platform_gamertag"), the house
   read helper's argument (CG.sbAll), an object property and an array join, and flagged a comparison. So every string
   literal in the code (comments out: the site build's codeOnly) is judged on its own. One that names the column is a read
   (a column list, an embed, a filter, a URL), unless it is the bare name as a comparison, an object key, an `in` test or
   a property index, or prose (two words with a space between). A write names the column as an unquoted key, which is
   allowed; requested_platform_gamertag (a change request's column) is another word */
const SB = require("./site-build.cjs");
const literals = (code) => {
  const out = []; let i = 0, prev = "";
  const regexOk = () => prev === "" || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || /\b(?:return|typeof|case|do|else|in|of|void|throw|new|delete)$/.test(code.slice(Math.max(0, i - 12), i).trimEnd());
  while (i < code.length) {
    const c = code[i];
    if (c === "'" || c === '"' || c === "`") {
      let j = i + 1;
      while (j < code.length && code[j] !== c && (c === "`" || code[j] !== "\n")) j += code[j] === "\\" ? 2 : 1;
      out.push({ text: code.slice(i + 1, j).replace(/\$\{[^}]*\}/g, " "), before: code.slice(Math.max(0, i - 24), i).trimEnd(), after: code.slice(j + 1, j + 9).trimStart() });
      i = j + 1; prev = c; continue;
    }
    if (c === "/" && regexOk()) {
      let j = i + 1, cls = false;
      while (j < code.length && code[j] !== "\n" && (cls || code[j] !== "/")) { if (code[j] === "\\") j++; else if (code[j] === "[") cls = true; else if (code[j] === "]") cls = false; j++; }
      i = j + 1; prev = "/"; continue;
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return out;
};
const isRead = (L) => {
  if (!/\bplatform_gamertag\b/.test(L.text)) return false;
  if (L.text.trim() === "platform_gamertag") {
    if (/(?:===|!==|==|!=|\bcase)$/.test(L.before)) return false;
    if (/[{,]$/.test(L.before) && /^:/.test(L.after)) return false;
    if (/^in\b/.test(L.after)) return false;
    if (/[\w$\])]\s*\[$/.test(L.before) && !/\b(?:return|typeof|case|do|else|in|of|void|throw|new|delete|yield|await)\s*\[$/.test(L.before) && /^\]/.test(L.after)) return false;
    return true;
  }
  return !/[A-Za-z0-9_]\s+[A-Za-z0-9_]/.test(L.text);
};
const readsIn = (src) => literals(SB.codeOnly(src)).filter(isRead).map((L) => JSON.stringify(L.text));
const reads = [];
for (const dir of ["src/s2/js", "src/s2/js/pages", "src/live"]) {
  for (const f of fs.readdirSync(path.join(__dirname, "..", dir)).filter((x) => /\.js$/.test(x) && x !== "rulebook.js" && !/part3_content/.test(x))) {
    const hits = readsIn(R(dir + "/" + f));
    if (hits.length) reads.push(dir + "/" + f + ": " + hits.join(", "));
  }
}
A("no site file reads platform_gamertag from profiles by column any more", reads.length === 0, reads);
A("...and the sweep sees the shapes the first two missed, and none of the writes, comparisons, keys, prose or the change request's column",
  ['c.from("profiles").select("platform_gamertag").eq("id", pid)', "q.select('id, platform_gamertag')", 'sb.from("games").select("id,profiles!game_fk(platform_gamertag)")',
   'var DETAIL = "platform_gamertag,id";', "var X_COLS = BASE + ',platform_gamertag';",
   'CG.PROFILE_PUBLIC_COLS = "id,gamertag," +\n  "platform_gamertag,ea_id";', 'CG.sbAll("profiles", CG.PROFILE_PUBLIC_COLS + ",platform_gamertag", "id")',
   'var APP = { cols: "id,platform_gamertag" };', 'var L = ["id", "platform_gamertag"].join(",");', 'q.ilike("platform_gamertag", t)',
   'q.or("ea_id.ilike." + t + ",platform_gamertag.ilike." + t)', 'q.select(full ? "platform_gamertag" : "id")',
   'function extraCols() { return ["platform_gamertag"]; }', 'for (var c of ["platform_gamertag"]) cols.push(c);'].every((s) => readsIn(s).length > 0)
  && !['CG.sb.from("profiles").update({ ea_id:ea||null, platform:plat||null, platform_gamertag:ptag||null, preferred_server:srv||null })',
       'row.requested_platform_gamertag = orNull(trim(d.newTag));', 'var AR_COLS = "id,type,requested_ea_id,requested_platform,requested_platform_gamertag";',
       'S2.write("profiles.update", { set: { ea_id: trim(d.ea), platform: d.console, platform_gamertag: trim(d.tag) }, match: { id: id } })',
       'if (k === "platform_gamertag") label = "Console name";', 'var o = { "platform_gamertag": t };', 'if ("platform_gamertag" in row) n++;',
       'var v = row["platform_gamertag"];', 'var re = /"platform_gamertag"/;', 'throw new Error("No platform_gamertag on file");'].some((s) => readsIn(s).length > 0));

console.log("\n4. The test mock");
const mock = R("tools/ui/mock/index.cjs");
A("a signed-in reader is refused the column, as production refuses it", mock.includes(': ["ban_reason", "banned_by", "platform_gamertag"];'));
A("console_name answers by default from the context's profiles answer, a guest refused",
  mock.includes('if (live && !("console_name" in st.rpcs)) st.rpcs.console_name = async (a) => {')
  && mock.includes('if (!session.profileId) return Object.assign(fail("42501", "permission denied for function console_name"), { status: 401 });')
  && mock.includes('url: "https://" + STORE_KEY.split("-")[1] + ".supabase.co/rest/v1/profiles?select=id,platform_gamertag&id=eq." + pid'));

console.log("\n5. Rule 1.1, the You page and the Privacy page");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
/* the basic format only: every season runs it (standing order), and the shelved full text of 1.1 has no console sentence */
for (const fmt of ["basic"]) {
  const s11 = ctx.CG.rulebookForFormat(rb, fmt).chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections).find((s) => s.id === "1.1") || { paragraphs: [] };
  A(fmt + ": the rendered Rule 1.1 still says who is shown the console name", s11.paragraphs.join(" ").includes("it is shown to the management of the player's club and to league staff rather than publicly"));
}
A("the Season 2 site's rulebook bundle says it too", R("src/s2/js/rulebook.js").includes("it is shown to the management of the player's club and to league staff rather than publicly"));
A("You says the same (with the v5.37 draft pool exception)", you.includes("Your console name is seen only by your club's management and league staff, and, while you are in the draft pool, by every club's management."));
const office = R("src/s2/js/pages/office.js");
/* the Privacy page wording is the v5.37 ChelHead change's (rebased 2026-12-12); this change makes it true of the profile
   column. Not of EA's box-score name (game_stats and pickup_stats skater_name), which the record reports as open */
A("the Privacy page names the console name and who sees it, the draft pool the one exception", office.includes("<b>From you:</b> your EA ID, platform and console name,")
  && office.includes("Your console name is visible only to your club's management and league staff, with one exception: while you are in a season's draft pool"));

console.log("\n6. The changelog");
const log = rb.changelog.find((e) => e.version === "5.48");
A("v5.48 (found by version), plain words, no dashes, names Rule 1.1", log && log.dateIso === "2026-12-13" && [log.summary].concat(log.items).every((t) => !DASHES.test(t))
  && [log.summary].concat(log.items).some((i) => /Rule 1\.1/.test(i)) && [log.summary].concat(log.items).some((i) => /console name/.test(i)));

later.then(() => {
  console.log("\n" + (n - fail) + "/" + n + " passed");
  if (fail) { console.log("FAILED"); process.exit(1); }
}, (e) => { console.log("FAIL the classic checks threw: " + (e && e.stack)); process.exit(1); });
