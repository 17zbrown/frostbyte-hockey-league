/* v4.94: the captures for "Your game week" (#player-faq): a rostered member on club 0 in Season 2's Week 3, from the real
   Season 2 site. Three clocks, one world: Wed Jan 13 at noon ET (answering the week), the same afternoon with the club's
   first sheets filed (dressed or not), and 8:40 PM ET, after the night's codes are out (Rule 4.2: 30 minutes before the
   night's first puck drop). The kit pins ONE clock per topic, so at() moves Node's clock (which the kit reads when it pins
   the page and dates the league read) for the open that follows, and puts it back after.
   2026-12-27 (commissioner: "Replace all three"): it was Week 1. Week 3 is the next week whose three nights all start at
   9:00 PM ET, so the pictures show the times most nights have (Wed, Jan 6 starts at 8:35, and the words say so). */
/* the kit's night (Wed, Dec 16, 9:00, 9:35 and 10:10 PM ET) moved 28 days on, to Wed, Jan 13 */
const LATER = 28 * 864e5;
/* Week 3's Thursday and Friday (9:00, 9:35, 10:10 PM ET), so Your week holds the club's nine games, home and away */
const MORE = [
  ["2", ["2027-01-15T02:00:00+00:00", "2027-01-15T02:35:00+00:00", "2027-01-15T03:10:00+00:00"], [[[4, 0], [5, 1], [6, 2], [7, 3]], [[0, 5], [1, 4], [2, 7], [3, 6]], [[6, 0], [7, 1], [4, 2], [5, 3]]]],
  ["3", ["2027-01-16T02:00:00+00:00", "2027-01-16T02:35:00+00:00", "2027-01-16T03:10:00+00:00"], [[[0, 7], [1, 6], [2, 5], [3, 4]], [[1, 0], [3, 2], [5, 4], [7, 6]], [[0, 4], [1, 5], [2, 6], [3, 7]]]]
];
const gid = (night, n) => "00000000-0000-4000-8000-000000000" + night + String(n).padStart(2, "0");
/* club 0's three Wednesday games, as the kit numbers the tonight world (9:00 is game 00, 9:35 game 04, 10:10 game 08) */
const G1 = gid("1", 0), G2 = gid("1", 4), G3 = gid("1", 8);
function week(b) {
  const T = b.teams;
  b.games.forEach((g) => { g.scheduled_at = new Date(Date.parse(g.scheduled_at) + LATER).toISOString(); g.week = 3; });
  MORE.forEach(([night, at, pairs]) => { let n = 0; at.forEach((t, k) => pairs[k].forEach((pr) => { const h = T[pr[0]], a = T[pr[1]];
    b.games.push({ id: gid(night, n++), week: 3, stage: "regular", status: "scheduled", voided: false, forfeit: null, went_ot: false,
      home: h.code, away: a.code, home_team_id: h.id, away_team_id: a.id, home_score: null, away_score: null, scheduled_at: t, rescheduled_from: null }); })); });
  /* one Week 6 game (Wed Feb 3, 9:00 PM ET, two other clubs), so Today counts the weeks left as the live site will in Week 3
     ("then three more weeks before the playoffs begin", today.js maxWeek); without it the hero read as a one-week season
     (review 2026-12-01) */
  const h = T[4], a = T[5];
  b.games.push({ id: gid("6", 0), week: 6, stage: "regular", status: "scheduled", voided: false, forfeit: null, went_ot: false,
    home: h.code, away: a.code, home_team_id: h.id, away_team_id: a.id, home_score: null, away_score: null, scheduled_at: "2027-02-04T02:00:00+00:00", rescheduled_from: null });
  return b;
}
/* Node's clock at an instant for one open (the kit's pinPage and body() read Date.now when they run) */
async function at(iso, fn) {
  const real = Date.now, d = Date.parse(iso) - real();
  Date.now = () => real() + d;
  try { return await fn(); } finally { Date.now = real; }
}

