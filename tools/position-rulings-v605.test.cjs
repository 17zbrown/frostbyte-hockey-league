/* v5.84 (2026-12-17): there is no position lock, and the training camp request rules say when they bind.
   The commissioner's rulings of 2026-12-17 (relayed by Main Channel):
   1. "remember, there is no position lock, so any player can play any position at the end of the day, so even if both team
      goalies do no have availability to play, someone else on the roster can still play goalie. The rule is only that if
      you do not play the game in your position group, the game will not count as a playoff eligibility game, however the
      game would still count towards your stats."
   2. "A team MUST play a roster player over a training camp player regardless of position as long as they are available."
   The rulebook session drafted eighteen edits and nine questions for approval (Main Channel's notes folder,
   position-lock-rulings-2026-12-17.md). The commissioner approved them on 2026-12-17: "Approve all (a)", option (a) on
   every question: the lock is deleted from the book, not kept as a season setting (Q1); a breach of ruling 2 is a matter
   for the league office under Chapter 7, not an ineligible lineup (Q2); the request limit counts the answers given when
   the request is made (Q3); a late Available answer binds until the game is played (Q4, Q9; shipped as v5.82); the
   goaltender exemption of Rule 8.3 stays (Q5); Rule S2.7's expectation stays (Q6); a line played outside the member's
   group is credited like any other (Q7, the unrequested camp player alert's release); award eligibility reads Rule 8.3
   in full (Q8). An adversarial check of the merge found that Rule 5.3 paragraphs 1 and 2 still called a late change
   free and unreviewed when it sat an available rostered player for a camp player; the commissioner approved edits 19 and
   20 the same evening: "Approve 19 and 20". This file pins:
   1. The twenty edits in the rendered book (basic format, chapters in force): each new text present in its section,
      each old text gone, and no paragraph, title or introduction left that speaks of a position lock, an emergency
      goaltender, a club unable to ice a goaltender or a roster that must include one. Also Rule 6.1's sentence on the
      restart, which carries the commissioner's ruling of 2026-12-21 into one more copy (not one of the twenty edits).
   2. The Season 2 site's copy of the book (src/s2/js/rulebook.js).
   3. The playoff eligibility floor counts games at the signed-up group, as the database does (the Season 2 model, run on a
      made-up league); a count that started over is read only in a season with the market, and Team HQ's floor captions
      name a group only there (the check of the rebase onto v5.99, 2026-12-22).
   4. The notices a club's seats read (sql/2026-12-17-lock-notice-wording-v605.sql, applied 2026-12-17).
   5. The site counts "eligible" rostered players, as edit 17 to Rule S2.5 does.
   6. The lineup-change notice's full condition and window, and the announcements' condition
      (sql/2026-12-17-lock-notice-conditions-v605.sql, applied 2026-12-18, after the adversarial review).
   7. Award eligibility reads Rule 8.3 in full (Q8; sql/2026-12-17-award-eligible-deadline-v605.sql).
   8. The lock switch is retired (code item 6; sql/2026-12-17-position-lock-retired-v605.sql).
   9. Both late-change notes say nothing is owed only within Rule 5.3's conditions (edits 19 and 20;
      sql/2026-12-17-lock-notice-order-v605.sql).
   10. The changelog entry, found by its version. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

/* the approved edits, byte for byte as the commissioner approved them (kind: sentence = old replaced by new inside one
   paragraph of the section, "" deletes it; paragraph-replace = the paragraph that began with old is now exactly new;
   paragraph-delete = the paragraph that began with old is gone). n is the edit's number in the approved list. */
/* v6.14 (audit of 2026-12-22, rulesB-7-companion): edit 20 (Rule 5.3) names the page as the site does. Its new text reads
   "it is marked in the game's Game Center." where the approved text read "it is marked on the game's matchup page."
   A page name only: every other word of edit 20 is as the commissioner approved it ("Approve 19 and 20"). */
/* v6.14 (audit of 2026-12-22, rulesA-6): edit 14 (Rule 0.8) names the page as the site does. Its new text reads "appears
   on the Season page, and Team HQ" where the approved text read "appears on the Seasons page, and Team HQ". The entry
   now differs from the approved text by the page name only: every other word of edit 14 is as the commissioner
   approved it ("Approve all (a)"). Its old text is left as it was, so the check now also holds that the old sentence
   with "Seasons page" is gone from Rule 0.8 and from the Season 2 site's copy. */
const EDITS = [ { "n": 1, "id": "2.1", "kind": "sentence", "old": "Where a club may dress each of those players is governed by the position lock of the next paragraph.", "new": "A club may dress any of those players at any position, goal included, as the next paragraph provides." }, { "n": 2, "id": "2.1", "kind": "sentence", "old": "The active roster must at all times hold enough eligible players to ice a full six-on-six lineup, including a goaltender.", "new": "The active roster must at all times hold enough eligible players to ice a full six-on-six lineup." }, { "n": 3, "id": "2.1", "kind": "paragraph-replace", "old": "Every active-roster player is assigned a position: center, left wing, right wing, left defense, right defense or goaltender. Whether that assignment governs", "new": "Every active-roster player is assigned a position: center, left wing, right wing, left defense, right defense or goaltender. The assignment places the player in a position group (forward, defense or goaltender) for the composition of the roster under the preceding paragraph, and it does not limit where the player may be dressed: any player on a club's roster may be dressed at any position, goal included. A game that a player plays outside their signed-up position group counts toward their statistics like any other game (Rule 6.1), but it does not count toward the playoff eligibility floor (Rules 8.3 and S2.7)." }, { "n": 4, "id": "2.4", "kind": "sentence", "old": "(Rule S2.4), including an emergency goaltender for a club unable to ice a goaltender through no fault of its own.", "new": "(Rule S2.4)." }, { "n": 5, "id": "4.2", "kind": "sentence", "old": "Where the position lock is in force (Rule 2.1), a player on a club's active roster who appears in a box score at a position outside their position group is also notified and referred; a training camp pool player fills any position (Rule S2.5). The check is made by group, because the game does not report which side a defenseman played.", "new": "" }, { "n": 6, "id": "4.5", "kind": "sentence", "old": "Every player dresses on a legal build for their position and keeps their X-Factors within the restrictions of this rule.", "new": "Every player dresses on a legal build for the position they play and keeps their X-Factors within the restrictions of this rule." }, { "n": 7, "id": "4.6", "kind": "sentence", "old": "their accepted request for the game (Rule S2.5), their position group under Rule 2.1, and the lineup they were filed on under Rule 5.3.", "new": "their accepted request for the game (Rule S2.5), and the lineup they were filed on under Rule 5.3." }, { "n": 8, "id": "5.2", "kind": "sentence", "old": "is not under suspension (the league's lineup tools refuse a suspended player, Rule 7.2), is dressed at a position permitted by Rule 2.1, is within the series limits", "new": "is not under suspension (the league's lineup tools refuse a suspended player, Rule 7.2), is within the series limits" }, { "n": 9, "id": "5.2", "kind": "sentence", "old": "While the position lock is lifted (Rule 2.1), any player may be dressed at any position, goal included, and the positions a player lists are preferences rather than limits.", "new": "Any player may be dressed at any position, goal included, and the positions a player lists are preferences rather than limits (Rules 2.1 and S2.5)." }, { "n": 10, "id": "5.2", "kind": "paragraph-delete", "old": "Where the position lock is in force (Rule 2.1), position assignment operates by group: a rostered forward may be dressed", "new": "" }, { "n": 11, "id": "5.3", "kind": "sentence", "old": "(Rule S2.5), or who, where the position lock is in force, appears outside their position group, is reported automatically to the league office and dealt with under Rules 4.2, 2.1 and 5.2 as the case requires.", "new": "(Rule S2.5) is reported automatically to the league office and dealt with under Rules 4.2 and 5.2 as the case requires." }, { "n": 12, "id": "10.1", "kind": "sentence", "old": "the size and composition of the active roster (the total a club may carry and the minimum number of forwards, defensemen and goaltenders it must carry), the number of draft rounds, and whether the position lock is in force.", "new": "the size and composition of the active roster (the total a club may carry and the minimum number of forwards, defensemen and goaltenders it must carry) and the number of draft rounds." }, { "n": 13, "id": "10.1", "kind": "sentence", "old": "“Position lock” means the season setting under which an active-roster player may be dressed only within their own position group (Rule 2.1); where it is not in force, any rostered player may be dressed at any position.", "new": "" }, { "n": 14, "id": "0.8", "kind": "sentence", "old": "The floor in force appears on the Seasons page, and Team HQ tracks every player against it through the season.", "new": "Only games played at a player's signed-up position group (forward, defense or goaltender) count toward the floor (Rule 8.3), and a game played outside that group still counts toward the player's statistics (Rule 6.1). The floor in force appears on the Season page, and Team HQ tracks every player against it through the season." }, { "n": 15, "id": "2.9", "kind": "sentence", "old": "at their assigned position group (Rules 8.3 and S2.7).", "new": "at their signed-up position group (Rules 8.3 and S2.7)." }, { "n": 16, "id": "8.3", "kind": "sentence", "old": "Only games played at the player's signed-up position group count toward the floor (Rule S2.7).", "new": "A game that a player plays outside their signed-up position group (forward, defense or goaltender) still counts toward the player's statistics (Rule 6.1), but only games played at the player's signed-up position group count toward the floor (Rule S2.7)." }, { "n": 17, "id": "S2.5", "kind": "sentence", "old": "; a pool player may therefore be requested only for a game in which fewer than six (6)", "new": "; a pool player may be requested only for a game in which, when the request is made, fewer than six (6)" }, { "n": 18, "id": "S2.5", "kind": "sentence", "old": "of the club's eligible rostered players have said they are available. In the training camp channel", "new": "of the club's eligible rostered players have said they are available. A club that breaks either condition, whether before or after the lineup locks (Rule 5.3), is dealt with by the league office under Chapter 7, and its lineup is not for that reason ineligible under Rule 5.2. In the training camp channel" } , { "n": 19, "id": "5.3", "kind": "sentence", "old": "provided the player brought in is on that club's roster or is a training camp pool player who has accepted the club's request for that game (Rule S2.5) and the lineup remains eligible under Rule 5.2.", "new": "provided the player brought in is on that club's roster or is a training camp pool player who has accepted the club's request for that game (Rule S2.5), the lineup remains eligible under Rule 5.2, and, where a training camp pool player is in the lineup, every eligible rostered player who has said they are available for that game is dressed in it (Rule S2.5)." }, { "n": 20, "id": "5.3", "kind": "paragraph-replace", "old": "A change made after the lock carries no penalty.", "new": "A change made after the lock within those conditions carries no penalty. It is, however, reported automatically and at once to the opposing club's front office, on the site and in its club room, naming the players removed and the players added, and it is marked in the game's Game Center. A club that changes its lineup after the lock within those conditions does nothing irregular and is not reviewed for the change; a change that leaves out an eligible rostered player who has said they are available while a training camp pool player plays is dealt with by the league office under Chapter 7 (Rule S2.5)." } ];

