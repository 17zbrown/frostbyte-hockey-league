/* v5.49 (2026-12-13): grant audit checks 11b (a ban's written grounds through a side door, Rule 7.2) and 8 (a view that
   runs with its owner's rights and that an API role can write) read grants by column. The second review of v5.48 found
   that has_table_privilege is false for a relation granted BY COLUMN, as profiles is, so 11d (the console name) moved to
   has_any_column_privilege, followed views through views and caught whole rows; 11b and 8 kept the blind spot. Nothing
   was exposed: on 2026-12-12 every view the API roles read was granted table-wide and no owner's-rights view held a write
   grant. Pins both checks whole, read with comments out, so a clause deleted, changed, added or commented out fails here
   (a mutation check below proves it), the JSON test on the spellings it must and must not catch, the prose, and the
   changelog entry, found by version. This is the text run on production on 2026-12-12, and the whole audit with it on
   2026-12-13 after v5.48 (zero rows both times); a change to either check is run there again and pinned anew.
   Run: node tools/grant-audit-column-grants-v549.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]| - ");
/* the code read in one pass left to right: a string literal kept, a line or block comment (wherever it starts first) out,
   as tools/private-console-name-v548.test.cjs reads 11d */
const sqlCode = (t) => t.replace(/'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === "'" ? m : " "));
/* a check runs from its "-- N)" heading to the next check's heading (11b's next is 11c since v5.48, 12 before it) */
const section = (t, mark) => {
  const i = t.indexOf(mark); if (i < 0) return "";
  const re = /\n-- \d+[a-z]?\) /g; re.lastIndex = i + 1; const m = re.exec(t);
  return t.slice(i, m ? m.index + 1 : t.length);
};
const ga = R("tools/sql/grant-audit.sql");

console.log("\n1. Check 11b, the ban grounds through a side door");
const B11_CODE = [
  "select 'ban-grounds-readable', 'view ' || v.relname, '', has_any_column_privilege('anon', v.oid, 'SELECT')",
  "from pg_class v",
  "where v.relnamespace = 'public'::regnamespace and v.relkind in ('v', 'm')",
  "  and (has_any_column_privilege('anon', v.oid, 'SELECT') or has_any_column_privilege('authenticated', v.oid, 'SELECT'))",
  "  and (pg_get_viewdef(v.oid) ~* '(ban_reason|banned_by)'",
  "       or (not coalesce((select o.option_value::boolean from pg_options_to_table(v.reloptions) o where o.option_name = 'security_invoker'), false)",
  "           and v.oid in (with recursive up(oid) as (",
  "                           select rw.ev_class from pg_rewrite rw join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = rw.oid",
  "                            where d.refclassid = 'pg_class'::regclass and d.refobjid = 'public.profiles'::regclass",
  "                           union",
  "                           select rw.ev_class from up join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass and d.refobjid = up.oid",
  "                             join pg_rewrite rw on rw.oid = d.objid)",
  "                         select up.oid from up)))",
  "union all",
  "select 'ban-grounds-readable', 'function ' || p.proname, pg_get_function_identity_arguments(p.oid), has_function_privilege('anon', p.oid, 'EXECUTE')",
  "from pg_proc p join pg_namespace n on n.oid = p.pronamespace",
  "where n.nspname = 'public' and p.prokind = 'f' and p.prosecdef and p.prorettype <> 'trigger'::regtype",
  "  and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))",
  "  and (p.prosrc ~* '(ban_reason|banned_by)' or p.prorettype = 'public.profiles'::regtype",
  "       or (p.prosrc ~* '(to_jsonb|row_to_json|to_json|jsonb_agg|json_agg)\\s*\\(\\s*(distinct\\s+)?[a-z_][a-z0-9_]*(\\.\\*)?\\s*([),]|order\\s+by\\M)'",
  "           and p.prosrc ~* '(^|[^a-z0-9_])profiles\\M'))",
  "  and p.proname not in ('ban_grounds', 'ban_player', 'unban_player', 'abandonment_rule', 'office_delete_member', 'office_withdraw_registration',",
  "      'staff_vote_board', 'sweep_roster_departures')",
  "union all",
].join("\n");
const C8_CODE = [
  "select 'definer-view-writable', c.relname, r.role || ' ' || pv.priv, r.role = 'anon'",
  "from pg_class c join pg_namespace n on n.oid = c.relnamespace,",
  "     unnest(array['anon','authenticated']) r(role), unnest(array['INSERT','UPDATE','DELETE']) pv(priv)",
  "where n.nspname = 'public' and c.relkind = 'v'",
  "  and not coalesce((select o.option_value::boolean from pg_options_to_table(c.reloptions) o where o.option_name = 'security_invoker'), false)",
  "  and case when pv.priv in ('INSERT','UPDATE') then has_any_column_privilege(r.role, c.oid, pv.priv)",
  "           else has_table_privilege(r.role, c.oid, pv.priv) end",
  "union all",
].join("\n");
const pinned = (t, mark, code) => sqlCode(section(t, mark)).trim() === code;
const missing = (t, mark, code) => code.split("\n").find((l) => !sqlCode(section(t, mark)).includes(l)) || "the lines are there, but one was added, moved or split";
const B11 = section(ga, "-- 11b)");
A("11b sits after check 11 and before 12, its heading kept for tools/review-rest-v503.test.cjs",
  ga.indexOf("-- 11) (v4.91)") >= 0 && ga.indexOf("-- 11) (v4.91)") < ga.indexOf("-- 11b) (v5.03") && ga.indexOf("-- 11b) (v5.03") < ga.indexOf("-- 12) "));
