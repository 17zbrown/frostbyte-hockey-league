/* Rule 2.1 — training camp sits BESIDE the seventeen, never inside it.
   Run: node tools/roster-shape.test.cjs

   Why this file exists: the rulebook says a club may carry up to three training-camp players
   "beyond its seventeen active spots", but every roster-space check counted all roster_spots
   rows — camp included — against roster_max. A club carrying 3 camp players had an effective
   14-man active roster: free agency, rookie bids, the Sign button and automatic placement all
   told them they were full three players early.

   Worse, the trigger that decides where a NEW signing lands still used the pre-v2.7 shape
   (forwards 6, defense 4 — twelve players), so a club's 7th forward or 5th defenseman was
   silently diverted into training camp with an active spot standing empty.

   Rehearsed against production and rolled back:
     · a complete 17-man shape now lands entirely on the active roster (active=17, camp=0)
     · an 18th player at a full position is parked in camp (active=17, camp=1)
     · calling him up is refused by check_roster_structure with the Rule 2.1 message
     · pro_roster_count reports 17 of 17 while 18 rows sit on file
   (check_roster_structure_trg is DEFERRABLE INITIALLY DEFERRED — it never fires inside a
    rolled-back DO block unless you SET CONSTRAINTS ... IMMEDIATE first.) */
const fs = require("fs"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const live = R("src/live/part_live.js");
const hub = R("src/live/part6_hub.js");
const pub = R("src/live/part5a_public.js");
const engine = R("src/live/part2_engine.js");
const content = R("src/live/part3_content.js");

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };

console.log("— the rulebook is the authority, and it says 'beyond'");
{
  /* v2.48: basic is now the league standard, and it carries the EIGHTEEN-man shape
     (9 F / 6 D / 3 G) — the seventeen-man (9 F / 6 D / 2 G) shape this file used to pin is
     preserved verbatim as the shelved full-format text (section.full). */
  const rb = JSON.parse(content.match(/CG\.CONTENT = (\{[\s\S]*?\});\n/)[1]).rulebook;
  const sec = (id) => { for (const ch of rb.chapters) for (const s of ch.sections) if (s.id === id) return s.paragraphs.join(" "); throw new Error("no " + id); };
  const secFull = (id) => { for (const ch of rb.chapters) for (const s of ch.sections) if (s.id === id) return (s.full || s.paragraphs).join(" "); throw new Error("no " + id); };
  const r21 = sec("2.1"), r21f = secFull("2.1");
  /* v3.55 (commissioner, 2026-09-28): "Cap the Training camps at 8 players each" */
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the club camp of up to ten beside the active roster became "no club training camps (Rules S2.4 and S2.5)" */
  A("there are no club training camps, so no camp of up to ten beside the active roster (v3.58 until v5.77)",
    /no maximum in any position group and no club training camps \(Rules S2\.4 and S2\.5\)\./.test(r21) &&
    !/camp is unlimited/.test(r21) &&
    !/A club may carry up to ten \(10\) training-camp players in addition to its active roster/.test(r21) &&
    /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
    !/in addition to its active roster, and no player joins a camp that already holds ten, by any means\./.test(r21));
  /* v3.26: the shape is still a published season setting; what changed is that 2.1 now states the
     IN-FORCE form (complete lines plus flex players) instead of leading with the full format's
     per-group quota and offering lines-plus-flex as an alternative. */
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the composition published as the greatest number per group (Season 1's 7 F / 5 D / 3 G) became the minimum number per group */
  A("...and the active-roster shape is a season setting the commissioner publishes, as minimums per group (6 F / 4 D / 1 G for Season 2; maximums, 7 F / 5 D / 3 G, from v3.64 until v5.77)",
    /commissioner shall determine, for each season, the size and composition of the active roster/.test(r21) &&
    /The composition is published as the minimum number of forwards, defensemen and goaltenders a club must carry on its active roster, together with the total it may not exceed\./.test(r21) &&
    !/The composition is published as the greatest number of forwards, defensemen and goaltenders a club may carry/.test(r21) &&
    !/For Season 1 the composition was seven \(7\) forwards, five \(5\) defensemen and three \(3\) goaltenders/.test(r21) &&
    /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
    /the forward group may hold centers, left wings and right wings in any combination/.test(r21) &&
    /the defense group may hold left and right defensemen in any combination/.test(r21) &&
    /the goaltending group holds only goaltenders/.test(r21));
  /* v3.40 split the two questions apart: what a club may CARRY (this rule, unchanged) and where it
     may DRESS him (the position lock, now a setting and lifted for Season 1). */
  /* v5.84 (commissioner, 2026-12-17, approving the position-ruling list: "Approve all (a)"; the ruling: "there is no position lock, so any player can play any position at the end of the day"): Q1 (a) deletes the lock, so the pointer from what a club may carry now leads to a paragraph where any rostered
     player may be dressed at any position (edits 1 and 3); composition and dressing stay two questions */
  A("...and composition is still distinguished from dressing, with no lock",
    /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
    /A club may dress any of those players at any position, goal included, as the next paragraph provides\./.test(r21) && !/position lock/.test(r21));
  A("the shelved full-format text still carries the seventeen-man, 2-goaltender shape (v2.41)",
    /up to three \(3\) training-camp players beyond its seventeen active spots/.test(r21f) &&
    /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed): the aside on the goaltender
       group went; the operative sentence that the listed position binds only in goal stays */
    /and two \(2\) goaltenders\. A club short of left defensemen may carry an extra right defenseman, and a club short of centers an extra wing; the listed position binds only in goal\./.test(r21f) &&
    !/the one position locked to its exact role/.test(r21f));
}

