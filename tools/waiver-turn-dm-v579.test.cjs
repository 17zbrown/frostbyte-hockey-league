/* v5.79 (2026-12-17): when a Season 2 waiver turn opens, the club's Owner, GM and AGM get a Discord DM as well as the site
   notice. Commissioner, 2026-12-17, asked whether each club's management is notified when it is their turn on a waiver: it
   was told on the site only (club_notify with p_room false writes bells and nothing else), and on the first live waiver
   UTA's turn lapsed with all three bells unread. Answers, asked with the exact text shown: "Approve as written", "Send at
   once" (a turn that opens in the quiet hours DMs when it opens), "Keep the line" (the last club is told the player joins
   the training camp pool), and "Yes, DM that club once" (the turn open when this shipped).
   The behavior was proved on the live database by the record's rolled-back rehearsal (T1 to T7) and the apply; this file
   pins what a later change could break without anyone noticing:
   1. The record follows the database change protocol: the guard on the definition it was written against, the full exact
      anchor asserted once, the self-checks, the grants, the rehearsal and the apply recorded.
   2. The DM: the approved text word for word, one per distinct seat, through the market DM lane (_market_dm), the link
      wrapped, never the club's room or a channel, no quiet-hours hold, the last club's line.
   3. The one DM for the turn open when it shipped: every open waiver held FOR UPDATE, a running turn only.
   4. The bot's DM lane still sends with no link preview and pings nobody.
   5. Rule S2.5 in the rendered book and the Season 2 site's copy, and the changelog entry, found by its version. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

const rec = R("sql/2026-12-17-waiver-turn-dm-v579.sql"), reh = R("sql/2026-12-17-waiver-turn-dm-v579.rehearsal.sql");
const sqlOf = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");
const fn = rec.slice(rec.indexOf("create function public._market_waiver_turn_dm(p_waiver uuid)"), rec.indexOf("end $function$;") + 15);

console.log("1. The database change protocol");
A("the guard refuses any live _market_waiver_advance but the one v5.34 left (md5), so the file fails on a second run",
  rec.includes("if v_md5 <> 'a37195f79bb6a5b83b9788b075fbb05a' then") && rec.indexOf("do $guard$") < rec.indexOf("create function public._market_waiver_turn_dm"));
A("the patch anchors on the full exact text of the site notice's end and the return, and raises unless it is found once",
  rec.includes("        null, 'camp', null, null, false);\n      return;$a$;") && rec.includes("if n <> 1 then raise exception 'v5.79: _market_waiver_advance anchor found % times', n; end if;")
  && rec.includes("execute replace(v_def, a, b);"));
A("...and it adds one line, the call, right after the turn's club_notify, before the return",
  rec.includes("        null, 'camp', null, null, false);\n      /* v5.79 (commissioner, 2026-12-17): and by Discord DM to each of those seats, as the turn opens, at night too */\n      perform public._market_waiver_turn_dm(v_w.id);\n      return;$b$;"));
