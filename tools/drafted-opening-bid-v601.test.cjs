/* v6.01 (2026-12-20 ruling, shipped 2026-12-22): a drafted player opens at Saturday bidding at the salary they carried.
   Commissioner, 2026-12-20 (verbatim): "If a player that was drafted clears waivers, he can be bid on during saturday
   biddings, but his starting bid must start at his current salary from the draft. They will also need their 3 games
   minimum to be eligible for the bidding". Asked about the cases it leaves open, the commissioner answered the same day:
   the salary the player carried when they cleared waivers opens the bidding (not the draft-round scale); games played for
   their own club before the waiver count toward the three (3), the one count for every pool player; and a drafted player
   whom the league office removes from a roster opens at their draft salary too, not at $750,000.
   1. Pins the database record (sql/2026-12-20-drafted-opening-bid-v601.sql): public._market_open_price, the one definition
      (the latest roster_spot_removals row of a player selected in the season's draft, else mk.bid_open), market_pool's
      open_price and its grants given back, the lot's own open_price (NOT NULL, readable by name) fixed by
      _market_open_night, market_bid charging it, the anchored patches, the lock last, and the rehearsal carried byte for
      byte with its results recorded.
   2. Runs market.js's lLot, bidding.js's priceText and hq.js's plannerOf as written, sliced, on stubs: the first bid is
      the lot's own opening price, a raise is one step, a lot with no opening price takes no bid, and a board with no
      ceiling plans at the player's own opening price.
   3. Pins the site's copy (bidding.js, camp.js, league.js, control.js) and the read of the new column.
   4. Pins Rule S2.6 in the rendered book (the three-game sentences the older tests pin kept; S2.6 is the one rule that
      states the opening bid), the old changelog entries left as written, the generated src/s2/js/rulebook.js, and the
      changelog entry, found by its version.
   Run: node tools/drafted-opening-bid-v601.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + more + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const fn = (src, head) => { const i = src.indexOf(head), j = src.indexOf("\n  }\n", i); if (i < 0 || j < 0 || src.indexOf(head, i + 1) >= 0) throw new Error("function not found once: " + head); return src.slice(i, j + 4); };
const line = (src, head) => { const i = src.indexOf(head), j = src.indexOf("\n", i); if (i < 0 || src.indexOf(head, i + 1) >= 0) throw new Error("line not found once: " + head); return src.slice(i, j + 1); };
const VERSION = "6.01";

console.log("# 1. the database record");
const SQL = R("sql/2026-12-20-drafted-opening-bid-v601.sql"), REH = R("sql/2026-12-20-drafted-opening-bid-v601.rehearsal.sql");
const RULING = "If a player that was drafted clears waivers, he can be bid on during saturday biddings, but his starting bid must start at his current salary from the draft. They will also need their 3 games minimum to be eligible for the bidding";
A("the record quotes the ruling word for word", SQL.replace(/\n-- /g, " ").includes(RULING));
{
  const i = SQL.indexOf("create or replace function public._market_open_price(p_season uuid, p_profile uuid)"), body = SQL.slice(i, SQL.indexOf("end $function$;", i));
  A("_market_open_price: a stable SECURITY DEFINER with an empty search_path", i > 0 && /returns bigint\s+language plpgsql\s+stable security definer\s+set search_path to ''/.test(body));
  A("...the season's opening bid read from season_rules mk.bid_open, and a missing one is an error, never a guess",
    body.includes("v_open := (public.season_rules(p_season)->'mk'->>'bid_open')::bigint;") && body.includes("if v_open is null then raise exception"));
  A("...only a player selected in that season's draft (draft_picks.player_id for the season's number)",
    body.includes("if exists (select 1 from public.draft_picks d join public.seasons s on s.number = d.season_number\n              where s.id = p_season and d.player_id = p_profile) then"));
  A("...takes the salary of their latest roster exit that season (roster_spot_removals: a waive's or a removal's row)",
    body.includes("select a.salary into v_sal from public.roster_spot_removals a\n     where a.season_id = p_season and a.profile_id = p_profile\n     order by a.removed_at desc limit 1;"));
  A("...and never opens below the minimum", body.includes("return greatest(v_open, coalesce(v_sal, v_open));"));
  A("...and no client may run it", SQL.includes("revoke all on function public._market_open_price(uuid, uuid) from public, anon, authenticated;") && !/grant execute on function public\._market_open_price/.test(SQL));
}
{
  const i = SQL.indexOf("drop function public.market_pool(uuid);\ncreate function public.market_pool(p_season uuid)"), body = SQL.slice(i, SQL.indexOf("end $function$;", i));
  A("market_pool is dropped and created with open_price as its last column (a RETURNS TABLE cannot gain one by replace)",
    i > 0 && body.includes("last_team_id uuid, available_next boolean, open_price bigint)") && body.includes("null::boolean,\n         public._market_open_price(p_season, pool.pid)\n"));
  A("...its eligibility untouched: three games of box scores at any club, not suspended",
    body.includes("coalesce(box.n, 0) >= v_bid_gp and not public.is_suspended(pool.pid),") && body.includes("v_bid_gp := (public.season_rules(p_season)->'mk'->>'bid_gp')::int;"));
  A("...and its grants given back exactly as they were (anon, authenticated, service_role)",
    SQL.includes("revoke all on function public.market_pool(uuid) from public, anon, authenticated;\ngrant execute on function public.market_pool(uuid) to anon, authenticated, service_role;"));
}
A("_market_open_night: two anchored replacements, each asserted once, the lot taking market_pool's open_price",
  SQL.includes("a1 text := $a$insert into public.market_lots (night_id, season_id, profile_id, position, ord, gp_at_open, state)$a$;")
  && SQL.includes("insert into public.market_lots (night_id, season_id, profile_id, position, ord, gp_at_open, state, open_price)$b$;")
  && SQL.includes("a2 text := $a$mp.gp, 'open'$a$;") && SQL.includes("b2 text := $b$mp.gp, 'open', mp.open_price$b$;")
  && count(SQL, "_market_open_night: insert anchor found % times") === 1 && count(SQL, "_market_open_night: select anchor found % times") === 1);
A("market_bid: one anchored replacement, the first bid the lot's own opening price, a raise still one step",
  SQL.includes("a text := $a$v_next := case when v_l.price is null then v_open else v_l.price + v_step end;$a$;")
  && SQL.includes("  v_next := case when v_l.price is null then v_l.open_price else v_l.price + v_step end;$b$;") && SQL.includes("market_bid: anchor found % times"));
{
  const ck = SQL.indexOf("\ndo $check$\n"), lk = SQL.indexOf("\ndo $locks$\n"), locks = SQL.slice(lk);
  A("the self-checks run before the one lock on market_lots, which comes last with a 500 ms lock_timeout",
    ck > 0 && lk > ck && SQL.replace(/(\n--[^\n]*)+\s*$/, "").trimEnd().endsWith("end $locks$;") && locks.includes("perform set_config('lock_timeout', '500ms', true);") && SQL.startsWith("-- v6.01") && SQL.includes("\nset local lock_timeout = '500ms';\n"));
  A("...market_lots.open_price: above zero, the Dec 19 lots given $750,000 (mk.bid_open), then NOT NULL",
    locks.includes("      alter table public.market_lots add column open_price bigint check (open_price > 0);\n      exit;\n    exception when lock_not_available then\n      if v_try >= 10 then raise exception")
    && locks.includes("perform pg_sleep(0.2);") && count(locks, "exception when") === 1
    && locks.includes("update public.market_lots l set open_price = (public.season_rules(l.season_id)->'mk'->>'bid_open')::bigint where l.open_price is null;")
    && locks.includes("alter table public.market_lots alter column open_price set not null;"));
  A("...and readable by name, as every public lot column (grant audit check 12), never by a table-wide grant",
    locks.includes("grant select (open_price) on public.market_lots to anon, authenticated;") && !/grant select on (table )?public\.market_lots/.test(SQL));
  A("...the checks cover the price, the night, one market_pool, its grants, the private helper and every pool row's price",
    SQL.includes("v6.01 check: market_bid does not charge") && SQL.includes("v6.01 check: _market_open_night does not fix") && SQL.includes("v6.01 check: market_pool is not one definition")
    && SQL.includes("v6.01 check: market_pool lost a grant") && SQL.includes("v6.01 check: _market_open_price is executable by a client") && SQL.includes("pool players have a wrong opening price"));
}
{
  const at = SQL.indexOf("set local lock_timeout = '500ms';"), rec = SQL.slice(at, SQL.indexOf("\nend $locks$;\n") + "\nend $locks$;\n".length);   /* the record's statements; its REHEARSAL notes follow them */
  const a = REH.indexOf("-- ==== record: sql/2026-12-20-drafted-opening-bid-v601.sql"), b = REH.indexOf("-- ==== end of record ====");
  A("the rehearsal carries the record byte for byte between its markers", a > 0 && b > a && REH.slice(REH.indexOf("\n", a) + 1, b) === rec);
  A("...opens with begin and ends with an uncaught raise (everything rolls back), never a catch-all around the record",
    REH.includes("\nbegin;\n") && /raise exception 'v601 rehearsal \(rolled back\): %'/.test(REH) && REH.trimEnd().endsWith("end $end$;") && !/exception when others then null/.test(REH));
  A("...and the record says what the rehearsal found", /REHEARSAL \(2026-12-2\d/.test(SQL) && SQL.includes("P6") && SQL.includes("price_moved"));
}