console.log("1. The twenty edits in the rendered book");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const chapters = ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved);
const book = chapters.flatMap((ch) => ch.sections);
const secOf = (sid) => book.find((x) => x.id === sid) || { paragraphs: [] };
const text = (sid) => (secOf(sid).paragraphs || []).join(" ");
for (const e of EDITS) {
  const t = text(e.id), ps = secOf(e.id).paragraphs || [];
  if (e.kind === "paragraph-replace") {
    A("edit " + e.n + " (Rule " + e.id + "): the paragraph reads as approved", ps.filter((p) => p === e.new).length === 1 && !ps.some((p) => p.indexOf(e.old) === 0), t);
  } else if (e.kind === "paragraph-delete") {
    A("edit " + e.n + " (Rule " + e.id + "): the paragraph is gone", !ps.some((p) => p.indexOf(e.old) === 0), t);
  } else if (!e.new) {
    A("edit " + e.n + " (Rule " + e.id + "): the sentence is gone", count(t, e.old) === 0, t);
  } else {
    A("edit " + e.n + " (Rule " + e.id + "): the new text is there once" + (e.new.indexOf(e.old) >= 0 ? "" : ", the old text gone"),
      count(t, e.new) === 1 && (e.new.indexOf(e.old) >= 0 || count(t, e.old) === 0), t);
  }
}
const words = chapters.map((ch) => [ch.title, ch.intro].concat(ch.sections.map((s) => [s.title, s.intro].concat(s.paragraphs || []).join(" "))).join(" ")).join(" ");
A("no paragraph, title or introduction in force speaks of a position lock, an emergency goaltender, a club unable to ice a goaltender or a roster including one",
  !/position lock|emergency goaltender|unable to ice|including a goaltender/i.test(words), (words.match(/.{80}(position lock|emergency goaltender|unable to ice|including a goaltender).{80}/i) || [""])[0]);
A("v5.80's statements of ruling 2 stay: Rule 5.1 paragraph 3 and Rule 5.3 paragraph 4",
  count(text("5.1"), "takes precedence in that game over any training camp pool player, whatever the positions of either (Rule S2.5)") === 1 &&
  count(text("5.3"), "The pool player may be dressed only when every one of the club") === 1, text("5.3"));
A("every new text keeps the house rules: no dashes, no spaced hyphens", EDITS.every((e) => !DASHES.test(e.new) && !/ - /.test(e.new)));
/* v5.84 (the check of the rebase onto v5.99, 2026-12-22): Rule 6.1 counted every game at the signed-up group toward the
   floor and said nothing of the restart the commissioner ruled on 2026-12-21 ("If a player changes position, their playoff
   eligibility game counter should reset for their new position."), which Rules 2.9, 8.3 and S2.7 state. It now carries it
   in a sentence of its own, so the sentence tools/two-role-lines-v411.test.cjs pins stays whole */
const R61 = "except that only a game played at the player's signed-up position group counts toward the playoff eligibility floor (Rule S2.7). After a change of position group, only such a game whose scheduled puck drop falls after the change counts toward the floor (Rule 2.9).";
A("Rule 6.1 carries the restart of 2026-12-21 (Rule 2.9) right after its floor clause, once, in plain punctuation",
  count(text("6.1"), R61) === 1 && count(text("6.1"), "(Rule 2.9)") === 1 && !DASHES.test(R61), text("6.1").slice(-900));

console.log("\n2. The Season 2 site's copy of the book");
const s2rb = R("src/s2/js/rulebook.js");
A("src/s2/js/rulebook.js carries every new text and none of the deleted ones",
  EDITS.every((e) => !e.new || s2rb.indexOf(JSON.stringify(e.new).slice(1, -1)) >= 0) &&
  EDITS.filter((e) => e.kind !== "paragraph-replace" && e.new.indexOf(e.old) < 0).every((e) => s2rb.indexOf(JSON.stringify(e.old).slice(1, -1)) < 0),
  EDITS.filter((e) => e.new && s2rb.indexOf(JSON.stringify(e.new).slice(1, -1)) < 0).map((e) => e.n).join(","));
A("...and Rule 6.1's restart sentence", count(s2rb, JSON.stringify(R61).slice(1, -1)) === 1);

