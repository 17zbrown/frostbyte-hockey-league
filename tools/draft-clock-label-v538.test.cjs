/* v5.38 (commissioner, 2026-12-12, with a screenshot of the followed club card naming the New York Islanders "On the clock
   now" before the Season 2 draft had started): "Do not show they are on the clock unless the countdown has started. If it
   is paused, show the label as "Paused" or if we have not started the draft, show the label of "Waiting for Draft" or
   something." Cause: drFromLive maps a draft in setup to status idle with cur 0, so drOn() names the first pick, and every
   label that compared a pick with drOn() said On the clock. Now one definition, drOnWord/drOnChip, says the word by
   state, and every label that names that pick reads it. Browser checks in tools/ui/draftroom.test.cjs ("## v5.38: On the
   clock only while the clock runs"). */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let n = 0, fails = 0;
const A = (name, cond, info) => { n++; if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name + (info !== undefined ? " :: " + JSON.stringify(info).slice(0, 300) : "")); } };

const dr = R("src/s2/js/pages/draft.js"), css = R("src/s2/css/league.css"), ui = R("src/s2/css/ui.css");
/* the code with its comments taken out, so a quote of the ruling in a comment never passes for a label */
const code = dr.replace(/\/\*[\s\S]*?\*\//g, "");

console.log("# one definition: the word for the pick drOn() names, by the draft's state");
const word = (dr.match(/  function drOnWord\(short\) \{[^\n]*\}\n/) || [""])[0], chip = (dr.match(/  function drOnChip\(\) \{[^\n]*\}\n/) || [""])[0];
A("drOnWord and drOnChip sit next to drOn", word && chip && dr.indexOf(word) > dr.indexOf("function drOn() {") && dr.indexOf(word) - dr.indexOf("function drOn() {") < 1200);
const run = (status) => { const box = { DR: { status: status } }; vm.runInNewContext(word + chip + "out = [drOnWord(), drOnWord(true), drOnChip()];", box); return box.out; };
let o = run("live");
A("live: On the clock, a live chip", o[0] === "On the clock" && o[1] === "On the clock" && o[2] === '<span class="chip live">On the clock</span>', o);
o = run("paused");
A("paused: Paused, a warn chip", o[0] === "Paused" && o[1] === "Paused" && o[2] === '<span class="chip warn">Paused</span>', o);
o = run("idle");
A("before the start: Waiting for the draft (Waiting in the board's two-line cell), a plain chip", o[0] === "Waiting for the draft" && o[1] === "Waiting" && o[2] === '<span class="chip">Waiting for the draft</span>', o);
o = run("setup");
A("a state the room does not know reads as not started, never as a running clock", o[0] === "Waiting for the draft" && o[2] === '<span class="chip">Waiting for the draft</span>', o);

console.log("# every label that names that pick reads it");
A("no First on the clock anywhere", !/First on the clock/.test(dr));
A("no hard-coded On the clock chip left", !/chip live">On the clock/.test(code));
A("On the clock is written only in drOnWord, the head's live kicker and the club card's live status",
  (code.match(/"On the clock"/g) || []).length === 2 && /\(st === "live" \? \(you \? "You are on the clock" : "On the clock"\) : drOnWord\(\)\)/.test(code) &&
  /DR\.status === "live" \? "On the clock now" : DR\.status === "paused" \? "Paused, picks next when the draft resumes" : "Waiting for the draft, picks first"/.test(code));
A("the head says when the first pick comes before the start", /\(st === "idle" \? "First pick when the draft starts: round " : "Round "\)/.test(code));
A("the clock is a timer only while it runs or is paused, and says which", /id="drClock"' \+ \(st === "live" \? ' role="timer" aria-label="Time left on the clock"' : st === "paused" \? ' role="timer" aria-label="Time left, paused"' : ""\) \+ '>0:00<\/span>/.test(code));
A("the board cell: Waiting, Paused or On the clock, and its label the full words", /k === cur \? drOnWord\(true\) : ""/.test(code) && /k === cur \? drOnWord\(\)\.toLowerCase\(\) : "still to come"/.test(code));
A("the round list and the followed club's row both show the state chip", (code.match(/k === cur \? drOnChip\(\)/g) || []).length === 2);
A("the round mark only while the clock runs (red dot) or is paused (a pause mark in the tab's ink), never before the start",
  /run = DR\.status === "live" \|\| DR\.status === "paused"/.test(code) && /r === live && run \? '<i class="lg-dr-dot' \+ \(DR\.status === "paused" \? " paused" : ""\) \+ '" aria-hidden="true"><\/i><span class="sr">, ' \+ drOnWord\(\)\.toLowerCase\(\) \+ "<\/span>"/.test(code) &&
  /\.lg-dr-dot\.paused \{ width: 6px; height: 8px; border-radius: 0; background: none; border: solid currentColor; border-width: 0 2px; \}/.test(css));
A("no Follow the clock before the start", /if \(live && run && !DR\.follow\) chips\.push\(/.test(code));
A("the live chip's text is mixed toward ink in light and keeps the plain token in a dark scope (AA on the highlighted row)",
  /\.chip\.live \{ background: color-mix\(in srgb, var\(--live\) 14%, transparent\); color: color-mix\(in srgb, var\(--live-ink\) 72%, var\(--ink\)\); \}/.test(ui) &&
  /\[data-theme="dark"\] \.chip\.live \{ color: var\(--live-ink\); \}/.test(ui));

console.log(n + " checks, " + fails + " failed");
if (fails) process.exit(1);
