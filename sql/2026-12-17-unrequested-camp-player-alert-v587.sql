-- v5.87 (2026-12-17): a box score that records a Season 2 training camp pool player for a club without that club's request
-- for that game, accepted by the player, or records a pool player in any playoff game, raises a finding of its own in the
-- staff notifications channel, naming the club, the game, the player and why. So does a regular season box score in which
-- a club played a training camp player while one of its own rostered players who had said yes for that game did not play,
-- naming the club, the game, the camp players and the rostered players left out. One finding per game and player (per game
-- and club for the second), however often the game is filed again. And the 15-minute relink credits a box score line
-- to its member at whatever position the member played it, in every season: it holds no line to a position group, and
-- Rule 6.3 loses its position group sentence with it (question 7 of the position rulings of 2026-12-17).
--
-- Commissioner, 2026-12-17 (relayed by the main session to the session that built the v5.72 training camp alerts): "also
-- can you send a notification to the staff notifications channel if a TC was recorded in a box score without being
-- requested and accepted, and scheduled for the game?" Then: "including any from last night" (Opening Night, the twelve
-- Season 2 games of Wednesday 2026-12-16).
-- Then two rulings, relayed the same day by the main session: "A team MUST play a roster player over a training camp player
-- regardless of position as long as they are available." And: "remember, there is no position lock, so any player can play
-- any position at the end of the day, so even if both team goalies do no have availability to play, someone else on the
-- roster can still play goalie. The rule is only that if you do not play the game in your position group, the game will not
-- count as a playoff eligibility game, however the game would still count towards your stats." So a club may use a pool
-- player only when fewer than six (6) of its own players are available for the game, counting every position, and nothing
-- here ever calls a pool player needed for a position or a position group short. The Staff Desk reads the two words the
-- same way: a rostered player is one the club held at puck drop other than in a training camp squad (squad 'tc'), and
-- available is a yes for that game, read as src/s2/js/pages/lineups.js reads it (S2.lineups.avGame).
--
-- What was there.
--   public.review_game_records(p_game) checks every regular season box score. It runs when a game goes final (trigger
--   trg_weekly_cap_violations, public.check_weekly_cap_violations) and again whenever lines are written to a final game
--   later (review_records_on_stats_write_trg, AFTER INSERT on game_stats: a merged restart, a re-import, a Stats manager
--   repair). Its findings are collected into one notice per game (commissioner, 2026-09-24: "Send out 1 message per alert
--   and send them all in one notice instead of spamming"), posted through public.notify_staff_ch to the staff
--   notifications channel with a staff ping and to the Officials' desk as a bell, each logged once per game in admin_audit.
--   A linked line for a player on no roster of the club at the time, and not its guest for the game (v4.59: the club's
--   request for that game, accepted), raised "**On no squad.** ... (Rule 4.2)": the wrong words for a Season 2 pool
--   player, and silent about the request.
--   But an unrequested pool player's line almost never arrives linked. The importer (netlify/functions/ingest-stats.js,
--   clubCheck, v5.07) unlinks a line whose member has no stint on the club and is on none of the club's lineups for the
--   game, and set_game_lineup refuses a pool player without an accepted request (hint not_a_guest), so the line lands with
--   no member and the review said only "**Not linked to a member.** CODE has 1 box score line the league could not match
--   to anyone: <name>." The 15-minute relink (public._relink_member_lines) never links such a line either: it asks for the
--   same club evidence. And playoff box scores were not put through the review at all (Rule 4.2), though no pool player
--   may play in the playoffs (Rule S2.7; the request door refuses a playoff game).
--   Nothing checked a box score for a club that played a pool player over one of its own players who had said yes. The
--   database's reading of an availability answer is public.available_for_game. v3.65's read only a per-game yes on any
--   night of the week, and nothing called it after v3.80 withdrew the Season 1 roster-first rule
--   (sql/2026-10-02-camp-players-dress-freely-v380.sql), until v5.85, applied first (2026-12-17 22:19 UTC), rewrote it to
--   read an answer as the site does and gave it a caller (item 6). public.availability_unanswered (v5.56) inlines the
--   same reading for the weekly reminder.
--   And the relink (public._relink_member_lines, every 15 minutes and when a member's EA identity changes) credits an
--   unlinked line to the one member it names only when that member played for the club at the time
--   (public._club_evidence) and the line is in the position group of that stint, or of the place the club's lineup gave
--   the member, in every season (v4.08; one definition with Rule 6.3 since v4.14c); Season 1's training camp squad ('tc')
--   was the only exception. Season 2 has no position lock (Rule 2.1), so a line a member played outside their group (a
--   skater who took a turn in goal, say) was never credited automatically and waited for the league office, while the
--   importer, whose matcher has no position test, credits the same line at once when it already knows the member's EA
--   identity. Found in a read-only sweep on 2026-12-17, against the ruling's "the game would still count towards your
--   stats".
--
-- What changes:
--   1. public._line_member(p_season, p_ea_player_id, p_skater_name) (new): THE rule for which member a box score line
--      names, lifted out of public._relink_member_lines (v4.08, "exactly one member matches this line's persona or name")
--      so the relink and this check read a line one way. The one member whose EA persona id matches the line's, or whose
--      EA ID, platform gamertag or gamertag, or whose sign-up for the season's EA ID or platform gamertag, is the line's
--      name (case ignored); null when no member or more than one does.
--   2. public._relink_member_lines asks it in place of its own count. The same lines link, except one the old count got
--      wrong: a line whose one matching member is somebody else. The old test asked only that exactly one member matched,
--      then credited the member being relinked, whom the loop found by a trimmed name the count did not trim.
--      It also holds no line to a position group any more. Until this version a line had to be in the position group of
--      the member's stint, or of the place the club's lineup gave the member (v4.08; Season 1's training camp squad the
--      only exception); that test goes, with the two variables it set and the place and squad it read, so a line at any
--      position is credited like any other, a skater's turn in goal included, and a link's audit row says so. The
--      commissioner, 2026-12-17, approving question 7 of the list of the position rulings of that day ("Approve all
--      (a)"): "Delete that sentence in the book and the rule in the database together, so the line is credited like any
--      other." So Rule 6.3 paragraph 2 loses its position group sentence in this version too, and the relink reads no
--      position lock (question 1 of that list retires the lock). The club evidence, still asked once, the one-member
--      test, one credit per game and the Rule 6.3 withdrawals are unchanged.
--   3. public._market_camp_player(p_game, p_profile) (new): THE test of a training camp pool player at a game, which both
--      checks below read: the game is in a market season (public.market_on), the member was on no club when the game was
--      played (public._tenures_at_game, the one definition of "on a club at the time of a game"), and passes market_pool's
--      other tests as they stand when the box score is checked (a sign-up for the season that is not declined, not banned,
--      not on open waivers; the shortcut below on _market_camp_player's sign-up, ban and open waiver).
--   4. public._market_camp_box(p_game, p_team, p_profile) (new): THE test, for one member's lines for one club in one game,
--      of a training camp pool player who should not have played: a pool player by public._market_camp_player (a member on
--      another club at the time keeps "On no squad", which names that club). One row (why, line) or none:
--        regular season: no row when the club's request for this game was accepted (the guest, v4.59); otherwise why is
--        one of the commissioner's three cases:
--          no_request    the club made no request for the player for this game, and the player accepted none of the
--                        club's requests for another game;
--          not_accepted  the club asked for this game and its latest request is anything but accepted (declined by the
--                        player, withdrawn by the club, closed by the league with its note, not answered before the night's
--                        lineups locked, or still waiting for an answer);
--          other_game    the club asked nothing for this game, but the player accepted its request for another game (the
--                        nearest one is named);
--        a playoff game: why is playoffs, whatever was asked (Rule S2.7).
--      line is the finding: "**Training camp player without an accepted request.** <player> played for the <club> <vs or at
--      OPP on Day, Mon D, H:MM PM ET>. <why, in words> (Rule S2.5) <the Staff Desk link to that club's Availability page on
--      that game's night>", or for a playoff game "**Training camp player in a playoff game.** ... No pool player plays in
--      the playoffs. (Rule S2.7) <link>". The game words are the request doors' own (public._market_pool_game_words).
--   5. public._market_camp_findings(p_game) (new): every such finding in one box score, each member's lines for each club
--      once: the member of a linked line, or of an unlinked one by public._line_member (a line whose personal credit the
--      league office withdrew, Rule 6.3, is left alone, as the relink leaves it). The review reads it, and so do the
--      rehearsal's Opening Night step and the one-time check after the apply (the notes at the end of this header).
--   6. public.available_for_game(p_profile, p_game) (v5.85's, called as it stands; nothing is defined here): THE database
--      reading of "this member said yes for this game", the site's own (S2.lineups.avGame): the member's row for the
--      game's week (w<week>, pre<week>, po<week>), the night by the game's Eastern day among the league's game days of
--      that week and stage, voided games included (n1, n2, ...), that night's answer for this game where the night holds
--      per-game answers, and only where it holds none, the night's own answer. This record was built to replace v3.65's
--      reading with that one, behind a check that nothing called it. v5.85 (migration v585_tc_request_asked_count, record
--      sql/2026-12-17-tc-request-asked-count-v585.sql, pushed after this version) applied the same reading first and gave
--      the function a caller, the trigger function public.market_pool_request_asked (trigger market_pool_requests_asked
--      on public.market_pool_requests). So at the Staff Desk session's request this record keeps the one definition and
--      defines nothing. The two read an answer alike: in meaning they differed only in a closing "limit 1", which
--      availability's unique key on season, member and week makes moot (their text differs in layout too). The record
--      refuses to apply over any other body of it (md5 of prosrc) or header, so roster first starts on the reading the
--      rehearsal tested.
--   7. public._market_camp_left_out(p_game, p_team) (new): the club's own players who should have played before any pool
--      player: held at puck drop other than in a training camp squad (the stint public._tenures_at_game gives that held
--      puck drop, as the Staff Desk reads it), a yes for the game (public.available_for_game),
--      neither banned nor suspended from play at puck drop (public.suspension_was_running_at, new: a suspension as it
--      stood then, so one served, lifted or shortened since still counts), and no line in the box
--      score (linked, or unlinked and read as theirs by public._line_member). public._market_camp_over_roster(p_game)
--      (new): per club in a regular season game of a market season, the camp players who played for it (pool players,
--      requested or not, and members it held only in a training camp squad) and those left out; one row when both hold
--      someone: "**Training camp player over an available roster player.** <camp players> played for the <club> <game>
--      while <players>, on the club's roster and marked available for this game, did not play. A club must play its
--      available rostered players, at any position, before any training camp pool player. (Rule S2.5) <link>", with one
--      more sentence before the link where the club's box score holds a line no member is read as: it may be one of the
--      players named, so the finding says so instead of accusing them outright.
--   8. public.review_game_records: a training camp pass first, for regular season and playoff games alike (a NULL stage
--      reads as the regular season, coalesce(stage, 'regular'), as the house reads it everywhere). Each finding not
--      already logged for the game and member joins the game's one notice and is logged as unrostered_player, the action
--      "On no squad" logs, with two more keys, camp (the why) and profile (the member), so a re-filing or re-import never
--      posts it again and the Officials' desk counts it. "Already logged" reads a row's profile key where it has one, so a
--      member's new Discord name (discord-sync renames members every two minutes) never posts it twice, and the player
--      name where it has none (an older "On no squad" row, an office ruling unrostered_cleared, keyed on the gamertag since
--      v3.19). A member the pass reported is not raised as "On no squad" too, and the lines it explains leave the "Not
--      linked to a member" count. Then the roster-first findings (public._market_camp_over_roster), each not already
--      logged for the game and club joining the notice and logged as camp_over_roster with the club, the camp players and
--      the players left out. Every other check still reads regular season games only. The pass is guarded: an error in it
--      becomes a finding saying the check could not run, posted once per game and error (logged as camp_check_failed), and
--      the game's other findings still go out.
--   9. public.check_weekly_cap_violations runs the review when a playoff game goes final as well.
--   Apart from the three rule edits (Rules 6.3, S2.5 and 4.2: the rulebook text paragraph below), nothing changes on the
--   site: the Staff Desk's League office row counts every recorded action (s2_desk 'audit'), the two new ones included,
--   and src/s2/js/model.js FINDING labels a per-finding count no live read supplies.
--   Every change to an existing function is a text patch on its live definition: each anchor exactly once, and the patched
--   body with its changes put back equals the old body byte for byte (the v4.59 helper). CREATE OR REPLACE keeps grants.
--
-- Not here, on purpose: a penalty. The finding asks staff to look; the rulebook's consequences for a player who should not
-- have played stand as written (Rules 4.2, 5.2 and 5.3). The roster-first ruling named none, so none is written: Rule S2.5
-- states the duty (the lineups change of the same day), the commissioner's approval of 2026-12-17 (question 2 of the list
-- below) makes a breach a matter for the league office under Chapter 7 and not an ineligible lineup, and Rule 5.2's
-- forfeit for an ineligible player is not stretched to cover it.
--
-- The rulebook text. The Staff Desk session asked, 2026-12-17, that it go to the rulebook session, which owns the text of
-- both rulings of that day and keeps the list of rulebook edits the commissioner approved that day (the position rulings
-- of 2026-12-17, "Approve all (a)"). That session handed the sentences that describe this record back the same evening,
-- "because your database change is what makes them true", so this version edits three rules: Rule 6.3 (item 2 above:
-- the commissioner approved deleting its position group sentence together with the relink's group test, question 7, so
-- the book and the database change at once); Rule S2.5 (staff are notified of a pool player a box score records without
-- the club's accepted request for that game or in a playoff game, and of one who played while an eligible rostered player
-- who said Available did not); and Rule 4.2 paragraph 3 (a playoff box score is checked for training camp pool players).
-- The site carries the new text only after this migration is applied, so the book never promises a notice before the
-- database sends it.
--
-- Why "did not play" can be read from the box score: every writer files a game's box score in one statement (the
-- importer's one POST of both clubs' lines, for an EA match, a merged restart and a hand filing alike, and the data-fix
-- records' one INSERT), and review_records_on_stats_write_trg runs once per statement over its transition table, so the
-- review reads a whole box score, as v3.09 (sql/2026-09-24-one-notice-per-game.sql) already counts on for its one notice.
-- The box score is the record of who played (Rule 5.3), so a player EA left out of it reads as not playing.
--
-- shortcut: a line linked later by an UPDATE (a Statistics desk link, the relink) is not reviewed again, so a pool player
-- whose name public._line_member could not resolve at the time is reported only as "Not linked to a member"; revisit if a
-- linked-later camp line is ever missed (the review would need an AFTER UPDATE OF profile_id trigger on game_stats).
-- shortcut: the 15-minute relink sweep (cron relink-unlinked-lines, public._relink_all_unlinked) runs as no trusted
-- writer, so when a line it credits would stamp an EA persona on a member who has none, guard_profile_role (v5.07)
-- refuses the stamp and the whole run rolls back, every run, until that line is handled. That was so before this
-- version for lines in the member's position group; crediting at any position (item 2) lets more lines reach it. The
-- rehearsal's R block refuses to pass while such a line exists; revisit with the follow-up that gives the relink's one
-- stamp a scoped trusted door (saving and restoring app.role_grant: decide_ea_id_change holds that door open around
-- the relink, found in review, 2026-12-17).
-- shortcut: _market_camp_player reads a member's sign-up, ban and open waiver as they stand when the box score is checked,
-- not as they stood that night (only the club is read at game time, public._tenures_at_game), and restates those three
-- tests of market_pool's instead of sharing one helper with it; revisit when market_pool's pool test changes
-- (tools/unrequested-camp-player-v587.test.cjs pins the copy) or if a re-review ever names a player who was on waivers
-- or not yet signed up that night.
-- shortcut: the roster-first test reads who is missing from the box score at each statement that writes lines, so a writer
-- that filed a box score one line per statement (public.stats_game_row's insert path, which no desk calls today: the
-- Season 2 Game desk edits existing lines only) would be read before its last line; revisit if a desk ever adds lines one
-- at a time to a final game.
-- shortcut: _market_camp_left_out reads each player's availability answer as it stands when the box score is checked, not
-- as it stood at the night's lineup lock (the grid keeps no history of answers, and a late answer is only marked late);
-- revisit if a roster-first finding is ever disputed on those grounds. public.availability_unanswered (v5.56) still
-- inlines the same reading instead of calling public.available_for_game; revisit when it is next changed.
-- shortcut: _market_camp_left_out reads a member's ban as it stands when the box score is checked, not as it stood at the
-- game (profiles.banned keeps no history); revisit if a roster-first finding ever names a member banned that night, or
-- misses one banned since.
-- shortcut: roster first reads no weekly game limit, since Season 2 sets none (Rule S2.7: cap_skater, cap_goalie and
-- cap_camp are null since v4.58); revisit if a market season ever sets one (public.weekly_cap, as review_game_records's
-- Over the game limit reads it).
-- shortcut: _market_camp_player reads the club through public._tenures_at_game's window, which counts a stint begun up to
-- three hours after puck drop (the window that excuses a line; a lineup also takes changes until ten minutes after puck
-- drop, Rule 5.3), so a pool player placed on a club within three hours after puck drop reads as on a club for that game
-- and an unrequested appearance before the placement is not reported; revisit if a mid-night assignment or claim ever
-- hides one.
-- shortcut: the staff notifications channel copy of a game's notice is cut at 1900 characters (public.notify_staff_ch
-- posts left(body, 1900) and nothing splits it), and each finding here runs about 300 to 600 characters with its desk
-- link, so a game with more than about three findings loses the last of them in the channel (the staff bells on the site
-- keep the whole notice; found in review, 2026-12-17); revisit when a game's notice passes 1900 characters, best in
-- notify_staff_ch itself, by splitting a long post at line boundaries, which every staff post would gain.
--
-- Opening Night (the commissioner's "including any from last night", and of the rulings: run the roster-first check there
-- too): the rehearsal's step B runs the patched review over the twelve games. After the apply, a read-only check runs
-- public._market_camp_findings and public._market_camp_over_roster over every Season 2 game that went final before the
-- apply (Opening Night and any other), naming each hit by club, game and player (and the players left out) and saying
-- whether it is already logged. The hits are listed to the commissioner before anything is posted; a hit not yet logged
-- is then posted by running public.review_game_records(game) on its game, which posts only what it has not logged before.
-- The notes below record the result, with no member named.
-- The rehearsal's step R also runs the patched relink sweep once over the season's unlinked lines, so what its first run
-- after the apply credits (and how many of those lines the old position test refused) is known before the apply.
-- Rehearsal: sql/2026-12-17-unrequested-camp-player-alert-v587.rehearsal.sql, results below.
-- Numbering: built and rehearsed as v5.83, renumbered to v5.87 before the apply. Another session shipped v5.83 (the
-- waiver turn notice fixes) on origin at 7:02 PM ET, 2026-12-17, and 5.84, 5.85 and 5.86 are held by other sessions'
-- applied migrations. The renumber changed version strings only: the apply call with v5.87 and v587 read back as v5.83
-- and v583 is byte for byte the text the rehearsal ran, and the rehearsal call differs from the one that ran only in
-- the seven body md5 pins those strings change. The rehearsal transcript below keeps the v5.83 it printed.
-- It ships as v5.90: other sessions shipped v5.88 (the Awards desk, 00:18 UTC, 2026-12-18) and then v5.89 (Team HQ's
-- Game nights tab) on origin first, and a changelog entry must be newer than the one at the head (the house release tool
-- refuses any other), so the site, the changelog, the test (tools/unrequested-camp-player-v590.test.cjs) and the commit
-- say v5.90, while the migration, its function comments, this file and the rehearsal keep v5.87, as applied.
--
-- Rehearsal, 2026-12-18 00:04 UTC (7:04 PM ET, 2026-12-17), one execute_sql call on production: a guard first (the md5
-- of the text between two marker lines in current_query() had to equal the reviewed call file's, so a call that arrived
-- changed ran nothing), then the call file, then a closing raise. It ended in the probe's uncaught raise, so everything
-- rolled back, the posts pg_net had queued with it. An earlier run that evening stopped while PL/pgSQL compiled the
-- probe block (syntax error at end of input: a CASE at the top level of an IF condition, which ends at its first THEN);
-- nothing in it ran, and a read back showed none of the seven functions, the three bodies unpatched and no camp row.
-- That CASE is parenthesized.
--
-- Masking: names are masked as <player N> and the game as <game>. In this transcript every Discord pill reads <player
-- 3>pill: the mask writes a pill as @pill before it masks names, and the third probe player's name, as the probe read
-- it, is the single character @, so the @ of every pill was masked too. Masking too much names nobody. The list items
-- of each notice are shown as [item].
--
-- REHEARSAL OK: B Opening Night: 108 linked and 0 unlinked lines, 0 training camp finding(s), 0 of them new, 6
-- roster-first finding(s) (BOS at CHI on Wed, Dec 16, 9:35 PM ET: 1 camp player(s) over 3 left out; BOS vs COL on Wed,
-- Dec 16, 10:10 PM ET: 1 camp player(s) over 3 left out; FLA at STL on Wed, Dec 16, 9:35 PM ET: 2 camp player(s) over 3
-- left out; FLA vs CHI on Wed, Dec 16, 10:10 PM ET: 2 camp player(s) over 3 left out; FLA vs NYI on Wed, Dec 16, 9:00
-- PM ET: 1 camp player(s) over 2 left out; STL vs FLA on Wed, Dec 16, 9:35 PM ET: 1 camp player(s) over 8 left out), 6
-- of them new, the review of the 12 games wrote 6 audit row(s), 6 of them training camp rows, and queued 5 notice(s)
-- (FLA v NYI 9:00 PM: **Training camp player over an available roster player.**; CHI v BOS 9:35 PM: **Training camp
-- player over an available roster player.**; STL v FLA 9:35 PM: **Training camp player over an available roster
-- player.**, **Training camp player over an available roster player.**; BOS v COL 10:10 PM: **Training camp player over
-- an available roster player.**; FLA v CHI 10:10 PM: **Training camp player over an available roster player.**); R 0
-- unlinked line(s) in the season, 0 credited by the sweep, 0 of the credited lines outside the member's position group
-- (refused before v5.83); 0 of the unlinked lines were read as a member with no EA persona, and this session is not a
-- trusted writer; T1 (A left 6 out) <player 3>pill :clipboard: **2 things to check on SEA v STL** (Dec 16, 10:10 PM)
-- [item] **Training camp player without an accepted request.** <player 3>pill played for the <player 3>pill vs STL on
-- Wed, Dec 16, 10:10 PM ET. The club made no request for the player for this game. (Rule S2.5)
-- https://chelgamingleague.com/#/desk?tab=availability&club=SEA&g=<game> [item] **Training camp player over an
-- available roster player.** <player 3>pill played for the <player 3>pill vs STL on Wed, Dec 16, 10:10 PM ET while
-- <player 3>pill, <player 3>pill, <player 3>pill, <player 3>pill, <player 3>pill and <player 3>pill, on the club's
-- roster and marked available for this game, did not play. A club must play its available rostered players, at any
-- position, before any training camp pool player. (Rule S2.5)
-- https://chelgamingleague.com/#/desk?tab=availability&club=SEA&g=<game>; T2 0 notices, 1 audit row; T3 [item]
-- **Training camp player without an accepted request.** <player 3>pill played for the <player 3>pill vs STL on Wed, Dec
-- 16, 10:10 PM ET. The club asked for this game, but the request was declined by the player. (Rule S2.5)
-- https://chelgamingleague.com/#/desk?tab=availability&club=SEA&g=<game>; T4 [item] **Training camp player without an
-- accepted request.** <player 3> played for the <player 3>pill vs STL on Wed, Dec 16, 10:10 PM ET. The player accepted
-- the club's request for a different game, at CHI on Thu, Dec 17, 9:00 PM ET, not this one. (Rule S2.5)
-- https://chelgamingleague.com/#/desk?tab=availability&club=SEA&g=<game>; T5 0 notices, no finding; T6 [item] **On no
-- squad.** <player 3>pill played for SEA and was on neither its active roster nor its training camp when the game was
-- played. At the time the player was on COL. (Rule 4.2); T7 no finding in a Season 1 game; T8 [item] **Training camp
-- player without an accepted request.** <player 3>pill played for the <player 3>pill vs STL on Wed, Dec 16, 10:10 PM
-- ET. The club made no request for the player for this game. (Rule S2.5)
-- https://chelgamingleague.com/#/desk?tab=availability&club=SEA&g=<game>; T9 [item] **Not linked to a member.** SEA has
-- 1 box score line the league could not match to anyone: zzv583probe079846a374. Usually a missing or mistyped EA ID,
-- which Statistics can link from its desk; if it is not, somebody was in the lobby who should not have been. (Rule
-- 4.2); T13 (6 left out, on record) [item] **Training camp player over an available roster player.** <player 3>pill
-- played for the <player 3>pill at SEA on Wed, Dec 16, 10:10 PM ET while <player 3>pill, <player 3>pill, <player
-- 3>pill, <player 3>pill, <player 3>pill and <player 3>pill, on the club's roster and marked available for this game,
-- did not play. A club must play its available rostered players, at any position, before any training camp pool player.
-- (Rule S2.5) https://chelgamingleague.com/#/desk?tab=availability&club=STL&g=<game>; T14 0 notices, 1 roster-first
-- row, then the unmatched-line sentence for B; T15 nobody left out, nothing found, 0 notices; T10 [item] **Training
-- camp player in a playoff game.** <player 3>pill played for the <player 3>pill at SEA on Wed, Dec 16, 10:10 PM ET. No
-- pool player plays in the playoffs. (Rule S2.7) https://chelgamingleague.com/#/desk?tab=availability&club=STL&g=<game>
-- [item] **Training camp player in a playoff game.** <player 3>pill played for the <player 3>pill vs STL on Wed, Dec
-- 16, 10:10 PM ET. No pool player plays in the playoffs. (Rule S2.7)
-- https://chelgamingleague.com/#/desk?tab=availability&club=SEA&g=<game>, then 6 playoffs findings in the game (the six
-- probe players and 0 guest(s) of its own), no roster first; T11 108 Opening Night lines read alike, 0 linked line(s)
-- whose name points to another single member; T12 an unlinked rostered line relinked (1 line(s) linked); T16 a rostered
-- player's line moved into goal credited (1 line(s) linked, on try 1 of 3); T17 a suspension read as it stood at puck
-- drop (served since, lifted before and after, issued after, a warning, shortened after the game, changed before it)
-- Nothing stuck: read on production after the apply, no probe line (game_stats), no rehearsal audit row, no self request
-- and no training camp or roster-first audit row on any night (admin_audit, market_pool_requests: 0 rows each).
-- Applied as migration v587_unrequested_camp_player (2026-12-18 00:18:05 UTC, 7:18 PM ET on 2026-12-17; the body below,
-- its self-checks passing inside it). Read back right after, in one read-only call: the md5 of each of the seven new
-- bodies equal to the reviewed file's.
-- Grant audit (tools/sql/grant-audit.sql, run whole on production right after the apply): zero rows for this version's
-- functions. It returned four rows in all, each a column another session's applied but unpushed migration added and its
-- own audit edit covers: market_pool_requests.asked_available and asked_eligible (v5.85) and award_picks.picked_by and
-- picked_at (the Awards desk, v5.88, whose audit edit reached origin at 00:18 UTC).
-- Opening Night check (after the apply): 0 training camp finding(s) and 6 roster-first finding(s), in 5 of the 12 games
-- (read-only, every final game of the season, all 12 on Opening Night: 108 box score lines, none unlinked; each of the 11
-- appearances for a club by a player not on its roster was under that club's accepted request for that game; none of
-- the six was logged before). The same six as the rehearsal's step B. The read named each by club, game, player and the
-- players left out, and those names went to the commissioner in chat, not into this file.
-- Backfill: the post (public.review_game_records on the five games, in one guarded call that posts nothing unless the
-- review writes exactly the six roster-first rows and queues exactly five staff notices, none at the 1900-character cap)
-- was first stopped by the session's auto mode before it ran, as an outward action, so nothing was posted or logged then.
-- Posted at 01:17 UTC on 2026-12-18 (8:17 PM ET on 2026-12-17) on the commissioner's go-ahead in chat ("Yes, post
-- them"). Before it ran the review, the guard also required the findings to be exactly the six listed (by game, club,
-- and the number of training camp players and of players left out) and no training camp finding in those games, and it
-- read a missing stage as the regular season, as the house does. The review logged the six roster-first rows and nothing
-- else, and queued five notices to the staff notifications channel (587 to 1279 characters, one per game, the 9:35 PM
-- STL v FLA game holding both clubs' findings); Discord accepted each (204, the door does not ask for the message back).
-- The league office's site notifications went out with them, through public.notify_department.

-- 0. preconditions
do $pre$
begin
  if to_regprocedure('public.review_game_records(uuid)') is null or to_regprocedure('public.check_weekly_cap_violations()') is null
     or to_regprocedure('public._relink_member_lines(uuid,text)') is null or to_regprocedure('public._tenures_at_game(uuid,uuid)') is null
     or to_regprocedure('public._market_pool_game_words(uuid,uuid)') is null or to_regprocedure('public.market_on(uuid)') is null
     or to_regclass('public.market_pool_requests') is null or to_regclass('public.market_waivers') is null
     or to_regclass('public.stat_credit_withdrawals') is null
     or to_regprocedure('public.available_for_game(uuid,uuid)') is null or to_regclass('public.availability') is null
     or to_regclass('public.roster_tenures') is null or to_regclass('public.suspensions') is null
     or to_regprocedure('public.suspension_running_at(public.suspensions,timestamp with time zone)') is null
     or to_regprocedure('public._club_evidence(uuid,uuid,uuid)') is null then
    raise exception 'v5.87 camp box: a function or table this record reads is missing';
  end if;
  if to_regprocedure('public._line_member(uuid,text,text)') is not null
     or to_regprocedure('public._market_camp_player(uuid,uuid)') is not null
     or to_regprocedure('public._market_camp_box(uuid,uuid,uuid)') is not null
     or to_regprocedure('public._market_camp_findings(uuid)') is not null
     or to_regprocedure('public._market_camp_left_out(uuid,uuid)') is not null
     or to_regprocedure('public._market_camp_over_roster(uuid)') is not null
     or to_regprocedure('public.suspension_was_running_at(public.suspensions,timestamp with time zone)') is not null then
    raise exception 'v5.87 camp box: a function this record creates already exists';
  end if;
  /* public.available_for_game is v5.85's reading of an answer (item 6), which roster first calls as it stands: refuse to
     apply over any other body of it (md5 of prosrc, as v5.85's record has it, applied 2026-12-17 22:19 UTC) or any other
     header (a STABLE SECURITY DEFINER sql function returning boolean, with no search path), so the reading the rehearsal
     tested is the one the findings read */
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.available_for_game(uuid,uuid)'::regprocedure) is distinct from '3843e936054ae14081b158c3dc36ed2c' then
    raise exception 'v5.87 camp box: public.available_for_game is not v5.85''s reading of an answer (md5 of its body %); re-read it before applying',
      (select md5(p.prosrc) from pg_proc p where p.oid = 'public.available_for_game(uuid,uuid)'::regprocedure);
  end if;
  perform 1 from pg_proc p
   where p.oid = 'public.available_for_game(uuid,uuid)'::regprocedure and p.prosecdef and p.provolatile = 's'
     and p.proconfig = array['search_path=""'] and p.prorettype = 'boolean'::regtype
     and p.prolang = (select l.oid from pg_language l where l.lanname = 'sql');
  if not found then
    raise exception 'v5.87 camp box: public.available_for_game is not a STABLE SECURITY DEFINER sql function returning boolean with search_path ""';
  end if;
  /* public._market_camp_player restates market_pool's pool test (the header's shortcut on _market_camp_player's sign-up, ban
     and open waiver): refuse to apply over a market_pool that is not the definition it was copied from (md5 of prosrc, as
     v5.60 pinned it on 2026-12-16) */
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.market_pool(uuid)'::regprocedure) is distinct from '652fb26cdb3247148a28eeb29d6581e4' then
    raise exception 'v5.87 camp box: public.market_pool is not the definition _market_camp_player copies its pool test from (re-read it)';
  end if;
  /* _line_member compares a line's persona id with a member's as text */
  if (select format_type(a.atttypid, a.atttypmod) from pg_attribute a
       where a.attrelid = 'public.game_stats'::regclass and a.attname = 'ea_player_id' and not a.attisdropped) is distinct from 'text'
     or (select format_type(a.atttypid, a.atttypmod) from pg_attribute a
          where a.attrelid = 'public.profiles'::regclass and a.attname = 'ea_player_id' and not a.attisdropped) is distinct from 'text' then
    raise exception 'v5.87 camp box: game_stats.ea_player_id or profiles.ea_player_id is not text';
  end if;
  /* found in the final review, 2026-12-17: public.suspension_was_running_at reads the length a suspension had at an
     instant gone by from edit_suspension's audit row 'suspension_changed', so that row must keep the three terms it
     replaced */
  if to_regprocedure('public.edit_suspension(uuid,integer,timestamp with time zone,integer,text)') is null
     or pg_get_functiondef(to_regprocedure('public.edit_suspension(uuid,integer,timestamp with time zone,integer,text)')) !~ $q$'suspension_changed'$q$
     or pg_get_functiondef(to_regprocedure('public.edit_suspension(uuid,integer,timestamp with time zone,integer,text)'))
        !~ $q$'games_total',\s*s\.games_total,\s*'ends_at',\s*s\.ends_at,\s*'until_season',\s*s\.until_season$q$ then
    raise exception 'v5.87 camp box: public.edit_suspension no longer keeps the length it replaced in its suspension_changed audit row';
  end if;
end $pre$;

-- the v4.59 helper: every anchor occurs exactly once; all of a function's replacements land in ONE create; then the patched
-- body, each change put back, must equal the old body byte for byte (nothing else in the function moved). An anchor that
-- misses shows the live body, so the record can be corrected from the one failed run.
create or replace function pg_temp.v587_patch(p_fn text, p_old text[], p_new text[]) returns void
language plpgsql as $f$
declare v_old text := pg_get_functiondef(p_fn::regprocedure); v_new text; v_back text; n int; i int;
begin
  v_new := v_old;
  for i in 1 .. array_length(p_old, 1) loop
    n := (length(v_new) - length(replace(v_new, p_old[i], ''))) / length(p_old[i]);
    if n <> 1 then
      raise exception 'v5.87 camp box: a % anchor matched % times, expected exactly 1: %  LIVE BODY: %', p_fn, n, left(p_old[i], 80), left(v_old, 7000);
    end if;
    v_new := replace(v_new, p_old[i], p_new[i]);
  end loop;
  execute v_new;
  v_back := pg_get_functiondef(p_fn::regprocedure);
  for i in reverse array_length(p_old, 1) .. 1 loop
    n := (length(v_back) - length(replace(v_back, p_new[i], ''))) / length(p_new[i]);
    if n <> 1 then raise exception 'v5.87 camp box: a % change is not in the new body exactly once: %', p_fn, left(p_new[i], 80); end if;
    v_back := replace(v_back, p_new[i], p_old[i]);
  end loop;
  if v_back <> v_old then
    raise exception 'v5.87 camp box: % differs from its old body by more than this record''s changes', p_fn;
  end if;
end $f$;

-- 1. which member a box score line names
create function public._line_member(p_season uuid, p_ea_player_id text, p_skater_name text)
returns uuid
language sql stable security definer set search_path to '' as $f$
  /* v5.87: THE rule for which member a box score line names, lifted out of public._relink_member_lines (v4.08, "exactly
     one member matches this line's persona or name") so the relink and the training camp check of review_game_records
     read a line one way: the one member whose EA persona id is the line's, or whose EA ID, platform gamertag or gamertag,
     or whose sign-up for p_season's EA ID or platform gamertag, is the line's name, case ignored. Null when no member or
     more than one does. */
  select case when count(distinct p.id) = 1 then (array_agg(distinct p.id))[1] end
    from public.profiles p
   where (p_ea_player_id is not null and p.ea_player_id = p_ea_player_id)
      or lower(coalesce(p_skater_name, '')) in (lower(coalesce(p.ea_id, '')), lower(coalesce(p.platform_gamertag, '')), lower(coalesce(p.gamertag, '')))
      or exists (select 1 from public.season_registrations sr where sr.profile_id = p.id and sr.season_id = p_season
                  and lower(coalesce(p_skater_name, '')) in (lower(coalesce(sr.ea_id, '')), lower(coalesce(sr.platform_gamertag, ''))))
$f$;
revoke all on function public._line_member(uuid, text, text) from public, anon, authenticated;

-- 2. the relink asks it, and holds no line to a position group (Rule 6.3; question 7 of the position rulings)
select pg_temp.v587_patch('public._relink_member_lines(uuid,text)',
  array[$a$ n int := 0; v_cands int;
        v_pos text; v_squad text; v_grp text; v_rowgrp text; v_how text;$a$,
        $a$    select count(distinct p.id) into v_cands from public.profiles p
     where (r.ea_player_id is not null and p.ea_player_id = r.ea_player_id)
        or lower(coalesce(r.skater_name, '')) in (lower(coalesce(p.ea_id, '')), lower(coalesce(p.platform_gamertag, '')), lower(coalesce(p.gamertag, '')))
        or exists (select 1 from public.season_registrations sr where sr.profile_id = p.id and sr.season_id = v_season
                    and lower(coalesce(r.skater_name, '')) in (lower(coalesce(sr.ea_id, '')), lower(coalesce(sr.platform_gamertag, ''))));
    continue when v_cands <> 1;$a$,
        $a$       or that club's own lineup for the game naming him; a traded or waived player's line for his former club counts),
       in the position group of that stint, or of the place the lineup gave the member (a camp player fills any position) */
    select e.how, e.pos, e.squad into v_how, v_pos, v_squad from public._club_evidence(p_profile, r.team_id, r.game_id) e limit 1;
    continue when not found;
    v_rowgrp := case when r.is_goalie then 'G' when r.position in ('D', 'LD', 'RD') then 'D' else 'F' end;
    v_grp := case when v_pos = 'G' then 'G' when v_pos in ('D', 'LD', 'RD') then 'D' else 'F' end;
    continue when coalesce(v_squad, '') <> 'tc' and v_grp <> v_rowgrp;$a$,
        $a$'how', 'automatic four-way check (v4.08; club at the time of the game, v4.14)'$a$],
  array[$b$ n int := 0;$b$,
        $b$    /* v5.87: and that member is the one being relinked (public._line_member, the one reading of a line's member, shared
       with the training camp check of review_game_records; the old count credited p_profile whenever exactly one member
       matched, even when that member was somebody else) */
    continue when public._line_member(v_season, r.ea_player_id, r.skater_name) is distinct from p_profile;$b$,
        $b$       or that club's own lineup for the game naming them; a traded or waived player's line for their former club counts).
       v5.87: at whatever position the line was played. Until v5.87 the line also had to be in the position group of that
       stint, or of the place the lineup gave the member (a camp player filling any position), so a line played outside
       that group waited for the league office. The commissioner, 2026-12-17, approving question 7 of the position
       rulings of that day: "Delete that sentence in the book and the rule in the database together, so the line is
       credited like any other." And ruling 1 of that day: "there is no position lock, so any player can play any
       position at the end of the day ... the game would still count towards your stats." Rule 6.3 lost the sentence with
       it. */
    perform 1 from public._club_evidence(p_profile, r.team_id, r.game_id) limit 1;
    continue when not found;$b$,
        $b$'how', 'automatic four-way check (v4.08; club at the time of the game, v4.14; at any position, v5.87)'$b$]);

