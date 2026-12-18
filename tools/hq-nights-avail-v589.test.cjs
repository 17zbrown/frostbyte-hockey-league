/* v5.89: Team HQ's Game nights tab reads its own answers. node tools/hq-nights-avail-v589.test.cjs
   Commissioner, 2026-12-17: "about 50% of the time, the game night tab in the team HQ shows that nobody has submitted any
   availability". The answers come from the lineup layer's club read (S2.lineups.load), which only the Lineups tab and a
   lineup sheet asked for, and its landing never repainted the grid: Game nights opened first drew an empty week. */
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const hq = fs.readFileSync(path.join(root, "src/s2/js/pages/hq.js"), "utf8");
const lu = fs.readFileSync(path.join(root, "src/s2/js/pages/lineups.js"), "utf8");
let fail = 0;
const A = (name, cond) => { console.log((cond ? "  ok   " : "  FAIL ") + name); if (!cond) fail++; };
const fn = (src, name) => { const i = src.indexOf("function " + name + "("); if (i < 0) return ""; const j = src.indexOf("\n  function ", i + 10); return src.slice(i, j < 0 ? undefined : j); };

console.log("1. one test of whether this club's answers are in");
A("availRead: the lineup layer's read is for this club and ready",
  /function availRead\(code\) \{[^\n]*s\.code === code && s\.state === "ready"; \}/.test(hq));
A("availWait asks for the read itself, never again after this club's read failed (no repaint loop), and draws the wait",
  /if \(LU && LU\.ensure && !\(s && s\.code === code && s\.state === "error"\)\) LU\.ensure\(code\);\n\s+return LU && LU\.liveWait \? LU\.liveWait\(\) : "";/.test(fn(hq, "availWait")));

console.log("\n2. every view that counts answers waits for the read, never draws an empty week");
A("Game nights asks for the read when it opens", /availWait\(code\);/.test(fn(hq, "paneNights")));
A("the grid draws the wait until the read is in", /if \(!availRead\(code\)\) return availWait\(code\);\n\s+return gridFor\(/.test(fn(hq, "gridInner")));
A("the grid's heading says it is reading, not that players are still to answer",
  /ready = availRead\(code\), missing = rv && ready \?/.test(fn(hq, "gridHead")) && /h: !ready \? "Reading the club's answers" : missing \?/.test(fn(hq, "gridHead")));
A("Lineup readiness on the Overview waits too", /if \(!availRead\(code\)\) return '<section class="hqx-block">'[^\n]*availWait\(code\)/.test(fn(hq, "readyInner")));
A("the nav badge counts no missing answers from no read", /var missing = rv && availRead\(code\) \?/.test(fn(hq, "hqMeta")));

console.log("\n3. the read's landing repaints the grid in place");
const after = fn(lu, "afterLineupChange");
A("afterLineupChange repaints the grid and its heading", /repaint\("grid", HQ\.gridInner\)/.test(after) && /repaint\("gridh", function \(\) \{ return HQ\.gridHead\(club\(\)\); \}\)/.test(after));
A("hq.js hands the grid's pieces to the lineup layer", /gridHead: gridHead, gridInner: gridInner,/.test(hq));
A("the lineup layer hands ensure and liveWait to hq.js", /ensure: ensure, liveWait: liveWait,/.test(lu));
A("a failed or finished read both end in afterLineupChange (reread's done on both paths)",
  /function reread\(code\) \{ var done = function \(\) \{ afterLineupChange\(\);[^\n]*load\(code\)\.then\(done, done\); \}/.test(lu));

console.log(fail ? "\n" + fail + " FAILED" : "\nALL PASSED");
process.exit(fail ? 1 : 0);
