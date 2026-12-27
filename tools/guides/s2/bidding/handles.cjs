/* The front-office decks stage one league (cross-deck critic, 2026-12-01): a fictional handle must not play two roles.
   LateEdge34 was a pool player Pittsburgh bid on here, Pittsburgh's own Right Defense in gamenight and Dallas's first
   overall pick in draft; BlueLine33 was a waived Boston defenseman in moves and Pittsburgh's first-round pick in draft.
   TAKEN is every handle the CURRENT gamenight, draft and office captures show, with its role there (read from their
   PNGs in ~/Developer/cghl-private/guides/s2/out/ on 2026-12-01; the draft part re-read after its pass 3 recapture, which
   keeps every Pittsburgh handle of gamenight and office off other clubs' picks and makes NorthPost59 Pittsburgh's own). The bidding and moves worlds give none of them a
   pool, waiver, lot, board, request or roster record, and a capture fails when one shows on its page.
   Critic pass 2 (2026-12-01): Pittsburgh's own players are the exception. Their record is a Pittsburgh roster spot, the
   role gamenight and office show them in (PIT below). The pool deck's world is this league too, and its signed-in member
   (PointWall55, on Pittsburgh's pre-draft board in draft, undrafted, so a pool player) keeps their pool row in all three
   market decks: swapped here and kept there, one stand-in played a pool player in bidding and a Boston defenseman in
   pool.
   shortcut: a list read by eye from the other decks' captures, re-read it whenever gamenight, draft or office is
   recaptured with other players. */
const TAKEN = new Map([
  /* Pittsburgh's seats (DECISIONS 13); NorthDeke85 is the signed-in persona of both decks */
  ["NorthDeke85", "Pittsburgh's Owner (draft, office)"],
  ["SteelPost88", "Pittsburgh's General Manager (draft, office)"],
  ["HighDeke69", "Pittsburgh's AGM, a Right Wing (office)"],
  /* Pittsburgh's roster on Week 1's first night */
  ["LateDeke99", "Pittsburgh's Center (gamenight lineup; office AGM list and trade request)"],
  ["LowPost95", "Pittsburgh's Right Defense (gamenight, office)"],
  ["LateEdge34", "Pittsburgh's Right Defense (gamenight)"],
  ["LateGap36", "Pittsburgh's Goaltender (gamenight, office); on Pittsburgh's draft board"],
  ["SplitShot68", "Pittsburgh's Left Wing (gamenight, office)"],
  ["NorthPost59", "Pittsburgh's Right Wing (gamenight, office); Pittsburgh's first-round pick (draft)"],
  ["WristDeke55", "a pool player in Pittsburgh's lineup for one game (gamenight)"],
  /* the draft board and room */
  ["SplitRush46", "Dallas's first overall pick, Center (draft)"],
  ["RinkLane51", "Seattle's first-round pick, Left Defense (draft)"],
  ["LowHawk30", "Boston's first-round pick, Right Wing (draft)"],
  ["BlueHawk98", "Vancouver's first-round pick, Center (draft)"],
  ["BenchBlade23", "the Islanders' first-round pick, Goaltender (draft)"],
  ["SteelEdge49", "Detroit's first-round pick, Goaltender (draft)"],
  ["SteelLane36", "Utah's first-round pick, Goaltender (draft)"],
  ["TopBar34", "Seattle's second-round pick, Right Wing (draft)"],
  ["QuickShot89", "Boston's second-round pick, Center (draft)"],
  ["QuickPass26", "Vancouver's second-round pick, Right Wing (draft)"],
  ["BackBlade45", "Detroit's second-round pick, Left Defense (draft)"],
  ["SlapDeke63", "Utah's second-round pick, Left Wing (draft)"],
  ["SlapHawk61", "first on Pittsburgh's draft board, Left Defense (draft)"],
  ["FrostShot24", "on Pittsburgh's draft board, Left Wing (draft)"],
  ["PointWall55", "on Pittsburgh's draft board, Left Defense (draft)"],
  ["RinkPass12", "on Pittsburgh's draft board, Center (draft)"],
  ["BackBar71", "in the draft room's list, Center (draft)"],
  /* 2026-12-12: the draft deck recaptured for thirteen rounds (its "Your club" list grew, and the other clubs pick to the
     6/4/1 minimums), read from final-shots/draft that night. FrostShot24 is now Dallas's first overall pick, QuickPass26
     on Pittsburgh's board and RinkPass12 Vancouver's second-round pick, all listed above */
  ["PointPost44", "Seattle's first-round pick, Goaltender (draft)"],
  ["FarRush30", "Boston's second-round pick, Goaltender (draft)"],
  ["LowDrift69", "Seattle's second-round pick, Right Defense (draft)"],
  ["NorthRush98", "first on Pittsburgh's draft board, Left Defense (draft)"],
  ["RinkGap66", "on Pittsburgh's draft board, Goaltender (draft)"],
  ["BenchDrift99", "on Pittsburgh's draft board, Center (draft)"],
  ["PointBar57", "under Best available, Left Wing (draft)"],
  /* 2026-12-27 (commissioner: "Replace the guides"): the draft board's picture holds whole rows now, and this one is its first */
  ["NorthDrift33", "under Best available, Left Wing (draft)"]
]);
/* the signed-in Owner of moves and bidding */
const PERSONA = "NorthDeke85";