-- 3. a training camp pool player at a game
create function public._market_camp_player(p_game uuid, p_profile uuid)
returns boolean
language sql stable security definer set search_path to '' as $f$
  /* v5.87: THE test of a training camp pool player at a game, which the camp box and the roster-first check both read:
     the game is in a market season (public.market_on), the member was on no club when the game was played
     (public._tenures_at_game, the one definition of "on a club at the time of a game"), and passes market_pool's other
     tests as they stand now (a sign-up for the season that is not declined, not banned, not on open waivers; a shortcut,
     see the record's header). False for a game or member it cannot find. */
  select coalesce((
    select coalesce(public.market_on(g.season_id), false)
       and not exists (select 1 from public._tenures_at_game(p_profile, g.id))
       and exists (select 1 from public.season_registrations r where r.season_id = g.season_id and r.profile_id = p_profile
                    and r.status <> 'declined')
       and not coalesce((select p.banned from public.profiles p where p.id = p_profile), false)
       and not exists (select 1 from public.market_waivers w where w.season_id = g.season_id and w.profile_id = p_profile
                        and w.status = 'open')
      from public.games g where g.id = p_game), false)
$f$;
revoke all on function public._market_camp_player(uuid, uuid) from public, anon, authenticated;

-- 4. the test, for one member's lines for one club in one game
create function public._market_camp_box(p_game uuid, p_team uuid, p_profile uuid)
returns table (why text, line text)
language plpgsql stable security definer set search_path to '' as $f$
/* v5.87 (Rules S2.5 and S2.7; commissioner, 2026-12-17: "also can you send a notification to the staff notifications
   channel if a TC was recorded in a box score without being requested and accepted, and scheduled for the game?"): THE
   test, for one member's lines for one club in one game, of a training camp pool player who should not have played.
   No row when the member was not a pool player at the game (public._market_camp_player: a member on a club at the time
   keeps review_game_records's "On no squad", which names that club). In the regular season, no row either when the club's
   request for this game was accepted: the player was its guest (v4.59, the permission slip review_game_records and
   set_game_lineup read).
   Otherwise one row: why (no_request, not_accepted or other_game, the commissioner's three cases; playoffs in a playoff
   game, where no pool player plays whatever was asked) and line, the finding review_game_records lists in its one notice
   per game. A name it cannot read falls back to the club's code. */
