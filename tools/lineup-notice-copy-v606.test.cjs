/* v6.06 (2026-12-22): lineup notice copy, the wording pass of v6.04 finished in the three lineup functions it held back.
   Commissioner, 2026-12-22: "I am not a fan of automated messages with too many words or AI sounding dialouge. I dont
   like "-" or ";" in my sentences as it make it feel like AI."
   The record (sql/2026-12-22-lineup-notice-copy-v606.sql) swaps text inside public.set_game_lineup,
   public._post_lineup_notice and public._post_lock_notices. The database half is proved by the record's own self-check
   and by its rolled-back rehearsal. This file pins what a later edit of the record could break without anyone noticing:
   1. The database change protocol: bodies checked against the ones the record was written for, every swap anchored on
      an exact text that must match once, a closing self-check that raises, a rehearsal with no handler.
   2. The words: no dash and no semicolon in a new text, and v6.05's conditions (Rules 5.2, 5.3, S2.5) kept.
   3. The rehearsal: the record byte for byte, then probes that render both notes and end in an uncaught raise.
   tools/position-rulings-v605.test.cjs still pins the sentences as v6.05's own records wrote them. Those records are
   history. This record is the newer text of the three sentences it changes. */
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const ch = (n) => String.fromCharCode(n), EM = ch(0x2014), EN = ch(0x2013), ARROW = ch(0x2192);

const rec = R("sql/2026-12-22-lineup-notice-copy-v606.sql"), reh = R("sql/2026-12-22-lineup-notice-copy-v606.rehearsal.sql");
const sqlOf = (s) => s.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");
const rows = [];
const rowRe = /\n  \((\d+), '(public\.([a-z0-9_]+)\([a-z0-9_ .,\[\]]*\))', '([a-z]+)', \$o\$([\s\S]*?)\$o\$, \$n\$([\s\S]*?)\$n\$\)(?=[,;]\n)/g;
let m;
while ((m = rowRe.exec(rec))) rows.push({ ord: +m[1], fn: m[2], name: m[3], why: m[4], old: m[5], new: m[6] });
const fns = Array.from(new Set(rows.map((r) => r.name))).sort();
const of = (name) => rows.filter((r) => r.name === name);
const head = rec.slice(0, rec.indexOf("set local lock_timeout"));
const patch = rec.slice(rec.indexOf("do $patch$"), rec.indexOf("end $patch$;")), chk = rec.slice(rec.indexOf("do $chk$"), rec.indexOf("end $chk$;"));
const around = sqlOf(rec.slice(0, rec.indexOf("insert into pg_temp.lineup_copy_rows")) + rec.slice(rec.indexOf("-- 2) every patched function")));

console.log("1. The database change protocol");
A("the header quotes the commissioner and keeps the house rules: no dash, no spaced hyphen",
  head.includes("I dont\n-- like \"-\" or \";\" in my sentences") && !head.includes(EM) && !head.includes(EN) && !/ - /.test(head));
A("12 swaps in exactly the three lineup functions, numbered with no gap, and the patch refuses any other count",
  rows.length === 12 && rows.every((r, i) => r.ord === i + 1) && fns.join(" ") === "_post_lineup_notice _post_lock_notices set_game_lineup"
  && of("set_game_lineup").length === 8 && of("_post_lineup_notice").length === 3 && of("_post_lock_notices").length === 1
  && patch.includes("if v_rows <> 12 or v_fns <> 3 or "), rows.length + " rows in " + fns.join(" "));
