/* v3.38 — the community department can suspend, and the member is told.
 *
 * Commissioner, 2026-09-26: "Allow the community staff to suspend members due to discord chat
 * violations via the community desk in the staff desk on the website."
 */
const fs = require("fs"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fail = 0, n = 0;
function A(name, cond, got) {
  n++;
  if (cond) console.log("ok   " + name);
  else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  — got: " + String(got).slice(0, 240))); }
}
const rec = R("sql/2026-09-26-community-can-suspend.sql");
const flat = rec.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");
const desks = R("src/live/part9_staffdesks.js"), live = R("src/live/part_live.js");

console.log("\n— the desk can act");
{
  A("the community capability list carries discipline.suspend",
    /community:\s*\["community\.desk", "discipline\.warn", "discipline\.suspend", "discipline\.lift\.own"\]/.test(desks));
  A("the Moderation card has a Suspend button", /id="commSuspend">Suspend a member<\/button>/.test(desks));
  A("the registry no longer binds an empty after", (function(){
    var line = desks.split("\n").find(function(l){ return /\{ key:"community"/.test(l); });
    return !!line && /after:function\(\)\{ CG\.AFTER\._deskCommunity\(\); \}/.test(line);
  })(), (desks.split("\n").find(function(l){ return /\{ key:"community"/.test(l); }) || "").slice(-80));
  A("...and the handler exists", /CG\.AFTER\._deskCommunity = function\(\)/.test(desks));
  A("the button opens the member-pick prompt", /id === "commSuspend"|getElementById\("commSuspend"\)/.test(desks));
}

console.log("\n— it reuses the one suspension modal rather than growing a second");
{
  A("the prompt hands off to CG.suspendUser, in conduct mode since v3.39",
    /CG\.suspendUser\(who\.id, who\.name, \{ conduct:true \}\)/.test(desks));
  A("CG.suspendUser is still the single definition", (live.match(/CG\.suspendUser = function/g) || []).length === 1);
  A("...and it still calls suspend_player", /rpc\("suspend_player"/.test(live));
  A("the picker covers the whole league, not just rostered players",
    /CG\.memberPickerField\("commSusWho"/.test(desks) && /rostered or not/.test(desks));
  A("...and it is wired, as the picker contract requires", /CG\.wireMemberPicker\("commSusWho"\)/.test(desks));
  A("a member must be PICKED, not typed, so the suspension attaches to a real profile",
    /if \(!who\.id\)\{ CG\.toast\("Pick a member from the list/.test(desks));
}

console.log("\n— lifting is scoped to what this desk issued");
{
  /* v3.51: community decides Discord-conduct appeals, so it lifts any Discord-conduct suspension */
  A("the desk offers Lift on its own rulings and on any Discord-conduct one (v3.51)", /var mine = me && \(s\.created_by === me \|\| s\.venue === "discord"\);/.test(desks));
  A("...and says whose an ice suspension is instead of offering a button the DB would refuse",
    /officiating department\\u2019s to change/.test(desks));
  A("Lift reuses the existing confirm flow", /CG\.liftUserSuspension\(this\.getAttribute\("data-comm-lift"\)/.test(desks));
  A("the record explains the scoping", /Letting it suspend without letting it lift/.test(flat));
}

console.log("\n— the copy tells a moderator the actual rules");
{
  A("the ceiling is stated", /10 games or 30 days/.test(desks));
  A("the reason requirement is stated, with why", /may appeal at any time \(Rule 7\.6\)/.test(desks) /* v4.85 (commissioner, 2026-12-01): discipline is appealed at any time */);
  /* v4.84 (commissioner, 2026-12-01: "do not send DMs about suspensions. It should be a notification via the site."): the
     member is told on the site only, never by direct message */
  A("...and that the member is told on the site, not by direct message", /by a notification on the site/.test(desks) && !/by direct message/.test(desks));
  A("escalation is still named", /leave the case open and hand it up/.test(desks));
  A("the old 'suspensions belong to officiating' note is gone",
    !/Suspensions belong to the officiating department/.test(desks));
}

console.log("\n— the record");
{
  A("it quotes the instruction", /Allow the community staff to suspend members due to discord chat violations/.test(flat));
  A("it names the contradiction the book already held",
    /Rule 7\.1[\s\S]{0,200}escalate anything heavier/.test(flat) && /League staff may impose suspensions of up to ten/.test(flat));
  A("it quotes the carve-out that was removed",
    /has_department\('community'\) and p_mode = 'warning'/.test(flat));
  A("the bigger find is recorded as bigger",
    /THE MEMBER IS TOLD/.test(flat) && /worse than the thing I was asked to fix/.test(flat));
  A("...with the precise asymmetry", /a ruling made FROM A CASE reached the member and an identical ruling made DIRECTLY did not/.test(flat));
  A("...and why it lives in the trigger", /so every path is covered, including any added later/.test(flat));
  A("the blind update is recorded", /reported success and changed nothing/.test(flat));
  A("the rehearsal names a real community-only staffer", /Altieri/.test(flat) && /holds the community department and nothing else/.test(flat));
  A("...and lists all eight assertions", /8\. a blank reason was refused/.test(flat));
  A("...and proves nothing leaked", /0 suspensions, 0 audit rows, 0 DMs, 0 member notices/.test(flat));
  A("the unenforced part is stated plainly", /WHAT IS NOT ENFORCED/.test(flat) && /a community moderator could in principle suspend for something on the ice/.test(flat));
  A("no em dash or spaced hyphen", !/—/.test(rec) && !/ - /.test(rec));
}

console.log("\n— the rulebook");
{
  const content = R("src/live/part3_content.js");
  const rb = JSON.parse(content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1)).rulebook;
  const s7 = {};
  rb.chapters.find((c) => c.num === 7).sections.forEach((x) => (s7[x.id] = x.paragraphs));
  A("7.1 no longer limits community to warnings",
    !/may issue warnings and escalate anything heavier/.test(s7["7.1"][1]));
  /* v5.00 swap, the staffing flip (commissioner, 2026-10-19: "we will remove the different departments"; 2026-11-23: only
     committee managers or commissioners suspend, up to 14 days or 18 games): one staff group, so the v3.38 department split
     and its "a department rules on the conduct it sees" principle are gone; staff still warn, and suspend as managers */
  /* v4.69 (commissioner, 2026-11-29): a suspension beyond the limits, or an expulsion, is decided by a vote of the league staff and the commissioners (Rule 7.2); this check follows the ruling */
  A("...any staffer warns; a committee manager or a commissioner suspends within the limits of Rule 7.2 (v3.51, the flip); beyond them the vote (v4.69)",
    /Any member of league staff may give a formal warning; a committee manager or a commissioner suspends within the limits of Rule 7\.2; any other member of league staff who finds a suspension warranted files a suspension request under that rule; and a suspension beyond those limits, or an expulsion, is decided by the vote of that rule\./.test(s7["7.1"][1]));
  A("...and a complaint reaches every member of staff, with no department routing",
    /* v6.08 (the full audit, 2026-12-22): the form saves a subject chosen by the member who files. Ice or league space is recorded later, on the ruling */
    /A complaint is filed under the subject it concerns, chosen on the filing form, and every member of league staff is notified the moment one is filed\./.test(s7["7.1"][1]) &&
    !/department/.test(s7["7.1"][1]));
  A("7.2 sets the manager ceiling at 3 to 18 games in steps of three, or 14 days from the start (v3.51, the flip)",
    /Only a committee manager \(Rule S2\.8\) or a commissioner may issue a suspension\./.test(s7["7.2"][0]) &&
    /in steps of three \(3\), from three \(3\) to eighteen \(18\) games/.test(s7["7.2"][0]) &&
    /no more than fourteen \(14\) days from the start of the suspension/.test(s7["7.2"][0]) && !/thirty \(30\) days/.test(s7["7.2"][0]));
  /* v4.69 (commissioner, 2026-11-29): longer suspensions, rest-of-season suspensions and bans go to a vote of the league staff and the commissioners (Rule 7.2); this check follows the ruling */
  A("...and the heavier sanctions go to a vote of staff and commissioners",
    /shall be decided by a vote of the league staff and the commissioners/.test(s7["7.2"][0]) && /is imposed only by a commissioner\./.test(s7["7.2"][0]));
  /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
  /* v4.84 (commissioner, 2026-12-01): by a notification on the league's website, no direct message */
  A("7.2 says the member is told when it is imposed (now paragraph 6)",
    /A member is notified of a sanction at the moment it is imposed, by a notification on the league's website;/.test(s7["7.2"][5]) && !/direct message/.test(s7["7.2"][5]));
  /* v4.85 (commissioner, 2026-12-01): discipline is appealed at any time */
  A("...and that the sanction may be appealed at any time",
    /The member may appeal the sanction at any time \(Rule 7\.6\)/.test(s7["7.2"][5]));
  A("7.6 still gives 48 hours (for a decision on a game, v4.85)", /forty-eight \(48\) hours/.test(s7["7.6"][0]));
  A("the changelog records it", rb.changelog.some((e) => e.version === "3.38"));
}

console.log(`\n${n - fail}/${n} passed`);
process.exit(fail ? 1 : 0);
