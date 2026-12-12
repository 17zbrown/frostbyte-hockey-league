/* v4.91 (2026-12-01): a ban's written grounds and the trade requests the league office archived are no longer readable by
   every member or every staffer. Commissioner, asked whether to send the fixes a read-only review of v4.87 and v4.89
   confirmed: "Yes, send fixes" (P1 and P2, shipped first and alone). Pins the SQL record and its rolled-back rehearsal
   (authenticated reads every profiles column but ban_reason and banned_by; public.ban_grounds is the one door; staff read
   no audit row holding a front-office record), grant audit check 11, the Season 2 and classic readers, and the changelog
   entry, found by version.
   Run: node tools/private-ban-grounds-v491.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");

console.log("\n1. The SQL record");
const rec = R("sql/2026-12-01-private-ban-grounds-v491.sql"), reh = R("sql/2026-12-01-private-ban-grounds-v491.rehearsal.sql");
const body = rec.slice(rec.indexOf("do $grant$"));
A("the record quotes the go-ahead", flat(rec).includes('"Yes, send fixes"'));
A("P1: authenticated loses the table-wide read and gets every column but ban_reason and banned_by, by name",
  body.includes("revoke select on table public.profiles from authenticated;") && body.includes("c.column_name not in ('ban_reason', 'banned_by');")
  && body.includes("execute 'grant select (' || v_cols || ') on public.profiles to authenticated';"));
A("P1: ban_grounds answers the member's own grounds or staff and commissioners, and refuses anyone else",
  body.includes("language plpgsql stable security definer set search_path to '' as $fn$")
  && body.includes("if not (p_profile = (select auth.uid()) or public.is_staff() or public.is_commissioner()) then")
  && body.includes("revoke all on function public.ban_grounds(uuid) from public, anon, authenticated;")
  && body.includes("grant execute on function public.ban_grounds(uuid) to authenticated;"));
A("P2: staff read no audit row holding a record routed to a club's front office, at any depth; commissioners read all",
  body.includes(`or (public.is_staff() and not jsonb_path_exists(coalesce(detail, '{}'::jsonb), '$.** ? (@.route == "manager")')));`)
  && body.includes("  public.is_commissioner()\n  or (public.is_staff()"));
A("self-checks: the two columns closed to both API roles, no other column lost, the door's grants, one audit read policy",
  ["an API role can still read ban_reason or banned_by", "authenticated lost a profiles column it read before", "ban_grounds grants", "admin_audit read policy"]
    .every((t) => body.includes("v4.91 check: " + t)));
A("the later-column trap is marked where it is set", /shortcut: a column added to profiles later is NOT readable by anon or authenticated until it is granted by name/.test(flat(rec)));
A("nothing here posts or DMs", !/discord_http_post|discord_dms|net\.http_post|notify_staff_ch\(|create_notification\(/.test(body));

console.log("\n2. The rehearsal");
const between = reh.slice(reh.indexOf("-- >>> record\n") + "-- >>> record\n".length, reh.indexOf("-- <<< record\n"));
A("the rehearsal carries the record byte for byte", between === body, between.length + " vs " + body.length);
A("R0 shows both leaks open first", reh.includes("if n1 = 0 or n2 = 0 then raise exception 'R0: not as found"));
A("it prints counts and booleans only, never grounds or audit text", !/raise exception[^;]*ban_reason\b[^;]*%/.test(reh) && !/'%'[^;]*detail/.test(reh));
A("the rehearsal ends in an uncaught raise and never commits",
  reh.trimEnd().split("\n").pop() === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("both files record the result", [rec, reh].every((s) => flat(s).includes("staff read archived trade requests 0, other audit rows true, the commissioner 10")
  && flat(s).includes("member ban_reason refused 42501, banned_by refused 42501, star read refused 42501") && !/filled in after the run/.test(s)));

console.log("\n3. The grant audit");
const audit = R("tools/sql/grant-audit.sql");
A("check 11 returns a row whenever an API role can read ban_reason or banned_by",
  audit.includes("select 'ban-grounds-readable', r.role || ' profiles.' || c.col, '', r.role = 'anon'") && audit.includes("unnest(array['ban_reason','banned_by']) c(col)"));
A("ban_grounds is on the client list (check 4b)", /'ban_grounds'/.test(audit));

console.log("\n4. The readers");
const live = R("src/s2/js/live.js"), desk = R("src/s2/js/pages/desk.js"), classic = R("src/live/part_live.js");
/* v5.03 (review of v4.93, ban-grounds 6, "Yes, send all"): the grounds are read in banFacts, which tells a failed read from
   no grounds (one() turned a refusal into null, so the screen said "Contact the league office." and never retried); still
   only for a banned member */
A("Season 2 sign-in reads no ban_reason column and asks ban_grounds only for a banned member",
  /var PROFILE_COLS = "id,gamertag,display_name,avatar_url,role,banned,discord_id,discord_username,in_guild";/.test(live)
  && live.includes('if (!p || !p.banned) return p;\n      return banFacts(sb, uid, p);')
  && /function banFacts\(sb, uid, p\) \{\n    return Promise\.all\(\[Promise\.resolve\(sb\.rpc\("ban_grounds", \{ p_profile: uid \}\)\)/.test(live));
A("the Staff Desk record reads banned only, and the grounds through ban_grounds",
  desk.includes('c.from("profiles").select("id,banned").eq("id", pid)') && desk.includes('c.rpc("ban_grounds", { p_profile: pid })'));
A("the classic site names its own-row columns (no star read) and its ban screen asks ban_grounds",
  !/from\("profiles"\)\.select\("\*"\)/.test(classic) && classic.includes('CG.sb.from("profiles").select(CG.PROFILE_SELF_COLS)')
  && classic.includes('CG.sb.rpc("ban_grounds", { p_profile: CG.auth.profile.id })'));
const selfCols = (classic.match(/CG\.PROFILE_PUBLIC_COLS = ("[^;]+");/) || [])[1];
const pubCols = selfCols ? vm.runInNewContext(selfCols) : "";
const extra = (classic.match(/CG\.PROFILE_SELF_COLS = CG\.PROFILE_PUBLIC_COLS \+ "([^"]+)";/) || [])[1] || "";
/* v5.48: platform_gamertag left the list too (Rule 1.1, tools/private-console-name-v548.test.cjs), so 22 */
A("...and that list leaves out exactly the closed columns", pubCols && !/ban_reason|banned_by|platform_gamertag/.test(pubCols + extra) && (pubCols + extra).split(",").length === 22, pubCols + extra);
const reads = [];
for (const dir of ["src/s2/js", "src/s2/js/pages", "src/live"]) {
  for (const f of fs.readdirSync(path.join(__dirname, "..", dir)).filter((x) => /\.js$/.test(x) && x !== "rulebook.js" && !/part3_content/.test(x))) {
    const t = R(dir + "/" + f);
    if (/select\([^)]*ban_reason|select\([^)]*banned_by|PROFILE_COLS = "[^"]*ban_reason/.test(t)) reads.push(dir + "/" + f);
  }
}
A("no site file selects ban_reason or banned_by from the API any more", reads.length === 0, reads);

console.log("\n5. The changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const log = ctx.CG.CONTENT.rulebook.changelog.find((e) => e.version === "4.91");
A("v4.91 (found by version), plain words, no dashes", log && log.dateIso === "2026-12-01" && [log.summary].concat(log.items).every((t) => !/—|–| - /.test(t))
  && log.items.some((i) => /Rule 7\.2/.test(i)) && log.items.some((i) => /Rule 2\.3/.test(i)));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
