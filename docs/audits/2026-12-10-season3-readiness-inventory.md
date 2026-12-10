# Season 3 readiness: Season 2 literals in the Season 2 site (src/s2/js)

Read-only inventory, 2026-12-10. Line numbers are at `origin/main` ff81592 (v5.23). Nothing was changed: no code, no
database, no Discord.

## When it bites

1. **Season 2's movement deadline.** `flip_season_status` (pg_cron, every 10 minutes) inserts the Season 3 row with
   `registration_open = true`. Season 2 stays the current season (active), so from this moment the season taking sign-ups
   (Season 3) and the season being played (Season 2) are different seasons.
2. **Season 2 completes.** Season 3 (upcoming) becomes the current season, and `?season=` falls back to it.

Live check of the flip (read-only `pg_get_functiondef`): the row it inserts copies format, roster_max, salary_cap, weeks,
nights, slots, trade deadline week, salaries and skip_holidays, and leaves **draft_at, starts_at, registration_deadline,
owner_app_deadline, draft_rounds, playoff_min_gp and playoff_field NULL** (none of them has a column default).

## The root: two Season 2 objects in model.js

Most page hits do not need their own fix. They read one of two objects that model.js builds from the Season 2 row by
number:

| Line | What | Today | Should follow |
|---|---|---|---|
| model.js:124-125 | `S2ROW = rowOf(2)`, and `throw` when that row has no draft or puck drop | builds `M.s2cal` from Season 2's row forever | the season's own row. The throw must become "date to be set": pointed at the auto-inserted Season 3 row as it stands, it would stop the whole site from building |
| model.js:137 | `VIEW_N === 2` (movement deadline from the schedule) | Season 2 only | `VIEW_N === <that season>` |
| model.js:142-160 | `M.s2cal`: owner close, owners decided, sign-up close, draft, puck drop, deadline, game nights, bid nights | Season 2's dates | one builder per season row; play dates from the **current** season, sign-up dates from the season **taking sign-ups** |
| model.js:145 | `ownersDecided: "2026-12-05"` (existing `shortcut:`; app_config `owner_decision_by_2` is unreadable by the API roles) | typed date | decision D2 |
| model.js:914, 929 | `S2S = number 2 row`; `M.RULES.s2` limit, cap, floor, draftRounds from it | Season 2's numbers | the current season's row; min, poolNight, ownMin, bidding stay (Chapter S2 rulings) |
| model.js:1100 | `rules: s.number === 1 ? RULES.s1 : RULES.s2` | every season 2+ shows Season 2's numbers | each season's rules from its own row (so the Season 2 archive keeps 12/10/$30M while Season 3 shows its own) |
| model.js:1081 | sign-ups so far when `VIEW_N === 2` (`AN.funnel_s2_so_far` is produced by nothing in sql/, a fixture leftover) | Season 2 only | the season taking sign-ups, when it is on screen |
| model.js:1093 | `s.number === 2` adds "Owners decided by" | Season 2 only | decision D2 |
| model.js:1015, 1052 | owner applications `own["2:pending"]`, label "Season 2 owner applications" | Season 2 only | the season taking sign-ups |
| model.js:1103-1167 | `M.control.setup`: the ten-step stepper is Season 2's (`season 2`, `divisionsIn(2)`, "Season 2 row set", "after the Season 2 final") | Season 2 only | the season being set up (see control.js:51) |

**Readers that follow the root with no edit of their own** (`M.RULES.s2` or `M.s2cal`): bidding.js:751, camp.js:116,
316, 334, 338, 404, 427, control.js:629, 1098, desk.js:249, 994, 1202, draft.js:46, 47, 306, 550, flows.js:72, hq.js:1250,
1259, 1311, 1374, 1620, league.js:1697, 1721, 1776, 1802, today.js:747, 750, 756, 767, 770, tradebuild.js:95, 285, 510,
profile.js:1199, you.js:722, trade.js:312, 494, market.js:113, 121, 385, model.js:1150, 1153-1165. The four existing
`shortcut:` markers that name this exact gap (flows.js:70, desk.js:1196, hq.js:1309, today.js:734) close with it.

## Page hits that need their own edit

C = current season (`M.currentSeason` / `S2.currentSeason()`), R = season taking sign-ups (`S2.forms.regSeason()`, as
the announcement strip and the Team HQ lock already read it), V = the season on screen.

