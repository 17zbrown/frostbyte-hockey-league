/* v4.70 (2026-11-30). Commissioner: "do not auto decide any owner applications. Commissioners will manually decide those".
   The staff tally (resolve_application_if_ready, run by cron owner-app-resolve and by every ballot) decided an owner
   application the moment applications closed: at the Season 2 close it denied three. Now the tally never decides one; a
   commissioner does, through override_application_decision, and the ballots are the staff's advice. Pins the SQL record
   and its rehearsal, Rule 2.6 and Rule S2.2 in the rendered book (classic render and the Season 2 site's copy), the
   changelog, and every Season 2 page that said a majority decides an owner application.
   Run: node tools/owner-apps-commissioner-only-v470.test.cjs */
const fs = require("fs"), path = require("path");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const DASHES = /—|–| - /;

console.log("\n1. The SQL record and its rehearsal");
const rec = R("sql/2026-11-30-owner-apps-commissioner-only-v470.sql"), reh = R("sql/2026-11-30-owner-apps-commissioner-only-v470.rehearsal.sql");
A("the record quotes the ruling and names why (the three denied at the close)", rec.includes('"do not auto decide any owner applications. Commissioners will manually decide those"') && /denied three owner\n-- applications/.test(rec));
A("it patches resolve_application_if_ready by an anchor that must match once, and checks nothing else changed",
  /n <> 1 then raise exception 'v4\.70 owner decisions: the resolve_application_if_ready anchor matched % times'/.test(rec) && /if replace\(v_new, b, a\) <> v_old then/.test(rec));
A("the anchor is the v3.95 close-only line, and the patch returns for every owner application",
  rec.includes("  if p_type = 'owner' and not public._owner_app_decidable(p_id) then return; end if;\n$a$;") && rec.includes("  if p_type = 'owner' then return; end if;\n$b$;"));
A("the v3.95 ruling comment is kept, with v4.70 after it", rec.includes("$b$  /* v3.95: an owner application is decided only after its season's applications close.\n     v4.70 (commissioner, 2026-11-30:"));
A("its self-checks: the guard is there, the old test is gone, the API roles cannot run it, and a pending application stays pending",
  /the owner guard is missing/.test(rec) && /the old close-only test is still there/.test(rec) && /the API roles can run the resolver/.test(rec) && /the resolver still decided owner application/.test(rec));
