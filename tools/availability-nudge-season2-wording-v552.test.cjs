/* v5.52 (commissioner, 2026-12-13, asked "Fix the deadline nudge's DM here? It still sends members to the classic site's
   My Hub page." and answered "Yes, fix it here"): the message a player gets when the availability deadline passes with
   no answer from them, the site bell and the Discord DM (one text, v_msg in public.availability_nudge_tick), names the
   Season 2 page, You, Your week, in place of "My Hub, Availability", says the club's management decides on a late answer
   (Rule 5.1), and no longer says the club already filed its lineups (Season 2 sets them night by night, Rule 5.3).
   Pins the record (the md5 guard, the one line patched by exact anchor, the self-checks, the reasons), the rolled-back
   rehearsal (the record's SQL byte for byte, the uncaught verdict, the nudge never called), what the new words lean on
   in the Season 2 site (the You page and its Your week tab, the classic address the DM keeps and the bell's view both
   reaching #/you?tab=week, the bot's DMs without link previews), the rendered Rule 5.1 and 5.3, and the 5.52 changelog
   entry. Nothing is posted to prove it: the rehearsal and the read-back in the record are the proof.
   Run: node tools/availability-nudge-season2-wording-v552.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 400))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const GENDERED = /\b(he|his|him|she|her|hers|himself|herself)\b/i;
const REC = "sql/2026-12-13-availability-nudge-season2-wording-v552.sql";
const OLD_MD5 = "b1620293da1ef1296b0fe99e92272c82";   /* the nudge as v5.51 left it */
const OLD_LINE = "            || 'Your club filed its lineups without knowing whether you could play. Submit it now on the site (My Hub, Availability): it is recorded as late and your GM decides whether to use it. '";
const NEW_LINE = "            || 'Your club sets its lineups without knowing whether you can play. Submit it now on the site (You, Your week): it is recorded as late, and your club''s management decides whether to use it. '";