console.log("\n— every client roster count excludes training camp");
{
  /* three separate sites counted byTeam wholesale; each one is a place a manager was told
     "full" while an active spot sat empty */
  const counts = live.match(/\(lg\.byTeam(?:&&lg\.byTeam)?\[?[^\]]*\]?\|\|\[\]\)\.filter\(function\(p\)\{ return p\.squad!=="tc"; \}\)\.length/g) || [];
  /* v3.55: the waived-player sign dialog counts the active roster too, to say he joins camp when it is full;
     v3.64 keeps those rows (proRows) to count his position group as well */
  A("the manager dashboard and the free-agency desk filter camp out (the random assigner moved into the database, v2.35)",
    counts.length === 2, counts.length + " sites");
  A("...and so does the sign dialog, by total and by group (v3.64)",
    /var proRows = t \? \(lg\.byTeam\[t\.code\]\|\|\[\]\)\.filter\(function\(p\)\{ return p\.squad!=="tc"; \}\) : \[\];/.test(live));
  A("no client site counts the raw roster length against the cap any more",
    !/var rosterN=\(lg\.byTeam(&&lg\.byTeam)?\[[^\]]*\]\|\|\[\]\)\.length/.test(live) &&
    !/counts\[t\.code\]=\(lg\.byTeam\[t\.code\]\|\|\[\]\)\.length;/.test(live));
  /* v2.48: the shape is no longer a hardcoded 9/6/2 in the Squad Room — it now reads
     CG.ROSTER_QUOTA (basic 9/6/3, full 9/6/2) and CG.CAMP_MAX so the same code enforces
     whichever format the season is running. */
  A("the Squad Room reads the format's shape from CG.ROSTER_QUOTA, not a hardcoded 9/6/2",
    /cap = CG\.ROSTER_QUOTA\[grp\]/.test(hub));
  A("...counting only pro players toward it", /x\.squad!=="tc" && CG\.posGroup\(x\.pos\)===grp/.test(hub));
  A("...and camp itself is capped at CG.CAMP_MAX, not a hardcoded three",
    /x\.squad==="tc"; \}\)\.length < CG\.CAMP_MAX/.test(hub));
}