declare g public.games; q public.market_pool_requests; v_other uuid; v_tag text; v_code text; v_club text; v_words text;
        v_head text; v_why text;
begin
  select * into g from public.games x where x.id = p_game;
  if g.id is null or p_team is null or p_profile is null or coalesce(g.stage, 'regular') not in ('regular', 'playoff')
     or not public._market_camp_player(p_game, p_profile) then
    return;
  end if;

  if g.stage = 'playoff' then
    why := 'playoffs';
    v_head := '**Training camp player in a playoff game.** ';
    v_why := 'No pool player plays in the playoffs. (Rule S2.7)';
  elsif exists (select 1 from public.market_pool_requests x where x.game_id = p_game and x.team_id = p_team
                  and x.profile_id = p_profile and x.status = 'accepted') then
    return;
  else
    v_head := '**Training camp player without an accepted request.** ';
    select * into q from public.market_pool_requests x
     where x.game_id = p_game and x.team_id = p_team and x.profile_id = p_profile
     order by x.created_at desc, x.id desc limit 1;
    if q.id is not null then
      why := 'not_accepted';
      v_why := 'The club asked for this game, but the request was ' || case q.status
        when 'declined' then 'declined by the player.'
        when 'withdrawn' then 'withdrawn by the club.'
        when 'lapsed' then 'not answered before the night''s lineups locked.'
        when 'closed' then 'closed by the league.'
          || coalesce(' ' || regexp_replace(nullif(btrim(q.note), ''), '([^.!?])$', '\1.'), '')
        when 'pending' then 'still waiting for the player''s answer.'
        else q.status || '.' end || ' (Rule S2.5)';
    else
      select x.game_id into v_other from public.market_pool_requests x join public.games og on og.id = x.game_id
       where x.team_id = p_team and x.profile_id = p_profile and x.status = 'accepted' and x.game_id <> p_game
         and og.season_id = g.season_id
       order by abs(extract(epoch from og.scheduled_at - g.scheduled_at)), og.scheduled_at, og.id
       limit 1;
      if v_other is not null then
        why := 'other_game';
        v_why := 'The player accepted the club''s request for a different game, '
          || coalesce(public._market_pool_game_words(v_other, p_team), 'another game') || ', not this one. (Rule S2.5)';
      else
        why := 'no_request';
        v_why := 'The club made no request for the player for this game. (Rule S2.5)';
      end if;
    end if;
  end if;

  select coalesce(nullif(p.gamertag, ''), nullif(p.display_name, '')) into v_tag from public.profiles p where p.id = p_profile;
  select t.code, nullif(btrim(coalesce(t.city, '') || ' ' || coalesce(t.name, '')), '') into v_code, v_club
    from public.teams t where t.id = p_team;
  v_words := public._market_pool_game_words(p_game, p_team);
  line := v_head || coalesce(v_tag, 'A training camp player') || ' played for the ' || coalesce(v_club, v_code, 'club') || ' '
    || coalesce(v_words, 'in this game') || '. ' || v_why
    || ' https://chelgamingleague.com/#/desk?tab=availability&club=' || coalesce(v_code, '') || '&g=' || p_game::text;
  return next;
