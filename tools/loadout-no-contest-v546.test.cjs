/* v5.46 (2026-12-12): No Contest is banned at the Red tier, like Stick ’Em Up and Big Tipper (Rule 4.5). Commissioner,
   2026-12-12: "can you also ban Red No Contest?" This file pins the rule sentence in the source and in both rendered
   books (the Season 2 site's committed rulebook.js and the live bundle, which npm test builds first), both survey copies
   of the ban list against the rule's own text in both directions (a ban the survey lacks fails here, not only a survey
   tag the rule lacks, which tools/season2-survey-v423.test.cjs already caught), the loadout guide's No Contest row with
   EA's red icon for it, and the 5.46 changelog entry, found by version, never by changelog[0]. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.resolve(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
let n = 0, fails = 0;
const A = (name, ok, got) => {
  n++;
  if (ok) console.log("ok   " + name);
  else { fails++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 300))); }
};

const NEW = "Three (3) further abilities are banned at the Red tier only: Stick ’Em Up, Big Tipper and No Contest, each of which may be equipped below that tier.";
const OLD = "Two further abilities are banned at the Red tier only";
const EVERY = ["Truculence", "Spark Plug", "Hipster", "Pressure+", "Unstoppable Force", "Big Rig"];
const RED = ["Stick ’Em Up", "Big Tipper", "No Contest"];

console.log("— Rule 4.5: No Contest is banned at the Red tier only");
const cx = { window: {}, CG: {} }; vm.createContext(cx); vm.runInContext(R("src/live/part3_content.js"), cx);
const rb = cx.CG.CONTENT.rulebook;
const r45 = rb.chapters.flatMap((c) => c.sections).find((s) => s.id === "4.5").paragraphs.join(" ");
A("the Red-tier sentence names No Contest with Stick ’Em Up and Big Tipper, each still legal below Red", r45.indexOf(NEW) >= 0,
  r45.slice(Math.max(0, r45.indexOf("Red tier only") - 60), r45.indexOf("Red tier only") + 140));
A("the old two-ability sentence is gone from the source", R("src/live/part3_content.js").indexOf(OLD) < 0);
const every = ((r45.match(/banned at every tier the game offers them: ([^.]+)\./) || [])[1] || "").split(/, | and /).filter(Boolean);
const red = ((r45.match(/banned at the Red tier only: (.+?), each of which may be equipped below that tier/) || [])[1] || "").split(/, | and /).filter(Boolean);
A("six abilities at every tier, unchanged, and three at the Red tier only", JSON.stringify(every) === JSON.stringify(EVERY) && JSON.stringify(red) === JSON.stringify(RED), { every, red });

console.log("— the rendered books");
const s2 = { window: {} }; vm.createContext(s2); vm.runInContext(R("src/s2/js/rulebook.js"), s2);
const RB2 = (s2.window.S2 || {}).RB || { chapters: [], changelog: [] };
const s2sec = RB2.chapters.flatMap((c) => c.sections || []).find((s) => s.id === "4.5");
const s2r45 = s2sec ? s2sec.paragraphs.join(" ") : "";
A("the Season 2 site's rulebook, the book members read, carries the new sentence and not the old", s2r45.indexOf(NEW) >= 0 && s2r45.indexOf(OLD) < 0);
const idx = path.join(ROOT, "index.html");
A("the live bundle carries it too (build it first: node src/live/build.cjs index.html)", fs.existsSync(idx) && R("index.html").indexOf(NEW) >= 0 && R("index.html").indexOf(OLD) < 0);

console.log("— both survey copies follow the rule, each way");
/* the survey shows a quiet "Banned now" tag; a ban missing from its list would drop the tag without a word */
const arr = (src, re) => { const m = src.match(re); try { return m ? JSON.parse(m[1]) : null; } catch (e) { return null; } };
const s2sv = R("src/s2/js/survey.js"), lsv = R("src/live/part11_survey.js");
const s2All = arr(s2sv, /var BAN_ALL = (\[[^\]]*\])/), s2Red = arr(s2sv, /BAN_RED = (\[[^\]]*\])/);
const lAll = arr(lsv, /bannedEvery: (\[[^\]]*\])/), lRed = arr(lsv, /bannedRed: (\[[^\]]*\])/);
A("the Season 2 site's survey bans at every tier exactly what Rule 4.5 bans there", JSON.stringify(s2All) === JSON.stringify(every), s2All);
A("the Season 2 site's survey bans at Red exactly what Rule 4.5 bans at Red only", JSON.stringify(s2Red) === JSON.stringify(red), s2Red);
A("the live bundle's survey bans at every tier exactly what Rule 4.5 bans there", JSON.stringify(lAll) === JSON.stringify(every), lAll);
A("the live bundle's survey bans at Red exactly what Rule 4.5 bans at Red only", JSON.stringify(lRed) === JSON.stringify(red), lRed);

console.log("— the loadout guide shows it");
const deck = R("tools/guides/s2/loadout/deck.html");
A("the chart's No Contest row: Allowed in gold and blue, EA's red icon in red",
  deck.indexOf('<li><span>No Contest</span><span class="c"><em>Allowed</em></span><span class="c"><em>Allowed</em></span><span class="c"><img data-art="xf/no_contest_red.png" alt=""></span></li>') >= 0);
const png = path.join(ROOT, "tools/guides/art/xf/no_contest_red.png");
const b = fs.existsSync(png) ? fs.readFileSync(png) : null;
/* EA's NHL 26 X-Factors hub, No Contest page (the source of the other 24 icons, rule v2.53): a 1024 px square PNG */
A("EA's red No Contest icon is in tools/guides/art/xf, a 1024 px square PNG like the others",
  !!b && b.length > 24 && b.subarray(1, 4).toString() === "PNG" && b.readUInt32BE(16) === 1024 && b.readUInt32BE(20) === 1024,
  b && b.length > 24 ? [b.subarray(1, 4).toString(), b.readUInt32BE(16), b.readUInt32BE(20)] : "missing");
const meta = JSON.parse(R("tools/guides/s2/loadout/meta.json"));
A("the forum post names No Contest among the Red-tier bans and stays within 280 characters",
  /plus Stick ’Em Up, Big Tipper and No Contest in red\./.test(meta.body) && meta.body.length <= 280, meta.body);

console.log("— the 5.46 changelog entry");
const e = (rb.changelog || []).find((c) => c.version === "5.46");
A("the 5.46 entry is dated 2026-12-12 and says No Contest is banned at the Red tier", !!e && e.dateIso === "2026-12-12" && /No Contest/.test(e.summary) && /Red tier/.test(e.summary), e);
A("its items name Rule 4.5 and the tiers where No Contest stays legal", !!e && e.items.some((x) => /Rule 4\.5/.test(x)) && e.items.some((x) => /Gold and Blue tiers/.test(x)), e && e.items);
A("the entry keeps the house rules (no em or en dashes, no spaced hyphens)", !!e && !/[—–]|\s-\s/.test(e.summary + " " + e.items.join(" ")));
A("the Season 2 site's version history carries 5.46 with its summary", (RB2.changelog || []).some((c) => c.version === "5.46" && /No Contest/.test(c.summary || "")));

console.log("\n" + (fails ? fails + " of " + n + " FAILED" : "all " + n + " passed"));
process.exit(fails ? 1 : 0);
