/* v3.40 — the three rule changes from the opening-week announcement. */
const fs = require("fs"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fail = 0, n = 0;
function A(name, cond, got) {
  n++;
  if (cond) console.log("ok   " + name);
  else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  — got: " + String(got).slice(0, 220))); }
}
const live = R("src/live/part_live.js"), hub = R("src/live/part6_hub.js"), html = R("index.html");
const rec = R("sql/2026-09-26-opening-week-rule-changes.sql");
const flat = rec.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");
const rb = (function(){ const c = R("src/live/part3_content.js"); return JSON.parse(c.slice(c.indexOf("{"), c.lastIndexOf("}") + 1)).rulebook; })();
const sec = (id) => { for (const c of rb.chapters) for (const x of c.sections) if (x.id === id) return x.paragraphs.join("\n"); return ""; };
/* v5.77 (commissioner 2026-12-17, "Delete them"): the whole binding text, so a check can prove deleted Season 1 text is gone from every chapter */
const book = rb.chapters.flatMap((c) => c.sections.flatMap((x) => x.paragraphs)).join("\n");

console.log("\n— 1. no position lock in the book (v5.84, Q1 (a)); the classic client still reads the retired column");
{
  A("the client mirrors the season setting", /CG\.posLocksOn = function\(s\)\{ var sn = s \|\| CG\.SEASON; return !!\(sn && sn\.position_locks\); \}/.test(live));
  A("the lineup builder reads it", /var locksOn = !CG\.posLocksOn \|\| CG\.posLocksOn\(\);/.test(hub));
  A("...and flex() is everybody when it is off", /function flex\(p\)\{ return !locksOn \|\|/.test(hub));
  A("the line creator reads it too", /if \(\(!CG\.posLocksOn \|\| CG\.posLocksOn\(\)\) && p\.squad!=="tc"/.test(hub));
  /* v5.84 (commissioner, 2026-12-17, approving the position-ruling list: "Approve all (a)"; the ruling: "there is no
     position lock, so any player can play any position at the end of the day"): Q1 (a) deletes the lock from the book
     instead of keeping it as the season setting v3.40 made it (the "(for now)" of 2026-09-26), so the checks below that
     pinned the setting now pin its absence. The v3.40 record checks at the end of this block stay: they are history. */
  A("2.1: the assignment places a player in a group for the roster's composition and does not limit where they are dressed",
    /The assignment places the player in a position group \(forward, defense or goaltender\) for the composition of the roster under the preceding paragraph, and it does not limit where the player may be dressed: any player on a club's roster may be dressed at any position, goal included\./.test(sec("2.1")) &&
    !/Whether that assignment governs where the player may be dressed is a season setting, the position lock/.test(book));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the Season 1 record (lifted September 26, 2026) gave way to "The lock is not in force for Season 2 (Rule S2.7)." */
  /* v5.84 (Q1 (a), above): and that sentence went with the lock, so no season has one to be in force or not */
  A("...no lock is left to be in force or not, in Season 2 or any season, and the Season 1 lifting stays deleted",
    !/position lock/i.test(book) && !/The lock is not in force/.test(book) && !/lifted by announcement of the league office on September 26, 2026/.test(book));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the weekly limits are deleted, so "the appearance limits of Rule 5.2 were not changed" went; 5.2 now sets no weekly limit */
  A("...and no longer ties any appearance limit to it: Rule 5.2 sets no weekly limit (Rule S2.7)",
    /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
    !/the appearance limits of Rule 5\.2 were not changed by that decision/.test(book) && /There is no weekly limit on the games a player, rostered or in the training camp pool, may play \(Rule S2\.7\)\./.test(sec("5.2")));
  A("composition is still a separate question from dressing: 2.1 paragraph 2 sends the reader to paragraph 3, where any player may be dressed anywhere",
    /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
    /* v5.84 (Q1 (a), above): the pointer to "the position lock of the next paragraph" now points to a paragraph with no lock */
    /A club may dress any of those players at any position, goal included, as the next paragraph provides\./.test(sec("2.1")) && !/governed by the position lock of the next paragraph/.test(book));
  A("5.2 states the rule with no condition: any player at any position, goal included, and listed positions are preferences",
    /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
    /* v5.84 (Q1 (a), above): "While the position lock is lifted" and the group paragraph it opened onto are deleted */
    /Any player may be dressed at any position, goal included, and the positions a player lists are preferences rather than limits \(Rules 2\.1 and S2\.5\)\./.test(sec("5.2")) && !/position assignment operates by group/.test(book));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): with no weekly caps, 5.2 ends the sentence at "may be dressed at any position." in place of "the appearance limits of this rule apply to that player unchanged" */
  /* v5.84 (Q1 (a), above): and with no lock, no group rule is left for the lineup tools to apply */
  A("...with no group rule left for the lineup tools to apply, and no caps",
    !/The league's lineup tools apply whatever is in force/.test(book) && !/Where the lock is not in force/.test(book) && !/the appearance limits of this rule apply to that player unchanged/.test(book));
  /* v5.84 (Q1 (a), above): "The rule is only that" an off-group game does not count toward eligibility, so nothing reports it */
  A("5.3 no longer reports a box score for a player outside their position group",
    !/appears outside their position group, is reported automatically/.test(book) &&
    /\(Rule S2\.5\) is reported automatically to the league office and dealt with under Rules 4\.2 and 5\.2 as the case requires\./.test(sec("5.3")));
  A("10.1 no longer defines a position lock", !/“Position lock” means/.test(book));
  A("...nor lists it among the season settings", !/whether the position lock is in force/.test(book) &&
    /the minimum number of forwards, defensemen and goaltenders it must carry\) and the number of draft rounds\./.test(sec("10.1")));
  A("the record says why it is a setting rather than a deletion", /"\(for now\)" is doing work in that sentence/.test(flat));
  A("...and names the two places that would have contradicted it within hours",
    /review_game_records/.test(flat) && /would have paged the Officials' desk about every legal lineup/.test(flat));
}

console.log("\n— 2. a trade no longer waits on three games; a waiver still does");
{
  A("the client's minimum-service text is waive-only", /regular-season games a player needs this season before he can be waived\."/.test(live));
  A("...and no longer says 'or traded'", !/before he can be waived or traded/.test(live));
  A("the trade picker greys nobody out", /return '<button class="gamecard" data-tpick-p="'\+p\.id\+'"/.test(live));
  A("the roster page still gates the WAIVE button", /only the WAIVE waits for his games now/.test(hub));
  /* v3.98: the Trade button now closes at the movement deadline, which is not the service gate; it still sits outside it */
  /* v4.25: the suspended-player waiver lock (Rule 7.2; the club's only since v4.27) sits between the season's close
     and the service gate, inside the Waive button's own function; the Trade button is still outside both */
  A("...and the Trade button is outside that gate",
    /: '<button class="btn btn-ghost btn-sm" data-trade="'\+p\.id\+'">Trade<\/button>'\)\+\s*\n\s*\(function\(\)\{ if \(CG\.faMovesClosedForMe && CG\.faMovesClosedForMe\(\)\) return [^\n]*\n(?:\s*\/\*[^]*?\*\/\n\s*if \(susp && CG\.role\(\)!=="commish"\) return [^\n]*\n)?\s*var mv = \(CG\.role\(\)!=="commish" && CG\.canMovePlayer\)/.test(hub));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the "Outside Season 2" no-service carve-out is deleted; 2.3 states only the one game for the club (Rule S2.5) */
  /* v6.14 (audit of 2026-12-22, rulesA-11): the proviso is a standing rule (Rule 2.4 states it with no season, and
     can_move_player applies it in every market season), so its lead-in "In Season 2, " is deleted. The check held the
     sentence with the lead-in. It now holds that the lead-in is GONE and that the kept sentence stays, word for word. */
  A("2.3 states the one-game proviso of Rule S2.5 as a standing rule (no \"In Season 2\" lead-in), with no Season 1 carve-out", /\. A club may trade a player only after the player has played one \(1\) regular-season game for that club \(Rule S2\.5\)\./.test(sec("2.3")) && !/In Season 2, a club may trade/.test(sec("2.3")) && !/Outside Season 2, a traded player needs no minimum service/.test(book) && !/a club may trade a player on the day it acquires them/.test(book));   /* v5.34: Season 2 requires one game for the club (Rule S2.5) */
  A("...and the old proviso is gone", !/provided every player in the trade has appeared in three/.test(sec("2.3")));
  /* v3.41, hours later: the commissioner lifted the WAIVE minimum too, so 2.4 now restricts neither
     and survives only as a season setting sitting at zero. The trade half of this change stands. */
  /* v5.77 (commissioner 2026-12-17, "Delete them"): "neither a trade nor a waiver requires a minimum number of appearances" gave way to the one game for the club since joining it */
  A("2.4 restricts both moves now: one (1) game for the club since joining it", /Minimum service\. A club may waive or trade a player only after the player has played one \(1\) regular-season game for that club since joining it \(Rule S2\.5\)\./.test(sec("2.4")) && !/neither a trade nor a waiver requires a minimum number of appearances/.test(book));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the Season 1 record of both liftings (September 26, 2026) is deleted, with no Season 2 counterpart */
  A("...and no longer records the Season 1 liftings or their order", !/Both requirements were lifted by the league office on September 26, 2026/.test(book) && !/the trade first and the waiver the same day/.test(book));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): "The figure in force under this paragraph is zero" gave way to the one game that now opens the paragraph */
  A("...while keeping the setting for a later season", /Minimum service remains a season setting/.test(sec("2.4")) && /only after the player has played one \(1\) regular-season game for that club since joining it/.test(sec("2.4")) && !/The figure in force under this paragraph is zero/.test(book));   /* v5.34: Season 2's one game for the club is Rule S2.5's own */
  /* v5.77 (commissioner 2026-12-17, "Delete them"): "the figure in force is zero" became one (1) game played for the club since joining it */
  A("10.1 redefines minimum service (v3.41: a setting at zero; v5.77: at one game for the club)",
    /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
    /“Minimum service” means the number of regular-season games a player must have played for their club since joining it before the club may trade or waive them \(Rules 2\.4 and S2\.5\); it is a season setting and the figure in force is one \(1\)\./.test(sec("10.1")) && !/the figure in force is zero/.test(book) && !/so it restricts nothing at present/.test(sec("10.1")));
  A("the record names all four callers and which two went",
    /accept_trade/.test(flat) && /guard_trade_insert/.test(flat) && /waive_player/.test(flat));
  A("...and why accept_trade was edited by text replace", /rather than by re-typing a hundred lines/.test(flat));
}

console.log("\n— 3. the weekly roster freeze");
{
  A("the client mirrors the window", /CG\.rosterFreeze = function\(at\)\{/.test(live));
  A("...in Eastern wall clock", /timeZone:"America\/New_York"/.test(live) && /dow==="Wed" && mins >= 19\*60\+30/.test(live));
  A("...covering Thursday and Friday whole", /dow==="Thu" \|\| dow==="Fri"/.test(live));
  A("the roster buttons go dead in the window", /var fz = CG\.rosterFreeze \? CG\.rosterFreeze\(\) : \{ on:false \};/.test(hub) && /frozen<\/span>/.test(hub));
  A("...for both directions, from the one button", /\(p\.squad==="tc" \? "Call up" : "To camp"\)\+'<\/button>'\+/.test(hub));
  /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the weekly roster freeze is deleted with the club camps, and nothing replaced it */
  A("2.1 no longer carries the freeze", !/They are restricted only by the weekly roster freeze, which runs from Wednesday at 7:30 PM Eastern Time/.test(book) && !/weekly roster freeze/.test(sec("2.1")));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the freeze's start at the availability hour went with the freeze */
  A("...and no longer names the availability hour it started at", !/the hour availability is due under Rule 5\.1/.test(book));
  /* v3.72: trades stay open through the freeze, so "the roster a club held when the week's first puck dropped"
     stopped being true; the reason is now that the freeze stops call-ups and send-downs, not trades. */
  /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
  /* v5.77 (commissioner 2026-12-17, "Delete them"): no freeze, call-ups or signings remain; 2.3 now says only "Trades close at the movement deadline (Rule 2.4)." */
  A("...with trades open until the movement deadline, and no call-ups, send-downs or signings left to stop", /Trades close at the movement deadline \(Rule 2\.4\)\./.test(sec("2.3")) && !/Trades stay open during the weekly roster freeze/.test(book) && !/no player may be called up or sent down in that window/.test(book) && !/Trades and the signing of waived players stay open during the freeze/.test(book) && !/but never by its own call-up or send-down/.test(sec("2.1")));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): no freeze and no camp to move a player into; the door that survives is 2.6's "A commissioner may move, remove or edit any player at any time" */
  A("...and the league-office door", /* v3.76: the freeze binds the club's management; a commissioner moves players at any time */ !/The freeze binds the club's own management only/.test(book) && !/the weekly roster freeze included; the freeze binds only the club's own management/.test(book) && /A commissioner may move, remove or edit any player at any time/.test(sec("2.6")));
  A("the record puts it on the trigger, not the two doors",
    /enforced on the TRIGGER, guard_squad_move, and not on set_roster_squad and swap_roster_squad/.test(flat));
  A("...and justifies both bypasses", /trusted_writer\(\), because the league's own automation/.test(flat));
  A("...and records the DST probes", /after the November 1 fall back/.test(flat));
  A("...and that the first freeze rehearsal was invalid, and why",
    /the first attempt as a commissioner sailed through and the bypass was the reason/.test(flat));
}

console.log("\n— the caps the announcement kept");
{
  /* v3.54 took the dashes out of this sentence (no dashes as punctuation); the rule is unchanged */
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the six-game weekly cap gave way to "There is no weekly limit on the games a player, rostered or in the training camp pool, may play (Rule S2.7)." */
  A("no weekly limit for a rostered player is the rule now, not 6 games", /^There is no weekly limit on the games a player, rostered or in the training camp pool, may play \(Rule S2\.7\)\.$/m.test(sec("5.2")) && !/may play in more than six \(6\) games in a game-week/.test(book)   /* v3.93: games PLAYED */);
  /* v5.77 (commissioner 2026-12-17, "Delete them"): no club camps and no camp cap of three; the same 5.2 sentence covers the training camp pool */
  A("no weekly limit for a training camp pool player either, not 3 games", /no weekly limit on the games a player, rostered or in the training camp pool, may play/.test(sec("5.2")) && !/Training-camp players are subject to a cap of three \(3\) games in a game-week/.test(book) && !/cap of three \(3\) games in a game-week/.test(book));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the built site carries the no-weekly-limit sentence and neither deleted cap */
  A("...and the built site carries the new sentence and neither cap", html.includes("There is no weekly limit on the games a player, rostered or in the training camp pool, may play (Rule S2.7).") && !/more than six \(6\) games in a game-week/.test(html) && !/cap of three \(3\) games in a game-week/.test(html));
  A("the changelog records v3.40", rb.changelog.some((e) => e.version === "3.40"));
  A("no em dash or spaced hyphen in the record", !/—/.test(rec) && !/ - /.test(rec));
}

console.log(`\n${n - fail}/${n} passed`);
process.exit(fail ? 1 : 0);
