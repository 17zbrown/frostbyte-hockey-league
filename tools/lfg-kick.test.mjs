// The /kick vote and the stats-import lobby matcher, driven through the real modules.
// Run: node tools/lfg-kick.test.mjs
//
// Two failure modes matter most: a kick that isn't really a two-captain decision (one person
// removing players unilaterally), and the import matcher guessing the WRONG lobby — the cost of a
// wrong guess is deleting a channel mid-draft, so ambiguity must always mean "do nothing".
process.env.SUPABASE_URL ||= "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "k";
process.env.DISCORD_BOT_TOKEN ||= "t";

const { _internals: I } = await import(new URL("../netlify/functions/discord-interactions.js", import.meta.url).pathname);
const { _internals: P } = await import(new URL("../netlify/functions/pickup-import.js", import.meta.url).pathname);

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };

const mk = (over = {}) => ({ id: "L1", status: "server", state: Object.assign({
  signups: [
    { id: "capA", name: "CapA", pos: "C" },  { id: "capB", name: "CapB", pos: "G" },
    { id: "p3", name: "P3", pos: "LW" }, { id: "p4", name: "P4", pos: "RW" },
    { id: "p5", name: "P5", pos: "LD" }, { id: "p6", name: "P6", pos: "RD" },
    { id: "p7", name: "P7", pos: "C" },  { id: "p8", name: "P8", pos: "LW" },
    { id: "p9", name: "P9", pos: "RW" }, { id: "p10", name: "P10", pos: "LD" },
    { id: "p11", name: "P11", pos: "RD" }, { id: "p12", name: "P12", pos: "G" },
  ],
  captains: ["capA", "capB"],
  teams: { A: ["capA", "p3", "p5", "p7", "p9", "p11"], B: ["capB", "p4", "p6", "p8", "p10", "p12"] },
}, over) });

console.log("— proposing a kick is a captain's move only");
{
  A("a non-captain cannot propose", !!I.applyKickPropose(mk(), "p3", "p4").error);
  A("a captain cannot be the target", !!I.applyKickPropose(mk(), "capA", "capB").error);
  A("you cannot kick yourself", !!I.applyKickPropose(mk(), "capA", "capA").error);
  A("the target must be in the lobby", !!I.applyKickPropose(mk(), "capA", "stranger").error);
  const noCaps = mk({ captains: [] });
  A("no captains yet -> no kicks yet", !!I.applyKickPropose(noCaps, "capA", "p3").error);
  const good = I.applyKickPropose(mk(), "capA", "p7");
  A("a captain proposing a player works", !good.error && good.state.kickVote.target === "p7");
  A("the other captain is named for the vote", good.otherCaptain === "capB");
}

console.log("\n— approval requires the OTHER captain");
{
  const lobby = mk(); I.applyKickPropose(lobby, "capA", "p7");
  A("the proposer cannot approve their own vote", !!I.applyKickApprove(lobby, "capA", []).error);
  const lobby2 = mk(); I.applyKickPropose(lobby2, "capA", "p7");
  A("a random player cannot approve", !!I.applyKickApprove(lobby2, "p3", []).error);
  const lobby3 = mk(); I.applyKickPropose(lobby3, "capA", "p7");
  const out = I.applyKickApprove(lobby3, "capB", []);
  A("the other captain's approval executes", !out.error && out.target === "p7");
  A("the player is out of the signups", !out.state.signups.some((x) => x.id === "p7"));
  A("the kick is remembered", out.state.kicked.includes("p7"));
  A("the vote is consumed", !out.state.kickVote);
}

console.log("\n— decline clears the vote");
{
  const lobby = mk(); I.applyKickPropose(lobby, "capA", "p7");
  A("a non-captain cannot decline", !!I.applyKickDecline(mk({ }), "p3").error);
  const out = I.applyKickDecline(lobby, "capB");
  A("either captain can decline", !out.error && !out.state.kickVote);
  const lobby2 = mk(); I.applyKickPropose(lobby2, "capA", "p7");
  A("the proposer can withdraw too", !I.applyKickDecline(lobby2, "capA").error);
}