/* Critic pass 2 (2026-12-01), DECISIONS 13 "ONE Pittsburgh": moves and bidding seated a Pittsburgh of their own (BlueBar87,
   a Center, in #9 at a first-round $3M; WristGap81, a Center, in #12) a day before gamenight dressed LateDeke99 (Center)
   in #9 and the goaltender LateGap36 in #12, while draft gave Pittsburgh's one first-round pick to NorthPost59. So
   Pittsburgh's spots hold gamenight's twelve (gamenight/shots.cjs: the Season 1 recording's Pittsburgh, two goaltenders,
   four defense, six forwards with the Owner a Center; office shows the first eight of the same list) with gamenight's
   positions and jerseys, checked against the recording at run time. Salaries are the draft scale of Rule S2.3 p3: the
   Owner and the GM $0, the AGM $2,000,000 in place of their round-two salary, NorthPost59 the one first-round $3,000,000,
   then rounds three to ten in the recording's order. Round five was ColdDeke77 (the world's W2, a Center), whom Pittsburgh
   has waived at $2,000,000 (moves' "Yours"), so Pittsburgh carries eleven. The twelfth of gamenight, WristEdge79 (Right
   Defense, #22, a Boston pick at $1,000,000), is Boston's waived defenseman, the one moves' claim step points at: claimed,
   they make gamenight's twelve on Wednesday. The Owner's #16 is the jersey gamenight's and office's worlds give the
   persona (kit body: a copy of the first club's first Season 1 spot). [handle, position, jersey, salary]
   2026-12-12 (commissioner: "Rebuild any FAQ files that hold old data or rules"; the Season 2 rulings of 2026-12-11, v5.34,
   and 2026-12-12, v5.43): a fifteen-player roster, minimums of six forwards, four defensemen and one goaltender, a
   $32,000,000 cap and the thirteen-round scale of Rule S2.3 ($3,750,000 in round one, $250,000 less each round, $750,000
   in round thirteen). Pittsburgh's eleven keep their rounds and take that scale; ColdDeke77 keeps round five at $2,750,000
   (WAIVED, set on the world's waiver row, which carries $2,000,000 for the site suites); rounds eleven to thirteen (EXTRA:
   a Left Defense, a Left Wing and a Center, sign-ups no record holds and no deck shows, picked at run time) make Pittsburgh
   fourteen after the waiver: eight forwards, four defensemen and two goaltenders on $25,000,000, so $7,000,000 of room.
   WristEdge79's $1,000,000 is a round-twelve salary now; claimed, they make Pittsburgh fifteen. */
