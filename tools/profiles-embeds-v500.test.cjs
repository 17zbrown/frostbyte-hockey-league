/* v5.00 (2026-12-02): every profiles embed on a table with more than one key to profiles names its key. Review of v4.91 to
   v4.93 (column-revoke-blast 3; commissioner, 2026-12-02: "Yes, send all", ruling R9): the classic case-thread read
   embedded a bare profiles(...) on action_messages, which has had two keys to profiles since v4.56 (author_id and
   deleted_by), so PostgREST refused the whole read (PGRST201) and the fallback site's case threads never loaded.
   MULTI is the database's list of tables with two or more foreign keys to public.profiles, read 2026-12-02 with:
     select conrelid::regclass, count(*) from pg_constraint where contype = 'f' and confrelid = 'public.profiles'::regclass
      group by 1 having count(*) > 1;
   Re-read it and add the table here when a table gains a second key to profiles.
   v5.88: award_picks (profile_id and picked_by, sql/2026-12-17-awards-desk-v583.sql); the site reads it only through RPCs.
   Run: node tools/profiles-embeds-v500.test.cjs */
const fs = require("fs"), path = require("path");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 400))); } };
const root = path.join(__dirname, "..");
const MULTI = ["abandonment_watch", "action_messages", "action_requests", "application_messages", "award_ballots", "award_picks", "committee_applications",
  "contract_offers", "direct_messages", "forum_posts", "forum_threads", "game_lineups", "gp_credits", "lineups", "management_applications",
  "owner_applications", "roster_spot_removals", "staff_applications", "stat_credit_withdrawals", "suspension_requests", "suspensions",
  "team_lines", "team_mgmt_moves", "teams", "weekly_cap_exceptions"];
const dirs = ["src/live", "src/s2/js", "src/s2/js/pages"];
const files = dirs.flatMap((d) => fs.readdirSync(path.join(root, d)).filter((f) => /\.js$/.test(f)).map((f) => d + "/" + f));
/* an embed in a select string: profiles( followed by column names (a comment's "profiles(...)" is not one), with no !hint */
const EMBED = /(^|[^!\w])profiles\(([a-z_]+(?:\s*,\s*[a-z_]+)*)\)/g;
const found = [], bad = [];
for (const f of files) {
  const s = fs.readFileSync(path.join(root, f), "utf8"); let m;
  while ((m = EMBED.exec(s))) {
    const back = s.slice(Math.max(0, m.index - 500), m.index);
    const t = [...back.matchAll(/(?:from|sbAll|sbCapped|sbAllRpc)\(\s*"([a-z_]+)"/g)].pop();
    const where = f + ":" + s.slice(0, m.index).split("\n").length + " (" + (t ? t[1] : "no table found") + ")";
    found.push(where);
    if (!t || MULTI.indexOf(t[1]) >= 0) bad.push(where);
  }
}
A("the scan finds the bare embeds it should judge (pickup_stats reads on both sites)", found.some((w) => /\(pickup_stats\)/.test(w)), found);
A("no bare profiles(...) embed on a table with two or more keys to profiles, on either site", bad.length === 0, bad.join("; "));
const live = fs.readFileSync(path.join(root, "src/live/part_live.js"), "utf8");
A("the classic case-thread read names the author's key and keeps the response key", live.includes('CG.sbAll("action_messages","*, profiles!action_messages_author_id_fkey(gamertag,role)","created_at",true,'));
console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