end $f$;
revoke all on function public._market_camp_box(uuid, uuid, uuid) from public, anon, authenticated;

-- 5. every such finding in one box score
-- shortcut: a member with neither a gamertag nor a display name is keyed 'a player' in the unrostered ledger, as On no
-- squad keys a member with no gamertag, so two such members in one game share a key; discord-sync names every member in
-- the server, so revisit if a member can ever play with neither.
create function public._market_camp_findings(p_game uuid)
returns table (team_id uuid, profile_id uuid, player text, club text, why text, line text, lines uuid[])
language sql stable security definer set search_path to '' as $f$
  /* v5.87: every training camp finding in one box score (public._market_camp_box), each member's lines for each club once.
     The member is the line's own, or for a line the importer left unlinked (clubCheck unlinks a pool player who was on
     none of the club's lineups) the one public._line_member names. A line whose personal credit the league office withdrew
     (Rule 6.3, stat_credit_withdrawals) stays unread, as the relink leaves it. player is the name the finding gives the
     member (the gamertag, else the display name, as public._market_camp_box writes it) and the name review_game_records
     reads an unrostered row without a profile back by: the On no squad key (the gamertag) for a member who has one, and
     for one who has not, never the generic 'a player' On no squad gives them, so a camp row cannot answer for another
     member's On no squad finding, nor an old one for a camp finding (found in review, 2026-12-17); lines are the box
     score lines the finding explains. */
  select x.team_id, x.profile_id,
         coalesce((select coalesce(nullif(p.gamertag, ''), nullif(p.display_name, '')) from public.profiles p where p.id = x.profile_id), 'a player'),
         (select t.code from public.teams t where t.id = x.team_id),
         c.why, c.line, x.lines
    from (select gs.team_id,
                 coalesce(gs.profile_id,
                          case when not exists (select 1 from public.stat_credit_withdrawals w
                                                 where w.game_id = gs.game_id and w.ea_player_id = gs.ea_player_id)
                               then public._line_member(g.season_id, gs.ea_player_id, gs.skater_name) end) as profile_id,
                 array_agg(gs.id order by gs.id) as lines
            from public.game_stats gs join public.games g on g.id = gs.game_id
           where gs.game_id = p_game and gs.team_id is not null
           group by 1, 2) x
    cross join lateral public._market_camp_box(p_game, x.team_id, x.profile_id) c
   where x.profile_id is not null
   order by x.team_id, x.profile_id