console.log("\n— the replacement comes from the public sheet, same position");
{
  const open = [
    { id: "w1", name: "WrongPos", pos: "G" },
    { id: "w2", name: "RightPos", pos: "C" },
    { id: "w3", name: "AlsoC", pos: "C" },
  ];
  const lobby = mk(); I.applyKickPropose(lobby, "capA", "p7");   // p7 is a C on Team A
  const out = I.applyKickApprove(lobby, "capB", open);
  A("first same-position signup chosen", out.replacement && out.replacement.id === "w2");
  A("replacement joins the signups with a fresh clock", out.state.signups.some((x) => x.id === "w2" && x.at));
  A("replacement inherits the team slot", out.side === "A" && out.state.teams.A.includes("w2") && !out.state.teams.A.includes("p7"));

  const lobby2 = mk(); I.applyKickPropose(lobby2, "capA", "p7");
  const out2 = I.applyKickApprove(lobby2, "capB", [{ id: "w1", name: "OnlyG", pos: "G" }]);
  A("no same-position signup -> kicked anyway, no replacement", !out2.error && out2.replacement === null);
  A("...and the team plays one short", !out2.state.teams.A.includes("p7") && out2.state.teams.A.length === 5);

  const lobby3 = mk({ kicked: ["w2"] });
  I.applyKickPropose(lobby3, "capA", "p7");
  const out3 = I.applyKickApprove(lobby3, "capB", open);
  A("a previously kicked player never comes back as the replacement", out3.replacement && out3.replacement.id === "w3");

  const lobby4 = mk(); I.applyKickPropose(lobby4, "capA", "p7");
  const out4 = I.applyKickApprove(lobby4, "capB", [{ id: "p3", name: "P3", pos: "C" }, { id: "w2", name: "RightPos", pos: "C" }]);
  A("someone already in this lobby is skipped", out4.replacement && out4.replacement.id === "w2");
}

console.log("\n— an undrafted kick just shrinks the pool");
{
  const lobby = mk({ teams: { A: ["capA"], B: ["capB"] },
    order: ["A","B","B","A","A","B","B","A","A","B"], pickIndex: 2, turn: "B" });
  lobby.status = "drafting";
  I.applyKickPropose(lobby, "capA", "p7");
  const out = I.applyKickApprove(lobby, "capB", []);
  A("no team surgery when the target was undrafted", !out.side && out.state.teams.A.length === 1 && out.state.teams.B.length === 1);
  A("draft state untouched", out.state.turn === "B" && out.state.pickIndex === 2);
}

console.log("\n— the import matcher refuses to guess");
{
  const lob = (id, ids) => ({ id, thread_id: "t" + id, status: "done", state: { signups: ids.map((x) => ({ id: x, pos: "C" })) } });
  const A12 = ["a1","a2","a3","a4","a5","a6","a7","a8","a9","a10","a11","a12"];
  const B12 = ["b1","b2","b3","b4","b5","b6","b7","b8","b9","b10","b11","b12"];
  const hit = P.matchLobbyForImport([lob("A", A12), lob("B", B12)], ["a1","a2","a3","a4","a5","a6","a7"]);
  A("seven of twelve matches the right lobby", hit && hit.lobby.id === "A" && hit.overlap === 7);
  A("five of twelve is below the bar", P.matchLobbyForImport([lob("A", A12)], ["a1","a2","a3","a4","a5"]) === null);
  const shared = ["a1","a2","a3","a4","a5","a6"];
  const tie = P.matchLobbyForImport([lob("A", A12), lob("B", [...shared, "x7","x8","x9","x10","x11","x12"])], shared);
  A("a tie between two lobbies means DO NOTHING", tie === null);
  A("an empty lobby list matches nothing", P.matchLobbyForImport([], A12) === null);
  const better = P.matchLobbyForImport(
    [lob("A", A12), lob("B", ["a1","a2","a3","a4","a5","a6","b7","b8","b9","b10","b11","b12"])],
    ["a1","a2","a3","a4","a5","a6","a7","a8"]);
  A("a strictly better overlap wins over a partial one", better && better.lobby.id === "A" && better.overlap === 8);
}


