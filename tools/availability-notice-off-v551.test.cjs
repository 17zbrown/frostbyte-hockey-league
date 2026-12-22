/* v5.51 (commissioner, 2026-12-13): "remove the notifications when players set their availability in the team channels.
   That gets to be very spammish." A player's availability answer no longer posts a notice in the club's room. The one
   writer was the v2.72 trigger notify_availability_submitted_trg on public.availability (one club_notices row per answer,
   which the gateway bot posted into the room; the Season 2 site saves each game's answer as its own write, so a week of
   answers posted a notice per game). The trigger and its function are dropped, not paused behind a switch (the record
   says why), and the post-deadline nudge's room line stops promising that a late answer reaches the club.
   Pins the record (the guard, the drop, the anchored patch, the self-checks, the reasons), the draft reverse (the dropped
   definition byte for byte, by md5), the rolled-back rehearsal (both files byte for byte, the uncaught verdict), what
   stays (the 24 hour reminder, the nudge, the bot's 'availability' style, Team HQ's notice list), the rendered rulebook
   (no notice per answer promised; Rule 5.1 still names the reminder and the nudge) and the 5.51 changelog entry.
   No site or bot code changes; nothing is posted to prove it (the rehearsal is the proof).
   Numbering: built and applied as v5.50 (migration v550_availability_notice_off, whose body and the rehearsal's say v5.50);
   a parallel change shipped as v5.50 first, so this ships as v5.51.
   Run: node tools/availability-notice-off-v551.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm"), crypto = require("crypto");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 400))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const GENDERED = /\b(he|his|him|she|her|hers|himself|herself)\b/i;
const md5 = (s) => crypto.createHash("md5").update(s).digest("hex");
const RULING = "remove the notifications when players set their availability in the team channels. That gets to be very spammish.";
const OLD_MD5 = "8e170c59365a88090c0adf1763341a4d";      /* notify_availability_submitted as it was live before this change */
const NUDGE_MD5 = "9bf5a2aae1d9b840dc36f20f829582a7";    /* availability_nudge_tick before this change */
const OLD_LINE = "a late answer reaches you the moment it is filed (Rule 5.1).";
const NEW_LINE = "a late answer shows in Team HQ as soon as it is filed (Rule 5.1).";

const REC = "sql/2026-12-13-availability-notice-off-v551.sql";
const REV = REC.replace(/\.sql$/, ".reverse.sql"), REH = REC.replace(/\.sql$/, ".rehearsal.sql");
const rec = R(REC), rev = R(REV), reh = R(REH);
const code = (s) => s.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
const fwd = rec.slice(rec.indexOf("-- 1) the live function must be the copy the reverse keeps"), rec.indexOf("end $chk$;") + "end $chk$;".length);
const back = rev.slice(rev.indexOf("do $pre$"), rev.lastIndexOf("end $chk$;") + "end $chk$;".length);

console.log("# 1. The ruling and the record");
A("the header quotes the commissioner word for word", rec.replace(/\n-- /g, " ").includes('Commissioner, 2026-12-13: "' + RULING + '"'));
A("the header names what goes: the v2.72 trigger and its function, the only writer", /the trigger notify_availability_submitted_trg \(AFTER INSERT OR UPDATE ON public\.availability\) and its\n-- function public\.notify_availability_submitted\(\), from v2\.72/.test(rec)
  && rec.includes("The trigger was the only writer"));
A("it says why removed and not switched, in three reasons", rec.includes("Removed, not paused behind a switch (v5.44 paused the game-night post with app_config.game_night_post_enabled):")
  && /1\. The commissioner asked for it to be removed/.test(rec) && /2\. Every switch the jobs read takes a missing row as on/.test(rec) && /3\. Nothing needs it/.test(rec));
A("it names what stays: the 24 hour reminder, the nudge, the stamp, every other club notice, the bot's style",
  /the reminder in each club's room 24 hours before the availability deadline/.test(rec) && rec.includes("the post-deadline nudge, public.availability_nudge_tick")
  && rec.includes("stamp_availability_trg") && rec.includes("every other club notice") && rec.includes("which the nudge's room line still posts with"));