module.exports = {
  clock: "2027-01-13T17:00:00Z",   /* Wed Jan 13, 12:00 PM ET: Week 3's first game day, availability due at 7:30 PM ET */
  async shots(kit) {
    const team = kit.CUR.teams[0].id, session = { teamId: team };
    const me = kit.mock.liveSessionOf("member", session).profileId;
    const sid = kit.CUR.seasons.find((x) => x.number === kit.CUR.season).id;
    const mates = kit.body("tonight", "member", session).rosters.spots.filter((x) => x.team_id === team && x.profile_id !== me);
    const goalie = mates.find((x) => x.position === "G") || mates[mates.length - 1], sk = mates.filter((x) => x !== goalie).map((x) => x.profile_id);
    const sheet = (g, ids) => ({ game_id: g, team_id: team, lw: ids[0], center: ids[1], rw: ids[2], ld: ids[3], rd: ids[4], goalie: goalie.profile_id,
      updated_at: "2027-01-13T16:30:00Z", post_lock: false, post_lock_at: null, post_lock_count: 0 });
    const avail = (games) => [{ profile_id: me, season_id: sid, week_key: "w3", nights: { n1: { games, st: Object.values(games).every((v) => v === "yes") ? "yes" : "part" } }, submitted_at: null, late: false }];
    const base = { persona: "member", session, world: "tonight", edit: week };

    /* 1. Today on game day: the hero's Your week button */
    let { p } = await kit.open(Object.assign({}, base, { hash: "#/today" }));
    /* room under the buttons for the puck (the deck sets it below the button; the builder centers it 50 slide px under the
       button, about 48 CSS px of puck at this crop's scale) */
    const hero = await p.evaluate(() => { const r = document.querySelector(".td-hero-copy").getBoundingClientRect(); return { x: r.left - 28, y: r.top - 28, width: r.width + 56, height: r.height + 28 + 60 }; });
    await kit.snap(p, "today", { box: hero, marks: { "1": '.td-btns a[href="#/you?tab=week"]' } });

    /* 2. Your week, two of nine answered: the window, its countdown and Wednesday's games */
    ({ p } = await kit.open(Object.assign({}, base, { hash: "#/you?tab=week", tables: { availability: avail({ [G1]: "yes", [G2]: "no" }) } })));
    /* the window's headline and countdown down to Wednesday's last game (the kicker above the headline is left out, so the
       capture is short enough to show large on a wide slide) */
    const due = await p.evaluate(() => { const h = document.querySelector(".hqx-due h3").getBoundingClientRect(), c = document.querySelector(".hqx-due .hqx-cd").getBoundingClientRect(),
      a = document.querySelector(".hqx-due").getBoundingClientRect(), n = document.querySelector(".hqx-night").getBoundingClientRect(),
      k = document.querySelector(".hqx-due .kicker").getBoundingClientRect(), top = Math.max(k.bottom + 1, Math.min(h.top, c.top) - 14);
      return { x: a.left - 16, y: top, width: a.width + 32, height: n.bottom + 16 - top }; });
    await kit.snap(p, "answer", { box: due, marks: { "2": '.hqx-g[data-g="' + G3 + '"] .hqx-av' } });

    /* 3. the same games once the club has filed two sheets: dressed in one, not in the other, the third not filed yet */
    ({ p } = await kit.open(Object.assign({}, base, { hash: "#/you?tab=week",
      tables: { availability: avail({ [G1]: "yes", [G2]: "yes", [G3]: "no" }), game_lineups: [sheet(G1, [sk[0], me, sk[1], sk[2], sk[3]]), sheet(G2, sk.slice(0, 5))] } })));
    /* the left of Wednesday's rows: time, opponent and the lineup line under each (the answer buttons are the step before) */
    const rows = await p.evaluate(() => { const n = document.querySelector(".hqx-night").getBoundingClientRect();
      const right = Math.max(...[...document.querySelectorAll(".hqx-night .hqx-vs-l, .hqx-night .sub span")].map((e) => e.getBoundingClientRect().right));
      return { x: n.left - 20, y: n.top - 20, width: right + 84 - (n.left - 20), height: n.height + 40 }; });
    /* mark 3 boxes row 1's opponent and lineup lines together: the lineup line sits so close under the opponent's name that a
       ring around it alone cut through the name, and a puck beside it covered "Canucks" (review 2026-12-01). An unseen box
       laid over those two lines (fixed, so it shares the capture's viewport coordinates) is the mark's target */
    await p.evaluate((g) => { const row = document.querySelector('.hqx-g[data-g="' + g + '"]'), t = row.querySelector(".hqx-vs-l").getBoundingClientRect(), s = row.querySelector(".sub span").getBoundingClientRect();
      const a = document.createElement("i"), l = Math.min(t.left, s.left); a.id = "guide-mark-3";
      Object.assign(a.style, { position: "fixed", left: l + "px", top: t.top + "px", width: Math.max(t.right, s.right) - l + "px", height: s.bottom - t.top + "px", pointerEvents: "none" });
      document.body.appendChild(a); }, G1);
    await kit.snap(p, "dressed", { box: rows, marks: { "3": "#guide-mark-3" } });

    /* 4. the Game Center at 8:40 PM ET: the Lobby section with the code and the server */
    const codes = [G1, G2, G3].map((g, i) => ({ id: g, game_code: ["482713", "915306", "270548"][i], server: ["NA Central", "NA Northeast", "NA Central"][i], can_view: true }));
    await at("2027-01-14T01:40:00Z", async () => {
      ({ p } = await kit.open(Object.assign({}, base, { hash: "#/game/" + G1, tables: { games_public: codes, availability: avail({ [G1]: "yes", [G2]: "yes", [G3]: "no" }) } })));
    });
    /* v4.96: the section now ends with the Lobby settings box (v4.95, Rule 4.1 p1), so the code's crop stops above its
       heading and the box is its own capture for step 5 */
    const lb = await p.evaluate(() => { const s = document.querySelector(".lb-sec"); s.scrollIntoView({ block: "start" }); scrollBy(0, -40);
      const r = s.getBoundingClientRect(), rel = s.querySelector(".lb-spec:not(.lb-set)").getBoundingClientRect(), h = s.querySelector(".lb-set-h").getBoundingClientRect();
      if (!(h.top > rel.bottom)) throw new Error("code: the Lobby settings heading is not below the Released row");
      return { x: r.left - 24, y: r.top - 24, width: 640, height: Math.floor(h.top) - (r.top - 24) }; });
    await kit.snap(p, "code", { box: lb, marks: { "4": ".lb-code" } });

    /* 5. the same section's Lobby settings box: the heading and the six rows (the line under them runs the section's full
       width, so the slide says it instead). Mark 5 is an unseen box over the heading's words (a text range, as in help) */
    const set = await p.evaluate(() => { const hd = document.querySelector(".lb-set-h"), dl = document.querySelector(".lb-set");
      hd.scrollIntoView({ block: "center" });
      const h = hd.getBoundingClientRect(), d = dl.getBoundingClientRect(), rg = document.createRange(); rg.selectNodeContents(hd); const t = rg.getBoundingClientRect();
      const a = document.createElement("i"); a.id = "guide-mark-set";
      Object.assign(a.style, { position: "fixed", left: t.left + "px", top: t.top + "px", width: t.width + "px", height: t.height + "px", pointerEvents: "none" });
      document.body.appendChild(a);
      const rows = [...dl.querySelectorAll("dt")].map((e) => e.textContent.trim()).join(",");
      if (rows !== "Server,Mode,Grudge Match,Allow Replay Skips,Periods,Overtime,Sides,Streaming") throw new Error("settings: rows read " + rows);
      /* the pads stop halfway to the Released row above and the full-width line below, so neither shows a cut edge */
      const up = document.querySelector(".lb-sec .lb-spec:not(.lb-set)").getBoundingClientRect().bottom, dn = dl.nextElementSibling.getBoundingClientRect().top;
      const top = h.top - Math.min(20, (h.top - up) / 2), bottom = d.bottom + Math.min(20, (dn - d.bottom) / 2);
      return { x: Math.min(h.left, d.left) - 24, y: top, width: d.width + 48, height: bottom - top }; });
    await kit.snap(p, "settings", { box: set, marks: { "5": "#guide-mark-set" } });

    /* 6. help: the Action Center open, its File a case column (a heading over the case types, not a button: core.js S2.NAV) */
    ({ p } = await kit.open(Object.assign({}, base, { hash: "#/today" })));
    await p.click("#navT-action"); await kit.wait(500);
    /* the header from Rulebook to Action Center, and the open menu under it down to the last case type. Decision 2
       (2026-12-01): complaints, appeals and requests go through File a case, never New message, so the ring sits on the
       File a case heading and the crop stops between the last case type and New message (the column's last link). A ring
       round the whole list reached over New message (the ring stands about 14 CSS px out; the links are about 32 apart) */
    const menu = await p.evaluate(() => {
      const el = (w) => [...document.querySelectorAll("a, button")].filter((e) => e.textContent.trim() === w && e.getBoundingClientRect().width)[0];
      const t = document.querySelector("#navT-action").getBoundingClientRect(), rb = el("Rulebook").getBoundingClientRect(), nm = el("New message");
      const col = nm.closest(".nav-col"), hd = col.querySelector(".nav-h");
      const types = [...col.querySelectorAll("li a, li button")].filter((e) => e !== nm && e.getBoundingClientRect().width).map((e) => e.getBoundingClientRect());
      if (!hd || hd.textContent.trim() !== "File a case" || !types.length) throw new Error("help: no File a case heading or no case types under it");
      /* an unseen box over the heading's words (a text range: the heading is a full-width block), fixed so it shares the
         capture's viewport coordinates, is the mark */
      const rg = document.createRange(); rg.selectNodeContents(hd); const h = rg.getBoundingClientRect();
      const a = document.createElement("i"); a.id = "guide-mark-help";
      Object.assign(a.style, { position: "fixed", left: h.left + "px", top: h.top + "px", width: h.width + "px", height: h.height + "px", pointerEvents: "none" });
      document.body.appendChild(a);
      let pan = nm; const all = el("All your cases"); while (pan && !pan.contains(all)) pan = pan.parentElement;
      const pr = [...pan.querySelectorAll("a, button, p, span, h3, h4")].reduce((x, e) => Math.max(x, e.getBoundingClientRect().right), 0);
      const av = document.querySelector(".nav-avatar").getBoundingClientRect(), left = rb.left - 6, right = Math.max(t.right, pr, av.right) + 6;
      const bottom = Math.floor(nm.getBoundingClientRect().top);
      return { x: left, y: t.top - 6, width: right - left, height: bottom - (t.top - 6) }; });
    await kit.snap(p, "help", { box: menu, marks: { "1": "#guide-mark-help" } });
  }
};
