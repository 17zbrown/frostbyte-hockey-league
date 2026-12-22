/* v5.99 (2026-12-21): a change of position group starts the playoff eligibility count over (Rule 2.9).
   Commissioner, 2026-12-21: "If a player changes position, their playoff eligibility game counter should reset for their new
   position." Until then every game at the new position group counted, "whether played before or after the change" (v4.90).
   1. Runs the site's model (js/cg-engine.js, js/model.js) on a made-up Season 2 league: M.floorGames and M.playoffFloor
      with and without a restart, on a club and in the training camp pool, a skater and a goaltender.
   2. Runs the desk's decision dialog and the You pane's sentence as written, sliced; pins Team HQ's marks and the form.
   3. Pins the database record (sql/2026-12-21-position-change-resets-count-v599.sql) and its rehearsal.
   4. Pins Rules 2.9, 8.3 and S2.7 in the rendered book and in the Season 2 site's copy, the two FAQ guides that said the
      old rule, and the changelog entry, found by its version.
   Run: node tools/position-change-resets-count-v599.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more == null ? "" : "  (" + more + ")")); } };
const count = (s, a) => s.split(a).length - 1;
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]"), GENDERED = /\b(he|she|his|her|hers|him|himself|herself)\b/i;
const id = (k) => "00000000-0000-4000-8000-" + String(k).padStart(12, "0");
const slice = (src, from, to) => { const i = src.indexOf(from), j = src.indexOf(to, i + 1); if (i < 0 || j < 0 || src.indexOf(from, i + 1) >= 0) throw new Error("slice anchors not found once: " + from + " / " + to); return src.slice(i, j); };

/* ---- 1. the count, as the site's model counts it ---- */
/* made-up players (the repo is public). Each: the position they are signed up at, whether they are on a club, the moment
   their count started over, and their lines as [game, position played, in goal] */
const CHANGED = "2026-12-20T03:25:16.480068+00:00";
const GAMES = [["g1", "2026-12-17T02:00:00Z"], ["g2", "2026-12-18T02:00:00Z"], ["g3", "2026-12-19T02:00:00Z"], ["g4", CHANGED], ["g5", "2027-01-07T01:35:00Z"], ["po", "2027-02-10T02:00:00Z", "playoff"]];
const WHO = {
  moved:   { pos: "RW", club: true, from: CHANGED, lines: [["g1", "D"], ["g2", "RW"], ["g3", "C"], ["g4", "LW"], ["g5", "RW"], ["po", "RW"]] },
  never:   { pos: "RW", club: true, from: null, lines: [["g1", "D"], ["g2", "RW"], ["g3", "C"], ["g5", "RW"]] },
  pool:    { pos: "RD", club: false, from: CHANGED, lines: [["g1", "D"], ["g2", "D"], ["g5", "D"]] },
  goalie:  { pos: "G", club: true, from: CHANGED, lines: [["g1", "G", 1], ["g3", "G", 1], ["g5", "G", 1]] },
  justNow: { pos: "C", club: true, from: "2027-01-08T00:00:00+00:00", lines: [["g1", "C"], ["g5", "C"]] },
  /* v5.84 (the check of the rebase, 2026-12-22): rostered at left defense, signed up at center. A change approved while a
     player is off a roster leaves the spot a claim or a reinstatement makes at the old position (reinstate_roster_spot,
     market_claim), so the two can part; spot is the roster spot's position where it is not the sign-up's */
  split:   { pos: "C", spot: "LD", club: true, from: null, lines: [["g1", "C"], ["g2", "LD"]] } };