A("past notices are left alone, the commissioner's call", rec.includes("Past notices stay in club_notices and in the rooms: deleting them is the commissioner's call."));
const c = code(fwd);
A("the guard: the live function must match the reverse's copy by md5 before anything drops",
  c.includes("declare v_md5 text := md5(pg_get_functiondef('public.notify_availability_submitted()'::regprocedure));") && c.includes("if v_md5 <> '" + OLD_MD5 + "' then")
  && c.indexOf("end $guard$;") < c.indexOf("drop trigger"));
A("the drop: the trigger, then the function, each named exactly and failing loud if missing (no if exists)",
  c.includes("drop trigger notify_availability_submitted_trg on public.availability;\ndrop function public.notify_availability_submitted();") && !/drop\s+(trigger|function)\s+if\s+exists/i.test(c));
A("the patch anchors the nudge's whole room line, asserts exactly one match, and swaps only the last clause",
  c.includes("a text := $a$          v_label || ' closed with no answer from ' || v_p.names || '. Each has been told on the site and by Discord DM; " + OLD_LINE + "',$a$;")
  && c.includes("b text := $b$          v_label || ' closed with no answer from ' || v_p.names || '. Each has been told on the site and by Discord DM; " + NEW_LINE + "',$b$;")
  && c.includes("if n <> 1 then raise exception 'v5.50: availability_nudge_tick anchor found % times', n; end if;"));
A("self-checks: gone, the stamp the only trigger, no notifying trigger, no writer or promise left, the nudge's line once, its room line and bell kept, no client grant",
  c.includes("raise exception 'v5.50 check: the availability notice trigger or its function is still there';")
  && c.includes("tgname = 'stamp_availability_trg' and tgenabled = 'O'") && c.includes("p.prosrc ~* '(club_notices|club_notify|create_notification|discord|http_post|notify_)'")
  && c.includes("p.prosrc ~ 'Availability (in|updated): ' or p.prosrc ~* 'late answer reaches you'")
  && c.includes("if (length(d) - length(replace(d, s, ''))) / length(s) <> 1 then")
  && c.includes("position('perform public.club_notify(v_p.team_id, ''availability'',' in d) = 0")
  && c.includes("has_function_privilege('anon', 'public.availability_nudge_tick()', 'EXECUTE')"));
A("no exception handler in the record (a caught error would commit what came before)", !/exception\s+when/i.test(c));
A("the rehearsal is recorded, every tag and the verdict", rec.includes("Result: REHEARSAL OK: T0 T1 T2 T3 T4 T5 T6.") && /one transaction on the live database, rolled back by a closing raise/.test(rec));
A("applied, and the grant audit returned zero rows", /Applied as migration v550_availability_notice_off, 2026-12-13 18:02 UTC/.test(rec) && rec.includes("tools/sql/grant-audit.sql returned zero rows."));
A("no em or en dashes and no gendered pronouns in the three files", !DASHES.test(rec + rev + reh) && !GENDERED.test(rec + rev + reh));

console.log("\n# 2. The draft reverse keeps the dropped function byte for byte");
const kept = (rev.match(/\n(CREATE OR REPLACE FUNCTION public\.notify_availability_submitted\(\)\n[\s\S]*?\nend \$function\$\n);\n/) || [])[1] || "";
A("the kept definition's md5 is the one the forward guard required of the live function", md5(kept) === OLD_MD5, md5(kept));
A("it is the per-answer notice (its two titles, kind availability, the club's room)", kept.includes("'Availability in: '") && kept.includes("'Availability updated: '")
  && kept.includes("insert into public.club_notices(team_id, kind, title, body, actor_profile_id, link_view, link_param)") && kept.includes("values (v_team, 'availability', v_label,"));
A("a draft, never applied by this release, and refusing to run while the notice stands", /^-- v5\.51 REVERSE \(DRAFT, not applied, 2026-12-13\)/.test(rev)
  && rev.includes("raise exception 'v5.50 reverse: the availability notice is still there, so there is nothing to reverse';") && rev.indexOf("do $pre$") < rev.indexOf("CREATE OR REPLACE FUNCTION"));
A("no client grant on the restored trigger function, then the trigger as it was", rev.includes("revoke all on function public.notify_availability_submitted() from public, anon, authenticated;")
  && rev.includes("create trigger notify_availability_submitted_trg after insert or update on public.availability\n  for each row execute function public.notify_availability_submitted();"));
