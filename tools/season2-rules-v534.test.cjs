/* v5.34 (2026-12-11): the commissioner's Season 2 rule changes, the day before the draft. The playoff floor is twelve
   games at the signed-up position group, prorated for late placements ("increase the minimum games played count for
   playoff eligibility to 12 games"); rosters are fifteen with minimums of 6 F / 4 D / 2 G; the draft is thirteen rounds
   and the cap $32,000,000; waivers go to one club at a time in waiver order (lowest points percentage first, a club that
   claims goes to the back), over twenty-four hours of running clock that stops from 10 PM to 8 AM ET; and a player must
   play one game for the club that holds them before it may waive or trade them ("Just 1 here"). Draft picks stay
   untradeable in a basic season.
   The SQL ran as a rolled-back rehearsal on production before it was applied (results recorded in the SQL file).
   Run: node tools/season2-rules-v534.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + got)); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const sql = R("sql/2026-12-11-season2-rules-v534.sql");
const body = sql.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");
const rows = [...body.matchAll(/\((\d+), '([^']+)',\s*\$a\$([\s\S]*?)\$a\$,\s*\$b\$([\s\S]*?)\$b\$\)/g)].map((m) => ({ ord: +m[1], fn: m[2], a: m[3], b: m[4] }));
const row = (ord) => rows.find((r) => r.ord === ord) || { a: "", b: "", fn: "" };
/* a function created whole in the record: its body between the create line and the closing $function$ */
const fnBody = (name) => { const m = body.match(new RegExp("create or replace function public\\." + name + "\\(([\\s\\S]*?)\\$function\\$;")); return m ? m[1] : ""; };
const DEFINER = (b) => /security definer/.test(b) && /set search_path to ''/.test(b);
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

console.log("# the database record");
A("eleven anchored patches across six functions, each anchor once, six functions re-created",
  rows.length === 11 && new Set(rows.map((r) => r.fn)).size === 6 && /if n <> 1 then raise exception 'v5\.34: % anchor % found % times'/.test(body) && /if v_fns <> 6 then raise exception/.test(body), rows.length);
A("the format's floor is twelve (Season 1's ruled fourteen is outside every anchor)",
  row(1).a === '"series_cap":4,"playoff_min_gp":6,' && row(1).b === '"series_cap":4,"playoff_min_gp":12,' && !rows.some((r) => /playoff_floor_ruled/.test(r.a)));