console.log("# 2. the site's price, run as written");
{
  const MK = R("src/s2/js/market.js");
  const LV = { mk: { bid_open: 750000, bid_step: 250000 }, bids: [] };
  const ctx = { LV, Date, Math, P: () => null, idOf: (c) => c, ivl: () => 0, ms: (x) => (x ? Date.parse(x) : null), codeOf: (x) => x, lOnBoard: () => null,
    mkOf: (k) => (LV.mk && LV.mk[k] != null ? +LV.mk[k] : null) };
  vm.createContext(ctx);
  vm.runInContext(fn(MK, "  function lLot(l, n, as, t) {") + "\nthis.f = lLot;", ctx, { filename: "market.js (lLot)" });
  const t = Date.parse("2027-01-10T02:10:00Z"), night = { state: "live", paused_at: null, new_until: "2027-01-10T03:00:00Z" };
  const lot = (o) => Object.assign({ id: "l1", profile_id: "p1", position: "C", gp_at_open: 3, state: "open", price: null, open_price: 750000, bids: 0, paused_remaining: null, ends_at: null }, o);
  const hi = ctx.f(lot({ open_price: 2250000 }), night, null, t), lo = ctx.f(lot({}), night, null, t);
  A("a drafted player's lot opens at its own price: next $2.25M, open $2.25M", hi.next === 2250000 && hi.open === 2250000, JSON.stringify([hi.next, hi.open]));
  A("...any other lot at $750,000", lo.next === 750000 && lo.open === 750000);
  const up = ctx.f(lot({ open_price: 2250000, state: "running", price: 2250000, bids: 1, ends_at: "2027-01-10T02:14:00Z" }), night, null, t);
  A("...and once bid on, the next bid is exactly one step more ($2.50M)", up.next === 2500000);
  const none = ctx.f(lot({ open_price: null }), night, null, t);
  A("...a lot read without an opening price takes no bid (never a $750,000 guess)", none.next === null && none.open === null);
  A("the lot read asks for open_price by name", MK.includes('rest("market_lots?select=id,night_id,profile_id,position,ord,gp_at_open,state,price,open_price,bids,'));
  A("...and the first bid no longer reads mk.bid_open", !fn(MK, "  function lLot(l, n, as, t) {").includes('mkOf("bid_open")'));
  A("a pool row and a board row carry the player's own opening price (market_pool.open_price)",
    fn(MK, "  function lEntry(r) {").includes("open: r.open_price > 0 ? +r.open_price : null,") && fn(MK, "  function lBoardView(x, i) {").includes("open: r && r.open_price > 0 ? +r.open_price : null };"));

  const BD = R("src/s2/js/pages/bidding.js"), bc = { money: (n) => "$" + (n / 1e6).toFixed(2) + "M", K: { MIN: 750000 } };
  vm.createContext(bc);
  vm.runInContext(line(BD, "  function priceText(l) {") + "\nthis.f = priceText;", bc, { filename: "bidding.js (priceText)" });
  A("the bid room's numeral for a lot not yet bid on is its own opening price", bc.f({ state: "open", price: null, open: 2250000 }) === "$2.25M" && bc.f({ state: "open", price: null, open: null }) === "–");

  const HQ = R("src/s2/js/pages/hq.js");
  const board = [{ pid: "a", state: "pool", eligible: true, ceiling: null, open: 2250000 }, { pid: "b", state: "pool", eligible: true, ceiling: null, open: 750000 }, { pid: "c", state: "pool", eligible: true, ceiling: 1500000, open: 750000 }];
  const hc = { S2: { market: { MIN: 750000, clubState: () => ({ freeSpots: 3, freeRoom: 10e6 }), board: () => board } } };
  vm.createContext(hc);
  vm.runInContext(fn(HQ, "  function plannerOf(code) {") + "\nthis.f = plannerOf;", hc, { filename: "hq.js (plannerOf)" });
  A("Team HQ plans a board row with no ceiling at the player's own opening price", hc.f("BOS").total === 2250000 + 750000 + 1500000, hc.f("BOS").total);
  A("...and a ceiling never steps below it", HQ.includes("var lo = x.open || S2.market.MIN;") && HQ.includes("(c == null || c <= lo ? \" disabled\" : \"\")")
    /* v6.07 moved these two on purpose: + takes a ceiling under the price straight to it, and an added player on waivers
       gets no ceiling (tools/board-ceiling-open-v607.test.cjs pins both) */
    && HQ.includes("lo = x.open || K.MIN, to = a.dataset.v === \"up\" ? (c == null || c < lo ? lo : c + K.STEP) : Math.max(lo, (c == null ? lo : c) - K.STEP);")
    && HQ.includes("K.boardAdd(code, pid, { ceiling: (K.poolPlayer(pid) || {}).open })"));
}