const KEYS = Object.keys(WHO), pid = (k) => id(500 + KEYS.indexOf(k));
function model() {
  const teams = ["BOS", "NYI"].map((c, i) => ({ id: id(100 + i), code: c, city: c, name: c, division: null, color: "#123456", color2: "#654321", logo_url: null, founded_season: 1, seasons: [{ n: 2, division: null }] }));
  const row = { id: id(2), number: 2, name: "Season 2", status: "active", format: "basic", weeks: 6, nights_per_week: 3, night_slots: "21:00,21:35,22:10", trade_deadline_week: 4, roster_max: 15, salary_cap: 32000000,
    draft_rounds: 13, playoff_min_gp: 12, skip_holidays: [], playoff_field: 4, quota_min: { F: 6, D: 4, G: 1 }, starts_at: "2026-12-17T02:00:00+00:00", draft_at: "2026-12-13T02:00:00+00:00", registration_deadline: "2026-12-12T04:59:00+00:00" };
  const cols = ["profile_id", "team", "is_goalie", "position", "goals", "assists"], byGame = {};
  GAMES.forEach((g) => { byGame[g[0]] = []; KEYS.forEach((k) => WHO[k].lines.filter((l) => l[0] === g[0]).forEach((l) => byGame[g[0]].push([pid(k), "BOS", !!l[2], l[1], 0, 0]))); });
  const body = { generated: "2027-01-08T20:00:00Z", source: "live", season: 2, site_season: 2, pulse: null,
    sections: ["league", "teams", "seasons", "config", "games", "box", "pct", "rosters", "ratings", "people", "career", "honors", "tenures", "signups", "suspensions", "draft"],
    league: { leagues: [{ code: "CGHL", name: "CGHL", sort_order: 1 }], divisions: [] }, teams, seasons: [row], config: {}, pct: { min_gp: 6 },
    games: GAMES.map((g) => ({ id: g[0], week: 1, stage: g[2] || "regular", scheduled_at: g[1], status: "final", home: "BOS", away: "NYI", home_team_id: id(100), away_team_id: id(101), home_score: 3, away_score: 2 })),
    box: { cols, byGame },
    rosters: { spots: KEYS.filter((k) => WHO[k].club).map((k) => ({ id: id(900 + KEYS.indexOf(k)), team: "BOS", squad: "pro", origin: "drafted", salary: 750000, status: "active", team_id: id(100), on_block: false, position: WHO[k].spot || WHO[k].pos, created_at: "2026-12-13T03:00:00Z", profile_id: pid(k) })), contracts: [] },
    ratings: [], people: [], career: {}, honors: [], tenures: [], suspensions: [], draft: {},
    /* the sign-up row as public.s2_league returns it: counts_from null for a player who never changed group */
    signups: KEYS.map((k) => ({ id: id(700 + KEYS.indexOf(k)), profile_id: pid(k), gamertag: "Player " + k, status: WHO[k].club ? "assigned" : "pending", position: WHO[k].pos, created_at: "2026-11-01T00:00:00Z", waived_at: null, counts_from: WHO[k].from })) };
  const ctx = { console: { log() {}, warn() {}, error: (...a) => ctx.errors.push(a.join(" ")) }, errors: [], Intl, Date, Math, Object, Array, String, Number, JSON, Set, Map };
  ctx.window = ctx; vm.createContext(ctx);
  ctx.S2 = { data: { source: "live", body, archive: null } };
  vm.runInContext(slice(R("src/s2/js/core.js"), "  S2.us = function (s) {", "  S2.plural = function"), ctx, { filename: "core.js (S2.us)" });
  vm.runInContext(R("src/s2/js/cg-engine.js"), ctx, { filename: "cg-engine.js" });
  vm.runInContext(R("src/s2/js/model.js"), ctx, { filename: "model.js" });
  return { M: ctx.S2.M, errors: ctx.errors };
}
console.log("1. The count");
const W = model(), M = W.M, gp = (k) => M.floorGames(pid(k));
A("the model builds the made-up league without an error", W.errors.length === 0 && M.view.season === 2, W.errors.join(" | "));
A("a change of group: only games at the new group from the change on count, one at the moment itself included (2 of 4 at forward)", gp("moved") === 2, gp("moved"));
A("...the games at the new group before it do not, nor a playoff game after it", gp("moved") === 2 && M.lines({ pid: pid("moved") }).reduce((a, l) => a + l.gp, 0) === 5);
A("a player who never changed group: every game at their group, as before", gp("never") === 3, gp("never"));
A("a training camp pool player's count starts over too: they have a sign-up and no roster spot", gp("pool") === 1, gp("pool"));
A("into the goal: only the games in goal since", gp("goalie") === 1, gp("goalie"));
A("right after the change the count is zero, and the statistics keep both games", gp("justNow") === 0 && M.lines({ pid: pid("justNow") })[0].gp === 2, gp("justNow"));
A("M.playoffFloor carries the count and the day it started over (Eastern Time)", M.playoffFloor(pid("moved")).gp === 2 && M.playoffFloor(pid("moved")).restarted === "Dec 19", JSON.stringify(M.playoffFloor(pid("moved"))));
A("...null for a player who never changed group, so nothing is marked", M.playoffFloor(pid("never")).restarted === null);
A("...and the floor itself does not change with the position", M.playoffFloor(pid("moved")).floor === 12 && M.playoffFloor(pid("never")).floor === 12);