console.log("\n— /join itself renews an existing spot (the warning's promise)");
{
  const MIN = 60000;
  let OPEN = null; const patches = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url), m = opts.method || "GET";
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (u.includes("/rest/v1/lfg_lobbies") && m === "GET") return J(OPEN ? [OPEN] : []);
    if (u.includes("/rest/v1/lfg_lobbies") && m === "PATCH") {
      const body = JSON.parse(opts.body); patches.push(body);
      Object.assign(OPEN, body);
      return J([OPEN]);   // return=representation -> CAS won
    }
    return J([]);
  };
  const ix = (uid) => ({ channel_id: "chan", member: { user: { id: uid, username: "U" } } });
  const sheet = () => ({ id: "OL", status: "open", channel_id: "chan", updated_at: new Date(Date.now() - 40 * MIN).toISOString(),
    state: { signups: [{ id: "me", name: "Me", pos: "C", at: new Date(Date.now() - 28 * MIN).toISOString(), warned: true },
                       { id: "other", name: "O", pos: "G", at: new Date(Date.now() - 2 * MIN).toISOString() }],
             captains: [], teams: { A: [], B: [] } } });

  OPEN = sheet(); patches.length = 0;
  const res = JSON.parse((await I.handleJoin(ix("me"))).body);
  const saved = patches.find((p) => p.state);
  const meRow = saved && saved.state.signups.find((x) => x.id === "me");
  A("the renewal is WRITTEN, not just displayed", !!meRow, patches.length + " patches");
  A("the clock is fresh", meRow && (Date.now() - Date.parse(meRow.at)) / MIN < 0.2);
  A("the warned flag is cleared for the next cycle", meRow && meRow.warned === undefined);
  A("position untouched", meRow && meRow.pos === "C");
  A("the other player's clock is untouched", saved && (Date.now() - Date.parse(saved.state.signups.find((x) => x.id === "other").at)) / MIN > 1.5);
  A("the reply SAYS it renewed", /Spot renewed/.test(JSON.stringify(res.data.embeds)));
  A("the reply is ephemeral", (res.data.flags & 64) === 64);
  A("the picker still offers a move", JSON.stringify(res.data.components).includes("lfg:join:chan:"));

  OPEN = sheet(); patches.length = 0;
  const res2 = JSON.parse((await I.handleJoin(ix("stranger"))).body);
  A("someone NOT on the sheet gets the plain picker", patches.length === 0 && /Pick your position/.test(JSON.stringify(res2.data.embeds)));

  OPEN = null; patches.length = 0;
  const res3 = JSON.parse((await I.handleJoin(ix("me"))).body);
  A("no open sheet -> plain picker, no writes", patches.length === 0 && !!res3.data.components);

  // CAS permanently lost: never claim a renewal that didn't persist
  OPEN = sheet();
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url), m = opts.method || "GET";
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (u.includes("/rest/v1/lfg_lobbies") && m === "GET") return J([OPEN]);
    if (u.includes("/rest/v1/lfg_lobbies") && m === "PATCH") return J([]);   // 0 rows = CAS lost
    return J([]);
  };
  const res4 = JSON.parse((await I.handleJoin(ix("me"))).body);
  A("a lost CAS never claims a renewal", !/Spot renewed/.test(JSON.stringify(res4.data.embeds)));
  globalThis.fetch = realFetch;
}


console.log("\n— /delete: a majority of the lobby, nothing less");
{
  const lobby = mk();
  A("a stranger cannot vote", !!I.applyDeleteVote(lobby, "stranger").error);
  let out = I.applyDeleteVote(lobby, "capA");
  A("first vote counts 1 of 7", out.votes === 1 && out.needed === 7 && !out.closed);
  out = I.applyDeleteVote(lobby, "capA");
  A("voting twice does not double-count", out.votes === 1 && out.already === true);
  ["capB","p3","p4","p5","p6"].forEach((u) => { out = I.applyDeleteVote(lobby, u); });
  A("six of twelve is not a majority", out.votes === 6 && !out.closed);
  out = I.applyDeleteVote(lobby, "p7");
  A("the seventh vote closes the lobby", out.votes === 7 && out.closed === true);

  const short = mk(); short.state.signups = short.state.signups.slice(0, 11);   // one kicked, 11 left
  let o2 = null; ["capA","capB","p3","p4","p5"].forEach((u) => { o2 = I.applyDeleteVote(short, u); });
  A("majority tracks the CURRENT roster (11 -> 6 needed)", o2.needed === 6 && !o2.closed);
  o2 = I.applyDeleteVote(short, "p6");
  A("...and six closes an 11-player lobby", o2.closed === true);

  const purge = mk(); I.applyDeleteVote(purge, "p3");
  purge.state.signups = purge.state.signups.filter((x) => x.id !== "p3");        // voter got kicked
  const o3 = I.applyDeleteVote(purge, "capA");
  A("a kicked player's vote dies with them", o3.votes === 1);
}

