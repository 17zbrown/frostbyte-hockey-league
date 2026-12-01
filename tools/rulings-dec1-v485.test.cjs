/* v4.85: six rulings the commissioner gave on 2026-12-01, written into the rulebook and the site's wording.
   1. Late forfeit (Rule 3.2): "If the ready party waives the rule and would like to play the late team, they are allowed
      to do so. If the ready party wants to take the forfeit as the rules state, that is their right and they must contact
      staff of their decision in the #management chat or their team's channel under the "Clubs" category on the discord."
   2. Lobby failure (Rule 4.3): "The API can track all results so there is no need to capture evidence."
   4. Appeals (Rule 7.6): "An appeal can be submitted at any point for player discipline but for game decisions, an
      appeal must be submitted within 48 hours of the API's capture of the final score."
   5. Trade block and tampering (Rules 2.3, 2.2): "Players listed on the trade block shall remain private. Clubs may not
      discuss contracts or signings with players on another team. This is Tampering which is strictly prohibited and will
      be faced with discipline from the league office."
   6. Management responsibility (Rule 7.1): "Managers are responsible for their players' actions. If players are acting in
      a manner that warrants discipline from the league office, that player's management staff may be held accountable for
      their actions if it is shown that they were provoking, supporting, or engaging in the activities with the offending
      player(s)."
   Known limit, on purpose: the database's suspension notices still say 48 hours (a migration, held for the commissioner's
   go-ahead), and roster_spots.on_block is still readable in the data (the pages hide it).
   Run: node tools/rulings-dec1-v485.test.cjs */
const fs = require("fs");
const path = require("path");
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
let fails = 0;
function A(name, cond) { if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name); } }

const C = JSON.parse(R("src/live/part3_content.js").replace(/^CG\.CONTENT = /, "").replace(/;\s*$/, ""));
const rb = C.rulebook, secs = {};
rb.chapters.forEach((ch) => ch.sections.forEach((s) => { secs[s.id] = s; }));
const P = (id) => secs[id].paragraphs;

console.log("\n1. Rule 3.2: the club that was ready decides");
A("it may take the forfeit or waive it and play", /the club that was ready may take the game as a forfeit, recorded as a 1-0 win for that club, or may waive the forfeit and play the late club\./.test(P("3.2")[1]));
A("it tells league staff where the ruling says", /must notify league staff of its decision in the management chat of the league Discord or in its own club channel under the Clubs category\./.test(P("3.2")[1]));
A("the decision is that club's alone, lateness penalties included", /belongs to the club that was ready alone\./.test(P("3.2")[3]) && /may likewise waive the penalties owed for lateness, in whole or in part\./.test(P("3.2")[3]));
A("the old staff-only waiver is gone", !/waived by a member of league staff who is not playing in/.test(P("3.2").join(" ")) && !/may not waive it between themselves/.test(P("3.2").join(" ")));
A("a recorded forfeit is still a commissioner's to reverse", /only a commissioner may reverse it or change its score/.test(P("3.2")[3]));
A("the Control Center says the same", /at T\+10 the club that was ready may take the forfeit or play the late club \(Rule 3\.2\)/.test(R("src/s2/js/pages/control.js")));

console.log("\n2. Rule 4.3: no evidence to capture");
A("the league's record is used", /The clubs need not capture evidence: the league's import records every result\./.test(P("4.3")[7]));

console.log("\n4. Rule 7.6: appeals");
A("discipline at any time", /An appeal of discipline imposed on a member may be filed at any time\./.test(P("7.6")[0]));
A("a game decision within 48 hours of the final score", /An appeal of a decision on a game must be filed within forty-eight \(48\) hours of the league's capture of that game's final score\./.test(P("7.6")[0]));
A("each appealed once, and an unappealed game decision is final", /Each sanction or decision may be appealed once\./.test(P("7.6")[0]) && /A decision on a game that is not appealed within the forty-eight \(48\) hour window is final\./.test(P("7.6")[0]));
A("7.2 points at it", /The member may appeal the sanction at any time \(Rule 7\.6\)\./.test(P("7.2")[5]));
{
  const live = R("src/live/part_live.js"), flows = R("src/s2/js/flows.js");
  A("no site copy gives discipline 48 hours any more", !/has 48 hours to appeal|he has 48 hours|appeals within 48 hours|Appeals are due within 48 hours|penalty within 48 hours/.test(live + flows + R("src/live/part9_staffdesks.js") + R("bot/staff-alerts.mjs")));
  A("the Season 2 forms say both clocks", /Discipline may be appealed at any time; a decision on a game within 48 hours of its final score \(Rule 7\.6\)\./.test(flows));
}

console.log("\n5. Rules 2.3 and 2.2: a private trade block, and tampering");
A("a listing is private", /A listing is private to the clubs' front offices and the league office\./.test(P("2.3")[4]) && /A listing is not shown to players or to the public\./.test(P("2.3")[4]));
{
  const prof = R("src/s2/js/pages/profile.js");
  A("the profile and club pages show a listing to front offices and the league office only",
    /function seesBlock\(\) \{ return S2\.has\("office"\) \|\| S2\.has\("staff"\); \}/.test(prof) && /p\.onBlock && seesBlock\(\) \? '<span class="pfx-flag">On the trade block/.test(prof) && /p\.onBlock && seesBlock\(\) \? "On the block"/.test(prof)
    && !/p\.onBlock \? ['"]/.test(prof.replace(/data-act="block"', p\.onBlock \? /g, "")));
  A("no page calls a listing public", !/[Ll]isting is public|one public part of a trade|Trade block · public/.test(prof + R("src/s2/js/pages/hq.js") + R("src/s2/js/trade.js") + R("src/s2/js/pages/tradebuild.js") + R("src/live/part_live.js")));
  A("the Discord channel is still management only", /const CHANNEL_AUDIENCE = \{ "trade-block": mgmtRoleIds \};/.test(R("jobs/discord-sync.js")));
}
for (const [k, t] of [["basic", P("2.2")[1]], ["full", secs["2.2"].full[1]]]) {
  A("tampering covers contract and signing talks (" + k + ")", /Tampering is prohibited and is subject to discipline by the league office under Chapter 7\./.test(t) && /includes any discussion of a contract or a signing between a club and a player on another club's roster\./.test(t));
}

console.log("\n6. Rule 7.1: management answers for its players");
A("stated, with the three grounds", /A club's management is responsible for the conduct of its players\./.test(P("7.1")[2]) && /may also be disciplined if it is shown that they provoked, supported or took part in that conduct\./.test(P("7.1")[2]));
A("Rule 7.4 stays repealed (v4.80)", !/dangerous contact/i.test(JSON.stringify(secs["7.4"] || {})) || /repealed/i.test(JSON.stringify(secs["7.4"])));

console.log("\n— the changelog and the house style");
{
  const e = rb.changelog.find((c) => c.version === "4.85");
  A("4.85 has its entry, naming the six rules", !!e && ["3.2", "7.6", "2.3", "2.2", "4.3", "7.1"].every((r) => e.items.some((i) => i.indexOf("Rule " + r) === 0)));
  const changed = JSON.stringify([e, P("3.2"), P("7.6"), P("2.3")[4], P("2.2")[1], P("4.3")[7], P("7.1")[2]]);
  A("no dash as punctuation and no gendered pronoun", !/[—–]| - /.test(changed) && !/\b(he|his|him|she|her|hers)\b/i.test(changed));
}

console.log(fails ? "\n" + fails + " FAILED" : "\nall passed");
process.exit(fails ? 1 : 0);