{
  console.log("\n3. The Season 2 site counts the playoff floor at the signed-up group (code item 9)");
  /* v5.84 (code item 9 of the 2026-12-17 position rulings; edit 15, Rule 2.9 para 3): the site counts what the database
     counts. public._registered_group (the sign-up, else the roster spot, else the latest archived spot) and
     public.playoff_eligibility_gp (regular-season finals, not voided; in goal by is_goalie, else D, LD or RD as defense and
     any other position as forward; public.regular_gp without the market) are pinned in their SQL record by
     tools/s2-playoff-rules-v461.test.cjs, and public.player_playoff_floor prorates on the club the player is on now. The
     model is built on a made-up league, as tools/site-season-v525.test.cjs builds it: X is rostered at left defense and
     signed up at center, V rostered at center and signed up at right defense, Y a goaltender with one night skating, Z was
     removed (last stint at right defense) and never signed up, W has a line and no sign-up, spot or stint, and T was placed
     late at BOS and traded to OTT. Game 5 is voided and game 6 not played yet. Q, like X, is rostered at left defense and
     signed up at center, and their count started over at 00:00 UTC on 2026-12-19, between games 1 and 2 */
  const fid = (k) => "00000000-0000-4000-8000-" + String(k).padStart(12, "0");
  const FCOLS = ["id", "team", "profile_id", "position", "is_goalie", "goals", "assists", "shots", "hits", "pim", "plus_minus", "takeaways", "giveaways",
    "faceoffs_won", "faceoffs_lost", "time_on_ice_seconds", "offense_rating", "defense_rating", "team_play_rating", "passes_completed", "passes_attempted",
    "blocked_shots", "interceptions", "breakaway_shots", "breakaway_saves", "pp_goals", "sh_goals", "gwg", "shot_attempts", "possession_seconds",
    "penalties_drawn", "deflections", "saucer_passes", "poke_checks", "saves", "shots_against", "goals_against", "shutout", "diving_saves",
    "shutout_periods", "pen_shot_saves", "pen_shots_against"];
  const CLUBS = ["BOS", "NYI", "OTT"], X = fid(1), V = fid(2), Y = fid(3), Z = fid(4), W = fid(5), T = fid(6), Q = fid(7);
  let fn_ = 0;
  const fline = (team, pid, pos, goalie) => FCOLS.map((c) => (c === "id" ? fid(5000 + ++fn_) : c === "team" ? team : c === "profile_id" ? pid : c === "position" ? pos : c === "is_goalie" ? !!goalie : 0));
  const fgame = (k, home, away, day, status, voided) => ({ id: fid(200 + k), week: 1, stage: "regular", status: status, home: home, away: away,
    home_team_id: fid(100 + CLUBS.indexOf(home)), away_team_id: fid(100 + CLUBS.indexOf(away)), scheduled_at: "2026-12-" + day + "T02:00:00+00:00",
    home_score: status === "final" ? 3 : null, away_score: status === "final" ? 2 : null, went_ot: false, forfeit: null, voided: !!voided });
  const fbody = (n) => {
    const box = {}, add = (k, l) => { (box[fid(200 + k)] = box[fid(200 + k)] || []).push(l); };
    [[X, "C"], [X, "LW"], [X, "D"], [X, "LD"], [X, "C"], [X, "C"]].forEach((x, i) => add(i + 1, fline("BOS", x[0], x[1])));
    [[V, "C"], [V, "D"], [V, "LD"]].forEach((x, i) => add(i + 1, fline("BOS", x[0], x[1])));
    add(1, fline("NYI", Y, "G", true)); add(2, fline("NYI", Y, "G", true)); add(3, fline("NYI", Y, "C"));
    add(1, fline("NYI", Z, "D")); add(2, fline("NYI", Z, "C")); add(1, fline("NYI", W, "RW"));
    [[Q, "C"], [Q, "LW"], [Q, "LD"], [Q, "C"]].forEach((x, i) => add(i + 1, fline("BOS", x[0], x[1])));
    const spot = (pid, team, pos) => ({ id: fid(300 + CLUBS.indexOf(team)) + pid.slice(-2), team: team, team_id: fid(100 + CLUBS.indexOf(team)), profile_id: pid, position: pos, squad: "pro", status: "active", jersey_number: 9, salary: 750000, origin: "draft", on_block: false, created_at: "2026-12-13T03:00:00+00:00" });
    const stint = (pid, team, pos, from, to) => ({ profile_id: pid, team: team, team_id: fid(100 + CLUBS.indexOf(team)), position: pos, squad: "pro", joined_at: from, left_at: to || null, how_in: "drafted", how_out: to ? "office" : null });
    const signup = (pid, pos) => ({ id: fid(400) + pid.slice(-2), profile_id: pid, gamertag: "P" + pid.slice(-1), status: "assigned", position: pos, created_at: "2026-12-01T00:00:00+00:00", waived_at: null });
    const D13 = "2026-12-13T03:00:00+00:00";
    return { generated: "2026-12-24T20:00:00Z", source: "live", season: n, site_season: n, pulse: null,
      sections: ["league", "teams", "seasons", "config", "games", "box", "pct", "rosters", "ratings", "people", "career", "honors", "tenures", "signups", "suspensions", "draft"],
      league: { leagues: [{ code: "CGHL", name: "Chel Gaming Hockey League", sort_order: 1 }], divisions: [] },
      teams: CLUBS.map((c, i) => ({ id: fid(100 + i), code: c, city: c, name: c, division: null, color: "#123456", color2: "#654321", logo_url: null, founded_season: 1, seasons: [{ n: n, division: null }] })),
      seasons: [{ id: fid(n), number: n, name: "Season " + n, status: "active", format: "basic", weeks: 6, nights_per_week: 3, night_slots: "21:00,21:35,22:10", trade_deadline_week: 4,
        roster_max: 15, salary_cap: 32000000, draft_rounds: 13, playoff_min_gp: 12, skip_holidays: [], playoff_field: 4, quota_min: n >= 2 ? { F: 6, D: 4, G: 1 } : null,
        starts_at: "2026-12-17T02:00:00+00:00", draft_at: "2026-12-13T02:00:00+00:00", owner_app_deadline: null, registration_deadline: null, registration_open: false }],
      config: {}, pct: { min_gp: 6 }, ratings: [], career: {}, honors: [], suspensions: [], draft: {},
      games: [1, 2, 3, 4].map((k) => fgame(k, "BOS", "NYI", 17 + k, "final")).concat([fgame(5, "BOS", "NYI", 22, "final", true), fgame(6, "BOS", "NYI", 23, "scheduled")],
        [11, 12, 13, 14].map((k) => fgame(k, "OTT", "NYI", 13 + k, "scheduled"))),
      box: { cols: FCOLS, byGame: box },
      rosters: { spots: [spot(X, "BOS", "LD"), spot(V, "BOS", "C"), spot(Y, "NYI", "G"), Object.assign(spot(T, "OTT", "C"), { created_at: "2026-12-21T03:00:00+00:00" }), spot(Q, "BOS", "LD")], contracts: [] },
      people: [X, V, Y, Z, W, T, Q].map((p) => ({ id: p, gamertag: "P" + p.slice(-1), role: "member", deleted: false })),
      tenures: [stint(X, "BOS", "LD", D13), stint(V, "BOS", "C", D13), stint(Y, "NYI", "G", D13), stint(Z, "NYI", "RD", D13, "2026-12-20T03:00:00+00:00"),
        stint(T, "BOS", "C", "2026-12-21T03:00:00+00:00", "2026-12-23T03:00:00+00:00"), stint(T, "OTT", "C", "2026-12-23T03:00:00+00:00"), stint(Q, "BOS", "LD", D13)],
      signups: [signup(X, "C"), signup(V, "RD"), signup(Y, "G"), signup(T, "C"), Object.assign(signup(Q, "C"), { counts_from: "2026-12-19T00:00:00+00:00" })] };
  };
  const fbuild = (n) => {
    const c = { console: { log() {}, warn() {}, error: (...a) => c.errors.push(a.join(" ")) }, errors: [], Intl, Date, Math, Object, Array, String, Number, JSON, Set, Map };
    c.window = c; vm.createContext(c); c.S2 = { data: { source: "live", body: fbody(n), archive: null } };
    vm.runInContext(R("src/s2/js/cg-engine.js"), c, { filename: "cg-engine.js" });
    try { vm.runInContext(R("src/s2/js/model.js"), c, { filename: "model.js" }); } catch (e) { c.threw = String(e && e.message || e); }
    return c;
  };
  const F2 = fbuild(2), M2 = F2.S2.M, fl = (pid) => M2.playoffFloor(pid) || {};
  A("the made-up Season 2 league builds with no error", !F2.threw && F2.errors.length === 0, F2.threw || F2.errors.join(" | "));
  A("rostered at left defense, signed up at center: the floor counts the forward games (the sign-up wins), and the roster still counts them as a defenseman",
    fl(X).group === "F" && fl(X).gp === 2 && M2.player(X).unit === "D", JSON.stringify([fl(X).group, fl(X).gp, M2.player(X).unit]));
  A("signed up at right defense, rostered at center: defense is D, LD and RD alike", fl(V).group === "D" && fl(V).gp === 2, JSON.stringify([fl(V).group, fl(V).gp]));
  A("a voided game and a game not yet final count for no one", fl(X).gp === 2 && fl(Y).gp === 2);
  A("a goaltender counts the games in goal, not a night skating", fl(Y).group === "G" && fl(Y).gp === 2, JSON.stringify([fl(Y).group, fl(Y).gp]));
  A("no sign-up and no roster spot: the latest stint gives the group (the archived spot)", fl(Z).group === "D" && fl(Z).gp === 1, JSON.stringify([fl(Z).group, fl(Z).gp]));
  A("no sign-up, spot or stint: no group and no game, as the database counts none", fl(W).group === null && fl(W).gp === 0, JSON.stringify([fl(W).group, fl(W).gp]));
  A("a late placement traded on: prorated on the club they are on now (player_playoff_floor), not the one they left", fl(T).floor === 12 && fl(T).total === 4, JSON.stringify([fl(T).floor, fl(T).total, fl(T).leftAtPlacement]));
  const F1 = fbuild(1), M1 = F1.S2.M;
  A("a season without the market (Season 1) counts every regular-season final with a line, at any position, and names no group (public.regular_gp)",
    !F1.threw && M1.playoffFloor(Y).gp === 3 && M1.playoffFloor(X).gp === 4 && M1.playoffFloor(X).group === null, F1.threw || JSON.stringify([M1.playoffFloor(Y).gp, M1.playoffFloor(X).gp]));
  /* the check of the rebase onto v5.99 (2026-12-22): a count that started over (the sign-up's counts_from, from
     public.playoff_count_starts) is read only in a season with the market, as public.playoff_eligibility_gp reads it. The
     database's trigger has no season check, so a position fixed on a Season 1 row carries the moment too, while Season 1
     counts on through public.regular_gp */
  A("a count that started over: Season 2 counts only the forward games from that moment on, and says the day (Eastern Time)",
    fl(Q).gp === 2 && fl(Q).group === "F" && fl(Q).restarted === "Dec 18", JSON.stringify([fl(Q).gp, fl(Q).group, fl(Q).restarted]));
  A("...a season without the market ignores the moment: every final counts, and nothing says the count started over",
    M1.playoffFloor(Q).gp === 4 && M1.playoffFloor(Q).restarted === null, JSON.stringify([M1.playoffFloor(Q).gp, M1.playoffFloor(Q).restarted]));
  /* ...and Team HQ's floor captions (the roster pane's About text and the ledger's legend) follow M.floorByGroup, the
     model's one test: Season 1's name no group and cite no rule, since its bars count every game */
  const HQS = R("src/s2/js/pages/hq.js"), cut = (a, b) => { const i = HQS.indexOf(a), j = HQS.indexOf(b, i + 1); if (i < 0 || j < 0 || HQS.indexOf(a, i + 1) >= 0) throw new Error("hq.js anchors not found once: " + a); return HQS.slice(i, j); };
  const caps = (m) => {
    const c = { M: m, esc: String, about: (s) => s, capCard: () => "", gaugeCard: () => "", plural: (n, w) => n + " " + w, floorOf: () => ({}), ledgerRow: () => "",
      rosterView: () => ({ n: { pro: { total: 0 } }, pro: [] }), head: (o) => { c.legend = o.p; return ""; } };
    vm.createContext(c);
    vm.runInContext(cut("  function ledgerInner(code) {", "  function ledgerRow(p) {") + cut("  function paneRoster(code) {", "\n  }\n") + "\n  }\nthis.pane = paneRoster(\"BOS\");", c, { filename: "hq.js (paneRoster, ledgerInner)" });
    return c;
  };
  const h1 = caps(M1), h2 = caps(M2);
  A("Team HQ: Season 1's roster caption and ledger legend name no group and cite no rule, as its bars count every game",
    M1.floorByGroup === false && !/signed-up position group|Rule 2\.9|S2\.7/.test(h1.pane + " " + h1.legend)
      && h1.pane.includes("The playoff floor counts every regular-season game a player played, at any position.") && h1.legend.includes("Each player's bar counts every regular-season game they played, at any position, against the playoff floor"),
    JSON.stringify([h1.pane, h1.legend]));
  A("...and Season 2's still name the signed-up group and the restart",
    M2.floorByGroup === true && h2.pane.includes("The playoff floor counts regular-season games at each player's signed-up position group (Rules 8.3 and S2.7) and starts over when that group changes (Rule 2.9).")
      && h2.legend.includes("Each player's bar counts regular-season games at their signed-up position group against the playoff floor"), JSON.stringify([h2.pane, h2.legend]));
}

