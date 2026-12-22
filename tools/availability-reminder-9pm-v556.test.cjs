/* v5.56 (commissioner, 2026-12-14): "Can you send out reminders to submit availability by tagging the players who have
   not submitted their availability by Tuesday 9PM ET for each game week?" The weekly reminder (v2.79, the scheduler's
   step F) already tagged the players with no answer in each club's room; it opened 24 hours before the deadline, so
   Tuesday at 7:30 PM. Now it goes out at 9:00 PM Eastern on the day before the week's first game day
   (public.availability_reminder_at) and tags every player with a game still unanswered, each with what is left
   (public.availability_unanswered), the set Team HQ counts as "still to answer".
   Pins the SQL record (both definitions, the grants, the self-checks, the rehearsal and the applied line), the rehearsal
   file (an uncaught verdict, no handler), the scheduler (both reads, the fail-loud check, its own try, the tag and the
   link line, the rulings kept), what stays (availability_missing for the nudge and the referral), the rendered Rule 5.1
   in both books and the 5.56 changelog entry. Behavior (the window, the tags, the counts) is
   tools/availability-reminder.test.mjs.
   Run: node tools/availability-reminder-9pm-v556.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 400))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const GENDERED = /\b(he|his|him|she|her|hers|himself|herself)\b/i;
const RULING = "Can you send out reminders to submit availability by tagging the players who have not submitted their availability by Tuesday 9PM ET for each game week?";
const NEW_51 = "At 9:00 PM Eastern Time on the day before the game-week’s first game day (Tuesday in a normal week), the league office posts a reminder in each club’s room naming, by mention, each player who has not answered every one of the club’s games that week.";
const OLD_51 = "Twenty-four (24) hours before the availability deadline, the league office posts a reminder in each club’s room naming the players whose answers have not been submitted.";

const REC = "sql/2026-12-14-availability-reminder-9pm-v556.sql", REH = REC.replace(/\.sql$/, ".rehearsal.sql");
const rec = R(REC), reh = R(REH);
const body = rec.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");
const flat = (t) => t.replace(/\n\s*(--|\*)?\s*/g, " ");   /* a comment wrapped across lines, read as one line */

