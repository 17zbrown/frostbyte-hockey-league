/* v5.81 (2026-12-17): the Staff Desk's training camp requests show every rostered player not dressed, the benched first.
   Commissioner, 2026-12-17, of a camp player's line as it read before v5.80 ("Dressed at Right Defense on the club's filed
   lineup. Club defensemen not dressed: ..."): "I want every players who marked availability to be shown, not just
   defensemen but I also want the skipped over roster players to be shown more prominently so it is easier for staff to
   identify which roster players were benched over a tc player".
   The page is driven in a real browser by tools/ui/deskavail.test.cjs (node tools/ui/run.cjs deskavail): the callout's words,
   place, width and style, the rest in order with Team HQ's words, a phone. This file pins what it cannot see:
   1. One ranked list of a game's rostered players not dressed (notDressed), its order run here on its own source, and of
      them one list of the benched (spotOf's bench, behind the gate of the camp player on the six), which the callout draws
      and the section's head counts (overRoster), so the two never disagree (review).
   2. The request: Team HQ's callout first, its lead naming the camp player to a screen reader, the spot line, the rest under
      it with Team HQ's answer words (no second list of them), every name escaped, the mark the callout replaced gone, still
      read-only.
   3. The style: the callout the request's whole width, above its lines, on Team HQ's own callout.
   4. Rule S2.5's Staff Desk sentence as changed with v5.85 (the rulebook session's OK, 2026-12-17), in the rendered book,
      and the changelog entry, found by its version. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const flat = (s) => s.replace(/\s*\n\s*/g, " ");   /* a quote may wrap across a comment's lines */
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const Q = "I want every players who marked availability to be shown, not just defensemen but I also want the skipped over roster players to be shown more prominently so it is easier for staff to identify which roster players were benched over a tc player";