/* ---- 2. what the pages say ---- */
console.log("\n2. The pages");
const DK = R("src/s2/js/pages/desk.js"), HQ = R("src/s2/js/pages/hq.js"), YOU = R("src/s2/js/pages/you.js"), FL = R("src/s2/js/flows.js");
{
  const said = [];
  const ctx = vm.createContext({ M, st: { caseId: 1 }, isOpen: () => true, may: () => true, posClosed: () => false, LV: {}, stmtField: () => "", readStmt: () => "", S2: {}, lvAfterCase: () => {},
    caseById: () => ({ raw: ctx.req }), writeSheet: (o) => said.push(o.why) });
  vm.runInContext(slice(DK, "  function lvDecidePos(v) {", "  /* v5.07 (commissioner, 2026-12-03, ruling R10)") + "\nthis.go = lvDecidePos;", ctx, { filename: "desk.js (lvDecidePos)" });
  const ask = (k, to, v) => { said.length = 0; ctx.req = { id: "r", profile_id: k ? pid(k) : id(999), current_position: k ? WHO[k].pos : "C", requested_position: to }; ctx.go(v || "approve"); return said[0]; };
  A("approving a change of group says the count starts over", ask("never", "LD").endsWith("the case closes. Their playoff eligibility count starts over at zero (Rule 2.9)."), ask("never", "LD"));
  A("...for a player who already changed group, it says when it would not", ask("moved", "RD").endsWith(" Their playoff eligibility count starts over at zero, unless this puts back their last change before another regular-season game (Rule 2.9)."), ask("moved", "RD"));
  A("...a change inside the group says nothing about the count", !/count/.test(ask("never", "C")) && !/count/.test(ask("moved", "LW")), ask("never", "C"));
  A("...denying it says nothing either", !/count/.test(ask("never", "LD", "deny")));
  A("...a member the model does not know is read from the request", /starts over at zero \(Rule 2\.9\)\.$/.test(ask(null, "G")) && !/count/.test(ask(null, "LW")));
  /* v5.84 (the check of the rebase, 2026-12-22): the group the sheet reads is M.floorGroup's, the sign-up's, which the
     database's trigger compares (public._note_position_group_change), not the roster spot's (p.unit) */
  A("a player rostered at left defense and signed up at center: the roster says defense, the sign-up and the floor say forward",
    M.player(pid("split")).unit === "D" && M.floorGroup(pid("split")) === "F" && M.playoffFloor(pid("split")).group === "F", JSON.stringify([M.player(pid("split")).unit, M.floorGroup(pid("split"))]));
  A("...center to left defense: the sheet says the count starts over, as the trigger restarts it (forward to defense)", /starts over at zero \(Rule 2\.9\)\.$/.test(ask("split", "LD")), ask("split", "LD"));
  A("...center to left wing: the sheet says nothing of the count, since the sign-up stays a forward", !/count/.test(ask("split", "LW")), ask("split", "LW"));
  {
    /* a view with no group (?season=1 has no market, while decide_position_change acts on the running season) reads the
       request's own position, not the roster spot's */
    const keep = ctx.M; ctx.M = Object.assign(Object.create(M), { floorGroup: () => null });
    const toD = ask("split", "LD"), toLW = ask("split", "LW"); ctx.M = keep;
    A("...and a view with no group reads the request's own position, not the roster spot's", /starts over at zero \(Rule 2\.9\)\.$/.test(toD) && !/count/.test(toLW), JSON.stringify([toD, toLW]));
  }
}
{
  const ctx = vm.createContext({ atGroup: (f) => " at " + f.group });
  /* v5.84 (rebased onto v5.99): the line also says nothing without a group to name (fl.group null), so it opens
     "sub += !fl.floor || !fl.group ?"; the anchor follows it and what it says is pinned as before */
  const src = slice(YOU, "    sub += !fl.floor || !fl.group ?", "    var logs = ");
  const say = (f) => { ctx.fl = f; return vm.runInContext("(function () { var sub = \"\";\n" + src + "\nreturn sub; })()", ctx); };
  A("the You pane tells the member the day it started over, and that every game still counts for their statistics",
    say({ floor: 12, group: "forward", restarted: "Dec 19" }) === " The count started over Dec 19, when your position changed: only games at forward since then count toward it (Rule 2.9), and every game still counts for your statistics.", say({ floor: 12, group: "forward", restarted: "Dec 19" }));
  A("...a member who never changed group reads what they read before", say({ floor: 12, group: "forward", restarted: null }) === " Only games at forward, the position group you signed up for, count toward it. A night elsewhere still counts for your statistics.");
  /* v5.84 (the check of the rebase, 2026-12-22): a group is given, so the floor's own guard is what makes this empty */
  A("...no floor, nothing to say", say({ floor: 0, group: "forward", restarted: "Dec 19" }) === "");
  A("...nor a floor with no group to name, a restarted count included (v5.84)", say({ floor: 12, group: null, restarted: "Dec 19" }) === "" && say({ floor: 12, group: null, restarted: null }) === "");
  A("...its figure is labeled Counted: after a restart \"Played 0\" would be untrue", YOU.includes('<dl class="spec hqx-floor-spec"><div><dt>Counted</dt>') && !YOU.includes("hqx-floor-spec\"><div><dt>Played</dt>"));
}
{
  const ctx = vm.createContext({});
  vm.runInContext(slice(HQ, "  function floorMarks(fl) {", "\n") + "\nthis.f = floorMarks;", ctx);
  A("Team HQ marks a restarted count with a dagger, beside the asterisk of a prorated floor", ctx.f({ prorated: false, restarted: null }) === "" && ctx.f({ prorated: true, restarted: null }) === "*" && ctx.f({ prorated: false, restarted: "Dec 19" }) === "†" && ctx.f({ prorated: true, restarted: "Dec 19" }) === "*†");
  A("...in the ledger and on the player's sheet, through the one helper", count(HQ, "floorMarks(fl)") === 3 && !HQ.includes('(fl.prorated ? "*" : "") : "No floor"'));
  A("...the ledger explains the dagger only when a player on it wears one", HQ.includes('(rv.pro.some(function (p) { return floorOf(p).restarted; }) ? ", † a count that started over when their position group changed" : "")'));
  A("...the sheet says the day and the rule", HQ.includes('†The count started over \' + esc(fl.restarted) + ", when their position changed to " + GROUP_AT[fl.group] + " (Rule 2.9).</p>"'));
}
A("the request form says it before the member files", /k: "pos", label: "Requested position", type: "pills"[\s\S]{0,260}help: "Moving between forward, defense and goaltender starts your playoff eligibility count over at zero \(Rule 2\.9\)\."/.test(FL));

