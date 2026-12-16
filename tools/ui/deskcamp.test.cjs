const S2_BASE = process.env.S2_BASE || (() => { throw new Error("S2_BASE unset: run through tools/ui/run.cjs") })();
/* v5.60 (commissioner, 2026-12-16: "No players are shown in the "Camp" tab of the player page in the staff desk. Add all
   training camp/free agent players to this list and one of the columns should be whether or not they signed up before the
   signup deadline or if they are a late signups, another column should be an assign button where only commissioners can
   assign the player to a specific team, and of the columns should be what exact position the player is signed up as", then
   "and their overall and their games played count"). node tools/ui/run.cjs deskcamp.
   On the Staff Desk People tab, Camp lists the season's training camp pool (market_pool through S2.market): each player's
   signed-up position, on time or late against the sign-up cutoff, OVR and GP, and for a commissioner alone Assign, which
   puts the player on a club through office_assign_player. A staffer sees the same list with no Assign. The page is the
   real site on the harness's live mode (tools/ui/desklive.cjs) with the market answered here from the page's own league
   (members signed up and on no roster); nothing here writes to the league.
   v5.63: the last section drives the pulse's quiet repaint (S2.route's soft path) with focus on the list, which keeps it. */
const mock = require(process.env.S2_MOCK);
const { chromium } = require(mock.PW);
const live = require("./desklive.cjs");
const fs = require("fs"), path = require("path"), os = require("os");
let fails = 0;
const A = (name, cond, more) => { console.log((cond ? "PASS " : "FAIL ") + name + (cond || more == null ? "" : "  (" + (typeof more === "string" ? more : JSON.stringify(more)).slice(0, 600) + ")")); if (!cond) fails++; }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOTS = process.env.DESKCAMP_SHOTS || "";   /* a folder for screenshots, when a reviewer asks for them */

/* the world: the pool market_pool answers (filled from the page's league once it is up), a refusal a check asks for, and the
   assignments the door took. The season's sign-ups get three times this suite needs: one an hour after the cutoff (late),
   one at the cutoff itself (on time, as the database counts it) and one a microsecond after it (late) */
function world() {
  const W = { pool: [], refuse: null, took: [], cut: null, late: [], tie: null, after: null, drop: null, slow: 150 };
  /* the cutoff comes from a full read (the page's first); a later read of the sign-ups alone carries no season rows */
  const tweak = (b) => {
    const s = (b.seasons || []).find((x) => x.number === b.season), su = b.signups || [];
    if (s) W.cut = s.signup_deadline_at || s.registration_deadline;
    if (!W.cut || !su.length) return b;
    const ms = Date.parse(W.cut), at = (pid, v) => { const r = su.find((x) => x.profile_id === pid); if (r) r.created_at = v; };
    if (W.late[0]) at(W.late[0], new Date(ms + 3600e3).toISOString());
    if (W.tie) at(W.tie, new Date(ms).toISOString().replace(".000Z", ".000000+00:00"));
    if (W.after) at(W.after, new Date(ms).toISOString().replace(".000Z", ".000001+00:00"));
    return b;
  };
  return {
    W,
    rpcs: {
      s2_league: (a) => mock.ok(tweak(live.league(a || {}))),
      market_calendar: () => mock.ok({ market: true, draft_done: true, moves_locked: false, deadline: new Date(Date.now() + 20 * 86400e3).toISOString(), game_nights: [], bid_nights: [] }),
      market_pool: () => mock.ok(W.pool)
    },
    writes: {
      office_assign_player: async (a) => {
        await wait(W.slow);
        /* drop: another player the league placed meanwhile, whom the refusal's read of the pool no longer lists */
        if (W.refuse) { if (W.drop) { const j = W.pool.findIndex((r) => r.profile_id === W.drop); if (j >= 0) W.pool.splice(j, 1); W.drop = null; } return mock.fail(W.refuse[0], W.refuse[1]); }
        const i = W.pool.findIndex((r) => r.profile_id === a.p_profile);
        if (i < 0) return mock.fail("23514", "This player is not in the training camp pool.");
        W.pool.splice(i, 1); W.took.push(a);
        return mock.ok({ ok: true, spot_id: "00000000-0000-4000-8000-00000000f001", team_id: a.p_team, profile_id: a.p_profile, salary: 750000, jersey: 6 });
      }
    }
  };
}