console.log("# 3. the site's copy");
{
  const CP = R("src/s2/js/pages/camp.js"), LG = R("src/s2/js/pages/league.js"), CT = R("src/s2/js/pages/control.js"), BD = R("src/s2/js/pages/bidding.js");
  A("the pool page says it and shows a drafted player's price beside the games", CP.includes(". A player drafted this season opens at the salary they carried when they left their club. A club holding the top bid")   /* v6.07: a sentence of its own, no semicolon (commissioner 12-22) */
    && CP.includes('var hi = x.open != null && K.MIN != null && x.open > K.MIN ? "opens at " + M.money(x.open) : "";'));
  A("the bid room's facts and ladder say it", BD.includes('["Drafted players", "A player drafted this season opens at the salary they carried when they left their club, not at the first bid above"],')
    && BD.includes("so there is no amount to type. A player drafted this season opens instead at the salary they carried when they left their club. A club that holds")
    && BD.includes('"bids open at " + money(K.MIN) + " and every raise is exactly " + money(K.STEP) + " more"'));
  A("the Season page says it twice", LG.includes('["First bid", "$750K, or a drafted player\'s salary"]') && LG.includes("Bids open at $750K, or at the salary a player drafted this season carried when they left their club, and rise by exactly $250K."));
  A("the Control Center says it", CT.includes('["First bid", "$750K, or a drafted player\'s carried salary"]'));
  const added = ["src/s2/js/market.js", "src/s2/js/pages/camp.js", "src/s2/js/pages/bidding.js", "src/s2/js/pages/league.js", "src/s2/js/pages/control.js", "src/s2/js/pages/hq.js"]
    .map(R).join("\n").split("\n").filter((l) => /drafted player|opening price|open_price|carried/.test(l));
  A("no dash in the new lines", added.length > 8 && !added.some((l) => DASHES.test(l)));
  A("no version label in member-facing copy", !/\(v6\.00\)/.test(CP + LG + CT + BD));
}