A("it leaves the other tallies, the cron and the reminder alone (no other function is replaced)", (rec.match(/create or replace function/gi) || []).length === 0 && !/cron\.(un)?schedule\(/.test(rec));
const body = rec.slice(rec.indexOf("do $patch$"));
const between = reh.slice(reh.indexOf("-- >>> record text\n") + "-- >>> record text\n".length, reh.indexOf("-- <<< record text"));
A("the rehearsal carries the record byte for byte between its markers", between === body, between.length + " vs " + body.length);
A("the rehearsal proves the old resolver decided and the new one does not, and ends in an uncaught raise",
  /R1: the old resolver did not decide/.test(reh) && /R3: every reviewer denying still decided it/.test(reh) && /R3: every reviewer approving still decided it/.test(reh)
  && /raise exception 'REHEARSAL OK \(rolled back\)/.test(reh) && !/exception when/i.test(reh) && !/^commit;/m.test(reh));
A("both files record the rehearsal's result", [rec, reh].every((s) => /-- REHEARSAL \(2026-11-30, main session, one execute_sql transaction, rolled back\): raised "REHEARSAL OK/.test(s) && !/REHEARSAL: not run yet/.test(s)));

console.log("\n2. The rulebook");
global.window = global; global.CG = {}; eval(R("src/live/part3_content.js"));
const rb = CG.CONTENT.rulebook;
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
const K = {}; new Function("CG", pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)))(K);
const book = K.rulebookForFormat(rb, "basic");
const sec = (id) => [].concat(...book.chapters.map((c) => c.sections || [])).find((x) => x.id === id) || { paragraphs: [] };
const p26 = sec("2.6").paragraphs[0] || "", p22 = sec("S2.2").paragraphs[1] || "";
A("Rule 2.6: the vote decides staff, GM and AGM applications, by the same majority", p26.includes("A staff, General Manager or Assistant General Manager application is decided by a vote of every member of league staff and every commissioner, each vote counting the same;")
  && p26.includes("The application is approved once more than half of all of them approve it, and is denied once approval by more than half is no longer possible. Only a commissioner decides such an application alone.")); /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
A("Rule 2.6: only a commissioner decides an owner application, and the votes on it are advice", p26.includes("An owner application is decided only by a commissioner: league staff and the commissioners may vote on it, and their votes advise the commissioners but neither approve nor deny it.")
  && p26.includes("An owner application approved for a franchise the league does not yet field founds no club until a commissioner gives the go-ahead (paragraph 4 of this rule)."));
A("Rule 2.6: the stale sentence (an owner application decided by the vote) is gone", !/An owner, staff, General Manager or Assistant General Manager application is decided by a vote/.test(JSON.stringify(book)) && !/An owner application so approved/.test(p26));
/* v4.80 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
A("Rule S2.2: a commissioner decides every application, the votes are advice, the date stays", p22.startsWith("No owner application is decided before applications close. League staff and the commissioners may vote on an application until it is decided, as advice to the commissioners; a commissioner decides every application (Rule 2.6), and the clubs are assigned in the week that follows the close, by Saturday, December 5, 2026.")
  && !/the league office decides every application/.test(JSON.stringify(book)));
A("the changed rules keep the house register: no dashes", !DASHES.test(p26) && !DASHES.test(p22));
const s2book = R("src/s2/js/rulebook.js");
A("the Season 2 site's book is rebuilt with both rules (tools/s2-rulebook-js-build.cjs)", s2book.includes("An owner application is decided only by a commissioner: league staff and the commissioners may vote on it")
  && s2book.includes("a commissioner decides every application (Rule 2.6), and the clubs are assigned") && !s2book.includes("the league office decides every application"));
const e = rb.changelog.find((c) => c.version === "4.70") || {};
A("the changelog has its 4.70 entry, plain words, no dashes", e.dateIso === "2026-11-30" && /A commissioner decides every owner application by hand/.test(e.summary) && (e.items || []).length === 3 && !DASHES.test(e.summary + (e.items || []).join(" ")));

console.log("\n3. The Season 2 pages");
const desk = R("src/s2/js/pages/desk.js"), cc = R("src/s2/js/pages/control.js"), you = R("src/s2/js/pages/you.js"), flows = R("src/s2/js/flows.js");
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
A("desk: ONE reading of who decides, commDecides(a), owner applications only", (desk.match(/function commDecides\(a\)/g) || []).length === 1 && /function commDecides\(a\) \{ return !!a && a\.type === "owner"; \}/.test(desk));
A("desk: the scoreboard has no deciding slot for an owner application, and says a commissioner decides it", /\(i === t\.need - 1 && !cd \? " line" : ""\)/.test(desk)
  && /cd \? \(k === "ap" \? "Advise approving" : "Advise denying"\)/.test(desk) && /cd \? "A commissioner decides it" \+ \(od \? " after owner applications close on " \+ M\.etDate\(od\) : ""\) \+ "\. The ballots are advice"/.test(desk)
  && /\(cd \? "A commissioner decides it" : t\.need \+ " decide it"\)/.test(desk) && !/by more than half of the voters/.test(desk));   /* v6.06: a sentence of its own in the label, so it opens with a capital */
A("desk: the decide sheet and Decide now say the commissioner decides an owner application", /commDecides\(a\) \? " now\. A commissioner decides an owner application, and the ballots are advice \(Rule 2\.6\)\." : " now, without waiting for a majority\."/.test(desk)
  && /<p class="t-foot">' \+ \(commDecides\(a\) \? "Only a commissioner decides an owner application\. The ballots are advice\." : "A commissioner may decide without waiting for a majority\."\) \+ ' Every ballot stays on the record\.<\/p>'/.test(desk));
A("desk: the help, the lead and the summary no longer say a majority decides an owner application", /On an owner application the votes are advice: only a commissioner decides it \(Rule 2\.6\)\./.test(desk)
  && /On an owner application the votes are advice, and only a commissioner decides it\./.test(desk) && /Waiting on a decision: /.test(desk)
  && !/One passes when more than half of them approve, and a commissioner/.test(code(desk)) && !/one is approved when more than half of them approve it/.test(code(desk)) && !/Waiting on the staff vote/.test(code(desk)));
A("Control Center: the staffing ruling card says only a commissioner decides an owner application", /Only a commissioner decides an owner application, from the same page\. The votes on it are advice \(Rule 2\.6\)\./.test(cc) && !/"On owner, staff, GM or AGM and committee manager applications\. One passes when/.test(cc));
A("You: a pending owner application says a commissioner decides it, not a majority", you.includes('pend ? "The staff may weigh in, and a commissioner decides each application (Rule 2.6)."') && !/more than half of them must approve/.test(you));
A("the owner form says a commissioner decides it, in its lede and its receipt", flows.includes("The staff may weigh in, and a commissioner decides each application after they close (Rule S2.2).")
  && flows.includes('"The staff may weigh in, and a commissioner decides it by " + s2Day("ownersDecided")') && !/Every staffer and commissioner votes on it, and owners are decided by/.test(flows));
A("the staff application keeps its majority (only owner applications changed)", /Every staffer and commissioner votes on it, and it passes when more than half of them approve\./.test(flows) && /it passes when more than half of them approve \(Rule 2\.6\)\./.test(you));

console.log("\n" + (fail ? fail + " of " + n + " FAILED" : "all " + n + " passed"));
process.exit(fail ? 1 : 0);