A("11b: a view read by any column that names the grounds, or runs with its owner's rights and reaches profiles through any views; a definer function naming them in any case, returning a profiles row or turning a row into JSON beside profiles, outside the list read, is a row (its code, exactly)",
  pinned(ga, "-- 11b)", B11_CODE), missing(ga, "-- 11b)", B11_CODE));
/* the JSON and table tests, run here (\M is a word end in Postgres, \b in JavaScript) on the spellings they must catch and
   must not, as tools/private-console-name-v548.test.cjs runs 11d's */
(() => {
  const m = B11.match(/p\.prosrc ~\* '(\(to_jsonb\|row_to_json[^']*)'/), re = m && new RegExp(m[1].replace(/\\M/g, "\\b"), "i");
  A("...the JSON test catches to_jsonb(pr), to_jsonb(pr.*), jsonb_agg(x order by ...), json_agg(distinct r) and row_to_json( p ), not to_jsonb(pr.id)",
    !!re && ["to_jsonb(pr)", "to_jsonb(pr.*)", "jsonb_agg(to_jsonb(pr.*))", "jsonb_agg(x order by x.n)", "json_agg(distinct r)", "row_to_json( p )", "TO_JSONB(PR)"].every((s) => re.test(s))
    && !["to_jsonb(pr.id)", "jsonb_agg(pr.created_at order by 1)", "jsonb_build_object('n', 1)"].some((s) => re.test(s)));
  const t = B11.match(/p\.prosrc ~\* '(\(\^\|\[\^a-z0-9_\]\)profiles\\M)'/), tre = t && new RegExp(t[1].replace(/\\M/g, "\\b"), "i");
  A("...and profiles is read as the table's name, schema-qualified or not, never inside another name",
    !!tre && ["from public.profiles pr", "from profiles pr", "update PUBLIC.PROFILES set"].every((s) => tre.test(s))
    && !["from public.profiles_archive", "my_profiles", "profiles2"].some((s) => tre.test(s)));
})();
A("...its comment says why: has_table_privilege is false for a view granted by column, a view over a view went unseen, and 11d passes the functions it lists",
  /has_table_privilege, which is false for a view granted by column as\n--      profiles is, and saw only the views right on top of profiles/.test(B11) && B11.includes("11d caught the same shapes for the console name, but it passes the functions it lists,")
  && B11.includes("-- shortcut: the row shapes 11d's shortcut names"));

console.log("\n2. Check 8, an owner's-rights view an API role can write");
const C8 = section(ga, "-- 8)");
A("8 sits after check 7 and before 9", ga.indexOf("-- 7) (v3.77)") < ga.indexOf("-- 8) (2026-10-02)") && ga.indexOf("-- 8) (2026-10-02)") < ga.indexOf("-- 9) (v4.26)"));
A("8: INSERT and UPDATE by any column, DELETE by table, one row per role and privilege, security_invoker in any spelling (its code, exactly)",
  pinned(ga, "-- 8)", C8_CODE), missing(ga, "-- 8)", C8_CODE));