const PIT = [
  ["NorthDeke85", "C", 16, 0],          /* Owner */
  ["SteelPost88", "LD", 4, 0],          /* General Manager */
  ["HighDeke69", "RW", 2, 2000000],     /* Assistant General Manager (drafted in round 2) */
  ["NorthPost59", "RW", 55, 3750000],   /* round 1 */
  ["LowPost95", "RD", 98, 3250000],     /* round 3 */
  ["LateDeke99", "C", 9, 3000000],      /* round 4 */
  ["LateGap36", "G", 12, 2500000],      /* round 6 */
  ["SplitShot68", "LW", 15, 2250000],   /* round 7 */
  ["RinkDrift77", "G", 17, 2000000],    /* round 8 */
  ["ColdDrift25", "RW", 20, 1750000],   /* round 9 */
  ["LateEdge34", "RD", 8, 1500000]      /* round 10 */
];
const CLAIMED = ["WristEdge79", "RD", 22, 1000000];
/* rounds 11 to 13: [position, jersey, salary]; and ColdDeke77's round-five salary on Pittsburgh's waiver */
const EXTRA = [["LD", 5, 1250000], ["LW", 11, 1000000], ["C", 21, 750000]];
const WAIVED = 2750000;

/* Each world record that names a player another deck shows in another role gets another member of the same position (the
   same group when none is left): first a sign-up the world uses nowhere, then one off a club no capture shows (show: the
   codes a deck's pages show rosters of), who takes the handle's place there. A TAKEN handle may stay on a club no page
   shows; one of Pittsburgh's own (own) may not, since its one record is its Pittsburgh spot. allow: ids kept as they are
   (the member persona, a pool player in every market deck). One handle maps to one stand-in, so a player's pool row, lot, board row and request
   stay the same person. Returns old id -> new id. */
function clear(W, fake, show, own, allow) {
  const w = W.w, onShown = () => [].concat(w.pool, w.lots, w.wire, w.reqs, ...Object.values(w.board), w.spots.filter((s) => show.includes(s.team)));
  const taken = (id) => !allow.has(id) && (own.has(id) || TAKEN.has(fake(id)));
  const recs = onShown().concat(w.spots.filter((s) => !show.includes(s.team) && own.has(s.profile_id)));
  const busy = new Set(recs.concat(w.spots).map((r) => r.profile_id).concat([W.L1, W.L2, W.L3, W.S1, W.S2P, W.W1, W.W2, W.F1, W.MEMBER]));
  const free = W.ids.filter((id) => !busy.has(id) && !taken(id) && !own.has(id));
  const map = new Map();
  const standIn = (old) => {
    if (map.has(old)) return map.get(old);
    const pos = W.posOf(old), same = (id) => W.posOf(id) === pos, kin = (id) => W.grp(W.posOf(id)) === W.grp(pos);
    let i = free.findIndex(same); if (i < 0) i = free.findIndex(kin);
    let nu;
    if (i >= 0) nu = free.splice(i, 1)[0];
    else {
      if (own.has(old)) throw new Error("handles: no free sign-up to stand in for Pittsburgh's " + fake(old) + " (" + pos + ")");
      const hid = w.spots.filter((s) => !show.includes(s.team) && !taken(s.profile_id));
      const d = hid.find((s) => same(s.profile_id)) || hid.find((s) => kin(s.profile_id));
      if (!d) throw new Error("handles: no stand-in for " + fake(old) + " (" + pos + ")");
      nu = d.profile_id; d.profile_id = old; d.position = W.posOf(old);
    }
    map.set(old, nu);
    return nu;
  };
  /* Pittsburgh's own first: only a free sign-up may stand in for them, while a TAKEN handle may also trade places with a
     hidden club's player (the recording's eighteen defensemen ran out for WristEdge79 when they came last) */
  recs.sort((a, b) => own.has(b.profile_id) - own.has(a.profile_id));
  recs.forEach((r) => { if (!taken(r.profile_id)) return; r.profile_id = standIn(r.profile_id);
    if ("position" in r) r.position = W.posOf(r.profile_id); if ("pos_group" in r) r.pos_group = W.grp(r.position); });
  /* fail loud: no record a capture can show names a taken handle, and no club at all holds one of Pittsburgh's own */
  const left = onShown().concat(w.spots.filter((s) => own.has(s.profile_id))).filter((r) => taken(r.profile_id));
  if (left.length) throw new Error("handles: still taken after the swap: " + left.map((r) => fake(r.profile_id)).join(", "));
  return map;
}

