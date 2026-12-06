/* v5.12: a Remove button for each held front office seat in the Control Center's club editor. Commissioner, 2026-12-05:
   "remove scorez from the blackhawks ownership and add a button in the club editer in the control center to remove front
   office seats." The button empties the seat through the same door Save uses (set_team_manager with no member), after a
   second press that names who leaves; the field repaints in place and the editor stays open (seamless interactions); the
   member keeps their roster spot (Rule 2.6). The browser behavior is checked in tools/ui/control.test.cjs.
   Run: node tools/front-office-seat-remove-v512.test.cjs */
const fs = require("fs");
const path = require("path");
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
let fails = 0;
function A(name, cond) { if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name); } }

const cc = R("src/s2/js/pages/control.js"), css = R("src/s2/css/control.css"), ui = R("tools/ui/control.test.cjs");
console.log("\n— the button");
A("one helper draws a seat's picker and, for a held seat only, its Remove button", /function seatField\(k, cur, pool\) \{/.test(cc) &&
  /\(cur \? '<button type="button" class="btn danger" data-cc-unseat="' \+ k \+ '">Remove<\/button>' : ""\)/.test(cc));
A("the editor's Front office fields use it", /'<div class="field" data-cc-seat-field="' \+ k \+ '"><label for="ccEdSeat' \+ k \+ '">' \+ k \+ "<\/label>" \+ seatField\(k, cur, pool\)/.test(cc));
A("the first press only asks, naming who leaves", /b\.dataset\.armed = "1"; b\.textContent = "Remove " \+ who \+ "\?";/.test(cc));
A("the second press writes set_team_manager with no member for that seat", /S2\.write\("set_team_manager", \{ p_team_code: t\.code, p_role: k\.toLowerCase\(\), p_profile: null \}/.test(cc));
A("the field repaints in place; the page is not reset (no router call)", /f\.innerHTML = '<label for="ccEdSeat' \+ k \+ '">' \+ k \+ "<\/label>" \+ seatField\(k, null, pool\);/.test(cc) &&
  !/data-cc-unseat[\s\S]{0,1600}S2\.router\(/.test(cc));
A("a refusal says the league's words and restores the button", /say\("The seat was not removed: " \+/.test(cc));
A("the toast says the member keeps their roster spot (Rule 2.6)", /They keep their roster spot \(Rule 2\.6\)\./.test(cc));
A("the picker and the button share one line, the label never wraps", /\.cc-seat-row \{ display: flex; gap: 8px; align-items: center; \}/.test(css) && /\.cc-seat-row \.btn \{ flex: none; white-space: nowrap; \}/.test(css));
A("the browser suite covers ask, remove and refusal", /the first press asks who leaves and writes nothing/.test(ui) && /the second press empties the seat/.test(ui) && /a refused removal says the league's words/.test(ui));

console.log("\n— the changelog");
const C = JSON.parse(R("src/live/part3_content.js").replace(/^CG\.CONTENT = /, "").replace(/;\s*$/, ""));
const e = C.rulebook.changelog.find((x) => x.version === "5.12");
A("5.12 has its entry", !!e && /Remove/.test(JSON.stringify(e)));
A("in the house style", !!e && !/[—–]| - /.test(JSON.stringify(e)));
console.log(fails ? "\n" + fails + " FAILED" : "\nall passed");
process.exit(fails ? 1 : 0);
