/* v4.69: the commissioner's committee appointment, the discipline vote, the vote on appeal and the spamming rule.
   node tools/discipline-vote-and-appoint-v469.test.cjs
   Commissioner, 2026-11-29: "Make [a staff member] the Community committee manager", then "Appoint now + rule" (seat them as
   appointed by the commissioner and let Rule S2.8 say a commissioner may seat a staffer on a vacant seat directly); "All
   bans and suspensions over the time allowed to be handed out by staff at default are to be voted on by all participating
   commissioners and staff. Staff or commissioners involved in the offense in any way are not eligible to cast a vote";
   "minimum of 3 but the poll to vote must be available for at least 24 hours"; the vote on appeal ("yes I like this. Add
   it"); and "the vote on the new spamming rule passed and that can be added to the rulebook". Pins the SQL record and its
   rehearsal, the Staff Desk door and copy, the rendered rulebook (new text present, stale text gone) and the changelog. */
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + more + ")" : "")); } };
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const GENDERED = /\b(he|his|him|she|her|hers|himself|herself)\b/i;
const count = (s, needle) => s.split(needle).length - 1;

const REC = "sql/2026-11-29-committee-appoint-v469.sql";
const REH = REC.replace(/\.sql$/, ".rehearsal.sql");
const sql = R(REC), reh = R(REH);
const fn = (name) => (sql.match(new RegExp("create or replace function public\\." + name + "\\([^)]*\\)\\n([\\s\\S]*?)\\nend \\$function\\$;")) || [])[1] || "";
const comments = (s) => (s.match(/--[^\n]*|\/\*[\s\S]*?\*\//g) || []).join("\n");

console.log("1. The committee seat: one definition, the commissioner's door, the vote unchanged");
const fill = fn("_committee_seat_fill"), dec = fn("_committee_app_decide"), door = fn("appoint_committee_manager");
A("the header quotes the request and the commissioner's choice", sql.indexOf('"Make [a staff member] the Community committee manager."') > 0 && /"Appoint now \+ rule"/.test(sql));
A("the record refuses to replace _committee_app_decide unless it is the v4.59 text (md5 precheck)", /cde5d471c4d10b172c07b1ec80c155a4/.test(sql) && /raise exception 'v4\.69: _committee_app_decide is not the v4\.59 text/.test(sql));
A("_committee_seat_fill: three roads only, each with its own shape", /p_how not in \('vote', 'commissioner', 'appointed'\)/.test(fill)
  && /\(p_how = 'appointed'\) <> \(p_app is null\)/.test(fill) && /\(p_how = 'vote'\) <> \(p_by is null\)/.test(fill));
A("_committee_seat_fill writes the seat only while it is vacant, and raises otherwise",
  /where key = p_key and manager_profile_id is null;\n  get diagnostics v_n = row_count;\n  if v_n <> 1 then raise exception 'The committee seat could not be filled/.test(fill));
A("_committee_seat_fill: the audit row, the role sync, the seat's other applications lapsed and told, the three bells",
  /log_admin_action\('committee_seat_filled', 'committee', p_key,\n    jsonb_build_object\('profile', p_profile, 'application', p_app, 'by', p_by, 'how', p_how\)\)/.test(fill)
  && /_rsq\(p_profile, 'committees:seat'\)/.test(fill) && /a\.id is distinct from p_app/.test(fill)
  && /', by the staff vote\.'/.test(fill) && /', by a commissioner''s decision\.'/.test(fill) && /', appointed by a commissioner\.'/.test(fill)
  && /notify_staff_bell\(array\[p_profile\]/.test(fill) && /notify_commissioners\(case when p_by is null then null else array\[p_by\] end/.test(fill));
A("_committee_seat_fill is internal: no client grant", /revoke all on function public\._committee_seat_fill\(text, uuid, uuid, text, uuid\) from public, anon, authenticated;/.test(sql)
  && !/grant execute on function public\._committee_seat_fill/.test(sql));
A("_committee_app_decide fills the seat only through the helper, after marking the application approved",
  count(dec, "update public.committees") === 0 && /set status = 'approved'[\s\S]*perform public\._committee_seat_fill\(v_key, v_app\.profile_id, p_by,\n    case when p_by is null then 'vote' else 'commissioner' end, p_id\);\n  return 'approved';/.test(dec));
A("_committee_app_decide keeps the v4.59 deny and lapse branches word for word",
  /'The staff vote did not seat you' else 'A commissioner decided not to seat you'/.test(dec) && /'Approved but not seated: ' \|\| v_why/.test(dec)
  && /v_why := 'the seat was already filled';/.test(dec) && /v_why := 'the applicant is banned';/.test(dec));
A("_committee_app_decide keeps the v4.59 comment (ruling and trap) and adds the v4.69 line",
  /ruled 2026-11-23: commissioners\n   keep deciding an application alone while also voting/.test(dec) && /-- shortcut: two role changes committed in the same instant/.test(dec) && /v4\.69 \(2026-11-29\): an approval fills the seat through _committee_seat_fill/.test(dec));
A("appoint_committee_manager: signed in, a commissioner only (42501)", /if v_uid is null then raise exception 'COMMITTEE: Sign in first\.' using errcode = '42501'/.test(door)
  && /if not public\.is_commissioner\(\) then\n    raise exception 'COMMITTEE: Only a commissioner may appoint a committee manager\.' using errcode = '42501'/.test(door));
A("appoint_committee_manager locks the profile, then the committee (the house order)", door.indexOf("for share") > 0 && door.indexOf("for share") < door.indexOf("for update"));
A("appoint_committee_manager refuses a held seat, a non-staffer, a banned or staff-suspended member, and an applicant for that seat",
  /already has a manager\. A manager is appointed only to an open seat\./.test(door) && /p\.role = 'staff'/.test(door) && /public\.is_banned\(p_profile\)/.test(door)
  && /public\.is_staff_suspended\(p_profile\)/.test(door) && /has applied for this seat\. Decide that application on the Staff Desk instead\./.test(door));
A("appoint_committee_manager fills through the helper as 'appointed' and confirms with its status",
  /perform public\._committee_seat_fill\(v_c\.key, p_profile, v_uid, 'appointed', null\);/.test(door) && /'status', 'appointed'/.test(door));
A("appoint_committee_manager is for signed-in members only (the door checks the commissioner)",
  /revoke all on function public\.appoint_committee_manager\(text, uuid\) from public, anon;\ngrant execute on function public\.appoint_committee_manager\(text, uuid\) to authenticated;/.test(sql));
A("the record ends with self-checks that raise", /do \$chk\$/.test(sql) && /v4\.69 check: _committee_seat_fill is callable by a client role/.test(sql));
A("the grant audit lists the new client door", /'appoint_committee_manager'/.test(R("tools/sql/grant-audit.sql")));
A("the record and the rehearsal have no dashes and no gendered pronouns", !DASHES.test(sql + reh) && !GENDERED.test(comments(sql + reh)));

console.log("\n2. The rehearsal");
A("the probe ends in an UNCAUGHT raise and records its result", /raise exception 'REHEARSAL OK: % \| %', v_log, coalesce\(current_setting\('v469\.dlog', true\), 'no discipline probe'\);\nend \$probe\$;/.test(reh) && (sql.match(/-- Result: [^\n]*/g) || []).pop() === "-- Result: REHEARSAL OK: T1 T2 T3-T6 T7 T8 T9 T10 T11 T12 | no discipline probe"
  && (R("sql/2026-11-29-discipline-vote-v469.sql").match(/-- Result: [^\n]*/g) || []).pop() === "-- Result: REHEARSAL OK: D1 D2 D3 D4 D5 D6");
A("every inner handler catches only an expected refusal and re-raises anything else",
  (reh.match(/exception when [a-z_]+ then/g) || []).length >= 10 && !/exception when others/.test(reh));
A("the probe proves the appointment, the refusals, Decide now and the vote unchanged, the lapses and no pg_net request",
  ["T1", "T2", "T3", "T7", "T8", "T9", "T10", "T11", "T12"].every((t) => reh.indexOf("-- " + t) >= 0) && /net\.http_request_queue/.test(reh));

console.log("\n3. The Staff Desk");
const flows = R("src/s2/js/flows.js"), desk = R("src/s2/js/pages/desk.js");
const flowDef = (flows.match(/committeeAppoint: \{[\s\S]*?\n    \},/) || [""])[0];
A("FLOWS.committeeAppoint is a commissioner's form through appoint_committee_manager, confirmed by its status",
  /who: "commish"/.test(flowDef) && /S2\.write\("appoint_committee_manager", \{ p_committee: d\.seat, p_profile: d\.member \}\)\.then\(function \(r\) \{ return confirmed\(r, "appointed"\); \}\)/.test(flowDef));
A("the staff list leaves commissioners out", /\.filter\(function \(s\) \{ return s\.role !== "commissioner"; \}\)/.test(flowDef));
A("the apply and appoint forms read the seats through one seatOpts", count(flows, "opts: seatOpts") === 2 && /function seatOpts\(\)/.test(flows));
A("the Committees pane gives a commissioner Appoint and staff Apply", /arrow: commish \? '<button type="button" class="btn sm secondary" data-flow="committeeAppoint">Appoint a manager<\/button>'\n          : '<button type="button" class="btn sm secondary" data-flow="committee">Apply for an open seat<\/button>'/.test(desk));
A("the 2026-11-23 comment stays beside the v4.69 one", /RULING 2026-11-23: a seat is filled by staff applying and the other staff voting; nobody appoints one\./.test(desk) && /v4\.69 \(commissioner, 2026-11-29, "Appoint now \+ rule"\)/.test(desk));
A("an appointment reads the seats and the applications again and repaints in place",
  /e\.detail\.flow === "committeeAppoint" && LV\.at\) Promise\.all\(\[loadComs\(\), loadApps\(\)\]\)/.test(desk));
A("the rulings say a commissioner may appoint, and no longer that no one does",
  /A commissioner may also appoint a staff member to an open seat directly\./.test(desk) && !/No one appoints a manager/.test(desk));
A("the desk test mock knows the door", /"appoint_committee_manager"/.test(R("tools/ui/desklive.cjs")) && /case "appoint_committee_manager":/.test(R("tools/ui/desklive.cjs")));

console.log("\n4. The rendered rulebook");
/* the repo's own rulebook source, evaluated as the build does (a classic script assigning CG.CONTENT), as other house tests do */
global.window = global; global.CG = {}; eval(R("src/live/part3_content.js"));
const rb = CG.CONTENT.rulebook, ch7 = rb.chapters[7].sections, s28 = rb.chapters[11].sections[7];
const r71 = ch7[0].paragraphs.join(" "), r72 = ch7[1].paragraphs.join(" "), r75 = ch7[4].paragraphs.join(" "), r76 = ch7[5].paragraphs.join(" "), r77 = ch7[6].paragraphs;
A("the sections are the ones named (7.1, 7.2, 7.5, 7.6, 7.7, S2.8)", ch7[0].title === "Disciplinary authority" && ch7[1].title === "Classes of sanction" && ch7[4].title === "Repeat offenses"
  && ch7[5].title === "Appeals" && ch7[6].title === "Conduct in league spaces" && s28.title === "Staff committees");
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
A("Rule S2.8: a commissioner may appoint a staffer to a vacant seat directly; an applicant is seated by deciding their application",
  /A commissioner may instead appoint a member of league staff to a vacant seat directly, without an application, except a member who is banned or suspended from staff duties; to seat a member who has applied for that seat, the commissioner approves that application instead\. When a seat is filled, by either route, every other pending application for it is closed and each applicant is notified\./.test(s28.paragraphs[1]));
A("Rule 7.2: longer suspensions, rest-of-season suspensions and expulsions go to a vote of staff and commissioners",
  /A longer suspension, any suspension for the remainder of a season other than under paragraph 7 of this rule, and any expulsion from the league \(a ban\) shall be decided by a vote of the league staff and the commissioners\./.test(r72));
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
A("Rule 7.2: no one involved in the matter in any way may vote",
  /A commissioner not involved in the matter puts the vote, on one stated sanction with its length and grounds, when an official refers the matter or on the commissioner's own motion\./.test(r72)
  && /Every member of league staff and every commissioner may vote, except a member who is banned or suspended from staff duties\. No one involved in the matter in any way may vote, including the member to be sanctioned, anyone who took part in or was subjected to the conduct, and anyone who filed or is named in the complaint or the suspension request\./.test(r72));
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
A("Rule 7.2: open at least twenty-four (24) hours, at least three (3) votes, a majority of the votes cast",
  /The vote shall remain open for at least twenty-four \(24\) hours and until at least three \(3\) votes have been cast, and it closes when a commissioner enters its result\. The sanction is imposed if a majority of the votes cast approve it; a tied vote, or one that does not approve it, imposes nothing/.test(r72)
  && /A commissioner not involved in the matter enters the result on the league's website, and the league office keeps a record of the tally and of the members excluded from the vote/.test(r72)
  && /A sanction decided by vote is shortened or lifted only by a new vote, on appeal under Rule 7\.6 or under this paragraph; a sanction a commissioner imposed before November 30, 2026, was not decided by vote\./.test(r72)
  && /where every commissioner is involved, a commissioner puts the vote and enters its result exactly as the vote decided\./.test(r72));
A("Rule 7.2: requests and extensions past the limits go to the vote; a commissioner alone imposes only within the limits",
  /a request beyond those limits goes to the vote above/.test(r72) && /an extension past those limits is decided by the vote of paragraph 1 of this rule\./.test(r72)
  && /past them, the vote of paragraph 1 of this rule decides it\./.test(r72) && /A commissioner may impose a formal warning or a suspension within the limits above directly/.test(r72));
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
A("Rule 7.2: a second suspension presumptively runs for the season, which takes the vote",
  /A second suspension in the same season presumptively runs for the remainder of that season, including the playoffs\. The official who rules on the second suspension refers it to the vote of paragraph 1 of this rule, which decides whether the suspension runs for the remainder of that season, including the playoffs, unless the official sets a length within the limits of that paragraph instead\./.test(r72));
A("Rule 7.2: the commissioner-only sentences are gone", !/takes effect only when a commissioner approves it/.test(r72) && !/An expulsion, and any sanction against a commissioner or a member of league staff, are imposed only by a commissioner/.test(r72)
  && !/an extension past those limits is made only by a commissioner/.test(r72) && !/which only a commissioner may approve/.test(r72) && !/A commissioner may impose any of these sanctions directly/.test(r72));
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
A("Rule 7.1 and Rule 7.5 follow the vote", /a suspension beyond those limits, or an expulsion, is decided by the vote of that rule\./.test(r71)
  && /A second suspension in the same season presumptively runs for the remainder of that season\. The vote of Rule 7\.2 decides whether the second suspension runs for the remainder of that season, unless the official ruling on the second suspension sets a length within the limits of that rule\./.test(r75));
A("Rule 7.6: an appeal of a voted sanction is decided by a new vote without the same members",
  /^An appeal of a sanction decided by vote under Rule 7\.2 is decided by a new vote under that rule, from which the members excluded from the first vote are excluded again\. Any other appeal is decided by a committee manager/.test(ch7[5].paragraphs[1])
  && /The decision on an appeal may uphold, reduce, or vacate a sanction/.test(r76) && !/The deciding official may uphold/.test(r76));
A("Rule 7.7: spamming is a ruling heading", /vulgar language; slurs; posting inappropriate content; spamming; and other, which requires the ruling to say in words what happened\./.test(r77[0]));
A("Rule 7.7: the spamming rule is its last paragraph (every earlier paragraph keeps its number), at staff discretion, case by case",
  r77.length === 5 && /^Spamming in any league space is a suspendable offense\. Spamming is any posting or other activity that, in the judgment of league staff, floods a space, disrupts its use or misuses its features/.test(r77[4])
  && /League staff shall determine the sanction case by case, weighing the severity of the spam and any warnings league staff have already given the member, whether formal \(Rule 7\.2\) or informal\./.test(r77[4])
  && /A sanction for spamming is recorded under the heading of spamming and is imposed under Rule 7\.2\.$/.test(r77[4]));
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
A("Rule 7.7: longer suspensions and expulsions follow the vote", /are decided by the vote of Rule 7\.2, and any sanction within those limits against a commissioner or a member of league staff is imposed only by a commissioner\./.test(r77[1])
  && !/takes effect only when a commissioner approves it/.test(r77.join(" ")));
const cl = rb.changelog.find((c) => c.version === "4.69");
A("the changelog has 4.69, found by version, naming the appointment, the vote and spamming", !!cl && /appoint committee managers/.test(cl.summary) && /vote/.test(cl.summary) && /spamming/i.test(cl.summary) && cl.items.length >= 5 && !DASHES.test(JSON.stringify(cl)), cl && cl.summary);
const all = rb.chapters.map((c) => (c.sections || []).map((s) => (s.paragraphs || []).join(" ")).join(" ")).join(" ");
A("the changed rules carry no dashes", !DASHES.test(r71 + r72 + r75 + r76 + r77.join(" ") + s28.paragraphs.join(" ")));
A("nowhere does the rulebook still say an expulsion is a commissioner's alone", !/expulsion[^.]{0,80}imposed only by a commissioner/i.test(all));

console.log("\n5. The discipline vote in the database (sql/2026-11-29-discipline-vote-v469.sql)");
const DREC = "sql/2026-11-29-discipline-vote-v469.sql", dsql = R(DREC), dreh = R(DREC.replace(/\.sql$/, ".rehearsal.sql"));
A("the record quotes the rulings", dsql.indexOf('"All bans and suspensions over the time allowed to be handed out by staff at\n-- default are to be voted on by all participating commissioners and staff.') > 0 && /"minimum of 3 but the poll to vote must be available for at least 24 hours"/.test(dsql)
  && /"the vote on the new spamming\n-- rule passed and that can be added to the rulebook"/.test(dsql));
A("every patched function is checked against the md5 it was written against first", ["conduct_reasons()", "_issue_suspension(", "extend_suspension(", "request_suspension(", "decide_suspension_request(", "check_suspended_appearances(", "guard_appeal_decider()", "lift_suspension("].every((f) => dsql.indexOf("'" + f) > 0)
  && /md5\(pg_get_functiondef\(\('public\.' \|\| split_part\(v, ':', 1\)\)::regprocedure\)\) <> split_part\(v, ':', 2\)/.test(dsql));
A("the patcher asserts each anchor exactly once and reads the function back", /if n <> 1 then raise exception 'v4\.69b: % anchor % matched % times/.test(dsql) && /did not read back as patched/.test(dsql));
A("spamming joins the headings before Other, code spam", /\('spam',          'Spamming'\)/.test(dsql) && /'vulgar,slurs,inappropriate,spam,other'/.test(dsql));
A("a second suspension is never turned into the rest of the season silently, by a commissioner either",
  /if v_mode <> 'seasons' then\n        raise exception '% was already suspended this season, so a second suspension presumptively runs for the rest of the season, and that takes effect only by a vote of league staff and the commissioners \(Rule 7\.2\)\. %'/.test(dsql)
  && /still turns a second suspension into the rest of the season/.test(dsql));
A("the refusals past the limits keep \"is applied for\" (the desk offers Apply on it) and name the vote",
  (dsql.match(/Anything longer is applied for: file a suspension request( to extend it)?, and it goes to a vote of league staff and the commissioners/g) || []).length === 4);
A("one test of a sanction decided by vote, internal, the departure suspension and warnings aside",
  /create or replace function public\.suspension_decided_by_vote\(s public\.suspensions\)/.test(dsql) && /coalesce\(s\.grounds, ''\) <> 'departure'/.test(dsql) && /s\.mode <> 'warning'/.test(dsql)
  && /coalesce\(s\.games_total, 0\) > 18/.test(dsql) && /and s\.created_at >= timestamptz '2026-11-30 00:00:00 America\/New_York'/.test(dsql) && /a sanction entered before the vote existed reads as decided by vote/.test(dsql) && /s\.ends_at > public\.manager_date_ceiling\(s\.created_at\)/.test(dsql)
  && /revoke all on function public\.suspension_decided_by_vote\(public\.suspensions\) from public, anon, authenticated;/.test(dsql));
A("a voted sanction's appeal and its lifting are a commissioner's to enter (the new vote's result)",
  /if public\.suspension_decided_by_vote\(s\) then\n      raise exception 'This sanction was decided by a vote of league staff and the commissioners, so its appeal is decided by a new vote/.test(dsql)
  && /if not public\.is_commissioner\(\) and public\.suspension_decided_by_vote\(\(select x from public\.suspensions x where x\.id = p_id\)\) then/.test(dsql));
A("the record ends with self-checks that raise", /do \$chk\$/.test(dsql) && /a discipline door still says a commissioner decides alone past the limits/.test(dsql));
A("the discipline probe covers the headings, every shape of a voted sanction, the sentences, the grants, a commissioner's second suspension and the lift of a voted sanction, and ends in an uncaught raise",
  ["D1", "D2", "D3", "D4", "D5", "D6"].every((t) => dreh.indexOf("-- " + t) >= 0) && !/exception when others/.test(dreh)
  && (dreh.match(/exception when raise_exception then/g) || []).length === 3 && /raise exception 'REHEARSAL OK: %', v_log;\nend \$dprobe\$;/.test(dreh));
A("the record and its probe have no dashes and no gendered pronouns", !DASHES.test(dsql + dreh) && !GENDERED.test(comments(dsql + dreh)));

console.log("\n6. The headings on the Staff Desk, the copy, and the rest of the rules");
A("the desk reads the headings from public.conduct_reasons() with its other reads", /rpcRd\("conduct_reasons"\)\.then\(function \(r\) \{ LV\.reasons = r \|\| \[\]; \}\)/.test(desk));
/* v4.75 (the v4.74 review #7, commissioner 2026-12-01: "Yes, send fixes"): the headings are offered on an extension too, and
   an extension and an extension request send them (extend_suspension takes p_codes); the commissioner's correction sends
   them as well. So every door that takes headings sends the form's, and none sends null */
A("the discipline form offers them (an extension included), refuses a bare Other, and sends the codes to every door that takes them",
  /fields \+= venueField\(kind === "extend" \|\| kind === "extend-request"\) \+ headingField\(\);/.test(desk) && /says nothing on its own\. Write what happened in the grounds \(Rule 7\.7\)/.test(desk)
  && count(desk, "p_codes: x.codes") === 7 && count(desk, "p_codes: null") === 0);
A("the keep-length box starts ticked for everyone, a commissioner included", /\(LV\.flip \? " checked" : ""\) \+ "> If this is their second suspension this season, keep the length set here\. The rest of the season needs the vote \(Rule 7\.2\)\./.test(desk));
const ctl = R("src/s2/js/pages/control.js");
/* the code only: comments that record a ruling keep its old words on purpose (never delete a comment that records a ruling) */
const code = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
A("no Staff Desk, Control Center or form text says a commissioner approves alone, bans are a commissioner's alone, or no one appoints",
  !/a commissioner approves it|Bans are a commissioner's alone|Bans are yours alone|No one appoints a manager|and appoints no one/.test(code(desk) + code(ctl) + code(flows)));
A("the unused in-page discipline model is gone, its ruling comment kept with the v4.69 note", !/S2\.discipline = \{/.test(flows) && !/ROUTE_SAY/.test(code(flows)) && /The concept's in-page model of this \(S2\.discipline/.test(flows));
A("the classic heading list has spamming too", /\{ code:"spam",\s+label:"Spamming" \}/.test(R("src/live/part_live.js")));
A("the terms of play name league staff and the commissioners", /League staff and the commissioners may suspend or remove accounts that break it \(Chapter 7\)\./.test(R("src/s2/js/pages/office.js")));
const r13 = rb.chapters[1].sections[2].paragraphs.join(" "), r14 = rb.chapters[1].sections[3].paragraphs.join(" ");
A("Rule 1.3: a club's own mentions in its club room are not spamming", /and a mention made there for the club’s business is not spamming under Rule 7\.7/.test(r13));
A("Rule 1.4: the commissioner who enters a vote's result writes the statement", /Where a vote under Rule 7\.2 decides a complaint or an appeal, the commissioner who enters the result writes the statement\./.test(r14));
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
A("Rule 7.7: a referral goes to a commissioner, who puts it to the vote; an unlinked Discord account's ban needs no vote",
  /leaves the case open and refers the case, with their findings and the sanction they propose, to a commissioner not involved in the matter\. That commissioner imposes the proposed sanction where it is within those limits and otherwise puts it to the vote\./.test(r77[1]) && /such as an advertising bot, is not an expulsion under Rule 7\.2 and needs no vote\./.test(r77[3]));
A("Rule S2.8: a committee manager's powers stop at the limits and at a voted sanction",
  /extend one within those limits or lift one not decided by vote, and decide a suspension request within those limits or an appeal of a sanction not decided by vote/.test(s28.paragraphs[0]));

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