console.log("\n— the roster size fallbacks tell the truth (format-derived, not the pre-v2.7 12/15)");
{
  A("no stale ||15 fallback survives in the live bundle",
    !/roster_max\|\|15/.test(live) && !/ROSTER_MAX\|\|15/.test(live) && !/ROSTER_MAX\|\|15/.test(pub));
  /* v2.48: ROSTER_MAX no longer defaults to a literal 17 — it derives from CG.fmt("roster_max"),
     which is 18 in basic (the league standard) and 17 in the shelved full format. */
  A("ROSTER_MAX derives from the season's format via CG.fmt, not a hardcoded 17",
    /CG\.ROSTER_MAX = \(season && season\.roster_max\) \|\| CG\.fmt\("roster_max", season\);/.test(live));
  A("...and the basic default is fifteen (v2.51: two full lines plus three flex), the full default seventeen",
    /basic: \{[\s\S]*?roster_max:15,/.test(live) && /full: *\{[\s\S]*?roster_max:17,/.test(live));
  A("the public blurb quotes the live, format-derived number",
    /\(CG\.ROSTER_MAX\|\|CG\.fmt\("roster_max"\)\)\+"-player roster/.test(pub));
}

console.log("\n— the reason each fix exists is written down where the next reader will look");
{
  A("the dashboard counter cites the rule", /training-camp players are carried BEYOND the seventeen/.test(live));
  A("the free-agency desk explains the Sign button", /disabled the Sign button three players early/.test(live));
  A("the random assigner runs inside the database, position by position (v2.35)", /CG\.sb\.rpc\("preseason_random_assign"\)/.test(live) && !/origin:"preseason_random" \}\);/.test(live));
}

console.log("\n— training-camp salaries COUNT against the cap (Rule 2.5, commissioner ruling 2026-09-02)");
{
  /* This REVERSES the 2026-08-18 ruling that put camp outside the cap (rulebook v2.24). Camp is
     still outside the seventeen ACTIVE SPOTS — only the money changed. */
  const rb2 = JSON.parse(content.match(/CG\.CONTENT = (\{[\s\S]*?\});\n/)[1]).rulebook;
  const sec = (id) => { for (const ch of rb2.chapters) for (const x of ch.sections) if (x.id === id) return x.paragraphs.join(" "); throw new Error("no " + id); };
  A("the client payroll counts camp players",
    /return s \+ \(waived\[p\.id\] \? 0 : \(p\.salary\|\|0\)\);/.test(engine));
  A("...and says why, pointing at the database it mirrors",
    /Training-camp salaries COUNT against the cap/.test(engine) && /mirrors\s+public\.team_cap_used/.test(engine));
  A("...with no camp exemption left in the sum", !/p\.squad==="tc"\) \? 0/.test(engine));
  {
    const m = engine.match(/CG\.teamPayroll = function[\s\S]*?\n\};/);
    const ctx = { CG: {} };
    require("vm").createContext(ctx);
    require("vm").runInContext("CG.teamPayroll = " + m[0].replace(/^CG\.teamPayroll = /, ""), ctx);
    const lg = { byTeam: { X: [
      { id: "a", salary: 3000000 },
      { id: "b", salary: 2000000 },
      { id: "c", salary: 9000000, squad: "tc" },   /* camp: now counts */
    ] } };
    A("a camp salary is inside the payroll", ctx.CG.teamPayroll(lg, "X") === 14000000,
      `${ctx.CG.teamPayroll(lg, "X")}`);
  }
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the club camp salary inside the payroll became a training camp pool player who counts against neither the cap nor the roster limit (Rule S2.5) */
  A("Rule 2.5: a training camp pool player on an accepted request counts against neither the club's cap nor its roster limit, and the camp salary sentences are gone",
    /A training camp pool player who plays for a club on an accepted request counts against neither that club's salary cap nor its roster limit \(Rule S2\.5\)\./.test(sec("2.5")) &&
    !/A training-camp player's salary forms part of that payroll, even though camp is carried outside the active roster\./.test(sec("2.5")) &&
    !/A club that carries a player in camp bears that player's full salary against the cap from the moment they are placed there/.test(sec("2.5")));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): 2.1's camp salary sentence went with the club camps; 2.1 now says there are no club training camps */
  A("Rule 2.1 agrees: no club training camps, so no camp salary sentence", /no club training camps \(Rules S2\.4 and S2\.5\)/.test(sec("2.1")) && !/salary counts against the club's salary cap as an active player's does/.test(sec("2.1")) /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */);
  /* v5.77 (commissioner 2026-12-17, "Delete them"): camp carried outside the composition became a pool player who counts against no roster limit (Rule 2.5) */
  A("...and a pool player still takes no roster spot (Rule 2.5), with 2.1's camp and depth sentences gone",
    /counts against neither that club's salary cap nor its roster limit \(Rule S2\.5\)/.test(sec("2.5")) &&
    !/training-camp players in addition to its active roster/.test(sec("2.1")) && !/Camp is not counted against the published composition\./.test(sec("2.1")));
}