$f$;
revoke all on function public._market_camp_findings(uuid) from public, anon, authenticated;

-- 6. "this member said yes for this game", as the site reads it: v5.85's public.available_for_game, called as it stands
--    (header item 6; the guard at the top refuses any other body of it). Nothing is defined here.

-- 7. roster first: the club's own players left out, and the finding
/* v5.87: a suspension as it stood at an instant gone by (a game's puck drop), read through the house's one reading,
   public.suspension_running_at, asked as if the suspension were still active and in the length it had then: active or
   served then (a served suspension ran until it was marked served), or lifted only after that instant; and where a
   commissioner changed its length after that instant, the length that change replaced. edit_suspension (v5.20) changes a
   length in place and keeps what it replaced in its audit row 'suspension_changed' (games_total, ends_at and until_season,
   written on every change; the record's first block refuses to apply if that stops), so the first such row after the
   instant holds the length in force at it. suspension_running_at alone reads a served or lifted suspension as never
   running, so a box score reviewed after a suspension ended (a backfill, a re-import, a merged restart) read a player
   suspended for the game as free to play; and it reads a date suspension shortened after the game, to end before it, the
   same way. Both found in review, 2026-12-17. An extension (extend_suspension) needs no such reading: it is allowed only
   while the suspension runs and only lengthens it, so it never changes the answer at an instant before it. A games
   suspension's counted games keep their own history (suspension_games). The scope (play, staff or both) is the caller's
   to test. */