A("the minimums are 6 F / 4 D / 2 G", row(3).fn === "public.season_rules(uuid)" && /jsonb_build_object\('F', 3, 'D', 2, 'G', 1\)/.test(row(3).a) && /'quota_min', jsonb_build_object\('F', 6, 'D', 4, 'G', 2\),/.test(row(3).b));
A("the market constants carry the quiet hours and one game for the club", /'waiver_quiet_from', '22:00', 'waiver_quiet_to', '08:00', 'move_club_gp', 1,/.test(row(4).b) && /'waiver_hours', 24,/.test(row(4).b));
A("Season 2 is 15 players, 13 rounds, $32M, and the board is extended in place, never drawn again",
  /update public\.seasons set roster_max = 15, draft_rounds = 13, salary_cap = 32000000 where id = s2\.id;/.test(body)
  && /cross join \(values \(11\), \(12\), \(13\)\) r\(rnd\)/.test(body) && /case when r\.rnd % 2 = 1 then p\.overall_pick else -p\.overall_pick end/.test(body)
  && !/generate_draft_board\(/.test(body) && /jsonb_set\(order_meta, '\{rounds\}', '13'::jsonb\)/.test(body));
A("the board is touched only while the draft is in setup and no pick is used, skipped or traded",
  /is distinct from 'setup' then/.test(body) && /d\.used or d\.skipped or d\.player_id is not null/.test(body) && /d\.current_team_id <> d\.original_team_id/.test(body) && /v_n <> 80/.test(body));
A("self-checks: 104 picks in the snake, the $3.75M to $750K scale summing to $29.25M, Season 1 unchanged, the clock cases",
  /<> 104/.test(body) && /draft_pick_salary\(2, 1\) <> 3750000/.test(body) && /<> 29250000/.test(body) && /s1\.roster_max <> 15 or s1\.playoff_min_gp <> 14/.test(body)
  && /'2026-12-16 10:00'/.test(body) && /'2026-12-17 18:00'/.test(body));

console.log("\n# the waiver order and its turns");
const prio = fnBody("waiver_priority"), clock = fnBody("_waiver_clock_add"), adv = fnBody("_market_waiver_advance"),
      exp = fnBody("_market_expire_waivers"), pass = fnBody("market_waiver_pass"), claim = fnBody("market_claim"), cmp = fnBody("can_move_player");
A("waiver_priority: non-claimers by points percentage, then claimers by their latest claim, earliest first",
  DEFINER(prio) && /order by j\.at is not null, j\.at, j\.pct, case when j\.n = 0 then j\.s end nulls last, j\.pos desc/.test(prio)
  && /max\(w\.claimed_at\)/.test(prio) && /public\.standings_order\(p_season, null\)/.test(prio) && /2 \* gp\.n/.test(prio));
{
  const c = R("sql/2026-12-11-waiver-order-tie-v534c.sql");
  A("v5.34c: at the same percentage a club that has played comes first (found by the end-to-end check), the live order clause",
    /order by j\.at is not null, j\.at, j\.pct, j\.n = 0, case when j\.n = 0 then j\.s end nulls last, j\.pos desc/.test(c) && /create or replace function public\.waiver_priority\(p_season uuid\)/.test(c));
  A("v5.34c: the out-of-turn refusal says the Islanders' turn and tells the next club it is next",
    c.includes("case when right(v_club, 1) = 's' then '''' else '''s' end") && /Your club is next in the waiver order, unless that club claims first\./.test(c) && /if n <> 1 then raise exception 'v5\.34c: market_claim anchor/.test(c)
    && /Applied as migration\s+v534c_waiver_order_tie/.test(c) && !DASHES.test(c));
}
A("the order is public (anon and authenticated), like the standings", /grant execute on function public\.waiver_priority\(uuid\) to anon, authenticated;/.test(body));
A("the clock stops in the season's quiet hours, in Eastern Time, and refuses a missing start or negative length",
  /'America\/New_York'/.test(clock) && /waiver_quiet_from/.test(clock) && /p_minutes < 0/.test(clock) && /revoke all on function public\._waiver_clock_add/.test(body));
A("the waiver snapshots the order without the waiving club and splits the hours evenly",
  /v_order := array\(select wp\.team_id from public\.waiver_priority\(p_season\) wp where wp\.team_id <> p_team order by wp\.place\);/.test(row(6).b)
  && /v_hours \* 60\.0 \/ greatest\(cardinality\(v_order\), 1\)/.test(row(6).b) && /public\._waiver_clock_add\(p_season, clock_timestamp\(\), v_hours \* 60\)/.test(row(6).b));
A("each turn tells only the club's front office (no club room post)", /public\.club_notify\(v_team, 'waive', 'Your turn on waivers: '/.test(adv) && /null, 'camp', null, null, false\);/.test(adv));
A("after the last club, or at the deadline, the player clears to the pool with the v4.58 notices",
  /if not public\.moves_locked\(v_w\.season_id\) then/.test(adv) && /set status = 'cleared'/.test(adv) && /discord_freeagency_webhook/.test(adv) && /'You cleared waivers'/.test(adv));
A("the tick moves only a turn that has ended or not opened, logs the lapse, skips locked rows and still voids",
  /for update skip locked/.test(exp) && /continue when r\.turn_idx > 0 and r\.turn_ends_at > clock_timestamp\(\);/.test(exp) && /'how', 'lapsed'/.test(exp) && /_market_waiver_void_why/.test(exp));
A("a pass: the club on turn only, logged, then the next turn at once; the seats a claim needs",
  DEFINER(pass) && /turn_order\[v_w\.turn_idx\] is distinct from p_team/.test(pass) && /'how', 'passed'/.test(pass) && /_market_waiver_advance\(v_w\.id, clock_timestamp\(\)\)/.test(pass)
  && /mgmt_access\(p_team, 'freeagents'\) = 'approve'/.test(pass) && /grant execute on function public\.market_waiver_pass\(uuid, uuid\) to authenticated;/.test(body));
A("a claim: only the club on turn and during its turn (a commissioner for any club in the order); it still wins at once",
  DEFINER(claim) && /v_turn := case when v_w\.turn_idx > 0 and clock_timestamp\(\) < v_w\.turn_ends_at then v_w\.turn_order\[v_w\.turn_idx\] end;/.test(claim)
  && /not \(v_office and p_team = any\(v_w\.turn_order\)\)/.test(claim) && /hint = 'not_your_turn'/.test(claim) && /hint = 'turn_passed'/.test(claim)
  && /set status = 'claimed'/.test(claim) && /'how', 'claimed'/.test(claim));
A("a claim keeps every v4.58 check: own waiver, roster spot, cap, minimums, suspension, the post-draft fill, the deadline",
  ["own_waiver", "no_spot", "over_cap", "minimums", "suspended", "fill_pending", "deadline", "unavailable", "owner_claims"].every((h) => claim.includes("hint = '" + h + "'")));
A("the new columns are readable as the rest of the row is (column grants)", /grant select \(turn_order, turn_idx, turn_minutes, turn_ends_at, turn_log\) on public\.market_waivers to anon, authenticated;/.test(body));
A("no open waiver predates the turn order", /an open waiver predates the turn order/.test(body));

console.log("\n# one game for the club before a waiver or a trade");
A("in a market season: games for the current club since the current stay began (tenure), finals only, rostered games only",
  /if public\.market_on\(p_season\) then/.test(cmp) && /'mk'->>'move_club_gp'/.test(cmp) && /public\.roster_tenures t/.test(cmp) && /t\.left_at is null/.test(cmp)
  && /gs\.team_id = v_club/.test(cmp) && /g\.status = 'final'/.test(cmp) && /g\.scheduled_at >= v_since/.test(cmp) && !/gp_credits/.test(cmp));
A("Season 1's minimum service path is unchanged after it", /v_need := public\.min_service_gp\(p_season\);/.test(cmp) && /'Rule 2\.4: '/.test(cmp));
A("the trade guard's loop covers both sides and the office stays exempt (comment updated, logic untouched)",
  row(11).fn === "public.guard_trade_insert()" && row(11).b.startsWith(row(11).a.slice(0, 60)) && /v5\.34/.test(row(11).b));

console.log("\n# copy the database sends");
A("the waiver notices and the draft-night announcement describe the order and the clock",
  /one at a time, in waiver order/.test(row(7).b) && /one at a time, in waiver order/.test(row(8).b) && /one at a time, in waiver order/.test(row(9).b) && /stops from 10 PM to 8 AM ET/.test(row(10).b));
{
  const b = R("sql/2026-12-11-unused-pick-minimums-words-v534b.sql");
  A("v5.34b: the unused-pick notice reads the minimums from season_rules, never the old three/two/one",
    /'public\._place_for_unused_picks\(uuid, integer\)'::regprocedure/.test(b) && /minimums of three forwards, two defensemen and one goaltender/.test(b)
    && /public\._market_group_word\('G', \(public\.season_rules\(p_season\)->'quota_min'->>'G'\)::int\)/.test(b) && /if n <> 1 then raise exception/.test(b) && /REHEARSAL/.test(b) && !DASHES.test(b));
}
{
  /* v5.34d (commissioner, 2026-12-12): "TC players need 3 games played to be eligible for Saturday bidding but drafted
     players only need 1 game played before they can be moved." */
  const d = R("sql/2026-12-12-bid-eligibility-three-v534d.sql");
  A("v5.34d: mk.bid_gp 6 -> 3 by one anchored patch, checked, rehearsed", d.includes("'bid_gp', 6, 'opens', '21:00'") && d.includes("'bid_gp', 3, 'opens', '21:00'")
    && /if n <> 1 then raise exception/.test(d) && /bid_gp is not 3/.test(d) && /REHEARSAL/.test(d) && !DASHES.test(d));

}
A("no em or en dashes in the record", !DASHES.test(sql));
A("rehearsal recorded", /REHEARSAL \(2026-12-11/.test(sql) && /status cleared, three log entries/.test(sql));

console.log("\n# the engine and the rulebook");
const live = R("src/live/part_live.js");
A("the engine's basic floor is twelve", /series_cap:4, playoff_min_gp:12, min_service_gp:0,/.test(live));
A("the Season 2 site's engine copy agrees", /playoff_min_gp:12/.test(R("src/s2/js/cg-engine.js")));
{
  const ctx = { CG: { ROUTES: {}, AFTER: {} } }; vm.createContext(ctx);
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  const RENDER = R("src/live/part5b_public2.js").match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/g) || [];
  vm.runInContext(RENDER[0], ctx);
  const book = ctx.CG.rulebookForFormat(ctx.CG.CONTENT.rulebook, "basic");
  const sec = (id) => (book.chapters.flatMap((c) => c.sections).find((s) => s.id === id) || { paragraphs: [] }).paragraphs.join(" ");
  A("v5.34d: S2.5 and S2.6 say three games for bidding, never six", /a pool player who reaches three \(3\) games becomes eligible for the weekly bidding event/.test(sec("S2.5"))
    && /including toward the three \(3\) games of Rule S2\.6/.test(sec("S2.5")) && /Only a pool player who has played at least three \(3\) games may be bid on\./.test(sec("S2.6"))
    && !/six \(6\) games/.test(sec("S2.5") + sec("S2.6")));
  const all = book.chapters.flatMap((c) => c.sections).filter((s) => s.id !== "8.3" || true).map((s) => s.paragraphs.join(" ")).join(" ");
  A("Rule 8.3: the floor is twelve, with the twelve-game examples", /\(the playoff eligibility floor\) is twelve \(12\)/.test(sec("8.3")) && /needs ten \(10\)/.test(sec("8.3")) && /needs nine \(9\), since 8\.89 rounds up/.test(sec("8.3")) && /needs seven \(7\), since 6\.67 rounds up/.test(sec("8.3")));
  A("S2.7, 2.9, 2.8, 0.1, 0.8 and 10.1 say twelve", ["S2.7", "2.9", "2.8", "0.1", "0.8", "10.1"].every((id) => /twelve \(12\)/.test(sec(id))));
  A("S2.3: thirteen rounds make fifteen players, $32M, $3,750,000 to $750,000 in the thirteenth round, no traded selections",
    /The draft is thirteen \(13\) rounds\./.test(sec("S2.3")) && /thirteen \(13\) selections make up its fifteen \(15\) players/.test(sec("S2.3")) && /\$32,000,000/.test(sec("S2.3"))
    && /\$3,750,000 in the first round/.test(sec("S2.3")) && /thirteenth \(13th\) round/.test(sec("S2.3")) && /Draft selections may not be traded \(Rule 2\.3\)\./.test(sec("S2.3")));
  /* v5.43 re-pin (commissioner, 2026-12-12: "allow teams to only have 1 goalie minimum instead of 2"): the goaltender minimum is one (1); tools/goalie-minimum-one-v543.test.cjs holds the v5.43 checks */
  A("S2.4 and 2.1: fifteen players, minimums of six forwards, four defensemen and one goaltender (two under v5.34)",
    /roster limit is fifteen \(15\) players/.test(sec("S2.4")) && /six \(6\) forwards, four \(4\) defensemen and one \(1\) goaltender/.test(sec("S2.4")) && /fifteen roster spots/.test(sec("S2.4"))
    && /fifteen \(15\) players for the whole season, with minimums of six \(6\) forwards/.test(sec("2.1")));
  A("S2.5: one club at a time in waiver order, points percentage, back of the line, the clock, pass, the one game",
    /offered to the other clubs one at a time, in the waiver order/.test(sec("S2.5")) && /lowest points percentage/.test(sec("S2.5")) && /a club that has played comes before a club that has not/.test(sec("S2.5")) && /moves to the back of the order/.test(sec("S2.5"))
    && /does not run between 10:00 PM and 8:00 AM Eastern Time/.test(sec("S2.5")) && /may instead pass/.test(sec("S2.5")) && /assumes that contract in full/.test(sec("S2.5"))
    && /played one \(1\) regular-season game for that club since joining it/.test(sec("S2.5")));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): 2.4's "For Season 2, Rule S2.5 sets a separate requirement" beside a figure of zero gave way to the one-game minimum service as the rule itself */
  /* v6.14 (audit of 2026-12-22, rulesA-11): Rule 2.3 states the requirement as a standing rule, as Rule 2.4 does, so its
     lead-in "In Season 2, " is deleted. The check held the sentence with the lead-in. It now holds that the lead-in is
     GONE and that the kept sentence, with its pointer to Rule S2.5, stays word for word. */
  A("2.3 and 2.4 point to the Season 2 one-game requirement", /\. A club may trade a player only after the player has played one \(1\) regular-season game for that club \(Rule S2\.5\)\./.test(sec("2.3")) && !/In Season 2, a club may trade/.test(sec("2.3")) && /Minimum service\. A club may waive or trade a player only after the player has played one \(1\) regular-season game for that club since joining it \(Rule S2\.5\)\./.test(sec("2.4")) && !/Rule S2\.5 sets a separate requirement/.test(sec("2.4")));
  A("the stale figures are gone from the book", !/is six \(6\), the number of league games|twelve \(12\) players|ten \(10\) rounds|\$30,000,000|first valid claim|three \(3\) forwards, two \(2\) defensemen|A twelve-player roster|stays on waivers for twenty-four/.test(all));
  A("no em or en dashes in the changed sections", !["8.3", "S2.3", "S2.4", "S2.5", "S2.7", "2.3", "2.4"].some((id) => DASHES.test(sec(id))));
  const v = (ctx.CG.CONTENT.rulebook.changelog || []).find((e) => e.version === "5.34");
  A("the changelog has a 5.34 entry dated 2026-12-12", !!v && v.dateIso === "2026-12-12" && Array.isArray(v.items) && v.items.length >= 4, v && v.dateIso);
}

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log(fail + " FAILED"); process.exit(1); }