/* ONE league for the market decks (moves on Tue, Dec 15; bidding on Sat, Dec 19; pool on Wed, Jan 6. Since 2026-12-27 bidding
   is Thu, Jan 7 for the requests and Sat, Jan 9 for the bids, and pool is Thu, Jan 7), so a stand-in is the same person in
   the same role in each: Pittsburgh's eleven (PIT), Boston eleven (seven forwards, two defensemen, two goaltenders: the
   recording's sign-ups hold too few defensemen for more), every other club six. Pages show the rosters
   of Pittsburgh, Boston (the trade partner) and Dallas (an offer out, a listing on the block); every other club's roster
   is where a TAKEN handle may go. The member persona keeps their own pool row and requests. Returns clear's map.
   Cross-deck critic (2026-12-01): moves set Pittsburgh's active count to its eleven, bidding left the world's default
   nine, so the rail read 9 of 12 on Sat, Dec 19 against moves' 11 of 12 on Tue, Dec 15 at the same cap room.
   market_club_state counts W.w.active, so it is set here, once, from the roster this league holds; clubRpcs (below)
   answers Pittsburgh's group counts and payroll from the same spots.
   2026-12-12: Pittsburgh fourteen (PIT and EXTRA), Boston fourteen (eight forwards, four defensemen, two goaltenders: the
   minimum of four defensemen), every other club five (three forwards, one defenseman, one goaltender: the recording's
   eighteen spare defensemen cannot give every club four, and no page shows those rosters). */
function league(W, kit) {
  const fake = kit.fakeName;
  const people = [...new Set(kit.CUR.people.concat(kit.S1.people).map((x) => x.id))];
  const idOf = (tag) => { const id = people.find((x) => fake(x) === tag); if (!id) throw new Error("handles: no member is " + tag); return id; };
  const owner = W.BOOK.personas.gm.profileId;
  if (fake(owner) !== PERSONA) throw new Error("handles: the gm persona is " + fake(owner) + ", not " + PERSONA);
  /* the recording's Pittsburgh, as gamenight reads it: every handle's position and jersey there */
  const s1 = kit.S1.rosters.spots.filter((x) => x.team === W.MINE);
  const ownerNum = (kit.S1.rosters.spots.find((x) => x.team === kit.CUR.teams[0].code) || {}).jersey_number;
  const row = ([tag, pos, num, salary]) => {
    const id = tag === PERSONA ? owner : idOf(tag), sp = s1.find((x) => x.profile_id === id);
    const was = tag === PERSONA ? { position: "C", jersey_number: ownerNum } : sp || {};
    if (was.position !== pos || was.jersey_number !== num) throw new Error("handles: gamenight's " + tag + " is " + was.position + " #" + was.jersey_number + ", not " + pos + " #" + num);
    return { id, tag, pos, num, salary };
  };
  const mine = PIT.map(row), claimed = row(CLAIMED);
  const own = new Set(mine.map((x) => x.id).concat([claimed.id]));
  W.fill(3, 1, 1, { [W.MINE]: { F: 0, D: 0, G: 0 }, [W.CA]: { F: 8, D: 4, G: 2 } });
  const map = clear(W, fake, [W.MINE, W.CA, W.CB], own, new Set([W.MEMBER]));
  /* rounds eleven to thirteen: the first sign-up of each position (else of its group) that no record holds, no deck shows
     and no other step reserves; fail loud when none is left */
  const held = new Set([].concat(W.w.pool, W.w.lots, W.w.wire, W.w.reqs, ...Object.values(W.w.board), W.w.spots).map((r) => r.profile_id)
    .concat([W.L1, W.L2, W.L3, W.S1, W.S2P, W.W1, W.W2, W.F1, W.MEMBER], [...own]));
  const extra = EXTRA.map(([pos, num, salary]) => {
    const ok = (id) => !held.has(id) && !TAKEN.has(fake(id));
    const id = W.ids.find((x) => ok(x) && W.posOf(x) === pos) || W.ids.find((x) => ok(x) && W.grp(W.posOf(x)) === W.grp(pos));
    if (!id) throw new Error("handles: no free sign-up for Pittsburgh's " + pos + " pick");
    held.add(id); own.add(id);
    return { id, tag: fake(id), pos: W.posOf(id), num, salary };
  });
  mine.concat(extra).forEach((x, i) => W.w.spots.push(Object.assign(W.spot(2900 + i, W.MINE, x.id), { position: x.pos, jersey_number: x.num, salary: x.salary })));
  const pw = W.w.wire.find((x) => x.from_team_id === W.ID(W.MINE));
  if (!pw) throw new Error("handles: Pittsburgh has no waiver for ColdDeke77's round-five salary");
  pw.salary = WAIVED;
  const bw = W.w.wire.find((x) => x.from_team_id === W.ID(W.CA));
  if (!bw || bw.salary !== claimed.salary) throw new Error("handles: Boston's waiver is not the $1M one WristEdge79 stands in");
  Object.assign(bw, { profile_id: claimed.id, position: claimed.pos });
  /* the seats on Pittsburgh's league row (hq.js and tradebuild.js read them there): the same three every deck shows */
  Object.assign(W.S2B.teams.find((t) => t.code === W.MINE), { owner_profile_id: owner, gm_profile_id: idOf("SteelPost88"), agm_profile_id: idOf("HighDeke69") });
  W.w.active[W.MINE] = W.w.spots.filter((s) => s.team === W.MINE).length;
  /* fail loud: each of Pittsburgh's own once, where this league puts them */
  const recs = [].concat(W.w.pool, W.w.lots, W.w.wire, W.w.reqs, ...Object.values(W.w.board), W.w.spots);
  own.forEach((id) => { const n = recs.filter((r) => r.profile_id === id).length;
    if (n !== 1) throw new Error("handles: " + fake(id) + " has " + n + " records, not one"); });
  return map;
}

