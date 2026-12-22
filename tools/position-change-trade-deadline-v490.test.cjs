/* v4.90: position changes stay open until the trade deadline, and the rulebook says lobby code.
   Commissioner, 2026-12-01, answering four open wording questions:
     1. "Lobby code" (one term for the code that opens a league game).
     2. "Allow position change requests at any point up until the trade deadline. A player must complete 6 games at their
        assigned position group to be eligible for playoffs."
     3. Three phrases cut by the plain-legal rewrite stay out ("No I do not want them back").
     4. The wording pass on text other sessions added (v4.77, v4.78, v4.84, v4.89): read, and nothing needed changing.
   Run: node tools/position-change-trade-deadline-v490.test.cjs */
const fs = require("fs");
const path = require("path");
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
let fails = 0;
function A(name, cond) { if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name); } }
const C = JSON.parse(R("src/live/part3_content.js").replace(/^CG\.CONTENT = /, "").replace(/;\s*$/, ""));
const rb = C.rulebook, secs = {};
rb.chapters.forEach((ch) => ch.sections.forEach((s) => { secs[s.id] = s; }));

console.log("\n1. The SQL record");
const sql = R("sql/2026-12-01-position-change-trade-deadline-v490.sql");
A("the ruling is quoted", /Allow position change requests at any point up until the trade deadline\. A player must\n-- complete 6 games at their assigned position group to be eligible for playoffs\./.test(sql));
A("a basic season's deadline is the movement deadline", /when \(select format from s\) = 'basic' then public\.movement_deadline_at\(p_season\)/.test(sql));
A("the filing guard reads moves_locked, the one definition, and still lets a commissioner through",
  /if public\.is_commissioner\(\) then return new; end if;[\s\S]{0,400}if public\.season_is_basic\(v_season\) then\n    if public\.moves_locked\(v_season\) then\n      raise exception 'Position changes closed at the trade deadline \(Rule 2\.9\)\./.test(sql));
A("the approval door uses the same test, patched on anchors that must match exactly once",
  /then public\.moves_locked\(v_season\)/.test(sql) && /the anchor in decide_position_change does not match exactly once/.test(sql));
A("it ends in self-checks that raise", /do \$chk\$[\s\S]*v4\.90 check: decide_position_change[\s\S]*an overload appeared[\s\S]*end \$chk\$;\s*$/.test(sql));
A("the rehearsal and the migration are recorded", /Result: REHEARSAL OK \(rolled back\): T1/.test(sql) && /Applied as migration v490_position_change_trade_deadline/.test(sql) && /grant-audit\.sql returned zero rows/.test(sql));
A("no dash as punctuation", !/—|–/.test(sql));

console.log("\n2. Rule 2.9 and Rule 0.3");
const p = secs["2.9"].paragraphs;
A("requests are open until the trade deadline", /A position-change request may be filed at any time until the movement deadline of Rule 2\.4 \(the trade deadline\)\./.test(p[1]));
A("after it the position is fixed", /After the movement deadline a member's position is fixed for the season: no request may be filed and none may be approved\./.test(p[1]));
A("an approved change moves the sign-up position and the roster position", /changes both the member's signed-up position and, where the member is rostered, the position at which the club carries them\./.test(p[1]));
/* v5.84 (commissioner, 2026-12-17, approving the position-ruling list: "Approve all (a)", edit 15): the floor's group is
   named as everywhere else, the signed-up position group, which an approved change rewrites (the paragraph above) */
A("twelve games at the signed-up position group (v5.34; v5.84 names it as Rules 0.8, 2.1, 6.1, 8.3 and S2.7 do)", /a player must have played at least twelve \(12\) regular-season games at their signed-up position group \(Rules 8\.3 and S2\.7\)\./.test(p[2]) && !/at their assigned position group/.test(p[2]));
/* v5.99 (commissioner, 2026-12-21: "If a player changes position, their playoff eligibility game counter should reset for their
   new position."): the count starts over. Until then every game at the new group counted, before the change or after it */
A("after a change of group the count starts over at zero (v5.99)", /Where a player's position is changed to a different position group \(forward, defense or goaltender\), the count toward that figure starts over at zero\./.test(p[2]) && !/whether played before or after the change/.test(p[2]));
A("the explanation paragraph is gone", !/Closing position changes at the cutoff ensures/.test(p.join(" ")));
A("Rule 0.3 follows", /filed before the movement deadline \(Rule 2\.9\); after the deadline it is fixed for the season\./.test(secs["0.3"].paragraphs[3]));
A("the full format keeps its own deadline (shelved text)", /Tuesday before the first pre-season game/.test(secs["2.9"].full[1]));

console.log("\n3. Lobby code");
{
  const all = [];
  rb.chapters.forEach((ch) => ch.sections.forEach((s) => { all.push(s.title); (s.paragraphs || []).forEach((t) => all.push(t)); (s.full || []).forEach((t) => all.push(t)); }));
  A("no rule or title says game code", !/game codes?\b/i.test(all.join("\n")));
  A("Rule 4.2 is titled and worded with lobby code", secs["4.2"].title === "Private lobby codes and server selection" && /secured by a lobby code issued by the league office/.test(secs["4.2"].paragraphs[0]) && /Lobby codes are confidential\./.test(secs["4.2"].paragraphs[1]));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): Rule 1.3 no longer says lobby codes are delivered through Discord (the club room game-night post is off since v5.44); it says "lobby codes are shown on the league's website (Rule 4.2)" */
  A("Rule 1.3 too", /Schedule releases are delivered through Discord, lobby codes are shown on the league's website \(Rule 4\.2\)/.test(secs["1.3"].paragraphs[0]) && !/Schedule releases and lobby codes are delivered through Discord/.test(secs["1.3"].paragraphs[0]));
  A("the Control Center says lobby codes", /Lobby codes never appear here\./.test(R("src/s2/js/pages/control.js")));
}

console.log("\n4. The three cut phrases stay out");
{
  const t = JSON.stringify(rb.chapters);
  A("3.3, 2.3 and 4.6", !/each club still plays every game on its schedule/.test(t) && !/acts promptly or not at all/.test(t) && !/This is rare/.test(t));
}

console.log("\n5. The site");
{
  const desk = R("src/s2/js/pages/desk.js");
  A("the Staff Desk closes Approve when moves lock, not at the sign-up cutoff",
    /* v6.13 (two-way rules check, mirror-trades-6): posClosed reads the site's one movement-lock reader, which reads the
       override first as this body did */
    /function posClosed\(\) \{\n    var c = curSeason\(\), x = c && c\.settings; if \(!x \|\| x\.format !== "basic"\) return false;\n[\s\S]{0,400}return S2\.forms\.movesLocked\(\);/.test(desk) && !/function posDeadline/.test(desk)
    && /if \(x\.moves_lock_override === "locked"\) return true;\n    if \(x\.moves_lock_override === "open"\) return false;/.test(R("src/s2/js/flows.js")));
  A("the request form names the deadline", /Ask to change your registered position\. Open until the trade deadline \(Rule 2\.9\)\./.test(R("src/s2/js/flows.js")));
}

console.log("\n6. The changelog");
{
  const e = rb.changelog.find((c) => c.version === "4.90");
  A("4.90 has its entry", !!e && /Rule 2\.9/.test(JSON.stringify(e)) && /lobby code/.test(JSON.stringify(e)));
  A("in the house style", !!e && !/[—–]| - /.test(JSON.stringify(e)) && !/\b(he|his|him|she|her)\b/i.test(JSON.stringify([e, p])));
}

console.log(fails ? "\n" + fails + " FAILED" : "\nall passed");
process.exit(fails ? 1 : 0);