console.log("# 1. The record");
A("it quotes the commissioner's request", flat(rec).includes(RULING));
A("it says what was there: 24 hours before the deadline, Tuesdays at 7:30 PM, Season 1 sent that way",
  /opened 24 hours before the week's\s+-- availability deadline/.test(rec) && /on Tuesdays at 7:30 PM Eastern/.test(rec) && /Season 1 weeks 1 to 6/.test(rec));
A("availability_reminder_at: 9:00 PM Eastern on the calendar day before the deadline, converted in Postgres",
  body.includes("select ((p_deadline at time zone 'America/New_York')::date - 1 + time '21:00') at time zone 'America/New_York'"));
A("...a plain function: language sql, stable, SECURITY INVOKER, search_path ''",
  /create or replace function public\.availability_reminder_at\(p_deadline timestamptz\)\nreturns timestamptz\nlanguage sql\nstable\nset search_path to ''\nas \$\$/.test(body));
A("availability_unanswered: SECURITY DEFINER with search_path '' (it reads availability past RLS)",
  /create or replace function public\.availability_unanswered\(p_season uuid, p_week_key text\)\nreturns table\(profile_id uuid, team_id uuid, gamertag text, discord_id text, open_games integer, week_games integer\)\nlanguage sql\nstable\nsecurity definer\nset search_path to ''\nas \$\$/.test(body));
A("...active roster spots, neither suspended nor banned",
  body.includes("where rs.season_id = p_season and rs.status = 'active'") && body.includes("and not public.is_suspended(rs.profile_id) and not public.is_banned(rs.profile_id)"));
A("...the night key by Eastern day among the week's games, voided ones included, as the site's nightKey counts",
  body.includes("'n' || dense_rank() over (order by (g.scheduled_at at time zone 'America/New_York')::date) as nk")
  && !/where g\.season_id = p_season[^\n]*voided/.test(body));
A("...but a voided game is never counted as one to answer", body.includes("join wk on not wk.voided and r.team_id in (wk.home_team_id, wk.away_team_id)"));
A("...a game's answer as the site reads it: the per-game answer, else the night's own st only when it has no per-game map",
  body.includes("case when nullif(nullif(av.nights -> wk.nk -> 'games', '{}'::jsonb), 'null'::jsonb) is not null")
  && body.includes("then (av.nights -> wk.nk -> 'games' ->> wk.id::text) in ('yes', 'no')")
  && body.includes("else (av.nights -> wk.nk ->> 'st') in ('yes', 'no') end, false)"));
A("...listed only with a game open, in gamertag order", body.includes("where per.open_games > 0") && body.includes("order by lower(coalesce(nullif(p.gamertag, ''), 'a player'))"));
A("both are revoked from public, anon and authenticated and granted to service_role only",
  body.includes("revoke all on function public.availability_reminder_at(timestamptz) from public, anon, authenticated;")
  && body.includes("grant execute on function public.availability_reminder_at(timestamptz) to service_role;")
  && body.includes("revoke all on function public.availability_unanswered(uuid, text) from public, anon, authenticated;")
  && body.includes("grant execute on function public.availability_unanswered(uuid, text) to service_role;")
  && !/grant execute[^;]*availability_(reminder_at|unanswered)[^;]*\b(anon|authenticated)\b/.test(body));
A("what stays is not redefined: availability_missing and availability_nudge_tick are untouched",
  !/create\s+(or\s+replace\s+)?function\s+public\.(availability_missing|availability_nudge_tick)\b/i.test(body)
  && /What stays: public\.availability_missing and public\.availability_nudge_tick/.test(rec));
const chk = (body.match(/do \$chk\$[\s\S]*?end \$chk\$;/) || [""])[0];
A("the self-check raises on a wrong flag, an overload or a grant to an API role",
  /not p\.prosecdef\s+and p\.proconfig = array\['search_path=""'\]/.test(chk) && /p\.prosecdef\s+and p\.proconfig = array\['search_path=""'\]/.test(chk)
  && /an overload of availability_reminder_at or availability_unanswered exists/.test(chk) && /an API role can execute a reminder function/.test(chk));
A("...on both 2026 daylight saving changes and on null",
  ["'2026-03-11 19:30 America/New_York') <> '2026-03-11 01:00+00'", "'2026-11-04 19:30 America/New_York') <> '2026-11-04 02:00+00'",
   "'2026-03-09 19:30 America/New_York') <> '2026-03-09 01:00+00'", "'2026-11-02 19:30 America/New_York') <> '2026-11-02 02:00+00'",
   "'2026-12-16 19:30 America/New_York') <> '2026-12-16 02:00+00'", "public.availability_reminder_at(null) is not null"].every((s) => chk.includes(s)));
A("...on any week of the current season without a 9:00 PM reminder the day before its deadline",
  chk.includes("public.week_availability_deadline(v_s, 'w' || w.week)") && chk.includes("to_char(y.r at time zone 'America/New_York', 'HH24:MI') <> '21:00'")
  && chk.includes("(y.r at time zone 'America/New_York')::date <> (x.d at time zone 'America/New_York')::date - 1"));
A("...and on any player the nudge would name who is not tagged first, with every game open",
  chk.includes("from public.availability_missing(v_s, 'w1') m") && chk.includes("where u.profile_id = m.profile_id and u.open_games = u.week_games"));
A("the regular-season limit carries a shortcut marker naming its trigger",
  /-- shortcut: the reminder covers the regular season only, as it always has[\s\S]{0,200}revisit when the commissioner asks for playoff availability reminders\./.test(rec));
A("the rehearsal is recorded: one rolled-back transaction, each tag, the verdict, nothing stuck",
  /one transaction on the live database, rolled back by a closing raise/.test(rec) && /T1 Season 2 week 1's reminder: 2026-12-16 02:00 UTC/.test(rec)
  && /-- Result: REHEARSAL OK: T1 week 1 reminder 2026-12-16 02:00:00\+00/.test(rec) && /Nothing stuck: neither function existed afterward/.test(rec));
A("...applied under its migration name, and the grant audit returned zero rows",
  rec.includes("-- Applied as migration v556_availability_reminder_9pm") && rec.includes("-- tools/sql/grant-audit.sql returned zero rows."));
A("the rehearsal file ends in the uncaught verdict, with no exception handler",
  /raise exception 'REHEARSAL OK: T1 week 1 reminder %/.test(reh) && !/exception\s+when/i.test(reh));
A("no dashes or gendered pronouns in the record", !DASHES.test(rec) && !GENDERED.test(rec.replace(/\bhis\b(?=tory)/g, "")), (rec.match(DASHES) || rec.match(GENDERED) || [])[0]);

console.log("\n# 2. The scheduler");
const sched = R("jobs/discord-scheduler.js");
const fAt = sched.indexOf("/* ---------- (F) availability"), stepF = fAt < 0 ? "" : sched.slice(fAt, sched.indexOf("export async function runSignupReminder", fAt));
A("step F is found", stepF.length > 3000, stepF.length);
A("the 24-hour lead is gone; the hour comes from the database", !/AVAIL_LEAD_MS/.test(sched)
  && sched.includes('return rpcTimeMs(await sbRpc("availability_reminder_at", { p_deadline: new Date(deadlineMs).toISOString() }));'));
A("...and the window opens at that hour and waits before it", stepF.includes("if (!forced && nowMs < opensAt) return `week ${wk} closes"));
A("...a missing hour, or one not before the deadline, is an error and posts nothing",
  stepF.includes("if (opensAt === null || opensAt >= dl) {") && stepF.includes("has no reminder time before its deadline (public.availability_reminder_at)"));
A("it tags availability_unanswered, not availability_missing",
  stepF.includes('await sbRpc("availability_unanswered", { p_season: season.id, p_week_key: wkKey })') && !/sbRpc\("availability_missing"/.test(sched));
A("...a partly answered player carries what is left", stepF.includes("(m.open_games < m.week_games ? ` (${m.open_games} of ${m.week_games} games left)` : \"\")"));
A("...and the link line names the page as Season 2 names it, keeping the link that works",
  stepF.includes("on the site under You, Your week: https://chelgamingleague.com/#/hub/availability"));
A("the dry run shows the hour and the partial count", stepF.includes("opensAt: isoAt(opensAt)") && stepF.includes("partial: unanswered.filter((m) => m.open_games < m.week_games).length"));
A("the step has its own try, so a failed read never costs tonight's lineup and server reminders",
  sched.includes("try { sum.availability = await availabilityReminder(season, games, teamById, cfg, now, dry, forceRun === \"availability\", sum.errors, sum.unconfigured); }\n    catch (e) { sum.errors.push(`availability reminder: ${String(e.message || e)}`); }"));
A("the step's comment quotes the request and says why the list widened", flat(stepF).includes(RULING) && /missed them/.test(stepF) && /9:00 PM in a normal week/.test(stepF));
A("the office's door still forces past the hour, and its comment says so", stepF.includes("forced past the reminder hour (v5.56; the 24-hour window before it)")
  && stepF.includes("const availability = await availabilityReminder(w.season, w.games, w.teamById, w.cfg, new Date(), dry, true, errors, unconfigured);"));
A("the rulings in step F are kept: the lineup ask an hour after the deadline, and fixed game times (Q41)",
  sched.includes("/* Commissioner's ruling (2026-09-22): the office asks for lineups ONE HOUR after availability") && sched.includes("v3.57 (Q41, commissioner: \"game times will always stay the same\")"));
A("the off switch is unchanged", sched.includes("if ([\"off\", \"0\", \"false\", \"no\", \"paused\"].includes(sw)) return `paused (app_config.availability_reminder_enabled=${sw})`;"));
const added = stepF.split("\n").filter((l) => /v5\.56|availability_unanswered|availability_reminder_at|You, Your week/.test(l));
A("no dashes in the lines this change wrote", added.length > 5 && !added.some((l) => DASHES.test(l)), added.find((l) => DASHES.test(l)));

console.log("\n# 3. Rule 5.1 and the changelog");
const ctx = { CG: { ROUTES: {}, AFTER: {} } }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const RENDER = R("src/live/part5b_public2.js").match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/g) || [];
A("the live renderer is found once", RENDER.length === 1);
vm.runInContext(RENDER[0] || "", ctx);
const book = ctx.CG.rulebookForFormat(ctx.CG.CONTENT.rulebook, "basic");
const secs = book.chapters.flatMap((ch) => ch.sections);
const p51 = (secs.find((s) => s.id === "5.1") || { paragraphs: [] }).paragraphs.join(" ");
const all = JSON.stringify(book.chapters);
A("the rendered Rule 5.1 names the 9:00 PM reminder, the evening before, every game answered", p51.includes(NEW_51));
A("...and the 24-hour sentence is gone from every chapter", !all.includes(OLD_51) && !/Twenty-four \(24\) hours before the availability deadline/.test(JSON.stringify(ctx.CG.CONTENT.rulebook.chapters)));
A("...the deadline itself is unchanged (7:30 PM Eastern on the week's first game day)", /no later than 7:30 PM Eastern Time on the day the game-week’s first games are played/.test(p51));
A("...and so is the nudge when the deadline passes",
  /* v6.08 (the full audit, 2026-12-22): the nudge is unchanged, and the sentence now names who it reaches (no answer at all for the week, the limit v5.56 recorded) */
  p51.includes("When the availability deadline passes, the league office notifies every rostered player who has answered none of the club's games that week"));
const e = (ctx.CG.CONTENT.rulebook.changelog || []).find((x) => x.version === "5.56"), ej = JSON.stringify(e || {});
A("the 5.56 entry, dated 2026-12-14, names Tuesday at 9:00 PM", !!e && e.dateIso === "2026-12-14" && /9:00 PM/.test(e.summary || "") && /Tuesday/.test(e.summary || ""), e);
A("...says partly answered players are tagged too, and what stays (Rule 5.1)",
  Array.isArray(e && e.items) && e.items.length >= 2 && /some of/.test(ej) && /Rule 5\.1/.test(ej) && /deadline passes/.test(ej));
A("...in plain words: no dashes, no gendered pronouns, no code names",
  !DASHES.test(ej) && !GENDERED.test(ej) && !/(availability_|_at\b|sbRpc|rpc|app_config|scheduler|step F)/i.test(ej), ej.slice(0, 300));
const s2c = { window: {} }; vm.createContext(s2c); vm.runInContext(R("src/s2/js/rulebook.js"), s2c);
const s2rb = (s2c.window.S2 && s2c.window.S2.RB) || {};
const s2e = (s2rb.changelog || []).find((x) => x.version === "5.56");
A("the Season 2 site's rulebook carries the 5.56 entry as the live book has it", !!e && !!s2e && s2e.dateIso === e.dateIso && s2e.summary === e.summary, s2e);
A("...and the new Rule 5.1 sentence, not the old one", JSON.stringify(s2rb.chapters || []).includes(NEW_51) && !JSON.stringify(s2rb.chapters || []).includes(OLD_51));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log(fail + " FAILED"); process.exit(1); }