console.log("\n— the rulebook carries the cap ruling, and the reversal is on the record");
{
  const rb = JSON.parse(content.match(/CG\.CONTENT = (\{[\s\S]*?\});\n/)[1]).rulebook;
  const sec = (id) => { for (const ch of rb.chapters) for (const s of ch.sections) if (s.id === id) return s.paragraphs.join(" "); throw new Error("no " + id); };
  /* the binding book: every chapter's paragraphs (Appendix A, the shelved full format, is rendered from s.full and keeps its camp text) */
  const binding = rb.chapters.map((ch) => ch.sections.map((s) => s.paragraphs.join(" ")).join(" ")).join(" ");
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the club camp salary inside the payroll became a pool player outside both the cap and the roster limit (Rule S2.5) */
  A("Rule 2.5: a pool player is outside the cap, and no camp salary is part of the payroll",
    /training camp pool player who plays for a club on an accepted request counts against neither that club's salary cap nor its roster limit/.test(sec("2.5")) &&
    !/training-camp player's salary forms part of that payroll/.test(sec("2.5")));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the camp cap hit from placement, unchanged by a call-up, went with the club camps and the call-ups (no Season 2 counterpart) */
  A("...and the camp cap hit from placement, unchanged by a call-up, is gone from the binding book",
    !/from the moment they are placed there/.test(binding) &&
    !/calling the player up to the active roster does not change their cap hit/.test(binding) /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */);
  /* v5.77 (commissioner 2026-12-17, "Delete them"): 2.1 no longer defines a camp, so its camp salary sentence is gone; it says there are no club training camps */
  A("Rule 2.1 defines no camp any more: no club training camps, and no camp salary sentence",
    /no club training camps \(Rules S2\.4 and S2\.5\)/.test(sec("2.1")) &&
    !/salary counts against the club's salary cap as an active player's does/.test(binding) /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */);
  A("no paragraph anywhere still claims the exemption",
    !rb.chapters.some((ch) => ch.sections.some((x) => {
      const t = x.paragraphs.join(" ");
      return /(salaries do not count|is not part of that payroll|and outside the cap with them)/i.test(t);
    })));
  A("the changelog records the v2.24 exemption it replaced",
    rb.changelog.some((c) => c.version === "2.24" && /does not count against the salary cap/.test(c.summary)));
  A("...and v2.29 reversing it",
    rb.changelog.some((c) => c.version === "2.29" && /now counts against their club's salary cap/.test(c.summary)));
}

console.log(`\n${ok ? "PASS" : "FAIL"}`);
process.exit(ok ? 0 : 1);