A("...its comment says why, and that nothing was exposed", C8.includes("v5.49 (review of v5.48): INSERT and UPDATE are read by column too, as in check 13")
  && C8.includes("Nothing was exposed: on 2026-12-12 no API role held any\n--    of the three on discord_links, games_public or suspension_record, by table or by column."));

console.log("\n3. The pins catch a change (mutation check)");
/* each edit stays inside its own check (check 13 carries some of the same text) and must change the file; the pin must
   then fail. A deleted, changed, added or commented-out clause, and a union that drops rows */
const inSection = (mark, from, to) => (t) => { const s = section(t, mark); return t.split(s).join(s.split(from).length === 2 ? s.split(from).join(to) : s); };
const MUTATIONS = [
  ["11b: the view half reads has_table_privilege again", inSection("-- 11b)", "or has_any_column_privilege('authenticated', v.oid, 'SELECT')", "or has_table_privilege('authenticated', v.oid, 'SELECT')")],
  ["11b: materialized views dropped", inSection("-- 11b)", "v.relkind in ('v', 'm')", "v.relkind in ('v')")],
  ["11b: views over views no longer followed", inSection("-- 11b)", "d.refobjid = up.oid", "d.refobjid = 0")],
  ["11b: the names matched in lowercase only", inSection("-- 11b)", "p.prosrc ~* '(ban_reason|banned_by)'", "p.prosrc ~ '(ban_reason|banned_by)'")],
  ["11b: a name added to the list", inSection("-- 11b)", "'sweep_roster_departures')", "'sweep_roster_departures', 'console_name')")],
  ["11b: the API roles line commented out", inSection("-- 11b)", "\n  and (has_function_privilege('anon', p.oid, 'EXECUTE')", "\n--  and (has_function_privilege('anon', p.oid, 'EXECUTE')")],
  ["11b: union in place of union all", inSection("-- 11b)", "select up.oid from up)))\nunion all", "select up.oid from up)))\nunion")],
  ["8: INSERT and UPDATE by table again", inSection("-- 8)", "then has_any_column_privilege(r.role, c.oid, pv.priv)", "then has_table_privilege(r.role, c.oid, pv.priv)")],
  ["8: DELETE dropped", inSection("-- 8)", "'INSERT','UPDATE','DELETE']", "'INSERT','UPDATE']")],
  ["8: `and false` added", inSection("-- 8)", "c.relkind = 'v'", "c.relkind = 'v' and false")],
  ["8: the old security_invoker spellings", inSection("-- 8)", "not coalesce((select o.option_value::boolean from pg_options_to_table(c.reloptions) o where o.option_name = 'security_invoker'), false)",
    "not coalesce('security_invoker=true' = any(c.reloptions) or 'security_invoker=on' = any(c.reloptions), false)")],
];
const both = (t) => pinned(t, "-- 11b)", B11_CODE) && pinned(t, "-- 8)", C8_CODE);
const caught = MUTATIONS.filter(([, f]) => { const t = f(ga); return t !== ga && !both(t); }).length;
A("the real file passes both pins and every one of " + MUTATIONS.length + " edits fails one", both(ga) && caught === MUTATIONS.length,
  MUTATIONS.filter(([, f]) => { const t = f(ga); return t === ga || both(t); }).map(([k]) => k).join("; "));

console.log("\n4. The prose");
const prose = (t) => t.split("\n").filter((l) => /^\s*--/.test(l)).map((l) => l.replace(/^\s*--/, "")).join(" ");
A("no em dash or spaced hyphen in either check's comments (lines joined, so a wrap shows)", ![B11, C8].some((t) => DASHES.test(prose(t))),
  [B11, C8].map((t) => (prose(t).match(new RegExp(".{0,40}(?:" + DASHES.source + ").{0,40}", "g")) || []).join(" | ")).join(" || "));

console.log("\n5. The changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const log = ctx.CG.CONTENT.rulebook.changelog.find((e) => e.version === "5.49");
const words = log ? [log.summary].concat(log.items) : [];
A("v5.49 (found by version), plain words, no dashes, names the permissions audit and says nothing was exposed",
  !!log && log.dateIso === "2026-12-13" && words.length > 1 && words.every((t) => !DASHES.test(t))
  && words.some((t) => /permissions audit/.test(t)) && words.some((t) => /nothing was exposed|no member's data was exposed/i.test(t)), log && JSON.stringify(log));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