A("the nudge's old sentence comes back by the forward pair, swapped", rev.includes("a text := $b$          v_label || ' closed with no answer from ' || v_p.names || '. Each has been told on the site and by Discord DM; " + NEW_LINE + "',$b$;")
  && rev.includes("b text := $a$          v_label || ' closed with no answer from ' || v_p.names || '. Each has been told on the site and by Discord DM; " + OLD_LINE + "',$a$;"));
A("its checks: the same md5, the trigger enabled, the old sentence back", rev.includes("<> '" + OLD_MD5 + "' then") && rev.includes("tgname = 'notify_availability_submitted_trg' and tgenabled = 'O'") && rev.includes("position('" + OLD_LINE + "' in"));

console.log("\n# 3. The rehearsal: both files byte for byte, rolled back by an uncaught raise");
A("it holds the record's SQL byte for byte", fwd.length > 2000 && reh.includes(fwd));
A("it holds the reverse's SQL byte for byte, after the record's", back.length > 2000 && reh.includes(back) && reh.indexOf(fwd) < reh.indexOf(back));
A("T1 proves the probe sees the notice before the drop (one Availability in, one Availability updated)", reh.indexOf("do $t1$") < reh.indexOf(fwd)
  && reh.includes("title like 'Availability in: %') <> 1") && reh.includes("title like 'Availability updated: %') <> 1"));
A("T2 and T3 after it: three answers, then the member's own upsert through RLS (the Season 2 site's write), write nothing",
  reh.includes("if n <> 2 then raise exception 'T2 failed: after v5.50 three answers wrote % notices', n - 2; end if;") && reh.includes("set local role authenticated;")
  && reh.includes("on conflict (season_id, profile_id, week_key) do update set nights = excluded.nights;") && reh.includes("'T3 failed: the member''s upsert wrote % notices'"));
A("T4 proves the nudge changed by its one sentence only (the old md5 with the sentence put back)", reh.includes("<> '" + NUDGE_MD5 + "' then\n    raise exception 'T4 failed"));
A("T5 proves a roster move still writes its room notice (club_notify)", reh.includes("perform public.club_notify(t, 'roster', 'v5.50 rehearsal probe'"));
A("T6 proves the reverse brings it back", reh.indexOf(back) < reh.indexOf("do $t6$") && reh.includes("'T6 failed: after the reverse a change wrote % notices'"));
A("it ends in the uncaught verdict, with no exception handler anywhere", /do \$v\$\nbegin\n  raise exception 'REHEARSAL OK: T0 T1 T2 T3 T4 T5 T6';\nend \$v\$;\s*$/.test(reh) && !/exception\s+when/i.test(reh));
A("no id written and nothing printed", !/'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'/.test(reh) && !/raise (notice|info|log|warning)/i.test(reh));

console.log("\n# 4. Nothing else writes it; what the clubs keep still posts");
const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const srcFiles = ["src/live", "src/s2/js", "jobs", "edge", "bot", "shared", "netlify/functions"].flatMap(walk).filter((f) => /\.(c|m)?js$/.test(f));
const writers = srcFiles.filter((f) => /Availability (in|updated): /.test(R(f)));
A("no site, job, bot or function file writes the per-answer notice (" + srcFiles.length + " files)", srcFiles.length > 60 && writers.length === 0, writers);
const creators = fs.readdirSync(path.join(ROOT, "sql")).filter((f) => f.endsWith(".sql") && !/\.(rehearsal|reverse)\.sql$/.test(f))
  .filter((f) => /create\s+(or\s+replace\s+)?function\s+public\.notify_availability_submitted\b|create\s+trigger\s+notify_availability_submitted_trg\b/i.test(R("sql/" + f)));
A("no applied record creates the trigger or its function (the v2.72 record kept a header only), so the drop is the last word", creators.length === 0, creators);
const sched = R("jobs/discord-scheduler.js");
/* v5.56 moved the reminder to 9:00 PM Eastern the evening before the deadline and gave the step its own try; it still runs */
A("the reminder in each club's room stays: step F runs, its switch unchanged",
  sched.includes("try { sum.availability = await availabilityReminder(season, games, teamById, cfg, now, dry, forceRun === \"availability\", sum.errors, sum.unconfigured); }")
  && sched.includes("if ([\"off\", \"0\", \"false\", \"no\", \"paused\"].includes(sw)) return `paused (app_config.availability_reminder_enabled=${sw})`;"));