const av = R("src/s2/js/pages/deskav.js"), hq = R("src/s2/js/pages/hq.js"), dcss = R("src/s2/css/desk.css"), hcss = R("src/s2/css/hq.css");
const avCode = av.replace(/\/\*[\s\S]*?\*\//g, "");   /* v5.85: the page without its comments, for the checks on its reads and writes (a comment may quote a call) */
const ui = R("tools/ui/deskavail.test.cjs");

console.log("1. One ranked list of a game's rostered players not dressed");
const src = (av.match(/\n  function notDressed\(x, R, g, L\) \{[\s\S]*?\n  \}\n/) || [""])[0];
/* run the repo's own source in a sandbox: avFn, rosterAt and HQ.SLOTS are its only free names */
const box = { HQ: { SLOTS: ["LW", "C", "RW", "LD", "RD", "G"] }, avFn: null, rosterAt: null };
vm.createContext(box);
let notDressed = null;
try { vm.runInContext(src + "\nthis.notDressed = notDressed;", box); notDressed = box.notDressed; } catch (e) { notDressed = null; }
A("notDressed is one function, its source found once", !!src && count(av, "function notDressed(x, R, g, L) {") === 1 && typeof notDressed === "function");
if (notDressed) {
  /* the club's rostered players in rink order (rosterAt reads ownOf, sorted by M.byRink), their answers, and a six with two of them */
  const ids = ["c1", "lw1", "rw1", "ld1", "rd1", "g1", "c2", "lw2", "rd2", "g2"];
  const said = { c1: "yes", lw1: null, rw1: "no", ld1: "yes", rd1: null, g1: "no", c2: "yes", lw2: null, rd2: "no", g2: "yes" };
  box.rosterAt = () => ids.map((id) => ({ id: id }));
  box.avFn = () => (p) => said[p.id];
  const L = { slots: { C: "c1", G: "g2" } };
  const got = notDressed({ code: "BOS" }, {}, { id: "g" }, L).map((m) => m.p.id + ":" + m.a);
  A("those who said Available first, then no answer, then not available, in rink order within each, the six left out",
    same(got, ["ld1:yes", "c2:yes", "lw1:null", "rd1:null", "lw2:null", "rw1:no", "g1:no", "rd2:no"]), JSON.stringify(got));
  const none = notDressed({ code: "BOS" }, {}, { id: "g" }, { slots: {} }).map((m) => m.p.id);
  A("...with no six on file, every rostered player is in it", none.length === ids.length && none[0] === "c1" && none[1] === "ld1", JSON.stringify(none));
}
/* v5.85 (ninth review): the callout reads every answer as it stands, whatever the count taken when the camp player was
   asked (Rule 5.1; v5.82): spotOf run on its own source, over the notDressed above, for a request asked when four had said
   Available while seven who say so now are not dressed */
const ssrc = (av.match(/\n  function spotOf\(x, R, g, q\) \{[\s\S]*?\n  \}\n/) || [""])[0];
A("spotOf is one function, its source found once", !!ssrc && count(av, "function spotOf(x, R, g, q) {") === 1);
if (notDressed && ssrc) {
  const six = { LW: "tc1", C: "c1", RW: "rw1", LD: "ld1", RD: "rd1", G: "g1" }, more = ["a1", "a2", "a3", "a4", "a5", "a6", "a7"];
  box.rosterAt = () => ["c1", "rw1", "ld1", "rd1", "g1"].concat(more).map((id) => ({ id: id }));
  box.avFn = () => () => "yes";
  box.sheetOf = () => ({ row: {}, slots: six });
  box.HQ.slotOf = (L, pid) => Object.keys(L.slots).filter((s) => L.slots[s] === pid)[0] || null;
  box.M = { posName: (s) => s }; box.esc = (s) => s;
  let sp = null;
  try { vm.runInContext(ssrc + "\nthis.spotOf = spotOf;", box); sp = box.spotOf({ code: "BOS" }, { ask: { q1: { asked_available: 4, asked_eligible: 12 } } }, { id: "g", state: "upcoming" }, { id: "q1", profile_id: "tc1", status: "accepted" }); } catch (e) { sp = String(e); }
  A("a camp player on the six, asked when four had said Available, seven who say so now not dressed: the callout names all seven (spotOf, run on its own source)",
    !!sp && !!sp.bench && same(sp.bench.map((m) => m.p.id), more) && sp.rest.length === 0 && sp.line === "Dressed at LW on the club's filed lineup.", JSON.stringify(sp));
}
A("the benched are one list, spotOf's bench of those who said Available, which the callout draws and the head counts (overRoster); no second copy (review)",
  av.includes("var all = notDressed(x, R, g, L), bench = all.filter(function (m) { return m.a === \"yes\"; });")
  && av.includes("function overRoster(x, R, g, q) { return q.status === \"accepted\" && spotOf(x, R, g, q).bench.length > 0; }") && !av.includes("function leftOut("));
A("...behind one gate: a camp player not on the filed six benched no one, whoever sits, so no callout and no count ahead (review)",
  av.includes("var L = sheetOf(R, g), at = HQ.slotOf(L, q.profile_id);")
  && av.includes("if (!at) return { line: L.row ? \"Not on the club's filed lineup for this game.\" : g.state === \"upcoming\" ? \"No lineup is on file for this game yet.\" : \"No lineup was on file for this game.\", bench: [], rest: [] };"));
A("...and it reads the one list of a game's rostered players (rosterAt), never a position group", src.includes("return rosterAt(x, g).filter(function (p) { return !on[p.id]; })") && !/unit|GROUP|\.pos\b/.test(src), src);

console.log("\n2. The request");
A("an accepted camp player's request reads the spot once (spotOf), as the head does: where they dressed, the benched, the rest",
  av.includes("sp = q.status === \"accepted\" ? spotOf(x, R, g, q) : null;") && count(av, "spotOf(") === 3   /* its definition, the request's one call and the head's (overRoster) */
  && av.includes("var all = notDressed(x, R, g, L), bench = all.filter(function (m) { return m.a === \"yes\"; });") && av.includes("bench: bench, rest: all.filter(function (m) { return m.a !== \"yes\"; }) };"));
A("the request opens with Team HQ's callout when a rostered player who said Available was benched, before its title and state",
  av.includes("return '<div class=\"row dk-avail-rq\">' + (sp && sp.bench.length ? benchHtml(sp.bench, p) : \"\") +\n      '<span class=\"grow\"><span class=\"title\">'"));
A("...its words: the lead in bold, naming the camp player to a screen reader alone (ui.css .sr), then each one by name and position, every name escaped, the position Team HQ's own name for it",
  av.includes("'<div class=\"hqx-callout dk-avail-bench\"><p class=\"t-sub hqx-ink\"><b>Benched for <span class=\"sr\">' + esc(p.tag) + ', </span>a training camp player.</b> Said Available and not dressed: ' +")
  && R("src/s2/css/ui.css").includes(".sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }")
  && av.includes("bench.map(function (m) { var n = M.posName(m.p.pos); return esc(m.p.tag) + (n ? \" (\" + esc(n) + \")\" : \"\"); }).join(\", \") + \".</p></div>\";"));
A("...a quiet note, not an alert: no role, no icon, no banner", !/dk-avail-bench[^\n]*role=/.test(av) && !/dk-avail-bench[^\n]*S2\.ic\(/.test(av));
A("the rest, quieter, under the spot line: Also not dressed, or Not dressed when no one was benched, each with Team HQ's word for the answer",
  av.includes("return (sp.bench.length ? \"Also not dressed: \" : \"Not dressed: \") + sp.rest.map(function (m) { return esc(m.p.tag) + \" (\" + esc(HQ.availWord(m.a)) + \")\"; }).join(\", \") + \".\";")
  && av.includes("(sp ? '<span class=\"sub dk-avail-spot\">' + sp.line + \"</span>\" + (sp.rest.length ? '<span class=\"sub dk-avail-rest\">' + restHtml(sp) + \"</span>\" : \"\") : \"\") +"));
A("...Team HQ's words are its own (availWord, exported once), never a second list here",
  hq.includes("function availWord(a) { return a === \"yes\" ? \"Available\" : a === \"no\" ? \"Not available\" : \"No answer yet\"; }") && hq.includes("availWord: availWord,")
  && !/"(Available|Not available|No answer yet)"/.test(av));
/* v5.85: the club is marked able to ice a lineup by the count the database took when the request was made */
A("the mark the callout replaced is gone; the club could still be marked able to ice a lineup, when the request was made (v5.85)",
  !av.includes("\"Available rostered player not dressed\"")   /* v5.85 (ninth review): the mark is askMark */
  && av.includes("if (askMark(a)) flags.push([\"warn\", \"Roster could ice a lineup when asked\"]);")
  && av.includes("function askMark(a) { return askCount(a) && a.asked_available >= HQ.SLOTS.length; }"));   /* v5.85 (tenth review): one test of a count, askCount */
/* v5.85 (ninth review): and that a suspended player is left out of a game still to come, as rosterAt leaves them; tenth
   review: on every game of a night with a game still to come (soonOn) */
A("the section's sentence says what an accepted camp player's request shows, a suspended player left out on a night with a game still to come",
  av.includes("An accepted camp player shows where they dressed on the filed lineup, with every rostered player not dressed and their answer (a suspended player is left out on a night with a game still to come, as on Team HQ): any who said Available come first, called out as benched for a training camp player.\" }) +"));
A("the header quotes the commissioner once, by version", count(flat(av), Q) === 1 && /v5\.81, commissioner, 2026-12-17, of a camp player's line as it read before v5\.80/.test(av));
/* v5.85: one more read, the counts the database took at each request (a STABLE function gated on league staff): the one RPC
   the page calls, so it still writes nothing */
A("still read-only, its one new read the counts taken at the requests (v5.85)", count(avCode, "rd(function (c) {") === 4 && count(avCode, ".rpc(") === 1
  && avCode.includes("rd(function (c) { return c.rpc(\"market_pool_request_counts\", { p_requests: qids }); })") && !/S2\.write\(|\.insert\(|\.update\(|\.upsert\(|\.delete\(/.test(avCode));
A("the browser suite drives it (its v5.81 checks are there, the spare player who says no for the first game), and its header quotes the commissioner",
  count(ui, "v5.81") >= 8 && count(flat(ui), Q) === 1 && ui.includes("W.av.push(av(W.nope, \"w2\", { n1: { st: \"no\", games: { [g.A.id]: \"no\" } } }));"));
A("the changed code keeps the house rules: no dashes", !DASHES.test(av) && !DASHES.test(dcss));

console.log("\n3. The style");
A("the request wraps, so the callout takes its whole width above its lines and its state",
  dcss.includes(".dk-avail-rq { flex-wrap: wrap; }\n.dk-avail-bench { flex: 1 0 100%; }") && /v5\.81: a request whose camp player went in ahead of a rostered player who said Available opens with Team HQ's callout/.test(dcss));
A("...on Team HQ's own callout: its quiet fill and one inset edge in the loss color, unchanged",
  hcss.includes(".hqx-callout { display: grid; gap: 10px; padding: 14px 16px; border-radius: var(--r-sm); background: var(--fill-2); box-shadow: inset 3px 0 0 var(--loss); }"));

console.log("\n4. The rulebook and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const s25 = (ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections).find((x) => x.id === "S2.5") || { paragraphs: [] }).paragraphs;
/* v5.85 (the rulebook session's OK, 2026-12-17, following the approved Q3 (a)): the Staff Desk sentence says the count is the one
   taken when the request was made, and names every eligible rostered player who said Available and is not on the filed lineup */
const S25_2 = "On the Staff Desk, each request also shows how many of the club's eligible rostered players had said they were available for that game when the request was made and, where the pool player is on the club's filed lineup for that game, every eligible rostered player who has said they are available for it and is not on that lineup.";
A("Rule S2.5's Staff Desk sentence says what the page shows: the count taken when the request was made, and who said Available and is not on the lineup (v5.85; rendered)", count(s25[2] || "", S25_2) === 1, s25[2]);
const log = (rb.changelog || []).find((x) => x.version === "5.81"), logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
A("the changelog has a 5.81 entry dated 2026-12-17, its keys in the order the build reads", !!log && log.dateIso === "2026-12-17" && same(Object.keys(log), ["version", "dateIso", "summary", "items"]), JSON.stringify(log && Object.keys(log)));
A("...it says what changed: the callout's words, every rostered player not dressed with their answer and in what order, the mark it replaced, and why",
  /Staff Desk/.test(logT) && /Benched for a training camp player/.test(logT) && /every other rostered player not dressed/.test(logT) && /No answer yet first, then Not available/.test(logT)
  && /Available rostered player not dressed/.test(logT) && /Rule S2\.5/.test(logT) && /position group/.test(logT) && /commissioner/.test(logT), logT);
A("...and keeps the house rules: no dashes, no spaced hyphens, neutral pronouns", !!log && !DASHES.test(logT) && !/ - /.test(logT) && !/\b(he|his|him|she|her)\b/.test(logT));
const s2rb = R("src/s2/js/rulebook.js");
/* the Season 2 copy carries each entry's version, date and summary, not its items (tools/s2-rulebook-js-build.cjs) */
A("the Season 2 site's copy of the book was rebuilt with it: its version, date and summary (src/s2/js/rulebook.js)",
  !!log && s2rb.includes('"version":"5.81","dateIso":"2026-12-17","summary":"' + log.summary + '"'));

console.log("\n" + pass + "/" + (pass + fail) + " checks passed" + (fail ? "\n" + fail + " FAILED" : ""));
process.exit(fail ? 1 : 0);
