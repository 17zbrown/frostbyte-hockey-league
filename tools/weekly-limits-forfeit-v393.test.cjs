/* v3.93 (2026-10-12): weekly game limits count only games played; playing someone past the limit is an automatic,
   appealable forfeit; a moved game can count toward its original week or none (Rule 3.3).
   Commissioner: "remove the player games played limits for that rescheduled game. For all weeks moving forward for the
   season. Any game played with a player over their limit of weekly games will be an automatic forfeit loss for that
   team. The team management has the opportunity to appeal the forfeit if there is a mistake of some kind. In the
   scheduler, make sure to only count the games played from box scores and mid games forfeits as their counter."
   Rehearsed on production in rolled-back transactions: the counter dropped the filed NYI sheet (week 4: 1 to 0); with
   the start date opened, re-finalizing SEA at BOS (Oct 9) ruled BOS a forfeit through the trigger (ItzKloudzy game 7 of
   6, Marran game 4 of 3, camp); the BOS Owner filed an appeal, a bare status close was refused, Overturn restored the
   final as played and recorded exceptions so a re-check rules nothing; an appeal of a non-limit forfeit was refused.
   This pins those records and the site. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const one = R("sql/2026-10-12-limit-week-v393.sql"), two = R("sql/2026-10-12-over-limit-forfeit-v393.sql");
const live = R("src/live/part_live.js"), hub = R("src/live/part6_hub.js"), desks = R("src/live/part9_staffdesks.js");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 240))); } };

console.log("— the counter: games played");
const pwg = two.slice(two.indexOf("create or replace function public.player_week_games"), two.indexOf("$function$;", two.indexOf("create or replace function public.player_week_games")));
A("only FINAL games with a box-score line for him", /and g\.status = 'final'/.test(pwg) && /exists \(select 1 from public\.game_stats gs where gs\.game_id = g\.id and gs\.profile_id = p_profile\)/.test(pwg));
A("...a filed lineup no longer counts (no game_lineups branch)", !/game_lineups/.test(pwg.replace(/\/\*[\s\S]*?\*\//g, "")));
A("...voided and office-exempted games count for no one", /not coalesce\(g\.voided, false\)/.test(pwg) && /not coalesce\(g\.limits_exempt, false\)/.test(pwg));
A("...counted toward the limit week", /coalesce\(g\.limit_week, g\.week\) = p_week/.test(pwg));
A("the lineup gate skips an exempt game and says 'played'", /v_dressed := case when coalesce\(v_game\.limits_exempt, false\) and v_game\.stage = ''regular'' then 0/.test(two)
  && /% has already played % games this %; the limit is % \(%\)\. Playing him again would forfeit the game \(Rule 5\.2\)\./.test(two));

console.log("— the automatic forfeit");
A("from 12 October 2026 (app_config limit_forfeit_from)", /values \('limit_forfeit_from', '2026-10-12T04:00:00Z'\)/.test(two) && /if g\.scheduled_at < v_from then return null; end if;/.test(two));
A("a running count in schedule order, up to and including this game", /\(g2\.scheduled_at < g\.scheduled_at or \(g2\.scheduled_at = g\.scheduled_at and g2\.id <= g\.id\)\)/.test(two));
A("over the cap and not excepted is a violation", /if v_n > v_cap and not public\.has_cap_exception\(g\.id, r\.profile_id\) then/.test(two));
A("one club: forfeit, result as played kept (forfeit_team_id only)", /update public\.games set forfeit_team_id = v_team where id = g\.id;   -- the result as played stays on record/.test(two));
A("both clubs: no automatic ruling, the commissioners are told once", /if array_length\(v_teams, 1\) > 1 then/.test(two) && /'limit_forfeit_both'/.test(two));
A("both clubs, the officiating desk and the scores channel are told", /club_notify\(v_team, 'flag', 'Forfeit: a player went over the weekly game limit'/.test(two)
  && /club_notify\(v_opp, 'flag', 'Win by forfeit: '/.test(two) && /notify_department\('officiating', 'flag', 'Automatic forfeit/.test(two) && /notify_discord\('discord_scores_webhook',/.test(two));
A("the forfeiting club is told how to appeal", /file a case on the site, choose Forfeit appeal and pick this game/.test(two));
A("the trigger sorts first among the final triggers and never blocks a final", /create trigger trg_a_limit_forfeit after update of status on public\.games/.test(two)
  && /exception when others then\s+raise warning 'trg_limit_forfeit failed/.test(two));
A("a later final of the same week sharing a player is re-checked (a held game merged late)", /\(g2\.scheduled_at > new\.scheduled_at or \(g2\.scheduled_at = new\.scheduled_at and g2\.id > new\.id\)\)/.test(two));
A("the check is not callable through the API", /revoke execute on function public\._limit_forfeit_check\(uuid\) from public, anon, authenticated;/.test(two));

console.log("— the appeal");
A("a forfeit_appeal case type with the game it is about", /'forfeit_appeal'\]\)\)/.test(two) && /add column if not exists game_id uuid references public\.games\(id\)/.test(two));
A("filed only by the forfeiting club's Owner, GM or AGM, only for an automatic limit forfeit, once", /new\.profile_id in \(t\.owner_profile_id, t\.gm_profile_id, t\.agm_profile_id\)/.test(two)
  && /a\.action = 'limit_forfeit' and a\.target_id = g\.id::text/.test(two) && /This forfeit has already been appealed/.test(two));
A("only decide_forfeit_appeal closes one (a bare status change is refused)", /current_setting\('app\.forfeit_appeal_decide', true\)/.test(two) && /A forfeit appeal is decided with Overturn or Deny on the case, by a commissioner\./.test(two));
A("commissioner only", /raise exception 'Only a commissioner decides a forfeit appeal\.'/.test(two) && /grant execute on function public\.decide_forfeit_appeal\(uuid, boolean, text\) to authenticated;/.test(two));
A("Overturn records exceptions so a re-final never re-rules it, clears the forfeit, keeps the result", /insert into public\.weekly_cap_exceptions/.test(two) && /update public\.games set forfeit_team_id = null where id = g\.id;   -- final as played/.test(two));

console.log("— the moved game");
A("a week ruling (limit_week) and an exemption (limits_exempt), each through one logged office door", /create or replace function public\.ops_set_limit_week/.test(one) && /create or replace function public\.ops_exempt_game_limits/.test(two));
A("API roles read both columns and write neither", /grant select \(limit_week\) on public\.games to anon, authenticated;/.test(one) && /grant select \(limits_exempt\) on public\.games to anon, authenticated;/.test(two));
A("Islanders at Stars is exempt, its Week 3 ruling cleared by the same door", /ops_exempt_game_limits\('d6359d09-9414-4bea-9f67-9a153b01ee49', true,/.test(two) && /limit_week = case when coalesce\(p_exempt, false\) then null else limit_week end/.test(two));
A("every limit reader reads the limit week", ["player_week_games", "set_game_lineup", "clear_game_lineup", "grant_cap_exception", "review_game_records", "lineup_camp_warnings", "tc_week_overages"].every((f) => one.includes("public." + f + "(")));

console.log("— the site");
/* v4.07 appended rescheduled_from to the same list */
A("games load both columns", /forfeit_team_id,voided,limit_week,limits_exempt,/.test(live) && /limitsExempt: !!g\.limits_exempt,/.test(live));
A("a filed sheet does not count; an exempt game counts for no one", /filed:   \{ counts:false/.test(live) && /exempt:  \{ counts:false/.test(live) && /else if \(g\.limitsExempt\) v = "exempt";/.test(live));
A("the week ledger, the line builder and the officials' desk compare limit weeks", /CG\.limitWeekOf\(g\) !== CG\.limitWeekOf\(game\)/.test(live) && /CG\.limitWeekOf\(g\) !== CG\.limitWeekOf\(ref\)/.test(hub) && /CG\.limitWeekOf\(x\) === CG\.limitWeekOf\(g\)/.test(desks));
A("a night opening with a made-up or exempt game is represented by a game of the week it is played", /else if \(!isRef\(seen\[k\]\.game\) && isRef\(g\)\) seen\[k\]\.game = g;/.test(hub));
A("Dress the week warns, in forfeit terms", /a club that plays a player past it forfeits that game \(Rule 5\.2\)/.test(hub) && /games already played, /.test(hub));
A("the case form offers Forfeit appeal to club management, listing the club's forfeits", /forfeit_appeal:  \{ label:"Forfeit appeal"/.test(live) && /mgmtOnly:true, blurb:"For club management: appeal a game your club was ruled to forfeit/.test(live)
  && /g\.status==="final" && g\.forfeit===mtF\.code/.test(live) && /if \(type==="forfeit_appeal"\) payload\.game_id = gEl\.value;/.test(live));
A("a commissioner gets Overturn and Deny on the case, with a reason, through the RPC", /data-ffa-decide="overturn"/.test(live) && /a\.type==="forfeit_appeal" && !closed && isCommish/.test(live) && /CG\.sb\.rpc\("decide_forfeit_appeal", \{ p_request:id, p_overturn:overturn, p_response:txt \}\)/.test(live));
A("...and the generic Resolve, Deny and discipline buttons are off a forfeit appeal", /\(isPos \|\| a\.type==="forfeit_appeal" \? "" :/.test(live));

console.log("— part three: the review's fixes");
const three = R("sql/2026-10-12-over-limit-review-fixes-v393.sql");
A("a held game (box score on file) counts, in the counter and the running count", /\(g\.status = ''final'' or \(g\.status = ''scheduled'' and g\.ea_match_id is not null\)\)/.test(three) && /\(g2\.status = 'final' or \(g2\.status = 'scheduled' and g2\.ea_match_id is not null\)\)/.test(three));
A("an exception can be granted before the night: played plus sheets filed for earlier games", /and g2\.status = ''scheduled'' and g2\.ea_match_id is null/.test(three) && /games played or dressed for earlier this week/.test(three));
A("no forfeit path writes transactions (it would ping #transactions); #game-scores only", !/insert into public\.transactions/.test(three.slice(three.indexOf("create or replace function public._limit_forfeit_check"), three.indexOf("create or replace function public._limit_forfeit_recheck")))
  && !/insert into public\.transactions/.test(three.slice(three.indexOf("create or replace function public.decide_forfeit_appeal"), three.indexOf("alter policy ar_read"))));
A("a commissioner's Undo forfeit excuses the named players (undo_forfeit and unforfeit_game)", /perform public\._limit_forfeit_excuse\(p_game, g\.forfeit_team_id, ''Automatic forfeit undone by a commissioner''\);/.test(three) && /perform public\._limit_forfeit_excuse\(p_game, v_g\.forfeit_team_id, ''Automatic forfeit undone by a commissioner''\);/.test(three));
A("a game already a forfeit is never written; the office hears if the other club went over", /if g\.forfeit_team_id is not null then\s+if exists \(select 1 from unnest\(v_teams\) t where t <> g\.forfeit_team_id\)/.test(three));
A("a limit week is serialized (advisory lock) and a rewritten box score rechecks", /pg_advisory_xact_lock\(hashtext\('limitweek'\)/.test(three) && /create trigger trg_limit_forfeit_stats_ins after insert on public\.game_stats/.test(three) && /create trigger trg_limit_forfeit_stats_del after delete on public\.game_stats/.test(three));
A("forfeit_game does not overwrite a forfeit unless a commissioner calls it", /if v_g\.forfeit_team_id is not null and not public\.is_commissioner\(\) then/.test(three));
A("an appeal's identity is fixed, one per game (unique index), decided under a lock, moot when the forfeit is gone", /are fixed once it is filed/.test(three) && /create unique index if not exists action_requests_one_forfeit_appeal/.test(three) && /where id = p_request for update;/.test(three) && /'limit_forfeit_appeal_moot'/.test(three));
A("the club's seats can read their appeal (policy and can_see_request), and the site shows it to them", /\(\(type = 'forfeit_appeal'\) and is_gm_of\(team_id\)\)\);/.test(three) && /a\.type==="forfeit_appeal" && myClubId && a\.team_id===myClubId/.test(live));
A("a no-op exemption is refused", /there is no exemption to lift/.test(three));
A("the night's week reference is never an exempt game", /var isRef = function\(x\)\{ return !x\.limitsExempt && CG\.limitWeekOf\(x\) === x\.week; \};/.test(hub) && /if \(g\.limitsExempt && stage === "regular"\) return;/.test(hub));
/* v4.47 (commissioner, 2026-11-06, "only count box scores as games played"): this pinned played plus filed sheets */
A("Dress the week starts from games played alone", /return r\.verdict === "played";/.test(hub) && !/r\.verdict === "filed"/.test(hub));
A("no screen says a filed sheet counts or that dressing is where the limit is enforced", !/games already played or filed \(Rule "\+\(game\.stage==="playoff"\?"8\.3":"5\.2"\)\+"\)\. Drop him/.test(hub) && !/The limit itself is enforced when a lineup is dressed/.test(hub) && !/is refused when it is dressed/.test(hub) && !/gets those games back in his week/.test(hub) && !/The count includes lineups you have already filed/.test(hub));

A("placement of a late sign-up stops at the movement deadline on the sign-up path too", /and not public\.moves_locked\(v_season\.id\)   -- v3\.93: placement closes at the movement deadline \(Rule 2\.4\)/.test(R("sql/2026-10-12-placement-closes-at-deadline-v393.sql")));

console.log("— the rulebook and changelog");
global.CG = {}; vm.runInThisContext(R("src/live/part3_content.js"));
const rb = CG.CONTENT.rulebook;
const sec = (id) => { for (const ch of rb.chapters) for (const s of ch.sections) if (s.id === id) return s; };
const r52 = sec("5.2").paragraphs[1];
const binding = rb.chapters.flatMap((ch) => ch.sections.flatMap((s) => s.paragraphs)).join("\n");
/* v5.77 (commissioner 2026-12-17, "Delete them"): the weekly count of games played gave way to "There is no weekly limit" (Rule 5.2); games played, never filed lineups, still count toward the series cap (Rule 8.3) */
A("Rule 5.2: no weekly limit; games played, from the box scores, still count toward the series cap, and filed lineups do not", r52 === "There is no weekly limit on the games a player, rostered or in the training camp pool, may play (Rule S2.7)." && !/A player's games in a game-week are the games they have played/.test(binding) && /A player's games in a series are the games they have played, read from the box scores: a game counts once its box score is on file with the player in it, and a lineup filed for a game still to be played does not count\./.test(sec("8.3").paragraphs[2]), r52);
/* v5.77 (commissioner 2026-12-17, "Delete them"): the automatic forfeit for a player over the weekly cap has no Season 2 counterpart (there is no weekly limit), so its text is gone from the binding book */
A("...the automatic forfeit for going over a weekly cap is gone from the binding book", !/forfeits the game in which the player went beyond it/.test(binding) && !/the league's tools rule it a forfeit loss for the club automatically/.test(binding));
/* v5.77 (commissioner 2026-12-17, "Delete them"): the both-clubs ruling, the one forfeit appeal and its October 12, 2026 start went with the weekly limit; none is left in the binding book */
A("...and so are the both-clubs ruling, the forfeit appeal and its start date", !/no forfeit is ruled automatically and a commissioner rules on the game/.test(binding) && !/may appeal once, through its Owner, General Manager or Assistant General Manager/.test(binding) && !/forfeit appeal/.test(binding) && !/from October 12, 2026/.test(binding)); /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
/* v5.77 (commissioner 2026-12-17, "Delete them"): 10.1's "does not count toward the player's week (Rule 5.2)" now reads "does not count (Rules 8.3 and 9.1)" */
A("Rules 10.1 and 5.3 no longer say a filed sheet counts", /a lineup filed for a game not yet played does not count \(Rules 8\.3 and 9\.1\)/.test(sec("10.1").paragraphs[0]) && !/does not count toward the player's week \(Rule 5\.2\)/.test(sec("10.1").paragraphs[0]) && !/returns the game to every player on it/.test(sec("5.3").paragraphs[0]));
/* v5.77 (commissioner 2026-12-17, "Delete them"): the office's ruling of a moved game to its original week or to no week, for weekly game limits, is gone; a moved game counts toward the week in which it is played */
A("Rule 3.3: a moved game counts toward the week in which it is played, with no week ruling for weekly game limits", /A game moved into another game-week counts toward the week in which it is played, for every weekly count\. A game moved into another week is played in addition to that week's schedule/.test(sec("3.3").paragraphs[0]) && !/or toward no week, for players' weekly game limits/.test(sec("3.3").paragraphs[0])); /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
const cl = rb.changelog.find((c) => c.version === "3.93");
A("changelog 3.93 says what changed", !!cl && /count only games played/.test(cl.summary) && cl.items.some((i) => /Islanders at Stars/.test(i)));
const added = [JSON.stringify(cl), r52, two.slice(two.indexOf("create or replace function public._limit_forfeit_check"))].join(" ");
A("no em dash in what v3.93 wrote (the anchors it replaced aside)", !/—/.test(added.replace(/% has already played or been dressed in % games this % — the limit is/g, "")));

console.log(fail ? "\n" + fail + " of " + n + " FAILED" : "\nall " + n + " passed");
process.exit(fail ? 1 : 0);
