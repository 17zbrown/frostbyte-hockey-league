/* v5.72 (2026-12-17; built as v5.71, a parallel release shipped v5.71 first): the Staff Desk's Availability page, and a staff alert when a club requests a training camp player and
   when the player accepts.
   Commissioner, 2026-12-17: "In the staff desk, I would like staff to have the ability to see a read-only version of every
   teams' availability submissions. I would also like this page to hold info on TCs that are being used. If a team requests
   a TC or a TC has been used for that week, I want it to be shown here. Separate teams via a dropdown, and list the TCs for
   each team below the main availability graphs separated by day so it is easier to see why the TC took a spot from if that
   was the case. Also send staff alerts in the staff notifications channel when a team requests a TC and when the TC
   accepts the request."
   The page is drawn and driven in a real browser by tools/ui/deskavail.test.cjs (node tools/ui/run.cjs deskavail): the
   pickers, the grid's answers and Can ice a lineup count, the requests by night and whose spot an accepted one took, the
   address, focus, a failed read and Try again, a member kept out, a phone. This file pins what that suite cannot see:
   1. The wiring: the rail, the lede, the pane behind the desk's staff gate, the forwarders, the script's place.
   2. One definition: the answers are read by the lineup layer and drawn by Team HQ's own grid, the page writes nothing,
      and it asks only for columns the database lets a reader see.
   3. The database record (sql/2026-12-17-tc-request-staff-alerts-v572.sql): the function, the trigger, the one staff door,
      the words of both alerts, the link the page opens, the grants, the rolled-back rehearsal and the apply.
   4. Rules 5.1 and S2.5 in the rendered book and the Season 2 site's copy, and the changelog entry, found by its version. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

const desk = R("src/s2/js/pages/desk.js"), av = R("src/s2/js/pages/deskav.js"), hq = R("src/s2/js/pages/hq.js"), lu = R("src/s2/js/pages/lineups.js");
const avCode = av.replace(/\/\*[\s\S]*?\*\//g, "");   /* v5.85: the page without its comments, for the checks on its reads and writes (a comment may quote a call) */
const trade = R("src/s2/js/trade.js"), demo = R("src/s2/demo.html"), dcss = R("src/s2/css/desk.css"), hcss = R("src/s2/css/hq.css");

console.log("1. The wiring");
A("the rail lists Availability right after Games", desk.includes('var PANES = [["today", "Today"], ["cases", "Cases"], ["games", "Games"], ["availability", "Availability"], ["applications", "Applications"],'));
/* v5.78: the lede names the week's lineups too (Rule 5.3; tools/desk-lineups-v578.test.cjs), the same exact match */
A("...its lede names the page's work and its rules", desk.includes('availability: function () { return "Every club\'s week, read-only: its availability, the lineups it filed and the training camp requests its management made, by night (Rules 5.1, 5.3 and S2.5)."; },'));
A("...and the pane is one of the desk's panes, so paint opens it only through lvGate (the database's staff or commissioner, both reading the ban)",
  desk.includes("availability: paneAvail,") && desk.includes("lvGate(function () { return PANE_FN[v.pane](r); })") && desk.includes('if (!may("desk")) return stateBox("lock", "The Staff Desk is for league staff"'));
A("desk.js forwards the pane, its night strip, its pickers and its Try again to js/pages/deskav.js",
  desk.includes("function paneAvail() { return S2._deskav.pane.apply(this, arguments); }") && desk.includes('if (st.view === "availability") S2._deskav.mount();')
  && desk.includes('case "av-retry": S2._deskav.retry(); break;') && desk.includes("function onChange(e) { lvChange(e); S2._deskav.change(e); }"));
A("deskav.js exports exactly those four", av.includes("S2._deskav = { pane: pane, mount: mount, change: change, retry: retry };"));
const scripts = (demo.match(/<template id="s2-scripts">[\s\S]*?<\/template>/) || [""])[0].match(/src="[^"]+"/g) || [];
const at = (f) => scripts.indexOf('src="' + f + '"');
A("the Season 2 bundle loads deskav.js once, after desk.js, Team HQ and the lineup layer, right after pickups.js (gamedesk.js and pickups.js stay side by side)",
  count(demo, 'src="js/pages/deskav.js"') === 1 && at("js/pages/deskav.js") === at("js/pages/pickups.js") + 1 && at("js/pages/pickups.js") === at("js/pages/gamedesk.js") + 1
  && ["js/pages/desk.js", "js/pages/hq.js", "js/pages/lineups.js", "js/trade.js"].every((f) => at(f) >= 0 && at(f) < at("js/pages/deskav.js")), scripts.join(" "));