console.log("# 1. The record");
const rec = R(REC), prose = rec.replace(/\n-- /g, " ");
const fwd = rec.slice(rec.indexOf("-- 1) the live definition must be"), rec.indexOf("end $chk$;") + "end $chk$;".length);
A("the header quotes the commissioner's question and answer", prose.includes("Fix the deadline nudge's DM here? It still sends members to the classic site's My Hub page.") && prose.includes('answered "Yes, fix it here"'));
A("...and gives the three reasons (the page, the night by night lineups, the management's call) and what stays",
  /My Hub was the classic site's page/.test(prose) && /Season 2 sets lineups night by night/.test(prose) && /club management's discretion/.test(prose)
  && /Kept: the DM's link/.test(prose) && /No rule changes/.test(prose));
A("the guard refuses any definition but the one the patch was written against", rec.includes("if v_md5 <> '" + OLD_MD5 + "' then"));
A("the one line is patched by its full exact text", rec.includes("a text := $a$" + OLD_LINE + "$a$;") && rec.includes("b text := $b$" + NEW_LINE + "$b$;"));
A("...and only when the anchor is found exactly once", rec.includes("if n <> 1 then raise exception 'v5.52: availability_nudge_tick anchor found % times', n; end if;") && rec.includes("execute replace(v_def, a, b);"));
A("the self-checks raise on the classic wording, a lost link, a lost bell or DM, or a client grant",
  ["the new sentence is not in the nudge exactly once", "the nudge still carries the classic wording", "the DM lost its link",
   "the nudge no longer writes the bell and the DM", "the nudge is not SECURITY DEFINER, or a client role may execute it"].every((s) => rec.includes("raise exception 'v5.52 check: " + s + "';")));
A("no exception handler, and no hand-written create or replace (the patch reads the live definition)", !/exception\s+when/i.test(fwd) && !/create\s+or\s+replace\s+function/i.test(rec));
A("the rehearsal is recorded, then the apply and the audit", /Result: REHEARSAL OK: T0 T1 T2 T3 T4\./.test(rec)
  && /Applied as migration v552_availability_nudge_season2_wording, 2026-12-13 18:26 UTC/.test(rec) && rec.includes("tools/sql/grant-audit.sql returned zero rows."));
A("the record's prose has no dashes and no gendered words", !DASHES.test(rec) && !GENDERED.test(rec));

console.log("\n# 2. The rehearsal");
const reh = R(REC.replace(/\.sql$/, ".rehearsal.sql"));
A("it holds the record's SQL byte for byte, after the grants are read", reh.includes(fwd) && reh.indexOf("set_config('reh.acl'") < reh.indexOf(fwd));
A("T1 to T4 probe the line, the round trip to the old md5, the rest of the message and the grants",
  reh.includes("raise exception 'T1 failed") && reh.includes("if md5(replace(v_def, b, a)) <> '" + OLD_MD5 + "' then") && reh.includes("raise exception 'T3 failed") && reh.includes("raise exception 'T4 failed"));
A("one transaction, ended by an uncaught raise, with no handler", /^begin;$/m.test(reh) && /do \$v\$ begin raise exception 'REHEARSAL OK: T0 T1 T2 T3 T4'; end \$v\$;\s*$/.test(reh) && !/exception\s+when/i.test(reh));
A("it never runs the nudge, so nothing is written even inside it", !/(select|perform)\s+(public\.)?availability_nudge_tick\s*\(/i.test(reh));

console.log("\n# 3. What the new words lean on in the Season 2 site");
const core = R("src/s2/js/core.js");
A("the site menu names the page You", core.includes('href="#/you" data-here="you"') && core.includes('(role === "guest" ? "Join the league" : "You")'));
A("...and its tab is Your week", /\["week", "Your week", "calendar"\]/.test(R("src/s2/js/pages/hq.js")));
A("the DM's classic address opens Your week (the alias for the database functions' links)", core.includes('"hub/availability": "#/you?tab=week"'));
A("...and so does the bell's view, availability, through the same alias", core.includes('availability: "#/hub/availability"') && core.includes("return S2.alias(old) || old;"));
A("the bot sends a DM with no link preview", R("bot/dms.mjs").includes("noLinkPreviews(body)"));

console.log("\n# 4. The rulebook as it renders, and the changelog (5.52)");
{
  const ctx = { CG: { ROUTES: {}, AFTER: {} } }; vm.createContext(ctx);
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  const RENDER = R("src/live/part5b_public2.js").match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/g) || [];
  A("the live renderer is found once", RENDER.length === 1);
  vm.runInContext(RENDER[0] || "", ctx);
  const book = ctx.CG.rulebookForFormat(ctx.CG.CONTENT.rulebook, "basic");
  const sec = (id) => (book.chapters.flatMap((ch) => ch.sections).find((s) => s.id === id) || { paragraphs: [] }).paragraphs.join(" ");
  A("Rule 5.1 leaves a late answer to club management and records it late, as the message now says",
    /Availability submitted after the deadline is accepted at club management.s discretion for lineup purposes but is recorded as late by the league office\./.test(sec("5.1")));
  A("Rule 5.1 still promises the notice on the site and by Discord message", sec("5.1").includes("notifies every rostered player who has answered none of the club's games that week, on the site and by Discord message")); /* v6.08 (the full audit, 2026-12-22): who is notified is named as the notice reads it, a player with no answer at all for the week */
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the lineup deadline is a standing mechanism, so its "For Season 2" rider is dropped: "The lineup deadline for every game of a night is the night's lineup lock" */
  A("Rule 5.3 sets lineups night by night, due at the night's lock, as a standing rule", sec("5.3").includes("The lineup deadline for every game of a night is the night's lineup lock, thirty (30) minutes before the night's first scheduled puck drop") && !sec("5.3").includes("For Season 2 the lineup deadline"));
  const e = (ctx.CG.CONTENT.rulebook.changelog || []).find((x) => x.version === "5.52"), ej = JSON.stringify(e || {});
  A("the 5.52 changelog entry, dated 2026-12-13, says the message now points to You, Your week",
    !!e && e.dateIso === "2026-12-13" && /availability/i.test(e.summary || "") && /You, Your week/.test(e.summary || "") && Array.isArray(e.items) && e.items.length >= 2, e);
  A("...names what it replaced and Rule 5.1, and says no rules changed", /My Hub/.test(ej) && /Rule 5\.1/.test(ej) && /No rules changed/.test(ej));
  A("...in plain words: no dashes, no gendered pronouns, no code names", !DASHES.test(ej) && !GENDERED.test(ej) && !/(availability_nudge_tick|create_notification|discord_dms|v_msg|club_notices|app_config|#\/)/.test(ej));
  /* v5.52: read by version in the Season 2 copy, not by its header, which every later release moves (the v5.51 check
     pinned the header and failed the suite at v5.52) */
  const s2c = { window: {} }; vm.createContext(s2c); vm.runInContext(R("src/s2/js/rulebook.js"), s2c);
  const s2e = ((s2c.window.S2 && s2c.window.S2.RB && s2c.window.S2.RB.changelog) || []).find((x) => x.version === "5.52");
  A("the Season 2 site's rulebook carries the 5.52 entry as the live book has it", !!e && !!s2e && s2e.dateIso === e.dateIso && s2e.summary === e.summary, s2e);
}

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log(fail + " FAILED"); process.exit(1); }