/* ---- 3. the database record ---- */
console.log("\n3. The database record");
const SQL = R("sql/2026-12-21-position-change-resets-count-v599.sql"), code = SQL.replace(/^--.*$/gm, "");
const fn = (name) => { const i = code.indexOf("create or replace function public." + name + "("); if (i < 0) throw new Error("no " + name); return code.slice(i, code.indexOf("$function$;", i)); };
A("the ruling is quoted", SQL.includes("\"If a player changes position, their playoff eligibility game counter should reset for their\n-- new position.\""));
A("one definition of the moment, read by the one count; the board's CTE is its twin", fn("playoff_eligibility_gp").includes("public._playoff_counts_from(p_season, p_profile) since)") && fn("playoff_eligibility_gp").includes("and (me.since is null or g.scheduled_at >= me.since)")
  && ["rg", "rd", "rf"].every((a) => fn("playoff_eligibility_board").includes("(" + a + ".counts_from is null or g.scheduled_at >= " + a + ".counts_from)")));
A("the office's adjustments recorded before the restart stop counting too, in both", fn("playoff_eligibility_gp").includes("and (me.since is null or c.created_at >= me.since)") && /cc\.created_at >= coalesce\(\(select r\.counts_from from reset r/.test(fn("playoff_eligibility_board")));
A("Season 1 keeps its count (no market, regular_gp)", fn("playoff_eligibility_gp").includes("select case when not public.market_on(p_season) then public.regular_gp(p_season, p_profile)"));
const note = fn("_note_position_group_change");
A("a change inside a group writes nothing", note.includes("if v_from = v_to then return null; end if;"));
A("a change put back before another regular-season game gives the old count back, and only a change that started it over can be put back",
  note.includes("v_last.to_group = v_from and v_last.from_group = v_to and v_last.counts_from = v_last.changed_at") && note.includes("and g.scheduled_at >= v_last.changed_at) then\n    v_counts := v_last.prev_counts_from;"));
A("the trigger is on both tables that hold a registered position, whoever writes it", ["season_registrations", "roster_spots"].every((t) => code.includes("create trigger note_position_group_change_trg after update of position on public." + t + "\n    for each row when (old.position is distinct from new.position)")));
A("...a roster spot's position counts only for a player with no sign-up", /if tg_table_name = 'roster_spots' and exists \(select 1 from public\.season_registrations r[\s\S]{0,120}then\n    return null;/.test(note));
A("the table is private and the site reads two columns through one door", code.includes("revoke all on public.position_group_changes from public, anon, authenticated;") && code.includes("alter table public.position_group_changes enable row level security;")
  && code.includes("returns table(profile_id uuid, counts_from timestamptz)") && code.includes("grant execute on function public.playoff_count_starts(uuid) to anon, authenticated;") && count(code, "grant ") === 1);
A("every new or rewritten function pins its search path", count(code, "create or replace function") === count(code, "set search_path to ''") && count(code, "create or replace function") === 6);
A("the league read carries it on the sign-up row, which a pool player has", code.includes("'counts_from', ps.counts_from)") && code.includes("left join public.playoff_count_starts(v_sid) ps on ps.profile_id = rp.profile_id"));
A("the member-delete door names the new foreign key", code.includes("'position_group_changes.profile_id', 'random_assignments.profile_id',"));
A("every patch must match exactly once, and the record ends in self-checks and then the locks", code.includes("if n <> 1 then raise exception 'v5.99: an anchor in % was found % times', r.fn, n; end if;") && code.indexOf("do $chk$") > code.indexOf("do $patch$") && /do \$locks\$[\s\S]*end \$locks\$;\s*$/.test(code));
A("the rehearsal and the migration are recorded", /-- REHEARSAL \(2026-12-21/.test(SQL) && /Applied 2026-12-21 as migration v599_position_change_resets_count/.test(SQL) && /grant-audit\.sql returned zero rows for this version's objects/.test(SQL));
A("no member, no account id, no dash, neutral pronouns", !/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.test(SQL) && !/(?<![0-9a-f])\d{17,19}(?![0-9a-f])/.test(SQL) && !DASHES.test(SQL) && !GENDERED.test(SQL));

/* ---- 4. the rules, the guides and the entry ---- */
console.log("\n4. The rules and the guides");
const pub1 = R("src/live/part3_content.js"), pub2 = R("src/live/part5b_public2.js"), ctx = { CG: {} }; vm.createContext(ctx);
vm.runInContext(pub1, ctx);
const c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const book = ctx.CG.rulebookForFormat(ctx.CG.CONTENT.rulebook, "basic");
const sec = (n) => (book.chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((s) => s.id === n) || { paragraphs: [] }).paragraphs;
const r29 = "Where a player's position is changed to a different position group (forward, defense or goaltender), the count toward that figure starts over at zero. Only a regular-season game at the new position group whose scheduled puck drop falls after the change counts toward it; a game played before the change, at either position group, does not, and it continues to count toward the player's statistics. A change within the same position group does not affect the count. A change that is reversed before the player plays another regular-season game is treated as if it had not been made.";
const r83 = "Where a player's position is changed to a different position group, the count toward the floor starts over at zero (Rule 2.9).", rS27 = "Where a player's position is changed to a different position group, the count starts over at zero (Rule 2.9). Subject to that, every such regular-season appearance counts toward the floor,";
A("Rule 2.9: the count starts over, what counts, and a change put back in time", sec("2.9")[2].endsWith(r29), sec("2.9")[2]);
A("Rules 8.3 and S2.7 say it and point to 2.9", sec("8.3")[3].includes(r83) && sec("S2.7")[0].includes(rS27));
const live = JSON.stringify(book.chapters), s2 = R("src/s2/js/rulebook.js");
A("no rule still counts a game played before the change", !/whether played before or after the change/.test(live) && !/only games played at the new position group count/.test(live));
A("the Season 2 site's rulebook carries the same text", [r29, r83, rS27].every((t) => s2.includes(t)));
A("the new text keeps the house register: no dashes, they/them", [r29, r83, rS27].every((t) => !DASHES.test(t) && !/ - /.test(t) && !GENDERED.test(t)));
const G1 = R("tools/guides/s2/signup/deck.html"), G2 = R("tools/guides/s2/gamenight/deck.html");
A("the two FAQ guides say the count starts over, and neither says only new-group games count", G1.includes("After a group change, the count starts over.</p>") && G2.includes("Changed group? The count starts over.") && !/new-group/.test(G1 + G2));
const e = ctx.CG.CONTENT.rulebook.changelog.find((c) => c.version === "5.99"), es = JSON.stringify(e || "");
A("5.99 has its entry, in the house style, and names the rules", !!e && /Rule 2\.9/.test(es) && /8\.3/.test(es) && /S2\.7/.test(es) && !DASHES.test(es) && !/ - |[‘’]/.test(es) && !GENDERED.test(es), es.slice(0, 200));

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