-- shortcut: a suspension's length changed outside edit_suspension (a hand data fix that writes no 'suspension_changed'
-- row) is read as if it had always been so; revisit if another door ever changes the length of a suspension.
-- shortcut: a season-length suspension is read by the seasons' status today (suspension_running_at's own reading), so one
-- served when its last season completed reads as not running at a game of that season; revisit if a game of a completed
-- season is ever reviewed again.
create function public.suspension_was_running_at(s public.suspensions, p_at timestamptz)
returns boolean
language sql stable security definer set search_path to '' as $f$
  select (s.status in ('active', 'served') or (s.status = 'lifted' and s.lifted_at > p_at))
         and public.suspension_running_at(jsonb_populate_record(s, '{"status": "active"}'::jsonb
               || coalesce((select jsonb_build_object('games_total', a.detail -> 'games_total', 'ends_at', a.detail -> 'ends_at',
                                                      'until_season', a.detail -> 'until_season')
                              from public.admin_audit a
                             where a.action = 'suspension_changed' and a.target_id = s.id::text and a.created_at > p_at
                             order by a.created_at, a.id limit 1), '{}'::jsonb)), p_at)
$f$;
revoke all on function public.suspension_was_running_at(public.suspensions, timestamptz) from public, anon, authenticated;
create function public._market_camp_left_out(p_game uuid, p_team uuid)
returns table (profile_id uuid, player text)
language sql stable security definer set search_path to '' as $f$
  /* v5.87 (commissioner, 2026-12-17, relayed: "A team MUST play a roster player over a training camp player regardless of
     position as long as they are available."): the club's own players who were to play before any training camp player
     in this game: held by the club at puck drop other than in a training camp squad (squad 'tc'; of the stints
     public._tenures_at_game gives, the one that held puck drop, as the Staff Desk reads it: that function's window also
     counts a stint begun up to three hours later, and a player the club took on later that night, by a trade, a claim
     or an assignment, was not the club's to play; found in review, 2026-12-17), a yes for this game
     (public.available_for_game, the site's reading), neither banned nor suspended from
     play at puck drop (scope play or both, public.suspension_was_running_at: as the suspension stood then, so one served,
     lifted or shortened since still counts), and no line in the game's box score, linked to them or unlinked and read as theirs by
     public._line_member. Positions play no part (commissioner, the same day: "there is no
     position lock, so any player can play any position at the end of the day"). */
  select h.profile_id, coalesce(nullif(p.gamertag, ''), nullif(p.display_name, ''), 'a player')
    from (select distinct rt.profile_id
            from public.games g
            join public.roster_tenures rt on rt.team_id = p_team and rt.season_id = g.season_id
           where g.id = p_game
             and exists (select 1 from public._tenures_at_game(rt.profile_id, p_game) t
                          where t.team_id = p_team and coalesce(t.squad::text, '') <> 'tc'
                            and t.joined_at <= g.scheduled_at and (t.left_at is null or t.left_at > g.scheduled_at))) h
    join public.profiles p on p.id = h.profile_id
   where public.available_for_game(h.profile_id, p_game)
     and not coalesce(p.banned, false)
     and not exists (select 1 from public.suspensions s join public.games g on g.id = p_game
                      where s.profile_id = h.profile_id and s.scope in ('play', 'both')
                        and public.suspension_was_running_at(s, g.scheduled_at))
     and not exists (select 1 from public.game_stats gs join public.games g on g.id = gs.game_id
                      where gs.game_id = p_game
                        and (gs.profile_id = h.profile_id
                             or (gs.profile_id is null
                                 and public._line_member(g.season_id, gs.ea_player_id, gs.skater_name) = h.profile_id)))
   order by lower(coalesce(nullif(p.gamertag, ''), nullif(p.display_name, ''), 'a player')), h.profile_id
