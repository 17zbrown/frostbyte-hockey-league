/* v3.39 — community rulings: four headings, several at a time, and a 3/6/9 scale. */
const fs = require("fs"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fail = 0, n = 0;
function A(name, cond, got) {
  n++;
  if (cond) console.log("ok   " + name);
  else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  — got: " + String(got).slice(0, 220))); }
}
const live = R("src/live/part_live.js"), desks = R("src/live/part9_staffdesks.js");
const rec = R("sql/2026-09-26-community-conduct-scale.sql");
const flat = rec.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");

console.log("\n— the four headings, in one list with a named twin");
{
  const m = live.match(/CG\.CONDUCT_REASONS = \[([\s\S]*?)\];/);
  A("CG.CONDUCT_REASONS exists", !!m);
  /* v4.69 (commissioner, 2026-11-29): the spamming rule passed, so spamming is a fifth heading (Rule 7.7) */
  ["vulgar", "slurs", "inappropriate", "spam", "other"].forEach((c) =>
    A("...carries " + c, !!m && new RegExp('code:"' + c + '"').test(m[1])));
  ["Vulgar language", "Slurs", "Posting inappropriate content", "Spamming", "Other"].forEach((l) =>
    A('...labelled "' + l + '"', !!m && m[1].indexOf(l) >= 0));
  A("it names its SQL twin", /The SQL twin is\s*\n?\s*public\.conduct_reasons\(\)/.test(live) || /public\.conduct_reasons\(\)/.test(live));
  A("the record names the twin too", /There is a JS twin/.test(flat) && /if one changes, change the other/.test(flat));
}

console.log("\n— several headings at once, which is the point");
{
  A("they render as checkboxes, not a select", /type="checkbox" class="susCode"/.test(live));
  A("...and every ticked one is collected",
    /querySelectorAll\("\.susCode:checked"\)/.test(live));
  A("no heading is refused in the form", /Tick at least one heading/.test(live));
  A("bare Other is refused in the form", /says nothing on its own/.test(live));
  A("the desk copy tells a moderator to tick several",
    /one outburst is often more than one thing/.test(desks));
}

console.log("\n— the 3/6/9 scale");
{
  /* v3.51: one ladder for all staff, 3 to 18 in steps of three (commissioner, 2026-09-28) */
  A("the ladder is one constant", /CG\.SUSPENSION_LADDER = \[3, 6, 9, 12, 15, 18\];/.test(live) && /CG\.CONDUCT_LADDER = CG\.SUSPENSION_LADDER;/.test(live));
  A("the length is a select built from it", /CG\.SUSPENSION_LADDER\.map\(function\(g\)\{ return '<option value="'\+g\+'">'\+g\+' games<\/option>'/.test(live));
  A("...and the database re-checks it (the real gate)", /p_games % 3 <> 0 or p_games > 18/.test(R("sql/2026-09-28-suspensions-v351-issue.sql")));
  A("conduct mode never offers a date", (function(){
    const i = live.indexOf("if (conduct){"), j = live.indexOf("} else {", i);
    return live.slice(i, j).indexOf("susDate") < 0;
  })());
  A("the desk copy states the scale and what needs a commissioner",
    /3 to 18 games in steps of three<\/b>/.test(desks) && /an outright ban/.test(desks));
}

console.log("\n— one modal, two forms");
{
  A("CG.suspendUser is still the only one", (live.match(/CG\.suspendUser = function/g) || []).length === 1);
  A("...and takes opts", /CG\.suspendUser = function\(profileId, name, opts\)/.test(live));
  A("the community desk asks for the conduct form", /CG\.suspendUser\(who\.id, who\.name, \{ conduct:true \}\)/.test(desks));
  A("Users and roles still gets the old form", /data-suspend[\s\S]{0,200}CG\.suspendUser\(this\.getAttribute\("data-suspend"\), this\.getAttribute\("data-name"\)\)/.test(live));
  A("the codes ride along on the RPC", /p_codes:codes/.test(live));
}

console.log("\n— the record reasons about which 'staff' the scale binds");
{
  A("it quotes the instruction", /Staff can do 3 games, 6 games, or 9 games before requiring a commissioner/.test(flat));
  A("it says the reading was decided, not guessed", /Read alone, the last sentence could mean every staff desk\. It cannot/.test(flat));
  A("...and gives the rulebook evidence",
    /Rule 7\.4 makes a TWO-game suspension the mandatory baseline/.test(flat));
  A("...and proves officiating still works", /the 2-game baseline, a 10-game ruling and a 20-day ruling all still issue/.test(flat));
  A("the both-departments precedence is settled", /binds a moderator who holds ONLY community/.test(flat));
  A("the overload trap is recorded again", /A new defaulted parameter makes an OVERLOAD/.test(flat));
  A("the eleven checks are listed", /ELEVEN CHECKS/.test(flat));
  A("no em dash or spaced hyphen", !/—/.test(rec) && !/ - /.test(rec));
}

console.log("\n— Rule 7.7");
{
  const content = R("src/live/part3_content.js");
  const rb = JSON.parse(content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1)).rulebook;
  const ch7 = rb.chapters.find((c) => c.num === 7);
  const s77 = (ch7.sections.find((x) => x.id === "7.7") || {}).paragraphs;
  A("7.7 exists", !!s77, ch7.sections.map((x) => x.id).join(","));
  A("...and is titled for league spaces", /Conduct in league spaces/.test((ch7.sections.find((x) => x.id === "7.7") || {}).title || ""));
  ["vulgar language", "slurs", "posting inappropriate content"].forEach((h) =>
    A("...lists " + h, !!s77 && s77[0].indexOf(h) >= 0));
  A("...requires words when Other is used", !!s77 && /other, which requires the ruling to say in words what happened/.test(s77[0]));
  /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed): the reason ("should not be narrowed to
     fit a single label") was an explanation and was removed; the rule that every applicable heading is recorded stays */
  A("...allows more than one heading, and records every one that applies", !!s77 && /More than one heading may be recorded against a single course of conduct, and where more than one applies, all of them are recorded\./.test(s77[0]) && !/should not be narrowed to fit a single label/.test(s77[0]));
  /* v5.00 swap, the staffing flip: 7.7 suspends as 7.2 provides (a committee manager, 3 to 18 games or 14 days; anything
     longer, and the rest of a season, only on a commissioner's approval) */
  A("...sets the scale at 3 to 18 in steps of three, by a committee manager (v3.51, the flip)", !!s77 && /A suspension under this rule is imposed as Rule 7\.2 provides: a committee manager suspends a rostered member for three \(3\) to eighteen \(18\) games in steps of three \(3\), and a member who holds no roster spot to a date no more than fourteen \(14\) days from the start of the suspension\./.test(s77[1]));
  /* v4.69 (commissioner, 2026-11-29): longer suspensions, rest-of-season suspensions and bans go to a vote of the league staff and the commissioners (Rule 7.2); this check follows the ruling */
  A("...and sends longer, rest-of-season and expulsion to the vote, staff sanctions within the limits to a commissioner",
    !!s77 && /A longer suspension, any suspension for the remainder of a season and an expulsion from the league are decided by the vote of Rule 7\.2, and any sanction within those limits against a commissioner or a member of league staff is imposed only by a commissioner/.test(s77[1]));
  /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
  A("...tells the member the headings", !!s77 && /notified of the headings recorded against them/.test(s77[2]));
  A("...and settles the two-department case", !!s77 && /whichever rule fits the conduct they are ruling on/.test(s77[2]));
  A("7.1 points at the limits of 7.2 (v3.51; \"limits\" since the flip)", /suspends within the limits of Rule 7\.2/.test(ch7.sections.find((x) => x.id === "7.1").paragraphs[1]));
  A("7.2 carries one staff ceiling for both departments (v3.51)",
    /from three \(3\) to eighteen \(18\) games/.test(ch7.sections.find((x) => x.id === "7.2").paragraphs[0]));
  /* v4.80 (commissioner, 2026-12-01: "There is no such thing as dangerous contact in this league as it is a video game and
     not real."): Rule 7.4 is REPEALED. This check pinned its three-game mandatory baseline (v3.51); it now pins the repeal,
     and that no baseline, no dangerous-contact ground and no second paragraph remain. */
  {
    const s74 = ch7.sections.find((x) => x.id === "7.4"), all7 = JSON.stringify(ch7);
    A("7.4 is repealed (v4.80): one paragraph, no baseline sanction left, in-game conduct goes to Rule 7.3",
      !!s74 && s74.title === "Dangerous contact (repealed)" && s74.paragraphs.length === 1 && !s74.full &&
      s74.paragraphs[0] === "This rule is repealed. Contact between players in a game is part of the game and is not by itself a ground for league discipline. Conduct in a game is governed by Rule 7.3." &&
      !/baseline/i.test(all7) && !/three \(3\) game suspension/.test(all7) &&
      !/dangerous/i.test(JSON.stringify(ch7.sections.filter((x) => x.id !== "7.4"))));
  }
  A("the changelog records it", rb.changelog.some((e) => e.version === "3.39"));
}

console.log(`\n${n - fail}/${n} passed`);
process.exit(fail ? 1 : 0);