A("deskav.js is a strict IIFE like every bundled file, with no top-level strict mode of its own", /^\/\*[\s\S]*?\*\/\n\(function \(\) \{\n  "use strict";/.test(av) && av.trim().endsWith("})();"));
A("the address carries the club, week and night, and a staff alert's link opens a game's night (q.g)",
  av.includes('"#/desk?tab=availability&club=" + AV.code') && av.includes("var g = q.g ? M.game(q.g) : null, code = String(q.club || \"\").toUpperCase();"));
A("the pickers and the night strip redraw in place and keep the URL with replaceState (never the router)",
  count(av, "history.replaceState(history.state, \"\", address())") === 2 && !/S2\.route\(|CG\.router\(|location\.hash\s*=/.test(av) && av.includes("S2.keepFocus(function () { host.innerHTML = bodyHtml(here()); }, root);"));
A("the night strip is Team HQ's segmented control, bound once", av.includes("HQ.nightSeg(x.nights, x.n, \"dkAvailNight\")") && av.includes("if (!seg || seg.dataset.bound) return;") && av.includes("S2.segmented(seg, function (v) {"));
A("a camp request's change re-reads the week on screen (the market pulse)", av.includes('S2.live.on("market", function () {') && av.includes('if (DESK.st.view !== "availability" || !$("#dkAvailBody")) return;'));

console.log("\n2. One definition, read-only, readable columns");
A("every answer is read by the lineup layer (avGame) and every filed six by its slotsOf, exported for this page",
  lu.includes("avGame: avGame, slotsOf: slotsOf,") && av.includes("LU.avGame(R.av[p.id], g)") && av.includes("LU.slotsOf(row)"));
/* v5.80: the foot's total is the dress list too (the list canIce counts), so Team HQ passes no "of" list any more.
   v5.84 (edit 17 to Rule S2.5, approved 2026-12-17): the dress list leaves out a player suspended now, as canIce does with no list.
   v5.84 (adversarial review, 2026-12-17): a player suspended now is drawn in a group of their own, so the rows under Active
   roster are the players the foot counts */
A("the grid is Team HQ's own (gridFor), and Team HQ draws its grid through the same function: the active roster it counts, a suspended player apart, the camp squad",
  hq.includes("function gridFor(o) {") && hq.includes("var able = rv.pro.filter(function (p) { return !p.suspended; }), out = rv.pro.filter(function (p) { return p.suspended; });")
  && hq.includes('return gridFor({ code: code, n: n, groups: [["Active roster", able], ["Suspended, cannot dress (Rule 7.2)", out], ["Training camp", rv.tc]], dress: function () { return able; } });')
  && /S2\._hq = \{[\s\S]*gridFor: gridFor[\s\S]*\}/.test(hq) && /canIce: canIce/.test(hq) && av.includes("return HQ.gridFor({"));
A("Can ice a lineup counts as Team HQ counts it, over the players the caller dresses", hq.includes("function canIce(code, g, av, list) {"));
/* v5.80: the spot line names no answer word and no position group since the commissioner's 2026-12-17 rulings ("there is no
   position lock"; "A team MUST play a roster player over a training camp player regardless of position as long as they are
   available"): it names the rostered players who said Available and were not dressed (tools/desk-tc-rulings-v580.test.cjs) */
A("the words for the deadline and the nights are Team HQ's (dueOf, stamp, byNight), the answers' the grid's (gridFor)",
  av.includes("HQ.stamp(HQ.dueOf(x.w.games))") && av.includes("HQ.byNight(w.games)") && av.includes("HQ.gridFor({") && !/"No answer yet"|"Not available"/.test(av));
A("v5.80: no position group is named on the page, and the trade layer's v5.72 export for it is gone",
  !/unitWord|M\.UNIT|\.unit\b/.test(av) && !trade.includes("S2.trade.unitWord"));
/* v5.85: the one RPC the page calls is a read, the counts taken at each request (a STABLE function gated on league staff,
   sql/2026-12-17-tc-request-asked-count-v585.sql), through the same door */
A("the page writes nothing: no door, no insert, update, upsert or delete, and its one RPC the read of the counts taken at the requests (v5.85)",
  !/S2\.write\(|\.insert\(|\.update\(|\.upsert\(|\.delete\(/.test(avCode) && count(avCode, ".rpc(") === 1 && avCode.includes("c.rpc(\"market_pool_request_counts\", { p_requests: qids })"));
A("its reads go through the one read door (S2.rd), with offline words", avCode.includes("return S2.rd(q, { list: true, offline: ") && count(avCode, "rd(function (c) {") === 4);
const grant = (R("sql/2026-11-24-s2-pool-requests-v459.sql").match(/grant select \(([^)]+)\)\s+on public\.market_pool_requests/) || [, ""])[1].split(",").map((x) => x.trim());
const asked = (avCode.match(/from\("market_pool_requests"\)\.select\("([^"]+)"\)/) || [, ""])[1].split(",");   /* v5.85 (fourth review): the page's code, not a comment quoting it */
A("a camp request is read by the columns a signed-in reader may see (v4.59's column grant), never who pressed or the lobby-code stamp",
  asked.length === 8 && asked.every((c) => grant.indexOf(c) >= 0) && !/requested_by|ended_by|code_dm_at/.test(av), asked.join() + " / " + grant.join());
A("the sheets and answers are read by the club, the week's games and the season's week key",
  avCode.includes('c.from("game_lineups").select("game_id,center,lw,rw,ld,rd,goalie,updated_at").eq("team_id", tid).in("game_id", ids)')
  && avCode.includes('c.from("availability").select("profile_id,nights").eq("season_id", sid).eq("week_key", wk).in("profile_id", pids)'));
A("reads are kept per member and a late answer for another member is dropped (v5.59)", av.includes("if (AV.who !== w) { AV.who = w; AV.reads = {}; }") && count(av, "if (R.p !== p || AV.who !== w0) return;") === 2);
A("fails loud: a failed read is said (Try again), a failed re-read keeps the week and says so, never drawn as empty",
  av.includes('data-act="av-retry">Try again</button>') && av.includes("Nothing here can be read as empty until it loads.") && av.includes("What is shown may be out of date.") && av.includes("console.error(\"Staff Desk availability: the week could not be read\", e);"));
/* v5.81: the names of the rostered players not dressed are escaped where the callout and the list draw them (m.p.tag:
   each entry of notDressed carries its player), and the position names Team HQ gives them too */
A("player names, positions and notes are escaped before they reach HTML", av.includes("esc(p.tag)") && count(av, "esc(m.p.tag)") === 2 && av.includes("esc(q.note)") && av.includes("esc(p.pos)") && av.includes("esc(n)"));
A("the pane's styles: the pickers side by side and stacked on a phone, the day groups; Team HQ's cell for a game off the club",
  dcss.includes(".dk-avail-pick { display: grid; grid-template-columns: repeat(2, minmax(0, 300px));") && /@media \(max-width: 560px\) \{ \.dk-avail-pick \{ grid-template-columns: 1fr; \} \}/.test(dcss)
  && dcss.includes(".dk-avail-day { margin-top: 20px; }") && hcss.includes(".hqx-a.off::before {"));
A("no class of the pane collides with the desk's avatar class (dk-av)", !/class="dk-av"|\.dk-av[ {]/.test(av) && !/\.dk-av[ {]/.test(dcss.slice(dcss.indexOf("/* v5.72"))));
A("the new code keeps the house rules: no dashes, its version on every comment it adds", !DASHES.test(av) && !DASHES.test(dcss.slice(dcss.indexOf("/* v5.72"))) && /v5\.72/.test(av) && count(desk, "v5.72") === 5);

console.log("\n3. The database record");
const SQLF = "sql/2026-12-17-tc-request-staff-alerts-v572.sql", sql = R(SQLF), reh = R("sql/2026-12-17-tc-request-staff-alerts-v572.rehearsal.sql");
const body = sql.slice(sql.indexOf("create or replace function public.market_pool_request_staff_alert()"), sql.indexOf("end $$;") + 7);
A("one trigger function, SECURITY DEFINER with an empty search_path, granted to nobody",
  body.length > 200 && /returns trigger\s+language plpgsql\s+security definer\s+set search_path to ''/.test(body) && sql.includes("revoke all on function public.market_pool_request_staff_alert() from public, anon, authenticated;"));
A("its trigger fires after a request is made or its status changes, for each row",
  sql.includes("create or replace trigger market_pool_requests_staff_alert\n  after insert or update of status on public.market_pool_requests\n  for each row execute function public.market_pool_request_staff_alert();"));
A("exactly two events post: a new pending request, and pending to accepted",
  body.includes("if new.status <> 'pending' then return null; end if;") && body.includes("elsif not (old.status = 'pending' and new.status = 'accepted') then"));
A("both post through the one staff door (notify_staff_ch), with no ping, and never read who pressed or post any other way",
  count(body, "perform public.notify_staff_ch('casework',") === 2 && count(body, "v_link, false);") === 2 && !/requested_by|ended_by|net\.http_post|discord_dms|discord_http_post/.test(body));
A("the words: the club, the player, the game and the night's lock; then the acceptance",
  body.includes("'**Training camp request**: the ' || v_club || ' asked ' || v_tag || ' to play ' || v_words || '. The player answers on the site before the night''s lineup lock at '")
  && body.includes("'**Training camp request accepted**: ' || v_tag || ' will play for the ' || v_club || ' ' || v_words || ' (Rule S2.5). ' || v_link")
  && body.includes("public._market_pool_game_words(new.game_id, new.team_id)") && body.includes("public.night_lock_at(new.game_id)"));
A("the link opens this page on that club and game, the address deskav.js reads", body.includes("'https://chelgamingleague.com/#/desk?tab=availability&club=' || v_code || '&g=' || new.game_id::text"));
A("fail loud: a request it cannot name raises (the write fails with the reason, never an empty post)",
  body.includes("if v_code is null or v_club is null or v_words is null or v_lock is null then") && body.includes("raise exception 'The staff alert for training camp request % could not name its club, game or lineup lock', new.id;"));
A("the migration checks itself (do $chk$ with raises: definer, one overload, no PUBLIC or API grant, the door, one trigger)",
  sql.includes("do $chk$") && count(sql, "raise exception 'v5.71 check:") === 6 && !/exception\s+when/i.test(sql));
A("the rehearsal is recorded: rolled back by an uncaught raise, its results, and nothing stuck",
  sql.includes("REHEARSAL OK: T1 one post to the staff webhook, flags 4") && sql.includes("Nothing stuck: afterward the function and the trigger did not exist")
  && /raise exception 'REHEARSAL OK/.test(reh) && !/exception\s+when/i.test(reh));
A("the apply is recorded: the migration's name and a clean grant audit, and why the body says v5.71", /Applied as migration v571_tc_request_staff_alerts/.test(sql) && /grant audit[^\n]*zero rows/i.test(sql)
  && sql.includes("-- Numbering: built as v5.68 and rehearsed under that number, renumbered v5.71 before the apply, and shipped as v5.72"));
A("the record keeps the house rules: no dashes", !DASHES.test(sql) && !DASHES.test(reh));

console.log("\n4. The rulebook and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const secOf = (sid) => ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections).find((x) => x.id === sid) || { paragraphs: [] };
const R51 = "League staff may view every club's stated availability, read-only, on the Staff Desk.";
const RS25 = "League staff are notified in the staff notifications channel (Rule S2.8) when a club requests a pool player and when the player accepts the request, and may view each club's requests for a week on the Staff Desk, night by night, together with the club's availability (Rule 5.1).";
const p51 = secOf("5.1").paragraphs, pS25 = secOf("S2.5").paragraphs;
A("Rule 5.1 (rendered, basic format): league staff may view every club's availability, read-only, on the Staff Desk, said where the book says who sees it",
  p51.length === 4 && count(p51[2], R51) === 1 && p51[2].indexOf(R51) === p51[2].indexOf("the tools flag the player rather than refusing them.") + "the tools flag the player rather than refusing them. ".length);
A("Rule S2.5: staff are alerted when a club requests a pool player and when the player accepts, and may view each club's requests, right after who may see a request",
  pS25.length === 3 && count(pS25[2], RS25) === 1 && pS25[2].indexOf(RS25) === pS25[2].indexOf("from the lock it is visible to everyone.") + "from the lock it is visible to everyone. ".length);
A("the changed sections keep the house rules: no dashes, neutral pronouns", ["5.1", "S2.5"].every((x) => { const t = secOf(x).paragraphs.join(" "); return !DASHES.test(t) && !/\b(he|his|him|she|her)\b/.test(t); }));
const S2RB = R("src/s2/js/rulebook.js");
A("the Season 2 site's copy of the book carries both sentences (src/s2/js/rulebook.js)", count(S2RB, R51) === 1 && count(S2RB, RS25) === 1);
const log = (rb.changelog || []).find((x) => x.version === "5.72"), logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
A("the changelog has a 5.72 entry dated 2026-12-17, its keys in the order the build reads", !!log && log.dateIso === "2026-12-17" && same(Object.keys(log), ["version", "dateIso", "summary", "items"]), JSON.stringify(log && Object.keys(log)));
A("...it says what changed: the Staff Desk's Availability page, read-only, the camp requests by night, whose spot, the staff alerts, Rules 5.1 and S2.5",
  /Staff Desk/.test(logT) && /Availability/.test(logT) && /read-only/.test(logT) && /grouped by night/.test(logT) && /whose spot/.test(logT) && /staff notifications channel/.test(logT) && /Rule 5\.1/.test(logT) && /Rule S2\.5/.test(logT), logT);
A("...and keeps the house rules: no dashes, no spaced hyphens", !!log && !DASHES.test(logT) && !/ - /.test(logT));

console.log("\n" + pass + "/" + (pass + fail) + " checks passed" + (fail ? "\n" + fail + " FAILED" : ""));
process.exit(fail ? 1 : 0);
