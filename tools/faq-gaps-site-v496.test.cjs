/* v4.96 (2026-12-02): what the retaken FAQ guide captures showed wrong in v4.95. The Withdraw my sign-up button sat on top
   of the first checklist row on You > Your season (the section is a two-row subgrid beside Last three games, hq.css
   .hqx-pair, and the button was a third child), and the Waivers and bidding permission's description ran to six lines in
   the Owner's table. The office guide's note named the old row, and the guide suite's fictional members carried no
   suggested server, so the Game nights capture showed a read failure instead of the roster's answers.
   Run: node tools/faq-gaps-site-v496.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const you = R("src/s2/js/pages/you.js"), hq = R("src/s2/js/pages/hq.js"), css = R("src/s2/css/hq.css");

console.log("\n1. Your season: the checklist and the Withdraw door are one child of the section");
const at = you.indexOf("function s2RegInner(p)"), body = you.slice(at, you.indexOf("function withdrawSignupSheet()", at));
A("the pair is still a two-row subgrid, so the section may hold two children", css.includes(".hqx-pair > .hqx-block { display: grid; grid-row: span 2; grid-template-rows: subgrid; align-content: start; }"));
A("the checklist opens inside a wrapper", body.includes("'<div><div class=\"list hqx-list hqx-checklist\">' + check.map("));
A("the Withdraw door closes the same wrapper", body.includes("data-ya=\"su-withdraw\">Withdraw my sign-up</button></div>' : \"\") + \"</div>\";"));
A("the section is head plus one element: two children", (body.match(/return head\(/g) || []).length === 1 && body.includes('size: "d-2 sec-h-sm", p: when })'));   /* v6.20: the paragraph follows the sign-up window (tools/signup-wording-v620.test.cjs reads its words) */

console.log("\n2. The permission row is one plain line");
A("Waivers and bidding: claims and bids, and who makes them under Owner approves", hq.includes('["freeagents", "Waivers and bidding", "Waiver claims and Saturday bids. Under Owner approves, only the Owner makes them", true],'));
A("v4.95's two sentences are gone", !hq.includes("A claim or a live bid cannot wait for approval"));

console.log("\n3. Game nights: the suggested servers stand apart from the picks card");
A("a gap above the block, and the count set off from the title", R("src/s2/css/hq.css").includes(".hqx-srv + .hqx-tgrp { margin-top: 22px; }") && hq.includes("h + ' · <span class=\"num\">' + answered + \" of \" + ids.length + \" answered</span></h4>\""));

console.log("\n4. The guides");
/* FAQ guides follow-up (2026-12-02, after v5.00): the FAQ guides' v4.96 pass rewrote this note to name the rows by their new labels; what this pins stays: the
   note never names the old "Waivers" row */
A("the office guide's note no longer names the old Waivers row (the table beside it names the rows)", !R("tools/guides/s2/office/deck.html").includes("(<b>Waivers</b>)") && /Waivers and bidding/.test(R("tools/guides/s2/office/deck.html")));
const shots = R("tools/ui/guides/shots.test.cjs");
A("the guide suite's fictional members carry a suggested server, in both profiles tables", (shots.match(/in_guild: true, preferred_server: SRV\(i\) \}\)\)/g) || []).length === 2 && shots.includes('const SRV = (i) => [null, "NA Central"'));

console.log("\n5. The changelog");
global.window = global; global.CG = {};
vm.runInThisContext(R("src/live/part3_content.js"));
const e = CG.CONTENT.rulebook.changelog.find((c) => c.version === "4.96");
A("the changelog has a 4.96 entry", !!e && !!e.summary && Array.isArray(e.items) && e.items.length >= 2);
A("the entry keeps the house rules (no em or en dashes)", !!e && !/[–—]/.test(JSON.stringify(e)));

console.log("\n" + (n - fail) + " of " + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
