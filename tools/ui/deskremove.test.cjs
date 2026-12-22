const S2_BASE = process.env.S2_BASE || (() => { throw new Error("S2_BASE unset: run through tools/ui/run.cjs") })();
/* v5.67 (built as v5.66; commissioner, 2026-12-16: "Add the ability for commissioners to remove players from the club in the people page of
   the staff desk."). node tools/ui/run.cjs deskremove.
   On the Staff Desk People tab, Rostered for a commissioner ends each row in Remove (office_remove_player: the player goes to
   the training camp pool, Rule S2.5); a seat holder's row names the seat instead (Rule 2.6). The removed player's row stays
   where it was, says where they went and carries Undo (office_undo_removal) while the page is open. A staffer sees the
   People list as before. The page is the real site on the harness's live mode (tools/ui/desklive.cjs); the two doors are
   answered here, and the league read leaves out a removed player's spot as the database would. Nothing here writes to the
   league. */
const mock = require(process.env.S2_MOCK);
const { chromium } = require(mock.PW);
const live = require("./desklive.cjs");
const path = require("path");
let fails = 0;
const A = (name, cond, more) => { console.log((cond ? "PASS " : "FAIL ") + name + (cond || more == null ? "" : "  (" + (typeof more === "string" ? more : JSON.stringify(more)).slice(0, 600) + ")")); if (!cond) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOTS = process.env.DESKREMOVE_SHOTS || "";   /* a folder for screenshots, when a reviewer asks for them */
const RID = "00000000-0000-4000-8000-00000000e001";

/* the world: the club's roster as the league read gives it (one club's Season 1 roster, copied into the season being
   played), its second player made the club's GM, the players the door removed (their spots left out of every read after),
   a refusal a check asks for, and the calls each door took */
function world() {
  const spots = live.league({}).rosters.spots;
  const W = { club: spots[0].team, seat: spots[1].profile_id, gone: {}, refuse: null, refuseUndo: null, slow: 150 };
  const tweak = (b) => {
    if (b.rosters && Array.isArray(b.rosters.spots)) b.rosters.spots = b.rosters.spots.filter((x) => !W.gone[x.profile_id]);
    if (Array.isArray(b.teams)) b.teams.forEach((t) => { if (t.code === W.club) t.gm_profile_id = W.seat; });
    return b;
  };
  return {
    W,
    rpcs: {
      s2_league: (a) => mock.ok(tweak(live.league(a || {}))),
      market_calendar: () => mock.ok({ market: true, draft_done: true, moves_locked: false, deadline: new Date(Date.now() + 20 * 86400e3).toISOString(), game_nights: [], bid_nights: [] }),
      market_pool: () => mock.ok([])
    },
    writes: {
      office_remove_player: async (a) => {
        await wait(W.slow);
        if (W.refuse) return mock.fail(W.refuse[0], W.refuse[1]);
        const sp = spots.find((x) => x.profile_id === a.p_profile);
        if (!sp || W.gone[a.p_profile]) return mock.fail("23514", "This player is not on a roster.");
        W.gone[a.p_profile] = true;
        return mock.ok({ ok: true, removal_id: RID, spot_id: sp.id, team_id: a.p_team, profile_id: a.p_profile, position: sp.position, salary: sp.salary, jersey: sp.jersey_number, group: "F", short: 0, draw: false });
      },
      office_undo_removal: async (a) => {
        await wait(W.slow);
        if (W.refuseUndo) return mock.fail(W.refuseUndo[0], W.refuseUndo[1]);
        const pid = Object.keys(W.gone)[0], sp = spots.find((x) => x.profile_id === pid);
        if (a.p_removal !== RID || !sp) return mock.fail("23514", "There is no such removal.");
        delete W.gone[pid];
        return mock.ok({ ok: true, spot_id: sp.id, team_id: null, profile_id: pid, position: sp.position, salary: sp.salary, jersey: 11, stint: "reopened", drawn: null });
      }
    }
  };
}

(async () => {
  const b = await chromium.launch();
  const top = (p) => p.locator("section.sheet.open").last();
  const errs = [];
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: false }); };
  const rowsOf = (L) => L.p.evaluate(() => {
    const T = (el, s) => ((el.querySelector(s) || {}).textContent || "").replace(/\s+/g, " ").trim();
    return [...document.querySelectorAll("#dkPList .dk-rostrow")].map((r) => { const bt = r.querySelector(".dk-cact button");
      return { pid: r.dataset.pid, gone: r.classList.contains("dk-rgone"), name: T(r, "[data-person]"), href: r.querySelector("[data-person]") ? r.querySelector("[data-person]").getAttribute("href") : null,
        sub: T(r, ".sub"), club: T(r, ".dk-pclub"), seat: T(r, ".dk-rseat"), btn: bt ? { act: bt.dataset.act || null, text: bt.textContent.trim(), label: bt.getAttribute("aria-label"), busy: bt.getAttribute("aria-busy") } : null }; });
  });
  /* Rostered is the active roster, as desk.js's people("active") reads it: on a roster, in the pro squad, not a deleted account */
  const modelOf = (L) => L.p.evaluate(() => S2.M.players.filter((p) => p.rostered && p.squad === "pro" && !p.deleted).reduce((o, p) => { const t = S2.M.team(p.club); o[p.id] = { tag: p.tag, club: p.club, name: t.name, full: t.full, id: t.id, seat: p.seat }; return o; }, {}));
  const focusOf = (L) => L.p.evaluate(() => { const a = document.activeElement, r = a && a.closest ? a.closest("[data-row]") : null; return { tag: a ? a.tagName : null, act: a && a.dataset ? a.dataset.act || null : null, pid: r ? r.dataset.row : null, id: a ? a.id || null : null }; });
  const toastOf = (L) => L.p.evaluate(() => [...document.querySelectorAll(".toast, [role=status], [role=alert]")].map((x) => x.textContent).join(" | "));
  const chip = (L) => L.p.evaluate(() => ((document.querySelector('[data-pf="active"]') || {}).textContent || "").replace(/\s+/g, " ").trim());
  const sel = (pid) => '#dkPList .dk-rostrow[data-pid="' + pid + '"]';
  /* on the live site S2.write reads the named sections again before it answers (js/live.js settle: the rosters, stints and
     sign-ups for these two doors), so the desk's repaint after a removal already has the player off the roster. The
     harness's write mock answers without that read (tools/ui/mock/index.cjs: "the write mock resolves without a re-read"),
     so here the market's two doors are given the same read before their answer reaches the desk */
  const settleLike = (L) => L.p.evaluate(() => { ["remove", "undoRemoval"].forEach((k) => { const f = S2.market[k];
    S2.market[k] = function () { return f.apply(this, arguments).then((r) => (r && r.ok ? S2.reread(["rosters", "tenures", "signups"]).then(() => r) : r)); }; }); });

  console.log("## a commissioner: each Rostered row ends in Remove; a seat holder's names the seat");
  let X = world();
  let L = await live.open(b, S2_BASE, { persona: "commissioner", hash: "#/desk?tab=people&filter=active", rpcs: X.rpcs, writes: X.writes });
  await settleLike(L);
  await L.p.waitForSelector("#dkPList .dk-rostrow", { timeout: 8000 }).catch(() => {});
  let M = await modelOf(L), rows = await rowsOf(L);
  const roster = Object.keys(M);
  A("the league on screen has a roster of three players or more, one of them the club's GM", roster.length >= 3 && M[X.W.seat] && M[X.W.seat].seat === "GM", [roster.length, M[X.W.seat]]);
  A("one row per rostered player, each the commissioner's row", rows.length === roster.length && rows.every((r) => !!M[r.pid] && !r.gone), [rows.length, roster.length]);
  A("each row: the member's name, linked to their record", rows.every((r) => r.name === M[r.pid].tag && r.href === "#/desk/person/" + r.pid), rows.map((r) => [r.name, r.href]));
  A("every row but a seat holder's ends in Remove, named for the player and the club", rows.filter((r) => !M[r.pid].seat).every((r) => r.btn && r.btn.act === "person-remove" && r.btn.text === "Remove" && r.btn.label === "Remove " + M[r.pid].tag + " from the " + M[r.pid].full),
    rows.map((r) => r.btn));
  const seatRow = rows.find((r) => r.pid === X.W.seat);
  A("the GM's row has no Remove: it names the seat, as its sub line does", !!seatRow && !seatRow.btn && seatRow.seat === "GM seat" && / · GM$/.test(seatRow.sub), seatRow);
  let st = await L.p.evaluate(() => ({ head: [...document.querySelectorAll("#dkPList .dk-phead > span")].map((x) => x.textContent.trim()), count: ((document.getElementById("dkPCount") || {}).textContent || "").replace(/\s+/g, " ") }));
  A("the headings: Member, Club, Pos, OVR, GP, and a blank one over the buttons", JSON.stringify(st.head) === JSON.stringify(["", "Member", "Club", "Pos", "OVR", "GP", ""]), st.head);
  A("the caption says what Remove does and that a seat holder leaves the seat first", /Remove takes a player off their club's roster: they go to the training camp pool \(Rule S2\.5\)/.test(st.count) && /leaves the seat in the club editor first \(Rule 2\.6\)\./.test(st.count), st.count);
  await shot(L.p, "remove-rostered-1280");

  console.log("## Remove: the sheet says what happens; Cancel calls nothing and gives focus back");
  const order = rows.map((r) => r.pid), target = rows.find((r) => !M[r.pid].seat), T0 = M[target.pid];
  const chip0 = await chip(L);
  await L.p.click(sel(target.pid) + ' [data-act="person-remove"]');
  await L.p.waitForSelector("section.sheet.open [data-cf=ok]", { timeout: 5000 });
  const sh = await L.p.evaluate(() => { const s = [...document.querySelectorAll("section.sheet.open")].pop(), ok = s.querySelector('[data-cf="ok"]');
    return { title: (s.querySelector("h2, .sheet-title, [id$='-title']") || {}).textContent || s.getAttribute("aria-label") || "", ok: ok.textContent, danger: ok.classList.contains("danger"), text: s.textContent.replace(/\s+/g, " ") }; });
  A("the sheet is titled for the player and the club, and its button, a danger one, names the club", sh.title === "Remove " + T0.tag + " from the " + T0.name + "?" && sh.ok === "Remove from the " + T0.name && sh.danger, sh);
  A("it says where the player goes, what becomes of the contract, the record and the lineups, who is told, and Undo",
    sh.text.includes("comes off the " + T0.full + " roster now and goes to the training camp pool (Rule S2.5).") && /ends and leaves the club's cap\. Their games and statistics stay on their record\./.test(sh.text)
    && /lineup the club has filed for a game not yet played/.test(sh.text) && /The club and the player are told/.test(sh.text) && /Undo on their row puts them back on the same contract while this page is open/.test(sh.text), sh.text.slice(0, 700));
  if (SHOTS) { await wait(450); await shot(L.p, "remove-sheet-1280"); }   /* once the sheet has finished coming in */
  await top(L.p).locator("button[data-cf=no]").click(); await wait(400);
  st = await focusOf(L);
  A("Cancel calls no door and gives focus back to that row's Remove", !(await L.calls()).some((c) => c.rpc === "office_remove_player") && st.act === "person-remove" && st.pid === target.pid, st);

  console.log("## Remove confirmed: the door once; the row stays where it was, says where the player went, and carries Undo");
  await L.p.click(sel(target.pid) + ' [data-act="person-remove"]');
  await L.p.waitForSelector("section.sheet.open [data-cf=ok]", { timeout: 5000 });
  await top(L.p).locator("button[data-cf=ok]").click();
  await L.p.waitForFunction((s) => !!document.querySelector(s + ".dk-rgone") && !document.querySelector("section.sheet.open"), sel(target.pid), { timeout: 8000 }).catch(() => {});
  await wait(400);   /* the sheet's own close runs a moment after it shuts */
  let calls = (await L.calls()).filter((c) => c.rpc === "office_remove_player");
  A("office_remove_player is called once, with the player and the club's id", calls.length === 1 && calls[0].args.p_profile === target.pid && calls[0].args.p_team === T0.id, calls);
  rows = await rowsOf(L);
  let r1 = rows.find((r) => r.pid === target.pid);
  A("the row stays in its place and says where the player went, with no club now", !!r1 && r1.gone && r1.sub === "Removed from the " + T0.full + " · In the training camp pool" && /None$/.test(r1.club)
    && JSON.stringify(rows.map((r) => r.pid)) === JSON.stringify(order), [r1, rows.map((r) => r.pid)]);
  A("...and carries Undo, named for the player and the club", !!r1 && r1.btn && r1.btn.act === "person-undo" && r1.btn.text === "Undo" && r1.btn.label === "Undo the removal of " + T0.tag + " from the " + T0.full, r1 && r1.btn);
  st = await focusOf(L);
  A("focus lands on that row's Undo", st.act === "person-undo" && st.pid === target.pid, st);
  A("the toast says the player is off the roster and in the training camp pool", (await toastOf(L)).indexOf(T0.tag + " is off the " + T0.full + " roster and in the training camp pool.") >= 0, await toastOf(L));
  const chip1 = await chip(L);
  A("the Rostered chip counts one fewer", chip0.replace(/\D/g, "") !== "" && Number(chip1.replace(/\D/g, "")) === Number(chip0.replace(/\D/g, "")) - 1, [chip0, chip1]);
  A("the caption counts the player removed while the page has been open", /, and one player removed while this page has been open\./.test(await L.p.$eval("#dkPCount", (e) => e.textContent)), null);
  await shot(L.p, "remove-removed-1280");

  console.log("## a live-data repaint (the pulse's quiet repaint) keeps the removed row, its Undo and the focus");
  st = await L.p.evaluate(() => new Promise((done) => {
    const dk = document.getElementById("dk");
    S2.quietRepaint();
    setTimeout(() => { const a = document.activeElement, r = a && a.closest ? a.closest("[data-row]") : null;
      done({ drawn: !!dk && !dk.isConnected, act: a && a.dataset ? a.dataset.act || null : null, pid: r ? r.dataset.row : null, gone: !!r && r.classList.contains("dk-rgone") }); }, 120);
  }));
  A("the page drawn again still shows the removed row, and focus is on its Undo", st.drawn && st.act === "person-undo" && st.pid === target.pid && st.gone, st);

  console.log("## Undo refused: the database's words, Undo kept for another try");
  X.W.refuseUndo = ["23514", "The " + T0.full + " roster is full (15 of 15), so " + T0.tag + " cannot go back on it. A player drawn or assigned since the removal may have taken the spot."];
  await L.p.click(sel(target.pid) + ' [data-act="person-undo"]');
  await wait(60);
  r1 = (await rowsOf(L)).find((r) => r.pid === target.pid);
  A("while the undo is out the button says Undoing… and is busy", !!r1 && r1.btn && r1.btn.text === "Undoing…" && r1.btn.busy === "true", r1 && r1.btn);
  await wait(800);
  calls = (await L.calls()).filter((c) => c.rpc === "office_undo_removal");
  A("office_undo_removal is called once, with the removal the door made", calls.length === 1 && calls[0].args.p_removal === RID, calls);
  r1 = (await rowsOf(L)).find((r) => r.pid === target.pid);
  st = await focusOf(L);
  A("the refusal is said in the database's words; the row keeps Undo, with focus on it", (await toastOf(L)).indexOf(X.W.refuseUndo[1]) >= 0 && !!r1 && r1.gone && r1.btn && r1.btn.act === "person-undo" && st.act === "person-undo" && st.pid === target.pid,
    [await toastOf(L), r1, st]);

  console.log("## Undo: the player is back on the roster on the same contract; focus on their Remove");
  X.W.refuseUndo = null;
  await L.p.click(sel(target.pid) + ' [data-act="person-undo"]');
  await L.p.waitForFunction((s) => !!document.querySelector(s) && !document.querySelector(s + ".dk-rgone"), sel(target.pid), { timeout: 8000 }).catch(() => {});
  await wait(200);
  calls = (await L.calls()).filter((c) => c.rpc === "office_undo_removal");
  r1 = (await rowsOf(L)).find((r) => r.pid === target.pid);
  st = await focusOf(L);
  A("the door is called a second time, and the row is the player's on the roster again, with Remove", calls.length === 2 && !!r1 && !r1.gone && r1.btn && r1.btn.act === "person-remove" && r1.name === T0.tag, [calls.length, r1]);
  A("the toast says so, with the contract and the jersey", (await toastOf(L)).indexOf(T0.tag + " is back on the " + T0.full + " roster on the same contract, wearing #11.") >= 0, await toastOf(L));
  A("focus lands on that row's Remove", st.act === "person-remove" && st.pid === target.pid, st);
  A("the chip counts as before, and the caption no longer counts a removal", (await chip(L)) === chip0 && !/removed while this page/.test(await L.p.$eval("#dkPCount", (e) => e.textContent)), [await chip(L), chip0]);

  console.log("## a refused removal stays in the sheet, in the database's words; nothing changes");
  const t2 = rows.filter((r) => !M[r.pid].seat && r.pid !== target.pid)[0];
  X.W.refuse = ["23514", M[t2.pid].tag + " is no longer on the " + M[t2.pid].full + " roster. Nothing was removed."];
  await L.p.click(sel(t2.pid) + ' [data-act="person-remove"]');
  await L.p.waitForSelector("section.sheet.open [data-cf=ok]", { timeout: 5000 });
  await top(L.p).locator("button[data-cf=ok]").click(); await wait(700);
  A("the refusal shows in the sheet, which stays open", (await top(L.p).locator("[data-lv-err]").textContent()) === X.W.refuse[1] && await top(L.p).isVisible(), await top(L.p).locator("[data-lv-err]").textContent());
  await top(L.p).locator("button[data-cf=no]").click(); await wait(400);
  r1 = (await rowsOf(L)).find((r) => r.pid === t2.pid);
  A("the player's row is unchanged, with Remove", !!r1 && !r1.gone && r1.btn && r1.btn.act === "person-remove", r1);
  X.W.refuse = null;
  errs.push(...L.errors);
  await L.close();

  console.log("## a staffer: the People list as before, no Remove, and no door");
  X = world();
  L = await live.open(b, S2_BASE, { persona: "staff", hash: "#/desk?tab=people&filter=active", rpcs: X.rpcs, writes: X.writes });
  await L.p.waitForSelector("#dkPList .dk-prow", { timeout: 8000 }).catch(() => {});
  st = await L.p.evaluate(() => ({ rost: document.querySelectorAll("#dkPList .dk-rostrow").length, rows: document.querySelectorAll("#dkPList a.dk-prow").length, btns: document.querySelectorAll('#dkPList [data-act="person-remove"]').length,
    count: ((document.getElementById("dkPCount") || {}).textContent || "") }));
  A("staff: the rostered players as People rows, with no Remove and no word of it", st.rost === 0 && st.rows >= 3 && st.btns === 0 && !/Remove takes/.test(st.count), st);
  /* the real path, a press the desk's own click handler sends to personRemove; the button is put in by hand, as a staffer's
     list draws none */
  await L.p.evaluate((pid) => { const x = document.createElement("button"); x.type = "button"; x.id = "dkProbeRemove"; x.textContent = "Remove"; x.setAttribute("data-act", "person-remove"); x.setAttribute("data-pid", pid); document.getElementById("dkPList").appendChild(x); }, X.W.seat === roster[0] ? roster[1] : roster[0]);
  await L.p.click("#dkProbeRemove"); await wait(500);
  A("staff: a press on a Remove, had one been drawn, opens no sheet and calls no door", !(await L.p.$("section.sheet.open")) && !(await L.calls()).some((c) => c.rpc === "office_remove_player"), null);
  errs.push(...L.errors);
  await L.close();

  console.log("## the phone: Remove stays in reach, nothing runs off the screen");
  X = world();
  L = await live.open(b, S2_BASE, { persona: "commissioner", hash: "#/desk?tab=people&filter=active", rpcs: X.rpcs, writes: X.writes, w: 375 });
  await L.p.waitForSelector("#dkPList .dk-rostrow", { timeout: 8000 }).catch(() => {});
  st = await L.p.evaluate(() => {
    const btn = document.querySelector('#dkPList [data-act="person-remove"]'), bb = btn ? btn.getBoundingClientRect() : null, r = btn ? btn.closest(".dk-rostrow") : null, sub = r ? r.querySelector(".sub") : null;
    return { btn: bb ? { w: Math.round(bb.width), h: Math.round(bb.height), right: Math.round(bb.right) } : null, sub: sub ? getComputedStyle(sub).display !== "none" && sub.getBoundingClientRect().width > 1 : false,
      head: getComputedStyle(document.querySelector("#dkPList .dk-phead")).display, over: document.scrollingElement.scrollWidth - innerWidth };
  });
  A("phone: Remove is a 44px target inside the screen", !!st.btn && st.btn.h >= 44 && st.btn.right <= 375, st.btn);
  A("phone: the sub line shows and the headings fold away", st.sub && st.head === "none", st);
  A("phone: nothing runs off the side of the screen", st.over <= 0, st.over);
  await shot(L.p, "remove-rostered-375");
  errs.push(...L.errors);
  await L.close();

  A("no page error or console error on any page", errs.length === 0, errs.slice(0, 6));
  await b.close();
  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