console.log("# 4. the rulebook and the changelog");
{
  const ctx = { console }; ctx.CG = {}; vm.createContext(ctx);
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  vm.runInContext(R("src/live/part5b_public2.js").match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/)[0], ctx);
  const rb = ctx.CG.CONTENT.rulebook, book = ctx.CG.rulebookForFormat(rb, "basic");
  const sec = (id) => book.chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((x) => x.id === id) || { paragraphs: [] };
  const s26 = sec("S2.6").paragraphs.join(" ");
  A("Rule S2.6 keeps the sentences the older tests pin", s26.includes("Only a pool player who has played at least three (3) games may be bid on.")
    && s26.includes("Any club may open the bidding on an eligible player at $750,000, and every bid after the opening bid raises the preceding bid by exactly $250,000."));
  A("...says how the three (3) are counted, games before the pool included, for a drafted player as for any other",
    s26.includes("The three (3) games are the regular-season games the player has played that season for any club, so the games a player played on a club's roster before joining the training camp pool count toward them, for a player selected in the draft as for any other."));
  A("...and opens a drafted player at the salary carried, by a cleared waiver or a removal",
    s26.includes("The opening bid on a player selected in the Season 2 draft is instead the salary the player carried when the player last left a club's roster, whether by a waiver that no club claimed (Rule S2.5) or by the league office's removal (Rule S2.4), where that salary is more than $750,000."));
  A("an old changelog entry keeps the words it shipped with (Saturday bidding's summary there is history, not a rule)",
    rb.changelog.some((c) => (c.items || []).some((i) => i.includes("Saturday bidding runs in the league database: $750,000 to open, raises of exactly $250,000"))));
  A("no dash in S2.6", !DASHES.test(s26));
  const gen = R("src/s2/js/rulebook.js");
  A("the Season 2 site's generated rulebook carries it (node tools/s2-rulebook-js-build.cjs)", gen.includes("The opening bid on a player selected in the Season 2 draft is instead the salary the player carried"));
  const e = rb.changelog.find((c) => c.version === VERSION) || {};
  A("the changelog records " + VERSION + " with the date it reached members", e.dateIso === "2026-12-22" && /drafted/i.test(e.summary || "") && (e.items || []).length >= 3);
  A("...in plain words with no dash", !DASHES.test(JSON.stringify(e)));
}

console.log("\n" + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