console.log("\n— captains' twins auto-land on the opposite team");
{
  const s = mk().state; s.teams = { A: [], B: [] };
  I.startDraft(s, "capA", "p12");                    // capA is a C, p12 is a G
  A("the other C starts on Team B", s.teams.B.includes("p7"), JSON.stringify(s.teams));
  A("the other G starts on Team A", s.teams.A.includes("capB") && s.teams.A.length === 2, JSON.stringify(s.teams));
  const s2 = mk().state; s2.teams = { A: [], B: [] };
  I.startDraft(s2, "capA", "p7");                    // BOTH captains are centers
  A("same-position captains place no twins", s2.teams.A.length === 1 && s2.teams.B.length === 1);
}

console.log("\n— one of each position per team, and the draft always completes");
{
  const s = mk().state; s.teams = { A: [], B: [] };
  I.startDraft(s, "capA", "p12");                    // C captain vs G captain; twins p7->B, capB(G)->A
  // run the whole draft greedily-legal, probing every illegal pick along the way
  let guard = 0;
  while (guard++ < 20) {
    const cur = s.turn === "A" ? "capA" : "p12";
    const posOf = {}; s.signups.forEach((x) => { posOf[x.id] = x.pos; });
    const filled = s.teams[s.turn].map((id) => posOf[id]);
    const pool = s.signups.filter((x) => x.id !== "capA" && x.id !== "p12" &&
      !s.teams.A.includes(x.id) && !s.teams.B.includes(x.id));
    const illegal = pool.find((x) => filled.includes(x.pos));
    if (illegal) {
      const ref = I.applyPick({ id:"L", status:"drafting", state: s }, cur, illegal.id);
      A("a duplicate-position pick is refused (" + illegal.pos + ")", !!ref.error);
    }
    const legal = pool.find((x) => !filled.includes(x.pos));
    if (!legal) break;
    const out = I.applyPick({ id:"L", status:"drafting", state: s }, cur, legal.id);
    if (out.error) { A("legal pick unexpectedly refused", false, out.error); break; }
    if (out.status === "server") break;
  }
  const posOf = {}; s.signups.forEach((x) => { posOf[x.id] = x.pos; });
  const sig = (side) => s.teams[side].map((id) => posOf[id]).sort().join(",");
  A("Team A ends with one of every position", sig("A") === "C,G,LD,LW,RD,RW", sig("A"));
  A("Team B ends with one of every position", sig("B") === "C,G,LD,LW,RD,RW", sig("B"));
  A("everyone is on a team", s.teams.A.length === 6 && s.teams.B.length === 6);
}


/* v6.03: a kick with nobody waiting at that position leaves ONE player there, so one side can never fill it. The snake
   order then handed the clock to a captain with nobody they could take: a pick menu with no options, which Discord
   refuses, and the draft stopped for good. The turn now goes to the next side that can pick, and the draft ends when
   nobody can. Each case below reproduced the dead end before the fix. */