| Line | What it does | Follow |
|---|---|---|
| league.js:1618, 1623 | `regEve` / `regWhen`: sign-up close and the Rule S2.1 "day before the draft" check, `cal(2, ...)` | R |
| league.js:1636 | timeline flags the sign-up date when `n === 2` | R |
| league.js:1659 | settings table compares `season(1)` with `season(2)` | C against the season before it |
| league.js:1710 | Season page `signedUp()` when `M.view.season === 2` | R (`S2.forms.signedUp()` already does this) |
| league.js:1721 | `doorList`: draft, owner close, owners decided, sign-up close all `cal(2, ...)` | draft C; the other three R |
| league.js:1724, 1726 | draft state and "done" when `M.view.season === 2` | C |
| league.js:1772 | door sheets `cal(2, "draft_at")`, `cal(2, "owner_app_deadline")` | draft C, owner R |
| league.js:1852-1853 | Season page render: `season(2)`, `cal(2, ...)`, `SN.n = q.season === "1" ? 1 : 2`, hero title "Season 2" | C (calendar switch defaults to C) |
| league.js:1888 | `DR_MIN`, `DR_LIMIT` copied from `M.RULES.s2` once at load (draft.js:45 warns a load-time copy goes stale) | read at use |
| league.js:2079 | nav "dates" panel, `season(2)` (existing `shortcut:`) | C, plus R's sign-up dates while they differ |
| today.js:351 | off-season hero "Season 2 drops the puck" from `M.s2cal.puckDrop` | C (name and date) |
| today.js:366 | `signedUp()` when `M.view.season === 2` | R |
| today.js:700 | Season 2 band: sign-up and owner doors from `M.s2cal` | R |
| today.js:738 | pre-schedule phases only when `M.view.season === 2` | C |
| today.js:977 | Games page first game night when `M.view.season === 2` | C |
| draft.js:52 | `drWhen()` reads `cal(2, "draft_at")` | the room's own season (`drSeasonNo()`) |
| you.js:713 | guest page `s2val()` reads `season(2)` | R, else C |
| you.js:714 | `regOpen()` is true only when `rs.number === 2` | any season taking sign-ups |
| you.js:721 | sign-up count when `M.view.season === 2` | R |
| you.js:723, 733, 734 | guest page dates `cal(2, ...)` | R, else C |
| hq.js:1252 | gauge card `calText(2, "draft_at")` | C |
| control.js:51 | `SETUP_N = 2` (existing `shortcut:` "read the season after the current one") | the lowest-numbered upcoming season, else C |
| control.js:176 | `cal2()` reads `season(2)`, not `SETUP_N`; feeds 194, 626-637, 762, 1285 | `season(SETUP_N)` |
| control.js:456, 464, 482 | Overview "Coming up" merges Season 1 and Season 2 dates; the deadline check flags `x[0] === 2` | every season not complete; flag `SETUP_N` |
| control.js:640, 677-678, 1098 | `ctl().season(2)`, "No Season 2 row yet" | `season(SETUP_N)` |
| control.js:1428, 1481-1496 | Growth tab "Season 2 return" (returning-player share) | R |
| flows.js:325-326 | register form title "Register for Season 2", lede | R's name |
| flows.js:730 | owner application receipt dates (`s2Day`) | R |

## Stays Season 2 on purpose

| Line | Why |
|---|---|
| hq.js:171, you.js:118-119, flows.js:260 | `>= 2` / `< 2`: "from Season 2 on" (no weekly limit, Rule S2.7; the pool). Season 3 inherits it |
| survey.js:151 (and survey copy 77-78, 219) | the Season 2 survey, once per member (v4.23); its questions are about Season 2. Closed for good once Season 2 sign-ups closed (decision D4) |
| model.js:929 `min`, `poolNight`, `ownMin`, `bidding` | Chapter S2 rulings (3F/2D/1G, three pool players, half the lineup, Saturday bidding), not season-row settings |
| every `rule("S2.x")` / "(Rule S2.4)" | rulebook section ids |
| rulebook.js (63 strings) | the built rulebook |
| profile.js:298 | a comment naming `M.RULES.s2`; reworded with the root fix |
| control.js:1548, 1640; trade.js:624; hq.js:410; profile.js:311 | already read the current season |

## Not about seasons (the grep's false positives, 16)

model.js:31, 35 (playoff field of two), 372, 530 (two roles); draft.js:295 (round 2); league.js:451 (two series), 1319
(two clubs); today.js:1228 (two players tied); profile.js:335, 812 (two roles), 757 (two awards); lineups.js:479 (two
animation ends); tradebuild.js:649, 662 (column style 2); core.js:38 (ordinal "nd"); gamedesk.js:83 (retry count).

## Wording

About 130 strings outside the rulebook say "Season 2" (control.js 27, league.js 18, desk.js 15, hq.js 13, you.js 10,
camp.js 7, bidding.js 7, model.js 7, survey.js 7, trade.js 6, tradebuild.js 6, flows.js 6, today.js 3). Two kinds:

- **The season in play** ("Register for Season 2", "Season 2 drops the puck", "ways into Season 2", "Everyone signs up
  again, Season 1 players included"): become the season's own name and the season before it.
- **The rule set** ("Season 2 rules (Rule S2.4)", "since Season 2 has no club camps"): proposed "from Season 2 on" or
  the rule number alone (decision D3).

## Database follow-up (not this change)

The flip leaves Season 3's `draft_rounds`, `playoff_min_gp` and `playoff_field` NULL. NULL `playoff_field` means the
two-division playoff format, and Season 3 has no divisions (team_seasons copies Season 2's null division). Copying
those three from the previous season in `flip_season_status` is a migration of its own (sql record, rehearsal, grant
audit). Until then the site must say "to be set" for a NULL instead of printing "null rounds".

## Decisions needed

- **D1** Sign-up things follow the season taking sign-ups; play things follow the current season. (Recommended: it is
  the existing `CG.regSeason` / `current_season_id()` split, already used by the strip and Team HQ.)
- **D2** "Owners decided by": Season 2's date is a typed ruling. Recommended: a season without one shows no such date.
- **D3** Rule-set wording: "from Season 2 on" (recommended) or keep "Season 2 rules".
- **D4** The Season 2 survey stays Season 2's (recommended), no Season 3 survey.