{
  console.log("\n4. The notices a club's seats read (code item 5): sql/2026-12-17-lock-notice-wording-v605.sql, applied 2026-12-17");
  /* v5.84 (code item 5 of the 2026-12-17 position rulings): four database texts still tied a late change to the player's
     position, or answered a short position group with a camp request. The record patches them in place, on the live
     definitions, before that night's lineup lock. These checks read the record; the live text is the database's */
  const N = R("sql/2026-12-17-lock-notice-wording-v605.sql"), exec = N.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");
  const bs = exec.match(/\$b\$[\s\S]*?\$b\$/g) || [], code = bs.map((b) => b.replace(/\/\*[\s\S]*?\*\//g, "")).join("\n");
  A("the record quotes both rulings and the approval",
    N.includes("remember, there is no position lock, so any player can play any position at the end of the day")
    && N.includes("A team MUST play a roster player over a training camp player regardless of position as long as they are") && N.includes("Approve all"));
  A("before anything changes, each of the four functions must be the definition the record was written against",
    ["0aed176ae7875343683d570cf840a36b", "9736eeaf6a4e8df14b3e7601a06e0dc1", "3185180bd23cb6cc731322519ba9dd6d", "aff30c96060ff16a98e834d87330edee"]
      .every((m) => count(exec, "'" + m + "'") === 1));
  A("eight patches; each anchor must match exactly once, and each function is re-created from its patched text",
    bs.length === 8 && exec.includes("if n <> 1 then raise exception 'v5.84: patch % matches % times in %, expected exactly once'") && count(exec, "    execute d;\n") === 1);
  A("the late-change notice names Rule 5.3's condition: the club's roster, or a camp player who accepted its request (Rules 5.3 and S2.5)",
    code.includes("'so long as each player brought in is on that club''s roster or is a training camp player who accepted its request for this game (Rules 5.3 and S2.5). '"));
  A("after the deadline the seats read what Rules 5.2, 8.3 and S2.5 say, in the same words from both doors",
    count(code, "The club still ices each game from its own players, any six at any position, goal included (Rule 5.2).") === 2
    && count(code, "A game played outside a player''s signed-up position group counts toward their statistics but not toward the playoff eligibility floor (Rule 8.3). A training camp player may be requested only for a game in which fewer than six of the club''s eligible rostered players said Available (Rule S2.5).") === 2);
  A("a lapsed draw says no draw is made after the deadline (Rule S2.4)", code.includes("no draw is made after it (Rule S2.4).'"));
  A("the deadline announcement names edit 17's condition",
    code.includes("a club may still request a training camp pool player for a game in which fewer than six of its eligible rostered players said Available, up to three a night"));
  A("no new text ties a player to a position or answers a short group with a camp request",
    !/own position|in its camp|cover the gap|nightly training camp request|requests cover|may still use up to three/i.test(code));
  A("the self-checks read the code without its comments, so a comment that records a ruling keeps its words",
    exec.includes("code := regexp_replace(regexp_replace(r.prosrc, '/\\*.*?\\*/', '', 'g'), '--[^\\n]*', '', 'g');"));
  A("...and raise unless the ACL, SECURITY DEFINER, each search_path and the trigger binding are as they were",
    exec.includes("'{postgres=X/postgres,service_role=X/postgres}'") && exec.includes("lost SECURITY DEFINER") && exec.includes("search_path changed")
    && exec.includes("check_roster_minimums_trg no longer calls public.check_roster_minimums()"));
  A("rehearsed in one transaction rolled back by a closing raise, with nothing left behind",
    N.includes("Result: REHEARSAL OK: T1 (all four re-created, self-checks passed) new md5s") && N.includes("nothing stuck."));
  A("applied before the night's lineup lock; the grant audit's two rows are v5.85's private columns, and zero rows with its copy",
    N.includes("Applied as migration v584_lock_notice_wording (2026-12-17 23:13:48 UTC") && N.includes("With that copy's checks the audit returned zero rows."));
  A("no exception handler, no dashes and no gendered words in the record",
    !/exception\s+when/i.test(N) && !DASHES.test(N) && !/\b(he|his|him|she|her|hers|himself|herself)\b/i.test(N));
}
{
  console.log("\n5. The site counts \"eligible\" rostered players, as edit 17 to Rule S2.5 does");
  /* v5.84 (edit 17, approved 2026-12-17): "fewer than six (6) of the club's eligible rostered players" (a suspended player is
     not one). The count on the lineup sheet and the training camp page leaves a suspended player out (Team HQ's canIce),
     so every line that states or shows it says "eligible" */
  const camp = R("src/s2/js/pages/camp.js"), lu = R("src/s2/js/pages/lineups.js"), lg = R("src/s2/js/pages/league.js"), hqp = R("src/s2/js/pages/hq.js");
  A("the training camp page: the request sheet, a game's line, the press's refusal, tonight's line and How the pool works",
    camp.includes("\"'s eligible rostered players said Available: each of them who did plays before any camp player")
    && camp.includes("\"'s eligible rostered players said Available\" : {") && camp.includes("\"'s eligible rostered players said they are available for game \"")
    && camp.includes("fewer than six of its eligible rostered players said Available, and the player accepts")
    && count(camp, "A club may ask only for a game in which fewer than six of its eligible rostered players said Available") === 1);
  A("the bidding sheet's pool line", count(lg, "A club may ask only for a game in which fewer than six of its eligible rostered players said Available") === 1);
  A("the lineup sheet's note and Fill's words",
    lu.includes("\" of your eligible rostered players said they are available for this game, enough for a lineup of six")
    && lu.includes("\" Fewer than six of your eligible rostered players said they are available, so your club may request"));
  /* v5.84 (adversarial review, 2026-12-17, finding F4): Team HQ's Lineup readiness states the limit too */
  A("Team HQ's Lineup readiness counts eligible rostered players, and says a suspended player is not one",
    hqp.includes("From the eligible rostered players who said Available (a suspended player is not one): any six for each game") && hqp.includes("for a game with fewer than six of them (Rule S2.5)."));
  A("no line states the limit without the word", ![camp, lu, lg, hqp].some((t) => /fewer than six of (its|your|the club's) rostered players|From the players who said Available/i.test(t)));
}

{
  console.log("\n6. The lineup-change notice states every condition, and the announcements name the request's condition: sql/2026-12-17-lock-notice-conditions-v605.sql, applied 2026-12-18");
  /* v5.84 (adversarial review of 2026-12-17, findings N1, N2 and N3): section 4's record told the opposing club a late change
     "is allowed" on half of Rule 5.3's condition, without ruling 2 (edit 18), and three texts gave "puck drop" as the end of
     the window where Rule 5.3 and set_game_lineup take changes until ten minutes after it; two market announcements still
     stated the camp permission with no condition. The record patches them in place on the live definitions, as section 4's did */
  const N = R("sql/2026-12-17-lock-notice-conditions-v605.sql"), exec = N.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");
  const bs = exec.match(/\$b\$[\s\S]*?\$b\$/g) || [], as = exec.match(/\$a\$[\s\S]*?\$a\$/g) || [];
  /* a replacement may open inside the comment it extends (patch 1): its text up to the first close is comment too */
  const code = bs.map((b) => b.replace(/^[\s\S]*?\*\//, (m) => (m.includes("/*") ? m : "")).replace(/\/\*[\s\S]*?\*\//g, "")).join("\n");
  const sched = R("jobs/discord-scheduler.js"), flatN = N.replace(/\n--\s*/g, " ").replace(/\n\s+/g, " ");
  A("the record quotes ruling 2, the approval and Rule 5.3's window",
    flatN.includes("A team MUST play a roster player over a training camp player regardless of position as long as they are available")
    && flatN.includes("Approve all (a)") && flatN.includes("The system accepts a change until ten (10) minutes after the scheduled puck drop"));
  A("its first statement caps a lock wait at 500 ms, and before anything changes each of the three functions must be the definition it was written against",
    exec.trimStart().startsWith("set local lock_timeout = '500ms';\n")
    && ["146f8c524c9a07a099d0ffabbd2c40db", "89273dc716d0c2f72b532bb50037da6a", "a09aa4079300cb8bf0a9f00fb5374416"].every((m) => count(exec, "'" + m + "'") === 1));
  A("eight patches; each anchor must match exactly once, and each function is re-created from its patched text",
    bs.length === 8 && as.length === 8 && exec.includes("if n <> 1 then raise exception 'v5.84b: patch % matches % times in %, expected exactly once'")
    && count(exec, "    execute d;\n") === 1);
  A("the club notice: the roster or an accepted camp player, AND a lineup that stays eligible, and ruling 2's order, until 10 minutes after puck drop",
    code.includes("'. That is allowed until 10 minutes after puck drop, '")
    && code.includes("'so long as each player brought in is on that club''s roster or is a training camp player who accepted its request for this game, and the lineup stays eligible (Rules 5.2 and 5.3); '")
    && code.includes("'an eligible rostered player who said Available for the game still plays before any training camp player (Rule S2.5). '"));
  /* v5.84 (edits 19 and 20 to Rule 5.3, commissioner, 2026-12-17: "Approve 19 and 20"): the reminders put S2.5's order
     inside the conditions of a free late change, as the staff line does. Four copies: the two reminders and both branches
     of the game-night post (the adversarial check of 2026-12-17, late evening Eastern, found its night-lock branch without
     them) */
  A("...in the words of this release's lineup reminders and both branches of the game-night post (jobs/discord-scheduler.js), S2.5's order inside the conditions",
    count(sched, ", the lineup stays eligible (Rule 5.2), and no eligible rostered player who said Available for the game sits for a training camp player (Rule S2.5). Any player may play any position, goal included.") === 4
    && count(sched, "plays before any training camp player") === 0
    && count(sched, "until 10 minutes after puck drop") >= 3);
  /* ...and the lineup page's night heading, which allowed a late swap with no condition (same check, finding LC4) */
  A("the lineup page's night heading puts a late swap inside Rule 5.2 and S2.5's order (lineups.js)",
    count(R("src/s2/js/pages/lineups.js"), "Until 10 minutes after puck drop a club may still swap players, as long as the lineup stays eligible (Rule 5.2) and no eligible rostered player who said Available for the game sits for a camp player (Rule S2.5). A change of players is reported to the opponent the moment it is on file (Rule 5.3).") === 1
    && !R("src/s2/js/pages/lineups.js").includes("a club may still swap players, and the opponent is told at once"));
  A("the staff line names the window and both conditions; the dressed player's bell names the window",
    code.includes("'. Allowed until 10 minutes after puck drop, nothing owed, if the lineup stays eligible (Rule 5.3) '")
    && code.includes("'and no eligible rostered player who said Available sits for a training camp player (Rule S2.5).', false);")
    && code.includes("'Your club can still switch a player until 10 minutes after puck drop (Rule 5.3), so keep an eye out.',"));
  A("the pool's opening and the season's opening posts name edit 17's condition, in fa_closed's words",
    code.includes("A club may also request a pool player for a game in which fewer than six of its eligible rostered players said Available, up to three a night, as long as at least half of each game lineup is the club''s own players.'")
    && code.includes("a club may request a pool player for a game in which fewer than six of its eligible rostered players said Available, up to three a night, and at least half of every game lineup must be the club''s own players.'"));
  A("no new text ends the window at puck drop or states the camp permission with no condition",
    !/up to puck drop|may (also |still )?use up to three/i.test(code));
  A("the self-checks read the code without comments and raise unless each function kept its ACL, search_path and SECURITY DEFINER",
    exec.includes("code := regexp_replace(regexp_replace(r.prosrc, '/\\*.*?\\*/', '', 'g'), '--[^\\n]*', '', 'g');")
    && exec.includes("if code ~* '(up to puck drop|may (also |still )?use up to three)' then")
    && exec.includes("ACL changed") && exec.includes("config changed") && exec.includes("SECURITY DEFINER changed"));
  A("each changed text carries a v5.84 comment, and the v5.84 comment of section 4's record keeps its words",
    count(exec, "v5.84 (adversarial review, 2026-12-17") === 3 && exec.includes("v5.84, the same night (adversarial review, 2026-12-17)")
    && exec.includes("$b$     camp player who accepted the club's request for the game.\n     v5.84, the same night"));
  A("rehearsed in one transaction rolled back by a closing raise, nothing stuck, then applied before the night's lock",
    N.includes("-- Result: REHEARSAL OK: T1 (three functions re-created; ACL, search_path and SECURITY DEFINER kept; every self-check")
    && N.includes("_post_lock_notices=78d7db5e8c80cb4e9ba23e3a6ba39777") && N.includes("nothing stuck.")
    && N.includes("-- Applied as migration v584b_lock_notice_conditions (2026-12-18 00:26:40 UTC"));
  A("the grant audit's only rows are v5.85's two private columns, which v5.85's own copy lists",
    N.includes("returned the same two rows as after v584_lock_notice_wording") && N.includes("market_pool_requests.asked_available and asked_eligible"));
  A("no exception handler, no dashes and no gendered words in the record",
    !/exception\s+when/i.test(N) && !DASHES.test(N) && !/\b(he|his|him|she|her|hers|himself|herself)\b/i.test(N));
}

{
  console.log("\n7. Q8 (a): award eligibility reads Rule 8.3 in full (sql/2026-12-17-award-eligible-deadline-v605.sql)");
  /* v5.84 (commissioner, 2026-12-17, Q8 (a): "Rule 9.3 stands and the database is corrected", approved as "Approve all (a)"):
     Rule 9.3 gives an award or a statistical title only to a player playoff-eligible under Rule 8.3, which asks for the floor
     AND a place on a club's roster at the movement deadline, and makes a goaltender a commissioner assigns after it eligible
     notwithstanding the floor (kept by Q5 (a)). award_eligible read only the floor; its set-based twin, which the title board
     reads, read the same. These checks read the record; the live definitions are the database's */
  const Q8 = "sql/2026-12-17-award-eligible-deadline-v605.sql", q8 = R(Q8), q8r = R(Q8.replace(".sql", ".rehearsal.sql"));
  const q8fn = (head) => { const i = q8.indexOf(head); return i < 0 ? "" : q8.slice(i, q8.indexOf("$function$;", i) + 11); };
  const helper = q8fn("create function public._rostered_at_deadline("), ae = q8fn("create or replace function public.award_eligible(");
  const GENDERED = /\b(he|his|him|she|her|hers|himself|herself)\b/i;
  const ex2 = (s) => s.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");
  A("Q8: the record quotes the ruling", q8.includes('Q8 (a): "Rule 9.3 stands and the database is corrected"'));
  A("Q8: the full replace is guarded by the v4.61 text it replaces", q8.includes("<> 'bb136638edd366f84ce38c8bbad634ca' then"));
  A("Q8: the helper is private SQL: stable, search_path '', not a definer, no client grant",
    helper.startsWith("create function public._rostered_at_deadline(p_season uuid, p_profile uuid)\n returns boolean\n language sql\n stable\n set search_path to ''\nas $function$")
    && !/security definer/i.test(helper) && q8.includes("\nrevoke all on function public._rostered_at_deadline(uuid, uuid) from public, anon, authenticated;\n")
    && !/^grant [^;]*_rostered_at_deadline/m.test(q8));
  A("Q8: the helper reads the exemption's instant: a spot made by it, or an archived spot made by it and removed after it",
    helper.includes("coalesce(public.fa_moves_close_at(p_season), 'infinity'::timestamptz) dl") && helper.includes("rs.created_at <= d.dl")
    && helper.includes("r.spot_created_at <= d.dl and r.removed_at > d.dl"));
  A("Q8: award_eligible keeps its signature and SECURITY DEFINER, with search_path ''",
    ae.startsWith("create or replace function public.award_eligible(p_season uuid, p_profile uuid)\n returns boolean\n language sql\n stable security definer\n set search_path to ''\n"));
  A("Q8: award_eligible is (the floor and a roster at the deadline) or the exempt goaltender, and no season-length suspension",
    ae.includes(">= public.player_playoff_floor(p_season, p_profile)   -- v3.94: prorated\n           and public._rostered_at_deadline(p_season, p_profile))")
    && ae.includes("and public._playoff_floor_exempt(p_season, rs.team_id, p_profile)))")
    && ae.includes("and s.mode = 'seasons' and s.until_season >= (select number from public.seasons where id = p_season))"));
  A("Q8: the v3.60 and v4.61 ruling comments stand",
    ae.includes("/* Rule 9.3 (v3.60): playoff eligible (the season's games-played floor, Rule 8.3) and not serving a")
    && ae.includes("/* v4.61: the games toward the floor are public.playoff_eligibility_gp"));
  /* v5.84 (check of the rebase onto v6.01, 2026-12-22, finding F2): PUBLIC had held EXECUTE on award_eligible since v3.60.
     The record now revokes it, once, between the function and the twin's patches, and changes no other grant: anon,
     authenticated and service_role keep theirs (the self-checks, and the rehearsal's R9) */
  const RVK = "\nrevoke execute on function public.award_eligible(uuid, uuid) from public;\n";
  A("Q8: award_eligible loses PUBLIC's EXECUTE, once, right after it is re-created, and no other grant on it changes",
    count(q8, RVK) === 1 && q8.indexOf(RVK) > q8.indexOf(ae) + ae.length - 12 && q8.indexOf(RVK) < q8.indexOf("\ndo $p$\n")
    && (q8.match(/^\s*(grant|revoke)[^;]*award_eligible[^;]*;/gim) || []).length === 1
    && q8.includes("award_eligible is still executable by PUBLIC, or service_role lost its grant") && ex2(q8r).includes(RVK.trim()));
  A("Q8: the twin gets two anchors, each asserted once, executed once",
    count(q8, "times, expected exactly 1', n; end if;") === 2 && count(q8, "execute replace(v_def, a, b);") === 1
    && q8.includes("coalesce(public.fa_moves_close_at(p_season), 'infinity'::timestamptz) dl),")
    && q8.includes("r.spot_created_at <= se.dl and r.removed_at > se.dl") && q8.includes("rs.position = 'G' and rs.created_at > se.dl"));
  A("Q8: the twin names its shortcut", q8.includes("shortcut: two texts of the deadline rule (public._rostered_at_deadline and this twin)"));
  A("Q8: the self-checks: the twin equals award_eligible, Season 1 unchanged, privileges, every change is the rule's",
    q8.includes("where e.eligible is distinct from public.award_eligible(s.id, e.profile_id);") && q8.includes("Season 1 award eligibility changed")
    && q8.includes("the Season 1 title board changed") && q8.includes("award_eligible lost a client grant")
    && q8.includes("is executable by a client role") && q8.includes("gained award eligibility without the goaltender exemption"));
  A("Q8: the rehearsal ends on an uncaught raise and its result is recorded; no exception handler in either file",
    q8r.trimEnd().endsWith("raise exception 'REHEARSAL v5.84 (rolled back):%', out;\nend $reh$;")
    && q8.includes("--   Result: REHEARSAL v5.84 (rolled back): R1 before=t after=f rostered=f") && q8.includes(" R7 ok; R8 Season 1 board ")
    && q8r.includes("R1 FAIL: a pool player at the floor (twelve games) must lose award eligibility") && !/exception\s+when/i.test(q8 + q8r)
    /* v5.84 (finding F2 of 2026-12-22): R9 proves the revoke against production's grants, and its result is recorded */
    && q8r.includes("R9 FAIL: PUBLIC must lose EXECUTE on award_eligible") && q8.includes(" R9 PUBLIC executes award_eligible before=t after=f;"));
  A("Q8: applied, and the grant audit's only rows are v5.85's two private columns",
    q8.includes("-- Applied as migration v584c_award_eligible_deadline on 2026-12-22") && q8.includes("market_pool_requests.asked_available and asked_eligible"));
  /* v5.84 (adversarial review, 2026-12-17, findings F1, F2 and F3): the header no longer says the lineup gate keeps the
     clause, names the gap with its trigger, and says what Season 2 sees before its deadline */
  A("Q8: the record says the playoff lineup gate does not read the clause, with a shortcut marker and its trigger",
    !q8.includes("the lineup gate keeps it only because movement closes") && q8.includes("the playoff lineup gate does not read the clause either")
    && q8.includes("\n-- shortcut: the playoff lineup gate does not read Rule 8.3's roster-at-deadline clause,") && q8.includes("before Season 2's first playoff lineup"));
  A("Q8: the record says what Season 2 sees before its deadline: the roster as it stands, so a player at the floor on no roster is left out of the title race",
    !q8.includes("nobody changes until its deadline passes") && q8.includes("Until the deadline the clause reads the roster as it stands") && q8.includes("left out of the statistical title race"));
  const ex = (s) => s.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n").trim();
  A("Q8: the rehearsal ran the record's statements verbatim", ex(q8r).includes(ex(q8)));
  A("Q8: no dashes and no gendered words in the record or the rehearsal", !DASHES.test(q8 + q8r) && !GENDERED.test(q8 + q8r));
  A("Q8: the book already says what the database now does (Rules 9.3 and 8.3)",
    words.includes("Only a player who is playoff-eligible under Rule 8.3 can receive an individual award or a statistical title.")
    && words.includes("were on the club's roster at the movement deadline under Rule 2.4")
    /* v6.14 (audit of 2026-12-22, rulesB-19): wording only, the exemption Q5 (a) kept is unchanged. Rule 8.3 read
       "is playoff-eligible notwithstanding the floor and the date on which the goaltender joined". */
    && words.includes("is playoff-eligible even if the goaltender has not reached the floor, whatever the date on which the goaltender joined"));
}
{
  console.log("\n8. The lock switch is retired: seasons.position_locks is held false (code item 6, Q1 (a))");
  /* v5.84 (commissioner, 2026-12-17: "there is no position lock, so any player can play any position at the end of the day";
     Q1 (a), "Approve all (a)"): the lock is deleted from the book, and the season setting v3.40 kept "for now" can no longer
     be turned back on by any door */
  const recF = fs.readdirSync(path.join(root, "sql")).filter((f) => f.startsWith("2026-12-") && f.endsWith("-position-lock-retired-v605.sql"));
  const rec = recF.length === 1 ? R("sql/" + recF[0]) : "", rr = recF.length === 1 ? R("sql/" + recF[0].replace(".sql", ".rehearsal.sql")) : "";
  const body = rec.split("\n").filter((l) => !l.startsWith("--")).join("\n");
  const at = body.indexOf("do $locks$\nbegin\n  perform set_config('lock_timeout', '500ms', true);\n"), locks = at < 0 ? "" : body.slice(at);
  A("one record retires the lock", recF.length === 1, recF);
  A("a check constraint holds the lock false in every season: a write that sets it is refused, whoever makes it",
    count(locks, "alter table public.seasons add constraint seasons_no_position_lock_chk check (position_locks = false);") === 1);
  A("...in the record's final locks block, behind a 500 ms lock timeout set first and again in the block, so no visitor's league read queues long behind it (TRAP 2026-12-17)",
    locks !== "" && body.trimEnd().endsWith("end $locks$;") && count(body, "do $locks$") === 1
    && body.trimStart().startsWith("set local lock_timeout = '500ms';\n"));
  A("...which raises unless the constraint is in force exactly as written and every season answers no lock",
    locks.includes("'CHECK ((position_locks = false))'") && locks.includes("c.convalidated") && locks.includes("public.position_locks_on(s.id)"));
  A("the column's comment keeps the v3.40 record in neutral words and says the lock is retired",
    locks.includes("comment on column public.seasons.position_locks is 'v3.40: when true, a rostered player may be dressed only in their own position group")
    && locks.includes("retired, held false in every season by seasons_no_position_lock_chk") && !/\bhis\b/.test(body));
  /* v5.84 (adversarial review, 2026-12-17, finding F4): the readers are lineup_slot_ok and review_game_records (checked live);
     the camp alert release, built as v5.83 and applied as v5.87, reads the function nowhere */
  A("nothing is dropped: position_locks_on and the column stay, because lineup_slot_ok and review_game_records call the function",
    !/\bdrop\s+(function|column|table|constraint)\b/i.test(body) && !body.includes("function public.position_locks_on"));
  A("the two readers are not re-created here, and the record no longer says the camp alert release reads the function",
    !rec.includes("refuses to apply without the function") && !rec.includes("its relink calls it")
    && !["review_game_records", "lineup_slot_ok"].some((f) => body.includes("function public." + f) || body.includes("patch('public." + f)));
  A("the record quotes the ruling and the approval, and names the readers it leaves with their release (shortcut marker)",
    rec.includes("there is no position lock, so any player can") && rec.includes("Approve all (a)") && rec.includes("\n-- shortcut: the dead lock readers stay"));
  A("the rehearsal pastes the record's first statement and blocks verbatim, catches only the probe's refusal, and ends on an uncaught raise",
    rr.includes("set local lock_timeout = '500ms';\n") && rr.includes(locks.trim()) && count(rr, "exception when check_violation then v_ok := true;") === 1
    && count(rr, "exception when") === 1 && /raise exception 'REHEARSAL \(rolled back\): seasons_no_position_lock_chk in force;[^']*',\s*v_off, v_all;\nend \$r\$;/.test(rr));
  A("rehearsed and applied; the grant audit's only rows are v5.85's two private columns",
    rec.includes("--   Result: REHEARSAL (rolled back): seasons_no_position_lock_chk in force;")
    && rec.includes("-- Applied as migration v584d_position_lock_retired on 2026-12-22") && rec.includes("market_pool_requests.asked_available and asked_eligible"));
  const pre = body.slice(body.indexOf("do $pre$"), body.indexOf("end $pre$;") + 10);
  A("...and the rehearsal ran the record's preconditions verbatim as well", pre.length > 20 && rr.includes(pre));
  A("...in plain punctuation", !DASHES.test(rec + rr));
  /* the classic mirror: the line opening-week-rules pins stays byte for byte, now marked */
  const live = R("src/live/part_live.js");
  A("the classic mirror says the lock is retired and marks its dead branches",
    live.includes("seasons_no_position_lock_chk holds position_locks false in every season") && live.includes("shortcut: the classic builder's lock branches stay")
    && live.includes("CG.posLocksOn = function(s){ var sn = s || CG.SEASON; return !!(sn && sn.position_locks); };"));
  /* the Season 2 survey: a closed poll's recorded words, never a switch; its stored answers are counted by them */
  A("the survey keeps the words its stored answers carry",
    R("src/s2/js/survey.js").includes('["locks", "Bring back position locks", "Each player plays the position they signed up at."]'));
}
{
  console.log("\n9. Both late-change notes say nothing is owed only within Rule 5.3's conditions (edits 19 and 20)");
  /* v5.84 (edits 19 and 20 to Rule 5.3, commissioner, 2026-12-17: "Approve 19 and 20"): the note an opposing club gets
     says what Rule 5.3 paragraph 1 now says, and that nothing is owed only within those conditions, as paragraph 2 does.
     The note the changing club itself gets said a late change "is allowed and costs nothing" with no condition; the
     adversarial check of 2026-12-17 (late evening Eastern, finding LC1) found it, and the same record now changes it */
  const recF = fs.readdirSync(path.join(root, "sql")).filter((f) => f.startsWith("2026-12-") && f.endsWith("-lock-notice-order-v605.sql"));
  const rec = recF.length === 1 ? R("sql/" + recF[0]) : "", body = rec.split("\n").filter((l) => !l.startsWith("--")).join("\n");
  A("one record changes both notes", recF.length === 1, recF);
  A("its first statement caps a lock wait at 500 ms, and it changes only the definitions it was written against (md5 guards)",
    body.trimStart().startsWith("set local lock_timeout = '500ms';\n")
    && count(body, "'78d7db5e8c80cb4e9ba23e3a6ba39777'") === 1 && count(body, "'8fba0879632e96a0f309b4f558fe5fdc'") === 1
    && body.includes("    if md5(pg_get_functiondef(w.fn)) <> w.m then\n"));
  A("five patches, two to _post_lock_notices and three to _post_lineup_notice, each anchored to match exactly once and executed on the live definition",
    count(body, "\n$a$") === 5 && count(body, "\n$b$") === 5
    && count(body, "\n('public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)', ") === 2
    && count(body, "\n('public._post_lineup_notice(uuid,uuid,public.game_lineups,uuid[],integer,uuid,boolean)', ") === 3
    && body.includes("if n <> 1 then raise exception 'v5.84e: patch % matches % times in %, expected exactly once'")
    && count(body, "    execute d;\n") === 1);
  A("the opponent's note: the player held, a lineup that stays eligible, and no available rostered player sitting for a camp player, all inside its \"so long as\"",
    body.includes("who accepted its request for this game, the lineup stays eligible (Rules 5.2 and 5.3), '\n"
      + "    || 'and no eligible rostered player who said Available for the game sits for a training camp player (Rule S2.5). '\n"
      + "    || 'Within those conditions nothing is owed; this is so the lineup you are looking at is the current one.',$b$),"));
  /* v5.84 (third check, 2026-12-17 near midnight Eastern, findings V1 and V3): set_game_lineup tells the opposing club only
     when players change (v_diff > 0), so only a change of players says the other club has been told; a reshuffle of the
     same six says only "(Rule 5.3)". Both sentences open with a period, since the sheet before them ends without one */
  A("the changing club's own note: a first sheet and a change after the lock owe nothing only within the staff line's two conditions, and only a change of players says the other club has been told",
    body.includes("$b$      case when p_locked then '. Filed after the lock (Rule 5.3). Nothing is owed so long as the lineup stays eligible (Rule 5.2) '\n"
      + "        || 'and no eligible rostered player who said Available for the game sits for a training camp player (Rule S2.5).' else '' end,$b$),")
    && body.includes("$b$    case when p_locked then '. Changed after the lock'\n"
      + "      || case when v_out is null and v_in is null then ' (Rule 5.3).' else '; the other club has been told (Rule 5.3).' end\n"
      + "      || ' Nothing is owed so long as the lineup stays eligible (Rule 5.2) '\n"
      + "      || 'and no eligible rostered player who said Available for the game sits for a training camp player (Rule S2.5).' else '' end,$b$);")
    && count(body, "which is allowed and costs nothing") === 2);
  A("...in the reminders' words, and with Rule 5.3's \"within those conditions\"",
    R("jobs/discord-scheduler.js").includes("and no eligible rostered player who said Available for the game sits for a training camp player (Rule S2.5).")
    && text("5.3").includes("A change made after the lock within those conditions carries no penalty."));
  /* v5.84 (third check, finding D1): each self-check is pinned with the condition that raises it, not by its message alone */
  A("the self-checks raise, each on its own condition, on a retired sentence in either note, a lost staff line, a reshuffle said to be told, or a changed ACL, search_path or SECURITY DEFINER",
    body.includes("     or strpos(code, 'and the lineup stays eligible (Rules 5.2 and 5.3); ') > 0 then\n    raise exception 'v5.84e: _post_lock_notices still carries the retired club notice';")
    && body.includes("     or strpos(code, 'Within those conditions nothing is owed; this is so the lineup you are looking at is the current one.') = 0 then\n    raise exception 'v5.84e: _post_lock_notices does not carry the new club notice';")
    && body.includes("     or strpos(code, 'and no eligible rostered player who said Available sits for a training camp player (Rule S2.5).') = 0 then\n    raise exception 'v5.84e: _post_lock_notices lost the staff line';")
    && body.includes("  if strpos(code, 'costs nothing') > 0 then\n    raise exception 'v5.84e: _post_lineup_notice still says a change after the lock costs nothing, with no condition';")
    && body.includes("  if strpos(code, 'Changed after the lock; the other club has been told') > 0 then\n    raise exception 'v5.84e: _post_lineup_notice still says the other club has been told after a reshuffle of the same six';")
    && body.includes("     or strpos(code, 'case when v_out is null and v_in is null then '' (Rule 5.3).'' else ''; the other club has been told (Rule 5.3).'' end') = 0\n")
    && body.includes("     or (length(code) - length(replace(code, s2, ''))) / length(s2) <> 2 then\n    raise exception 'v5.84e: _post_lineup_notice does not carry both new sentences';")
    && body.includes("    if r.acl_now is distinct from r.acl then raise exception 'v5.84e: % ACL changed: % (was %)', r.fn, r.acl_now, r.acl; end if;")
    && body.includes("    if r.proconfig is distinct from r.cfg then raise exception 'v5.84e: % config changed: % (was %)', r.fn, r.proconfig, r.cfg; end if;")
    && body.includes("    if r.prosecdef is distinct from r.secdef then raise exception 'v5.84e: % SECURITY DEFINER changed', r.fn; end if;"));
  A("rehearsed with both notes rendered, recorded and applied; the grant audit's only rows are v5.85's two private columns",
    rec.includes("-- Result: REHEARSAL OK: T1 (both functions re-created;") && rec.includes("md5 35f6b68ded3cefa91c48b755292b5185 as in the first rehearsal")
    && rec.includes("T2 (three notes\n--   rendered, each ending in its new sentence) T3 (only the change of players says the other club has been told) new\n--   md5 b0759c83db1b2a95385ca9aa9ba0fd7d")
    && rec.includes("-- Applied as migration v584e_lock_notice_order on 2026-12-22") && rec.includes("market_pool_requests.asked_available and asked_eligible"));
  A("...quoting the approval, in plain punctuation", rec.includes("\"Approve 19 and 20\"") && !DASHES.test(rec));
}

{
  console.log("\n10. The changelog entry, found by its version");
  /* built as v5.84, shipped as v6.05: other sessions claimed v5.85 to v5.87 as build numbers, and the releases numbered v5.88 to v6.04 shipped first */
  const e = rb.changelog.find((c) => c.version === "6.05"), all = e ? [e.summary].concat(e.items).join(" ") : "";
  A("the entry is there, dated 2026-12-22 (the Eastern day it reaches members), with a summary and thirteen items", !!e && e.dateIso === "2026-12-22" && e.items.length === 13);
  A("it says there is no position lock and states both rulings", !!e && /^There is no position lock/.test(e.summary)
    && all.includes("any player may play any position, goal included") && all.includes("before any training camp player") && all.includes("not toward the playoff"));
  A("it names every changed section", !!e && ["0.8", "2.1", "2.4", "2.9", "4.2", "4.5", "4.6", "5.2", "5.3", "6.1", "8.3", "10.1", "S2.5"].every((s) => new RegExp("(Rules? |, | and )" + s.replace(".", "\\.") + "\\b").test(all)));
  A("it says the club notices went live before that night's lock", all.includes("This part went live on December 17, before that night's lineup lock."));
  A("...in plain punctuation", !!e && !DASHES.test(all) && !/ - /.test(all));
}


console.log("\n" + pass + "/" + (pass + fail) + " checks passed");
if (fail) { console.log(fail + " FAILED"); process.exit(1); }
