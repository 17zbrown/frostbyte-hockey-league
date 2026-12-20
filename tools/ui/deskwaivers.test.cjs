const S2_BASE = process.env.S2_BASE || (() => { throw new Error("S2_BASE unset: run through tools/ui/run.cjs") })();
/* v5.97 (commissioner, 2026-12-19: "[A member] was accidentally placed on waivers, can you reverse that?", then "Build it").
   node tools/ui/run.cjs deskwaivers.
   On the Staff Desk People tab, Camp opens with the season's open waivers, above the training camp pool: who waived the
   player and when, the position, the salary and whose claim turn it is. A commissioner's row ends in Undo waiver
   (office_undo_waiver: the player goes back to the club that waived them on the same contract, Rule S2.5); a staffer sees
   the same rows with no button. The page is the real site on the harness's live mode (tools/ui/desklive.cjs), with the
   market answered here from the page's own league (members signed up and on no roster, waived by its own clubs). Nothing
   here writes to the league. The unit checks of the same code are tools/office-undo-waiver-v597.test.cjs. */
const mock = require(process.env.S2_MOCK);
const { chromium } = require(mock.PW);
const live = require("./desklive.cjs");
const path = require("path");
let fails = 0;
const A = (name, cond, more) => { console.log((cond ? "PASS " : "FAIL ") + name + (cond || more == null ? "" : "  (" + (typeof more === "string" ? more : JSON.stringify(more)).slice(0, 600) + ")")); if (!cond) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOTS = process.env.DESKWAIVERS_SHOTS || "";   /* a folder for screenshots, when a reviewer asks for them */
const WID = ["00000000-0000-4000-8000-00000000c001", "00000000-0000-4000-8000-00000000c002", "00000000-0000-4000-8000-00000000c003"];

/* the world: the season's waivers as market_waivers lists them (two open, one claimed), the pool market_pool answers, a
   refusal a check asks for, and the undos the door took */
function world() {
  const W = { wire: [], pool: [], refuse: null, took: [], slow: 150 };
  return {
    W,
    rpcs: {
      s2_league: (a) => mock.ok(live.league(a || {})),
      market_calendar: () => mock.ok({ market: true, draft_done: true, moves_locked: false, deadline: new Date(Date.now() + 20 * 86400e3).toISOString(), game_nights: [], bid_nights: [] }),
      market_pool: () => mock.ok(W.pool)
    },
    tables: { market_waivers: () => W.wire.map((w) => Object.assign({}, w)) },
    writes: {
      office_undo_waiver: async (a) => {
        await wait(W.slow);
        if (W.refuse) return mock.fail(W.refuse[0], W.refuse[1]);
        const w = W.wire.find((x) => x.id === a.p_waiver && x.status === "open");
        if (!w) return mock.fail("23514", "The waiver is closed, so it cannot be undone.");
        w.status = "void"; w.cleared_at = new Date().toISOString(); w.turn_ends_at = null;
        W.took.push(a);
        return mock.ok({ ok: true, spot_id: "00000000-0000-4000-8000-00000000f002", team_id: w.from_team_id, profile_id: w.profile_id, position: w.position, salary: w.salary, jersey: 6, stint: "reopened", drawn: null, waiver_id: w.id });
      }
    }
  };
}

/* two members waived by the league's first two clubs, the first with the second club on its claim turn and the earlier
   deadline, the second before its first turn; a third claimed (not open, so never listed); the next three in the pool */
async function fill(L, X) {
  const g = await L.p.evaluate(() => ({ sid: S2.M.control.season(S2.M.view.season).settings.id,
    teams: S2.M.teams.slice(0, 3).map((t) => ({ id: t.id, code: t.code, name: S2.M.team(t.code).name, full: S2.M.team(t.code).full })),
    free: S2.M.signups.filter((s) => s.player && !s.player.rostered && s.status !== "declined").slice(0, 6).map((s) => ({ pid: s.pid, pos: s.pos, tag: s.player.tag })) }));
  const now = Date.now(), iso = (ms) => new Date(ms).toISOString(), T = g.teams, F = g.free;
  const row = (i, o) => Object.assign({ id: WID[i], season_id: g.sid, profile_id: F[i].pid, status: "open", claimed_team_id: null, claimed_at: null, cleared_at: null, turn_minutes: 180, turn_log: [] }, o);
  X.W.wire = [
    row(1, { from_team_id: T[1].id, position: "G", salary: 750000, waived_at: iso(now - 60e3), expires_at: iso(now + 24 * 3600e3), turn_order: [T[0].id, T[2].id], turn_idx: 0, turn_ends_at: null }),
    row(0, { from_team_id: T[0].id, position: "RD", salary: 2500000, waived_at: iso(now - 3 * 3600e3), expires_at: iso(now + 9 * 3600e3), turn_order: [T[1].id, T[2].id], turn_idx: 1, turn_ends_at: iso(now + 2 * 3600e3) }),
    row(2, { from_team_id: T[2].id, position: "C", salary: 1000000, waived_at: iso(now - 30 * 3600e3), expires_at: iso(now - 6 * 3600e3), turn_order: [T[0].id], turn_idx: 1, turn_ends_at: null, status: "claimed", claimed_team_id: T[0].id, claimed_at: iso(now - 20 * 3600e3) })
  ];
  X.W.pool = F.slice(3).map((r, i) => ({ profile_id: r.pid, position: r.pos, pos_group: /^(LD|RD|D)$/.test(r.pos) ? "D" : r.pos === "G" ? "G" : "F", gp: i, needs: 6, eligible: false, suspended: false, source: "undrafted", last_team_id: null, available_next: null }));
  await L.p.evaluate(() => S2.market.reload());
  await L.p.waitForFunction(() => document.querySelectorAll("#dkPList .dk-wvrow").length === 2, null, { timeout: 8000 }).catch(() => {});
  return { T, F };
}

(async () => {
  const b = await chromium.launch();
  const top = (p) => p.locator("section.sheet.open").last();
  const errs = [];
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: false }); };
  const rowsOf = (L) => L.p.evaluate(() => {
    const T = (el, s) => ((el.querySelector(s) || {}).textContent || "").replace(/\s+/g, " ").trim();
    return [...document.querySelectorAll("#dkPList .dk-wvrow")].map((r) => { const bt = r.querySelector('[data-act="waiver-undo"]');
      return { wid: r.dataset.wid, pid: r.dataset.pid, name: T(r, "[data-person]"), href: r.querySelector("[data-person]") ? r.querySelector("[data-person]").getAttribute("href") : null, sub: T(r, ".sub"),
        btn: bt ? { text: bt.textContent.trim(), label: bt.getAttribute("aria-label"), wid: bt.dataset.wid } : null }; });
  });
  const focusOf = (L) => L.p.evaluate(() => { const a = document.activeElement, r = a && a.closest ? a.closest(".dk-wvrow, .dk-camprow") : null;
    return { tag: a ? a.tagName : null, act: a && a.dataset ? a.dataset.act || null : null, wid: r ? r.dataset.wid || null : null, pid: r ? r.dataset.pid || null : null, person: !!(a && a.hasAttribute && a.hasAttribute("data-person")) }; });
  const toastOf = (L) => L.p.evaluate(() => [...document.querySelectorAll(".toast, [role=status], [role=alert]")].map((x) => x.textContent).join(" | "));
  const sel = (wid) => '#dkPList .dk-wvrow[data-wid="' + wid + '"]';
  const et = (L, ms) => L.p.evaluate((x) => S2.M.etDateTime(x), ms);

  console.log("## a commissioner: the open waivers head Camp, each ending in Undo waiver");
  let X = world();
  let L = await live.open(b, S2_BASE, { persona: "commissioner", hash: "#/desk?tab=people&filter=camp", rpcs: X.rpcs, tables: X.tables, writes: X.writes });
  await L.p.waitForSelector("#dkPList", { timeout: 8000 }).catch(() => {});
  const { T, F } = await fill(L, X);
  A("the league on screen has three clubs and six members signed up and on no roster", T.length === 3 && F.length === 6, [T.length, F.length]);
  let rows = await rowsOf(L);
  A("two rows: the open waivers only, the earlier deadline first (the claimed waiver is not listed)", rows.length === 2 && rows[0].wid === WID[0] && rows[1].wid === WID[1], rows.map((r) => r.wid));
  A("each row: the member's name, linked to their record", rows[0].name === F[0].tag && rows[0].href === "#/desk/person/" + F[0].pid && rows[1].name === F[1].tag && rows[1].href === "#/desk/person/" + F[1].pid, rows.map((r) => [r.name, r.href]));
  const w0 = X.W.wire.find((w) => w.id === WID[0]), w1 = X.W.wire.find((w) => w.id === WID[1]);
  const sub0 = "Waived by the " + T[0].full + ", " + await et(L, Date.parse(w0.waived_at)) + " · Right Defense · $2.50M · On turn: " + T[1].full + " until " + await et(L, Date.parse(w0.turn_ends_at));
  A("the sub line: who waived them and when, the position, the salary, whose turn it is until when", rows[0].sub === sub0, [rows[0].sub, sub0]);
  A("...and before the first turn opens, it says so", rows[1].sub === "Waived by the " + T[1].full + ", " + await et(L, Date.parse(w1.waived_at)) + " · Goaltender · $750K · The first turn opens in a few seconds", rows[1].sub);
  A("each row ends in Undo waiver, named for the player and the club", rows.every((r, i) => r.btn && r.btn.text === "Undo waiver" && r.btn.wid === r.wid && r.btn.label === "Undo the waiver of " + F[i].tag + " by the " + T[i].full), rows.map((r) => r.btn));
  let st = await L.p.evaluate(() => ({ heads: [...document.querySelectorAll("#dkPList .dk-wv-h")].map((x) => x.textContent.trim()), pool: document.querySelectorAll("#dkPList .dk-camprow").length,
    first: (() => { const a = document.querySelector("#dkPList .dk-wv"), c = document.querySelector("#dkPList .dk-camprow"); return !!a && !!c && !!(a.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING); })(),
    group: (document.querySelector('#dkPList [role="group"]') || {}).getAttribute ? document.querySelector('#dkPList [role="group"]').getAttribute("aria-labelledby") : null,
    count: ((document.getElementById("dkPCount") || {}).textContent || "").replace(/\s+/g, " ") }));
  A("two captions name the parts, On waivers and then the training camp pool, whose rows follow as before", JSON.stringify(st.heads) === JSON.stringify(["On waivers", "Training camp pool"]) && st.first && st.pool === 3 && st.group === "dkWvH", st);
  A("the count says what Undo waiver does", / Undo waiver puts a player on waivers back on the club that waived them, on the same contract, while no club has claimed them \(Rule S2\.5\)\.$/.test(st.count), st.count);
  st = await L.p.evaluate(() => { const r = document.querySelector("#dkPList .dk-wvrow"), n = r.querySelector("[data-person]").getBoundingClientRect(), bt = r.querySelector('[data-act="waiver-undo"]').getBoundingClientRect(), rr = r.getBoundingClientRect();
    return { overlap: n.right > bt.left, inside: bt.right <= rr.right + 0.5 && bt.left >= rr.left, h: Math.round(rr.height), over: document.scrollingElement.scrollWidth - innerWidth }; });
  A("the layout: the name and the button side by side inside the row, nothing off the side of the screen", !st.overlap && st.inside && st.h >= 44 && st.over <= 0, st);
  await shot(L.p, "waivers-commissioner-1280");

  console.log("## the search narrows the waivers with the pool");
  await L.p.fill("#dkPSearch", T[1].name); await wait(250);
  rows = await rowsOf(L);
  A("searching a club's name keeps the waiver that club placed", rows.length === 1 && rows[0].wid === WID[1], rows.map((r) => r.wid));
  await L.p.fill("#dkPSearch", "zzqqxx"); await wait(250);
  A("a search with no match leaves no waiver row", (await rowsOf(L)).length === 0, null);
  await L.p.fill("#dkPSearch", ""); await wait(250);

  console.log("## Undo waiver: the sheet says what happens; Cancel calls nothing and gives focus back");
  await L.p.click(sel(WID[0]) + ' [data-act="waiver-undo"]');
  await L.p.waitForSelector("section.sheet.open [data-cf=ok]", { timeout: 5000 });
  const sh = await L.p.evaluate(() => { const s = [...document.querySelectorAll("section.sheet.open")].pop(), ok = s.querySelector('[data-cf="ok"]');
    return { title: (s.querySelector("h2, .sheet-title, [id$='-title']") || {}).textContent || s.getAttribute("aria-label") || "", ok: ok.textContent, danger: ok.classList.contains("danger"), text: s.textContent.replace(/\s+/g, " ") }; });
  A("the sheet is titled for the player, its button names the club they go back to, and it is not a danger button", sh.title === "Undo the waiver of " + F[0].tag + "?" && sh.ok === "Put back on the " + T[0].name && !sh.danger, sh);
  A("it says the same contract, position and number, the waiver and the turn closing, who is told, and the lineups",
    sh.text.includes(F[0].tag + " goes back on the " + T[0].full + " roster now, on the same contract ($2.50M), at the same position and number, as if the waiver had not been placed.")
    && sh.text.includes("The waiver closes, so no club can claim them, and the turn of the " + T[1].full + " ends with it.") && sh.text.includes("The club and the player are told")
    && sh.text.includes("Any lineup the waiver took them out of is not restored: the club files it again."), sh.text.slice(0, 700));
  if (SHOTS) { await wait(450); await shot(L.p, "waivers-sheet-1280"); }   /* once the sheet has finished coming in */
  await top(L.p).locator("button[data-cf=no]").click(); await wait(400);
  st = await focusOf(L);
  A("Cancel calls no door and gives focus back to that row's Undo waiver", !(await L.calls()).some((c) => c.rpc === "office_undo_waiver") && st.act === "waiver-undo" && st.wid === WID[0], st);

  console.log("## a refused undo stays in the sheet, in the database's words; nothing changes");
  X.W.refuse = ["23514", "The " + T[0].full + " roster is full (15 of 15), so " + F[0].tag + " cannot go back on it. A player who joined the club since the waiver may have taken the spot."];
  await L.p.click(sel(WID[0]) + ' [data-act="waiver-undo"]');
  await L.p.waitForSelector("section.sheet.open [data-cf=ok]", { timeout: 5000 });
  await top(L.p).locator("button[data-cf=ok]").click(); await wait(700);
  A("the refusal shows in the sheet, which stays open", (await top(L.p).locator("[data-lv-err]").textContent()) === X.W.refuse[1] && await top(L.p).isVisible(), await top(L.p).locator("[data-lv-err]").textContent());
  await top(L.p).locator("button[data-cf=no]").click(); await wait(400);
  A("both waivers are still listed, each with Undo waiver", (await rowsOf(L)).filter((r) => r.btn).length === 2, null);
  X.W.refuse = null;

  console.log("## Undo waiver confirmed: the door once; the waiver leaves the list; the toast says where the player is");
  await L.p.click(sel(WID[0]) + ' [data-act="waiver-undo"]');
  await L.p.waitForSelector("section.sheet.open [data-cf=ok]", { timeout: 5000 });
  await top(L.p).locator("button[data-cf=ok]").click();
  await L.p.waitForFunction((s) => !document.querySelector(s) && !document.querySelector("section.sheet.open"), sel(WID[0]), { timeout: 8000 }).catch(() => {});
  await wait(1300);   /* the sheet's own close, then the list's owed repaint (campOwe checks every second) */
  const calls = (await L.calls()).filter((c) => c.rpc === "office_undo_waiver");
  A("office_undo_waiver is called twice in all (the refusal, then this), the last with the waiver", calls.length === 2 && calls[1].args.p_waiver === WID[0] && X.W.took.length === 1, calls);
  rows = await rowsOf(L);
  A("the undone waiver leaves the list; the other stays", rows.length === 1 && rows[0].wid === WID[1], rows.map((r) => r.wid));
  A("the toast says where the player is, on what, the number, that no club can claim them, and the lineups",
    (await toastOf(L)).indexOf(F[0].tag + " is back on the " + T[0].full + " roster on the same contract, wearing #6. The waiver is closed, so no club can claim them. Any lineup the waiver took them out of is not restored") >= 0, await toastOf(L));
  st = await focusOf(L);
  A("focus lands on the Undo waiver of the waiver now in its place, never on the page itself", st.act === "waiver-undo" && st.wid === WID[1], st);
  await shot(L.p, "waivers-undone-1280");

  console.log("## the last waiver undone: the group goes, focus goes to the pool");
  await L.p.click(sel(WID[1]) + ' [data-act="waiver-undo"]');
  await L.p.waitForSelector("section.sheet.open [data-cf=ok]", { timeout: 5000 });
  st = await L.p.evaluate(() => [...document.querySelectorAll("section.sheet.open")].pop().textContent.replace(/\s+/g, " "));
  A("before the first turn opens, the sheet names no turn to end", st.includes("The waiver closes, so no club can claim them. The club and the player are told"), st.slice(0, 500));
  await top(L.p).locator("button[data-cf=ok]").click();
  await L.p.waitForFunction(() => !document.querySelector("#dkPList .dk-wvrow") && !document.querySelector("section.sheet.open"), null, { timeout: 8000 }).catch(() => {});
  await wait(1300);
  st = await L.p.evaluate(() => ({ group: !!document.querySelector("#dkPList .dk-wv"), heads: document.querySelectorAll("#dkPList .dk-wv-h").length, pool: document.querySelectorAll("#dkPList .dk-camprow").length,
    count: ((document.getElementById("dkPCount") || {}).textContent || "") }));
  A("no waiver left: no group, no captions, the pool as before, and the count no longer speaks of waivers", !st.group && st.heads === 0 && st.pool === 3 && !/Undo waiver/.test(st.count), st);
  st = await focusOf(L);
  A("focus goes to the pool's first row, never to the page itself", st.pid === X.W.pool[0].profile_id && st.tag !== "BODY", st);
  errs.push(...L.errors);
  await L.close();

  console.log("## a staffer: the same waivers, no Undo waiver, and no door");
  X = world();
  L = await live.open(b, S2_BASE, { persona: "staff", hash: "#/desk?tab=people&filter=camp", rpcs: X.rpcs, tables: X.tables, writes: X.writes });
  await L.p.waitForSelector("#dkPList", { timeout: 8000 }).catch(() => {});
  await fill(L, X);
  rows = await rowsOf(L);
  st = await L.p.evaluate(() => ((document.getElementById("dkPCount") || {}).textContent || "").replace(/\s+/g, " "));
  A("staff: the two waivers, with no Undo waiver, and the count says only a commissioner can undo one", rows.length === 2 && rows.every((r) => !r.btn) && / Only a commissioner can undo a waiver \(Rule S2\.5\)\.$/.test(st), [rows.map((r) => r.btn), st]);
  /* the real path, a press the desk's own click handler sends to campUndoWaiver; the button is put in by hand where a
     commissioner's row draws it (in .dk-cact, above the name's link that covers the row), as a staffer's list draws none */
  await L.p.evaluate((wid) => { const c = document.createElement("span"), x = document.createElement("button"); c.className = "dk-cact"; x.type = "button"; x.id = "dkProbeUndo"; x.className = "btn sm secondary"; x.textContent = "Undo waiver";
    x.setAttribute("data-act", "waiver-undo"); x.setAttribute("data-wid", wid); c.appendChild(x); document.querySelector("#dkPList .dk-wvrow").appendChild(c); }, WID[0]);
  await L.p.click("#dkProbeUndo"); await wait(500);
  A("staff: a press on an Undo waiver, had one been drawn, opens no sheet and calls no door", !(await L.p.$("section.sheet.open")) && !(await L.calls()).some((c) => c.rpc === "office_undo_waiver"), null);
  await shot(L.p, "waivers-staff-1280");
  errs.push(...L.errors);
  await L.close();

  console.log("## the phone: Undo waiver stays in reach, the sub line wraps, nothing runs off the screen");
  X = world();
  L = await live.open(b, S2_BASE, { persona: "commissioner", hash: "#/desk?tab=people&filter=camp", rpcs: X.rpcs, tables: X.tables, writes: X.writes, w: 375 });
  await L.p.waitForSelector("#dkPList", { timeout: 8000 }).catch(() => {});
  await fill(L, X);
  st = await L.p.evaluate(() => {
    const r = document.querySelector("#dkPList .dk-wvrow"), btn = r ? r.querySelector('[data-act="waiver-undo"]') : null, bb = btn ? btn.getBoundingClientRect() : null, sub = r ? r.querySelector(".sub") : null;
    return { btn: bb ? { h: Math.round(bb.height), right: Math.round(bb.right) } : null, sub: sub ? { shown: getComputedStyle(sub).display !== "none", ws: getComputedStyle(sub).whiteSpace, lines: Math.round(sub.getBoundingClientRect().height / parseFloat(getComputedStyle(sub).lineHeight || "16")) } : null,
      over: document.scrollingElement.scrollWidth - innerWidth };
  });
  A("phone: Undo waiver is a 44px target inside the screen", !!st.btn && st.btn.h >= 44 && st.btn.right <= 375, st.btn);
  A("phone: the sub line shows in full, wrapping", !!st.sub && st.sub.shown && st.sub.ws === "normal" && st.sub.lines >= 2, st.sub);
  A("phone: nothing runs off the side of the screen", st.over <= 0, st.over);
  await shot(L.p, "waivers-commissioner-375");
  errs.push(...L.errors);
  await L.close();

  A("no page error or console error on any page", errs.length === 0, errs.slice(0, 6));
  await b.close();
  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