$f$;
revoke all on function public._market_camp_left_out(uuid, uuid) from public, anon, authenticated;

create function public._market_camp_over_roster(p_game uuid)
returns table (team_id uuid, club text, line text, camp uuid[], left_out uuid[])
language plpgsql stable security definer set search_path to '' as $f$
/* v5.87 (commissioner, 2026-12-17, relayed: "A team MUST play a roster player over a training camp player regardless of
   position as long as they are available."): THE test of a club that played a training camp player in a regular season
   game while one of its own players who said yes for it did not play. Per club: camp, the members a line for the club
   names (linked, or unlinked and read by public._line_member; a line whose credit the league office withdrew is left
   unread, as the camp box leaves it) who were training camp players at the game, that is pool players
   (public._market_camp_player), requested or not, and members the club held only in a training camp squad; left_out,
   public._market_camp_left_out. One row when both hold someone, with line, the finding review_game_records lists in its
   one notice per game. Nothing here names a position: any player may play any position, so a club is never short of
   one. Where the club's box score also holds lines no member is read as, the finding says so: one of them may be a
   player it names as left out. No row in a playoff game (no pool player plays in the playoffs at all, and the camp box
   reports each one, Rule S2.7) or outside a market season. */
declare g public.games; t record; v_camp uuid[]; v_left uuid[]; v_cn text[]; v_ln text[]; v_code text; v_club text;
        v_words text; v_cnames text; v_lnames text; v_unm int;
begin
  select * into g from public.games x where x.id = p_game;
  if g.id is null or coalesce(g.stage, 'regular') <> 'regular' or not coalesce(public.market_on(g.season_id), false) then
    return;
  end if;
  for t in select x.tid from (values (g.home_team_id), (g.away_team_id)) x(tid) where x.tid is not null loop
    select coalesce(array_agg(m.profile_id order by lower(m.tag), m.profile_id), '{}'),
           coalesce(array_agg(m.tag order by lower(m.tag), m.profile_id), '{}')
      into v_camp, v_cn
      from (select distinct l.profile_id, coalesce(nullif(p.gamertag, ''), nullif(p.display_name, ''), 'a player') as tag
              from (select coalesce(gs.profile_id,
                              case when not exists (select 1 from public.stat_credit_withdrawals w
                                                     where w.game_id = gs.game_id and w.ea_player_id = gs.ea_player_id)
                                   then public._line_member(g.season_id, gs.ea_player_id, gs.skater_name) end) as profile_id
                      from public.game_stats gs where gs.game_id = p_game and gs.team_id = t.tid) l
              join public.profiles p on p.id = l.profile_id
             where public._market_camp_player(p_game, l.profile_id)
                or (exists (select 1 from public._tenures_at_game(l.profile_id, p_game) tt
                             where tt.team_id = t.tid and tt.squad::text = 'tc')
                    and not exists (select 1 from public._tenures_at_game(l.profile_id, p_game) tt
                                     where tt.team_id = t.tid and coalesce(tt.squad::text, '') <> 'tc'))) m;
    continue when cardinality(v_camp) = 0;
    select coalesce(array_agg(o.profile_id order by lower(o.player), o.profile_id), '{}'),
           coalesce(array_agg(o.player order by lower(o.player), o.profile_id), '{}')
      into v_left, v_ln
      from public._market_camp_left_out(p_game, t.tid) o;
    continue when cardinality(v_left) = 0;
    select count(*) into v_unm from public.game_stats gs
     where gs.game_id = p_game and gs.team_id = t.tid and gs.profile_id is null
       and public._line_member(g.season_id, gs.ea_player_id, gs.skater_name) is null;
    select tm.code, nullif(btrim(coalesce(tm.city, '') || ' ' || coalesce(tm.name, '')), '') into v_code, v_club
      from public.teams tm where tm.id = t.tid;
    v_words := public._market_pool_game_words(p_game, t.tid);
    v_cnames := case cardinality(v_cn) when 1 then v_cn[1]
                else array_to_string(v_cn[1:cardinality(v_cn) - 1], ', ') || ' and ' || v_cn[cardinality(v_cn)] end;
    v_lnames := case cardinality(v_ln) when 1 then v_ln[1]
                else array_to_string(v_ln[1:cardinality(v_ln) - 1], ', ') || ' and ' || v_ln[cardinality(v_ln)] end;
    team_id := t.tid; club := v_code; camp := v_camp; left_out := v_left;
    line := '**Training camp player over an available roster player.** ' || v_cnames || ' played for the '
      || coalesce(v_club, v_code, 'club') || ' ' || coalesce(v_words, 'in this game') || ' while ' || v_lnames
      || ', on the club''s roster and marked available for this game, did not play. A club must play its available'
      || ' rostered players, at any position, before any training camp pool player. (Rule S2.5)'
      || case when v_unm > 0 then ' The club''s box score also has ' || case when v_unm = 1 then 'a line' else v_unm || ' lines' end
              || ' the league could not match to a member, which may be one of theirs.' else '' end
      || ' https://chelgamingleague.com/#/desk?tab=availability&club=' || coalesce(v_code, '') || '&g=' || p_game::text;
    return next;
  end loop;
end $f$;
revoke all on function public._market_camp_over_roster(uuid) from public, anon, authenticated;

