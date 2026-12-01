/* v4.88: a trade block listing is private in the data, and a forfeit appeal has its 48-hour deadline.
   Commissioner, 2026-12-01: "Players listed on the trade block shall remain private." and "Game infraction appeals have a
   48 hour deadline." v4.85 hid a listing on the pages while roster_spots.on_block stayed readable by every visitor; this
   closes it in the database (the flag reaches only front offices, league staff and commissioners) and pins the trap it
   leaves: the API roles can no longer `select *` from roster_spots, and a new column there needs its own grant.
   Run: node tools/private-trade-block-v488.test.cjs */
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let fails = 0;
function A(name, cond, extra) { if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name + (extra !== undefined ? "  " + JSON.stringify(extra).slice(0, 300) : "")); } }

console.log("\n1. The SQL record");
const sql = R("sql/2026-12-01-private-trade-block-v488.sql");
A("both rulings are quoted", /Players listed on the trade block shall remain private\./.test(sql) && /Game infraction appeals have a\n-- 48 hour deadline\./.test(sql));
A("the one reader is SECURITY DEFINER with an empty search_path and a gate", /create or replace function public\.trade_block_spots\(p_season uuid\)[\s\S]{0,120}security definer\s+set search_path to ''[\s\S]{0,200}public\.is_commissioner\(\) or public\.is_staff\(\) or public\.is_any_manager\(\)/.test(sql));
A("...revoked from everyone, then granted to the API roles s2_league runs as", /revoke all on function public\.trade_block_spots\(uuid\) from public, anon, authenticated;\ngrant execute on function public\.trade_block_spots\(uuid\) to anon, authenticated;/.test(sql));
A("s2_league reads the flag through it, once per call", sql.includes("'on_block', rs.id = any ((select public.trade_block_spots(v_sid))::uuid[])"));
A("the table-wide SELECT is replaced by named columns without on_block", /revoke select on public\.roster_spots from anon, authenticated;\ngrant select \(([a-z_, ]+)\)\s+on public\.roster_spots to anon, authenticated;/.test(sql)
  && !/grant select \([^)]*on_block/.test(sql));
A("a forfeit appeal is refused after 48 hours", /< now\(\) - interval '48 hours' then\n    raise exception 'This forfeit was recorded more than 48 hours ago\./.test(sql));
A("every patch asserts its anchor matches exactly once", /<> 1 then\s+raise exception 'v4\.88 patch %: the anchor in % does not match exactly once'/.test(sql));
A("it ends in self-checks that raise", /do \$chk\$[\s\S]*can still read on_block[\s\S]*lost SELECT on roster_spots[\s\S]*end \$chk\$;\s*$/.test(sql));
A("the rehearsal and the migration are recorded", /Result: REHEARSAL OK \(rolled back\): T1/.test(sql) && /Applied as migration v488_private_trade_block/.test(sql) && /grant-audit\.sql returned zero rows/.test(sql));
A("no dash as punctuation", !/—|–/.test(sql));

console.log("\n2. The permissions audit keeps it closed");
const audit = R("tools/sql/grant-audit.sql");
A("check 10 reports on_block readable by an API role", /select 'trade-block-readable'[\s\S]{0,200}has_column_privilege\(r\.role, 'public\.roster_spots', 'on_block', 'SELECT'\);\s*$/.test(audit));
A("the audit is still one statement", (audit.replace(/--[^\n]*/g, "").match(/;/g) || []).length === 1);

console.log("\n3. Nothing the API roles run asks roster_spots for every column");
{
  const cols = (sql.match(/grant select \(([a-z_, ]+)\)\s+on public\.roster_spots/) || [])[1] || "";
  const live = R("src/live/part_live.js");
  const m = live.match(/CG\.ROSTER_PUBLIC_COLS = "([a-z_,]+)";/);
  A("the classic backup names the granted columns, on_block not among them", !!m && m[1].split(",").sort().join() === cols.split(/,\s*/).sort().join() && !/on_block/.test(m[1]), m && m[1]);
  A("...in both of its roster reads", (live.match(/CG\.sbAll\("roster_spots",CG\.ROSTER_PUBLIC_COLS,"id"\)/g) || []).length === 2 && !/sbAll\("roster_spots","\*"/.test(live));
  const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  const star = ["src/s2/js", "src/live", "tools"].flatMap(walk).filter((f) => /\.(js|mjs|cjs)$/.test(f) && !/\.test\./.test(f))
    .filter((f) => /roster_spots\?select=\*|from\("roster_spots"\)\.select\("\*"\)|sbAll\("roster_spots","\*"/.test(R(f)));
  A("no site or tool code reads roster_spots with *", star.length === 0, star);
  A("the site's listing update returns id only (S2.write's default)", /return q\.select\(a\.select \|\| "id"\)/.test(R("src/s2/js/live.js")));
}

console.log("\n4. The pages");
A("the profile page's gate now records that the data holds the same line", /v4\.88: the data holds the same line/.test(R("src/s2/js/pages/profile.js")) && /function seesBlock\(\) \{ return S2\.has\("office"\) \|\| S2\.has\("staff"\); \}/.test(R("src/s2/js/pages/profile.js")));
A("the forfeit appeal form states the deadline", /within 48 hours of the forfeit \(Rule 7\.6\)/.test(R("src/s2/js/flows.js")));

console.log("\n5. The changelog");
{
  const C = JSON.parse(R("src/live/part3_content.js").replace(/^CG\.CONTENT = /, "").replace(/;\s*$/, ""));
  const e = C.rulebook.changelog.find((c) => c.version === "4.88");
  A("4.88 has its entry, naming both rules", !!e && /Rule 2\.3/.test(JSON.stringify(e)) && /Rule 7\.6/.test(JSON.stringify(e)));
  A("in the house style", !!e && !/[—–]| - /.test(JSON.stringify(e)));
}

console.log(fails ? "\n" + fails + " FAILED" : "\nall passed");
process.exit(fails ? 1 : 0);