/* market_club_state for Pittsburgh, counted from the spots league() seats. The world's own answer (market-world.cjs cs)
   counts a club as active - 4 forwards, three defensemen and one goaltender on a $20,000,000 payroll, which Pittsburgh's
   own eleven (six forwards, three defensemen, two goaltenders, $16,000,000) do not fit; every other figure (the bids
   led, the cap, the limit) stays the world's. Pass as openMarket's rpcs. */
function clubRpcs(W) {
  return { market_club_state: (a) => {
    const r = W.rpcs("gm").market_club_state(a), d = r && r.data;
    if (!d || d.team_id !== W.ID(W.MINE)) return r;
    const sp = W.w.spots.filter((s) => s.team === W.MINE), signed = W.w.signed[W.MINE] || [], counts = { F: 0, D: 0, G: 0 };
    sp.forEach((s) => counts[W.grp(s.position)]++); signed.forEach((x) => counts[W.grp(W.posOf(x.pid))]++);
    const active = sp.length + signed.length, payroll = sp.reduce((t, s) => t + s.salary, 0) + signed.reduce((t, x) => t + x.amt, 0);
    if (active !== d.active) throw new Error("handles: W.w.active says " + d.active + " for Pittsburgh, its spots " + active);
    const spots = Math.max(0, d.limit - active), room = d.cap - payroll;
    Object.assign(d, { counts, payroll, room, spots, gap: Object.assign({}, d.gap, { open: spots }), free_spots: spots - (d.leading || []).length, free_room: room - (d.committed || 0) });
    return r;
  } };
}

/* the page check: no TAKEN handle anywhere in the page's visible words, pop-ups included, except Pittsburgh's own (their
   one record is their Pittsburgh spot, league() checks it) and the member persona (their one record is their pool row) */
const OWN = new Set(PIT.map((x) => x[0]).concat([CLAIMED[0]]));
async function pageClean(kit, p, label) {
  const ok = new Set([kit.fakeName(kit.market().MEMBER)]), re = new RegExp("(?<![A-Za-z0-9])(" + [...TAKEN.keys()].filter((h) => !OWN.has(h) && !ok.has(h)).join("|") + ")(?![A-Za-z0-9])", "g");
  const hits = [...new Set((await kit.text(p, "body") || "").match(re) || [])];
  return kit.check(label + ": no handle another deck gives another role", !hits.length, hits.map((h) => h + " is " + TAKEN.get(h)).join("; "));
}
module.exports = { TAKEN, PERSONA, PIT, EXTRA, WAIVED, clear, league, clubRpcs, pageClean };