-- 8. review_game_records: the training camp pass, for regular season and playoff games
select pg_temp.v587_patch('public.review_game_records(uuid)',
  array[$a$        v_find text[] := '{}'; v_when text; v_title text; v_list text;
$a$,
        $a$  if g.id is null or g.stage <> 'regular' or g.status <> 'final' or coalesce(g.voided,false) then return; end if;
$a$,
        $a$    if not v_rostered and not exists (select 1 from public.admin_audit a
$a$,
        $a$            where gs.game_id = p_game and gs.profile_id is null group by gs.team_id, t.code loop$a$,
        $a$  if array_length(v_find,1) is null then return; end if;$a$],
  array[$b$        v_find text[] := '{}'; v_when text; v_title text; v_list text; v_camp_lines uuid[] := '{}'; v_camp_who uuid[] := '{}';
$b$,
        $b$  /* v5.87: a playoff box score comes in for the training camp pass alone (Rule S2.7). A NULL stage reads as the regular
     season, as the house reads it everywhere (coalesce(stage, 'regular')), so no check is lost to one. */
  if g.id is null or coalesce(g.stage, 'regular') not in ('regular', 'playoff') or g.status <> 'final' or coalesce(g.voided,false) then return; end if;

  /* v5.87 (commissioner, 2026-12-17: "also can you send a notification to the staff notifications channel if a TC was
     recorded in a box score without being requested and accepted, and scheduled for the game?"): a training camp pool
     player the box score records for a club without that club's request for this game, accepted, or in any playoff game
     (public._market_camp_findings, linked lines and lines the importer left unlinked alike). One finding per game and
     member: it is logged under unrostered_player, the action "On no squad" logs and checks, with the member's profile, so
     a re-filing or re-import never posts it again, even after the member takes a new Discord name (a row without a
     profile key, an older "On no squad" or an office ruling unrostered_cleared, still closes it by the player's name);
     the Officials' desk counts it, and "On no squad" below never repeats it. Its lines leave the "Not linked to a member"
     count. Then roster first (the commissioner, relayed the same day: "A team MUST play a roster player over a training
     camp player regardless of position as long as they are available."): a club that played a camp player while one of
     its own players who said yes for the game did not play (public._market_camp_over_roster, regular season games), one
     finding per game and club, logged as camp_over_roster with the club. Guarded: an error here becomes one finding per
     game and error that says so (camp_check_failed), and the rest of the review still runs. */
  begin
    for r in select * from public._market_camp_findings(p_game) loop
      v_camp_lines := v_camp_lines || r.lines;
      v_camp_who := v_camp_who || r.profile_id;
      if not exists (select 1 from public.admin_audit a where a.action in ('unrostered_player','unrostered_cleared')
                      and a.target_id = p_game::text
                      and case when a.detail ? 'profile' then a.detail->>'profile' = r.profile_id::text
                               else a.detail->>'player' = r.player end) then
        v_find := v_find || r.line;
        perform public.log_admin_action('unrostered_player','game',p_game::text,
          jsonb_build_object('player',r.player,'club',r.club,'week',g.week,'camp',r.why,'profile',r.profile_id));
      end if;
    end loop;
    for r in select * from public._market_camp_over_roster(p_game) loop
      if not exists (select 1 from public.admin_audit a where a.action = 'camp_over_roster' and a.target_id = p_game::text
                      and a.detail->>'team' = r.team_id::text) then
        v_find := v_find || r.line;
        perform public.log_admin_action('camp_over_roster','game',p_game::text,
          jsonb_build_object('club',r.club,'team',r.team_id,'week',g.week,'camp',to_jsonb(r.camp),'left_out',to_jsonb(r.left_out)));
      end if;
    end loop;
  exception when others then
    raise warning 'review_game_records: the training camp pass failed for game %: %', p_game, sqlerrm;
    v_camp_lines := '{}'; v_camp_who := '{}'; v_find := '{}';
    if not exists (select 1 from public.admin_audit a where a.action = 'camp_check_failed'
                    and a.target_id = p_game::text and a.detail->>'error' = sqlerrm) then
      v_find := array['**Training camp check failed.** The league could not check this box score for training camp players ('
        || sqlerrm || '). Check its lines by hand. (Rule S2.5)'];
      perform public.log_admin_action('camp_check_failed','game',p_game::text, jsonb_build_object('error',sqlerrm,'week',g.week));
    end if;
  end;

  /* v5.87: every check from here to the notice reads regular season games only, as before (Rule 4.2); the block is not
     indented again, so this patch stays readable */
  if coalesce(g.stage, 'regular') = 'regular' then
$b$,
        $b$    /* v5.87: a member the training camp pass reported is not "on no squad" as well, whatever their name is now */
    if not v_rostered and not (r.profile_id = any (v_camp_who)) and not exists (select 1 from public.admin_audit a
$b$,
        $b$            where gs.game_id = p_game and gs.profile_id is null and not (gs.id = any (v_camp_lines)) group by gs.team_id, t.code loop$b$,
        $b$  end if;  /* v5.87: the end of the regular season checks */

  if array_length(v_find,1) is null then return; end if;$b$]);

-- 9. a playoff game going final is reviewed too
select pg_temp.v587_patch('public.check_weekly_cap_violations()',
  array[$a$  if not (new.stage = 'regular' and new.status = 'final' and old.status is distinct from new.status) then return new; end if;$a$],
  array[$b$  /* v5.87: a playoff game going final is reviewed too, for training camp players alone (review_game_records) */
  if not (new.stage in ('regular', 'playoff') and new.status = 'final' and old.status is distinct from new.status) then return new; end if;$b$]);

-- 10. self-checks
do $chk$
declare v_rev text := pg_get_functiondef('public.review_game_records(uuid)'::regprocedure);
        v_rel text := pg_get_functiondef('public._relink_member_lines(uuid,text)'::regprocedure);
        v_cap text := pg_get_functiondef('public.check_weekly_cap_violations()'::regprocedure);
        v_box text := pg_get_functiondef('public._market_camp_box(uuid,uuid,uuid)'::regprocedure);
        v_over text := pg_get_functiondef('public._market_camp_over_roster(uuid)'::regprocedure);
        f text; s text;
begin
  /* the seven new functions: each a SECURITY DEFINER that looks for names nowhere, one of it, a stable read that posts and
     writes nothing, and no API role or PUBLIC may run it (a null ACL is PUBLIC's default EXECUTE). public.available_for_game
     is v5.85's (item 6), checked before the apply */
  foreach f in array array['_line_member', '_market_camp_player', '_market_camp_box', '_market_camp_findings',
                           'suspension_was_running_at', '_market_camp_left_out', '_market_camp_over_roster'] loop
    if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = f) <> 1 then
      raise exception 'v5.87 check: public.% is missing or has an overload', f;
    end if;
    if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = f and p.prosecdef and p.proconfig = array['search_path=""']
                      and p.provolatile = 's' and p.prosrc !~* '(notify_|discord_http_post|net\.http_|log_admin_action|insert |update |delete )') then
      raise exception 'v5.87 check: public.% is not a stable SECURITY DEFINER read with search_path ""', f;
    end if;
    if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname = f
                  and (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')))
       or has_function_privilege('anon', (select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                           where n.nspname = 'public' and p.proname = f), 'execute')
       or has_function_privilege('authenticated', (select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                                    where n.nspname = 'public' and p.proname = f), 'execute') then
      raise exception 'v5.87 check: PUBLIC or an API role can execute public.%', f;
    end if;
  end loop;
  /* one pool test, read by both checks; the roster-first check reads the club's own players left out in one place */
  foreach s in array array['public._market_camp_player(p_game, p_profile)'] loop
    if (length(v_box) - length(replace(v_box, s, ''))) / length(s) <> 1 or position('market_waivers' in v_box) > 0 then
      raise exception 'v5.87 check: _market_camp_box does not read the pool test through _market_camp_player exactly once';
    end if;
  end loop;
  foreach s in array array['public._market_camp_player(p_game, l.profile_id)', 'public._market_camp_left_out(p_game, t.tid)'] loop
    if (length(v_over) - length(replace(v_over, s, ''))) / length(s) <> 1 then
      raise exception 'v5.87 check: _market_camp_over_roster does not hold "%" exactly once', s;
    end if;
  end loop;
  /* the relink reads a line's member through _line_member, its own count gone */
  s := 'continue when public._line_member(v_season, r.ea_player_id, r.skater_name) is distinct from p_profile;';
  if (length(v_rel) - length(replace(v_rel, s, ''))) / length(s) <> 1 or position('v_cands' in v_rel) > 0 then
    raise exception 'v5.87 check: _relink_member_lines does not ask _line_member exactly once, or still counts for itself';
  end if;
  /* the relink holds no line to a position group (Rule 6.3; question 7 of the position rulings of 2026-12-17): the club
     evidence asked once, as a test of a row alone, nothing of the group test left, no lock read, and a link's audit row
     says so */
  s := 'perform 1 from public._club_evidence(p_profile, r.team_id, r.game_id) limit 1;';
  if (length(v_rel) - length(replace(v_rel, s, ''))) / length(s) <> 1
     or position('_club_evidence' in replace(v_rel, s, '')) > 0
     or v_rel ~ '(v_grp|v_rowgrp|v_squad|v_pos|position_locks_on|_market_camp_player)'
     or position('at any position, v5.87' in v_rel) = 0 then
    raise exception 'v5.87 check: _relink_member_lines still holds a line to a position group, asks the club evidence otherwise than once, or lost its audit words';
  end if;
  /* the review: the pass once, playoffs let in (a NULL stage as the regular season), the regular season checks fenced, the
     camp lines out of the unlinked count and the camp members out of "On no squad", which is kept, the ledger read by
     member, the camp reason logged once, roster first once with its ledger by club, the failure finding once per game
     and error */
  foreach s in array array['public._market_camp_findings(p_game)', $s$coalesce(g.stage, 'regular') not in ('regular', 'playoff')$s$,
                           $s$if coalesce(g.stage, 'regular') = 'regular' then$s$, 'not (gs.id = any (v_camp_lines))',
                           'not (r.profile_id = any (v_camp_who))', $s$a.detail ? 'profile'$s$, '**On no squad.** ',
                           $s$'camp',r.why$s$, '**Training camp check failed.** ', $s$a.action = 'camp_check_failed'$s$,
                           'public._market_camp_over_roster(p_game)', $s$a.action = 'camp_over_roster'$s$,
                           $s$'left_out',to_jsonb(r.left_out)$s$] loop
    if (length(v_rev) - length(replace(v_rev, s, ''))) / length(s) <> 1 then
      raise exception 'v5.87 check: review_game_records does not hold "%" exactly once', s;
    end if;
  end loop;
  s := $s$new.stage in ('regular', 'playoff')$s$;
  if (length(v_cap) - length(replace(v_cap, s, ''))) / length(s) <> 1 then
    raise exception 'v5.87 check: check_weekly_cap_violations does not let a playoff game through';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgname = 'review_records_on_stats_write_trg' and t.tgenabled <> 'D'
                   and t.tgrelid = 'public.game_stats'::regclass)
     or not exists (select 1 from pg_trigger t where t.tgname = 'trg_weekly_cap_violations' and t.tgenabled <> 'D'
                      and t.tgrelid = 'public.games'::regclass) then
    raise exception 'v5.87 check: a trigger that runs review_game_records is missing or disabled';
  end if;
end $chk$;