const cn = R("bot/club-notices.mjs");
A("the bot keeps its 'availability' style: the nudge's room line still posts with that kind", /\n  availability: \{ colour: 0x0CA678, icon: "/.test(cn) && cn.includes('row.kind === "availability" ? "lineups"'));
const hq = R("src/s2/js/pages/hq.js");
A("Team HQ's club notice list promises no availability notice (it lists roster moves, waivers, claims and trades)",
  hq.includes("p: \"Every roster move, waiver, claim and completed trade, as the league posts it in \"") && !/Club notices[^\n]*availab/i.test(hq));
A("the privacy pages' promise holds: availability is seen by the club's management and league staff only",
  R("src/live/part_live.js").includes("Availability is visible only to your club's management and league staff.")
  && R("src/s2/js/pages/office.js").includes("\"Availability is visible only to your club's management and league staff."));

console.log("\n# 5. The rulebook as it renders, and the changelog (5.51)");
{
  const ctx = { CG: { ROUTES: {}, AFTER: {} } }; vm.createContext(ctx);
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  const RENDER = R("src/live/part5b_public2.js").match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/g) || [];
  A("the live renderer is found once", RENDER.length === 1);
  vm.runInContext(RENDER[0] || "", ctx);
  const book = ctx.CG.rulebookForFormat(ctx.CG.CONTENT.rulebook, "basic");
  const paras = book.chapters.flatMap((ch) => ch.sections).flatMap((s) => s.paragraphs || []);
  const p51 = (book.chapters.flatMap((ch) => ch.sections).find((s) => s.id === "5.1") || { paragraphs: [] }).paragraphs.join(" ");
  /* v5.56: the reminder now goes out at 9:00 PM Eastern the evening before (it was 24 hours before the deadline) */
  A("Rule 5.1 still names the reminder in each club's room, at 9:00 PM Eastern the evening before (v5.56)",
    p51.includes("At 9:00 PM Eastern Time on the day before the game-week’s first game day (Tuesday in a normal week), the league office posts a reminder in each club’s room naming, by mention, each player who has not answered every one of the club’s games that week."));
  A("Rule 5.1 still names the nudge when the deadline passes, to the player and the club's front office",
    /* v6.08 (the full audit, 2026-12-22): the notice goes to a player with no answer at all for the week (availability_missing), and the sentence now says so */
    p51.includes("When the availability deadline passes, the league office notifies every rostered player who has answered none of the club's games that week, on the site and by Discord message, and notifies the front office of the player's club."));
  const promise = paras.filter((p) => /availab/i.test(p) && /(submits|sets|changes|enters|answers)[^.]*availability[^.]*(room|channel|told|notif)|(room|channel)[^.]*(is told|is notified)[^.]*availab/i.test(p));
  A("no rendered rule promises the club a notice when a player answers", promise.length === 0, promise);
  const e = (ctx.CG.CONTENT.rulebook.changelog || []).find((x) => x.version === "5.51"), ej = JSON.stringify(e || {});
  A("the 5.51 changelog entry, dated 2026-12-13, says an answer no longer posts in the club's Discord room",
    !!e && e.dateIso === "2026-12-13" && /availability/i.test(e.summary || "") && /Discord room/.test(e.summary || "") && Array.isArray(e.items) && e.items.length >= 2, e);
  A("...and that the 24 hour reminder and the line after the deadline stay (Rule 5.1)", /24 hours before/.test(ej) && /deadline passes/.test(ej) && /Rule 5\.1/.test(ej));
  A("...in plain words: no dashes, no gendered pronouns, no code names", !DASHES.test(ej) && !GENDERED.test(ej) && !/(notify_|club_notices|trigger|_tick|app_config)/.test(ej));
  /* v5.52: read by version in the Season 2 copy, not by its header, which every later release moves (the v5.51 check
     pinned the header and failed the suite at v5.52) */
  const s2c = { window: {} }; vm.createContext(s2c); vm.runInContext(R("src/s2/js/rulebook.js"), s2c);
  const s2e = ((s2c.window.S2 && s2c.window.S2.RB && s2c.window.S2.RB.changelog) || []).find((x) => x.version === "5.51");
  A("the Season 2 site's rulebook carries the 5.51 entry as the live book has it", !!e && !!s2e && s2e.dateIso === e.dateIso && s2e.summary === e.summary, s2e);
}

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log(fail + " FAILED"); process.exit(1); }