console.log("\n# a kick with nobody waiting never leaves a captain with nothing to pick");
{
  const twelve = () => ["C", "LW", "RW", "LD", "RD", "G"].flatMap((k) => [1, 2].map((n) => ({ id: k + n, name: k + n, pos: k })));
  const fresh = () => { const lobby = { id: "LK", status: "drafting", state: { signups: twelve(), captains: [], teams: { A: [], B: [] } } };
    I.startDraft(lobby.state, "C1", "LW1"); return lobby; };            // C1 Home, LW1 Away; twins C2 -> Away, LW2 -> Home
  const cap = (s) => (s.turn === "A" ? s.captains[0] : s.captains[1]);
  const menu = (lobby) => { const v = I.draftView(lobby); const sel = (v.components[0] && v.components[0].components[0]) || null; return sel ? sel.options : null; };
  const kick = (lobby, id) => { I.applyKickPropose(lobby, "C1", id); const out = I.applyKickApprove(lobby, "LW1", []); if (out.status) lobby.status = out.status; return out; };
  const pick = (lobby, id) => I.applyPick(lobby, cap(lobby.state), id);

  /* the verifier's case: G2 kicked before a pick, Away fills up first, and the order gives Away the next turn */
  {
    const lobby = fresh();
    kick(lobby, "G2");
    let out = null;
    for (const id of ["G1", "RW1", "LD1", "RW2", "LD2", "RD1"]) { out = pick(lobby, id); if (out.error) break; }
    A("six legal picks go through", out && !out.error, out && out.error);
    A("the draft goes on while a player is left", out && out.status === "drafting" && I.remainingPool(lobby.state).length === 1);
    const opts = menu(lobby);
    A("the captain on the clock has somebody to pick (never an empty menu)", !!opts && opts.length >= 1, JSON.stringify(opts));
    A("...and it is Home, who still needs a Right Defense", lobby.state.turn === "A" && opts && opts[0].value === "RD2");
    out = pick(lobby, "RD2");
    A("the last pick ends the draft", out && !out.error && out.status === "server");
    A("Away plays one short, with no Goaltender", lobby.state.teams.A.length === 6 && lobby.state.teams.B.length === 5);
  }
  /* the kick itself empties the board: the draft is over, it does not wait on a pick that cannot be made */
  {
    const lobby = fresh();
    for (const id of ["RW1", "RW2", "LD1", "LD2", "RD1", "RD2", "G1"]) pick(lobby, id);
    A("Home is on the clock with one Goaltender left", lobby.state.turn === "A" && I.remainingPool(lobby.state).map((x) => x.id).join() === "G2");
    const out = kick(lobby, "G2");
    A("kicking the last player on the board ends the draft", !out.error && out.status === "server" && lobby.status === "server");
  }
  /* the kick takes the only player the side on the clock could pick: the clock moves to the side that still can */
  {
    const lobby = fresh();
    for (const id of ["G1", "RW1", "LD1", "RW2", "LD2", "RD1"]) pick(lobby, id);   // no kick yet: Away is up and needs only G2
    A("Away is on the clock needing a Goaltender", lobby.state.turn === "B" && menu(lobby).map((o) => o.value).join() === "G2");
    const out = kick(lobby, "G2");
    A("the kick hands the clock to Home, who can still pick", !out.error && out.status === "drafting" && lobby.state.turn === "A" && menu(lobby).map((o) => o.value).join() === "RD2");
  }
  /* a draft nobody was kicked from still runs in the snake order */
  {
    const lobby = fresh();
    const turns = [];
    for (const id of ["RW1", "RW2", "LD1", "LD2", "RD1", "RD2", "G1", "G2"]) { turns.push(lobby.state.turn); pick(lobby, id); }
    A("a full draft keeps the snake order", turns.join("") === "ABBAABBA" && lobby.status === "server", turns.join(""));
  }
  /* a card is never sent with an empty menu, whatever state reaches it */
  {
    const lobby = fresh();
    lobby.state.signups = lobby.state.signups.filter((x) => x.id === "C1" || x.id === "LW1" || x.id === "C2" || x.id === "LW2");
    const v = I.draftView(lobby);
    A("a draft card with nobody to pick carries no menu", !JSON.stringify(v.components).includes('"options":[]'), JSON.stringify(v.components));
  }
  /* through the real handler: the approval saves the settled turn and its reply carries a menu that works */
  {
    const realFetch = globalThis.fetch;
    let ROOM = null; const patches = [];
    globalThis.fetch = async (url, opts = {}) => {
      const u = String(url), m = opts.method || "GET";
      const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
      if (u.includes("/rest/v1/lfg_lobbies?id=eq.LK") && m === "GET") return J([ROOM]);
      if (u.includes("/rest/v1/lfg_lobbies") && m === "PATCH") { patches.push(JSON.parse(opts.body)); return J([ROOM]); }
      return J([]);                                   // nobody on the #drop-ins sheet, no EA names
    };
    const approve = async () => JSON.parse((await I.handleComponent({ type: 3, guild_id: "g", channel_id: "room",
      member: { user: { id: "LW1", username: "U" } }, data: { custom_id: "lfg:kickok:LK" } })).body);
    const room = (picks) => { const lobby = fresh(); for (const id of picks) pick(lobby, id);
      I.applyKickPropose(lobby, "C1", "G2"); return { ...lobby, updated_at: "t0", channel_id: "chan" }; };

    ROOM = room(["G1", "RW1", "LD1", "RW2", "LD2", "RD1"]); patches.length = 0;
    let res = await approve();
    const sel = (((res.data.components || [])[0] || {}).components || [])[0];
    A("the handler saves the draft with the clock on Home", patches.length === 1 && patches[0].status === "drafting" && patches[0].state.turn === "A");
    A("...and its reply carries the live pick menu", !!sel && sel.custom_id === "lfg:pick:LK" && sel.options.map((o) => o.value).join() === "RD2", JSON.stringify(res.data.components));
    A("...under the line that says the lobby plays one short", /plays one short/.test(res.data.content || ""));

    ROOM = room(["RW1", "RW2", "LD1", "LD2", "RD1", "RD2", "G1"]); patches.length = 0;
    res = await approve();
    A("a kick that empties the board saves the server stage", patches.length === 1 && patches[0].status === "server");
    A("...and its reply carries the server veto", (JSON.stringify(res.data.components).match(/lfg:veto:LK:/g) || []).length === I.SERVERS.length);

    ROOM = { ...mk(), id: "LK", updated_at: "t0", channel_id: "chan" };          // the server stage: nothing to settle
    I.applyKickPropose(ROOM, "capA", "p7"); patches.length = 0;
    res = await I.handleComponent({ type: 3, guild_id: "g", channel_id: "room", member: { user: { id: "capB", username: "U" } }, data: { custom_id: "lfg:kickok:LK" } }).then((r) => JSON.parse(r.body));
    A("a kick after the draft keeps the stage and adds no card", patches.length === 1 && patches[0].status === "server" && res.data.components.length === 0 && res.data.embeds.length === 0);
    globalThis.fetch = realFetch;
  }
}


