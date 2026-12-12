const S2_BASE = process.env.S2_BASE || (() => { throw new Error("S2_BASE unset: run through tools/ui/run.cjs") })();
/* v5.39 (2026-12-12): the ONE scroll box (S2.sbox, core.js; .sbox in ui.css), driven in headless Chromium:
   node tools/ui/run.cjs scrollbox
   Commissioner, 2026-12-12: "can you fix the scrolling mechanics on the site where it separates the scrolling mechanics for
   the entire page, and the lists inside the page so you dont have to scroll down entire lists just to see items under those
   lists on the same page?"
   The long list here is Season 1's skater lines on the recorded production s2_league (?season=1): the table is its own box
   under a pinned header row (only the header row: a row's own name cell never pins to the top), About under it is a short
   page scroll away, a wheel over the box scrolls the box and, at its end, the page (no scroll trap); a soft route (the pulse,
   S2.route(true)) keeps the row the reader had at the top, a real visit starts the box at its top, a sort sends it to its
   top; a short table and an empty one are no scroll box (no fade, no tab stop); on a phone the box is capped under two
   thirds of the screen, hands a swipe on to the page and still scrolls sideways. The draft room's pool is checked in
   tools/ui/draftroom.test.cjs ("the pool scrolls in its own box (v5.39)"); the static pins are in
   tools/scroll-box-v539.test.cjs. Reads only; nothing reaches production. */
