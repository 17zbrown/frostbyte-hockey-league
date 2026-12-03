/* v5.08 (2026-12-03): ruling R11, what a trade request's words say about who can read it (commissioner: "Yes, send all";
   review of v4.97 to v5.03, v503-trade-appeals 4, site-book-tests 4, guides-vs-site 0). Pins the SQL record and its
   rolled-back rehearsal (the seats' direct message and the filer's receipt), the site (the card, the confirmation, Team HQ),
   Rule 2.3 rendered and the changelog entry, found by version.
   Run: node tools/trade-request-privacy-v508.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

console.log("\n1. The SQL record and its rehearsal");
const rec = R("sql/2026-12-03-trade-request-privacy-v508.sql"), reh = R("sql/2026-12-03-trade-request-privacy-v508.rehearsal.sql");
const body = rec.slice(rec.indexOf("do $patch$"));
A("the record quotes the go-ahead", flat(rec).includes('"Yes, send all"'));
A("the seats' message and the filer's receipt say who can read it, and the no-front-office receipt says the commissioners",
  body.includes("'The commissioners can also read it; league staff never see it (Rule 2.3). Read it and reply here: '||")
  && body.includes("'It went to the commissioners, because '||coalesce(v_tn,'your club')||' has no Owner, GM or AGM to receive it (Rule 2.3). '")
  && body.includes("raise exception 'v5.08 check: a notice still promises privacy';"));
A("every anchor is matched exactly once", body.includes("if n <> 1 then raise exception 'v5.08: anchor % in % matched % times'"));
A("the rehearsal carries the record byte for byte", reh.slice(reh.indexOf("-- >>> record\n") + 14, reh.indexOf("-- <<< record\n")) === body);
A("the rehearsal ends in an uncaught raise and never commits",
  reh.trimEnd().split("\n").pop() === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("both files record the result", [rec, reh].every((s) => flat(s).includes("R2 DM says private false, DM says the commissioners can read it true") && !/filled in after the run/.test(s)));
A("no dashes in the record or the rehearsal", !DASHES.test(rec) && !DASHES.test(reh));

console.log("\n2. The site");
const flows = R("src/s2/js/flows.js"), hq = R("src/s2/js/pages/hq.js");
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
A("the card and the confirmation say the commissioners can read it, and promise no privacy", flows.includes('"Ask your club\'s front office to trade you. The commissioners can read it too; league staff never see it (Rule 2.3)."')
  && flows.includes("The commissioners can also read and answer it; league staff never see it (Rule 2.3).") && !/Private to them|act on one only where the club has no front office/.test(code(flows)));
A("Team HQ's header, caption and reply sheet say the same", hq.includes('var k = "Trade requests", wait = offWait(code);')
  && hq.includes("A player's request comes to the Owner, GM and AGM. The commissioners can also read and answer it; league staff never see it.")
  && hq.includes("your front office and the commissioners; league staff never see it (Rule 2.3).") && !/to nobody else\. The league office neither|stays private to/.test(code(hq)));

console.log("\n3. The rulebook and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const s23 = (ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections).find((x) => x.id === "2.3") || { paragraphs: [] }).paragraphs.join(" ");
A("Rule 2.3: the commissioners may read and answer any request; staff do not receive it; no privacy promise",
  s23.includes("The commissioners may also read and answer any request (Rule 2.6); league staff do not receive it and do not rule on it.")
  && s23.includes("the exchange that follows is between the player, their front office and the commissioners.")
  && !s23.includes("and to nobody else. The league office neither receives it nor rules on it.") && !s23.includes("private to the player and their front office"));
A("the Season 2 site's copy is rebuilt", R("src/s2/js/rulebook.js").includes("The commissioners may also read and answer any request (Rule 2.6)"));
const log = rb.changelog.find((e) => e.version === "5.08");
A("v5.08 (found by version), plain words, no dashes, Rule 2.3", log && log.dateIso === "2026-12-03" && [log.summary].concat(log.items).every((t) => !DASHES.test(t) && !/ - /.test(t))
  && log.items.some((i) => i === "Rule 2.3."));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