console.log("\n— server veto: Away knocks one out, Home picks from the rest");
{
  const lobby = mk(); lobby.status = "server";     // capA = Home, capB = Away
  A("Home cannot veto", !!I.applyVeto(lobby, "capA", 0).error);
  A("a random player cannot veto", !!I.applyVeto(lobby, "p3", 0).error);
  A("Home cannot pick before the veto", !!I.applyServer(lobby, "capA", 0).error);
  const v = I.applyVeto(lobby, "capB", 1);
  A("Away's veto lands", !v.error && lobby.state.vetoed === 1);
  A("a second veto is refused", !!I.applyVeto(lobby, "capB", 2).error);
  A("Away cannot pick the server", !!I.applyServer(lobby, "capB", 0).error);
  A("Home cannot pick the vetoed server", !!I.applyServer(lobby, "capA", 1).error);
  const pick = I.applyServer(lobby, "capA", 2);
  /* the list is the league's to change (v2.96), so read it rather than pin its names: a pin here
     would fail the next time the commissioner adds or drops a server, which is not a bug */
  A("Home picks from the servers left", !pick.error && pick.status === "done" && lobby.state.server === I.SERVERS[2]);
  A("a 6-digit code drops", /^[0-9]{6}$/.test(String(lobby.state.code)));
  A("the done view names the veto", JSON.stringify(pick.view).includes(`Away vetoed ${I.SERVERS[1]}`));
  A("the veto is recorded by name, not only by index", lobby.state.vetoedName === I.SERVERS[1]);

  const fresh = mk(); fresh.status = "server";
  const stage1 = I.serverView(fresh);
  A("stage one offers a veto button per server", (JSON.stringify(stage1).match(/lfg:veto:/g) || []).length === I.SERVERS.length);
  I.applyVeto(fresh, "capB", 0);
  const stage2 = I.serverView(fresh);
  const s2 = JSON.stringify(stage2);
  A("stage two offers a button per server", (s2.match(/lfg:server:/g) || []).length === I.SERVERS.length);
  A("...with the vetoed one disabled", /vetoed[^}]*"disabled":true/.test(s2) || /"disabled":true/.test(s2));
}