A("award_eligible is not touched: it sends no words", !/award_eligible\(/.test(sqlOf(rec)) && head.includes("public.award_eligible, the fourth function held back, sends no words to anyone and is not touched."));
A("the record opens with a two second lock timeout, and its only tables are two temporary ones dropped at commit",
  around.trim().indexOf("set local lock_timeout = '2s';") === 0 && count(around, "create temp table") === 2 && count(around, "on commit drop") === 2);
A("each function's body must be the one the record was written against (md5 of prosrc) before any swap, or the record stops",
  count(patch, "is not the body this record was written against") === 1 && patch.indexOf("is not the body this record was written against") < patch.indexOf("execute replace(")
  && (patch.match(/\('public\.[a-z_]+\([^']*\)', '[0-9a-f]{32}'\)/g) || []).length === 3);
A("the patch reads the live definition, raises unless the old text is in it exactly once, and replaces it (grants, definer and search_path are kept by CREATE OR REPLACE)",
  patch.includes("v_def := pg_get_functiondef(r.fn::regprocedure);") && patch.includes("n := (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text);")
  && /if n <> 1 then\s+raise exception/.test(patch) && patch.includes("execute replace(v_def, r.old_text, r.new_text);"));
A("bodies only: no grant, revoke, drop, alter, truncate, delete or update statement, and no handler",
  !/\b(grant|revoke|truncate)\b/i.test(around) && !/\b(drop|alter)\s+(table|function|policy|trigger|schema|role)\b/i.test(around)
  && !/\b(delete\s+from|update\s+\w)/i.test(around) && !/exception\s+when/i.test(rec));
A("the closing self-check is the last statement and raises on each thing that could be wrong, the reviewed bodies included",
  rec.indexOf("do $chk$") > rec.indexOf("end $patch$;") && sqlOf(rec).trim().endsWith("end $chk$;") && count(chk, "raise exception") >= 6
  && chk.includes("the new text is in the function % times, not once") && chk.includes("the old text is still in the function")
  && chk.includes("did not come out as the body that was reviewed") && (chk.match(/\('public\.[a-z_]+\([^']*\)', '[0-9a-f]{32}'\)/g) || []).length === 3
  && chk.includes("p.proacl::text is not distinct from b.acl") && chk.includes("p.prosecdef = b.prosecdef and p.proconfig is not distinct from b.proconfig")
  && chk.includes("if n <> 3 then"));

console.log("\n2. The words");
const bad = rows.filter((r) => [EM, EN, ARROW, "-> ", " - "].some((b) => r.new.includes(b)));
A("no new text holds a dash, an arrow or a spaced hyphen", bad.length === 0, bad.map((r) => r.ord).join(","));
/* row 10 carries a comment that quotes the commissioner's ";", so the sentence is read with comments taken out */
const said = (r) => r.new.replace(/\/\*[\s\S]*?\*\//g, "");
A("no new text keeps a semicolon in what it says, and every row tagged semicolon or dash takes one out",
  rows.every((r) => !said(r).includes(";")) && rows.filter((r) => r.why === "semicolon").every((r) => r.old.includes(";") || r.ord === 10)
  && rows.filter((r) => r.why === "dash").every((r) => r.old.includes(EM)), rows.filter((r) => said(r).includes(";")).map((r) => r.ord).join(","));
A("six refusals a manager reads become two sentences each, with the rule cited where it was",
  ["'That game is %. Its lineup can no longer be changed.'", "games this %. The limit is % (%).", "games of this series. A player may play % of them (Rule 8.3).",
    ", their registered position group. The playoffs need % (Rule 8.3).", "'% has % regular-season games. The playoffs need % (Rule 8.3).'",
    "The sheet on file was the preview your opponent saw. It is not edited after puck drop."].every((t) => of("set_game_lineup").some((r) => r.new === t)));
const bell = of("set_game_lineup").filter((r) => r.why === "short");
A("the \"You are dressed\" bell loses two trailing clauses and keeps its facts: 30 minutes before puck drop, and a switch until 10 minutes after it (Rule 5.3)",
  bell.length === 2 && bell[0].old.includes("so they can see roughly who they face") && bell[0].new === "', 30 minutes before puck drop. '"
  && bell[1].old.includes(", so keep an eye out.") && bell[1].new === "'Your club can still switch a player until 10 minutes after puck drop (Rule 5.3).'");
const own = of("_post_lineup_notice");
A("an empty spot in the club's own note reads \"open\", not a lone dash",
  own[0].old === "coalesce(nullif(pr.gamertag,''),'" + EM + "')" && own[0].new === "coalesce(nullif(pr.gamertag,''),'open')");
A("\"Changed after the lock\" cites Rule 5.3 and ends, and the other club gets its own sentence, still only when players changed (v6.05, finding V1)",
  said(own[1]).trim() === "'. Changed after the lock (Rule 5.3).'" && own[1].new.includes("(commissioner, 2026-12-22: \"I dont like \"-\" or \";\" in my sentences\")")
  && own[2].old === "then ' (Rule 5.3).' else '; the other club has been told (Rule 5.3).' end" && own[2].new === "then '' else ' The other club has been told.' end"
  && chk.includes("_post_lineup_notice does not keep the other club''s sentence to a change of players"));
A("the opposing club's note ends in two sentences, and its conditions are not touched (v6.05: Rules 5.2, 5.3 and S2.5)",
  of("_post_lock_notices")[0].new === "'Within those conditions nothing is owed. This is so the lineup you are looking at is the current one.'"
  && rows.every((r) => !/so long as|said Available|training camp player|stays eligible/.test(r.old + r.new)));
A("neither file holds a webhook address, a key or a token",
  [rec, reh].every((s) => !/discord(app)?\.com\/api\/webhooks/.test(s) && !/eyJ[A-Za-z0-9_-]{20,}/.test(s) && !/service_role/.test(s) && !/Bot [A-Za-z0-9._-]{30,}/.test(s)));

console.log("\n3. The rehearsal");
const stmts = rec.slice(rec.indexOf("set local lock_timeout"), rec.indexOf("end $chk$;") + "end $chk$;".length);
const probe = reh.slice(reh.indexOf("do $probe$"));
A("the rehearsal runs the record's statements byte for byte, then one probe block", count(reh, stmts) === 1 && reh.indexOf("do $probe$") > reh.indexOf(stmts) && count(reh, "do $probe$") === 1);
A("it opens and closes no transaction of its own and has no handler, so nothing before the raise can commit",
  !/^\s*(begin|commit|rollback|start transaction)\s*;/im.test(reh) && !/exception\s+when/i.test(reh));
A("the probes run under tags T1 to T6 in order: the counts, the grants, definer and settings, the new strings, the club's own note three ways, the opposing club's note",
  [1, 2, 3, 4, 5, 6].every((n) => probe.includes("-- T" + n + " ") && probe.includes("v_out := v_out || 'T" + n + " "))
  && [1, 2, 3, 4, 5].every((n) => probe.indexOf("-- T" + n + " ") < probe.indexOf("-- T" + (n + 1) + " "))
  && count(probe, "perform public._post_lineup_notice(") === 3 && count(probe, "perform public._post_lock_notices(") === 1
  && probe.includes("p.proacl::text is distinct from b.acl") && probe.includes("p.prosecdef <> b.prosecdef or p.proconfig is distinct from b.proconfig"));
A("the notes are rendered on a game that is already final, so no live game's room is in play, and only notes written by the probe are read",
  probe.includes("where g.status = 'final' and num_nonnulls(l.center, l.lw, l.rw, l.ld, l.rd, l.goalie) = 6") && count(probe, "not (c.id::text = any(v_ids0))") === 3);
A("the probe fails if a rendered note keeps a semicolon after the lock sentence, a dash, or \"costs nothing\"",
  probe.includes("position(';' in substr(c.body, position('after the lock' in c.body))) > 0 or position('" + EM + "' in c.body) > 0 or position('costs nothing' in c.body) > 0"));
A("it ends in an uncaught raise that carries the results and each body's md5, with nothing after it",
  /raise exception 'REHEARSAL OK: %Bodies: %', v_out, v_each;\nend \$probe\$;\s*$/.test(sqlOf(reh)));

console.log("\n" + pass + "/" + (pass + fail) + " checks passed" + (fail ? "\n" + fail + " FAILED" : ""));
process.exit(fail ? 1 : 0);