(async () => {
  const b = await chromium.launch();
  const top = (p) => p.locator("section.sheet.open").last();
  const errs = [];
  /* the pool: up to six members signed up and on no roster, as market_pool lists them, with box-score games */
  const fill = async (L, X) => {
    const rows = await L.p.evaluate(() => S2.M.signups.filter((s) => s.player && !s.player.rostered && s.status !== "declined").slice(0, 6).map((s) => ({ pid: s.pid, pos: s.pos })));
    X.W.pool = rows.map((r, i) => ({ profile_id: r.pid, position: r.pos, pos_group: /^(LD|RD|D)$/.test(r.pos) ? "D" : r.pos === "G" ? "G" : "F", gp: i, needs: Math.max(0, 6 - i), eligible: i >= 6,
      suspended: false, source: "undrafted", last_team_id: null, available_next: null }));
    X.W.late = rows.length ? [rows[0].pid] : []; X.W.tie = rows[1] ? rows[1].pid : null; X.W.after = rows[2] ? rows[2].pid : null;
    /* the league read again (the sign-up times above), then the market: as a pulse would */
    await L.p.evaluate(() => S2.reread(["signups"]).then(() => S2.market.reload()));
    await L.p.waitForFunction((n) => document.querySelectorAll("#dkPList .dk-camprow").length === n, rows.length, { timeout: 8000 }).catch(() => {});
    return rows;
  };
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: false }); };

  console.log("## a commissioner: every pool player, their signed-up position, on time or late, OVR, GP and Assign");
  let X = world();
  let L = await live.open(b, S2_BASE, { persona: "commissioner", hash: "#/desk?tab=people&filter=camp", rpcs: X.rpcs, writes: X.writes });
  let st = await L.p.evaluate(() => ({ view: S2.M.view.season, cur: S2.M.currentSeason, chip: !!document.querySelector('[data-pf="camp"]'), list: (document.getElementById("dkPList") || {}).textContent || "" }));
  A("the desk shows the season being played, so Camp is its training camp pool", st.view === st.cur && st.chip, st);
  A("before the pool has players the list says so, never a blank", /Nobody in the pool/.test(st.list), st.list.slice(0, 200));
  const rows = await fill(L, X);
  A("the league on screen has members signed up and on no roster to put in the pool", rows.length >= 3, rows.length);
  st = await L.p.evaluate(() => {
    const T = (el, s) => ((el.querySelector(s) || {}).textContent || "").replace(/\s+/g, " ").trim();
    return { chip: T(document, '[data-pf="camp"]'), head: [...document.querySelectorAll("#dkPList .dk-phead > span")].map((x) => x.textContent.trim()).filter(Boolean).join(" "), count: T(document, "#dkPCount"),
      rows: [...document.querySelectorAll("#dkPList .dk-camprow")].map((r) => ({ pid: r.dataset.pid, name: T(r, "[data-person]"), href: (r.querySelector("[data-person]") || {}).getAttribute ? r.querySelector("[data-person]").getAttribute("href") : null,
        pos: T(r, ".dk-cpos"), sign: T(r, ".dk-csign"), ovr: T(r, ".dk-pc:nth-of-type(1)"), nums: [...r.querySelectorAll(".dk-pc")].map((x) => x.textContent.trim()), sub: T(r, ".sub"),
        btn: r.querySelector('[data-act="camp-assign"]') ? r.querySelector('[data-act="camp-assign"]').textContent.trim() : null })),
      model: S2.M.signups.reduce((o, s) => { o[s.pid] = { tag: s.player.tag, pos: S2.M.posName(s.pos), ovr: s.player.ovr ? s.player.ovr.ovr + (s.player.ovr.provisional ? "*" : "") : "–", at: s.at }; return o; }, {}) };
  });
  const byPid = {}; st.rows.forEach((r) => { byPid[r.pid] = r; });
  A("one row per pool player, and the Camp chip counts them", st.rows.length === rows.length && st.chip === "Camp " + rows.length, [st.rows.length, st.chip]);
  A("the headings: Member, Position, Sign-up, OVR, GP", st.head === "Member Position Sign-up OVR GP", st.head);
  A("each row: the member's name, linked to their record", st.rows.every((r) => r.name === st.model[r.pid].tag && r.href === "#/desk/person/" + r.pid), st.rows.map((r) => [r.name, r.href]));
  A("each row: the exact position they signed up as, in words", st.rows.every((r) => r.pos === st.model[r.pid].pos), st.rows.map((r) => r.pos));
  A("each row: OVR as the People list draws it, and GP as the pool counts it", st.rows.every((r, i) => r.nums[0] === st.model[r.pid].ovr && r.nums[1] === String(X.W.pool.find((x) => x.profile_id === r.pid).gp)), st.rows.map((r) => r.nums));
  const md = (iso) => new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
  A("a sign-up an hour after the cutoff is Late, with its day", byPid[X.W.late[0]].sign === "Late " + md(st.model[X.W.late[0]].at), [byPid[X.W.late[0]].sign, X.W.cut]);
  A("a sign-up at the cutoff itself is On time, as the database counts it", byPid[X.W.tie].sign === "On time", byPid[X.W.tie].sign);
  A("a sign-up one microsecond after the cutoff is Late (the digits past the millisecond decide a tie)", /^Late /.test(byPid[X.W.after].sign), byPid[X.W.after].sign);
  A("the other sign-ups, before the cutoff, are On time", st.rows.filter((r) => [X.W.late[0], X.W.tie, X.W.after].indexOf(r.pid) < 0).every((r) => r.sign === "On time"), st.rows.map((r) => r.sign));
  A("the sub line says the same in words for screen readers (and for phones)", /Late sign-up, /.test(byPid[X.W.late[0]].sub) && /Signed up on time/.test(byPid[X.W.tie].sub) && st.rows.every((r) => / GP$/.test(r.sub)), st.rows.map((r) => r.sub));
  A("...and the rating in words: OVR and the figure, or No rating yet where the column shows none", st.rows.every((r) => st.model[r.pid].ovr === "–" ? r.sub.includes("No rating yet") : r.sub.includes("OVR " + st.model[r.pid].ovr)),
    st.rows.map((r) => [st.model[r.pid].ovr, r.sub]));
  A("every row has Assign, for the commissioner", st.rows.every((r) => r.btn === "Assign"), st.rows.map((r) => r.btn));
  A("the count says how many, how many are late, what Late means and what Assign does", new RegExp("^" + rows.length + " of " + rows.length + " in the training camp pool, 2 of them late sign-ups\\. Late: signed up after the sign-up cutoff, ").test(st.count) && /Rule S2\.4/.test(st.count) && /\$750K/.test(st.count), st.count);
  await shot(L.p, "camp-commissioner-1280");

  console.log("## the search narrows the pool by name or position");
  const first = st.rows[0];
  await L.p.fill("#dkPSearch", first.name.slice(0, 6)); await wait(200);
  let n = await L.p.$$eval("#dkPList .dk-camprow", (r) => r.length);
  A("searching part of a name keeps that player", n >= 1 && (await L.p.$$eval("#dkPList .dk-camprow", (r) => r.map((x) => x.dataset.pid))).includes(first.pid), n);
  await L.p.fill("#dkPSearch", "zzqqxx"); await wait(200);
  A("a search with no match says so", /No one matches/.test(await L.p.$eval("#dkPList", (e) => e.textContent)), null);
  await L.p.fill("#dkPSearch", ""); await wait(200);

  console.log("## Assign: a club is chosen, the button names it, the door is called once, the row leaves");
  const target = st.rows[1], order = st.rows.map((r) => r.pid);
  await L.p.click('#dkPList .dk-camprow[data-pid="' + target.pid + '"] [data-act="camp-assign"]');
  await L.p.waitForSelector("section.sheet.open .dk-campclubs", { timeout: 5000 });
  const sh = await L.p.evaluate(() => { const s = [...document.querySelectorAll("section.sheet.open")].pop();
    return { title: (s.querySelector("h2, .sheet-title, [id$='-title']") || {}).textContent || s.getAttribute("aria-label") || "", clubs: [...s.querySelectorAll('input[name="dkCampClub"]')].map((i) => ({ code: i.value, off: i.disabled, foot: i.closest("label").querySelector(".t-foot").textContent })),
      ok: s.querySelector('[data-cf="ok"]').textContent, text: s.textContent.replace(/\s+/g, " ") }; });
  const club = sh.clubs.find((c) => !c.off);
  A("the sheet lists the season's clubs with their open spots and cap room", sh.clubs.length >= 2 && sh.clubs.every((c) => /open spots?, \$[\d.]+[MK] of cap room|Roster full|cap room, short of/.test(c.foot)), sh.clubs);
  A("the sheet says the salary, the term and the position, and names the rule", /\$750K, the league minimum, on a contract to the end of the season/.test(sh.text) && new RegExp("the one they signed up for: " + target.pos).test(sh.text) && /Rule S2\.4/.test(sh.text), sh.text.slice(0, 400));
  A("at least one club can take the player", !!club, sh.clubs);
  await top(L.p).locator("button[data-cf=ok]").click(); await wait(150);
  A("pressing Assign with no club chosen asks for one and calls nothing", /Choose the club\./.test(await top(L.p).locator("[data-lv-err]").textContent()) && !X.W.took.length, null);
  await top(L.p).locator('input[name="dkCampClub"][value="' + club.code + '"]').check();
  /* each club wears its crest (the logo, or its code tile when there is none) */
  const crests = await L.p.waitForFunction(() => { const s = [...document.querySelectorAll("section.sheet.open")].pop(), c = [...s.querySelectorAll(".dk-campclub .crest")];
    return c.length && c.every((x) => x.tagName !== "IMG" || (x.complete && x.naturalWidth > 0)) ? c.map((x) => x.tagName + ":" + Math.round(x.getBoundingClientRect().width)) : false; }, null, { timeout: 4000 }).then((h) => h.jsonValue(), () => null);
  A("each club in the sheet wears its crest, drawn at 24px", !!crests && crests.length === sh.clubs.length && crests.every((x) => /:24$/.test(x)), crests);
  await shot(L.p, "camp-assign-sheet-1280");
  const teamName = await L.p.evaluate((c) => S2.M.team(c).name, club.code);
  A("the button names the club chosen", (await top(L.p).locator("button[data-cf=ok]").textContent()) === "Assign to the " + teamName, await top(L.p).locator("button[data-cf=ok]").textContent());
  await top(L.p).locator("button[data-cf=ok]").click();
  await L.p.waitForFunction((pid) => !document.querySelector('#dkPList .dk-camprow[data-pid="' + pid + '"]') && !document.querySelector("section.sheet.open .dk-campclubs"), target.pid, { timeout: 8000 }).catch(() => {});
  const calls = (await L.calls()).filter((c) => c.rpc === "office_assign_player");
  const teamId = await L.p.evaluate((c) => S2.M.team(c).id, club.code);
  A("the door is called once, with the player and the club's id", calls.length === 1 && calls[0].args.p_profile === target.pid && calls[0].args.p_team === teamId, calls);
  st = await L.p.evaluate((pid) => ({ gone: !document.querySelector('#dkPList .dk-camprow[data-pid="' + pid + '"]'), rows: document.querySelectorAll("#dkPList .dk-camprow").length, chip: (document.querySelector('[data-pf="camp"]') || {}).textContent,
    toast: [...document.querySelectorAll(".toast, [role=status]")].map((x) => x.textContent).join(" | "), focus: document.activeElement && document.activeElement.closest(".dk-camprow") ? document.activeElement.textContent : (document.activeElement || {}).tagName,
    focusPid: document.activeElement && document.activeElement.closest(".dk-camprow") ? document.activeElement.closest(".dk-camprow").dataset.pid : null }), target.pid);
  A("the player leaves the list and the chip counts one fewer", st.gone && st.rows === rows.length - 1 && /Camp\s*\d+/.test(st.chip) && st.chip.replace(/\D/g, "") === String(rows.length - 1), st);
  A("the toast names the club, the salary and the jersey", new RegExp(target.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + " joins the .+ at \\$750K, wearing #6\\.").test(st.toast), st.toast);
  A("focus lands on the Assign of the row now in its place (the next player down)", st.focus === "Assign" && st.focusPid === order[2], st.focusPid + " vs " + order[2]);

  console.log("## a refusal stays in the sheet in the database's words; nothing leaves the list");
  X.W.refuse = ["23514", "The Placeholder roster is full (15 of 15). The club must waive a player first."];
  const now2 = await L.p.$$eval("#dkPList .dk-camprow", (r) => r.map((x) => x.dataset.pid)), t2 = now2[0], gone2 = now2[now2.length - 1];
  X.W.drop = gone2;   /* the refusal's read of the pool comes back without this other player */
  await L.p.evaluate((pid) => { window.__campOpener = document.querySelector('#dkPList .dk-camprow[data-pid="' + pid + '"] [data-act="camp-assign"]'); }, t2);
  await L.p.click('#dkPList .dk-camprow[data-pid="' + t2 + '"] [data-act="camp-assign"]');
  await L.p.waitForSelector("section.sheet.open .dk-campclubs", { timeout: 5000 });
  await top(L.p).locator('input[name="dkCampClub"]:not([disabled])').first().check();
  await top(L.p).locator("button[data-cf=ok]").click(); await wait(600);
  A("the refusal shows in the sheet, which stays open", (await top(L.p).locator("[data-lv-err]").textContent()) === X.W.refuse[1] && await top(L.p).isVisible(), await top(L.p).locator("[data-lv-err]").textContent());
  A("the player stays in the list", !!(await L.p.$('#dkPList .dk-camprow[data-pid="' + t2 + '"]')), null);
  /* v5.60 (review of v5.60): the refusal's read of the market landed while the sheet was open; the list waited under it, so
     the sheet's opener was still on the page for Cancel to give focus back to (it had fallen to BODY) */
  A("while the sheet is open the list is not redrawn under it: the very Assign that opened it is still on the page, and the pool's new read waits",
    await L.p.evaluate((g) => !!window.__campOpener && window.__campOpener.isConnected && !!document.querySelector('#dkPList .dk-camprow[data-pid="' + g + '"]') && !!document.querySelector("section.sheet.open"), gone2), null);
  await top(L.p).locator("button[data-cf=no]").click(); await wait(300);
  const fb = async () => L.p.evaluate(() => { const a = document.activeElement, r = a && a.closest ? a.closest(".dk-camprow") : null; return { tag: a ? a.tagName : null, act: a && a.dataset ? a.dataset.act || null : null, pid: r ? r.dataset.pid : null }; });
  st = await fb();
  A("Cancel gives focus back to that player's Assign, never to the page body", st.act === "camp-assign" && st.pid === t2, st);
  await wait(1300);   /* the owed repaint runs once the sheet has gone (its close, else the one-second check) */
  st = await fb();
  const rp2 = await L.p.evaluate((g) => ({ gone: !document.querySelector('#dkPList .dk-camprow[data-pid="' + g + '"]'), fresh: document.activeElement !== window.__campOpener }), gone2);
  A("...the list then repaints from the new read (the player placed meanwhile leaves it), and focus stays on that player's new Assign", rp2.gone && rp2.fresh && st.act === "camp-assign" && st.pid === t2, JSON.stringify([rp2, st]));

  console.log("## the sheet closed while the write is out: a refusal is said in a toast; a success never takes focus from where the reader went");
  X.W.slow = 900;
  const t3 = (await L.p.$$eval("#dkPList .dk-camprow", (r) => r.map((x) => x.dataset.pid)))[0];
  await L.p.click('#dkPList .dk-camprow[data-pid="' + t3 + '"] [data-act="camp-assign"]');
  await L.p.waitForSelector("section.sheet.open .dk-campclubs", { timeout: 5000 });
  await top(L.p).locator('input[name="dkCampClub"]:not([disabled])').first().check();
  await top(L.p).locator("button[data-cf=ok]").click(); await L.p.keyboard.press("Escape"); await wait(1500);
  st = await L.p.evaluate(() => ({ open: !!document.querySelector("section.sheet.open"), toast: [...document.querySelectorAll(".toast, [role=status], [role=alert]")].map((x) => x.textContent).join(" | ") }));
  A("a refusal that lands after the sheet was closed is said in a toast, in the database's words", !st.open && st.toast.indexOf(X.W.refuse[1]) >= 0, JSON.stringify(st));
  X.W.refuse = null;
  const t4 = (await L.p.$$eval("#dkPList .dk-camprow", (r) => r.map((x) => x.dataset.pid)))[1];
  await L.p.click('#dkPList .dk-camprow[data-pid="' + t4 + '"] [data-act="camp-assign"]');
  await L.p.waitForSelector("section.sheet.open .dk-campclubs", { timeout: 5000 });
  await top(L.p).locator('input[name="dkCampClub"]:not([disabled])').first().check();
  await top(L.p).locator("button[data-cf=ok]").click(); await L.p.keyboard.press("Escape"); await wait(300);
  await L.p.focus("#dkPSearch"); await wait(1800);
  st = await L.p.evaluate((pid) => ({ focus: (document.activeElement || {}).id || (document.activeElement || {}).tagName, gone: !document.querySelector('#dkPList .dk-camprow[data-pid="' + pid + '"]'),
    toast: [...document.querySelectorAll(".toast, [role=status]")].map((x) => x.textContent).join(" | ") }), t4);
  A("a success that lands after the sheet was closed leaves focus in the search box the reader moved to, and the player leaves the list", st.focus === "dkPSearch" && st.gone && /joins the /.test(st.toast), JSON.stringify(st));
  X.W.slow = 150;
  errs.push(...L.errors);
  await L.close();

  console.log("## a staffer sees the same pool with no Assign, and calls no door");
  X = world();
  L = await live.open(b, S2_BASE, { persona: "staff", hash: "#/desk?tab=people&filter=camp", rpcs: X.rpcs, writes: X.writes });
  const rs = await fill(L, X);
  st = await L.p.evaluate(() => ({ rows: document.querySelectorAll("#dkPList .dk-camprow").length, btns: document.querySelectorAll('#dkPList [data-act="camp-assign"]').length,
    head: (document.querySelector("#dkPList .dk-phead") || {}).textContent, count: (document.getElementById("dkPCount") || {}).textContent }));
  A("staff: every pool player is listed", st.rows === rs.length && rs.length >= 3, st);
  A("staff: no Assign anywhere, and the count says only a commissioner assigns", st.btns === 0 && /Only a commissioner can assign a player to a club \(Rule S2\.4\)\./.test(st.count), st);
  /* v5.60 (review of v5.60): the real path, a press on an Assign the desk's own click handler sends to campAssign; the
     button is put in by hand, as a staffer's list draws none */
  await L.p.evaluate(() => { const b = document.createElement("button"); b.type = "button"; b.id = "dkProbeAssign"; b.textContent = "Assign"; b.setAttribute("data-act", "camp-assign"); b.setAttribute("data-pid", S2.market.pool()[0].pid); document.getElementById("dkPList").appendChild(b); });
  await L.p.click("#dkProbeAssign"); await wait(500);
  A("staff: a press on an Assign, had one been drawn, opens no sheet and calls no door",
    !(await L.p.$(".dk-campclubs")) && !(await L.calls()).some((c) => c.rpc === "office_assign_player"), null);
  errs.push(...L.errors);
  await L.close();

  console.log("## the phone: the columns fold into the sub line, Assign stays in reach, nothing runs off the screen");
  X = world();
  L = await live.open(b, S2_BASE, { persona: "commissioner", hash: "#/desk?tab=people&filter=camp", rpcs: X.rpcs, writes: X.writes, w: 375 });
  await fill(L, X);
  st = await L.p.evaluate(() => {
    const r = document.querySelector("#dkPList .dk-camprow"), vis = (s) => { const e = r && r.querySelector(s); return !!e && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().width > 1; };
    const btn = r && r.querySelector('[data-act="camp-assign"]'), bb = btn ? btn.getBoundingClientRect() : null;
    return { sub: vis(".sub"), pos: vis(".dk-cpos"), sign: vis(".dk-csign"), head: !!document.querySelector("#dkPList .dk-phead") && getComputedStyle(document.querySelector("#dkPList .dk-phead")).display !== "none",
      btn: bb ? { w: Math.round(bb.width), h: Math.round(bb.height), right: Math.round(bb.right) } : null, over: document.scrollingElement.scrollWidth - innerWidth };
  });
  A("phone: the sub line shows, the columns and headings fold away", st.sub && !st.pos && !st.sign && !st.head, st);
  A("phone: Assign is a 44px target inside the screen", st.btn && st.btn.h >= 44 && st.btn.right <= 375, st.btn);
  A("phone: nothing runs off the side of the screen", st.over <= 0, st.over);
  st = await L.p.evaluate(() => { const r = document.querySelector("#dkPList .dk-camprow .sub"), lh = parseFloat(getComputedStyle(r).lineHeight) || 17;
    return { full: r.scrollWidth <= r.clientWidth + 1, lines: Math.round(r.getBoundingClientRect().height / lh), text: r.textContent }; });
  A("phone: the sub line wraps rather than cut its words off", st.full && st.lines >= 1 && st.lines <= 3, st);
  await shot(L.p, "camp-commissioner-375");
  /* a phone's sheet springs up with no .open class (js/core.js S2.sheet: the class is the desktop card's and Reduce Motion's) */
  await L.p.click('#dkPList .dk-camprow [data-act="camp-assign"]');
  await L.p.waitForSelector("section.sheet .dk-campclubs", { timeout: 5000 });
  await wait(500);
  await shot(L.p, "camp-assign-sheet-375");
  await L.p.locator("section.sheet").last().locator("button[data-cf=no]").click(); await wait(400);
  errs.push(...L.errors);
  await L.close();

  console.log("## v5.63: a live-data repaint (the pulse's quiet repaint) keeps keyboard focus where the reader was");
  /* the reviews of v5.60: 10 to 27 seconds after an assignment the pulse drew the page again (S2.quietRepaint, the router's
     soft route) and focus fell from the Assign to BODY. The router now notes what holds focus and puts it back: the same
     control drawn again, else the same control in the row now in its place, else a container of it; focus outside the page
     is never moved. Each check proves the page really was drawn again (the old #dk is gone) */
  X = world();
  L = await live.open(b, S2_BASE, { persona: "commissioner", hash: "#/desk?tab=people&filter=camp", rpcs: X.rpcs, writes: X.writes });
  await fill(L, X);
  const qr = await L.p.$$eval("#dkPList .dk-camprow", (r) => r.map((x) => x.dataset.pid));   /* the list's own order (it sorts the pool) */
  A("the pool has three players or more for these checks", qr.length >= 3, qr.length);
  const quiet = () => L.p.evaluate(() => new Promise((done) => {
    const dk = document.getElementById("dk"), y0 = scrollY, was = document.activeElement;
    S2.quietRepaint();
    setTimeout(() => {
      const a = document.activeElement, r = a && a.closest ? a.closest(".dk-camprow") : null, pg = document.getElementById("page");
      done({ drawn: !!dk && !dk.isConnected, same: a === was, tag: a ? a.tagName : null, id: a ? a.id || null : null, act: a && a.dataset ? a.dataset.act || null : null,
        pid: r ? r.dataset.pid : null, person: a && a.dataset ? a.dataset.person || null : null, inPage: !!pg && pg.contains(a), tabindex: a ? a.getAttribute("tabindex") : null, y0, y: scrollY });
    }, 80);
  }));
  const camp2 = '#dkPList .dk-camprow[data-pid="' + qr[1] + '"]';
  await L.p.focus(camp2 + ' [data-act="camp-assign"]');
  st = await quiet();
  A("focus on a row's Assign survives the pulse's repaint: the same player's Assign, drawn again, has it",
    st.drawn && !st.same && st.act === "camp-assign" && st.pid === qr[1] && st.y === st.y0, JSON.stringify(st));
  await L.p.focus(camp2 + " [data-person]");
  st = await quiet();
  A("focus on a row's name link survives it too", st.drawn && !st.same && st.tag === "A" && st.person === qr[1], JSON.stringify(st));
  /* the player leaves the pool between two pulses: the router's next draw leaves that row out, once */
  await L.p.evaluate((pid) => {
    const d = S2.pages.desk, orig = d.render;
    d.render = function (r) {
      d.render = orig;
      const t = document.createElement("template"); t.innerHTML = orig.call(this, r);
      const row = t.content.querySelector('.dk-camprow[data-pid="' + CSS.escape(pid) + '"]'); if (row) row.remove();
      return t.innerHTML;
    };
  }, qr[1]);
  await L.p.focus(camp2 + ' [data-act="camp-assign"]');
  st = await quiet();
  A("the focused player left the list in that repaint: focus goes to the Assign of the row now in its place, never to BODY",
    st.drawn && st.act === "camp-assign" && st.pid === qr[2], JSON.stringify(st) + " vs " + qr[2]);
  await quiet();   /* the next draw has the player again */
  /* the desk's own reads: a route more than a minute after the last starts them (its mount), and they land a moment later as
     a second repaint in place (lvRepaint, through swapTo), which dropped focus again until swapTo kept it (S2.keepFocus) */
  await L.p.evaluate(() => { S2._desk.LV.at = Date.now() - 120000; });
  await L.p.focus(camp2 + ' [data-act="camp-assign"]');
  st = await L.p.evaluate(() => new Promise((done) => {
    S2.quietRepaint();
    const first = document.getElementById("dk"), t0 = Date.now();
    (function look() {
      const now = document.getElementById("dk"), LV = S2._desk.LV;
      if (now && now !== first && !LV.run) {
        const a = document.activeElement, r = a && a.closest ? a.closest(".dk-camprow") : null;
        return done({ second: true, fresh: Date.now() - LV.at < 10000, tag: a ? a.tagName : null, act: a && a.dataset ? a.dataset.act || null : null, pid: r ? r.dataset.pid : null });
      }
      if (Date.now() - t0 > 6000) return done({ second: false, tag: (document.activeElement || {}).tagName || null, state: LV.state });
      setTimeout(look, 50);
    })();
  }));
  A("the desk's own reads, which that repaint starts after a minute, land as a second repaint in place, and focus stays on the same Assign",
    st.second && st.fresh && st.act === "camp-assign" && st.pid === qr[1], JSON.stringify(st));
  await L.p.focus("#openSearch");
  st = await quiet();
  A("focus outside the page (the header's search) is never moved into it", st.drawn && st.same && st.id === "openSearch" && !st.inPage, JSON.stringify(st));
  /* the People list scrolls in its own box, a tab stop while it scrolls (S2.sbox): focus on the box itself, scrolled part way */
  await L.p.click('[data-pf="all"]'); await wait(300);
  const sb = await L.p.evaluate(() => { const x = document.querySelector("#dkPList [data-sbox]"); if (!x) return null; x.scrollTop = 160; return { scrolls: x.scrollHeight > x.clientHeight + 1, tab: x.getAttribute("tabindex") }; });
  A("the Everyone list is long enough to scroll in its box, which is a tab stop", !!sb && sb.scrolls && sb.tab === "0", JSON.stringify(sb));
  await wait(120);   /* the box's scroll is noted on its scroll event */
  await L.p.focus("#dkPList [data-sbox]");
  st = await quiet();
  const sb2 = await L.p.evaluate(() => { const x = document.querySelector("#dkPList [data-sbox]"); return x ? { focused: document.activeElement === x, top: x.scrollTop, tab: x.getAttribute("tabindex") } : null; });
  A("focus on the scroll box survives on the box drawn in its place, which keeps its spot and stays a tab stop (tabindex 0)",
    st.drawn && !!sb2 && sb2.focused && sb2.tab === "0" && Math.abs(sb2.top - 160) <= 2, JSON.stringify([st, sb2]));
  errs.push(...L.errors);
  await L.close();

  A("no page error or console error on any page", errs.length === 0, errs.slice(0, 6));
  await b.close();
  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