console.log("\n— one game at a time: a mid-game player can't queue for the next");
{
  let ACTIVE = [];   // lobbies in post-fill states
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url), m = opts.method || "GET";
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (u.includes("status=in.(captains,drafting,server,done)") && m === "GET") return J(ACTIVE);
    if (u.includes("/rest/v1/profiles")) return J([{ id: "p" }]);          // has an account
    if (u.includes("/rest/v1/rpc/lfg_open_lobby")) return J([{ id: "OL", status: "open", channel_id: "chan",
      updated_at: new Date().toISOString(), state: { signups: [], captains: [], teams: { A: [], B: [] } } }]);
    if (u.includes("/rest/v1/lfg_lobbies") && m === "PATCH") return J([{ id: "OL" }]);
    return J([]);
  };
  const click = (uid) => ({ type: 3, guild_id: "g", channel_id: "chan",
    channel: { id: "chan", name: "drop-ins" },   /* v4.78: the room is #drop-ins */
    member: { user: { id: uid, username: "U" } },
    data: { custom_id: "lfg:join:chan:C" } });

  ACTIVE = [{ id: "L9", thread_id: "room9", state: { signups: [{ id: "busy", name: "B", pos: "C" }] } }];
  const blocked = JSON.parse((await I.handleComponent(click("busy"))).body);
  A("a player in an unclosed room is refused", /active drop-in game/.test(blocked.data.content || ""), (blocked.data.content || "").slice(0, 60));
  A("...and pointed at their room", /<#room9>/.test(blocked.data.content || ""));

  const free = JSON.parse((await I.handleComponent(click("someoneElse"))).body);
  A("everyone else signs up normally", !/active drop-in game/.test((free.data && free.data.content) || ""));

  ACTIVE = [];
  const after = JSON.parse((await I.handleComponent(click("busy"))).body);
  A("the moment the room closes, they're eligible again", !/active drop-in game/.test((after.data && after.data.content) || ""));
  globalThis.fetch = realFetch;
}

/* v6.03: the room's id was saved only after the how-to was posted, so a how-to post that failed or timed out left the
   lobby row with no room. /captain, /kick and /delete then found no lobby there, and all twelve were held out of /join
   as "in an active drop-in game" for up to 12 hours. The id is saved the moment the room exists, and the how-to is best
   effort (the lobby clock's room card restates the next step). */
console.log("\n# a how-to post that fails cannot strand the twelve");
{
  const realFetch = globalThis.fetch, realErr = console.error;
  const calls = [];
  const board = () => ({ id: "OL", status: "open", channel_id: "chan", updated_at: "t0", state: { captains: [], teams: { A: [], B: [] },
    signups: ["C", "LW", "RW", "LD", "RD", "G"].flatMap((k) => [1, 2].map((n) => ({ id: k + n, name: k + n, pos: k, at: new Date().toISOString() }))).filter((x) => x.id !== "G2") } });
  let howTo = 500;
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url), m = opts.method || "GET";
    const J = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    if (u.includes("/rest/v1/rpc/lfg_open_lobby")) return J([board()]);
    if (u.includes("/rest/v1/rpc/lfg_form_lobby")) return J([{ id: "ROOM1" }]);
    if (u.includes("/rest/v1/profiles")) return J([{ id: "p" }]);
    if (u.includes("/rest/v1/app_config")) return J([{ value: "cat" }]);
    if (u.includes("/rest/v1/lfg_lobbies?id=eq.ROOM1") && m === "PATCH") { calls.push("stash:" + JSON.parse(opts.body).thread_id); return J([{ id: "ROOM1" }]); }
    if (u.endsWith("/guilds/g/channels") && m === "POST") { calls.push("room"); return J({ id: "newroom" }); }
    if (u.endsWith("/channels/newroom/messages") && m === "POST") { calls.push("howto"); return howTo === 200 ? J({ id: "m1" }) : J({ message: "nope" }, howTo); }
    return J([]);
  };
  const join = async () => JSON.parse((await I.handleComponent({ type: 3, guild_id: "g", channel_id: "chan", channel: { id: "chan", name: "drop-ins" },
    member: { user: { id: "G2", username: "G2" } }, data: { custom_id: "lfg:join:chan:G" } })).body);
  const logged = []; console.error = (...a) => logged.push(a.join(" "));
  let res = await join();
  console.error = realErr;
  A("the room id is saved before the how-to is posted", calls.join() === "room,stash:newroom,howto", calls.join());
  A("the twelfth player is still sent to the room", /<#newroom>/.test(JSON.stringify(res.data.embeds)), JSON.stringify(res.data.embeds));
  A("...and the failed how-to is logged, not swallowed", logged.some((l) => /how-to/.test(l) && /ROOM1/.test(l)), logged.join(" | "));
  calls.length = 0; howTo = 200;
  res = await join();
  A("a how-to that posts keeps the same order", calls.join() === "room,stash:newroom,howto" && /<#newroom>/.test(JSON.stringify(res.data.embeds)));
  globalThis.fetch = realFetch;
}

console.log(`\n${ok ? "PASS" : "FAIL"}`);
process.exit(ok ? 0 : 1);