A("the helper is SECURITY DEFINER with an empty search_path, every name schema-qualified, and no client role may execute it",
  fn.includes(" security definer\n set search_path to ''") && rec.includes("revoke all on function public._market_waiver_turn_dm(uuid) from public, anon, authenticated;")
  && !/\bfrom (market_waivers|teams|profiles)\b/.test(fn) && !/perform _market_dm\(/.test(fn));
A("the self-checks raise when the call is not in once, the site notice moved, the DM is not the DM lane or a client may execute it",
  rec.includes("raise exception 'v5.79 check: _market_waiver_advance does not call the DM exactly once';") && rec.includes("raise exception 'v5.79 check: the site notice moved';")
  && rec.includes("raise exception 'v5.79 check: the DM is not the market DM lane with its wrapped link, or it posts somewhere else';")
  && rec.includes("raise exception 'v5.79 check: a helper is not SECURITY DEFINER, or a client role may execute one';"));
A("the rehearsal carries the record byte for byte, opens a transaction and ends in an uncaught raise (no exception handler anywhere)",
  reh.includes(rec.slice(0, rec.indexOf("end $now$;") + 10)) && /^begin;$/m.test(reh) && reh.trim().endsWith("end $t$;")
  && reh.includes("raise exception 'REHEARSAL OK: T1 T2 T3 T4 T5 T6 T7") && !/\bexception\s+when\b/i.test(sqlOf(reh)) && !/\bcommit\b/i.test(sqlOf(reh)));
A("the record says how the rehearsal went and that the migration was applied, with the audit at zero rows",
  rec.includes("Result: REHEARSAL OK: T1 T2 T3 T4 T5 T6 T7.") && rec.includes("Applied as migration v579_waiver_turn_dm") && rec.includes("tools/sql/grant-audit.sql returned zero rows."));

console.log("\n2. The DM");
const TEXT = [
  "v_text := 'Your club''s turn on waivers: the ' || coalesce(v_club, 'club') || ' may claim ' || coalesce(v_name, 'a player')",
  "    || ' (' || public._pos_word(v_w.position) || ', ' || public._money(v_w.salary) || '), waived by the ' || coalesce(v_from, 'club')",
  "    || ', until ' || v_when || '. A claim wins at once and needs an open roster spot, cap room for the salary and the Season 2 minimums. Your club may also pass. '",
  "    || case when v_w.turn_idx < cardinality(v_w.turn_order) then 'After your turn the offer moves to the next club in the waiver order.'",
  "            else 'Your club is the last in the waiver order: if it does not claim them, they join the training camp pool.' end",
  "    || ' Claim or pass on the Training camp page: <https://chelgamingleague.com/#/camp>';"].join("\n");
A("the text is the one the commissioner approved, word for word, the last club's line kept (\"Keep the line\")", count(fn, TEXT) === 1);
A("...the rehearsal proved it renders exactly that, for the turn open when it ran (T1)",
  rec.includes("Your club's turn on waivers: the Panthers may claim Themay7 (C, $0.75M), waived by the Blues, until Thu, Dec 17,\n      2:51 PM ET. A claim wins at once and needs an open roster spot, cap room for the salary and the Season 2 minimums."));
A("the deadline is the turn's end in Eastern Time, in the format the site notice uses",
  fn.includes("v_when := to_char(v_w.turn_ends_at at time zone 'America/New_York', 'Dy, Mon FMDD, FMHH12:MI AM') || ' ET';")
  && R("sql/2026-12-11-season2-rules-v534.sql").includes("v_when := to_char(v_end at time zone 'America/New_York', 'Dy, Mon FMDD, FMHH12:MI AM') || ' ET';"));
A("the player's name loses < and >, as the site notice's does, so it cannot break the wrapped link or form a mention",
  fn.includes("select replace(replace(coalesce(nullif(p.gamertag, ''), p.display_name, 'a player'), '<', ''), '>', '') into v_name"));
A("one DM to each distinct seat holder of the club on turn (Owner, GM, AGM), as club_notify gives one bell each",
  fn.includes("perform public._market_dm(s.id, v_text)\n     from (select distinct x.id from public.teams t, unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) x(id)\n            where t.id = v_team and x.id is not null) s;"));
A("it goes through the market DM lane only: no club_notices row, no channel post, no direct discord_dms write, no bell of its own",
  !/club_notices|notify_discord|discord_http_post|create_notification|club_notify|insert into/.test(sqlOf(fn)));
A("the market DM lane still queues only for a member with a Discord link (a seat without one keeps the bell)",
  R("sql/2026-11-24-s2-waivers-v458.sql").includes("select p.id, p.discord_id, 'market', left(p_text, 1900) from public.profiles p\n   where p.id = p_profile and p.discord_id is not null"));
A("it is sent when the turn opens, at night too (\"Send at once\"): no quiet-hours test or hold anywhere in the DM",
  !/waiver_quiet|_waiver_clock_add|pg_sleep|send_after/.test(sqlOf(fn)) && reh.includes("until Fri, Dec 18, 11:25 AM ET."));
A("a waiver with no open turn is an error, never a silent skip",
  fn.includes("raise exception '_market_waiver_turn_dm: no waiver %', p_waiver;") && fn.includes("raise exception '_market_waiver_turn_dm: waiver % has no open turn (status %, turn %)', p_waiver, v_w.status, v_w.turn_idx;"));
A("the DM's words keep the house rules: no dashes, no spaced hyphens, they/them", !DASHES.test(TEXT) && !/ - /.test(TEXT) && !/\b(he|his|him|she|her)\b/.test(TEXT));

console.log("\n3. The turn open when it shipped");
const now = rec.slice(rec.indexOf("do $now$"), rec.indexOf("end $now$;"));
A("every open waiver is held FOR UPDATE until the commit, so market_tick opens no turn under the old definition meanwhile",
  now.includes("for r in select w.id, w.turn_idx, w.turn_ends_at from public.market_waivers w where w.status = 'open' order by w.waived_at for update loop"));
A("...and only a running turn is DMed; a turn whose clock ran out is left to the next tick, which DMs the next club",
  now.includes("if r.turn_idx > 0 and r.turn_ends_at > clock_timestamp() then\n      perform public._market_waiver_turn_dm(r.id);"));
A("market_tick's sweep still skips a held row, so the lock cannot stall it (SKIP LOCKED)",
  R("sql/2026-12-11-season2-rules-v534.sql").includes("order by x.waived_at for update skip locked"));

console.log("\n4. The bot's DM lane");
const dms = R("bot/dms.mjs");
A("bot/dms.mjs sends a DM through the shared no-link-preview helper and pings nobody",
  dms.includes('import { noLinkPreviews, noLinkPreviewsEdit } from "../shared/discord-links.cjs";')
  && dms.includes("const payload = method === \"POST\" && MSG_CREATE.test(path) ? noLinkPreviews(body)")
  /* v6.11: a DM over Discord's 2,000 characters is cut with an ellipsis and noted (cutText), where it was sliced at
     1,990 with no mark. The pin moved with it. Still one content field, and still no pings. */
  && dms.includes("{ content: cutText(row.content, DM_MAX), allowed_mentions: { parse: [] } }"));

console.log("\n5. The rulebook and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const secOf = (sid) => ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections).find((x) => x.id === sid) || { paragraphs: [] };
const NEW = "divided equally among the clubs in the order: each club has its turn in sequence, and its Owner, General Manager and Assistant General Manager are notified on the site and by Discord message when its turn begins. During its turn a club may claim the player";
const OLD = "is notified on the site when its turn begins";
const s25 = secOf("S2.5").paragraphs.join(" ");
A("Rule S2.5 (rendered, basic format): the club's Owner, GM and AGM are notified on the site and by Discord message when its turn begins", count(s25, NEW) === 1, s25.slice(0, 300));
A("...the site-only wording is gone from the source, the rendered book and the Season 2 site's copy",
  !s25.includes(OLD) && !R("src/live/part3_content.js").includes(OLD) && !R("src/s2/js/rulebook.js").includes(OLD));
A("the Season 2 site's copy of the book carries the new sentence (src/s2/js/rulebook.js)", count(R("src/s2/js/rulebook.js"), NEW) === 1);
A("the changed section keeps the house rules: no dashes, neutral pronouns", !DASHES.test(s25) && !/\b(he|his|him|she|her)\b/.test(s25));
const log = (rb.changelog || []).find((x) => x.version === "5.79"), logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
A("the changelog has a 5.79 entry dated 2026-12-17, its keys in the order the build reads", !!log && log.dateIso === "2026-12-17" && same(Object.keys(log), ["version", "dateIso", "summary", "items"]), JSON.stringify(log && Object.keys(log)));
A("...it says what changed: a Discord message to the Owner, GM and AGM when the club's waiver turn begins, sent at once, the site notice kept, Rule S2.5",
  /Discord/.test(logT) && /Owner/.test(logT) && /AGM|Assistant General Manager/.test(logT) && /turn/.test(logT) && /waiver/.test(logT) && /night/.test(logT)
  && /site/.test(logT) && /Rule S2\.5/.test(logT), logT);
A("...and keeps the house rules: no dashes, no spaced hyphens", !!log && !DASHES.test(logT) && !/ - /.test(logT));

console.log("\n" + pass + "/" + (pass + fail) + " checks passed" + (fail ? "\n" + fail + " FAILED" : ""));
process.exit(fail ? 1 : 0);
