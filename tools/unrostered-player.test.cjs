/* v2.99 — a box score naming a player the club does not hold.
 *
 * Commissioner: "If a team ever reports a box score with a player that does not appear anywhere on
 * their active roster or TC, please notify the correct staff for them to deal with it."
 *
 * The detection itself is a database function (public.review_game_records, run by the
 * check_weekly_cap_violations trigger when a regular-season game goes final) and was rehearsed
 * against a real fixture with rollback; what this suite can hold is the repo side of it:
 *   - the decision record exists and says what was applied and why the two obvious tables were
 *     rejected, so the live function can be rebuilt from the repo;
 *   - the published rulebook carries the obligation;
 *   - fuzzyProfile escapes the LIKE metacharacters, without which the whole check has a blind
 *     spot: a ringer quietly resolved to a rostered player looks perfectly clean.
 */
const fs = require("fs"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fail = 0, n = 0;
function A(name, cond, got) {
  n++;
  if (cond) console.log("ok   " + name);
  else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  — got: " + String(got).slice(0, 200))); }
}

const rec = R("sql/2026-09-23-unrostered-player-flag.sql");
const ingest = R("netlify/functions/ingest-stats.js");

console.log("\n— the decision record");
{
  A("it names the commissioner's request", /does not appear anywhere on\s*--? ?their active roster or TC/.test(rec.replace(/\n/g, " ")) || rec.includes("their active roster or TC"));
  A("it records the department notifier", /create or replace function public\.notify_department/.test(rec));
  A("...and that it is not callable by members", /revoke execute on function public\.notify_department/.test(rec));
  A("it records the unrostered check", /unrostered_player/.test(rec));
  A("it records the unidentified check", /unidentified_player/.test(rec));
  A("it records the dedup", /admin_audit/.test(rec));

  /* the two rejected homes: a future reader must not re-try them */
  A("it says why game_incidents was rejected", /game_incidents/.test(rec) && /BOTH clubs/.test(rec));
  A("it says why action_requests was rejected", /action_requests/.test(rec) && /NOT NULL/.test(rec) && /ar_update/.test(rec));

  A("it records the rehearsal and its result", /REHEARSED with rollback/.test(rec) && /exactly 2 flags/.test(rec));
  A("...including that no Discord call escaped the rollback", /pg_net is transactional/.test(rec) && /never sent/.test(rec));

  /* the three corrections, each of which a future reader could otherwise undo by "tidying" */
  A("it records that the desk is officiating, with the rules that say so",
    /THE DEPARTMENT IS OFFICIATING/.test(rec) && /Rule 5\.2/.test(rec) && /Rule 7\.1/.test(rec));
  A("it records that the notices used to dead-end on the home page",
    /POINTED AT THE HOME PAGE/.test(rec) && /link_view 'game'/.test(rec));
  A("it records why the triage count is a rolling window, not a total",
    /ineligible_players_7d/.test(rec) && /append-only with no resolved state/.test(rec));
  A("...and that resolving a flag is not built", /NOT built/.test(rec));

  /* the check is only worth having if it stays quiet on a legal lineup */
  A("it records what legitimately passes, so nobody narrows the question later",
    /training camp \(squad 'tc'\)/.test(rec) && /loans \(origin preseason_random/.test(rec) && /management \(Owner \/ GM \/ AGM\)/.test(rec));
  A("...verified against live seats rather than assumed",
    /every seated Owner, GM and AGM this\s*--\s*season has a roster_spots row/.test(rec.replace(/\r/g, "")));
  A("...and the false-alarm rehearsal is recorded", /raised ZERO flags/.test(rec));
  A("it separates membership from usage from who-was-filed",
    /Three different questions, deliberately not merged/.test(rec));
  A("...and names the one residual timing risk", /residual false-alarm vector is timing/.test(rec) && /Rule 2\.4/.test(rec));
}

console.log("\n— position compliance (v3.00)");
{
  A("the record cites the existing rule rather than inventing one",
    /public\.lineup_slot_ok/.test(rec) && /is NOT restated here/.test(rec));
  A("it records that camp players fill any position", /a training-camp player fills any position/.test(rec));
  A("it records that active-roster players are locked to their group", /locked to his group/.test(rec));
  A("BY GROUP is recorded as the reason, with the evidence",
    /BY GROUP, NEVER BY EXACT POSITION/.test(rec) && /center, defenseMen, goalie, leftWing, rightWing/.test(rec));
  A("...and why: the game never says which side a defenseman played", /never says which side/.test(rec));
  A("...and what comparing exact positions would have done",
    /would flag every defenseman in\s*--? ?the league/.test(rec.replace(/\n/g, " ")) || /flag every defenseman/.test(rec));
  A("it skips a player already reported as unrostered, so one player is not two problems",
    /already reported by the unrostered check/.test(rec));
  A("the NEGATIVE rehearsal is recorded first, and is the one that matters",
    /NEGATIVE \(the one that matters\)/.test(rec) && /raised ZERO flags/.test(rec));
  A("...covering a camp player in goal", /TRAINING-CAMP player in goal/.test(rec));
  A("the POSITIVE rehearsal caught all three crossings", /exactly 3 flags/.test(rec));
  A("...and proved the notice is clickable and routed", /link_view 'game'/.test(rec) && /officiating staffer/.test(rec));
}

console.log("\n— the triage card shows it");
{
  const live = R("src/live/part_live.js");
  A("the card reads the new key", /ineligible_players_7d/.test(live));
  A("...and sends the staffer to the officials' desk", /go:"#\/hub\/officials", warn:true/.test(live));
  A("...and the local fallback declares it, so an offline card does not read undefined",
    /unmatched_ea:null, finals_missing_stats:null, ineligible_players_7d:null,/.test(live));
}

console.log("\n— the matcher cannot hide the thing the check looks for");
{
  const fz = ingest.slice(ingest.indexOf("async function fuzzyProfile"), ingest.indexOf("const cleanTag"));
  A("fuzzyProfile exists", fz.length > 50);
  A("each token is escaped before the wildcard join", /toks\.map\(escTok\)\.join\("\*"\)/.test(fz), fz.split("\n").find((l) => l.includes("for (const pat")));
  /* a regex to pin a regex is how a test starts lying; match the source text literally */
  A("...and the escape covers backslash, percent and underscore",
    fz.includes('const escTok = (t) => t.replace(/([\\\\%_])/g, "\\\\$1");'), fz.split("\n").find((l) => l.includes("escTok =")));
  A("the raw unescaped join is gone", !/\[toks\.join\("\*"\)/.test(fz), fz.split("\n").find((l) => l.includes("for (const pat")));
  A("it still refuses when two people match", /if \(ids\.length > 1\) return null/.test(fz));
  A("the reason is written down, not just the fix", /welded to the wrong/i.test(fz));

  /* run it: the pattern that reaches the database must treat an underscore as a literal */
  const asked = [];
  const fn = new Function("sbGet", `${fz}; return fuzzyProfile;`)(async (url) => { asked.push(url); return []; });
  return fn("Dangle_47").then(() => {
    A("an underscore reaches the query escaped, not as a wildcard",
      asked.length > 0 && asked.every((u) => /Dangle%5C_47|Dangle%5C%5C_47/.test(u)), asked[0]);
    A("...so the database sees a literal underscore, not any character",
      decodeURIComponent(asked[0]).includes("Dangle\\_47"), decodeURIComponent(asked[0]));
    return fn("Two Words").then(() => {
      const last = asked[asked.length - 1];
      A("a space still becomes the intended wildcard", /Two\*Words/.test(decodeURIComponent(last)), decodeURIComponent(last));
      finish();
    });
  });
}

function finish() {
  console.log("\n— the published rulebook carries the obligation");
  const content = R("src/live/part3_content.js");
  const obj = JSON.parse(content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1));
  let s42 = null;
  for (const ch of obj.rulebook.chapters) for (const sec of ch.sections) if (sec.id === "4.2") s42 = sec;
  const body = (s42 ? s42.paragraphs : []).join(" ");
  /* v3.53 (commissioner, 2026-09-28): "Playoff box scores do not need a review", so the review is
     the regular season's; suspensions are checked in every game */
  A("4.2 says every completed regular-season game is checked against both rosters", /Every completed regular-season game is checked against the two clubs' rosters/.test(body));
  A("...playoff box scores are not reviewed, suspensions are checked everywhere", /Playoff box scores come from the same automatic record and are not put through this review/.test(body) && /Every game, playoffs included, is checked for a suspended player/.test(body));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): club training camps are deleted; "neither its active roster nor its training camp" became "neither on its roster nor through an accepted request for that game (Rule S2.5)" */
  A("...covering the player the club does not hold", /for a club that holds that player neither on its roster nor through an accepted request for that game \(Rule S2\.5\)/.test(body) && !/nor its training camp/.test(body));
  A("...and the player who cannot be identified at all", /cannot be identified as a member at all/.test(body));
  A("...and that it is referred, not ruled automatically", /the league office is notified and the matter is referred to the league staff\./.test(body));
  A("...and points at Chapter 7 for the consequence", /Chapter 7/.test(body));
  /* v3.53 (audit F-4-5): the position check applies only where the lock is in force (lifted v3.40) */
  /* v5.84 (commissioner, 2026-12-17, approving the position-ruling list: "Approve all (a)"; the ruling: "there is no
     position lock ... The rule is only that if you do not play the game in your position group, the game will not count
     as a playoff eligibility game"): Q1 (a) deletes the lock, so the position check and its referral are deleted from
     Rule 4.2 with it (edit 5), and these three checks now pin that they are gone. */
  A("4.2 no longer checks positions or refers a player who played outside their position group",
    !/position lock/.test(body) && !/appears in a box score at a position outside their position group/.test(body));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the club camp's "training-camp player" became the league-wide "training camp pool player" (Rule S2.5) */
  A("...so no pool exemption from a position check is left to name", !/a training camp pool player fills any position \(Rule S2\.5\)\./.test(body) && !/training-camp player fills any position/.test(body));
  /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
  A("...nor why the check was by group", !/The check is made by group, because the game does not report which side a defenseman played\./.test(body));
  /* pin that the release EXISTS, not that it is newest: "newest" breaks on every later release,
     which teaches people to re-point pins without reading them */
  A("the changelog records 3.00", obj.rulebook.changelog.some((c) => c.version === "3.00"),
    obj.rulebook.changelog[0].version);

  console.log("\n" + (fail ? "FAIL " + fail + " of " + n : "PASS " + n));
  process.exit(fail ? 1 : 0);
}