const mock = require(process.env.S2_MOCK);
const { chromium } = require(mock.PW);
let fails = 0, n = 0;
const A = (name, cond, more) => { n++; console.log((cond ? "PASS " : "FAIL ") + name + (cond || more == null ? "" : "  (" + (typeof more === "string" ? more : JSON.stringify(more)) + ")")); if (!cond) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/* S2_SHOTS=<dir> saves a look at the box, desk and phone, for a person to judge (as the draft room suite's peeks) */
const shot = (p, name) => process.env.S2_SHOTS ? p.screenshot({ path: require("path").join(process.env.S2_SHOTS, name + ".png") }) : null;

(async () => {
  const b = await chromium.launch(), errors = [], unexpected = [];
  const READS = { tables: { pickup_stats: [], market_waivers: [], market_pool_requests: [], market_boards: [], market_bid_nights: [], market_lots: [], market_bids: [], game_lineups: [] },
    rpcs: { market_calendar: mock.ok({}), market_pool: mock.ok([]), market_club_state: mock.ok(null), statistical_title_board: mock.ok([]) } };
  async function page(hash, width) {
    const ctx = await b.newContext(width ? { viewport: { width, height: 812 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(() => { try { localStorage.setItem("s2.introSeen", "true"); localStorage.setItem("s2.survey", JSON.stringify({ done: "2026-10-23T00:00:00.000Z", from: "daily" })); } catch (e) { /* storage blocked */ } });
    await mock.install(ctx, { live: true, persona: "anon", tables: READS.tables, rpcs: READS.rpcs });
    ctx.on("close", () => unexpected.push(...mock.unexpected(ctx)));
    const p = await ctx.newPage();
    p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
    await p.goto(S2_BASE + "?season=1" + hash);
    await p.waitForFunction(() => window.S2 && S2.M && S2.LIVE && S2.auth && S2.auth.sub && document.querySelector("#skT, #app main, #app section"), null, { timeout: 30000 });
    await p.waitForSelector("#skT", { timeout: 15000 }).catch(() => {});
    await wait(300);
    return p;
  }
  /* what the skater table's box says about itself, and the first row the reader sees in it */
  const say = (p) => p.evaluate(() => {
    const t = document.getElementById("skT"); if (!t) return null;
    const cs = getComputedStyle(t), r = t.getBoundingClientRect(), th = t.querySelector("thead th"), body = t.querySelector("tbody th, tbody td"), ab = document.getElementById("lgAbout");
    const row = [...t.querySelectorAll("[data-row]")].find((x) => x.getBoundingClientRect().bottom > r.top + 1);
    return { sbox: t.classList.contains("sbox"), key: t.getAttribute("data-sbox"), role: t.getAttribute("role"), label: t.getAttribute("aria-label"), tab: t.getAttribute("tabindex"),
      on: t.classList.contains("sb-on"), up: t.classList.contains("sb-up"), dn: t.classList.contains("sb-dn"), h: t.clientHeight, sh: t.scrollHeight, w: t.clientWidth, sw: t.scrollWidth,
      top: t.scrollTop, oy: cs.overflowY, oby: cs.overscrollBehaviorY, obx: cs.overscrollBehaviorX, y: window.scrollY,
      head: th ? Math.round(th.getBoundingClientRect().top - r.top - t.clientTop) : null,   /* from the inside of the box's top rule */ rowTh: body ? getComputedStyle(body).top : null,
      about: ab ? Math.round(ab.getBoundingClientRect().top - r.bottom) : null, rows: t.querySelectorAll("tbody tr").length,
      first: row ? { id: row.getAttribute("data-row"), off: Math.round(row.getBoundingClientRect().top - r.top) } : null, el: !!t.__mark };
  });

  console.log("## a long table is its own box");
  let p = await page("#/stats?tab=skaters"), r = await say(p);
  A("the skater table is the one scroll box: a labeled region and a tab stop while it scrolls, with the bottom fade on",
    !!r && r.sbox && r.key === "skT" && r.role === "region" && /^Skater lines, /.test(r.label) && r.tab === "0" && r.on && r.dn && !r.up, r);
  A("Season 1's lines (over 100 rows) are capped at 640 px at most and scroll inside the box", !!r && r.rows > 100 && r.h <= 641 && r.sh > r.h * 3 && r.oy === "auto", r);
  A("About sits right under the table, not past every line", !!r && r.about !== null && r.about >= 0 && r.about < 400, r);
  A("at either end the box hands the scroll to the page (no trap); sideways it keeps it", !!r && r.oby === "auto" && r.obx === "contain", r);
  await p.evaluate(() => { document.getElementById("skT").scrollTop = 1200; }); await wait(250);
  r = await say(p);
  A("scrolled down, the header row stays pinned at the top of the box", r.top >= 1199 && r.head !== null && Math.abs(r.head) <= 1 && r.up, r);
  A("a row's own name cell is not pinned to the top (only the header row sticks)", r.rowTh === "auto", r.rowTh);
  await p.evaluate(() => { const t = document.getElementById("skT"); window.scrollTo(0, Math.max(0, t.getBoundingClientRect().top + window.scrollY - 160)); }); await wait(300);
  await shot(p, "sbox-stats-desk");

  console.log("\n## a wheel scrolls the box, then the page");
  /* the table brought into view first (the hero and the tabs sit above it), the pointer inside it, under its header row */
  await p.evaluate(() => { const t = document.getElementById("skT"); t.scrollTop = 0; window.scrollTo(0, Math.max(0, t.getBoundingClientRect().top + window.scrollY - 160)); }); await wait(300);
  const over = await p.evaluate(() => { const x = document.getElementById("skT").getBoundingClientRect(); return { x: Math.round(x.left + x.width / 2), y: Math.round(x.top + Math.min(220, x.height / 2)),
    y0: window.scrollY, room: document.documentElement.scrollHeight - window.innerHeight - window.scrollY }; });
  await p.mouse.move(over.x, over.y); await p.mouse.wheel(0, 500); await wait(450);
  r = await say(p);
  A("a wheel over the table scrolls the table, and the page stays put", r.top > 100 && r.y === over.y0, [over, r]);
  await p.evaluate(() => { const t = document.getElementById("skT"); t.scrollTop = t.scrollHeight; }); await wait(300);
  await p.mouse.move(over.x, over.y); await p.mouse.wheel(0, 400); await wait(450);
  r = await say(p);
  A("at the table's end the next wheel scrolls the page (no scroll trap)", over.room > 50 && r.top >= r.sh - r.h - 1 && r.y > over.y0, [over, r]);

  console.log("\n## repaints, sorts and visits");
  await p.evaluate(() => { window.scrollTo(0, 0); document.getElementById("skT").scrollTop = 1500; }); await wait(250);
  const seen = await say(p);
  await p.evaluate(() => { document.getElementById("skT").__mark = 1; S2.route(true); }); await wait(400);
  r = await say(p);
  A("a soft route (the pulse) draws the table again and the row the reader had at the top stays where it was",
    !r.el && !!seen.first && !!r.first && r.first.id === seen.first.id && Math.abs(r.first.off - seen.first.off) <= 2 && r.top > 1000, [seen.first, r.first, r.top]);
  await p.click('#skT thead button:has-text("G")'); await wait(250);
  r = await say(p);
  A("a sort is a new order, so the box opens at its top", r.top === 0 && r.on, r);
  await p.evaluate(() => { document.getElementById("skT").scrollTop = 900; }); await wait(250);
  await p.evaluate(() => { location.hash = "#/standings"; }); await wait(700);
  await p.evaluate(() => { location.hash = "#/stats?tab=skaters"; }); await p.waitForSelector("#skT"); await wait(500);
  r = await say(p);
  A("a real visit starts the box at its top, as it starts the page", r.top === 0, r);

  console.log("\n## short and empty lists");
  const qSel = (await p.$("#skQ")) ? "#skQ" : null;
  A("the skater view has its search field (#skQ)", !!qSel);
  if (qSel) {
    await p.fill(qSel, "zzzzqqqq"); await wait(250);
    r = await say(p);
    A("a search that matches nobody leaves no scroll box behind: no fade, no tab stop", !r.on && !r.dn && r.sh <= r.h + 1 && (r.tab === null || r.sw > r.w + 1), r);
    await p.fill(qSel, ""); await wait(250);
  }
  await p.evaluate(() => { location.hash = "#/standings"; }); await wait(800);
  r = await p.evaluate(() => [...document.querySelectorAll("#app .sbox")].map((x) => ({ key: x.getAttribute("data-sbox"), on: x.classList.contains("sb-on"), tab: x.getAttribute("tabindex"), wide: x.scrollWidth > x.clientWidth + 1, tall: x.scrollHeight > x.clientHeight + 1 })));
  A("the standings (a short table) draw in the same box with no fade, and a tab stop only where they scroll sideways",
    r.length > 0 && r.every((x) => !x.on && !x.tall && (x.tab === "0") === x.wide), r);
  await p.context().close();

  console.log("\n## a phone");
  p = await page("#/stats?tab=skaters", 390); r = await say(p);
  await p.evaluate(() => { const t = document.getElementById("skT"); t.scrollTop = 600; window.scrollTo(0, Math.max(0, t.getBoundingClientRect().top + window.scrollY - 140)); }); await wait(300);
  await shot(p, "sbox-stats-phone");
  r = await say(p);
  A("on a phone the box is capped under two thirds of the screen, scrolls sideways and hands a swipe to the page",
    !!r && r.on && r.h <= Math.round(812 * 0.62) + 1 && r.sw > r.w && r.oby === "auto" && r.obx === "contain" && r.tab === "0", r);
  await p.context().close();

  A("no console errors on any page", errors.length === 0, errors.slice(0, 5));
  A("every read the pages made was answered (nothing unexpected reached the fence)", unexpected.length === 0, unexpected.slice(0, 5));
  await b.close();
  console.log(fails ? "\n" + fails + " of " + n + " FAILED" : "\nALL PASSED (" + n + ")");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
