/* Management salaries and the dressing rule agree across every surface.
   Run: node tools/mgmt-and-dressing.test.cjs

   Commissioner rulings (2026-08-24): management cap hits are Owner $0 / GM $3M / AGM $3M, and a
   player dresses anywhere within his position GROUP. Both facts live in several places, and the
   audit found them disagreeing — the rulebook said GM $0 while the season config and briefing said
   GM $3M; the Control Center still defaulted new seasons to a 15-man roster and a $60M cap. */
const fs = require("fs"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const content = R("src/live/part3_content.js"), live = R("src/live/part_live.js");
const briefing = (() => { try { return R("CGHL-Season1-Owners-Briefing-DISCORD.txt"); } catch { return ""; } })();

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };
const rb = JSON.parse(content.match(/CG\.CONTENT = (\{[\s\S]*?\});\n/)[1]).rulebook;
const sec = (id) => { for (const c of rb.chapters) for (const s of c.sections) if (s.id === id) return s.paragraphs.join(" "); throw new Error("no " + id); };

console.log("— management salaries: Owner $0 / GM $3M / AGM $3M, everywhere");
{
  const r26 = sec("2.6");
  /* v2.62: Owner $0, GM $0, AGM $2,000,000 */
  A("Rule 2.6 puts the AGM at a flat $2,000,000", /* v4.86 (commissioner, 2026-12-01: "remove the phrase"): the tertiary-contract words are gone */ /Assistant General Manager counts a flat \$2,000,000/.test(r26));
  /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
  A("...with the Owner and GM at $0", /the Owner and the General Manager each count \$0 against the salary cap/.test(r26));
  A("...and no longer says the GM counts $0", !/the Owner and the General Manager count \$0/.test(r26));
  if (briefing) A("the owners' briefing agrees (Owner $0, GM $3M, AGM $3M)", /Owner counts \$0 against the cap, GM \$3M, AGM \$3M/.test(briefing));
  A("the Control Center defaults a new Owner salary to $0, not $3M", /s\.owner_salary==null\?0:s\.owner_salary/.test(live));
}

console.log("\n— new-season defaults match the real league shape");
{
  /* v2.48: basic is the league standard, so a new season now defaults to basic's numbers —
     (v2.51) 15-man roster, $50M cap, deadline week 4, 6 weeks — read live from
     CG.FORMAT_RULES.basic rather than hardcoded literals in seasonForm. */
  A("a new season defaults to CG.FORMAT_RULES.basic's roster shape and trade deadline",
    /salary_cap:CG\.FORMAT_RULES\.basic\.salary_cap, roster_max:CG\.FORMAT_RULES\.basic\.roster_max,/.test(live) &&
    /trade_deadline_week:CG\.FORMAT_RULES\.basic\.trade_deadline_week, weeks:CG\.FORMAT_RULES\.basic\.weeks/.test(live));
  A("...and CG.FORMAT_RULES.basic itself is the 15-man / $50M / week-4 / 6-week shape (v2.51), not the old 17 / $40M / week-6",
    /basic: \{[\s\S]*?roster_max:15,[\s\S]*?salary_cap:50000000, weeks:6, trade_deadline_week:4,/.test(live) &&
    !/salary_cap:60000000/.test(live));
}

console.log("\n— any rostered player may be dressed at any position (v5.84, Q1 (a))");
{
  const r21 = sec("2.1");
  /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
  A("Rule 2.1 organizes the active roster by position group", /Each club ices its lineup from an active roster organized by position group/.test(r21));
  /* v3.40 lifted the position lock and made it a season setting, so the group-dressing rule moved
     from "what is in force" to "what is in force WHEN THE LOCK IS ON", and now lives in Rule 5.2. */
  /* v5.84 (commissioner, 2026-12-17, approving the position-ruling list: "Approve all (a)"; the ruling: "there is no
     position lock, so any player can play any position at the end of the day"): Q1 (a) deletes the lock from the book
     rather than keeping it as a season setting, and the group-dressing rule of Rule 5.2 goes with it. The group now
     decides only the roster's composition (Rule 2.1) and which games count toward the playoff floor (Rules 8.3, S2.7). */
  A("...no lock now, not even as a season setting: the assignment does not limit where a player is dressed",
    !/position lock/i.test(r21) && /it does not limit where the player may be dressed: any player on a club's roster may be dressed at any position, goal included\./.test(r21));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): "The lock is not in force for Season 1" became "The lock is not in force for Season 2 (Rule S2.7)." */
  /* v5.84 (Q1 (a), above): and that sentence went with the lock */
  A("...so no season's lock is stated in force or not", !/The lock is not in force/.test(r21));
  A("...so any rostered player may be dressed anywhere", /any player on a club's roster may be dressed at any position/.test(r21));
  const r52 = sec("5.2");
  /* v5.84 (Q1 (a), above): the group rule kept "for a season that turns the lock back on" is deleted */
  A("...and no group rule survives in Rule 5.2 for a season that might turn a lock back on",
    !/a rostered forward may be dressed at any forward position, a rostered defenseman at either defense position, a goaltender only in goal/.test(r52) &&
    /Any player may be dressed at any position, goal included, and the positions a player lists are preferences rather than limits/.test(r52));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the weekly appearance limits are deleted, so both "appearance limits" clauses went and 5.2 stops at "may be dressed at any position." */
  A("...and no appearance limit is tied to the lock any more (the weekly limits are deleted)",
    /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
    /* v5.84 (Q1 (a), above): "Where the lock is not in force" and the lineup tools sentence are deleted with the lock */
    !/Where the lock is not in force/.test(r52) && !/The league's lineup tools apply whatever is in force/.test(r52) && !/the appearance limits of this rule apply to that player unchanged/.test(r52) && !/the appearance limits of Rule 5\.2 were not changed by that decision/.test(r21));
  A("...and the old 'only at an assigned position' wording is gone (v4.15: in any pronoun)", !/only at (?:his|her|their|the player's|that player's|its) assigned position/.test(r21));
  A("the changelog records v2.26", rb.changelog.some((c) => c.version === "2.26" && /any position within their group/.test(c.summary)));
}

console.log(`\n${ok ? "PASS" : "FAIL"}`);
process.exit(ok ? 0 : 1);
