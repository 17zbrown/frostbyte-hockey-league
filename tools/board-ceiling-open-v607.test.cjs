/* v6.07 (2026-12-22, built as v6.06, the number another change shipped under first): a bid board ceiling starts at the
   player's own opening price, not at $750,000. The database record and its two migrations keep the v6.06 name they were
   applied with (sql/2026-12-22-board-ceiling-open-v606.sql, v606_board_ceiling_open and v606_board_ceiling_kept).
   Since v6.01 a player selected in the Season 2 draft who cleared waivers or was removed opens at the salary they
   carried (public._market_open_price). The review of v6.05 found the profile page's Add to bid board still seeding a
   $750,000 ceiling (S2.market.MIN), and save_market_board measured a ceiling against the season's $750,000 only, so a
   board could plan a bid that cannot be made. A board is a plan only and never bids (commissioner, 2026-11-23: no
   automatic bidding).
   1. Pins the database record (sql/2026-12-22-board-ceiling-open-v606.sql): part 1 measures a ceiling against the
      player's own opening price; part 2 keeps a ceiling saved before the price rose (the board saves whole, so a stale
      row would refuse every later save); both anchored and checked, and both rehearsals carried byte for byte with
      their results recorded.
   2. Runs profile.js's boardDoor and hq.js's plannerOf as written, sliced, on stubs: Add to bid board seeds the
      player's own price, or no ceiling when the pool does not show one, and a row whose ceiling sits under the price
      plans at the price. No door anywhere seeds S2.market.MIN as a ceiling.
   3. Pins the copy touched (no semicolon in the camp page's sentence) and the changelog entry, found by its version.
   Run: node tools/board-ceiling-open-v607.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + more + ")" : "")); } };
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const fn = (src, head) => { const i = src.indexOf(head), j = src.indexOf("\n  }\n", i); if (i < 0 || j < 0 || src.indexOf(head, i + 1) >= 0) throw new Error("function not found once: " + head); return src.slice(i, j + 4); };
const VERSION = "6.07";

console.log("# 1. the database record");
const SQL = R("sql/2026-12-22-board-ceiling-open-v606.sql"), REH = R("sql/2026-12-22-board-ceiling-open-v606.rehearsal.sql");
const P2 = SQL.indexOf("-- ==== PART 2: migration v606_board_ceiling_kept ====");
const part1 = SQL.slice(SQL.indexOf("do $board$"), SQL.indexOf("\nend $check$;\n") + "\nend $check$;\n".length);
const part2 = SQL.slice(SQL.indexOf("do $kept$"), SQL.indexOf("\nend $check2$;\n") + "\nend $check2$;\n".length);
A("the record has its two parts, each named for its migration", P2 > 0 && SQL.indexOf("APPLIED 2026-12-22 as migration v606_board_ceiling_open") > 0
  && SQL.indexOf("do $board$") < P2 && SQL.indexOf("do $kept$") > P2);
A("part 1 replaces the season-wide floor (v_ceil < v_open) with the player's own price, anchored and asserted once",
  part1.includes("if v_ceil is not null and (v_ceil < v_open or (v_ceil - v_open) % v_step <> 0 or v_ceil > v_cap) then")
  && part1.includes("v_pop := public._market_open_price(v_season, v_pid);") && part1.includes("if v_ceil < v_pop or (v_ceil - v_open) % v_step <> 0 or v_ceil > v_cap then")
  && part1.includes("if n <> 1 then raise exception 'v6.06 save_market_board: ceiling anchor found % times', n; end if;"));
A("...the refusal names the player and their price, with the hint the site reads (ceiling)",
  part1.includes("'A ceiling for % starts at their opening price of %, goes up in steps of % and stops at the % cap.'") && part1.includes("using errcode = 'check_violation', hint = 'ceiling';"));
A("...and checks itself: the new floor in, the old one out, the grant kept, and no saved row of the running season below its price",
  part1.includes("position('v_ceil < v_open' in v_def) > 0") && part1.includes("has_function_privilege('authenticated', 'public.save_market_board(uuid,jsonb)', 'EXECUTE')")
  && part1.includes("where b.season_id = public.current_season_id()\n     and b.ceiling is not null and b.ceiling < public._market_open_price(b.season_id, b.profile_id);"));
A("part 2 reads the club's saved ceilings BEFORE the board is replaced",
  part2.includes("select coalesce(jsonb_object_agg(b.profile_id::text, b.ceiling), '{}'::jsonb) into v_was\n    from public.market_boards b where b.season_id = v_season and b.team_id = p_team;\n  delete from public.market_boards where season_id = v_season and team_id = p_team;")
  && part2.includes("position('into v_was' in v_def) > position('delete from public.market_boards' in v_def)"));
A("...and refuses a ceiling under the price only when this save sets or changes it",
  part2.includes("if (v_ceil < v_pop and v_ceil is distinct from (v_was->>v_pid::text)::bigint) or (v_ceil - v_open) % v_step <> 0 or v_ceil > v_cap then")
  && (part2.match(/if n <> 1 then raise exception/g) || []).length === 3);
A("no GRANT or REVOKE statement in either part (CREATE OR REPLACE keeps save_market_board's grants)", !/^\s*(grant|revoke)\s/im.test(part1 + part2));
A("the rehearsal carries both parts byte for byte, each in its own transaction ending in an uncaught raise",
  REH.includes(part1) && REH.includes(part2) && (REH.match(/^begin;$/gm) || []).length === 2
  && REH.includes("raise exception 'v606 rehearsal (rolled back): %'") && REH.includes("raise exception 'v606 part 2 rehearsal (rolled back): %'")
  && !/exception when others then\s+null/i.test(REH));
A("part 1's rehearsal results are recorded", SQL.includes("B1 a $750,000 ceiling on them: refused, hint ceiling") && SQL.includes("B5 a pool player who opens at $750,000, ceiling $750,000: saved, 1 row, as before."));
A("part 2's rehearsal results are recorded", /--\s+K1 [^\n]*saved, 2 rows, the old\n--\s+ceiling kept\./.test(SQL) && /--\s+K2 [^\n]*refused, hint ceiling\./.test(SQL) && /--\s+K4 [^\n]*refused, hint ceiling\./.test(SQL));
A("no dash in the record", !DASHES.test(SQL) && !DASHES.test(REH));

console.log("# 2. the site's board doors");
{
  const PF = R("src/s2/js/pages/profile.js"), HQ = R("src/s2/js/pages/hq.js"), MK = R("src/s2/js/market.js");
  const sent = [], ctx = { Promise, sent };
  ctx.S2 = { has: () => true, locked: () => "locked", market: { MIN: 750000, bidGames: () => "3 games", boardAdd: (club, pid, o) => { sent.push({ club, pid, o }); return { ok: true }; }, poolPlayer: (pid) => (pid === "drafted" ? { open: 2250000 } : pid === "plain" ? { open: 750000 } : null) } };
  ctx.acting = () => "BOS"; ctx.mkSaid = () => {};
  vm.createContext(ctx);
  vm.runInContext(fn(PF, "  function boardDoor(p, repaint) {") + "\nthis.f = boardDoor;", ctx, { filename: "profile.js (boardDoor)" });
  ["drafted", "plain", "waived"].forEach((id) => ctx.f({ id, tag: id }, () => {}));
  A("the profile's Add to bid board seeds the player's own opening price ($2.25M for a drafted player, $750K for another)",
    sent.length === 3 && sent[0].club === "BOS" && sent[0].o.ceiling === 2250000 && sent[1].o.ceiling === 750000, JSON.stringify(sent));
  A("...and no ceiling for a player the pool does not show (on waivers), which boardAdd sends as null",
    sent[2].o.ceiling === undefined && MK.includes("ceiling: o.ceiling == null ? null : o.ceiling"));
  A("Team HQ's add does the same", HQ.includes("K.boardAdd(code, pid, { ceiling: (K.poolPlayer(pid) || {}).open })"));
  const doors = ["src/s2/js/market.js", "src/s2/js/pages/profile.js", "src/s2/js/pages/hq.js", "src/s2/js/pages/camp.js", "src/s2/js/pages/bidding.js"].map(R).join("\n");
  A("no door seeds the $750K first bid as a ceiling any more", !/boardAdd\([^)]*ceiling:[^)]*K\.MIN/.test(doors) && !/ceiling: K\.MIN\b/.test(doors));

  const board = [{ pid: "a", state: "pool", eligible: true, ceiling: 750000, open: 2250000 }, { pid: "b", state: "pool", eligible: true, ceiling: null, open: 1000000 }, { pid: "c", state: "pool", eligible: true, ceiling: 1500000, open: 750000 }];
  const hc = { S2: { market: { MIN: 750000, clubState: () => ({ freeSpots: 3, freeRoom: 10e6 }), board: () => board } } };
  vm.createContext(hc);
  vm.runInContext(fn(HQ, "  function plannerOf(code) {") + "\nthis.f = plannerOf;", hc, { filename: "hq.js (plannerOf)" });
  A("Team HQ plans a ceiling under the player's price at the price, never at the ceiling", hc.f("BOS").total === 2250000 + 1000000 + 1500000, hc.f("BOS").total);
  hc.S2.market.clubState = () => ({ freeSpots: 3, freeRoom: 2e6 });
  A("...so a $2.25M player with a $750K ceiling does not fit $2M of room", hc.f("BOS").wait.map((x) => x.pid).join() === "a,c" && hc.f("BOS").take.map((x) => x.pid).join() === "b");
  A("the + button takes a ceiling under the price straight to it, and says so",
    HQ.includes("to = a.dataset.v === \"up\" ? (c == null || c < lo ? lo : c + K.STEP)") && HQ.includes("money(c == null || c < lo ? lo : c + S2.market.STEP)"));
}

console.log("# 3. copy and the changelog");
{
  const CP = R("src/s2/js/pages/camp.js");
  const i = CP.indexOf("A player drafted this season opens at the salary they carried when they left their club. A club holding the top bid");
  A("the camp page's drafted-player sentence stands on its own, with no semicolon before it", i > 0 && CP.slice(i - 7, i) === ') + ". ' && !CP.includes("; a player drafted"), CP.slice(i - 12, i));
  const ctx = { console }; ctx.CG = {}; vm.createContext(ctx);
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  const e = ctx.CG.CONTENT.rulebook.changelog.find((c) => c.version === VERSION) || {};
  A("the changelog records " + VERSION + " with the date it reached members", e.dateIso === "2026-12-22" && /ceiling/i.test(e.summary || "") && (e.items || []).length >= 2, JSON.stringify(e).slice(0, 200));
  A("...in plain words with no dash and no semicolon", !DASHES.test(JSON.stringify(e)) && !/;/.test(JSON.stringify(e)));
}

console.log("\n" + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
