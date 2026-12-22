/* v5.57 (2026-12-13): the Inbox keeps what a member has read, on every device, and lets a member remove an item from their
   own view. Commissioner, 2026-12-13: "Fix the site inbox and allow messages to be deleted from view, and the mark all as
   read button seems to allow old messages to appear as unread after a next load or something. Can you double check the
   inbox functions to make sure it works properly?"
   Pins the database record (sql/2026-12-13-inbox-read-hide-v557.sql: notifications.hidden_at, public.inbox_marks, the three
   doors inbox_read, inbox_hide and inbox_read_all, the member-delete door's lists, the seed of the cases members had read,
   the self-checks) and its rehearsal, carried byte for byte, and the second record (sql/2026-12-13-inbox-hide-bounds-v557.sql,
   from a second review of v5.57: a removal never stops short of the member's own newest part, and an Undo puts back the
   bound its removal replaced) and its rehearsal, the third record (sql/2026-12-13-inbox-hide-floor-v557.sql, from a
   third review: the floor stops before a part the member has not read, an Undo over no bound leaves none, and a member's
   own withdrawal moves their read mark) and its rehearsal, and the fourth record (sql/2026-12-13-inbox-own-decisions-v557.sql,
   from a fourth review: who made each decision is kept, decided_by, and a decision the member or the filer made is never
   an answer to them, so a withdrawal moves no mark now; the league dates every message a page writes) and its rehearsal,
   the fifth record (sql/2026-12-14-inbox-decider-set-null-v557.sql, from a fifth review: deleting the account that
   decided a case clears decided_by, as its foreign key says) and its rehearsal, and the sixth record
   (sql/2026-12-14-inbox-delete-door-decider-v557.sql, from a sixth review: the member-delete door sorts decided_by, which
   the fourth record added and the door refused every deletion over) and its rehearsal;
   RUNS the game importer's recap step (a re-import corrects a recap in place
   and never sends a read one again; a step that fails is said in the import's warnings, naming itself) and the page's
   microsecond clock (S2.us); pins the page (js/core.js:
   the bell only opens the Inbox; js/live.js: removed alerts left out of every read and count, the keyset page, the
   member's marks, Realtime for messages and for an alert read elsewhere, a read crossed by the member's own change read
   again; js/inbox.js: each read and removal through its door, Undo, Mark all read through inbox_read_all, a case dated by
   its decision; the second review's fixes beside the first's: the open item found once removed, the toast's Undo from the
   keyboard), RUNS the bell's reads against a stand-in database in the orders the reviews found, and (sixth review) who
   the member is when a sign-in lookup is refused and when another member signs in over them (5b), the Inbox's floor, its
   error boxes and its Try again (5c), removals that overlap, run with js/core.js's own toast and Ctrl+Z and js/pages/hq.js's
   own repaint and focus keeping (5d), and (seventh review) a reply or a withdrawal sent while a removal waits on its read,
   an Undo, a read or a removal that lands after another member signed in on the browser (5d), a write made while another
   member's sign-in is stored, the seat lookup refused on a page load, and what a sign-out forgets (5b), pins grant-audit
   check 4b's list and check 14 whole (a foreign key to profiles in none of the three lists the member-delete door's own
   test reads; seventh review), and (eighth review) the member each write names and the page drawn for (5b), the sheets
   that close and the waits that end at a change of member (5b, 5d), writes queued behind another built after another
   member signed in, and an Undo after a sign-out (5d), and (ninth review) the new member's own replies, withdrawals, edits
   and deletions before their page is drawn, landings after a change of member, reads and a Mark all read queued across
   one, stacked sheets closed and inert, a draw that throws, and a member's own kept survey draft (5b, 5d), and (tenth review)
   a draw that throws after the shell or on a page load, a page's rows redrawn before the page is drawn for a new member,
   a sheet still sliding out at a change of member (S2.sheet run as written), the ban screen's appeal, and the success
   toasts and sheet closes of the new member's own writes (5b, 5d), and (eleventh review) a sign-out while a sheet slides
   out, a sheet closed by code mid-drag, by a change of page or before the first sign-in landed, the windows opened in the
   seconds before a new member's page is drawn, and the member each Inbox window names (5b, 5d), and (twelfth review) a
   change of page through the hashchange handler as written, an address resolved in place, the seconds after a sign-out,
   and hq.js's own sheet wrapper (5b, 5d), and (thirteenth, fourteenth and fifteenth reviews) a page
   load, a sign-out, a change of hands, a token refresh, a sign-in during the first run (INITIAL_SESSION), a burst, sign-ins
   folded into a running one, S2.refreshViewer, a window whose close throws and an apply that throws at once run through
   js/live.js's own boot, onAuth, run, apply, repaint and write door in one scope, the league's re-read held open, every
   Season 2 slice run strict (5b), and (sixteenth review) the first member signing back in, a second sign-out, a sign-out
   on another tab during the first run, events landing while the new member's lookups are out, S2.refreshViewer for the
   member shown, the bell's switch throwing at a change of hands, a page's onClose that throws in the hashchange walk, and
   the bell and the ban screen run with the page's member bound (5b),
   Rule 1.3 as the book renders it in both formats, and the changelog entry, found by version. The Inbox's behavior in a browser is tools/ui/live.test.cjs ("v5.57: the Inbox keeps what was read and
   removed, on every load") and tools/ui/you.test.cjs ("Inbox: Mark all read is kept by the league (inbox_read_all)").
   Run: node tools/inbox-read-hide-v557.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
/* v5.57 (fifteenth review of v5.57): every Season 2 script runs in strict mode (each opens with "use strict"), so each
   slice this test runs does too. A slice run sloppy took an assignment to an undeclared name as a new global where the
   browser throws: a throw in S2.layer.closeFor at a sign-out passed every check, and in a browser it left sign-in stuck */
const STRICT = "\"use strict\";\n";
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + more + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const HANDLER = /exception\s+when\s+[a-z_]+/i;   /* a handler, not a self-check's own search for one */
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/* the code alone: a comment may name what a change retired (the rule is never delete a comment that records a trap) */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/[^\n]*/g, "$1");
const body = (src, head) => { const i = src.indexOf(head); const j = src.indexOf("end $function$;", i); return i >= 0 && j > i ? src.slice(i, j) : ""; };

console.log("1. The record (applied as v555_inbox_read_hide)");
const sql = R("sql/2026-12-13-inbox-read-hide-v557.sql");
const prose = sql.slice(0, sql.indexOf("\n-- 1. the alerts")).replace(/\n-- ?/g, " ");
A("the header quotes the commissioner and names the four reasons old items came back unread",
  prose.includes('"Fix the site inbox and allow messages to be deleted from view, and the mark all as read button seems to allow old messages to appear as unread after a next load or something. Can you double check the inbox functions to make sure it works properly?"')
  && prose.includes("Mark all read wrote only notifications.read") && prose.includes("Opening an alert in the Inbox was never saved")
  && prose.includes("the page read updated_at as the decision's time; decided_at is that time") && prose.includes("were deleted and sent again on every re-import of the game"));
A("the record names no member (the repository is public) and keeps the house writing rules", !UUID.test(sql) && !DASHES.test(sql));
A("hidden_at: a removed alert stays on record", /alter table public\.notifications add column hidden_at timestamptz;/.test(sql));
A("inbox_marks: one row per member and item; a case or a conversation only; RLS on; every API role revoked, then the owner's read alone",
  sql.includes("unique (profile_id, kind, ref)") && sql.includes("kind text not null check (kind in ('case', 'dm')),")
  && sql.includes("profile_id uuid not null references public.profiles(id) on delete cascade,")
  && sql.includes("alter table public.inbox_marks enable row level security;") && sql.includes("revoke all on table public.inbox_marks from public, anon, authenticated;")
  && sql.includes("grant select on table public.inbox_marks to authenticated;")
  && sql.includes('create policy "member reads own inbox marks" on public.inbox_marks for select using (profile_id = (select auth.uid()));')
  && !/grant (insert|update|delete|all)[^;]*inbox_marks/i.test(sql));
/* review of v5.57: Realtime sends a deletion to every listener on a table, unchecked by RLS, with the row's key; a
   conversation's ref names the other member, so the key is a row id of the mark's own */
A("...keyed by a row id of its own, so a deletion's Realtime event names no member, and on Realtime after the seed, guarded",
  sql.includes("  id uuid primary key default gen_random_uuid(),\n  profile_id uuid not null") && !/primary key \(profile_id/.test(sql)
  && sql.indexOf("-- 6. Realtime") > sql.indexOf("-- 5. the cases members had read")
  && sql.includes("if not exists (select 1 from pg_publication_tables t where t.pubname = 'supabase_realtime' and t.schemaname = 'public' and t.tablename = 'inbox_marks') then\n    alter publication supabase_realtime add table public.inbox_marks;"));const rd = body(sql, "create or replace function public.inbox_read("), hd = body(sql, "create or replace function public.inbox_hide("), ra = body(sql, "create or replace function public.inbox_read_all(");
A("the three doors: SECURITY DEFINER, an empty search_path, no exception handler, signed-in members only",
  [rd, hd, ra].every((b) => b.length > 500 && /\n security definer\n set search_path to ''\n/.test(b) && !HANDLER.test(b)
    && b.includes("if v_me is null then raise exception 'Sign in with Discord first.' using errcode = '42501'; end if;")));
A("...revoked from every API role and granted to authenticated alone",
  ["inbox_read(text, uuid, timestamptz)", "inbox_hide(text, uuid, boolean, timestamptz)", "inbox_read_all(timestamptz, timestamptz, jsonb)"].every((f) =>
    sql.includes("revoke all on function public." + f + " from public, anon, authenticated;") && sql.includes("grant execute on function public." + f + " to authenticated;"))
  && !/grant execute on function public\.inbox_[a-z_]+\([^)]*\) to (anon|public)/.test(sql));
A("every UPDATE the doors and the seed run names its rows (pg_safeupdate refuses an unqualified one through the API)",
  (sql.match(/\bupdate public\.[a-z_]+ [a-z] set[\s\S]*?;/g) || []).every((u) => /\bwhere\b/.test(u)) && (sql.match(/\bupdate public\./g) || []).length === 8);
A("inbox_read: an alert of the member's own; a conversation up to the newest message the page showed; a case the member may see, with their own alerts about it",
  rd.includes("update public.notifications x set read = true where x.id = p_ref and x.profile_id = v_me and not x.read;")
  && rd.includes("raise exception 'That alert is not in your Inbox.' using errcode = 'P0002';")
  && rd.includes("where m.recipient_id = v_me and m.sender_id = p_ref and m.read_at is null and m.created_at <= p_through;")
  && rd.includes("if not public.can_see_request(p_ref) then raise exception 'That case is not in your Inbox.' using errcode = 'P0002'; end if;")
  && rd.includes("on conflict (profile_id, kind, ref) do update set read_through = greatest(k.read_through, excluded.read_through), updated_at = now();")
  && rd.includes("where x.profile_id = v_me and x.link_param = p_ref::text and not x.read and x.created_at <= p_through;"));
A("...a read already made answers 0, never a refusal, and a case or a conversation without its bound is refused",
  rd.includes("changed: 0 means it was read already, never a refusal") && rd.includes("'A conversation is read up to its newest message, and none was named.'")
  && rd.includes("'A case is read up to its newest answer, and none was named.'"));
A("inbox_hide: removing reads what it removes; Undo leaves it read; a conversation or a case returns when something newer arrives",
  hd.includes("update public.notifications x set hidden_at = case when p_hide then now() end, read = (x.read or p_hide)")
  && hd.includes("values (v_me, p_kind, p_ref, case when p_hide then p_through end, case when p_hide and p_kind = 'case' then p_through end)")
  && hd.includes("if p_hide and p_through is null then raise exception")
  && hd.includes("if p_kind = 'case' and not public.can_see_request(p_ref) then raise exception 'That case is not in your Inbox.'")
  && hd.includes("raise exception 'That conversation is not in your Inbox.' using errcode = 'P0002';")
  && hd.includes("A conversation or\n   a case is removed up to p_through, the newest item the page showed: anything newer brings it back."));
A("...a removal keeps the later of two bounds (a stale tab never brings an item back with nothing new), and Undo clears it (the first record; the second, 1b, replaces inbox_hide)",
  hd.includes("on conflict (profile_id, kind, ref) do update set hidden_through = case when p_hide then greatest(k.hidden_through, excluded.hidden_through) end,"));
A("inbox_read_all: alerts and messages up to the newest the page holds, each case up to its newest answer, a case out of sight skipped, at most 500",
  ra.includes("update public.notifications x set read = true where x.profile_id = v_me and not x.read and x.created_at <= p_alerts_through;")
  && ra.includes("update public.direct_messages m set read_at = now() where m.recipient_id = v_me and m.read_at is null and m.created_at <= p_dms_through;")
  && ra.includes("if not public.can_see_request(v_id) then v_s := v_s + 1; continue; end if;")
  && ra.includes("if jsonb_array_length(v_cases) > 500 then raise exception") && ra.includes("return jsonb_build_object('alerts', v_a, 'dms', v_d, 'cases', v_c, 'skipped', v_s);"));
const patch = sql.slice(sql.indexOf("-- 4. the member-delete door"), sql.indexOf("-- 5. the cases members had read"));
A("the member-delete door lists inbox_marks (erased with the account, put back on a restore), each anchor matched exactly once or it raises",
  patch.includes("$b$'forum_threads.author_id', 'guild_departures.profile_id', 'inbox_marks.profile_id', 'management_applications.nominee_id',$b$")
  && patch.includes("$b$'availability_nudges.profile_id', 'notifications.profile_id', 'inbox_marks.profile_id', 'discord_dms.profile_id',$b$")
  && patch.includes("$b$array['notifications', 'inbox_marks', 'draft_boards', 'draft_board_removals',$b$")
  && count(patch, "if n <> 1 then raise exception") === 3 && !HANDLER.test(patch));
const seed = sql.slice(sql.indexOf("-- 5. the cases members had read"), sql.indexOf("-- 6. Realtime"));
A("the seed: each answered case a member's Inbox shows is read up to its newest answer, dated by its decision, never updated_at",
  seed.includes("insert into public.inbox_marks (profile_id, kind, ref, read_through)")
  && seed.includes("case when coalesce(r.response, '') <> '' and r.status in ('resolved', 'denied') then coalesce(r.decided_at, r.created_at) end) as answered")
  && seed.includes("where r.type in ('stats_correction', 'forfeit_appeal') and tm.id = r.team_id and r.season_id = public.current_season_id()")
  && !/updated_at/.test(seed));
A("...and stays unread from the member's oldest unread alert about it on, as that alert says",
  seed.includes("coalesce((select min(x.created_at) - interval '1 microsecond' from public.notifications x")
  && seed.includes("where x.profile_id = v.profile_id and x.link_param = v.id::text and not x.read), v.answered)"));
const chk = sql.slice(sql.indexOf("-- 7. self-checks"));
A("the self-checks raise on a missing column, RLS off, a stray policy or grant, a door that is not a DEFINER, the delete door, and a seed that lights an old answer",
  ["notifications.hidden_at is missing", "inbox_marks does not have row level security on", "inbox_marks has a policy other than its owner''s read",
    "inbox_marks grants are wrong", "is not a DEFINER with an empty search_path and no handler", "% grants are wrong",
    "office_delete_member does not list inbox_marks.profile_id in v_erase and v_plain", "office_restore_member does not put inbox_marks back quietly",
    "an answered case''s filer holds no read mark", "a case mark names a case that is gone", "a case reads as read over an unread alert about it",
    "inbox_marks is not keyed by its own row id with each member''s item unique", "inbox_marks is not in supabase_realtime"].every((t) => chk.includes(t)));
A("the record carries its rehearsal's results", /\n-- REHEARSAL \(2026-12-13, [^\n]*\n/.test(sql) && /\n-- REHEARSAL[\s\S]*?part A[\s\S]*?part B[\s\S]*?part C[\s\S]*?part D[\s\S]*?part E/.test(prose.length ? sql.slice(0, sql.indexOf("\n-- 1. the alerts")) : ""));

console.log("\n1b. The second record (applied as v555_inbox_hide_bounds; second review of v5.57)");
const sql2 = R("sql/2026-12-13-inbox-hide-bounds-v557.sql"), reh2 = R("sql/2026-12-13-inbox-hide-bounds-v557.rehearsal.sql");
const head2 = sql2.slice(0, sql2.indexOf("\ncreate or replace function")).replace(/\n-- ?/g, " ");
const hd2 = body(sql2, "create or replace function public.inbox_hide(");
A("the header quotes the commissioner, names both findings, the page's half and the Undo draft",
  head2.includes('"Fix the site inbox and allow messages to be deleted from view ... Can you double check the inbox functions to make sure it works properly?"')
  && head2.includes("A removal from a tab that had not heard the member's own newest part of the item brought it straight back.")
  && head2.includes("Undo cleared the bound, so a conversation removed a second time") && head2.includes("js/inbox.js (applyLocal's was, rpcArgs)")
  && head2.includes("Undo (a draft, not applied): run the inbox_hide definition in sql/2026-12-13-inbox-read-hide-v557.sql again."));
A("the record names no member (the repository is public) and keeps the house writing rules", !UUID.test(sql2) && !DASHES.test(sql2) && !/ - /.test(head2));
A("inbox_hide: SECURITY DEFINER, an empty search_path, no handler, signed-in members only, its refusals as before",
  hd2.length > 2000 && /\n security definer\n set search_path to ''\n/.test(hd2) && !HANDLER.test(hd2)
  && hd2.includes("if v_me is null then raise exception 'Sign in with Discord first.' using errcode = '42501'; end if;")
  && ["'No Inbox item was named.'", "'That alert is not in your Inbox.'", "'An item is removed up to the newest part of it you saw, and none was named.'",
    "'That case is not in your Inbox.'", "'That conversation is not in your Inbox.'", "'An Inbox item is an alert, a conversation or a case, not %.'"].every((t) => hd2.includes(t) && hd.includes(t)));
A("a removal never stops short of the member's own newest part: their newest message in the conversation, their newest reply on the case that the page shows (never a staff-only note, never a deleted one)",
  /select max\(m\.created_at\) into v_own from public\.direct_messages m\s+where m\.sender_id = v_me and m\.recipient_id = p_ref and m\.deleted_at is null;/.test(hd2)
  && /select max\(m\.created_at\) into v_own from public\.action_messages m\s+where m\.request_id = p_ref and m\.author_id = v_me and not coalesce\(m\.internal, false\) and m\.deleted_at is null;/.test(hd2)
  && hd2.includes("v_through := greatest(p_through, v_own);") && hd2.indexOf("v_through := greatest(p_through, v_own);") > hd2.indexOf("    if p_hide then\n      /* the member's own newest part"));
A("...and the removal's bound and the read it makes go as far (v_through, never p_through)",
  hd2.includes("values (v_me, p_kind, p_ref, v_through, case when p_hide and p_kind = 'case' then v_through end)")
  && hd2.includes("and m.read_at is null and m.created_at <= v_through;") && hd2.includes("and not x.read and x.created_at <= v_through;") && !/created_at <= p_through/.test(hd2));
A("an Undo puts back the bound it names, never later than the bound stands (least), and with none named clears it; a removal keeps the later of two",
  /hidden_through = case when p_hide then greatest\(k\.hidden_through, excluded\.hidden_through\)\s+when excluded\.hidden_through is null then null\s+else least\(k\.hidden_through, excluded\.hidden_through\) end,/.test(hd2));
A("...and an Undo leaves what was read as read (the case's read mark and the messages untouched)",
  hd2.includes("read_through = case when p_hide and p_kind = 'case' then greatest(k.read_through, excluded.read_through) else k.read_through end,")
  && /if p_hide and p_kind = 'dm' then\s+update public\.direct_messages m set read_at = now\(\)/.test(hd2) && /elsif p_hide then\s+update public\.notifications x set read = true/.test(hd2));
A("...stated again: revoked from every API role and granted to authenticated alone",
  sql2.includes("revoke all on function public.inbox_hide(text, uuid, boolean, timestamptz) from public, anon, authenticated;")
  && sql2.includes("grant execute on function public.inbox_hide(text, uuid, boolean, timestamptz) to authenticated;") && !/to (anon|public);/.test(sql2));
A("the self-checks raise on another definition, a lost grant, a lost empty search_path or a lost DEFINER",
  ["inbox_hide is not the second record''s definition", "inbox_hide is not granted to authenticated alone", "inbox_hide lost its empty search_path", "inbox_hide is not SECURITY DEFINER"].every((t) => sql2.includes(t)));
A("the record carries its rehearsal's results, both parts", /\n-- REHEARSAL \(2026-12-13, on production[^\n]*\n/.test(sql2) && /part A, as the API sees it[\s\S]*?part B, a signed-out visitor removes an item: refused, 42501/.test(head2));
const car2 = (reh2.match(/-- >>> record\n([\s\S]*?)-- <<< record/) || [])[1] || "";
A("the rehearsal carries the record from its function on, byte for byte, in one transaction with no handler, each part ending uncaught, naming no member",
  car2.length > 3000 && car2 === sql2.slice(sql2.indexOf("create or replace function public.inbox_hide(")) && /\nbegin;\n-- >>> record/.test(reh2) && !HANDLER.test(reh2) && !UUID.test(reh2)
  && reh2.includes("raise exception 'v5.55 bounds REHEARSAL A (rolled back): %', v_out;") && reh2.includes("do $b$ begin raise exception 'v5.55 bounds REHEARSAL B: the door let a signed-out call through'; end $b$;"));
const pa2 = reh2.slice(reh2.indexOf("-- part A"), reh2.indexOf("-- part B"));
A("...part A runs Mark all read first, then Undo (puts back, never later, none clears), the own floor (a conversation and a case), and an alert, each door call its own statement",
  pa2.indexOf("public.inbox_read_all(null, v_d4") > 0 && pa2.indexOf("public.inbox_read_all(null, v_d4") < pa2.indexOf("perform public.inbox_hide(")
  && ["'undo_puts_back_first'", "'undo_never_later'", "'undo_none_clears'", "'own_dm_bound_is_own'", "'own_case_bound_is_own'", "'own_case_read_to_own'", "'later_bound_kept'", "'alert_back_read'"].every((k) => pa2.includes(k))
  && !/jsonb_build_object\('alert_hide', public\.inbox_hide\('alert', v_a, true\),/.test(pa2));

console.log("\n1c. The third record (applied as v555_inbox_hide_floor; third review of v5.57)");
const sql3 = R("sql/2026-12-13-inbox-hide-floor-v557.sql"), reh3 = R("sql/2026-12-13-inbox-hide-floor-v557.rehearsal.sql");
const head3 = sql3.slice(0, sql3.indexOf("\ndo $pre$")).replace(/\n-- ?/g, " ");
const hd3 = body(sql3, "create or replace function public.inbox_hide(");
const wd3 = (() => { const i = sql3.indexOf("create or replace function public.withdraw_trade_request("); return i < 0 ? "" : sql3.slice(i, sql3.indexOf("end $f$;", i)); })();
const an3 = (() => { const i = sql3.indexOf("create or replace function public._inbox_case_answer_after("); return i < 0 ? "" : sql3.slice(i, sql3.indexOf("\n$function$;", i)); })();
A("the header quotes the commissioner and names the three findings, the page's half and the undo draft",
  head3.includes('"Fix the site inbox and allow messages to be deleted from view ... Can you double check the inbox functions to make sure it works properly?"')
  && head3.includes("1. The floor (a removal never stops short of the member's own newest part) passed messages the member had not read.")
  && head3.includes("2. An Undo over no bound set one") && head3.includes("3. Withdrawing a trade request (withdraw_trade_request, Rule 2.3) is the request's decision")
  && head3.includes("The page's half is js/inbox.js: applyLocal draws the same floor")
  && head3.includes("Undo (a draft, not applied): run the inbox_hide definition in sql/2026-12-13-inbox-hide-bounds-v557.sql and the withdraw_trade_request definition in sql/2026-12-03-fix-first-v506.sql again, then drop public._inbox_case_answer_after."));
A("the record names no member (the repository is public) and keeps the house writing rules", !UUID.test(sql3) && !DASHES.test(sql3) && !/ - /.test(head3));
A("it replaces only what it has read: both live definitions are anchored by the md5 of their text, and a mismatch raises",
  /do \$pre\$\nbegin\n[\s\S]*md5\(p\.prosrc\)[\s\S]*'4d57c4ae986c77fa0636f2ce77e88b05'[\s\S]*md5\(p\.prosrc\)[\s\S]*'df9b41d2f1238f4ebe05973b4a9532b1'[\s\S]*end \$pre\$;/.test(sql3)
  && sql3.includes("raise exception 'v5.55 floor: inbox_hide is not the second record''s definition (sql/2026-12-13-inbox-hide-bounds-v555.sql)';")
  && sql3.includes("raise exception 'v5.55 floor: withdraw_trade_request is not v5.06''s definition (sql/2026-12-03-fix-first-v506.sql)';"));
A("one answer definition, public._inbox_case_answer_after: the thread's messages from neither the member nor the filer (no staff-only note, none deleted) and a decision with its statement, past a time and the read mark; stable, run as the caller, an empty search_path",
  an3.includes(" returns timestamp with time zone\n language sql\n stable\n set search_path to ''\n") && !/security definer/i.test(an3)
  && an3.includes("m.author_id is distinct from p_me and m.author_id is distinct from r.profile_id") && an3.includes("and not coalesce(m.internal, false) and m.deleted_at is null")
  && an3.includes("select coalesce(r.decided_at, r.created_at) from public.action_requests r") && an3.includes("coalesce(r.response, '') <> '' and r.status in ('resolved', 'denied')")
  && an3.includes("where a.t > p_after") && an3.includes("where k.profile_id = p_me and k.kind = 'case' and k.ref = p_case), '-infinity')"));
A("...and closed to every client (no grant to an API role)",
  sql3.includes("revoke all on function public._inbox_case_answer_after(uuid, uuid, timestamptz) from public, anon, authenticated;") && !/grant execute on function public\._inbox_case_answer_after/.test(sql3));
A("inbox_hide: the floor stops a microsecond before the oldest part newer than the page's bound the member has not read (a message unread; on a case, an answer past the read mark or an alert unread)",
  hd3.length > 2000 && /\n security definer\n set search_path to ''\n/.test(hd3) && !HANDLER.test(hd3)
  && /select min\(m\.created_at\) into v_unread from public\.direct_messages m\s+where m\.sender_id = p_ref and m\.recipient_id = v_me and m\.read_at is null and m\.deleted_at is null and m\.created_at > p_through;/.test(hd3)
  && /v_unread := least\(public\._inbox_case_answer_after\(v_me, p_ref, p_through\),\s+\(select min\(x\.created_at\) from public\.notifications x\s+where x\.profile_id = v_me and x\.link_param = p_ref::text and not x\.read and x\.created_at > p_through\)\);/.test(hd3)
  && /if v_own > p_through then\s+v_through := least\(v_own, v_unread - interval '1 microsecond'\);\s+end if;/.test(hd3)
  && hd3.includes("and m.read_at is null and m.created_at <= v_through;") && hd3.includes("and not x.read and x.created_at <= v_through;") && !/created_at <= p_through/.test(hd3));
A("...an Undo over no bound, or naming none, leaves none, and one for an item with no mark writes no bound; a removal keeps the later of two; the refusals as before",
  hd3.includes("values (v_me, p_kind, p_ref, case when p_hide then v_through end, case when p_hide and p_kind = 'case' then v_through end)")
  && /hidden_through = case when p_hide then greatest\(k\.hidden_through, excluded\.hidden_through\)\s+when k\.hidden_through is null or p_through is null then null\s+else least\(k\.hidden_through, p_through\) end,/.test(hd3)
  && ["'No Inbox item was named.'", "'That alert is not in your Inbox.'", "'An item is removed up to the newest part of it you saw, and none was named.'",
    "'That case is not in your Inbox.'", "'That conversation is not in your Inbox.'", "'An Inbox item is an alert, a conversation or a case, not %.'"].every((t) => hd3.includes(t) && hd2.includes(t)));
A("withdraw_trade_request: as v5.06, and the member's read mark moves through their own withdrawal (at decided_at) unless an answer they have not read waits",
  /language plpgsql security definer set search_path to '' as \$f\$/.test(wd3) && !HANDLER.test(wd3)
  && wd3.indexOf("v_answer := public._inbox_case_answer_after(v_uid, r.id, '-infinity');") > 0 && wd3.indexOf("v_answer := public._inbox_case_answer_after(v_uid, r.id, '-infinity');") < wd3.indexOf("update public.action_requests")
  && /if v_answer is null then\s+insert into public\.inbox_marks as k \(profile_id, kind, ref, read_through\)\s+select v_uid, 'case', q\.id, q\.decided_at from public\.action_requests q where q\.id = r\.id and q\.decided_at is not null\s+on conflict \(profile_id, kind, ref\) do update set read_through = greatest\(k\.read_through, excluded\.read_through\), updated_at = now\(\);\s+end if;/.test(wd3)
  && ["'Sign in to withdraw a request.'", "'Only the player who filed a trade request may withdraw it (Rule 2.3).'", "'This trade request is already decided, so there is nothing to withdraw.'", "'Trade request withdrawn'"].every((t) => wd3.includes(t)));
A("...both doors stated again: revoked from every API role, granted to authenticated alone",
  ["inbox_hide(text, uuid, boolean, timestamptz)", "withdraw_trade_request(uuid)"].every((f) => sql3.includes("revoke all on function public." + f + " from public, anon, authenticated;") && sql3.includes("grant execute on function public." + f + " to authenticated;"))
  && !/to (anon|public);/.test(sql3));
A("the self-checks raise on another definition, a lost grant, an open helper, a lost empty search_path or a lost DEFINER",
  ["inbox_hide is not the third record''s definition", "withdraw_trade_request is not the third record''s definition", "_inbox_case_answer_after is not the third record''s definition",
    "inbox_hide or withdraw_trade_request is not granted to authenticated alone", "_inbox_case_answer_after is open to a client", "a function lost its empty search_path",
    "inbox_hide or withdraw_trade_request is not SECURITY DEFINER"].every((t) => sql3.includes("raise exception 'v5.55 floor check: " + t + "';")) && !HANDLER.test(sql3));
A("the record carries its rehearsal's results, both parts", /\n-- REHEARSAL \(production, the evening of 2026-12-13 Eastern;[^\n]*\n/.test(sql3)
  && /part A: the record's anchors held, its three definitions went in and its self-checks passed; then 25 checks on rows the probe built, every one true\./.test(head3.replace(/\s+/g, " "))
  && /part B \(run with the record's anchors, the helper and the grants as written here;[\s\S]*?a signed-out call of inbox_hide was refused, 42501 permission denied for function inbox_hide\./.test(head3.replace(/\s+/g, " ")));
const car3 = (reh3.match(/-- >>> record\n([\s\S]*?)-- <<< record/) || [])[1] || "";
A("the rehearsal carries the record from its anchors on, byte for byte, in one transaction with no handler, each part ending uncaught, naming no member",
  car3.length > 5000 && car3 === sql3.slice(sql3.indexOf("do $pre$")) && /\nbegin;\n-- >>> record/.test(reh3) && !HANDLER.test(reh3) && !UUID.test(reh3) && !DASHES.test(reh3)
  && reh3.includes("raise exception 'v5.55 floor REHEARSAL A (rolled back): %', v_out;") && reh3.includes("do $b$ begin raise exception 'v5.55 floor REHEARSAL B: the door let a signed-out call through'; end $b$;"));
const pa3 = reh3.slice(reh3.indexOf("-- part A"), reh3.indexOf("-- part B"));
/* v5.57 (fourth review of v5.57): every key the probe builds, in its order, read from the probe itself (probeKeys: the keys
   of each jsonb_build_object). The list named 23 of the 25 (alert_hide and alert_unhide were missing) */
const probeKeys = (part) => {
  const out = []; let i = -1;
  while ((i = part.indexOf("jsonb_build_object(", i + 1)) >= 0) {
    let d = 0, cur = ""; const args = [];
    for (let j = i + "jsonb_build_object".length; j < part.length; j++) {
      const ch = part[j];
      if (ch === "'") { let k = part.indexOf("'", j + 1); while (part[k + 1] === "'") k = part.indexOf("'", k + 2); cur += part.slice(j, k + 1); j = k; continue; }
      if (ch === "(") { d++; if (d === 1) continue; }
      if (ch === ")") { d--; if (d === 0) { args.push(cur.trim()); break; } }
      if (ch === "," && d === 1) { args.push(cur.trim()); cur = ""; continue; }
      cur += ch;
    }
    args.forEach((a, n) => { const m = n % 2 === 0 && a.match(/^'([a-z_0-9]+)'$/); if (m) out.push(m[1]); });
  }
  return out;
};
const KEYS3 = ["dm_no_bound_before", "dm_cap_bound", "dm_cap_unread_kept", "dm_floor_own_when_read", "undo_puts_back", "undo_none_clears", "undo_over_none_leaves_none", "undo_no_row_no_bound",
  "dm_no_own_newer_keeps_bound", "case_visible", "case_cap_bound", "case_cap_read", "case_floor_own_when_read", "case_alert_cap_bound", "case_alert_kept_unread",
  "alert_hide", "alert_hidden_read", "alert_unhide", "alert_back_read", "withdraw_marks_read", "withdraw_no_answer_left", "withdraw_answer_waiting_no_mark", "withdraw_answer_still_news",
  "withdraw_both_resolved", "answer_helper_closed"];
A("...part A proves the cap and the floor (a conversation and a case), the Undo rules, the alert, and both withdrawals, all 25 checks by name",
  KEYS3.length === 25 && new Set(KEYS3).size === 25 && probeKeys(pa3).join() === KEYS3.join() && KEYS3.every((k) => pa3.includes("'" + k + "'")), probeKeys(pa3).join());

console.log("\n1d. The fourth record (applied as v556_inbox_own_decisions; fourth review of v5.57)");
const sql4 = R("sql/2026-12-13-inbox-own-decisions-v557.sql"), reh4 = R("sql/2026-12-13-inbox-own-decisions-v557.rehearsal.sql");
const head4 = sql4.slice(0, sql4.indexOf("\ndo $pre$")).replace(/\n-- ?/g, " ").replace(/\s+/g, " ");
const part4 = (head, end) => { const i = sql4.indexOf(head); return i < 0 ? "" : sql4.slice(i, sql4.indexOf(end, i)); };
const pre4 = part4("do $pre$", "end $pre$;"), chk4 = part4("do $chk$", "end $chk$;");
const st4 = part4("create or replace function public.stamp_case_decided()", "end $function$;"), mc4 = part4("create or replace function public._message_insert_clean()", "end $function$;");
const an4 = part4("create or replace function public._inbox_case_answer_after(", "\n$function$;"), hd4 = part4("create or replace function public.inbox_hide(", "end $function$;");
const wd4 = part4("create or replace function public.withdraw_trade_request(", "end $f$;");
A("the header quotes the commissioner, names the three findings and what it leaves as it was, and says the migration it was applied as",
  head4.includes('"Fix the site inbox and allow messages to be deleted from view ... Can you double check the inbox functions to make sure it works properly?"')
  && head4.includes("1. The third record's withdrawal read mark missed a withdrawal made with an answer waiting unread.")
  && head4.includes("2. A member could date a message.") && head4.includes("3. Accepted, not fixed: two devices undoing removals of one conversation inside the Realtime lag can cut it again")
  && head4.includes("What it does not change: every door's refusals and messages, the read a removal makes, an alert's removal and Undo,")
  && head4.includes("Applied as migration v556_inbox_own_decisions; tools/sql/grant-audit.sql returned zero rows after it."));
A("the record and its rehearsal name no member (the repository is public) and keep the house writing rules",
  !UUID.test(sql4) && !DASHES.test(sql4) && !/ - /.test(head4) && !UUID.test(reh4) && !DASHES.test(reh4));
/* the anchors are the md5 of the text the earlier records wrote (prosrc is what lies between a definition's dollar quotes) */
const crypto = require("crypto");
const srcOf = (text, head) => { const i = text.indexOf(head); if (i < 0) return null; const m = /as (\$[a-z_]*\$)/.exec(text.slice(i)); if (!m) return null; const a = i + m.index + m[0].length; return text.slice(a, text.indexOf(m[1], a)); };
const md5 = (s) => s == null ? "" : crypto.createHash("md5").update(s).digest("hex");
const v456 = R("sql/2026-11-23-message-edit-delete-v456.sql");
const ANCH = [
  ["inbox_hide(text, uuid, boolean, timestamptz)", "5b9f5a42b4dd29361f114b5ae74c568a", "inbox_hide is not the third record''s definition (sql/2026-12-13-inbox-hide-floor-v556.sql)", md5(srcOf(sql3, "create or replace function public.inbox_hide("))],
  ["_inbox_case_answer_after(uuid, uuid, timestamptz)", "1ae01fd6cb9fec86175170ce4fe8f6c0", "_inbox_case_answer_after is not the third record''s definition (sql/2026-12-13-inbox-hide-floor-v556.sql)", md5(srcOf(sql3, "create or replace function public._inbox_case_answer_after("))],
  ["withdraw_trade_request(uuid)", "d276aefa6109cd0ee046d1cd6c8c0847", "withdraw_trade_request is not the third record''s definition (sql/2026-12-13-inbox-hide-floor-v556.sql)", md5(srcOf(sql3, "create or replace function public.withdraw_trade_request("))],
  ["stamp_case_decided()", "617d75c0f38457ab9f8ac4418c2ded05", "stamp_case_decided is not v5.09''s definition (sql/2026-12-03-cases-and-desk-v509.sql)", null],
  ["_message_insert_clean()", "44698694da7774aa3addde38babcf0b3", "_message_insert_clean is not v4.56''s definition (sql/2026-11-23-message-edit-delete-v456.sql)", md5(srcOf(v456, "create or replace function public._message_insert_clean()"))]];
A("it replaces only what it has read: five live definitions anchored by the md5 of their text, each mismatch raising with the record it expected, and the column not there yet",
  ANCH.every(([f, h, msg]) => pre4.includes("where p.oid = 'public." + f + "'::regprocedure)\n     is distinct from '" + h + "' then\n    raise exception 'v5.56 own decisions: " + msg + "';"))
  && pre4.includes("raise exception 'v5.56 own decisions: action_requests already has decided_by';") && sql4.indexOf("end $pre$;") < sql4.indexOf("alter table public.action_requests"));
A("...and each anchor is the md5 of the text its record wrote: the third record's three and v4.56's trigger (v5.09 patched stamp_case_decided in place, so its anchor was read from production)",
  ANCH.every(([, h, , got]) => got === null || got === h), JSON.stringify(ANCH.map((x) => x[3])));
A("decided_by: a uuid naming a profile, set null when the profile goes, with a comment saying no client writes it",
  sql4.includes("alter table public.action_requests add column decided_by uuid references public.profiles(id) on delete set null;")
  && sql4.includes("comment on column public.action_requests.decided_by is") && sql4.includes("No client writes it."));
A("the backfill names each withdrawn trade request's player as its decider, after the column and before stamp_case_decided is replaced (the v5.09 trigger leaves the column as written)",
  sql4.includes("update public.action_requests r set decided_by = r.profile_id\n where r.type = 'trade_request' and r.status = 'resolved' and r.response like 'Withdrawn by the player on %' and r.decided_by is null;")
  && sql4.indexOf("update public.action_requests r set decided_by = r.profile_id") > sql4.indexOf("alter table public.action_requests add column decided_by")
  && sql4.indexOf("update public.action_requests r set decided_by = r.profile_id") < sql4.indexOf("create or replace function public.stamp_case_decided()")
  && wd4.includes("response = 'Withdrawn by the player on ' || to_char("));
A("stamp_case_decided: none on a new filing, the caller's account when the status moves into a decision, kept otherwise; a DEFINER with an empty search_path, its v5.01 and v5.09 rulings kept",
  /\n security definer\n set search_path to ''\n/.test(st4) && !HANDLER.test(st4)
  && /if tg_op = 'INSERT' then\s+new\.decided_at := null;\s+new\.last_decision := null;\s+new\.decided_by := null;\s+elsif new\.status in \('resolved', 'denied'\) and old\.status is distinct from new\.status then\s+new\.decided_at := now\(\);\s+new\.last_decision := new\.status;[^\n]*\n\s+new\.decided_by := \(select auth\.uid\(\)\);\s+else\s+new\.decided_at := old\.decided_at;\s+new\.last_decision := old\.last_decision;\s+new\.decided_by := old\.decided_by;\s+end if;/.test(st4)
  && st4.includes("ruling R8") && st4.includes("v5.09 (ruling R4)"));
A("_message_insert_clean: a message an API role writes is dated now() and a new direct message left unread; INVOKER on purpose (current_user is the writer), so a door running as its owner and a job keep their dates",
  !/security definer/i.test(mc4) && /\n set search_path to ''\n/.test(mc4) && mc4.includes("new.edited_at := null; new.deleted_at := null; new.deleted_by := null;")
  && /if current_user in \('anon', 'authenticated'\) then\s+new\.created_at := now\(\);\s+if tg_table_name = 'direct_messages' then new\.read_at := null; end if;\s+end if;/.test(mc4));
A("_inbox_case_answer_after: a decision the member or the filer made is never an answer; the rest as the third record (stable, run as the caller, an empty search_path)",
  an4.includes(" returns timestamp with time zone\n language sql\n stable\n set search_path to ''\n") && !/security definer/i.test(an4)
  && an4.includes("and r.decided_by is distinct from p_me and r.decided_by is distinct from r.profile_id) a")
  && an4.includes("m.author_id is distinct from p_me and m.author_id is distinct from r.profile_id") && an4.includes("and not coalesce(m.internal, false) and m.deleted_at is null")
  && an4.includes("where a.t > p_after") && an4.includes("where k.profile_id = p_me and k.kind = 'case' and k.ref = p_case), '-infinity')"));
A("inbox_hide: a decision the member made on the case (their own withdrawal) is their own part, so a removal reaches it; the cap, the floor, the Undo and the refusals as the third record",
  hd4.length > 2000 && /\n security definer\n set search_path to ''\n/.test(hd4) && !HANDLER.test(hd4)
  && hd4.includes("v_own := greatest(v_own, (select r.decided_at from public.action_requests r where r.id = p_ref and r.decided_by = v_me));")
  && hd4.indexOf("v_own := greatest(v_own, (select r.decided_at") > hd4.indexOf("where m.request_id = p_ref and m.author_id = v_me") && hd4.indexOf("v_own := greatest(v_own, (select r.decided_at") < hd4.indexOf("v_unread := least(")
  && /if v_own > p_through then\s+v_through := least\(v_own, v_unread - interval '1 microsecond'\);\s+end if;/.test(hd4)
  && /hidden_through = case when p_hide then greatest\(k\.hidden_through, excluded\.hidden_through\)\s+when k\.hidden_through is null or p_through is null then null\s+else least\(k\.hidden_through, p_through\) end,/.test(hd4)
  && ["'No Inbox item was named.'", "'That alert is not in your Inbox.'", "'An item is removed up to the newest part of it you saw, and none was named.'",
    "'That case is not in your Inbox.'", "'That conversation is not in your Inbox.'", "'An Inbox item is an alert, a conversation or a case, not %.'"].every((t) => hd4.includes(t) && hd3.includes(t)));
A("...the cross-device Undo it accepts carries its shortcut marker, naming the limit and when to revisit it, and its comment no longer says an Undo can only put back",
  hd4.includes("    -- shortcut: an Undo names the bound its page held before the removal (p_through), so when another device's Undo cleared\n")
  && hd4.includes("if a conversation is ever reported cut again after both Undos") && hd4.includes("Fourth record of v5.56 (fourth review)")
  && hd4.includes("an Undo puts back the bound its page held before the removal"));
A("withdraw_trade_request: v5.06's door again, moving no read mark (the withdrawal is the member's own decision, which stamp_case_decided names), its refusals and the club's notice as before",
  /language plpgsql security definer set search_path to '' as \$f\$/.test(wd4) && !HANDLER.test(wd4) && !/inbox_marks|v_answer|_inbox_case_answer_after/.test(wd4)
  && ["'Sign in to withdraw a request.'", "'Only the player who filed a trade request may withdraw it (Rule 2.3).'", "'This trade request is already decided, so there is nothing to withdraw.'", "'Trade request withdrawn'"].every((t) => wd4.includes(t))
  && wd4.includes("so it moves no read mark"));
A("the two doors revoked from every API role and granted to authenticated alone; the three internal functions revoked and granted to none",
  ["inbox_hide(text, uuid, boolean, timestamptz)", "withdraw_trade_request(uuid)"].every((f) => sql4.includes("revoke all on function public." + f + " from public, anon, authenticated;\ngrant execute on function public." + f + " to authenticated;"))
  && ["stamp_case_decided()", "_message_insert_clean()", "_inbox_case_answer_after(uuid, uuid, timestamptz)"].every((f) => sql4.includes("revoke all on function public." + f + " from public, anon, authenticated;") && !sql4.includes("grant execute on function public." + f))
  && !/to (anon|public);/.test(sql4));
A("the self-checks raise on a wrong column, a withdrawal not naming its player, any of the five definitions, a missing trigger, a lost grant, an open internal function, a lost empty search_path or a lost DEFINER",
  ["action_requests.decided_by is not a uuid naming a profile (on delete set null)", "a withdrawn trade request does not name its player as its decider", "stamp_case_decided is not this record''s definition",
    "_message_insert_clean is not this record''s definition, or is not INVOKER", "a trigger that dates a message or stamps a decision is missing or disabled", "_inbox_case_answer_after is not this record''s definition",
    "inbox_hide is not this record''s definition", "withdraw_trade_request is not this record''s definition", "inbox_hide or withdraw_trade_request is not granted to authenticated alone",
    "an internal function is open to a client", "a function lost its empty search_path", "inbox_hide, withdraw_trade_request or stamp_case_decided is not SECURITY DEFINER"].every((t) => chk4.includes("raise exception 'v5.56 own decisions check: " + t + "';"))
  && !HANDLER.test(sql4));
const KEYS4 = ["backfill_withdrawn", "insert_sets_no_decider", "dm_dated_by_league", "am_dated_by_league", "owner_keeps_date", "service_keeps_date", "withdrawal_names_member", "withdrawal_moves_no_mark",
  "withdrawal_no_answer", "filer_decision_no_answer_to_other", "answer_waiting_stays_news", "read_through_answer_nothing_news", "remove_reaches_own_withdrawal", "decision_names_decider",
  "decision_is_answer", "later_change_keeps_decider", "decider_not_writable", "reopen_keeps_decider", "job_decision_names_no_one", "internal_fns_closed"];
A("the record carries its rehearsal's results: part A's 20 checks by name, all true, and part B's refusal",
  head4.includes("REHEARSAL (production, 2026-12-13, sql/2026-12-13-inbox-own-decisions-v557.rehearsal.sql;") && head4.includes("A (setup, record, probe): all 20 checks true.")
  && KEYS4.every((k) => head4.includes(k)) && head4.includes('B (record, then a signed-out call): "permission denied for function withdraw_trade_request" (42501), uncaught.'));
const car4 = (reh4.match(/-- >>> record\n([\s\S]*?)-- <<< record/) || [])[1] || "";
A("the rehearsal carries the record from its anchors on, byte for byte, in one transaction with no handler, its setup first, each part ending uncaught",
  car4.length > 5000 && car4 === sql4.slice(sql4.indexOf("do $pre$")) && /\nbegin;\n-- >>> part A setup \(part A only\)\n/.test(reh4) && reh4.includes("-- <<< part A setup\n-- >>> record\n") && !HANDLER.test(reh4)
  && reh4.includes("raise exception 'v5.56 own decisions REHEARSAL A (rolled back): %', v_out;") && reh4.includes("do $b$ begin raise exception 'v5.56 own decisions REHEARSAL B: the door let a signed-out call through'; end $b$;"));
const pa4 = reh4.slice(reh4.indexOf("-- part A"), reh4.indexOf("-- part B"));
A("...and part A's probe builds the 20 checks the record names, in its order", KEYS4.length === 20 && new Set(KEYS4).size === 20 && probeKeys(pa4).join() === KEYS4.join(), probeKeys(pa4).join());

console.log("\n1e. The fifth record (applied as v556_inbox_decider_set_null; fifth review of v5.57)");
/* v5.57 (fifth review of v5.57): the fourth record's keep of decided_by also undid the update its foreign key's on delete
   set null runs, so deleting a decider's profile left a case naming a profile that no longer existed (or, on a row the same
   transaction wrote, failed with 23503). The fifth lets that one null through and changes nothing else; the fourth stays
   pinned above as the record of what it applied */
const sql5 = R("sql/2026-12-14-inbox-decider-set-null-v557.sql"), reh5 = R("sql/2026-12-14-inbox-decider-set-null-v557.rehearsal.sql");
const head5 = sql5.slice(0, sql5.indexOf("\ndo $pre$")).replace(/\n-- ?/g, " ").replace(/\s+/g, " ");
const part5 = (head, end) => { const i = sql5.indexOf(head); return i < 0 ? "" : sql5.slice(i, sql5.indexOf(end, i)); };
const pre5 = part5("do $pre$", "end $pre$;"), chk5 = part5("do $chk$", "end $chk$;");
const ST5 = "create or replace function public.stamp_case_decided()", st5 = part5(ST5, "end $function$;");
const KEEP5 = /    \/\* v5\.56 \(fifth review of v5\.56\)[\s\S]*?\*\/\n    new\.decided_by := case when new\.decided_by is null and not exists \(select 1 from public\.profiles p where p\.id = old\.decided_by\)\n\s+then null else old\.decided_by end;/;
/* a LIKE pattern as Postgres reads it (% any run, _ any one character), to run the record's self-check on its own text */
const like = (pat, text) => new RegExp("^" + pat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, "[\\s\\S]*").replace(/_/g, "[\\s\\S]") + "$").test(text);
const likeOf = (part, n) => { const m = part.match(/p\.prosrc like '((?:[^']|'')*)'/g) || []; return (m[n] || "").replace(/^p\.prosrc like '/, "").replace(/'$/, "").replace(/''/g, "'"); };
A("the header quotes the commissioner, names the finding, how far it reached and what it leaves as it was, and says the migration it was applied as",
  head5.includes('"Fix the site inbox and allow messages to be deleted from view ... Can you double check the inbox functions to make sure it works properly?"')
  && head5.includes("1. That keep also undid the foreign key's own action.") && head5.includes("Nothing on the site deletes a profile (v5.36 keeps a tombstone)")
  && head5.includes("What it does not change: the stamps (a new filing names no one, a decision names its caller, a reopen and any other change keep the decider), every door, and the Inbox.")
  && head5.includes("Applied as migration v556_inbox_decider_set_null; tools/sql/grant-audit.sql returned zero rows after it."));
A("the record and its rehearsal name no member and keep the house writing rules, with no handler anywhere",
  !UUID.test(sql5) && !DASHES.test(sql5) && !/ - /.test(head5) && !UUID.test(reh5) && !DASHES.test(reh5) && !HANDLER.test(sql5) && !HANDLER.test(reh5));
A("it replaces only what it has read: the live stamp_case_decided anchored by the md5 of the fourth record's text, and the column's set null checked, before the definition",
  pre5.includes("where p.oid = 'public.stamp_case_decided()'::regprocedure)\n     is distinct from 'e807c8a9797d9e126141ce460a55be64' then\n    raise exception 'v5.56 decider set null: stamp_case_decided is not the fourth record''s definition (sql/2026-12-13-inbox-own-decisions-v556.sql)';")
  && md5(srcOf(sql4, ST5)) === "e807c8a9797d9e126141ce460a55be64"
  && pre5.includes("and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'n'") && pre5.includes("raise exception 'v5.56 decider set null: action_requests.decided_by does not name a profile with on delete set null';")
  && sql5.indexOf("end $pre$;") < sql5.indexOf(ST5), md5(srcOf(sql4, ST5)));
A("stamp_case_decided keeps decided_by unless the account it names is gone, then lets the null through; the rest is the fourth record's text, line for line",
  /\n security definer\n set search_path to ''\n/.test(st5) && KEEP5.test(st5) && (st5.match(/new\.decided_by :=/g) || []).length === 3
  && srcOf(sql5, ST5).replace(KEEP5, "    new.decided_by := old.decided_by;") === srcOf(sql4, ST5) && st5.includes("It runs as its owner, so no profile is hidden"));
A("...and its text is what production runs: the md5 read after the migration was applied (2026-12-14)",
  md5(srcOf(sql5, ST5)) === "3e0b26aaa59fbbcf294caee954d4c4e6", md5(srcOf(sql5, ST5)));
A("revoked from every API role and granted to none (a trigger's function is no client's)",
  sql5.includes("revoke all on function public.stamp_case_decided() from public, anon, authenticated;") && !/grant execute/i.test(sql5));
A("the self-checks raise on a wrong definition, a missing or disabled trigger, a client grant, or any case naming a missing profile",
  ["stamp_case_decided is not this record''s definition", "the trigger that stamps a decision is missing or disabled", "stamp_case_decided is open to a client",
    "a case names a decider whose profile is gone"].every((t) => chk5.includes("raise exception 'v5.56 decider set null check: " + t + "';"))
  && chk5.includes("p.proconfig = array['search_path=\"\"']"));
A("...and the self-check's patterns match the record's own text (each LIKE run as Postgres reads it), and would not match the fourth record's",
  [0, 1, 2].every((n) => likeOf(chk5, n) && like(likeOf(chk5, n), srcOf(sql5, ST5))) && !like(likeOf(chk5, 0), srcOf(sql4, ST5)),
  [0, 1, 2].map((n) => likeOf(chk5, n).slice(0, 40)).join(" | "));
const KEYS5 = ["decision_names_decider", "second_names_decider", "clear_undone_while_decider_stands", "other_undone", "later_change_keeps_decider", "profile_deleted",
  "set_null_on_delete", "decision_kept", "other_case_untouched", "null_stays_null", "new_decision_names_caller", "auth_delete_clears", "stamp_closed"];
A("the record carries its rehearsal's results: part B's refusal under the fourth record's text, said to be the loud case only, and part A's 13 checks by name, all true",
  head5.includes("REHEARSAL (production, 2026-12-14, sql/2026-12-14-inbox-decider-set-null-v557.rehearsal.sql;")
  && head5.includes('B (setup, then the delete with the fourth record\'s definition live): "insert or update on table action_requests violates foreign key constraint action_requests_decided_by_fkey" (23503), uncaught.')
  && head5.includes("A rehearsal cannot hold a row older than its own transaction") && head5.includes("A (setup, record, probe): all 13 checks true:") && KEYS5.every((k) => head5.includes(k)));
const car5 = (reh5.match(/-- >>> record\n([\s\S]*?)-- <<< record/) || [])[1] || "";
A("the rehearsal carries the record from its anchor on, byte for byte, after a setup that makes its own accounts (no member is picked or deleted), each part ending uncaught",
  car5.length > 3000 && car5 === sql5.slice(sql5.indexOf("do $pre$")) && /\nbegin;\n-- >>> setup \(both parts\)\n/.test(reh5) && reh5.includes("-- <<< setup\n-- >>> record\n")
  && reh5.includes("insert into auth.users (id, raw_user_meta_data) values") && !/from public\.profiles p where p\.deleted_at is null/.test(reh5)
  && reh5.includes("raise exception 'v5.56 decider set null REHEARSAL A (rolled back): %', v_out;")
  && reh5.includes("delete from public.profiles where id = current_setting('rehearsal.x')::uuid;\ndo $b$ begin raise exception 'v5.56 decider set null REHEARSAL B: the delete went through'; end $b$;\n")
  && (reh5.match(/\n-- part A/g) || []).length === 1 && (reh5.match(/\n-- part B/g) || []).length === 1);
const pa5 = reh5.slice(reh5.indexOf("\n-- part A"), reh5.indexOf("\n-- part B"));
A("...and part A's probe builds the 13 checks the record names, in its order, the dashboard's path (an auth user deleted) among them",
  KEYS5.length === 13 && new Set(KEYS5).size === 13 && probeKeys(pa5).join() === KEYS5.join() && pa5.includes("delete from auth.users where id = v_z;"), probeKeys(pa5).join());

console.log("\n1f. The sixth record (applied as v556_inbox_delete_door_decider; sixth review of v5.57)");
/* v5.57 (sixth review of v5.57): the fourth record's new foreign key to profiles, action_requests.decided_by, was in none of
   office_delete_member's lists, so from 2026-12-14 04:41 UTC the commissioner's Delete account (Rule 1.1) refused every
   deletion: the door walks every foreign key to profiles first and refuses one it has not sorted. The sixth sorts it with
   the history beside action_requests.assigned_to, and grant audit check 14 runs the door's own test after every migration
   (against the door's three lists alone since the seventh review: section 6) */
const sql6 = R("sql/2026-12-14-inbox-delete-door-decider-v557.sql"), reh6 = R("sql/2026-12-14-inbox-delete-door-decider-v557.rehearsal.sql");
const head6 = sql6.slice(0, sql6.indexOf("\ndo $pre$")).replace(/\n-- ?/g, " ").replace(/\s+/g, " ");
const part6 = (head, end) => { const i = sql6.indexOf(head); return i < 0 ? "" : sql6.slice(i, sql6.indexOf(end, i)); };
const pre6 = part6("do $pre$", "end $pre$;"), patch6 = part6("do $patch$", "end $patch$;"), chk6 = part6("do $chk$", "end $chk$;");
const door36 = R("sql/2026-12-11-member-delete-v536.sql");
A("the header quotes the commissioner, names the regression, since when, that no deletion was asked for meanwhile, and the migration it was applied as",
  head6.includes('"Fix the site inbox and allow messages to be deleted from view, and the mark all as read button seems to allow old messages to appear as unread after a next load or something. Can you double check the inbox functions to make sure it works properly?"')
  && head6.includes("applied as v556_inbox_own_decisions on 2026-12-14 at 04:41:39 UTC")
  && head6.includes("so from then on the commissioner's Delete account (v5.36, the Staff Desk) refused every deletion.")
  && head6.includes("None was asked for meanwhile: the newest member_deletions row is 2026-12-12 17:14 UTC, and the Postgres log from 04:41 to 15:45 UTC holds the refusal once, at 15:42:33 UTC, from this record's own rehearsal B (it was applied at 15:44:11 UTC).")
  && head6.includes("The fourth record's header said every door's refusals and messages were unchanged; this door's were not.")
  && head6.includes("Applied as migration v556_inbox_delete_door_decider. tools/sql/grant-audit.sql, check 14 included, returned zero rows after it (it returned action_requests.decided_by before)."));
A("the record and its rehearsal name no member and keep the house writing rules, with no handler anywhere",
  !UUID.test(sql6) && !DASHES.test(sql6) && !/ - /.test(head6) && !UUID.test(reh6) && !DASHES.test(reh6) && !HANDLER.test(sql6) && !HANDLER.test(reh6));
A("it replaces only what it has read: the live door anchored by the md5 of its text read on 2026-12-14, before the patch",
  pre6.includes("where p.oid = 'public.office_delete_member(uuid,text,text)'::regprocedure)\n     is distinct from '7f835df3aa7f4eb01a562979b9fdb1a3' then")
  && pre6.includes("raise exception 'v5.56 delete door: office_delete_member is not the definition this record was written against (read 2026-12-14)';")
  && sql6.indexOf("end $pre$;") < sql6.indexOf("do $patch$"));
const a6 = (patch6.match(/a1 text := \$a\$([\s\S]*?)\$a\$;/) || [])[1] || "", b6 = (patch6.match(/b1 text := \$b\$([\s\S]*?)\$b\$;/) || [])[1] || "";
A("the patch anchors on the whole v_history line (its indent and line end), asserts it is found once, and adds decided_by beside assigned_to and nothing else",
  /^    'action_messages\.author_id', 'action_messages\.deleted_by', 'action_requests\.assigned_to', 'action_requests\.profile_id',\n$/.test(a6)
  && b6 === a6.replace("'action_requests.assigned_to', 'action_requests.profile_id',\n", "'action_requests.assigned_to', 'action_requests.decided_by',\n    'action_requests.profile_id',\n")
  && b6 !== a6 && patch6.includes("if n <> 1 then raise exception 'v5.56 delete door: the v_history anchor was found % times', n; end if;")
  && patch6.includes("execute replace(d, a1, b1);") && !/create or replace function/i.test(sql6));
A("...and the column it adds was in none of the door's lists when the door was written, while every column beside it was",
  !door36.includes("'action_requests.decided_by'") && door36.includes("'action_requests.assigned_to'") && door36.includes("'action_requests.profile_id'"));
const WALK = "kc.contype = 'f' and kc.confrelid = 'public.profiles'::regclass and kc.conrelid <> 'public.profiles'::regclass";
A("the self-check finds every foreign key to profiles (the same columns the door walks) quoted in the door, and checks the door's mode and grants",
  chk6.includes("raise exception 'v5.56 delete door check: action_requests.decided_by is not in v_history';")
  && chk6.includes(WALK) && door36.includes("where kc.contype = 'f' and kc.confrelid = 'public.profiles'::regclass") && door36.includes("and kc.conrelid <> 'public.profiles'::regclass")
  && chk6.includes("where position('''' || x.fk || '''' in d) = 0;")
  && chk6.includes("raise exception 'v5.56 delete door check: % point at a member and have no rule in office_delete_member', f;")
  && chk6.includes("p.proconfig = array['search_path=\"\"']") && chk6.includes(") is not true then")
  && chk6.includes("raise exception 'v5.56 delete door check: office_delete_member grants changed';") && chk6.includes("a.grantee = 0"));
const KEYS6 = ["case_names_decider", "caller_is_commissioner", "door_answered", "account_deleted", "decision_names_tombstone", "deletion_recorded", "filer_untouched"];
A("the record carries its rehearsal's results: part B, the door before it, refused as a commissioner met it; part A's 7 checks by name, all true; nothing left behind",
  head6.includes('refused: "office_delete_member: action_requests.decided_by points at a member and has no rule in this door yet. Nothing was deleted."')
  && KEYS6.every((k) => head6.includes('"' + k + '": true')) && head6.includes("net.http_request_queue was empty"));
const car6 = (reh6.match(/-- >>> record\n([\s\S]*?)-- <<< record/) || [])[1] || "";
A("the rehearsal carries the record from its anchor on, byte for byte, after a setup that makes its own accounts and its own commissioner, each part ending uncaught",
  car6.length > 2000 && car6 === sql6.slice(sql6.indexOf("do $pre$")) && /\nbegin;\n-- >>> setup \(both parts\)\n/.test(reh6) && reh6.includes("-- <<< setup\n-- >>> record\n")
  && reh6.includes("insert into auth.users (id, raw_user_meta_data) values") && !/from public\.profiles p where p\.deleted_at is null/.test(reh6)
  && reh6.includes("perform set_config('app.role_grant', 'on', true);\n  update public.profiles set role = 'commissioner' where id = v_k;\n  perform set_config('app.role_grant', '', true);")
  && reh6.includes("raise exception 'v5.56 delete door REHEARSAL A (rolled back): %', v_out;")
  && reh6.includes("do $b$ begin raise exception 'v5.56 delete door REHEARSAL B: the deletion went through'; end $b$;\n")
  && (reh6.match(/\n-- part A/g) || []).length === 1 && (reh6.match(/\n-- part B/g) || []).length === 1);
const pa6 = reh6.slice(reh6.indexOf("\n-- part A"), reh6.indexOf("\n-- part B"));
A("...and part A deletes the decider through the door as the rehearsal commissioner, then builds the 7 checks the record names, in its order",
  probeKeys(pa6).join() === KEYS6.join() && pa6.includes("v_r := public.office_delete_member(v_x, ")
  && pa6.indexOf("json_build_object('sub', v_k, 'role', 'authenticated')") < pa6.indexOf("v_r := public.office_delete_member(v_x, "), probeKeys(pa6).join());

console.log("\n2. The rehearsal");
const reh = R("sql/2026-12-13-inbox-read-hide-v557.rehearsal.sql");
const carried = (reh.match(/-- >>> record\n([\s\S]*?)-- <<< record/) || [])[1] || "";
A("it carries the record from \"-- 1. the alerts\" on, byte for byte", carried.length > 5000 && carried === sql.slice(sql.indexOf("\n-- 1. the alerts") + 1));
A("it opens one transaction, has no exception handler, and every part ends in an uncaught error",
  /\nbegin;\n-- >>> record/.test(reh) && !HANDLER.test(reh) && reh.includes("raise exception 'v5.55 REHEARSAL A (rolled back): %', v_out;")
  && ["part B", "part C", "part D", "part E"].every((p) => reh.includes("-- " + p + " ")));
A("it names no member: every part picks its members and rows by query", !UUID.test(reh) && reh.includes("so this file names no member"));
A("part A checks the other member's case is out of the probed member's sight before Mark all read skips it", reh.includes("v_out := v_out || jsonb_build_object('other_case_visible', public.can_see_request(v_hidden_case));"));
const pa = reh.slice(reh.indexOf("-- part A"), reh.indexOf("-- parts B to D"));
A("part A (review of v5.57): reads its after before the second member's probe, guards that probe's rows, records the read it expects one microsecond early, and removes again from a stale bound",
  pa.indexOf("v_out := v_out || jsonb_build_object('after',") > 0 && pa.indexOf("v_out := v_out || jsonb_build_object('after',") < pa.indexOf("select x.profile_id, r.id, max(x.created_at) into v_m2")
  && pa.includes("if v_m2 is null or v_case2 is null then") && pa.includes("'dm_early_expected', (select count(*)")
  && pa.includes("public.inbox_hide('dm', v_o, true, v_dm - interval '1 day')") && pa.includes("'dm_hide_kept_newest'"));

console.log("\n3. The game importer: a re-import corrects a recap in place (RUN)");
(async () => {
  const ing = R("netlify/functions/ingest-stats.js");
  const afn = (name) => { const i = ing.indexOf("async function " + name + "("); return ing.slice(i, ing.indexOf("\n}\n", i) + 2); };
  const TEAMS = [{ id: "H", name: "Home club", code: "HOM" }, { id: "A", name: "Away club", code: "AWY" }];
  const run = async (have, rows, home, away) => {
    const sent = [], summary = {};
    const f = new Function("sbSend", "sbGet", afn("postGameRecaps") + "\nreturn postGameRecaps;")(
      async (m, p, b) => { sent.push({ m, p, b }); }, async (p) => /^notifications\?/.test(p) ? JSON.parse(JSON.stringify(have)) : TEAMS);
    await f({ id: "G1", home_team_id: "H", away_team_id: "A" }, rows, home, away, summary);
    return { sent, rec: (summary.recaps || [])[0] };
  };
  const rows = [{ profile_id: "P", team_id: "H", is_goalie: false, goals: 1, assists: 0, shots: 3, hits: 0 }, { profile_id: "Q", team_id: "A", is_goalie: false, goals: 0, assists: 0, shots: 2, hits: 1 }];
  const first = await run([], rows, 2, 3);
  const posted = (first.sent[0] || {}).b || [];
  A("a first import sends one recap per player in one insert, and nothing else", first.sent.length === 1 && first.sent[0].m === "POST" && posted.length === 2
    && first.rec.sent === 2 && first.rec.corrected === 0 && first.rec.withdrawn === 0, JSON.stringify(first.sent).slice(0, 300));
  const held = posted.map((n, i) => ({ id: "n" + (i + 1), profile_id: n.profile_id, title: n.title, body: n.body, hidden_at: null }));
  const again = await run(held, rows, 2, 3);
  A("a re-import of the same game sends nothing: a recap the member read stays read, in its place", again.sent.length === 0 && again.rec.kept === 2, JSON.stringify(again.sent));
  const merged = await run(held.map((h, i) => i === 1 ? Object.assign({}, h, { hidden_at: "2026-12-13T20:00:00+00:00" }) : h), rows, 5, 4);
  const pt = merged.sent.filter((x) => x.m === "PATCH");
  A("a lag-out merge that changes the score corrects each recap in place: unread again where it shows, still read where the member removed it",
    merged.sent.length === 2 && pt.length === 2 && pt[0].p === "notifications?id=eq.n1" && pt[0].b.read === false && /^Won 5-4 vs Away club$/.test(pt[0].b.title)
    && pt[1].p === "notifications?id=eq.n2" && pt[1].b.read === true && /^Lost 4-5 vs Home club$/.test(pt[1].b.title) && merged.rec.corrected === 2, JSON.stringify(merged.sent).slice(0, 400));
  const extra = held.concat([{ id: "n3", profile_id: "P", title: held[0].title, body: held[0].body, hidden_at: null }, { id: "n4", profile_id: "Z", title: "Won 3-2 vs Home club", body: "x", hidden_at: null }]);
  const tidy = await run(extra, rows, 2, 3);
  A("a second recap for one player (two runs racing) and the recap of a player no longer in the game are deleted, in one call",
    tidy.sent.length === 1 && tidy.sent[0].m === "DELETE" && tidy.sent[0].p === "notifications?id=in.(n3,n4)" && tidy.rec.withdrawn === 2 && tidy.rec.kept === 2, JSON.stringify(tidy.sent));
  /* review of v5.57: two runs racing on one game both read no recap and both sent one; after sending, the game's recaps are
     read again and every one but the oldest per player is deleted (both runs delete the same rows) */
  {
    const sent = [], summary = {}; let reads = 0;
    const theirs = [{ id: "t1", profile_id: "P" }, { id: "t2", profile_id: "Q" }];
    const f = new Function("sbSend", "sbGet", afn("postGameRecaps") + "\nreturn postGameRecaps;")(
      async (m, p, b) => { sent.push({ m, p, b }); },
      async (p) => { if (!/^notifications\?/.test(p)) return TEAMS; reads++; return reads === 1 ? [] : theirs.concat([{ id: "m1", profile_id: "P" }, { id: "m2", profile_id: "Q" }]); });
    await f({ id: "G1", home_team_id: "H", away_team_id: "A" }, rows, 2, 3, summary);
    const rec = (summary.recaps || [])[0] || {};
    A("two imports racing on one game: after sending, the second recap per player (the newer) is deleted, so each player holds one",
      reads === 2 && sent.length === 2 && sent[0].m === "POST" && sent[1].m === "DELETE" && sent[1].p === "notifications?id=in.(m1,m2)" && rec.withdrawn === 2,
      JSON.stringify(sent).slice(0, 300));
    const sent2 = []; let reads2 = 0;
    const g = new Function("sbSend", "sbGet", afn("postGameRecaps") + "\nreturn postGameRecaps;")(async (m, p, b) => { sent2.push({ m, p, b }); },
      async (p) => { if (!/^notifications\?/.test(p)) return TEAMS; reads2++; return reads2 === 1 ? [] : [{ id: "m1", profile_id: "P" }, { id: "m2", profile_id: "Q" }]; });
    await g({ id: "G1", home_team_id: "H", away_team_id: "A" }, rows, 2, 3, {});
    A("...and with no run racing it, the read after sending deletes nothing", reads2 === 2 && sent2.length === 1 && sent2[0].m === "POST", JSON.stringify(sent2).slice(0, 200));
  }
  /* v5.57: both reads of the game's recaps ask oldest first, then by id (the tidy keeps the oldest per player); the
     stand-ins above answer in the order they are given, so nothing held the order until the second review added this */
  {
    const gets = [];
    const f = new Function("sbSend", "sbGet", afn("postGameRecaps") + "\nreturn postGameRecaps;")(async () => {}, async (p) => { gets.push(p); return /^notifications\?/.test(p) ? [] : TEAMS; });
    await f({ id: "G1", home_team_id: "H", away_team_id: "A" }, rows, 2, 3, {});
    const ng = gets.filter((p) => /^notifications\?/.test(p));
    A("both reads of the game's recaps ask for them oldest first, then by id (the tidy keeps the oldest per player)", ng.length === 2 && ng.every((p) => p.endsWith("&order=created_at.asc,id.asc")), JSON.stringify(ng));
  }
  /* second review of v5.57: a recap step that fails is said in the import's warnings (the poll's heartbeat carries them
     without turning red; the filing itself worked), naming the step; it was a console line alone */
  {
    /* v5.57 (third review of v5.57): async now, as it rings the statistics desk's bell (below) */
    const rfSrc = (() => { const i = ing.indexOf("async function recapFailed("); return i < 0 ? "" : ing.slice(i, ing.indexOf("\n}\n", i) + 2); })();
    const bells = [];
    const rf = new Function("console", "sbRpc", rfSrc + "\nreturn typeof recapFailed === 'function' ? recapFailed : null;")({ warn() {} }, async (fn, b) => { bells.push({ fn, b }); });
    const failing = async (bad) => {
      const f = new Function("sbSend", "sbGet", afn("postGameRecaps") + "\nreturn postGameRecaps;")(
        async (m, p) => { if (bad(m, p)) throw new Error("HTTP 500"); }, async (p) => { if (bad("GET", p)) throw new Error("HTTP 500"); return /^notifications\?/.test(p) ? [] : TEAMS; });
      const summary = {};
      await f({ id: "G1", home_team_id: "H", away_team_id: "A" }, rows, 2, 3, summary).catch((e) => rf && rf(summary, "G1", e));
      return (summary.warnings || []).map((w) => w.game_id + ": " + w.warning);
    };
    const w1 = await failing((m) => m === "POST"), w2 = await failing((m, p) => m === "GET" && /^notifications\?/.test(p));
    A("second review: a recap step that fails is said in the import's warnings, naming the step, and the filing goes on",
      !!rf && w1.length === 1 && w1[0] === "G1: recaps: could not send the new recaps: HTTP 500. A player may hold no recap, an old one, or two for this game until it is imported again"
      && w2.length === 1 && w2[0].startsWith("G1: recaps: could not read the game's recaps: HTTP 500."), JSON.stringify([w1, w2]));
    A("...at all three places that send recaps, never in the log alone", count(ing, ".catch((e) => recapFailed(summary, ") === 3 && !/\.catch\(\(e\) =>\s*console\.warn\("recap/.test(ing));
    /* v5.57 (third review of v5.57): the warnings reached no page and no one (the bot server's poll record keeps the count and
       the first one's words; the fallback lane's record drops them), so the statistics desk's bell rings too */
    A("third review: each failure rings the statistics desk's bell (notify_department), linked to the game, naming the step and the remedy",
      bells.length === 2 && bells.every((x) => x.fn === "notify_department" && x.b.p_dept === "statistics" && x.b.p_type === "flag" && x.b.p_view === "game" && x.b.p_param === "G1"
        && x.b.p_title === "A game's player recaps could not be sent" && x.b.p_body.includes("The game is filed and its result and box score stand")
        && x.b.p_body.includes("To send them again, re-open the final in Control Center: the import files the game again and corrects every recap."))
      && bells[0].b.p_body.includes("(could not send the new recaps: HTTP 500)") && bells[1].b.p_body.includes("(could not read the game's recaps: HTTP 500)"), JSON.stringify(bells).slice(0, 400));
    const quiet = new Function("console", "sbRpc", rfSrc + "\nreturn recapFailed;")({ warn() {} }, async () => { throw new Error("bell down"); });
    const sq = {}; let threw = false;
    await quiet(sq, "G1", new Error("could not send the new recaps: HTTP 500")).catch(() => { threw = true; });
    A("...best effort: a bell that fails throws nothing, and the warning is still said", !threw && (sq.warnings || []).length === 1);
    /* the seven steps, each by name (postGameRecaps' step) */
    A("...and every step of the correction names itself (all seven)", ["read the game's recaps", "read the clubs", "correct the changed recaps", "withdraw the recaps no longer due", "send the new recaps",
      "read the recaps again after sending them (a second recap may remain)", "delete a second recap (it remains)"].every((t) => ing.includes('await step("' + t + '", ')) && count(ing, "await step(\"") === 7
      && ing.includes("the correction in place runs in up to seven steps"));
  }
  A("the old reason for clearing is kept, with v5.57's correction beside it", ing.includes("// Replace, never append. A lag-out arrives as two EA matches") && ing.includes("the clearing is now a correction in place"));

  console.log("\n4. The page's clock: S2.us, to the microsecond (RUN)");
  const core = R("src/s2/js/core.js");
  const usSrc = (core.match(/  S2\.us = function \(s\) \{[\s\S]*?\n  \};/) || [])[0] || "";
  const ctx = { S2: {} }; vm.createContext(ctx); vm.runInContext(STRICT + usSrc, ctx);
  const us = ctx.S2.us || (() => NaN);
  A("S2.us reads PostgREST's time to the microsecond", us("2026-12-13T19:06:01.123456+00:00") === 1797188761123456);
  A("...one microsecond apart is one apart, inside one millisecond", us("2026-12-13T19:06:01.123457+00:00") - us("2026-12-13T19:06:01.123456+00:00") === 1);
  A("...one instant written three ways is one time (a space for the T, a bare +00, Z)",
    us("2026-12-13 19:06:01.123456+00") === us("2026-12-13T19:06:01.123456Z") && us("2026-12-13T14:06:01.123456-05:00") === us("2026-12-13T19:06:01.123456Z"));
  A("...a shorter fraction pads, and no time or a broken one is 0", us("2026-12-13T19:06:01.5Z") === us("2026-12-13T19:06:01Z") + 500000 && us(null) === 0 && us("") === 0 && us("not a time") === 0);

  console.log("\n5. The page");
  const live = R("src/s2/js/live.js"), inbox = R("src/s2/js/inbox.js"), hq = R("src/s2/js/pages/hq.js"), you = R("src/s2/js/pages/you.js"), css = R("src/s2/css/hq.css");
  A("the bell only opens the Inbox: nothing is marked read by pressing it", core.includes('bell.addEventListener("click", function () { S2.go("#/you?tab=inbox"); });')
    && !/notifs\.seen/.test(code(core + live + inbox + hq + you)));
  A("...and the old door's trap is kept in the comment that retires it", live.includes("v5.57: N.seen is gone. It was the bell's door (v5.00 (f))") && live.includes("zero rows back meant another tab had marked them"));
  A("every read of alerts and the unread count leave out a removed alert", count(live, '.is("hidden_at", null)') === 3
    && live.includes('.select("id", { count: "exact", head: true }).eq("read", false).is("hidden_at", null)'));
  A("Show older alerts pages after the last row held by its exact time and then its id (it skipped every row sharing a time)",
    live.includes('.or("created_at.lt." + at + ",and(created_at.eq." + at + ",id.lt." + last.id + ")")') && live.includes("var gen = N.gen, who = S2.session.profileId, at = '\"' + last.ts + '\"';")
    && /\.order\("created_at", \{ ascending: false \}\)\.order\("id", \{ ascending: false \}\)/.test(live));
  A("the member's own marks are read with their cases and conversations", live.includes('rd(sb.from("inbox_marks").select("kind,ref,read_through,hidden_through"), "Your Inbox marks")'));
  A("a direct message and an alert read or removed elsewhere reach the open page through Realtime",
    live.includes('.on("postgres_changes", { event: "*", schema: "public", table: "direct_messages", filter: "recipient_id=eq." + user.id }, function () { if (S2.session.profileId === who) mineSoon(); })')
    && /event: "UPDATE", schema: "public", table: "notifications", filter: "profile_id=eq\." \+ user\.id/.test(live));
  A("a read crossed by the member's own change is read again once it lands (N.pending, N.gen, N.settled)",
    live.includes("function crossed(gen) { return gen !== N.gen || N.pending > 0; }") && count(live, "N.settled().then(") >= 3);
  A("a hidden or offline tab catches up when it is shown again, at most every 30 seconds, bound once at the first sign-in",
    live.includes('document.addEventListener("visibilitychange", catchUp);') && live.includes("Date.now() - caughtAt < 30000")
    && /function bindCatchUp\(\) \{\n    if \(caughtBound\) return;/.test(live) && live.includes("notifCh.uid = user.id;\n    bindCatchUp();"));
  A("each Inbox write names its door as a literal S2.write, for the grant audit's list",
    inbox.includes('S2.write("inbox_read", rpcArgs(i), { as: who })') && count(inbox, 'S2.write("inbox_hide", rpcArgs(i, ') === 2 && inbox.includes('S2.write("inbox_read_all", args, { as: me0 })'));
  A("eighth review: each Inbox write names the member who pressed (opts.as), whom the write door checks the stored sign-in against (js/live.js writeImpl)",
    count(inbox, ', { as: who }); }') === 3 && count(inbox, 'S2.write("inbox_read_all", args, { as: me0 }); }') === 1
    && live.includes("    var as = opts.as || drawnFor || S2.session.profileId;\n") && live.includes('        if (u.id !== as) throw fail("Another member signed in on this browser. Reload the page to go on.", "S2_CHANGED_HANDS");\n'));
  A("ninth review: a reply, a withdrawal, an edit and a deletion name their member too: the reply and the withdrawal the member who pressed, an edit or a deletion the member its row was drawn for (S2.msgAttrs); 5d plays them",
    inbox.includes('{ row: { request_id: i.rec.id, author_id: who, body: txt, internal: false } }, { as: who })') && inbox.includes('{ row: { sender_id: who, recipient_id: i.other, body: txt } }, { as: who }))')
    && inbox.includes('S2.write("withdraw_trade_request", { p_request: i.rec.id }, { as: who })')
    && inbox.includes('S2.write("edit_message", { p_source: x.src, p_id: id, p_body: t }, { as: x.who })') && inbox.includes('S2.write("delete_message", { p_source: x.src, p_id: id }, { as: x.who })')
    && inbox.includes("edit: !!can.edit, del: !!can.del, who: (who !== undefined ? who : (S2.drawnFor && S2.drawnFor()) || uid()) || null };") && !/author_id: uid\(\)|sender_id: uid\(\)/.test(code(inbox)));
  A("tenth review: an Inbox thread's rows name the member the thread is drawn for, any other row the page's (S2.drawnFor); the ban screen's appeal names the member the screen is drawn for; a sheet sliding out stays known until it is gone (5b, 5d run them)",
    inbox.includes("S2.msgAttrs = function (src, m, can, who) {") && inbox.includes('S2.msgAttrs(i.kind === "cases" ? "action" : "direct", m, can, me)')
    && live.includes("  S2.drawnFor = function () { return drawnFor; };\n") && live.includes('{ row: { profile_id: pid, type: "appeal", route: "commissioner", subject: "Appeal of my expulsion", details: why } }, { as: pid })')
    && core.includes("if (closing) return; closing = true; S2.layer.pop(layer, true);") && core.includes("      var done = function () { S2.layer.gone(layer); ")
    && (code(hq + R("src/s2/js/pages/desk.js")).match(/S2\.msgAttrs\(/g) || []).length === 3 && !/S2\.msgAttrs\([^;]*, (uid\(\)|me_|me0|myId\(\))\)/.test(code(hq + R("src/s2/js/pages/desk.js"))));
  /* eleventh review of v5.57: every window the Inbox opens names the member it is drawn for (who: js/core.js layerWho); a
     first sign-in names the windows opened for no one, and a page drawn for another member closes the last member's */
  const inboxOpens = code(inbox).match(/(S2\.)?(sheet|confirm)\(\{ title: [^\n]{0,90}/g) || [];
  A("eleventh review: each of the Inbox's six windows names its member (the thread and alert sheets the Inbox's, the message menu, edit and delete the row's, Withdraw the member who pressed); a first sign-in names the windows opened for no one; a page drawn for another member closes the last member's; a sheet closed mid-drag ends the drag (5b, 5d run them)",
    inboxOpens.length === 6 && inboxOpens.every((x) => /, who: (uid\(\)|who|x\.who),/.test(x))
    && live.includes("      var handed = s0.profileId && s0.profileId !== user.id, first = !s0.profileId;\n") && live.includes("      else if (first) S2.layer.adopt(user.id);\n")
    && live.includes("      if (drawnFor && drawnFor !== now) S2.layer.closeFor(now);\n      painted = null; routeOwed = false;\n")
    && core.includes("layer = { el: el, close: function () { close(); }, named: opts.who };") && core.includes("var sh = open({ title: o.title, label: o.title, who: o.who, onClose:")
    && core.includes("      dragging = false;\n") && core.includes("l.who = layerWho(l); layers.push(l);"), JSON.stringify(inboxOpens.map((x) => x.slice(0, 70))));
  A("nothing is read in this browser alone any more: no stored seen-map, no page-only overrides, no mark_dm_read",
    !/inbox\.seen/.test(code(inbox)) && !/ST\.read/.test(code(inbox + hq)) && !/mark_dm_read/.test(code(inbox)) && !/Mark all unread/.test(code(inbox + hq)));
  /* third review of v5.57: the answers are listed by answers(c), and answeredAt takes the newest */
  const ans = (code(inbox).match(/function answers\(c\) \{[\s\S]*?\n  \}/) || [""])[0];
  A("a case is answered at its decision (decided_at; the filing for one without), never when its row last moved",
    ans.includes("out.push(stamp(c.decided_at || c.created_at));") && !/updated_at/.test(ans)
    && inbox.includes("function answeredAt(c) { var t = null; answers(c).forEach(function (s) { t = later(t, s); }); return t; }"), ans.slice(0, 200));
  A("Remove: a button on each row and in the open item, with Undo, and a refusal puts it back and says so",
    inbox.includes('data-act="msg-hide"') && inbox.includes("Remove from your Inbox: ")
    && inbox.includes('offer = S2.toast((stays ? "Something newer arrived, so it stays in your Inbox" : "Removed from your Inbox") + (latest ? "" : ": " + nameOf(i)), "",\n      latest ? { group: "inbox-hide", action: undo, onGone: function () { if (slot === seq) slot = 0; } } : { action: undo });')
    && inbox.includes('    var undo = { label: "Undo", run: function () {\n')
    && inbox.includes('S2.toast("It could not be removed. " + whyNot(e), "err");') && inbox.includes('S2.toast("It could not be put back. " + whyNot(e), "err");')
    && hq.includes('if (name === "msg-hide") return S2._inbox.hideMsg(p, a.dataset.id);'));
  A("...the row is a list item holding two buttons (a button cannot hold another)", inbox.includes('role="listitem" data-row="') && inbox.includes('<button type="button" class="hqx-open" data-act="msg"'));
  A("...its fade is short and moves nothing under Reduce Motion", /S2\.reduce\.matches \? \[\{ opacity: 1 \}, \{ opacity: 0 \}\]/.test(inbox) && inbox.includes("duration: 160,"));
  A("Mark all read is inbox_read_all, put back with the league's words on a refusal", hq.includes("return S2._inbox.readAll(p, a);") && inbox.includes('S2.toast("Not marked read. " + whyNot(e), "err");'));
  A("the bell, the You tab and the Inbox heading show one count (S2.inboxUnread)", live.includes("var u = S2.inboxUnread ? S2.inboxUnread()") && you.includes("S2.inboxUnread()") && inbox.includes("S2.inboxUnread = function () {"));
  A("the Remove button's look", /\.hqx-rm \{/.test(css) && /\.hqx-open \{/.test(css));
  /* review of v5.57 (an adversarial read of this change, 2026-12-13) */
  A("review: a stale read lets go of the follow-up chained on it before its retry, so no forced read waits on itself; second review: when it lands, not in each retry (k reads set aside ran k reads)",
    live.includes("if (stale) { mineNext = null; return N.settled().then(function () { return N.mine(true); }); }") && !live.includes("N.settled().then(function () { mineNext = null;"));
  A("review: a read of the newest alerts or the count sent before a Realtime alert is sent again; the alert counts first",
    live.includes("if (crossed(gen) || ag !== alertGen) return N.settled().then(function () { return countUnread(sb); });")
    && live.includes("if (crossed(gen) || ag !== alertGen || idOf(oldest()) !== idOf(low)) return N.settled().then(function () { return readFirst(sb); });")
    && /alertGen\+\+;[^\n]*\n[\s\S]{0,400}?if \(!\(N\.list \|\| \[\]\)\.some\(function \(x\) \{ return x\.id === n\.id; \}\)\) \{/.test(live));
  A("review: with more than a page held, the newest alerts are read down to the oldest held, and the list is put in their place; second review: only while older alerts remain (N.more), else from the newest with no lower bound",
    live.includes('if (edge) q = q.or("created_at.gt." + at + ",and(created_at.eq." + at + ",id.gte." + edge.id + ")");')
    && live.includes("big = !!N.list && N.list.length > PAGE,\n      edge = big && N.more ? low : null, lim = big ? 1000 : PAGE;")
    && live.includes("N.list = fresh; N.alertsErr = null; N.more = fresh.length === lim || (!!edge && N.more);")
    && !/below/.test(code(live.slice(live.indexOf("function readFirst("), live.indexOf("N.older = function")))));
  A("review: Show older read across the member's own change, or across a re-read, is read again", live.includes("if (crossed(gen) || idOf(oldest()) !== last.id) return N.settled().then(N.older);"));
  A("review: a mark changed on another device or tab reaches the page (inbox_marks on Realtime)",
    live.includes('.on("postgres_changes", { event: "*", schema: "public", table: "inbox_marks", filter: "profile_id=eq." + user.id }, function () { if (S2.session.profileId === who) mineSoon(); })'));
  A("review: the Undo and a refusal change the member's mark as it stands, not one a later read replaced; second review: the Undo puts back the bound its removal replaced",
    inbox.includes("cur = function () { var all = N.marks = N.marks || { \"case\": {}, dm: {} }; return all[kind][i.ref] = all[kind][i.ref] || {}; };")
    && inbox.includes("keep: function () { cur().hidden = prev.hidden || null; }") && inbox.includes("var m0 = cur(); m0.read = prev.read; m0.hidden = prev.hidden;")
    && inbox.includes("if (!N.list || N.list.some(function (x) { return x.id === n.id; })) return;"));
  const pT = (inbox.match(/  function paintThread\(host, i\) \{[\s\S]*?\n  \}/) || [""])[0];
  A("review: an open item's Remove hides only up to what its sheet shows, kept on the thread at every paint",
    inbox.includes('<div data-inbox-thread data-through="\' + esc(i.through || "") + \'">') && pT.includes('if (shown) host.setAttribute("data-through", i.through || "");') && !pT.includes("shown && i.through")
    && count(code(inbox), "paintThread(") === 4 && (code(inbox).match(/innerHTML = [^;]*threadHtml\(/g) || []).length === 1 && /innerHTML = [^;]*threadHtml\(/.test(pT)
    && inbox.includes("sh.close(); hideMsg(me(), i.id, upTo);") && inbox.includes('if (upTo && i.kind !== "alerts" && S2.us(upTo) < i.us) { i.through = upTo; i.us = S2.us(upTo); }'));
  A("review: both Inbox sheets give focus back to the row's live button", count(inbox, "back: openerOf(i)") === 2
    && inbox.includes("function openerOf(i) { return ['[data-w=\"inbox\"] .hqx-open[data-id=\"' + CSS.escape(i.id) + '\"]']; }"));
  A("review: a conversation's Remove names the other member, not its last message (nameOf, which a toast without the Undo slot says too)",
    inbox.includes('  function nameOf(i) { return i.kind === "messages" ? "your conversation with " + i.from : i.title; }\n')
    && inbox.includes('aria-label="\' + esc("Remove from your Inbox: " + nameOf(i)) + \'">') && count(inbox, "nameOf(i)") === 3);
  A("review: a long press on an Inbox row selects no text (the row's item button joins the controls that never select)", /\.hqx-ff, \.hqx-open \{ -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; \}/.test(css));
  const es5 = (s) => !/=>|`|(^|[;{(\s])(let|const)\s+[A-Za-z_$][\w$]*\s*(=|;|,|\bin\b|\bof\b)/.test(code(s));
  A("the Inbox and the live layer stay in the site's ES5 (var and function, no arrow, let, const or template)", es5(inbox) && es5(live), [es5(inbox), es5(live)].join());
  /* second review of v5.57 (2026-12-13; 5b plays the orders) */
  A("second review: the count, the newest alerts, Show older and the member's own reads each answer only for the member who asked (a sign-out in another tab left their cases and messages in memory for the next member)",
    live.includes("if (mine !== countSeq || S2.session.profileId !== who) return;") && live.includes("if (mine !== readSeq || S2.session.profileId !== who) return;")
    && live.includes("if (S2.session.profileId !== who || !N.list) return 0;") && /if \(S2\.session\.profileId !== uid\) return;\n\s+if \(crossed\(gen\)\) \{ stale = true; return; \}/.test(live)
    && live.includes('}).catch(function (e) { console.error("live.js:", e.message); if (S2.session.profileId !== uid) return; N.mineErr = e.message; mineAt = Date.now(); })'));
  A("second review: only the newest read of the alerts decides (readSeq), as the newest count does (countSeq)", live.includes("  var readSeq = 0;\n  function readFirst(sb) {") && live.includes("var mine = ++readSeq, who = S2.session.profileId,"));
  const insH = live.slice(live.indexOf('event: "INSERT", schema: "public", table: "notifications"'), live.indexOf('event: "UPDATE", schema: "public", table: "notifications"'));
  A("second review: an alert a read holds already skips only the list and the local count; the count is read again, and a seat change or a case answer still reads who the member is, then their cases",
    insH.length > 200 && !/\breturn\s*;/.test(code(insH).replace("if (S2.session.profileId !== who) return;", "")) && insH.indexOf("countSoon(sb);") > 0 && insH.indexOf("countSoon(sb);") < insH.indexOf('if (n.type === "role" || n.type === "request")')
    && insH.includes('if (n.type === "role" || n.type === "request") seatChanged([n]);\n      else N.mine(true);')
    && live.includes("Promise.resolve(S2.refreshViewer()).then(function () { N.mine(true); }, function () { N.mine(true); });"));
  A("second review: a failed read of the alerts is kept (N.alertsErr), cleared by a good read and by a sign-out, and the Inbox says it with Try again (S2.notifs.reload)",
    live.includes("N.alertsErr = r.error.message;") && live.includes("N.list = fresh; N.alertsErr = null;") && /if \(!user\) \{[^\n]*N\.alertsErr = null;/.test(live)
    && inbox.includes('if (alertsToo && N.alertsErr) err = sayOnce("alerts", N.alertsErr, S2.empty("err", "Your alerts could not be read", esc(N.alertsErr), { t: "Try again", data: { "inbox-retry-alerts": "" } })) + err;')
    && inbox.includes('b.hasAttribute("data-inbox-retry-alerts") ? S2.notifs.reload()') && inbox.includes('(alertsToo && N.list == null))) return S2.empty("wait", "Loading your Inbox");'));
  A("second review: the channel catches up on its first join (alerts and count) and on each rejoin (the cases and conversations too), spread over 2 to 30 seconds, never after a sign-out",
    live.includes('if (S2.session.profileId !== who) return;\n      if (status !== "SUBSCRIBED") { down = true; return; }\n      if (!joined && !down) { joined = true; readFirst(sb); countUnread(sb); return; }')
    && live.includes("rejoinT = setTimeout(function () { if (S2.session.profileId === who) { readFirst(sb); countUnread(sb); N.mine(true); } }, 2000 + Math.floor(Math.random() * 28000));")
    && /if \(!user\) \{[^\n]*clearTimeout\(rejoinT\);/.test(live));
  A("second review: the reply, Withdraw and the open thread's repaint find the open item even once it is removed (held), and say so when it is gone",
    inbox.includes("function held(id) { return every().filter(function (x) { return x.id === id; })[0]; }")
    && inbox.includes('i = held(id), ta = S2.$("textarea", f)') && inbox.includes('if (!i) { err.textContent = "This is no longer in your Inbox, so it cannot be answered here."; err.hidden = false; return; }')
    && inbox.includes('if (!i) return S2.toast("This request is no longer in your Inbox, so it cannot be withdrawn here.", "err");')
    && count(inbox, "paintThread(host, held(id))") === 2 && inbox.includes("if (th) paintThread(th, held(id));")
    && !/inbox\(me\(\)\)\.filter\(function \(x\) \{ return x\.id === id; \}\)/.test(code(inbox)));
  A("...and a thread whose item is gone or removed says it is no longer in the Inbox, the focus kept on the same message or on the thread",
    pT.includes("shown = !!i && !i.hidden;") && pT.includes("host.innerHTML = shown ? threadHtml(i) : '<p class=\"t-foot\">This is no longer in your Inbox.</p>';")
    && pT.includes("var to = msg && S2.$('[data-msg=\"' + CSS.escape(msg) + '\"]', host);") && pT.includes('if (!to) { if (!host.hasAttribute("tabindex")) host.setAttribute("tabindex", "-1"); to = host; }'));
  A("second review: removed from its open sheet after something newer arrived, an item stays put and keeps the focus (the toast says why, above)",
    inbox.includes("var stays = inbox(p).some(function (x) { return x.id === id; });") && inbox.includes("if (stays) { var k0 = focusHere(); paintInbox(me()); var o = own(); if (o && k0) o.focus({ preventScroll: true }); }\n    else leave(row, function () {"));
  A("second review: the Undo sends back the bound its removal replaced (applyLocal's was, rpcArgs), which the league puts back",
    inbox.includes('if (kind !== "alert" && hide === false && was) a.p_through = was.ts;') && inbox.includes('S2.write("inbox_hide", rpcArgs(i, false, st.was), { as: who })') && inbox.includes("was: prev.hidden || null"));
  A("second review: the Undo answers Ctrl or Cmd with Z outside a text field, the toast's time stops while it holds the pointer or the focus, and the item's row takes the focus after it",
    core.includes("  var keyed = [];") && core.includes("if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;")
    && core.includes("for (var i = keyed.length - 1; i >= 0; i--) if (keyed[i].key === k) { e.preventDefault(); keyed[i].fire(); return; }")
    && core.includes(" aria-keyshortcuts=\"Control+' + key.toUpperCase() + \" Meta+\" + key.toUpperCase() + '\"'")
    && core.includes("if (!document.hidden && !over && !t.contains(document.activeElement)) left -= n - last;")
    && core.includes("if (entry && keyed.indexOf(entry) >= 0) keyed.splice(keyed.indexOf(entry), 1);")
    && inbox.includes('    var undo = { label: "Undo", run: function () {\n')
    && inbox.indexOf('    var undo = { label: "Undo", run: function () {\n') < inbox.indexOf('      if (uid() !== who) return S2.toast(uid() ? "Another member is signed in now, so it was not put back." : "You are signed out now, so it was not put back.", "err");\n      undone = true; st.keep(); paintInbox(me());\n      var o = own(); if (o) o.focus({ preventScroll: true });')
    && inbox.includes('    if (latest) { undo.key = "z"; slot = seq; }\n'));
  A("...and the toast stays in the site's ES5", es5(core.slice(core.indexOf("  var keyed = [];"), core.indexOf("    return { close: leave };"))));

  /* third review of v5.57 (30 agents): the page's half of the third record, the bell's guards, the toast */
  A("third review: a removal draws the league's floor before it reads (applyLocal, floorOf), so the page says and stores what the league does",
    inbox.includes("    var to = stamp(i.through);\n") && inbox.indexOf("    if (hide) to = floorOf(i, kind, to, prev.read);\n    if (kind === \"case\") {") > inbox.indexOf("    var to = stamp(i.through);\n")
    && inbox.includes("function floorOf(i, kind, to, read) {") && inbox.includes("function justBefore(us) {") && es5(inbox.slice(inbox.indexOf("  function floorOf("), inbox.indexOf("  function applyLocal(")))
    && inbox.includes("league's own copy is public._inbox_case_answer_after (sql/2026-12-13-inbox-hide-floor-v557.sql)"));
  A("...and the open thread keeps the last bound it showed while it says the item is no longer in the Inbox (its Remove read a message never drawn)",
    pT.includes("the note keeps the last one") && /if \(!inside\) return;/.test(pT) && pT.includes("to.focus({ preventScroll: true });"));
  A("...the member's own withdrawal is left to the league's read mark (withdraw_trade_request), said where the Withdraw is handled",
    inbox.includes("the league moves the\n     member's read mark through their own withdrawal (withdraw_trade_request)") && inbox.includes("v5.57): the member's own withdrawal is a decision too, at decided_at; withdraw_trade_request moves their read mark"));
  A("...an error box is announced once (sayOnce), cleared when its read succeeds; the mine box too",
    inbox.includes('err = mineToo && N.mineErr ? sayOnce("mine", N.mineErr, S2.empty("err", "Your cases and messages could not be read"') && inbox.includes("if (!N.mineErr) announced.mine = null;") && inbox.includes("if (!N.alertsErr) announced.alerts = null;")
    && core.includes("(kind === \"err\" ? ' role=\"alert\"' : kind === \"wait\" ? ' role=\"status\"' : \"\")"));
  const desk = R("src/s2/js/pages/desk.js");
  A("third review: the toast's key listens on window and gives way to a key a page took (Ctrl+Z on the Desk undoes the Desk's edit), and its time stops for a pointer that moves on it, not one it rose under",
    core.includes('  window.addEventListener("keydown", function (e) {\n    if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !e.key || !keyed.length) return;')
    && !/document\.addEventListener\("keydown", function \(e\) \{\n    if \(!\(e\.ctrlKey/.test(core) && desk.includes('var dk = $("#dk"); if (!dk || e.defaultPrevented) return;')
    && core.includes('t.addEventListener("pointermove", function () { over = true; });') && !/"pointerenter"/.test(code(core)) && core.includes('t.addEventListener("pointerleave", function () { over = false; });'));
  A("third review: the bell answers only for the member it was bound for: every timer goes at a sign-out, each handler checks, and no read is sent for no one",
    /if \(!user\) \{[^\n]*clearTimeout\(rejoinT\); clearTimeout\(soonT\); clearTimeout\(mineT\); clearTimeout\(countT\);/.test(live)
    && count(live, "      if (S2.session.profileId !== who) return;\n") === 3 && count(live, "function () { if (S2.session.profileId === who) mineSoon(); }") === 2
    && count(live, "if (!who) return Promise.resolve();") === 2);
  A("...a burst of alerts reads the count once it stops (countSoon), a seat change re-reads the member once whichever finds it first, a late first join reads like a rejoin, and a follow-up let go runs nothing more",
    live.includes("function countSoon(sb) { clearTimeout(countT); countT = setTimeout(function () { countUnread(sb); }, 400); }") && live.includes("if (held) seatChanged(fresh.filter(function (n) { return !had[n.id]; }));")
    && live.includes("var viewerFor = {};") && live.includes("if (mineBusy) {\n      if (!force) return mineBusy;\n      if (!mineNext) { var f = mineNext = mineBusy.then(function () { if (mineNext !== f) return; mineNext = null; return N.mine(true); }); }\n      return mineNext;\n    }")
    && es5(live.slice(live.indexOf("  var viewerFor = {};"), live.indexOf("  N.older = function () {"))));

  /* fourth review of v5.57 (5b and 5c play these) */
  A("fourth review: the cases are read with who decided each (decided_by), a column of its own after the pinned list",
    live.includes('  CASE_COLS += ",decided_by";\n') && live.indexOf('CASE_COLS += ",decided_by";') > live.indexOf('var CASE_COLS = "id,type,route,status,subject,details,response,created_at,updated_at,decided_at"'));
  A("fourth review: a decision the member or the filer made is never an answer (ownDecision), and is the member's own part of the case for a removal's floor (ownCase)",
    inbox.includes("function ownDecision(c) { return !!c.decided_by && (c.decided_by === uid() || c.decided_by === c.profile_id); }")
    && ans.includes('if (c.response && (c.status === "resolved" || c.status === "denied") && !ownDecision(c)) out.push(stamp(c.decided_at || c.created_at));')
    && inbox.includes("    if (me && c.decided_by === me) own = later(own, stamp(c.decided_at));\n") && inbox.includes("      own = ownCase(i.rec);\n"));
  A("fourth review: with alerts left unread past the pages on hand (more to read, a failed read, none read), a removal whose own part passes its bound reads the oldest unread alert about it first and waits; a read that fails removes nothing and says so",
    inbox.includes('var N = S2.notifs, ownAt = i.kind === "cases" && (N.more || N.alertsErr || !N.list) ? ownCase(i.rec) : null;')
    && inbox.includes("if (ownAt && ownAt.us > i.us && !(also && also.at === i.through)) {") && inbox.includes("      if (floorRead[id] && !acting[id]) return;\n")
    && inbox.includes("      floorRead[id] = seq;\n")
    && inbox.includes("      var after = function (go) { return function (x) { var run = function () { if (floorRead[id] !== seq) return; delete floorRead[id]; if (uid() !== who) return; go(x); }; if (acting[id]) acting[id].wait.push(run); else run(); }; };\n")
    && inbox.includes('      N.firstUnreadAbout(i.ref, at).then(after(function (n) { hideMsg(me(), id, upTo, { at: at, n: n, seq: seq, f0: f0 }); }),\n        after(function (e) { S2.toast("It could not be removed. " + whyNot(e), "err"); }));\n')
    && inbox.includes("i.alsoUnread = also && also.n ? { ts: also.n.ts, us: also.n.us } : null;") && inbox.includes("      if (i.alsoUnread) earliest(i.alsoUnread);\n")
    && inbox.indexOf("  var floorRead = {}, acting = {};\n") > 0 && es5(inbox.slice(inbox.indexOf("  var floorRead = {}, acting = {};\n"), inbox.indexOf("    var row = S2.$('[data-w=\"inbox\"] [data-row=\"'"))));
  A("fourth review: that read asks the league for the member's oldest unread alert about the item after the bound, oldest first then by id, one row, and says when it cannot",
    live.includes('.eq("profile_id", who).eq("link_param", String(param)).eq("read", false).gt("created_at", after)\n      .order("created_at", { ascending: true }).order("id", { ascending: true }).limit(1)')
    && live.includes('if (r.error) throw new Error("Your alerts about it could not be read: " + r.error.message);'));
  A("fourth review: Try again that fails again in the same words says them again, and a read that succeeds clears what was said with the Inbox on screen or not",
    inbox.includes("if (was && errNow() === was && (saidN[key] || 0) === n0) { announced[key] = null; if (S2.$('#page [data-w=\"inbox\"]')) paintInbox(me()); }")
    && /S2\.live\.on\("notifs", function \(\) \{[\s\S]{0,1500}?if \(!N\.mineErr\) announced\.mine = null;\n    if \(!N\.alertsErr\) announced\.alerts = null;\n    if \(S2\.\$\('#page \[data-w="inbox"\]'\)\) paintInbox\(me\(\)\); else \{ refreshNav\(\); S2\.nav\.sync\(\); \}/.test(inbox));
  A("fourth review: the bell's seat reads: a list counts as held from a read that landed for this member (firstFor), a full read that holds none of the alerts held reads who the member is once (missed), and Try again's read settles with both reads (N.reload)",
    live.includes("  var firstFor = null, firstFail = null;\n") && live.includes("held = firstFor === who, afterFail = !held && firstFail === who;") && live.includes("(!!edge && N.more); firstFor = who; firstFail = null;\n") && /if \(!user\) \{[^\n]*firstFor = null; firstFail = null;/.test(live)
    && live.includes("if (held && fresh.length === lim && !fresh.some(function (n) { return had[n.id]; })) seatChanged(fresh, true);")
    && live.includes("function seatChanged(list, missed) {") && live.includes("if (!due.length && !missed) return;") && live.includes("return Promise.all([readFirst(sb), countUnread(sb)]);"));
  A("fourth review: a sign-in folded into the queued one settles once that one has run (run's done), so S2.refreshViewer answers after the member is read again",
    live.includes("if (applying) return new Promise(function (res) { queued = { sess: sess, quiet: (queued ? queued.quiet : true) && quiet, done: (queued ? queued.done : []).concat(res) }; });")
    && live.includes("if (nx) { var fin = function () { nx.done.forEach(function (f) { f(); }); }; return run(nx.sess, nx.quiet).then(fin, function (e) { fin(); throw e; }); }"));
  /* fifth review of v5.57 (5b, 5c and 5d run them) */
  A("fifth review: each press that removes is numbered; one whose floor read lands after a newer press keeps its own Undo, leaves the Undo slot and Ctrl+Z to a newer removal whose toast still holds them, and moves the focus only from where the press left it",
    inbox.includes("  var pressed = 0, slot = 0;\n") && inbox.includes("var seq = also ? also.seq : 0, f0 = also ? also.f0 : document.activeElement, who = uid();")
    && inbox.includes("      if (!seq) seq = ++pressed;   /* a read again for an item that moved meanwhile is still its first press */")
    && inbox.includes("    if (!seq) seq = ++pressed;\n    var latest = seq > slot;\n")
    && inbox.includes("var focusHere = function () { var a = document.activeElement; return !also || !a || a === document.body || a === f0 || a === S2.$('[data-w=\"inbox\"]') || !!(row && row.contains(a)); };")
    && inbox.includes("      var k = focusHere();\n      paintInbox(me());\n") && inbox.includes("if (to && k) to.focus({ preventScroll: true });")
    && es5(inbox.slice(inbox.indexOf("  var pressed = 0, slot = 0;"), inbox.indexOf("  function leave(row, then) {"))));
  /* sixth review of v5.57 (5d plays the orders) */
  A("sixth review: the Undo slot is held by a press's number (slot), taken by a newer landing and given up when its toast goes (onGone), so a late removal finds it free",
    inbox.includes("    var latest = seq > slot;\n") && inbox.includes('    if (latest) { undo.key = "z"; slot = seq; }\n')
    && inbox.includes("onGone: function () { if (slot === seq) slot = 0; }") && inbox.indexOf("slot = seq; }") < inbox.indexOf("offer = S2.toast((stays"));
  /* v5.57 (seventh review of v5.57): a reply or a withdrawal sent while the read is out holds the removal until it lands
     (acting, actOn): written, it drops the removal; not written, the removal goes on. 5d plays the orders */
  const ACTON = "  function actOn(id, w) {\n    var s = floorRead[id]; if (!s) return w;\n    var a = acting[id] = acting[id] || { n: 0, wait: [] };\n    a.n++;\n"
    + "    var landed = function (written) {\n      if (written && floorRead[id] === s) delete floorRead[id];\n"
    + "      if (acting[id] === a && --a.n === 0) { delete acting[id]; a.wait.forEach(function (f) { f(); }); }\n    };\n"
    + "    w.then(function () { landed(true); }, function () { landed(false); });\n    return w;\n  }\n";
  A("sixth review: a read still out lands only while its press's number is held, and a press that removes at once drops it; (seventh review) a reply or a withdrawal sent meanwhile holds it until the act lands, written dropping it and refused letting it go on, and a press meanwhile reads again under its own number",
    inbox.includes("    if (!also) delete floorRead[id];   /* this press removes it now: a read still out for it lands on nothing (above) */\n")
    && inbox.indexOf("    if (!also) delete floorRead[id];") > inbox.indexOf("      floorRead[id] = seq;") && inbox.indexOf("    if (!also) delete floorRead[id];") < inbox.indexOf("    var latest = seq > slot;")
    && inbox.includes(ACTON) && es5(ACTON) && count(code(inbox), "actOn(") === 3
    && inbox.includes('    var w = actOn(id, i.kind === "cases" ? S2.write("action_messages.insert", ')
    && inbox.indexOf("    var w = actOn(id, ") > inbox.indexOf('var f = e.target.closest("[data-inbox-reply]"); if (!f) return;') && inbox.indexOf("    var w = actOn(id, ") > inbox.indexOf("    btn.disabled = true; err.hidden = true;\n")
    && inbox.includes('        actOn(id, S2.write("withdraw_trade_request", { p_request: i.rec.id }, { as: who })).then(function () { return S2.notifs.mine(true); })')
    && !/delete floorRead\[id\];\s+\/\* a removal still waiting/.test(inbox)
    && inbox.includes("      delete acting[id];   /* a press after a reply or a withdrawal was sent: that act no longer drops this removal (above) */\n")
    && inbox.indexOf("      delete acting[id];") > inbox.indexOf("      if (floorRead[id] && !acting[id]) return;") && inbox.indexOf("      delete acting[id];") < inbox.indexOf("      floorRead[id] = seq;\n"));
  A("fifth review: Try again says the error again only if nothing said it since the click (saidN counts each box said)",
    inbox.includes("  var saidN = {};\n") && inbox.includes("announced[key] = msg; saidN[key] = (saidN[key] || 0) + 1; return html;") && inbox.includes("was = errNow(), n0 = saidN[key] || 0;"));
  A("fifth review: the first read that lands after a failed first read reads who the member is once more for a seat alert on its page or a full page (firstFail), and a sign-out forgets it; the window it leaves carries its marker",
    live.includes("        if (firstFor !== who) firstFail = who;\n") && live.includes("      if (afterFail) seatChanged(fresh, fresh.length === lim);")
    && live.includes("     shortcut: a seat change landing between the sign-in's read of who the member is and its first alerts read is still\n")
    && es5(live.slice(live.indexOf("  var firstFor = null, firstFail = null;"), live.indexOf("  var viewerFor = {};"))));

  console.log("\n5b. The bell's reads, and who the member is, run against stand-in databases (RUN; review, sixth and seventh reviews of v5.57)");
  {
    /* the bell section of js/live.js, run as written, against a database stand-in whose answers wait until the test lets
       them land, so the orders the review found can be played out */
    const L = R("src/s2/js/live.js");
    /* sixteenth review of v5.57: the lines js/live.js declares its module names on, read from the file, so a harness that runs a
       slice declares what the page declares around it. Each must be found once: a missing line fails loudly, never skips */
    const liveVars = (...heads) => heads.map((h) => { const i = L.indexOf(h); if (i < 0 || L.indexOf(h, i + 1) >= 0) throw new Error("js/live.js: a declaration line was not found once: " + h); return L.slice(i, L.indexOf("\n", i) + 1); }).join("");
    const sect = L.slice(L.indexOf("  /* ================================================================ the bell"), L.indexOf("  /* ================================================================ the pulse"));
    const T0 = Date.parse("2026-12-13T12:00:00Z"), iso = (k) => new Date(T0 + k * 60000).toISOString().slice(0, 19) + ".123456+00:00";
    const alert = (k) => ({ id: "a" + String(k).padStart(3, "0"), profile_id: "ME", type: "stat", title: "Alert " + k, body: "", link_view: "game", link_param: "g" + k, read: false, created_at: iso(k), silent: false, hidden_at: null });
    /* second review of v5.57: the stand-in keeps the order the page asks for and only the columns it selects (a read that lost
       its order, newest first then by id, or a column the Inbox uses, fails here; rows are stored oldest first), records each
       read (net.log), can refuse one (net.fail), holds the channel's join callback (net.joins) and, for a test that passes
       later, the timers of 2 seconds or more (the rejoin's catch-up), to run them itself */
    const net = { db: null, out: [], subs: [], joins: [], log: [], fail: null };
    const ev = (q) => {
      if (net.fail && net.fail(q)) return { data: null, count: null, error: { message: "The league could not be reached." } };
      let rows = (net.db[q.table] || []).slice();
      /* fourth review of v5.57: gt too (S2.notifs.firstUnreadAbout), compared as the league compares times, to the microsecond */
      for (const [c, op, v] of q.f) rows = rows.filter((r) => op === "eq" ? String(r[c]) === String(v) : op === "is" ? r[c] == v : op === "in" ? v.includes(r[c]) : op === "gt" ? us(r[c]) > us(v) : true);
      const m = q.or && q.or.match(/^created_at\.(lt|gt)\."([^"]+)",and\(created_at\.eq\."[^"]+",id\.(lt|gte)\.([^)]+)\)$/);
      if (m) { const t = us(m[2]); rows = rows.filter((r) => { const u = us(r.created_at), tie = m[3] === "lt" ? r.id < m[4] : r.id >= m[4]; return (m[1] === "lt" ? u < t : u > t) || (u === t && tie); }); }
      const key = (r, c) => c === "created_at" ? us(r[c]) : r[c];
      if (q.ord.length) rows.sort((a, b) => { for (const [c, asc] of q.ord) { const x = key(a, c), y = key(b, c); if (x !== y) return (x < y ? -1 : 1) * (asc ? 1 : -1); } return 0; });
      if (q.head) return { count: rows.length, data: null, error: null };
      if (q.lim) rows = rows.slice(0, q.lim);
      const cols = q.cols && q.cols !== "*" ? q.cols.split(",") : null;
      return { data: JSON.parse(JSON.stringify(cols ? rows.map((r) => { const o = {}; cols.forEach((c) => { if (c in r) o[c] = r[c]; }); return o; }) : rows)), error: null };
    };
    const sb = {
      from(table) {
        const q = { table, f: [], or: null, lim: 0, head: false, cols: null, ord: [] };
        const b = { select(c, o) { q.cols = c || null; if (o && o.head) q.head = true; return b; }, eq(c, v) { q.f.push([c, "eq", v]); return b; }, is(c, v) { q.f.push([c, "is", v]); return b; },
          in(c, v) { q.f.push([c, "in", v]); return b; }, gt(c, v) { q.f.push([c, "gt", v]); return b; }, or(x) { q.or = x; return b; }, order(c, o) { q.ord.push([c, !(o && o.ascending === false)]); return b; }, limit(n) { q.lim = n; return b; },
          then(res, rej) { const answer = ev(q); net.log.push(q); return new Promise((r) => net.out.push({ q, r: () => r(answer) })).then(res, rej); } };
        return b;
      },
      channel() { const ch = { on(kind, f, fn) { net.subs.push({ f, fn }); return ch; }, subscribe(fn) { if (fn) net.joins.push(fn); return ch; } }; return ch; },
      removeChannel() {}
    };
    const tick = () => new Promise((r) => setImmediate(r));
    const release = async (pick) => { const now = net.out.filter((x) => !pick || pick(x.q)); net.out = net.out.filter((x) => now.indexOf(x) < 0); now.forEach((x) => x.r()); await tick(); await tick(); };
    const drain = async () => { for (let k = 0; k < 40 && net.out.length; k++) await release(); };
    const page = (db, opts) => {
      opts = opts || {};
      net.db = Object.assign({ notifications: [], action_requests: [], direct_messages: [], inbox_marks: [] }, db); net.out = []; net.subs = []; net.joins = []; net.log = []; net.fail = opts.fail || null;
      const later = opts.later;
      const c = { S2: { session: { profileId: "ME" }, LIVE: true, live: { emit() {}, on() {} }, $: () => null, fmt: String, notifRoute: () => "#/you", refreshViewer: opts.refreshViewer || (() => Promise.resolve()), M: null, ensureSb: () => sb },
        console: { error() {}, warn() {}, log() {} }, document: { addEventListener() {}, visibilityState: "visible" }, window: { addEventListener() {} },
        setTimeout: (fn, ms) => later && ms >= 2000 ? (later.push({ fn, ms }), 0) : setTimeout(fn, ms), clearTimeout, Promise };
      vm.createContext(c); vm.runInContext(STRICT + usSrc, c);
      /* sixteenth review of v5.57: with the page's member bound (drawnFor and S2.drawnFor), as js/live.js runs the bell in one
         scope with repaint, so a write to it in the bell fails the check after 5b's run harness */
      vm.runInContext(STRICT + "(function () { var notifCh = null;\n  var drawnFor = \"ME\";\n  S2.drawnFor = function () { return drawnFor; };\n" + sect + "\nS2.__notifsFor = notifsFor; S2.__readFirst = function () { return readFirst(S2.ensureSb()); }; })();", c, { filename: "live.js (the bell)" });
      c.S2.__notifsFor({ id: "ME" });
      page.c = c;
      return c.S2.notifs;
    };
    {
      const N = page({});
      await release((q) => q.table === "notifications");
      let first = false, forced = false;
      N.mine().then(() => { first = true; });   /* the read the sign-in sent, still out */
      N.mine(true).then(() => { forced = true; });   /* a message arrived meanwhile: a follow-up chained on that read */
      N.pending++; N.gen++;   /* one of the member's Inbox writes is out */
      await release();   /* the first read lands across it: set aside until the write lands */
      N.mine();   /* the Remove's repaint starts a new read */
      N.gen++; N.pending = 0; N.flushSettled();   /* the write lands */
      await drain();
      A("a read set aside behind the member's own change, a repaint's read, and a forced read all settle (they waited on each other for the life of the page)",
        first && forced && net.out.length === 0, JSON.stringify({ first, forced, out: net.out.length }));
    }
    {
      const al = []; for (let k = 1; k <= 120; k++) al.push(alert(k));
      const N = page({ notifications: al }); await drain();
      const o = N.older(); await drain(); await o;
      const held = N.list.length;
      al.forEach((n) => { n.read = true; });   /* Mark all read on another device */
      N.reload(); await drain();
      A("after Show older, a catch-up reads every alert held: a Mark all read made on another device reaches the older page too",
        held === 100 && N.list.length === 100 && N.list.every((n) => n.read) && N.unreadTotal === 0,
        JSON.stringify({ held, n: N.list.length, unread: N.list.filter((n) => !n.read).length, total: N.unreadTotal }));
    }
    {
      const al = []; for (let k = 1; k <= 60; k++) al.push(alert(k));
      const N = page({ notifications: al }); await drain();
      for (let k = 61; k <= 120; k++) al.push(alert(k));   /* sixty alerts the tab missed (asleep, no Realtime) */
      N.reload(); await drain();
      for (let k = 0; k < 6 && N.more; k++) { const o = N.older(); await drain(); await o; }
      const got = N.list.map((n) => n.id).sort().join(), want = al.map((n) => n.id).sort().join();
      A("after more than a page of missed alerts, the catch-up and Show older reach every alert, with no gap", got === want,
        "missing " + al.map((n) => n.id).filter((id) => !N.list.some((n) => n.id === id)).join(" "));
    }
    {
      const al = [alert(1), alert(2)];
      const N = page({ notifications: al });   /* the newest alerts and the count are out, read before the new alert */
      const x = alert(3); al.push(x);
      const ins = net.subs.filter((s) => s.f.table === "notifications" && s.f.event === "INSERT")[0];
      ins.fn({ new: x });
      await drain();
      A("an alert Realtime brings while the newest alerts and the count are being read stays in the list and in the count",
        N.list.some((n) => n.id === x.id) && N.unreadTotal === 3, JSON.stringify({ ids: N.list.map((n) => n.id), total: N.unreadTotal }));
      A("the page listens for its own marks changed elsewhere (filtered to the member)", net.subs.some((s) => s.f.table === "inbox_marks" && s.f.filter === "profile_id=eq.ME"));
    }
    /* ---- second review of v5.57 (2026-12-13): the orders it found, played against the bell as written */
    const ins = (row) => net.subs.filter((s) => s.f.table === "notifications" && s.f.event === "INSERT")[0].fn({ new: JSON.parse(JSON.stringify(row)) });
    const land = async (x) => { net.out = net.out.filter((y) => y !== x); x.r(); await tick(); await tick(); };
    const reads = (table, from) => net.log.slice(from || 0).filter((q) => q.table === table && !q.head).length;
    const soon = async () => { await new Promise((r) => setTimeout(r, 450)); await drain(); };   /* the timed reads under 2 seconds (countSoon, alertsSoon, mineSoon) */
    const k3 = (n) => +n.id.slice(1);
    {
      const al = [alert(1), alert(2)];
      const N = page({ notifications: al }); await drain();   /* the sign-in reads land: the list holds both, a001 the oldest */
      N.reload();   /* a catch-up: the newest alerts and the count are out, read before the new alert */
      const x = alert(3); al.push(x); ins(x);   /* newer than all held, so the oldest held does not move: alertGen alone sends the read again */
      await drain();
      A("second review: an alert Realtime brings while a catch-up read is out stays in the list (the read sent before it is sent again; the oldest held did not move)",
        N.list.map((n) => n.id).join() === "a003,a002,a001" && N.unreadTotal === 3, JSON.stringify({ ids: N.list.map((n) => n.id), total: N.unreadTotal }));
      A("...the alerts come newest first by the order the read asks for, with the columns the Inbox uses (the stand-in keeps both)",
        N.list.every((n) => n.ts === iso(k3(n)) && n.param === "g" + k3(n) && n.read === false && n.title === "Alert " + k3(n)), JSON.stringify(N.list[0]));
    }
    {
      const al = []; for (let k = 1; k <= 60; k++) al.push(alert(k));
      const N = page({ notifications: al }); await drain();
      const o = N.older(); await drain(); await o;   /* every alert held, nothing older to read (N.more false) */
      const held = N.list.length, more = N.more;
      al[0].hidden_at = "2026-12-13T21:00:00.000001+00:00"; N.reload(); await drain();   /* the oldest removed on the member's phone ... */
      al[0].hidden_at = null; N.reload(); await drain();   /* ... and put back (Undo) */
      A("second review: with more than a page held and nothing older left, an alert removed and put back elsewhere while it was the oldest comes back (it dropped out until a reload)",
        held === 60 && more === false && N.list.length === 60 && N.list.some((n) => n.id === "a001") && N.more === false, JSON.stringify({ held, more, now: N.list.length, a001: N.list.some((n) => n.id === "a001") }));
    }
    {
      const al = [alert(1), alert(2)];
      const N = page({ notifications: al }); await drain();
      N.reload();   /* a read: both unread */
      al.forEach((n) => { n.read = true; });   /* Mark all read on another device */
      N.reload();   /* a second read: both read */
      const two = net.out.filter((x) => x.q.table === "notifications" && !x.q.head);
      await land(two[1]); await land(two[0]);   /* the second lands first, the first after it */
      await drain();
      A("second review: only the newest read of the alerts decides; an older one landing last never puts back as unread an alert read meanwhile",
        two.length === 2 && N.list.length === 2 && N.list.every((n) => n.read) && N.unreadTotal === 0 && N.unread() === 0, JSON.stringify({ reads: two.length, unread: N.list.filter((n) => !n.read).length, total: N.unreadTotal }));
    }
    {
      const al = [alert(1)];
      const N = page({ notifications: al }); await drain();
      const x = alert(2); al.push(x);
      N.reload();   /* the newest alerts and the count, both sent after the alert landed */
      await release((q) => q.head);   /* the count answers first: the new alert is in it */
      ins(x);   /* then its Realtime event: the list does not hold it yet, so it is added and counted, once too many ... */
      await drain(); await soon();   /* ... and the count is read again, once the burst stops (countSoon, third review) */
      A("second review: an alert a count answered with before its Realtime event arrived is counted once, not twice (the bell kept a phantom unread)",
        N.unreadTotal === 2 && N.unread() === 2 && N.list.length === 2, JSON.stringify({ total: N.unreadTotal, unread: N.unread(), n: N.list.length }));
    }
    {
      let viewer = 0;
      const al = [alert(1)];
      const N = page({ notifications: al }, { refreshViewer: () => { viewer++; return Promise.resolve(); } }); await drain();
      const x = Object.assign(alert(2), { type: "role", title: "You now hold a seat" }); al.push(x);
      const from = net.log.length;
      N.reload(); await drain();   /* a catch-up read brings the alert in before its Realtime event */
      const heldFirst = N.list.some((n) => n.id === x.id), byRead = viewer;
      ins(x); await drain();
      /* third review of v5.57: the read that finds it does it (seatChanged), and the event after it does not do it again */
      A("second review: a seat change a catch-up read brought in first still reads who the member is, then their cases (Team HQ waited for a reload); third review: once, by the read",
        heldFirst && byRead === 1 && viewer === 1 && reads("action_requests", from) === 1 && N.list.filter((n) => n.id === x.id).length === 1 && N.unreadTotal === 2,
        JSON.stringify({ heldFirst, byRead, viewer, caseReads: reads("action_requests", from), copies: N.list.filter((n) => n.id === x.id).length, total: N.unreadTotal }));
    }
    {
      const N = page({ notifications: [alert(1)], action_requests: [{ id: "c1", profile_id: "ME", type: "complaint", route: "league", status: "open", subject: "A private complaint", details: "x", response: null, created_at: iso(2), updated_at: iso(2), decided_at: null, suspension_id: null, appeal_of: null }],
        direct_messages: [{ id: "d1", sender_id: "YOU", recipient_id: "ME", body: "A private message", created_at: iso(3), read_at: null, deleted_at: null, edited_at: null }],
        inbox_marks: [{ profile_id: "ME", kind: "dm", ref: "YOU", read_through: null, hidden_through: null }] });
      page.c.S2.session.profileId = null; page.c.S2.__notifsFor(null);   /* the sign-in reads are out when the member signs out (another tab) */
      await drain();
      A("second review: reads sent for a member who then signs out are never kept: no alerts, count, cases, messages or marks wait in memory for the next member",
        N.list === null && N.unreadTotal === null && N.cases === null && N.dms === null && N.marks === null && N.alertsErr === null,
        JSON.stringify({ list: N.list, total: N.unreadTotal, cases: N.cases, dms: N.dms, marks: N.marks }));
    }
    {
      const N = page({ notifications: [alert(1)] }, { fail: (q) => q.table === "notifications" && !q.head }); await drain();
      const said = N.alertsErr, shown = N.list && N.list.length;
      net.fail = null; N.reload(); await drain();
      A("second review: a failed read of the alerts is kept to be said (the Inbox shows it with Try again), never an empty Inbox; a good read clears it",
        said === "The league could not be reached." && shown === 0 && N.alertsErr === null && N.list.length === 1, JSON.stringify({ said, shown, after: N.alertsErr, n: N.list && N.list.length }));
    }
    {
      const later = [];
      const N = page({ notifications: [alert(1)] }, { later }); await drain();
      const from = net.log.length;
      net.joins.forEach((f) => f("SUBSCRIBED"));   /* the channel joins */
      const onJoin = net.log.slice(from).map((q) => q.table + (q.head ? " count" : "")).join();
      await drain();
      const from2 = net.log.length;
      net.joins.forEach((f) => { f("CHANNEL_ERROR"); f("SUBSCRIBED"); });   /* it drops and joins again */
      const atOnce = net.log.length - from2, waits = later.map((t) => t.ms);
      later.splice(0).forEach((t) => t.fn()); await drain();
      const onRejoin = net.log.slice(from2).map((q) => q.table + (q.head ? " count" : ""));
      A("second review: on its first join the channel reads the newest alerts and the count again (what landed before it joined)",
        net.joins.length === 1 && onJoin === "notifications,notifications count", onJoin);
      A("...on a rejoin, after 2 to 30 seconds (a crowd that reconnects together reads apart), the alerts, the count, the cases and the conversations",
        atOnce === 0 && waits.length === 1 && waits[0] >= 2000 && waits[0] < 30000 && ["notifications", "notifications count", "action_requests", "direct_messages", "inbox_marks"].every((t) => onRejoin.includes(t)),
        JSON.stringify({ atOnce, waits, onRejoin }));
      net.joins.forEach((f) => f("SUBSCRIBED"));
      page.c.S2.session.profileId = null; page.c.S2.__notifsFor(null);
      const from3 = net.log.length; later.splice(0).forEach((t) => t.fn());
      A("...and nothing once the member has signed out", net.log.length === from3, String(net.log.length - from3));
    }
    {
      const N = page({ notifications: [alert(1)] }); await drain();
      N.pending++; N.gen++;   /* the member's Inbox writes are out (a run of Removes) */
      for (let k = 0; k < 6; k++) { N.mine(true); await drain(); }   /* six reads land across them: each is set aside */
      const from = net.log.length;
      N.gen++; N.pending = 0; N.flushSettled();   /* the writes land */
      await drain(); await drain();
      const again = reads("inbox_marks", from);
      A("second review: reads set aside while the member's writes were out are read again as one read and the one chained on it, not one after another (six ran six)",
        again >= 1 && again <= 2 && net.out.length === 0, String(again));
    }
    /* third review of v5.57 */
    {
      /* a count sent before an alert landed answers after a read that holds it and before its Realtime event, so it stands:
         only the event's own count read (countSoon, which runs for an alert held already) puts the bell right */
      const al = [alert(1)];
      const N = page({ notifications: al }); await drain();
      N.recount();   /* a count, sent while only the first alert is there */
      const stale = net.out.filter((y) => y.q.head)[0];
      const x = alert(2); al.push(x);
      page.c.S2.__readFirst();   /* a read sent after it landed: it holds it */
      await release((q) => !q.head);
      await land(stale);   /* the newest count sent, so it stands: one unread, though two are */
      const wrong = N.unreadTotal;
      ins(x); await soon();   /* its event: held already, so nothing is added; the count is read again */
      A("third review: a count that answered without an alert a read already holds is put right by that alert's event (its count read runs for a held alert too)",
        !!stale && wrong === 1 && N.unreadTotal === 2 && N.list.filter((n) => n.id === x.id).length === 1, JSON.stringify({ wrong, total: N.unreadTotal }));
    }
    {
      let viewer = 0;
      const N = page({ notifications: [Object.assign(alert(1), { type: "role" })] }, { refreshViewer: () => { viewer++; return Promise.resolve(); } }); await drain();
      A("third review: the first read after a sign-in, holding a seat change already, does not read who the member is again (the sign-in did)", viewer === 0 && N.list.length === 1, String(viewer));
    }
    {
      /* reads timed for the member (alertsSoon after an alert changed elsewhere, mineSoon after a message) and events already
         on their way when the channel was removed change nothing after a sign-out */
      const N = page({ notifications: [alert(1)] }); await drain();
      const upd = net.subs.filter((y) => y.f.table === "notifications" && y.f.event === "UPDATE")[0], dm = net.subs.filter((y) => y.f.table === "direct_messages")[0];
      upd.fn({ new: Object.assign(alert(1), { read: true }) }); dm.fn({ new: {} });   /* both reads are timed */
      page.c.S2.session.profileId = null; page.c.S2.__notifsFor(null);
      const from = net.log.length;
      ins(alert(3)); upd.fn({ new: alert(1) }); dm.fn({ new: {} });   /* late events */
      await soon();
      A("third review: after a sign-out no timed read is sent and no late event changes anything (the bell and the Inbox stay cleared)",
        net.log.length === from && N.list === null && N.unreadTotal === null && N.cases === null, JSON.stringify({ sent: net.log.slice(from).map((q) => q.table), list: N.list, total: N.unreadTotal }));
    }
    {
      /* a first join that comes only after the channel failed (Realtime down when the page opened) is a rejoin */
      const later = [];
      page({ notifications: [alert(1)] }, { later }); await drain();
      const from = net.log.length;
      net.joins.forEach((f) => { f("TIMED_OUT"); f("SUBSCRIBED"); });
      const atOnce = net.log.length - from, waits = later.map((t) => t.ms);
      later.splice(0).forEach((t) => t.fn()); await drain();
      const read = net.log.slice(from).map((q) => q.table + (q.head ? " count" : ""));
      A("third review: a first join after the channel failed reads like a rejoin: after 2 to 30 seconds, the alerts, the count, the cases and the conversations",
        atOnce === 0 && waits.length === 1 && waits[0] >= 2000 && waits[0] < 30000 && ["notifications", "notifications count", "action_requests", "direct_messages", "inbox_marks"].every((t) => read.includes(t)),
        JSON.stringify({ atOnce, waits, read }));
    }
    {
      /* a follow-up chained on a read that then crossed the member's change: the retry, sent once the change settled, is its
         read, so nothing more runs when that read lands (it ran one more full read, and cleared the follow-up chained on the
         retry) */
      const N = page({}); await release((q) => q.table === "notifications");
      let f1 = false, f2 = false;
      N.mine(true).then(() => { f1 = true; });   /* chained on the sign-in's read, still out */
      N.pending++; N.gen++;   /* one of the member's writes is out */
      await release();   /* the sign-in's read lands across it: set aside */
      N.gen++; N.pending = 0; N.flushSettled();   /* the write lands: the retry goes */
      await tick(); await tick();
      N.mine(true).then(() => { f2 = true; });   /* chained on the retry */
      await drain();
      const caseReads = reads("action_requests", 0);
      A("third review: a follow-up let go when its read was set aside runs nothing more: the sign-in's read, the retry and the retry's follow-up, three reads, not four",
        f1 && f2 && caseReads === 3 && net.out.length === 0, JSON.stringify({ f1, f2, caseReads, out: net.out.length }));
    }
    /* fourth review of v5.57 */
    {
      /* a first read that failed left the list empty but held, so the next good read took every seat alert on its page for
         new and read who the member is again (firstFor: a list held from a read that landed, for this member).
         v5.57 (fifth review of v5.57): this check pinned no read of who the member is here, and with it a miss: the page
         cannot tell these seat alerts (older than the sign-in) from a seat change made while the first read was failing
         (the next order), so the first good read after a failed one reads who the member is once (firstFail), for nothing
         here; and only once */
      let viewer = 0;
      const N = page({ notifications: [Object.assign(alert(1), { type: "role" }), Object.assign(alert(2), { type: "request" })] },
        { fail: (q) => q.table === "notifications" && !q.head, refreshViewer: () => { viewer++; return Promise.resolve(); } }); await drain();
      const failed = N.alertsErr, from = net.log.length;
      net.fail = null; N.reload(); await drain();
      A("fifth review: a good read after a failed first read, holding seat alerts, reads who the member is once (it cannot tell them from a seat change made meanwhile), then the cases",
        failed === "The league could not be reached." && N.alertsErr === null && N.list.length === 2 && viewer === 1 && reads("action_requests", from) === 1,
        JSON.stringify({ failed, viewer, n: N.list && N.list.length, caseReads: reads("action_requests", from) }));
      viewer = 0; const from2 = net.log.length; N.reload(); await drain();
      A("...and the read after it is no first read: nothing new, so no read of who the member is", viewer === 0 && reads("action_requests", from2) === 0, JSON.stringify({ viewer }));
    }
    {
      /* fifth review of v5.57, the reviewer's order: the sign-in read who the member is (no seat), its first alerts read failed,
         the commissioner made the member a GM (a role alert whose event never came: the channel had not joined), and the
         next read landed. It was taken for a first read, so who the member is was never read again and Team HQ stayed hidden */
      let viewer = 0;
      const al = [alert(1)];
      const N = page({ notifications: al }, { fail: (q) => q.table === "notifications" && !q.head, refreshViewer: () => { viewer++; return Promise.resolve(); } }); await drain();
      const failed = N.alertsErr;
      al.push(Object.assign(alert(2), { type: "role" }));   /* the promotion, with no event */
      net.fail = null; const from = net.log.length; N.reload(); await drain();
      A("fifth review: a seat change made while the first alerts read was failing is found by the next good read: who the member is is read once, then the cases",
        failed === "The league could not be reached." && viewer === 1 && reads("action_requests", from) === 1 && N.list.some((n) => n.id === "a002"),
        JSON.stringify({ failed, viewer, caseReads: reads("action_requests", from) }));
    }
    {
      /* ...with no seat alert on a page that is not full, a failed first read costs nothing more */
      let viewer = 0;
      const N = page({ notifications: [alert(1), alert(2)] }, { fail: (q) => q.table === "notifications" && !q.head, refreshViewer: () => { viewer++; return Promise.resolve(); } }); await drain();
      net.fail = null; const from = net.log.length; N.reload(); await drain();
      A("...a good read after a failed first read with no seat alert, on a page that is not full, reads who the member is no more",
        viewer === 0 && reads("action_requests", from) === 0 && N.list.length === 2 && N.alertsErr === null, JSON.stringify({ viewer }));
    }
    {
      /* ...a full page after a failed first read: a seat change may lie below it (missed), so who the member is is read once */
      let viewer = 0;
      const al = [alert(1), Object.assign(alert(2), { type: "role" })]; for (let k = 3; k <= 54; k++) al.push(alert(k));
      const N = page({ notifications: al }, { fail: (q) => q.table === "notifications" && !q.head, refreshViewer: () => { viewer++; return Promise.resolve(); } }); await drain();
      net.fail = null; N.reload(); await drain();
      A("...and a full page after a failed first read reads who the member is once (a seat change may lie below it)",
        viewer === 1 && N.list.length === 50 && !N.list.some((n) => n.id === "a002") && N.more === true, JSON.stringify({ viewer, n: N.list.length }));
    }
    {
      /* ...and a sign-out forgets a failed first read: the same member signing in again is read by that sign-in */
      let viewer = 0;
      const N = page({ notifications: [Object.assign(alert(1), { type: "role" })] }, { fail: (q) => q.table === "notifications" && !q.head, refreshViewer: () => { viewer++; return Promise.resolve(); } }); await drain();
      const failed = N.alertsErr;
      net.fail = null; page.c.S2.session.profileId = null; page.c.S2.__notifsFor(null);
      page.c.S2.session.profileId = "ME"; page.c.S2.__notifsFor({ id: "ME" }); await drain();
      A("...and a sign-out forgets it: the member's next first read, after a sign-in that read who they are, reads it no more",
        failed === "The league could not be reached." && viewer === 0 && N.list.length === 1 && N.alertsErr === null, JSON.stringify({ failed, viewer }));
    }
    {
      /* the list held for the last member is not this member's: the first read for one who signed in after another found every
         seat alert of theirs new and read who they are again */
      let viewer = 0;
      const N = page({ notifications: [alert(1)] }, { refreshViewer: () => { viewer++; return Promise.resolve(); } }); await drain();
      net.db.notifications = [Object.assign(alert(5), { id: "b005", profile_id: "B", type: "role" })];   /* the league answers for B now (RLS) */
      page.c.S2.session.profileId = "B"; page.c.S2.__notifsFor({ id: "B" }); await drain();
      A("fourth review: the first read for a member who signed in after another reads who they are no more (the sign-in did)",
        viewer === 0 && N.list.length === 1 && N.list[0].id === "b005", JSON.stringify({ viewer, ids: N.list.map((n) => n.id) }));
    }
    {
      /* more than a page of alerts landed while the channel was down: the read holds none of the alerts held before, so a seat
         change among the ones it passed over was never seen; who the member is is read once (missed), then the cases */
      let viewer = 0;
      const al = [alert(1), alert(2), alert(3)];
      const N = page({ notifications: al }, { refreshViewer: () => { viewer++; return Promise.resolve(); } }); await drain();
      al.push(Object.assign(alert(4), { type: "role" }));   /* the seat change, passed over below the page */
      for (let k = 5; k <= 54; k++) al.push(alert(k));   /* fifty newer: a full page holding none of the three */
      const from = net.log.length;
      N.reload(); await drain();
      A("fourth review: a full read that holds none of the alerts held reads who the member is once (missed), then the cases",
        viewer === 1 && reads("action_requests", from) === 1 && N.list.length === 50 && !N.list.some((n) => n.id === "a004") && N.more === true,
        JSON.stringify({ viewer, caseReads: reads("action_requests", from), n: N.list.length, more: N.more }));
      viewer = 0; al.push(alert(55), alert(56));
      const from2 = net.log.length; N.reload(); await drain();
      A("...and a read that holds some of them (two new, no seat change) reads who the member is no more", viewer === 0 && reads("action_requests", from2) === 0 && N.list.length === 50,
        JSON.stringify({ viewer, caseReads: reads("action_requests", from2) }));
    }
    {
      /* a removal's floor reads the member's oldest unread alert about the item past the pages on hand (js/inbox.js hideMsg) */
      const al = [alert(1), Object.assign(alert(2), { link_param: "c9" }), Object.assign(alert(3), { link_param: "c9", read: true }),
        Object.assign(alert(4), { link_param: "c9", profile_id: "YOU" }), Object.assign(alert(5), { link_param: "c8" }), Object.assign(alert(6), { link_param: "c9" }), Object.assign(alert(7), { link_param: "c9" })];
      const N = page({ notifications: al }); await drain();
      const from = net.log.length;
      let got = "unset"; N.firstUnreadAbout("c9", iso(2)).then((n) => { got = n; }); await drain();
      const q = net.log[from] || { f: [], ord: [] };
      A("fourth review: firstUnreadAbout reads from the league the member's oldest unread alert about the item newer than the bound (not one at it, one read, another member's or another item's)",
        !!got && got.id === "a006" && got.param === "c9" && got.ts === iso(6) && got.us === us(iso(6)) && got.read === false, JSON.stringify(got));
      A("...asked as the league's floor asks: the member, the item, unread, after the bound, oldest first then by id, one row",
        q.table === "notifications" && JSON.stringify(q.f) === JSON.stringify([["profile_id", "eq", "ME"], ["link_param", "eq", "c9"], ["read", "eq", false], ["created_at", "gt", iso(2)]])
        && JSON.stringify(q.ord) === JSON.stringify([["created_at", true], ["id", true]]) && q.lim === 1, JSON.stringify(q));
      let none = "unset"; N.firstUnreadAbout("c9", iso(7)).then((n) => { none = n; }); await drain();
      net.fail = (x) => x.f.some((f) => f[0] === "link_param");
      let refused = null; N.firstUnreadAbout("c9", iso(2)).catch((e) => { refused = e.message; }); await drain();
      net.fail = null;
      let moved = null; N.firstUnreadAbout("c9", iso(2)).catch((e) => { moved = e.message; }); page.c.S2.session.profileId = "B"; await drain();
      page.c.S2.session.profileId = null;
      let out = null; N.firstUnreadAbout("c9", iso(2)).catch((e) => { out = e.message; }); await drain();
      A("...none left is null, and a read that fails, a change of member while it is out or no member rejects (the removal then waits and says so)",
        none === null && refused === "Your alerts about it could not be read: The league could not be reached." && moved === "You signed out." && out === "Sign in with Discord first.",
        JSON.stringify({ none, refused, moved, out }));
    }
    {
      /* sixteenth review of v5.57: switching the bell names no member; only a draw does (js/live.js repaint). With the page drawn
         for ME, a sign-out's switch and another member's leave the page's member as it was. A write there named the new member
         for the whole league re-read, and a press on the last member's page went out as them */
      page({}); await drain();
      page.c.S2.__notifsFor(null); await drain(); const dOut = page.c.S2.drawnFor();
      page.c.S2.__notifsFor({ id: "B" }); await drain(); const dB = page.c.S2.drawnFor();
      page.c.S2.__notifsFor(null); await drain();
      A("sixteenth review: switching the bell (a sign-out, another member signing in) leaves the member the page was drawn for as it was (only a draw names them)",
        dOut === "ME" && dB === "ME" && page.c.S2.drawnFor() === "ME", JSON.stringify({ dOut, dB }));
    }
    {
      /* the sign-in's run, as written, with its session work stood in. A call made while one is applying is folded into one
         follow-up with the newest session and (fourth review) settles once that follow-up has run: it settled at once, so
         S2.refreshViewer during a sign-in answered before the member was read again, and the cases read after a seat change
         went out under the seat the member had left */
      const runSrc = (() => { const i = L.indexOf("  function run(sess, quiet) {"); return i < 0 ? "" : L.slice(i, L.indexOf("\n  }\n", i) + 4); })();
      const rc = { S2: { load: null }, console: { error() {} }, Promise, applyCalls: [], gates: [], repaints: 0 };
      vm.createContext(rc);
      /* fifteenth review of v5.57: drawnFor is declared here as js/live.js declares it beside run (strict, as the page runs).
         sixteenth review of v5.57: and every name js/live.js declares beside the slice, read from the file (liveVars): an edit
         that wrote one (routeOwed, painted) crashed here and ran in the page. The record of apply's calls is applyCalls, apart
         from run's own local (applied) */
      vm.runInContext(STRICT + liveVars("  var authUid, applying = false, queued = null", "  var painted = null, routeOwed = false;", "  var drawnFor = null;")
        + "function apply(sess, quiet) { applyCalls.push(sess); return new Promise(function (r) { gates.push(r); }); }\nfunction repaint() { repaints++; }\n" + runSrc, rc, { filename: "live.js (run)" });
      const st = {};
      rc.run("s1", false).then(() => { st.d1 = true; });
      rc.run("s2", false).then(() => { st.d2 = true; }); rc.run("s3", true).then(() => { st.d3 = true; });   /* both folded into one follow-up */
      await tick();
      const atFirst = rc.applyCalls.join() + "|" + !!(st.d2 || st.d3);
      rc.gates[0](); await tick(); await tick();
      const atFollow = rc.applyCalls.join() + "|" + !!(st.d1 || st.d2 || st.d3);
      rc.run("s4", true).then(() => { st.d4 = true; });   /* one more while the follow-up applies */
      rc.gates[1](); await tick(); await tick();
      const atLast = rc.applyCalls.join() + "|" + !!(st.d1 || st.d2 || st.d3 || st.d4);
      rc.gates[2](); for (let k = 0; k < 4; k++) await tick();
      A("fourth review: a sign-in folded into the queued one settles only once that one has run with the newest session, and every one folded in settles after the last",
        runSrc.length > 500 && atFirst === "s1|false" && atFollow === "s1,s3|false" && atLast === "s1,s3,s4|false" && !!(st.d1 && st.d2 && st.d3 && st.d4) && rc.applying === false && rc.queued === null,
        JSON.stringify({ atFirst, atFollow, atLast, st, applying: rc.applying }));
      A("...and a follow-up is quiet only when every call folded into it was (s2 asked for a repaint; s4 alone did not)", rc.repaints === 2, String(rc.repaints));
    }
    {
      /* sixth review of v5.57: another member (B) signs in over the member shown (ME) with no sign-out between, and B's first
         reads fail. notifsFor clears ME's Inbox first, as a sign-out does: only the channel went, so ME's alerts, cases and
         conversations stayed on the page under B's name, and could be opened, read and removed as B */
      const N = page({ notifications: [alert(1), alert(2)], action_requests: [{ id: "c1", profile_id: "ME", type: "complaint", status: "open", created_at: iso(1) }],
        direct_messages: [{ id: "d1", sender_id: "X", recipient_id: "ME", body: "hi", created_at: iso(3), read_at: null, deleted_at: null, edited_at: null }] });
      await drain();
      const before = { list: (N.list || []).length, cases: (N.cases || []).length, dms: (N.dms || []).length };
      page.c.S2.session.profileId = "B"; net.fail = () => true;
      page.c.S2.__notifsFor({ id: "B" }); await drain();
      /* a failed read leaves an empty list (N.list || []) under its error box, never the rows held before */
      const after = { list: N.list, cases: N.cases, dms: N.dms, marks: N.marks, alertsErr: !!N.alertsErr, mineErr: !!N.mineErr, total: N.unreadTotal };
      A("sixth review: a member signed in over another with no sign-out between, whose first reads fail, holds none of the last member's alerts, cases or conversations, and each box says its read failed",
        before.list === 2 && before.cases === 1 && before.dms === 1 && Array.isArray(after.list) && after.list.length === 0 && after.cases === null && after.dms === null && after.marks === null
        && after.alertsErr && after.mineErr && after.total === null, JSON.stringify({ before, after }));
    }
    {
      /* seventh review of v5.57: a sign-out, and a change of hands (which runs it), forgets that there were more alerts to read
         and a failed read of the cases, so the next member is offered no Show older and shown no error of the last member's */
      const al = []; for (let k = 1; k <= 60; k++) al.push(alert(k));
      const N = page({ notifications: al }, { fail: (q) => q.table === "action_requests" }); await drain();
      const before = { more: N.more, mineErr: !!N.mineErr };
      page.c.S2.session.profileId = null; page.c.S2.__notifsFor(null);
      A("seventh review: a sign-out forgets the more alerts to read and a failed read of the cases",
        before.more === true && before.mineErr === true && N.more === false && N.mineErr === null, JSON.stringify({ before, more: N.more, mineErr: N.mineErr }));
    }
    {
      const al = []; for (let k = 1; k <= 60; k++) al.push(alert(k));
      const N = page({ notifications: al }, { fail: (q) => q.table === "action_requests" }); await drain();
      const before = { more: N.more, mineErr: !!N.mineErr };
      page.c.S2.session.profileId = "B"; net.fail = () => true;
      page.c.S2.__notifsFor({ id: "B" });
      const mid = { more: N.more, mineErr: N.mineErr };   /* before B's first reads land */
      await drain();
      A("...and so does a change of hands: before the new member's first reads land, and after they fail, there are no more alerts to read and no error of the last member's cases",
        before.more === true && before.mineErr === true && mid.more === false && mid.mineErr === null && N.more === false && !!N.mineErr, JSON.stringify({ before, mid, more: N.more }));
    }
    {
      /* seventh review of v5.57: the clear's own repaint asks for the cases unforced (here a minute after the last read); the
         next member's sign-in forces its own read */
      const N = page({}); await drain();
      const RealDate = vm.runInContext("Date", page.c);
      class Later extends RealDate { static now() { return RealDate.now() + 60000; } }
      page.c.Date = Later;
      page.c.S2.session.profileId = "B"; page.c.S2.__notifsFor(null);
      const cr = () => net.log.filter((q) => q.table === "action_requests").length, n0 = cr();
      N.mine(); await tick(); const n1 = cr();
      N.mine(true); await tick(); const n2 = cr();
      await drain();
      A("seventh review: after a clear, an unforced read of the cases (the clear's own repaint) sends nothing, and a forced one (the sign-in's) sends one",
        n1 === n0 && n2 === n0 + 1, JSON.stringify({ n0, n1, n2 }));
    }
    {
      /* seventh review of v5.57: the Inbox handed again to the member it holds (every hourly token refresh, every
         S2.refreshViewer) keeps what it holds: only the older same-member return stops apply's notifsFor(user) clearing it */
      const N = page({ notifications: [alert(1)], action_requests: [{ id: "c1", profile_id: "ME", type: "complaint", status: "open", created_at: iso(1) }] }); await drain();
      const em = []; page.c.S2.live.emit = (k, v) => em.push([k, v]);
      const list0 = N.list, cases0 = N.cases, n0 = net.log.length;
      page.c.S2.__notifsFor({ id: "ME" }); await drain();
      A("seventh review: the Inbox handed again to the member it holds keeps its alerts and cases, says nothing and reads nothing",
        N.list === list0 && N.cases === cases0 && !!list0 && list0.length === 1 && !!cases0 && cases0.length === 1 && em.length === 0 && net.log.length === n0,
        JSON.stringify({ em, reads: net.log.length - n0 }));
    }
    {
      /* sixth review of v5.57: who the member is (viewerOf) and the session it sets (apply), run as written. A lookup the
         league refused read as an answer of none, so one refused read took a seat, a staff role or committees away until the
         next read. Now what could not be read is kept as shown for the member already shown; a first sign-in, or another
         member, keeps nothing. notifsFor is stood in, to see when the last member's Inbox goes */
      const stateSrc = L.slice(L.indexOf("  var A = S2.auth = "), L.indexOf("\n", L.indexOf("  var DEFAULTS = ")) + 1);
      const whoSrc = L.slice(L.indexOf("  var PROFILE_COLS = "), L.indexOf("  /* what the header and the pages draw from the viewer"));
      A("...the harness finds the sign-in state, viewerOf and apply where it reads them",
        stateSrc.includes("var DEFAULTS = {") && whoSrc.includes("function viewerOf(sb, uid) {") && whoSrc.includes("function apply(sess, quiet) {") && !whoSrc.includes("function notifsFor("));
      let ans = {};
      const reads = [];
      const answer = (k) => { reads.push(k); return ans[k] === "refuse" ? { data: null, error: { message: "The league could not be reached." } } : { data: ans[k] === undefined ? null : ans[k], error: null }; };
      /* seventh review of v5.57: the stand-in records what each table read asks for (asked: its eq and or) */
      const asked = [];
      const sb2 = {
        rpc(name) { return Promise.resolve(answer(name)); },
        from(table) {
          const q = { table, eq: [], or: null, at: wc.S2.session.profileId }; asked.push(q);   /* eighth review: and who was shown when it was asked */
          const b = { select() { return b; }, update() { wc.calls.push({ update: table, at: wc.S2.session.profileId }); return b; }, eq(c, v) { q.eq.push([c, v]); return b; }, or(x) { q.or = x; return b; }, limit() { return b; }, maybeSingle() { return b; }, then(res, rej) { return Promise.resolve(answer(table)).then(res, rej); } };
          return b;
        }
      };
      /* eighth review of v5.57: the Discord name refresh (wc.patch) and S2.layer.closeFor are seen in the order log (calls) */
      const wc = { S2: { session: {}, ensureSb: () => sb2, discordIdentityPatch: () => wc.patch, toast() {}, layer: { closeFor: (w) => { wc.calls.push({ close: w, at: wc.S2.session.profileId }); },
        adopt: (w) => { wc.adopts.push({ adopt: w, at: wc.S2.session.profileId }); } } },   /* eleventh review of v5.57: adopts */
        /* v5.58 (ruling R11): apply reads a refused lookup again once, a few seconds on, through S2.refreshViewer (js/live.js,
           outside these slices), stood in as the page has it so the real timer finds it; the retry itself is pinned in
           tools/trade-request-seat-holders-v558.test.cjs */
        console: { warn() {}, error() {}, log() {} }, setTimeout, Promise, calls: [], adopts: [], patch: null, retries: [] };
      wc.S2.refreshViewer = () => { wc.retries.push(wc.S2.session.profileId); return Promise.resolve(); };
      vm.createContext(wc);
      /* fifteenth review of v5.57: drawnFor is declared, as js/live.js declares it (each slice runs strict, as the page does).
         sixteenth review of v5.57: with the names declared beside it, read from the file (liveVars) */
      vm.runInContext(STRICT + "(function () {\n" + liveVars("  var drawnFor = null;", "  var painted = null, routeOwed = false;", "  var banAppealFiled = false;") + stateSrc + "  function notifsFor(u) { calls.push({ u: u ? u.id : null, at: S2.session.profileId }); }\n" + whoSrc
        + "\n  S2.__apply = apply; Object.assign(S2.session, DEFAULTS);\n})();", wc, { filename: "live.js (who the member is)" });
      const T1 = [{ id: "T1", code: "BOS", owner_profile_id: "O", gm_profile_id: "ME", agm_profile_id: null }];
      const base = (id) => ({ profiles: { id: id || "ME", gamertag: "member", banned: false }, is_staff: false, is_commissioner: false, teams: [], current_season_id: "S2", committees: [], roster_spots: [] });
      const run = async (id, o) => { ans = Object.assign(base(id), o || {}); reads.length = 0; asked.length = 0; wc.calls.length = 0; await wc.S2.__apply({ user: { id }, access_token: "t" }, true); };
      const view = () => { const s = wc.S2.session; return { who: s.profileId, seat: s.seat, team: s.teamId, code: s.teamCode, staff: s.isStaff, comm: s.isCommissioner, committees: (s.committees || []).join("+") }; };
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const GM = { who: "ME", seat: "gm", team: "T1", code: "BOS", staff: true, comm: false, committees: "discipline" };
      const T2 = [{ team_id: "T2", teams: { code: "NYR" } }], NYR = { who: "ME", seat: null, team: "T2", code: "NYR", staff: false, comm: false, committees: "" };
      await run("ME", { teams: T1, is_staff: true, committees: [{ key: "discipline" }] });
      const v1 = view(), c1 = wc.calls.slice();
      await run("ME", { teams: "refuse", is_staff: "refuse", is_commissioner: "refuse", committees: "refuse", roster_spots: T2 });
      const v2 = view(), r2 = reads.filter((k) => k === "roster_spots").length;
      A("sixth review: a read of who the member is that meets refused lookups keeps the seat, the club, the staff role and the committees shown; (seventh review) it reads the roster for a seat it could not read, and the seat's club stands over the roster's",
        same(v1, GM) && same(v2, GM) && r2 === 1, JSON.stringify({ v1, v2, r2 }));
      A("...and a read for the member already shown hands the Inbox to them once, clearing nothing", same(c1, [{ u: "ME", at: "ME" }]) && same(wc.calls, [{ u: "ME", at: "ME" }]), JSON.stringify({ c1, c2: wc.calls }));
      await run("ME", {});
      A("...while lookups answered as none take them away (the member left the seat and the staff)", same(view(), { who: "ME", seat: null, team: null, code: null, staff: false, comm: false, committees: "" }), JSON.stringify(view()));
      /* a first sign-in has nothing to keep */
      wc.S2.session.profileId = null; await run("ME", { teams: "refuse", is_staff: "refuse", committees: "refuse" });
      A("...a first sign-in that meets refused lookups reads them as none", same(view(), { who: "ME", seat: null, team: null, code: null, staff: false, comm: false, committees: "" }), JSON.stringify(view()));
      /* the club a member without a seat is rostered on this season */
      await run("ME", { roster_spots: T2 }); const r1 = view();
      await run("ME", { roster_spots: "refuse" }); const rKept = view();
      await run("ME", { current_season_id: "refuse" }); const sKept = view(), r3 = reads.filter((k) => k === "roster_spots").length;
      await run("ME", { current_season_id: null }); const between = view();
      A("sixth review: a club read from the roster is kept when the roster or the season could not be read (no roster read without a season), and goes when the season is answered as none (between seasons)",
        same(r1, NYR) && same(rKept, NYR) && same(sKept, NYR) && r3 === 0 && same(between, { who: "ME", seat: null, team: null, code: null, staff: false, comm: false, committees: "" }),
        JSON.stringify({ r1, rKept, sKept, r3, between }));
      await run("ME", { roster_spots: T2 });
      await run("ME", { teams: T1, current_season_id: "refuse" });
      A("...and a seat read while the season could not be read gives the seat's club, not the one kept", same(view(), Object.assign({}, GM, { staff: false, committees: "" })), JSON.stringify(view()));
      /* another member signs in over this one, with no sign-out between (this one the commissioner too: seventh review) */
      await run("ME", { teams: T1, is_staff: true, is_commissioner: true, committees: [{ key: "discipline" }] });
      wc.patch = { discord_username: "b" };
      await run("B", { teams: "refuse", is_staff: "refuse", is_commissioner: "refuse", committees: "refuse", current_season_id: "refuse" });
      wc.patch = null;
      A("sixth review: another member signed in over this one keeps none of this member's seat, club, staff role or committees, whatever was refused",
        same(view(), { who: "B", seat: null, team: null, code: null, staff: false, comm: false, committees: "" }), JSON.stringify(view()));
      A("...and the last member's Inbox goes as the new member is set, in the same turn (seventh review: cleared before, its repaint read the last member's cases under the new sign-in), and (eighth review) the last member's open sheets close, both before the Discord name refresh is sent, then the new member's is read",
        same(wc.calls, [{ u: null, at: "B" }, { close: "B", at: "B" }, { update: "profiles", at: "B" }, { u: "B", at: "B" }]), JSON.stringify(wc.calls));
      wc.calls.length = 0; await wc.S2.__apply(null, true);
      A("eighth review: a sign-out clears the last member's Inbox and closes their open sheets, in the same turn",
        same(wc.calls, [{ u: null, at: null }, { close: null, at: null }]) && wc.S2.session.profileId === null, JSON.stringify(wc.calls));
      /* eleventh review of v5.57: a first sign-in names the windows opened for no one for the member (S2.layer.adopt) */
      A("eleventh review: a first sign-in (a page load, or after a sign-out) names the windows opened for no one for the member, as the member is set; a read for the member already shown, another member signing in over this one (their windows close instead) and a sign-out name none",
        same(wc.adopts, [{ adopt: "ME", at: "ME" }, { adopt: "ME", at: "ME" }]), JSON.stringify(wc.adopts));
      /* seventh review of v5.57: the commissioner's role is kept as the staff role is */
      await run("ME", { is_commissioner: true }); const k1 = view().comm;
      await run("ME", { is_commissioner: "refuse" }); const k2 = view().comm;
      await run("ME", { is_commissioner: false }); const k3 = view().comm;
      A("seventh review: the commissioner's role is kept as shown when its lookup is refused, and goes when it is answered as no",
        k1 === true && k2 === true && k3 === false, JSON.stringify({ k1, k2, k3 }));
      /* seventh review of v5.57: a seat lookup that is refused still reads the roster */
      wc.S2.session.profileId = null; await run("ME", { teams: "refuse", roster_spots: T2 });
      const f1 = view(), rl = reads.filter((k) => k === "roster_spots").length;
      A("seventh review: a first sign-in (every page load) whose seat lookup is refused still reads the roster, and shows the club it gives",
        same(f1, NYR) && rl === 1, JSON.stringify({ f1, rl }));
      const T3 = [{ team_id: "T3", teams: { code: "MTL" } }];
      await run("ME", { roster_spots: T2 });
      await run("ME", { teams: "refuse", roster_spots: T3 });
      A("...a member shown without a seat, whose seat lookup is refused, takes the club the roster gives now (a trade moved them), not the one shown",
        same(view(), Object.assign({}, NYR, { team: "T3", code: "MTL" })), JSON.stringify(view()));
      await run("ME", { teams: T1, is_staff: true, committees: [{ key: "discipline" }] });
      await run("B", { teams: "refuse", roster_spots: T2 });
      A("...and another member signed in over a seat holder, whose seat lookup is refused, is shown the club their roster gives, none of the last member's",
        same(view(), Object.assign({}, NYR, { who: "B" })), JSON.stringify(view()));
      /* seventh review of v5.57: each lookup asks about the member being read (the stand-in records what is asked).
         Eighth review of v5.57: read in a change of hands, while the last member is still shown (at), where a lookup that
         asked about the member shown would show; read with the member already shown, it could not */
      await run("ME", { teams: T1 });
      await run("B", { roster_spots: T2 });
      const q = (t) => asked.filter((x) => x.table === t);
      A("seventh review: each lookup asks about the member being read: their seats, their committees, their profile, and their roster for the season the league named (eighth review: read while the last member is still shown)",
        asked.length >= 4 && asked.every((x) => x.at === "ME") && q("teams").length === 1 && q("teams")[0].or === "owner_profile_id.eq.B,gm_profile_id.eq.B,agm_profile_id.eq.B"
        && same(q("roster_spots").map((x) => x.eq), [[["profile_id", "B"], ["season_id", "S2"]]]) && same(q("committees").map((x) => x.eq), [[["manager_profile_id", "B"]]])
        && q("profiles").length >= 1 && q("profiles").every((x) => same(x.eq, [["id", "B"]])), JSON.stringify(asked));
    }
    {
      /* seventh review of v5.57: a write goes out only as the member the page shows (writeImpl's direct, run as written):
         supabase-js reads the stored sign-in for each request, and another tab's sign-in replaces it at once */
      const wsrc = L.slice(L.indexOf("  var DOOR = "), L.indexOf("  if (S2.LIVE && !S2._writeImpl)"));
      const sent = []; let sess = null;
      const sb3 = { auth: { getSession: () => Promise.resolve(sess) }, rpc: (n) => { sent.push(n); return Promise.resolve({ data: 1, error: null }); } };
      const wx = { S2: { session: { user: { id: "ME" }, profileId: "ME" }, SECTIONS: [], ensureSb: () => sb3 }, Promise, drawnFor: "ME",
        fail: (m, code) => { const e = new Error(m); e.code = code; return e; }, fromDb: (e) => e, settle: (r) => r,
        tableWrite: (sb, t, op) => { sent.push(t + "." + op); return Promise.resolve({ data: [1] }); }, viaOwner: () => Promise.reject(new Error("not here")) };
      vm.createContext(wx); vm.runInContext(STRICT + wsrc, wx, { filename: "live.js (writeImpl)" });
      const as = (id) => ({ data: { session: id ? { user: { id } } : null }, error: null });
      const tryIt = async (s, rpc) => { sess = s; sent.length = 0; try { await wx.writeImpl(rpc, { row: {} }, {}); return "sent:" + sent.join(); } catch (e) { return (e.code || "?") + ":" + sent.join(); } };
      const got = { same: await tryIt(as("ME"), "inbox_read_all"), sameT: await tryIt(as("ME"), "direct_messages.insert"),
        other: await tryIt(as("B"), "inbox_read_all"), otherT: await tryIt(as("B"), "direct_messages.insert"),
        out: await tryIt(as(null), "inbox_hide"), err: await tryIt({ data: { session: null }, error: { message: "x" } }, "inbox_hide") };
      A("seventh review: a write goes out only as the member the page shows: another member's sign-in stored meanwhile sends nothing, by door or by table, and says so; signed out, or a sign-in that could not be read, says so",
        got.same === "sent:inbox_read_all" && got.sameT === "sent:direct_messages.insert" && got.other === "S2_CHANGED_HANDS:" && got.otherT === "S2_CHANGED_HANDS:"
        && got.out === "S2_SIGNED_OUT:" && got.err === "S2_OFFLINE:", JSON.stringify(got));
      A("...and the door stays in the site's ES5, its words plain", wsrc.length > 1000 && es5(wsrc) && wsrc.includes('"Another member signed in on this browser. Reload the page to go on."')
        && wsrc.includes('"You are signed out now. Sign in again to go on."') && wsrc.includes('"Your sign-in could not be read just now. Try again."'));
      /* eighth review of v5.57: the member a write is checked against is the one it was made for: the caller's (opts.as, a
         write queued behind another and built when that one lands), else the member the page was drawn for (drawnFor), read
         when the write is asked for. apply names a new member a whole league read before the page is drawn for them */
      const tryAs = async (s, o) => { sess = s; sent.length = 0; try { await wx.writeImpl("inbox_hide", { row: {} }, o || {}); return "sent:" + sent.join(); } catch (e) { return (e.code || "?") + ":" + sent.join(); } };
      wx.S2.session = { user: { id: "B" }, profileId: "B" }; wx.drawnFor = "ME";
      const g8 = { drawnME: await tryAs(as("B")) };
      wx.drawnFor = "B"; g8.drawnB = await tryAs(as("B")); g8.asME = await tryAs(as("B"), { as: "ME" }); g8.asB = await tryAs(as("B"), { as: "B" });
      wx.drawnFor = null; g8.none = await tryAs(as("B"));
      /* ninth review of v5.57: read when the write is asked for, not when it is sent: the page drawn for another member and
         their sign-in stored after the ask (before the send) still send nothing */
      wx.S2.session = { user: { id: "ME" }, profileId: "ME" }; wx.drawnFor = "ME"; sess = as("ME"); sent.length = 0;
      const lazyP = wx.writeImpl("inbox_hide", { row: {} }, {});
      wx.S2.session = { user: { id: "B" }, profileId: "B" }; wx.drawnFor = "B"; sess = as("B");
      g8.lazy = await lazyP.then(() => "sent:" + sent.join(), (e) => (e.code || "?") + ":" + sent.join());
      A("ninth review: the member a write is checked against is read when the write is asked for: the page drawn for another member, and their sign-in stored, before it is sent sends nothing",
        g8.lazy === "S2_CHANGED_HANDS:", JSON.stringify(g8));
      A("eighth review: a write goes out only as the member it was made for: a press on a page still drawn for the last member is refused once apply names the new one, and so is a write queued on the last member's press; a page drawn for no one yet goes by the member apply named",
        g8.drawnME === "S2_CHANGED_HANDS:" && g8.drawnB === "sent:inbox_hide" && g8.asME === "S2_CHANGED_HANDS:" && g8.asB === "sent:inbox_hide" && g8.none === "sent:inbox_hide", JSON.stringify(g8));
      /* eighth review of v5.57: the Owner queue's second write (viaOwner, run as written) goes out under the same check, for
         the club the member had when they pressed */
      const voSrc = L.slice(L.indexOf("  function viaOwner("), L.indexOf("  /* the writer's own tab reads what it changed at once"));
      vm.runInContext(STRICT + voSrc, wx, { filename: "live.js (viaOwner)" });
      const answers = [];
      sb3.auth.getSession = () => Promise.resolve(answers.length ? answers.shift() : sess);
      sb3.rpc = (n, a) => {
        sent.push(n + (a && a.p_team_code ? ":" + a.p_team_code : ""));
        if (n === "trade_propose") { wx.S2.session.teamCode = "NYR"; if (wx.onPropose) wx.onPropose(); return Promise.resolve({ data: null, error: { message: "MGMT_APPROVAL_REQUIRED: the Owner decides" } }); }
        return Promise.resolve({ data: 7, error: null });
      };
      const owner = async (q, hook) => {
        answers.length = 0; answers.push(...q); sent.length = 0; wx.S2.session = { user: { id: "ME" }, profileId: "ME", teamCode: "BOS" }; wx.drawnFor = "ME"; wx.onPropose = hook || null;
        try { const r = await wx.writeImpl("trade_propose", {}, { approval: "owner" }); return "sent:" + sent.join() + (r && r.queued ? ":queued" : ""); } catch (e) { return (e.code || "?") + ":" + sent.join(); }
      };
      const g9 = { same: await owner([as("ME"), as("ME")]), changed: await owner([as("ME"), as("B")]) };
      A("eighth review: the request to the Owner goes out under the same check as the write it stands for, for the club the member had when they pressed: another member's sign-in stored between the two sends nothing more",
        voSrc.includes("function viaOwner(sb, rpc, args, opts, direct, signedAs, team) {") && g9.same === "sent:trade_propose,mgmt_request_move:BOS:queued" && g9.changed === "S2_CHANGED_HANDS:trade_propose", JSON.stringify(g9));
      /* ninth review of v5.57: and the member it is checked against is the one the first write was asked for: the page drawn
         for another member while the first was out (repaint) changes nothing */
      g9.drawn = await owner([as("ME"), as("B")], () => { wx.drawnFor = "B"; wx.S2.session.profileId = "B"; wx.S2.session.user = { id: "B" }; });
      A("ninth review: the request to the Owner is checked against the member the write was asked for, even once the page is drawn for the member who signed in meanwhile",
        g9.drawn === "S2_CHANGED_HANDS:trade_propose", JSON.stringify(g9));
    }
    {
      /* eighth review of v5.57: the page names the member it was drawn for when it is drawn (repaint, run as written) */
      const rpSrc = L.slice(L.indexOf("  function viewerKey() {"), L.indexOf("\n  }\n", L.indexOf("  function repaint() {")) + 4);
      /* v5.71: repaint runs its draw inside S2.keepFocus, rooted at #app; focus is not this check's subject, so the stand-in
         runs the draw as it is given, and #app is read from a document with none */
      const rp = { S2: { state: { role: "member" }, session: { profileId: "ME", teamCode: null, seat: null, committees: [] }, applyRole() {}, shell() { rp.draws++; }, route() {},
        layer: { closeFor(w) { rp.closes.push(w); } }, keepFocus(draw) { draw(); } },   /* eleventh review of v5.57: the windows each draw closes */
        document: { getElementById: () => null },
        A: { profile: null }, banScreen() {}, console: { error: (...a) => rp.errs.push(a.map(String).join(" ")) }, errs: [], draws: 0, closes: [] };   /* sixteenth review of v5.57: its reports */
      vm.createContext(rp); vm.runInContext(STRICT + rpSrc, rp, { filename: "live.js (repaint)" });
      const d0 = rp.drawnFor; rp.repaint(); const d1 = rp.drawnFor;
      rp.S2.session.profileId = "B"; const d2 = rp.drawnFor;   /* apply named B: the page is not drawn for them yet */
      rp.S2.applyRole = () => { throw new Error("x"); }; rp.repaint(); const d3 = rp.drawnFor;   /* a repaint that fails draws nothing */
      rp.S2.applyRole = () => {}; rp.repaint(); const d4 = rp.drawnFor, draws = rp.draws;
      rp.repaint(); const d5 = rp.drawnFor;   /* nothing changed: drawn already */
      A("eighth review: the page names the member it was drawn for when it is drawn (repaint), not when apply names a new member, and a repaint that fails names no one new",
        rpSrc.includes("function repaint() {") && d0 === null && d1 === "ME" && d2 === "ME" && d3 === "ME" && d4 === "B" && d5 === "B" && draws === 2 && rp.draws === 2,
        JSON.stringify({ d0, d1, d2, d3, d4, d5, draws: rp.draws }));
      /* ninth review of v5.57: a draw that throws (the shell or the page) names no one new, and the next repaint draws again */
      rp.S2.session.profileId = "C"; rp.S2.shell = () => { rp.draws++; throw new Error("y"); }; rp.repaint(); const d6 = rp.drawnFor;
      rp.S2.shell = () => { rp.draws++; }; rp.repaint(); const d7 = rp.drawnFor, draws7 = rp.draws;
      rp.repaint(); const d8 = rp.drawnFor;
      A("ninth review: a page that throws before the shell is rebuilt for a new member is not named theirs (a press on what is left of the last member's page goes out as no one new), and the next repaint draws it again",
        rpSrc.includes("      painted = null; routeOwed = false;\n      S2.shell();\n") && rpSrc.includes("      painted = k; drawnFor = now;\n      S2.route(true);\n")
        && !rpSrc.includes("drawnFor = was") && d6 === "B" && d7 === "C" && draws7 === 4 && d8 === "C" && rp.draws === 4, JSON.stringify({ d6, d7, d8, draws: rp.draws }));
      /* tenth review of v5.57: a page that throws after the shell is rebuilt for the new member (in its own draw, S2.route)
         is theirs: their header and page are up, so it is named theirs and the key is painted (no redraw on the next run,
         which would wipe what they typed); S2.drawnFor reads it */
      rp.S2.session.profileId = "D"; rp.S2.route = () => { throw new Error("z"); }; rp.repaint(); const d9 = rp.drawnFor, draws9 = rp.draws;
      const read = (c) => (typeof c.S2.drawnFor === "function" ? c.S2.drawnFor() : "not given out");
      rp.S2.route = () => {}; rp.repaint(); const d10 = read(rp);
      /* ...and on a page load: the first member's page that throws in its own draw is theirs, so a press on it once another
         member signed in is checked against them (it went by the member signed in by then) */
      const rp2 = { S2: { state: { role: "member" }, session: { profileId: "A", teamCode: null, seat: null, committees: [] }, applyRole() {}, shell() {}, route() { throw new Error("w"); },
        layer: { closeFor(w) { rp2.closes.push(w); } }, keepFocus(draw) { draw(); } }, document: { getElementById: () => null }, A: { profile: null }, banScreen() {}, console: { error() {} }, closes: [] };
      vm.createContext(rp2); vm.runInContext(STRICT + rpSrc, rp2, { filename: "live.js (repaint, page load)" });
      rp2.repaint(); rp2.S2.session.profileId = "B"; const first = read(rp2);
      A("tenth review: a page that throws in its own draw after the shell is rebuilt for a new member is named theirs and stays painted, and a page load's that throws is the first member's (round 10 named the last member again, refusing the new member's own writes, and named no one on a page load)",
        d9 === "D" && draws9 === 5 && d10 === "D" && rp.draws === 5 && first === "A", JSON.stringify({ d9, draws9, d10, draws: rp.draws, first }));
      /* eleventh review of v5.57: the page drawn for another member closes the windows opened from the last member's page
         (S2.layer.closeFor: each is named for the page's member, js/core.js layerWho), also when the draw then throws; a
         page load's first draw for a member and a page drawn already close none; the page drawn after a sign-out closes the
         last member's */
      rp.S2.session.profileId = null; rp.repaint(); const dOut = read(rp);
      A("eleventh review: a page drawn for another member, or for no one after a sign-out, closes the windows of the last member's page (once per draw, a draw that throws in the shell too); a page load's first draw, and a page drawn already, close none",
        JSON.stringify(rp.closes) === JSON.stringify(["B", "C", "C", "D", null]) && rp2.closes.length === 0 && dOut === null, JSON.stringify({ closes: rp.closes, pageLoad: rp2.closes, dOut }));
      A("sixteenth review: each draw that throws is reported (repaint's catch), none swallowed",
        rp.errs.length === 3 && rp.errs.every((m) => m.startsWith("live.js: the repaint after sign-in failed Error: ")) && rp.errs.map((m) => m.slice(-1)).join("") === "xyz", JSON.stringify(rp.errs));
    }
    {
      /* tenth review of v5.57: the ban screen (banScreen, run as written) names in its appeal the member it was drawn for,
         also once another member is named and before the screen is drawn for them */
      const bsSrc = L.slice(L.indexOf("  var banAppealFiled = false;"), L.indexOf("\n  }\n", L.indexOf("  function banScreen() {")) + 4);
      const kids = {}, sent = [];
      const mkEl = () => ({ dataset: {}, style: {}, hidden: false, disabled: false, value: "", textContent: "", L: {}, setAttribute() {}, remove() {}, focus() {},
        addEventListener(t, f) { (this.L[t] = this.L[t] || []).push(f); } });
      let screen = null;
      const bs = { A: { profile: { id: "ME", banned: true, ban_reason: "grounds", ban_appeal: null } }, banFacts() {},
        document: { getElementById: (id) => (id === "banScreen" ? screen : null), createElement: () => mkEl(), body: { appendChild(e) { screen = e; } } },
        S2: { esc: String, signOut() {}, ensureSb() {}, $: (sel) => (kids[sel] = kids[sel] || mkEl()), keepFocus(draw) { draw(); },   /* v5.71: the screen draws inside S2.keepFocus */
          layer: { sync() {} },   /* v5.76: the screen coming up and going puts the site behind it to sleep and wakes it (js/core.js syncLayers) */
          write(rpc, args, opts) { sent.push([rpc, args.row.profile_id, opts && opts.as].join(":")); return new Promise(() => {}); } } };
      /* sixteenth review of v5.57: with the page's member bound (drawnFor), as js/live.js runs banScreen in one scope with repaint */
      vm.createContext(bs); vm.runInContext(STRICT + "var drawnFor = \"ME\";\n" + bsSrc, bs, { filename: "live.js (banScreen)" });
      bs.banScreen();
      bs.S2.$("#banAppealWhy").value = "The record has a factual error.";
      (kids["#banAppealSend"].L.click || []).forEach((f) => f());
      bs.A.profile = { id: "B", banned: true, ban_reason: "other grounds", ban_appeal: null };   /* B is named; the screen is not drawn for them yet */
      (kids["#banAppealSend"].L.click || []).forEach((f) => f());
      A("tenth review: the ban screen's appeal names the member the screen was drawn for (the row and opts.as), also once another member is named and before it is drawn for them (the write door then refuses it, as any write drawn for the last member)",
        !!screen && sent.join() === "action_requests.insert:ME:ME,action_requests.insert:ME:ME", sent.join());
      /* sixteenth review of v5.57: the screen taken down (the member named is not banned, or no one is signed in) names no one:
         only a draw does (repaint, which draws the screen first). A write there kept a window of the last member's open over
         the next page */
      let downs = 0; screen.remove = () => { downs++; };
      bs.S2.session = { profileId: "B" }; bs.A.profile = { id: "B", banned: false }; bs.banScreen(); const dUp = vm.runInContext("drawnFor", bs);
      bs.S2.session = { profileId: null }; bs.A.profile = null; bs.banScreen(); const dGone = vm.runInContext("drawnFor", bs);
      A("sixteenth review: the ban screen taken down (the member not banned, or signed out) is removed and leaves the member the page was drawn for as it was",
        downs === 2 && dUp === "ME" && dGone === "ME", JSON.stringify({ downs, dUp, dGone }));
    }
    {
      /* eighth review of v5.57: S2.layer (js/core.js, run as written): a layer notes the member it was opened for, and
         closeFor closes every layer of another member's */
      const at0 = core.indexOf("  S2.layer = {"), lsrc = core.slice(at0, core.indexOf("\n  };\n", at0) + 5);
      const lw0 = core.indexOf("  function layerWho(l) {"), lwSrc = core.slice(lw0, core.indexOf("\n", lw0) + 1);   /* eleventh review of v5.57 */
      const lc = { S2: { session: { profileId: "ME" }, parse: () => ({ name: "inbox" }) }, layers: [], leaving: [], syncs: 0 };
      lc.syncLayers = () => { lc.syncs++; };
      vm.createContext(lc); vm.runInContext(STRICT + lwSrc + lsrc, lc, { filename: "core.js (layerWho, S2.layer)" });
      const mk = (n) => { const l = { n, el: { inert: false }, closed: 0, close() { l.closed++; lc.S2.layer.pop(l); } }; return l; };
      const l1 = mk("thread"), l2 = mk("confirm");
      lc.S2.layer.push(l1); lc.S2.session.profileId = "B"; lc.S2.layer.push(l2);
      const who = [l1.who, l2.who, l1.at].join();
      lc.S2.layer.closeFor("B"); const afterB = [l1.closed, l2.closed, lc.layers.length].join();
      lc.S2.session.profileId = null; lc.S2.layer.closeFor(null); const afterOut = [l1.closed, l2.closed, lc.layers.length].join();
      A("eighth review: a layer notes the member it was opened for; a change of member closes each layer of another's, once, and keeps the new member's; a sign-out closes the rest",
        lsrc.includes("closeFor: function (who) {") && who === "ME,B,inbox" && afterB === "1,0,1" && afterOut === "1,1,0", JSON.stringify({ who, afterB, afterOut }));
      /* ninth review of v5.57: two of the last member's layers stacked (a thread and its confirm) under one of the new
         member's: each of the last member's closes (closing one takes it out of the list), each takes no input while it slides
         out (inert), and the new member's is left as it is (a real sheet's close takes it out of the list at once, as mk's) */
      lc.S2.session.profileId = "ME"; const s1 = mk("thread"), s2 = mk("confirm"); lc.S2.layer.push(s1); lc.S2.layer.push(s2);
      lc.S2.session.profileId = "B"; const s3 = mk("palette"); lc.S2.layer.push(s3);
      lc.S2.layer.closeFor("B");
      const stacked = [s1.closed, s2.closed, s3.closed, s1.el.inert, s2.el.inert, s3.el.inert, lc.layers.length].join();
      A("ninth review: a change of member closes every layer of the last member's, two stacked ones too, and each takes no input while it slides out; the new member's stays open",
        stacked === "1,1,0,true,true,false,1" && lsrc.includes("try { l.close(); } catch (e) { console.error(\"S2.layer.closeFor: a window's close failed\", e); } l.el.inert = true;") && core.includes("    function close(v) {\n      if (closing) return; closing = true; S2.layer.pop(layer, true);"), stacked);
      /* fifteenth review of v5.57: a close that throws (a phone sheet closed after Reduce Motion was turned on runs the
         page's onClose inside closeFor) is reported, and the walk goes on: the last member's other windows close and take no input, and closeFor
         returns, so its caller (apply at a sign-out or a change of member, the next draw) goes on too */
      {
        const lc3 = { S2: { session: { profileId: "ME" }, parse: () => ({ name: "inbox" }) }, layers: [], leaving: [], syncLayers() {}, errs: [] };
        lc3.console = { error: (...a) => lc3.errs.push(a.map(String).join(" ")) };
        vm.createContext(lc3); vm.runInContext(STRICT + lwSrc + lsrc, lc3, { filename: "core.js (layerWho, S2.layer)" });
        const mk3 = (n, bad) => { const l = { n, el: { inert: false }, closed: 0, close() { l.closed++; lc3.S2.layer.pop(l); if (bad) throw new Error("onClose failed"); } }; return l; };
        const t1 = mk3("thread", true), t2 = mk3("confirm"), t3 = mk3("palette", true), t4 = mk3("menu");
        [t1, t2, t3, t4].forEach((l) => lc3.S2.layer.push(l));
        let threw = null; try { lc3.S2.layer.closeFor("B"); } catch (e) { threw = e.message; }
        const walked = [t1, t2, t3, t4].map((l) => l.closed + ":" + l.el.inert).join() + "/" + lc3.layers.length;
        A("fifteenth review: a window whose close throws (a phone sheet's page onClose, run inside the close once Reduce Motion is on) is reported, and the last member's other windows still close and take no input; closeFor itself returns, so a sign-out, a change of member or the next draw goes on",
          threw === null && walked === "1:true,1:true,1:true,1:true/0" && lc3.errs.length === 2 && lc3.errs.every((x) => x === "S2.layer.closeFor: a window's close failed Error: onClose failed"),
          JSON.stringify({ threw, walked, errs: lc3.errs }));
      }
      /* tenth review of v5.57: a layer the member closed a moment before, still sliding out (popped with stays), takes no
         input once another member signs in; the new member's own sliding layer is left as it is; gone forgets a layer, and a
         push (a grab that opens it again) takes it back into the list */
      lc.S2.session.profileId = "ME"; const z1 = mk("thread"); lc.S2.layer.push(z1); lc.S2.layer.pop(z1, true);
      lc.S2.session.profileId = "B"; const z2 = mk("sheet"); lc.S2.layer.push(z2); lc.S2.layer.pop(z2, true);
      lc.S2.layer.closeFor("B");
      const slid = [z1.el.inert, z2.el.inert, z1.closed, lc.leaving.length].join();
      lc.S2.layer.gone(z1); lc.S2.layer.push(z2);
      const back = [lc.leaving.length, lc.layers.indexOf(z2) >= 0, z2.who].join();
      A("tenth review: a layer of the last member's still sliding out takes no input once another member signs in (closeFor never met it), the new member's own is left as it is, and a layer gone or opened again leaves the sliding list",
        slid === "true,false,0,2" && back === "0,true,B", JSON.stringify({ slid, back }));
      /* eleventh review of v5.57: the sign-out route: a layer of the member's still sliding out takes no input once they sign
         out (closeFor(null)) */
      lc.S2.session.profileId = "ME"; const o1 = mk("thread"); lc.S2.layer.push(o1); lc.S2.layer.pop(o1, true);
      lc.S2.session.profileId = null; lc.S2.layer.closeFor(null);
      const out1 = [o1.el.inert, o1.closed].join();
      /* eleventh review of v5.57: a layer is named for the member its opener names (named, null too), else the member the page
         was drawn for (S2.drawnFor), else the member signed in; a first sign-in names the ones opened for no one (adopt),
         open or sliding out, and no other */
      lc.leaving.length = 0; lc.layers.length = 0;
      lc.S2.drawnFor = () => "A"; lc.S2.session.profileId = "B";
      const n1 = mk("page sheet"), n2 = Object.assign(mk("inbox thread"), { named: "B" }), n3 = Object.assign(mk("inbox, no one"), { named: null });
      [n1, n2, n3].forEach((l) => lc.S2.layer.push(l));
      lc.S2.drawnFor = () => null; const n4 = mk("before the page"); lc.S2.layer.push(n4);
      lc.S2.session.profileId = null; const n5 = mk("no one"), n6 = mk("no one, sliding"); lc.S2.layer.push(n5); lc.S2.layer.push(n6); lc.S2.layer.pop(n6, true);
      delete lc.S2.drawnFor; lc.S2.session.profileId = "C"; const n7 = mk("no live.js"); lc.S2.layer.push(n7);
      /* twelfth review of v5.57: and the seconds after a sign-out (the page still drawn for A, no one signed in): the page's member */
      lc.S2.drawnFor = () => "A"; lc.S2.session.profileId = null; const n8 = mk("the sign-out gap"); lc.S2.layer.push(n8); delete lc.S2.drawnFor;
      const all7 = [n1, n2, n3, n4, n5, n6, n7, n8], named = all7.map((l) => l.who).join();
      lc.S2.layer.adopt("ME"); const adopted = all7.map((l) => l.who).join();
      A("eleventh review: a layer of the member's still sliding out when they sign out takes no input (closeFor(null)); a layer is named for the member its opener names, else the member the page was drawn for, else the member signed in; a first sign-in names the ones opened for no one, open or sliding out, and no other",
        out1 === "true,0" && named === "A,B,,B,,,C,A" && adopted === "A,B,ME,B,ME,ME,C,A", JSON.stringify({ out1, named, adopted }));
    }
    {
      /* v5.57 (thirteenth review of v5.57): the member the page is drawn for (drawnFor) across a sign-out, a change of hands
         and a page load. The checks above set S2.drawnFor by hand, and the apply harness gives drawnFor no binding, so an apply
         that cleared drawnFor at a sign-out or a change of hands, or named the new member at once, passed every check. With
         such an apply a window opened from the last member's page after a sign-out was named for no one, stayed over the
         guest page, became the next member's at their first sign-in and wrote as them; and a press on the last member's page
         in a change of hands went out as the new member.
         v5.57 (fourteenth review of v5.57): and each route runs the way a browser runs it. Round 14 applied every sign-in
         quietly (apply(sess, true)) and drew the page by hand in place of run. No browser applies a new member quietly
         (onAuth, S2.initAuth and S2.refreshViewer call run(sess, false); only a token refresh of the member shown is quiet),
         so the same edits behind `if (!quiet)` passed, and so did any that named the member in run or onAuth (a write to
         drawnFor there, or a repaint moved ahead of the league's re-read). Here js/live.js's boot listener, S2.initAuth,
         onAuth, run, apply, repaint and the write door run as written in ONE strict scope that shares drawnFor (as the file
         does), beside js/core.js's S2.roleOf, S2.applyRole, layerWho and S2.layer. Each page boots the way a page boots, the
         sign-in events come through the handler S2.initAuth subscribes, and the league's re-read (S2.load.matchViewer) is
         held open while the member presses and opens windows.
         v5.57 (fifteenth review of v5.57): and the other routes a browser takes, each of which ran nowhere, so a write to
         drawnFor on it passed every check: supabase-js tells each new listener the sign-in stored at that moment
         (INITIAL_SESSION), which is how a member who signs in on another tab while the page's first run is read gets applied;
         a refocus or a token refresh repeats the member being read (a burst, onAuth's same-member branch); a sign-in that
         lands while a run is applying folds into one follow-up (run's queue); and S2.refreshViewer reads the stored sign-in
         itself. Round 15's token refresh brought the same answers, so it could not tell a quiet run from a loud one: it now
         brings a seat */
      const gFail = L.slice(L.indexOf("  function fail(message, code, hint) {"), L.indexOf("\n", L.indexOf("  function fail(message, code, hint) {")) + 1);
      const gState = L.slice(L.indexOf("  var A = S2.auth = "), L.indexOf("\n", L.indexOf("  var DEFAULTS = ")) + 1);
      const gWho = L.slice(L.indexOf("  var PROFILE_COLS = "), L.indexOf("  /* what the header and the pages draw from the viewer"));
      const gRun = L.slice(L.indexOf("  function viewerKey() {"), L.indexOf("  /* \"Discord sign-in did not complete\""));
      const gW = L.slice(L.indexOf("  var DOOR = "), L.indexOf("  if (S2.LIVE && !S2._writeImpl)"));
      const gb0 = L.indexOf("  try { if (localStorage.getItem(\"sb-\""), gb1 = L.indexOf("  }, { once: true });\n", gb0);
      const gBoot = gb0 < 0 || gb1 < 0 ? "" : L.slice(gb0, gb1 + "  }, { once: true });\n".length);
      const gl0 = core.indexOf("  S2.layer = {"), gLayer = core.slice(gl0, core.indexOf("\n  };\n", gl0) + 5);
      const gw0 = core.indexOf("  function layerWho(l) {"), gLw = core.slice(gw0, core.indexOf("\n", gw0) + 1);
      const gr0 = core.indexOf("  S2.roleOf = function (s) {"), gRole = core.slice(gr0, core.indexOf("\n", core.indexOf("  S2.applyRole = function (hint) {", gr0)) + 1);
      A("...the harness finds live.js's boot listener, S2.initAuth, onAuth, run, apply, repaint and the write door, and core.js's S2.roleOf, S2.applyRole, layerWho and S2.layer, where it reads them",
        gFail.includes("function fail(message, code, hint) {") && gState.includes("var DEFAULTS = {") && gWho.includes("function apply(sess, quiet) {")
        && gRun.includes("  var drawnFor = null;\n") && gRun.includes("  S2.drawnFor = function () { return drawnFor; };\n") && gRun.includes("  function repaint() {")
        && gRun.includes("  function run(sess, quiet) {") && gRun.includes("  function onAuth(ev, sess) {") && gRun.includes("  S2.initAuth = function () {")
        && gRun.includes("A.sub = sb.auth.onAuthStateChange(onAuth);") && gRun.trim().endsWith("};")
        && gW.includes("function writeImpl(rpc, args, opts) {") && gW.includes("var as = opts.as || drawnFor || S2.session.profileId;")
        && gBoot.includes("S2.applyRole(\"player\")") && gBoot.includes("    painted = viewerKey();") && gBoot.includes("S2.initAuth().catch(")
        && gLayer.includes("adopt: function (who) {") && gLw.includes("function layerWho(l) {") && gRole.includes("S2.roleOf = function (s) {") && gRole.includes("S2.roleGuessed = !!hint;"));
      const gBase = (id) => ({ profiles: { id, gamertag: "member", banned: false }, is_staff: false, is_commissioner: false, teams: [], current_season_id: "S2", committees: [], roster_spots: [] });
      const gTick = () => new Promise((r) => setTimeout(r, 0));
      /* one page, booted as a page boots: a sign-in stored on this browser (another tab writes it), the league's answers for
         that member, the S2.boot event, the auth handler the page subscribes, and the league's re-read held open by the test */
      const gPage = (storedId) => {
        const pg = { stored: storedId ? { user: { id: storedId }, access_token: "t" } : null, ans: storedId ? gBase(storedId) : {}, shells: 0, errors: [], gate: null, waiting: null, onAuth: null, bootFn: null, holdWho: false, whoGate: null };
        pg.answer = (v) => (pg.holdWho ? new Promise((res) => { const prev = pg.whoGate; pg.whoGate = () => { if (prev) prev(); res(v); }; }) : Promise.resolve(v));
        const sb = { auth: { getSession: () => Promise.resolve({ data: { session: pg.stored }, error: null }),
            /* fifteenth review: a new listener is told the sign-in stored at that moment (INITIAL_SESSION); vendored supabase-js
               2.110.7 (_emitInitialSession) tells it again with no session when that throws */
            onAuthStateChange: (fn) => { pg.onAuth = fn; setTimeout(() => { try { fn("INITIAL_SESSION", pg.stored); } catch (e) { pg.errors.push("the handler threw: " + (e && e.message)); pg.tell("INITIAL_SESSION", null); } }, 0); return { data: { subscription: { unsubscribe() {} } } }; } },
          rpc: (n) => pg.answer(n in pg.ans ? { data: pg.ans[n], error: null } : { data: 1, error: null }),
          from: (t) => { const b = { select: () => b, update: () => b, eq: () => b, or: () => b, limit: () => b, maybeSingle: () => b, then: (res, rej) => pg.answer({ data: pg.ans[t] === undefined ? null : pg.ans[t], error: null }).then(res, rej) }; return b; } };
        const c = { S2: { session: {}, state: { role: "guest" }, SECTIONS: [], SB_URL: "https://s2test.supabase.co", parse: () => ({ name: "hq" }), ensureSb: () => sb,
            discordIdentityPatch: () => null, toast() {}, shell() { pg.shells++; }, route() {}, keepFocus(draw) { draw(); },   /* v5.71: repaint's draw runs inside S2.keepFocus */
            load: { matchViewer: () => new Promise((res) => { pg.gate = res; if (pg.waiting) { const w = pg.waiting; pg.waiting = null; w(true); } }) } },
          banScreen() {},
          document: { addEventListener: (ev, fn) => { if (ev === "s2:boot") pg.bootFn = fn; }, getElementById: () => null },
          localStorage: { getItem: (k) => (pg.stored && k === "sb-s2test-auth-token" ? "{}" : null) },
          console: { warn() {}, log() {}, error: (...a) => pg.errors.push(a.map(String).join(" ")) }, setTimeout, Promise };
        vm.createContext(c);
        /* sixteenth review of v5.57: core.js runs in its own scope, as the page runs it, so its private lists (layers, leaving)
           and syncLayers are no names js/live.js can read. In one scope with live.js, an edit that read them there (in onAuth,
           or S2.refreshViewer) passed here and threw in the page */
        vm.runInContext(STRICT + "(function () {\n  var layers = [], leaving = [];\n  function syncLayers() {}\n" + gRole + gLw + gLayer + "  S2.__layers = layers;\n})();", c,
          { filename: "core.js (S2.roleOf, S2.applyRole, layerWho, S2.layer, in its own scope)" });
        vm.runInContext("(function () {\n  \"use strict\";\n" + gFail + gState + liveVars("  var banAppealFiled = false;") + "  function notifsFor(u) { if (S2.__bellFails === true || (S2.__bellFails === \"clear\" && !u)) throw new Error(\"the bell could not be switched\"); }\n  function fromDb(e) { return e; }\n  function settle(r) { return r; }\n"
          + "  function tableWrite() { return Promise.reject(new Error(\"no table write here\")); }\n  function viaOwner() { return Promise.reject(new Error(\"no Owner queue here\")); }\n"
          + "  var P = { baseline: function () {}, subscribe: function () {} };\n  function arm() {}\n"
          + gWho + gRun + gW + "  Object.assign(S2.session, DEFAULTS);\n" + gBoot + "  S2.__write = writeImpl;\n})();", c,
          { filename: "live.js (the boot listener, S2.initAuth, onAuth, run, apply, repaint and the write door, one strict scope)" });
        pg.c = c;
        pg.boot = () => pg.bootFn();
        /* the league's re-read asked for (run waits on it), or false when it never is */
        pg.held = () => (pg.gate ? Promise.resolve(true) : new Promise((res) => { pg.waiting = res; setTimeout(() => { if (pg.waiting === res) { pg.waiting = null; res(false); } }, 2000); }));
        pg.release = async () => { const g = pg.gate; pg.gate = null; if (g) g(); await gTick(); await gTick(); };
        /* an event told to the handler as supabase-js tells it (_notifyAllSubscribers): a throw out of the handler is caught and
           reported, never thrown back to the page */
        pg.tell = (ev, sess) => { try { pg.onAuth(ev, sess); } catch (e) { pg.errors.push("the handler threw: " + (e && e.message)); } };
        /* a sign-in event as supabase-js sends it to this tab once another tab stores the sign-in */
        pg.emit = (ev, id) => { pg.stored = id ? { user: { id }, access_token: "t" } : null; if (id) pg.ans = gBase(id); pg.tell(ev, pg.stored); };
        pg.drawn = () => c.S2.drawnFor();
        pg.releaseWho = async () => { const g = pg.whoGate; pg.whoGate = null; pg.holdWho = false; if (g) g(); await gTick(); await gTick(); };
        pg.open = (n) => { const l = { n, el: { inert: false }, closed: 0, close() { l.closed++; c.S2.layer.pop(l); } }; c.S2.layer.push(l); return l; };
        pg.press = () => c.S2.__write("inbox_hide", { p_kind: "dm" }, {}).then(() => "sent as " + (pg.stored && pg.stored.user.id), (e) => e.code);
        pg.st = (l) => [l.who, l.closed, l.el.inert, c.S2.__layers.indexOf(l) >= 0].join();
        return pg;
      };
      /* 1. a page load with a member's sign-in stored: the first paint guesses a member, a window is opened before the sign-in
         lands, then the boot runs S2.initAuth (run(boot, false): apply, the league read again, the draw) */
      const p1 = gPage("ME");
      const r1 = { guessed: p1.c.S2.state.role + "," + p1.c.S2.roleGuessed };
      const w4 = p1.open("palette"); r1.before = String(w4.who);
      p1.boot(); r1.held = await p1.held();
      r1.drawn = p1.drawn(); r1.adopted = w4.who; r1.press = await p1.press(); r1.shells0 = p1.shells;
      await p1.release();
      r1.page = p1.drawn(); r1.win = p1.st(w4); r1.shells = p1.shells; r1.sub = typeof p1.onAuth; r1.err = p1.errors.join("; ");
      A("thirteenth and fourteenth reviews: a page load as a browser runs it (the boot listener, S2.initAuth, run, the league read again, the draw): the first paint guesses a member, a window opened before the sign-in landed becomes theirs, the page is no one's until it is drawn for them (a press goes by the member signed in), then it is theirs, drawn once, the window left open, and the sign-in events are subscribed",
        r1.guessed === "player,true" && r1.before === "null" && r1.held === true && r1.drawn === null && r1.adopted === "ME" && r1.press === "sent as ME" && r1.shells0 === 0
        && r1.page === "ME" && r1.win === "ME,0,false,true" && r1.shells === 1 && r1.sub === "function" && r1.err === "", JSON.stringify(r1));
      /* 2. a sign-out in another tab, a window opened from the last member's page while the league is read again, then the
         guest page, then the next member's first sign-in */
      const p2 = gPage("ME"); p2.boot(); await p2.held(); await p2.release();
      const w0 = p2.open("thread");
      const r2 = { page: p2.drawn() };
      p2.emit("SIGNED_OUT", null); r2.held = await p2.held();
      r2.gap = p2.drawn(); r2.thread = p2.st(w0);
      const w1 = p2.open("Withdraw this move?"); r2.named = w1.who; r2.press = await p2.press();
      p2.emit("SIGNED_OUT", null); await gTick();   /* sixteenth review of v5.57: a second sign-out while the first is read (S2.signOut again, or another tab) */
      await p2.release(); r2.guest = p2.drawn(); r2.role = p2.c.S2.state.role; r2.afterGuest = p2.st(w1);
      p2.emit("SIGNED_IN", "B"); r2.heldB = await p2.held(); r2.afterB = p2.st(w1); r2.beforeB = p2.drawn();
      await p2.release(); r2.pageB = p2.drawn(); r2.pressB = await p2.press(); r2.err = p2.errors.join("; ");
      A("thirteenth and fourteenth reviews: a sign-out in another tab as a browser runs it (onAuth, run, apply, the league read again, the draw): the last member's open thread closes, the page stays theirs until the guest page is drawn, so a window opened from it then is theirs, the guest page closes it and leaves it inert, and the next member's first sign-in never makes it theirs; the page is no one's until theirs is drawn",
        r2.page === "ME" && r2.held === true && r2.gap === "ME" && r2.thread === "ME,1,true,false" && r2.named === "ME" && r2.press === "S2_SIGNED_OUT"
        && r2.guest === null && r2.role === "guest" && r2.afterGuest === "ME,1,true,false" && r2.heldB === true && r2.afterB === "ME,1,true,false" && r2.beforeB === null
        && r2.pageB === "B" && r2.pressB === "sent as B" && r2.err === "", JSON.stringify(r2));
      /* 3. another member signs in over this one (no sign-out between): the other tab stores their sign-in first, then this
         tab is told, then the league is read again as them, then their page is drawn */
      const p3 = gPage("ME"); p3.boot(); await p3.held(); await p3.release();
      const w2 = p3.open("thread");
      p3.stored = { user: { id: "B" }, access_token: "t" };
      const r3 = { stored: await p3.press() };
      p3.emit("SIGNED_IN", "B"); r3.held = await p3.held();
      p3.emit("SIGNED_IN", "B"); p3.emit("TOKEN_REFRESHED", "B"); await gTick();   /* fifteenth review: a refocus and a refresh repeat B while B is read */
      r3.drawn = p3.drawn(); r3.press = await p3.press(); r3.thread = p3.st(w2);
      const w3 = p3.open("Withdraw this move?"); r3.named = w3.who;
      await p3.release(); r3.again = !!p3.gate; r3.page = p3.drawn(); r3.gapWin = p3.st(w3); r3.pressB = await p3.press(); r3.err = p3.errors.join("; ");
      /* sixteenth review of v5.57: then the first member signs back in over the second, with no sign-out between (a tab that
         missed the other's sign-out): onAuth keys its dedupe on the member it applied last (authUid) */
      p3.emit("SIGNED_IN", "ME"); r3.backHeld = await p3.held(); await p3.release(); r3.back = p3.drawn() + "," + (await p3.press());
      A("sixteenth review: the first member signing back in over the second (no sign-out between) is applied: their page is drawn again and a press goes out as them", r3.backHeld === true && r3.back === "ME,sent as ME", JSON.stringify(r3));
      A("thirteenth, fourteenth and fifteenth reviews: another member signing in over this one as a browser runs it, with the events repeated while they are read: a press on the last member's page is refused before this tab is told and while the league is read again, their open thread closes, a window opened then is theirs and closes when the new member's page is drawn, and a press on that page goes out as them",
        r3.stored === "S2_CHANGED_HANDS" && r3.held === true && r3.drawn === "ME" && r3.press === "S2_CHANGED_HANDS" && r3.thread === "ME,1,true,false" && r3.named === "ME"
        && r3.page === "B" && r3.gapWin === "ME,1,true,false" && r3.pressB === "sent as B" && r3.again === false && r3.err === "", JSON.stringify(r3));
      /* 4. a token refresh of the member shown (the only quiet run: onAuth's run(sess, true)) */
      const p4 = gPage("ME"); p4.boot(); await p4.held(); await p4.release();
      const w5 = p4.open("thread");
      const r4 = { shells0: p4.shells };
      p4.ans = Object.assign(gBase("ME"), { teams: [{ id: "T1", code: "BOS", owner_profile_id: "ME", gm_profile_id: null, agm_profile_id: null }] });
      p4.tell("TOKEN_REFRESHED", p4.stored); r4.held = await p4.held(); r4.drawn = p4.drawn();
      await p4.release(); r4.shells = p4.shells; r4.seat = p4.c.S2.session.seat + "," + p4.c.S2.session.teamCode; r4.page = p4.drawn(); r4.win = p4.st(w5); r4.press = await p4.press(); r4.err = p4.errors.join("; ");
      A("fourteenth and fifteenth reviews: a token refresh of the member shown runs quietly (onAuth's run(sess, true), the only quiet run): the league is read again (a new seat is taken in), nothing is drawn, the page stays theirs, their open window stays open and a press goes out as them",
        r4.shells0 === 1 && r4.held === true && r4.drawn === "ME" && r4.shells === 1 && r4.seat === "owner,BOS" && r4.page === "ME" && r4.win === "ME,0,false,true" && r4.press === "sent as ME" && r4.err === "",
        JSON.stringify(r4));
      /* 5. (fifteenth review) two members sign in over this one while the first is still read: the second folds into one
         follow-up (run's queue), run once the first is drawn */
      const p5 = gPage("ME"); p5.boot(); await p5.held(); await p5.release();
      const w6 = p5.open("thread");
      p5.emit("SIGNED_IN", "B"); const r5 = { held: await p5.held() };
      p5.emit("SIGNED_IN", "C"); await gTick();
      r5.drawn = p5.drawn(); r5.press = await p5.press(); r5.thread = p5.st(w6);
      const w7 = p5.open("Withdraw this move?"); r5.named = w7.who;
      await p5.release(); r5.heldC = await p5.held();
      r5.drawnB = p5.drawn(); r5.gapWin = p5.st(w7); r5.pressOnB = await p5.press();
      const w8 = p5.open("Withdraw this move?"); r5.namedB = w8.who;
      await p5.release(); r5.page = p5.drawn(); r5.winB = p5.st(w8); r5.pressC = await p5.press(); r5.shells = p5.shells; r5.err = p5.errors.join("; ");
      A("fifteenth review: a sign-in that lands while another member is still read folds into one follow-up (run's queue): each page stays the member's last drawn until the next is drawn, so a press on it is refused and a window opened from it is that member's and closes at the next draw; only the last member's page takes their press",
        r5.held === true && r5.drawn === "ME" && r5.press === "S2_CHANGED_HANDS" && r5.thread === "ME,1,true,false" && r5.named === "ME"
        && r5.heldC === true && r5.drawnB === "B" && r5.gapWin === "ME,1,true,false" && r5.pressOnB === "S2_CHANGED_HANDS" && r5.namedB === "B"
        && r5.page === "C" && r5.winB === "B,1,true,false" && r5.pressC === "sent as C" && r5.shells === 3 && r5.err === "", JSON.stringify(r5));
      /* 6. (fifteenth review) a sign-in that lands while a sign-out is still read */
      const p6 = gPage("ME"); p6.boot(); await p6.held(); await p6.release();
      p6.emit("SIGNED_OUT", null); const r6 = { held: await p6.held() };
      p6.emit("SIGNED_IN", "B"); await gTick();
      r6.drawn = p6.drawn(); const w9 = p6.open("Withdraw this move?"); r6.named = w9.who; r6.press = await p6.press();
      p6.emit("SIGNED_IN", "B"); await gTick();   /* sixteenth review of v5.57: B told again (a refocus) while folded behind the sign-out */
      r6.drawn2 = p6.drawn(); const w9b = p6.open("Withdraw this move?"); r6.named2 = w9b.who; r6.press2 = await p6.press();
      A("sixteenth review: a member told again while folded behind a sign-out leaves the page the last member's: a window opened then is theirs, and a press is not sent as the new member", r6.drawn2 === "ME" && r6.named2 === "ME" && r6.press2 !== "sent as B", JSON.stringify(r6));
      await p6.release(); r6.heldB = await p6.held(); r6.guest = p6.drawn(); r6.win = p6.st(w9);
      await p6.release(); r6.page = p6.drawn(); r6.winB = p6.st(w9); r6.pressB = await p6.press(); r6.err = p6.errors.join("; ");
      A("fifteenth review: a sign-in that lands while a sign-out is still read: the last member's page stays theirs until the guest page is drawn, a press on it is refused as signed out (the new member is not applied yet), a window opened from it then is theirs and the guest page closes it, and the next member never gets it",
        r6.held === true && r6.drawn === "ME" && r6.named === "ME" && r6.press === "S2_SIGNED_OUT" && r6.heldB === true && r6.guest === null && r6.win === "ME,1,true,false"
        && r6.page === "B" && r6.winB === "ME,1,true,false" && r6.pressB === "sent as B" && r6.err === "", JSON.stringify(r6));
      /* 7. (fifteenth review) a sign-in that lands while a quiet token refresh is still read: the follow-up is loud */
      const p7 = gPage("ME"); p7.boot(); await p7.held(); await p7.release();
      p7.tell("TOKEN_REFRESHED", p7.stored); const r7 = { held: await p7.held() };
      p7.emit("SIGNED_IN", "B"); await gTick();
      r7.drawn = p7.drawn(); r7.press = await p7.press();
      await p7.release(); r7.heldB = await p7.held(); r7.mid = p7.drawn() + "," + p7.shells;
      await p7.release(); r7.page = p7.drawn(); r7.shells = p7.shells; r7.pressB = await p7.press(); r7.err = p7.errors.join("; ");
      A("fifteenth review: a sign-in that folds into a quiet token refresh runs loud: the new member's page is drawn once, and a press on it goes out as them",
        r7.held === true && r7.drawn === "ME" && r7.press === "S2_CHANGED_HANDS" && r7.heldB === true && r7.mid === "ME,1" && r7.page === "B" && r7.shells === 2
        && r7.pressB === "sent as B" && r7.err === "", JSON.stringify(r7));
      /* 8. (fifteenth review) S2.refreshViewer (a seat or case alert) with another member's sign-in stored before this tab is told */
      const p8 = gPage("ME"); p8.boot(); await p8.held(); await p8.release();
      p8.stored = { user: { id: "B" }, access_token: "t" }; p8.ans = gBase("B");
      const rv = p8.c.S2.refreshViewer(); const r8 = { held: await p8.held() };
      r8.drawn = p8.drawn(); r8.press = await p8.press(); const w10 = p8.open("Withdraw this move?"); r8.named = w10.who;
      await p8.release(); await rv; r8.page = p8.drawn(); r8.win = p8.st(w10); r8.pressB = await p8.press(); r8.err = p8.errors.join("; ");
      A("fifteenth review: S2.refreshViewer with another member's sign-in stored before this tab is told: the page stays the last member's until the new member's is drawn, a press on it is refused, and a window opened then is theirs and closes at that draw",
        r8.held === true && r8.drawn === "ME" && r8.press === "S2_CHANGED_HANDS" && r8.named === "ME" && r8.page === "B" && r8.win === "ME,1,true,false" && r8.pressB === "sent as B" && r8.err === "",
        JSON.stringify(r8));
      /* 9. (fifteenth review) another member signs in on another tab while this page's first run is read: the handler S2.initAuth
         subscribes is told the stored sign-in (INITIAL_SESSION), which applies them */
      const p9 = gPage("ME"); p9.boot(); const r9 = { held: await p9.held() };
      p9.stored = { user: { id: "B" }, access_token: "t" }; p9.ans = gBase("B");
      r9.press = await p9.press(); const w11 = p9.open("palette"); r9.named = w11.who;
      await p9.release(); r9.heldB = await p9.held(); r9.drawn = p9.drawn(); r9.win = p9.st(w11); r9.pressMid = await p9.press();
      const w12 = p9.open("Withdraw this move?"); r9.namedMid = w12.who;
      await p9.release(); r9.page = p9.drawn(); r9.win2 = p9.st(w12); r9.pressB = await p9.press(); r9.shells = p9.shells; r9.err = p9.errors.join("; ");
      A("fifteenth review: another member signing in while the page's first run is read is applied through INITIAL_SESSION: the page drawn for the first member stays theirs until the new member's is drawn, presses on it are refused, and the windows opened from it are theirs and close",
        r9.held === true && r9.press === "S2_CHANGED_HANDS" && r9.named === "ME" && r9.heldB === true && r9.drawn === "ME" && r9.win === "ME,1,true,false" && r9.pressMid === "S2_CHANGED_HANDS"
        && r9.namedMid === "ME" && r9.page === "B" && r9.win2 === "ME,1,true,false" && r9.pressB === "sent as B" && r9.shells === 2 && r9.err === "", JSON.stringify(r9));
      /* 10. (fifteenth review) a sign-out while one of the member's windows throws as it closes (a phone sheet whose page
         onClose throws, run inside the close once Reduce Motion was turned on): the others close at once and take no input, the failure is reported, and
         the guest page is drawn and the next member's sign-in applied. (sixteenth review of v5.57: S2.sheet reports a page's
         onClose itself now, its done; this is any other window whose close throws) */
      const p10 = gPage("ME"); p10.boot(); await p10.held(); await p10.release();
      const w13 = p10.open("thread"); w13.close = function () { w13.closed++; p10.c.S2.layer.pop(w13); throw new Error("onClose failed"); };
      const w14 = p10.open("Withdraw this move?");
      p10.emit("SIGNED_OUT", null); const r10 = { held: await p10.held() };
      r10.bad = p10.st(w13); r10.other = p10.st(w14); r10.press = await p10.press();
      await p10.release(); r10.guest = p10.drawn(); r10.shells = p10.shells;
      p10.emit("SIGNED_IN", "B"); r10.heldB = await p10.held(); await p10.release();
      r10.page = p10.drawn(); r10.pressB = await p10.press(); r10.err = p10.errors.join("; ");
      A("fifteenth review: a sign-out while one of the member's windows throws as it closes: the others close at once and take no input, the failure is reported, the guest page is drawn and the next member's sign-in is applied",
        r10.held === true && r10.bad === "ME,1,true,false" && r10.other === "ME,1,true,false" && r10.press === "S2_SIGNED_OUT" && r10.guest === null && r10.shells === 2
        && r10.heldB === true && r10.page === "B" && r10.pressB === "sent as B" && r10.err === "S2.layer.closeFor: a window's close failed Error: onClose failed", JSON.stringify(r10));
      /* 11. (fifteenth review) a sign-out whose own part of apply throws before apply returns its promise (the bell's switch,
         notifsFor): run takes it as a failed apply, so the league is read again, the guest page is drawn (it closes the last
         member's windows) and the next member's sign-in is applied, not folded into a follow-up that never runs. (sixteenth
         review of v5.57: and the last member's windows close at once all the same: the close runs in a finally) */
      const p11 = gPage("ME"); p11.boot(); await p11.held(); await p11.release();
      const w15 = p11.open("thread"); p11.c.S2.__bellFails = true;
      p11.emit("SIGNED_OUT", null); const r11 = { held: await p11.held() }; p11.c.S2.__bellFails = false;
      r11.mid = p11.st(w15); r11.press = await p11.press();
      await p11.release(); r11.guest = p11.drawn(); r11.win = p11.st(w15);
      p11.emit("SIGNED_IN", "B"); r11.heldB = await p11.held(); await p11.release();
      r11.page = p11.drawn(); r11.pressB = await p11.press(); r11.err = p11.errors.join("; ");
      A("fifteenth and sixteenth reviews: a sign-out whose part of apply throws at once is a failed apply: the last member's windows close at once all the same, the league is read again, the guest page is drawn and closes the last member's windows, and the next member's sign-in is applied (it was folded into a follow-up that never ran, until a reload)",
        r11.held === true && r11.mid === "ME,1,true,false" && r11.press === "S2_SIGNED_OUT" && r11.guest === null && r11.win === "ME,1,true,false" && r11.heldB === true && r11.page === "B" && r11.pressB === "sent as B"
        && r11.err === "live.js: applying the session failed Error: the bell could not be switched", JSON.stringify(r11));
      /* 12. (sixteenth review of v5.57) another tab signs out while this page's first run is read: told to no listener of this page's, so
         INITIAL_SESSION with no session is the only word of it */
      const p12 = gPage("ME"); p12.boot(); const r12 = { held: await p12.held() };
      p12.stored = null; const w16 = p12.open("thread"); r12.named = w16.who;
      await p12.release(); r12.heldOut = await p12.held(); r12.mid = p12.st(w16);
      await p12.release(); r12.guest = p12.drawn() + "," + p12.c.S2.session.profileId; r12.win = p12.st(w16); r12.press = await p12.press(); r12.err = p12.errors.join("; ");
      A("sixteenth review: another tab signing out while the page's first run is read is applied through INITIAL_SESSION with no session: the member's windows close, the guest page is drawn",
        r12.held === true && r12.named === "ME" && r12.heldOut === true && r12.mid === "ME,1,true,false" && r12.guest === "null,null" && r12.win === "ME,1,true,false" && r12.press === "S2_SIGNED_OUT" && r12.err === "", JSON.stringify(r12));
      /* 13. (sixteenth review of v5.57) a sign-out that lands while a sign-in is read again (from a guest page), and 14. the member shown
         signing back in while another member is read again */
      const p13 = gPage(null); p13.boot(); await p13.held(); await p13.release();
      p13.emit("SIGNED_IN", "B"); const r13 = { held: await p13.held() };
      p13.emit("SIGNED_OUT", null); await gTick();
      await p13.release(); r13.heldOut = await p13.held(); r13.mid = p13.drawn();
      await p13.release(); r13.page = p13.drawn() + "," + p13.c.S2.session.profileId; r13.press = await p13.press(); r13.err = p13.errors.join("; ");
      const p14 = gPage("ME"); p14.boot(); await p14.held(); await p14.release();
      p14.emit("SIGNED_IN", "B"); const r14 = { held: await p14.held() };
      p14.emit("SIGNED_IN", "ME"); await gTick();
      await p14.release(); r14.heldME = await p14.held(); r14.mid = p14.drawn();
      await p14.release(); r14.page = p14.drawn(); r14.press = await p14.press(); r14.err = p14.errors.join("; ");
      A("sixteenth review: a sign-out, or the member shown signing back in, that lands while another sign-in is read folds into the follow-up and wins",
        r13.held === true && r13.heldOut === true && r13.mid === "B" && r13.page === "null,null" && r13.press === "S2_SIGNED_OUT" && r13.err === ""
        && r14.held === true && r14.heldME === true && r14.mid === "B" && r14.page === "ME" && r14.press === "sent as ME" && r14.err === "", JSON.stringify({ r13, r14 }));
      /* 15. and 16. (sixteenth review of v5.57) the same two, landing while the new member's lookups (apply's viewerOf) are still out */
      const p15 = gPage(null); p15.boot(); await p15.held(); await p15.release();
      p15.holdWho = true; p15.emit("SIGNED_IN", "B"); await gTick();
      p15.emit("SIGNED_OUT", null); await gTick();
      await p15.releaseWho(); const r15 = { held: await p15.held() }; await p15.release(); r15.heldOut = await p15.held(); await p15.release();
      r15.page = p15.drawn() + "," + p15.c.S2.session.profileId; r15.press = await p15.press(); r15.err = p15.errors.join("; ");
      const p16 = gPage("ME"); p16.boot(); await p16.held(); await p16.release();
      p16.holdWho = true; p16.emit("SIGNED_IN", "B"); await gTick();
      p16.emit("SIGNED_IN", "ME"); await gTick();
      await p16.releaseWho(); const r16 = { held: await p16.held() }; await p16.release(); r16.heldME = await p16.held(); await p16.release();
      r16.page = p16.drawn(); r16.press = await p16.press(); r16.err = p16.errors.join("; ");
      /* 17. (sixteenth review of v5.57) S2.refreshViewer for the member shown, after their seat changed (a seat alert, seatChanged) */
      const p17 = gPage("ME"); p17.boot(); await p17.held(); await p17.release();
      const r17 = { shells0: p17.shells };
      p17.ans = Object.assign(gBase("ME"), { teams: [{ id: "T1", code: "BOS", owner_profile_id: "ME", gm_profile_id: null, agm_profile_id: null }] });
      const rv17 = p17.c.S2.refreshViewer(); r17.held = await p17.held(); await p17.release(); await rv17;
      r17.shells = p17.shells; r17.role = p17.c.S2.state.role; r17.seat = p17.c.S2.session.seat + "," + p17.c.S2.session.teamCode; r17.press = await p17.press(); r17.err = p17.errors.join("; ");
      A("sixteenth review: S2.refreshViewer for the member shown after their seat changed draws the page for the new seat at once (Team HQ waited for a reload)",
        r17.shells0 === 1 && r17.held === true && r17.shells === 2 && r17.role === "office" && r17.seat === "owner,BOS" && r17.press === "sent as ME" && r17.err === "", JSON.stringify(r17));
      A("sixteenth review: the same, landing while the new member's lookups are still out",
        r15.held === true && r15.heldOut === true && r15.page === "null,null" && r15.press === "S2_SIGNED_OUT" && r15.err === ""
        && r16.held === true && r16.heldME === true && r16.page === "ME" && r16.press === "sent as ME" && r16.err === "", JSON.stringify({ r15, r16 }));
      /* 18. (sixteenth review of v5.57) route 11 at a change of hands: another member signs in over this one while the bell's
         switch throws as it clears the last member's Inbox. The last member's windows close at once all the same, the failure
         is reported (not swallowed), and the new member's page is drawn once the league is read again */
      const p18 = gPage("ME"); p18.boot(); await p18.held(); await p18.release();
      const w17 = p18.open("thread"); p18.c.S2.__bellFails = "clear";   /* the clear throws, the new member's switch would not */
      p18.emit("SIGNED_IN", "B"); const r18 = { held: await p18.held() }; p18.c.S2.__bellFails = false;
      r18.mid = p18.st(w17); r18.press = await p18.press();
      await p18.release(); r18.page = p18.drawn(); r18.win = p18.st(w17); r18.pressB = await p18.press(); r18.err = p18.errors.join("; ");
      A("sixteenth review: another member signing in over this one while the bell's switch throws: the last member's windows close at once all the same, the failure is reported, and the new member's page is drawn once the league is read again",
        r18.held === true && r18.mid === "ME,1,true,false" && r18.press === "S2_CHANGED_HANDS" && r18.page === "B" && r18.win === "ME,1,true,false" && r18.pressB === "sent as B"
        && r18.err === "live.js: applying the session failed Error: the bell could not be switched", JSON.stringify(r18));
    }
    {
      /* tenth review of v5.57: S2.spring, S2.layer and S2.sheet run as written (js/core.js) over a small stand-in page at
         phone width with motion on, frames stepped by hand. A thread the last member closed is still sliding out when the next
         member signs in: it takes no input (inert), a grab on its header (as a browser delivers it, or straight to its
         handler, as a browser without inert would) does not open it again, and it leaves once its slide ends. A grab by the
         member who closed it opens it again, as before (review 2026-10-19) */
      const cut = (mark) => { const s0 = core.indexOf(mark); return core.slice(s0, core.indexOf("\n  };\n", s0) + 5); };
      const lsrc2 = core.slice(core.indexOf("  var layers = [], leaving = [];"), core.indexOf("\n  };\n", core.indexOf("  S2.layer = {")) + 5);
      /* twelfth review of v5.57: the hashchange handler, which closes the layers of the page left and marks them left */
      const hashAt = core.indexOf('  window.addEventListener("hashchange", function () {'), hashSrc = core.slice(hashAt, core.indexOf("\n  });\n", hashAt) + 6);
      A("...the harness finds the hashchange handler where it reads it", hashAt > 0 && hashSrc.includes("leaving.forEach(function (l) { if (l.at !== n) l.left = true; });")
        && hashSrc.includes("{ l.left = true; l.close(); }") && hashSrc.trim().endsWith("});"));
      let now = 0, rafQ = [], rafId = 0;
      const frame = () => { now += 16.67; const q = rafQ; rafQ = []; q.forEach((x) => x.f(now)); };
      const rest = () => { for (let n = 0; n < 400 && rafQ.length; n++) frame(); };
      class El {
        constructor(tag) { this.tag = tag; this.style = {}; this.L = {}; this.kids = {}; this.inert = false; this.isConnected = true; this.offsetHeight = 600;
          const cl = new Set(); this.classList = { add: (c) => cl.add(c), remove: (c) => cl.delete(c), contains: (c) => cl.has(c), toggle: (c, on) => (on ? cl.add(c) : cl.delete(c)) }; }
        setAttribute() {} getAttribute() { return null; } hasAttribute() { return false; }
        addEventListener(t, f) { (this.L[t] = this.L[t] || []).push(f); } removeEventListener() {}
        q(sel) { return (this.kids[sel] = this.kids[sel] || Object.assign(new El(sel), { parent: this })); }
        remove() { this.isConnected = false; } focus() {} setPointerCapture() {}
      }
      /* what a browser delivers: nothing to an inert element or one inside it (raw: a browser without inert) */
      const send = (t, el, e, raw) => { if (!raw && (el.inert || (el.parent && el.parent.inert))) return "inert"; (el.L[t] || []).forEach((f) => f(e)); return "fired"; };
      const app = new El("main");
      /* v5.76: getElementById answers by id, as a page does: syncLayers asks for #banScreen too (js/live.js banScreen), and
         this page has none. Answering #app for any id read every sheet here as one under the ban screen, all of them inert */
      const doc = { documentElement: new El("html"), body: Object.assign(new El("body"), { appendChild() {} }), activeElement: null, createElement: (t) => new El(t), getElementById: (id) => (id === "app" ? app : null) };
      const S2s = { session: { profileId: "ME" }, parse: () => ({ name: "inbox" }), reduce: { matches: false }, esc: String, ic: () => "", nav: { close() {} },
        $: (sel, root) => (root || doc.body).q(sel), rubber: (x) => x, project: (v, d) => { d = d || 0.998; return (v / 1000) * d / (1 - d); } };
      S2s.route = () => {};   /* twelfth review of v5.57: the hashchange handler routes after it closes */
      const scErrs = [];   /* sixteenth review of v5.57: what core.js reports here */
      /* v5.65: S2.sheet notes its opener as it opens (focusKey, with location.hash) and lands by that key at the close
         (focusLand), so the harness carries what the browser and core.js's own scope give it: a location, and the focus
         helpers as written (sliced below). Nothing is focused on this stand-in page, so the note is null and the close lands
         nothing: every result and report below is what it was */
      const sc = { S2: S2s, document: doc, location: { hash: "#/inbox" }, console: { error: (...a) => scErrs.push(a.map(String).join(" ")) }, matchMedia: () => ({ matches: false }), window: { scrollY: 0, H: {}, addEventListener(t, f) { this.H[t] = f; } }, setTimeout: () => 0, clearTimeout() {}, performance: { now: () => now },
        requestAnimationFrame: (f) => { rafQ.push({ id: ++rafId, f }); return rafId; }, cancelAnimationFrame: (id) => { rafQ = rafQ.filter((x) => x.id !== id); } };
      vm.createContext(sc);
      const focusSrc = core.slice(core.indexOf("  function focusSel(el, full) {"), core.indexOf("  S2.keepFocus = function (draw, root) {"));   /* v5.65 */
      A("...the harness finds core.js's focus helpers where it reads them (v5.65)", core.indexOf("  function focusSel(el, full) {") > 0 && /function focusKey\(page\) \{/.test(focusSrc) && /function focusLand\(page, k\) \{/.test(focusSrc));
      vm.runInContext(STRICT + cut("  S2.spring = function (opts) {") + "\n" + lsrc2 + "\n" + focusSrc + "\n" + cut("  S2.sheet = function (opts) {") +
        "\nfunction paras() { return \"\"; }\n" + cut("  S2.confirm = function (o) {") +   /* eleventh review of v5.57: S2.confirm too */
        "\nthis.lists = function () { return layers.map(function (l) { return l.who; }).join() + \"/\" + leaving.length; };" +
        "\nvar here = null, spots = {};\n" + hashSrc, sc, { filename: "core.js (S2.spring, S2.layer, S2.sheet, the hashchange handler)" });   /* twelfth review of v5.57 */
      const fireHash = (name) => { S2s.parse = () => ({ name }); sc.window.H.hashchange(); };
      const pe = (y) => ({ target: { closest: () => null }, clientY: y, pointerId: 1 });
      const grab = (sh, raw) => {   /* a grab on the header, dragged up and let go high: an open sheet stays open */
        const r = send("pointerdown", S2s.$(".sheet-h", sh.el), pe(500), raw);
        for (let k = 1; k <= 5; k++) { now += 16; send("pointermove", sh.el, pe(500 - k * 60), raw); }
        now += 16; send("pointerup", sh.el, pe(200), raw); rest();
        return r;
      };
      const closedFor = (who) => { S2s.session.profileId = "ME"; const sh = S2s.sheet({ title: "Thread", html: "" }); rest(); sh.close(); for (let i = 0; i < 4; i++) frame();
        S2s.session.profileId = who; if (who !== "ME") S2s.layer.closeFor(who); return sh; };
      const a = closedFor("ME"); const sliding = [a.el.isConnected, sc.lists()].join();
      grab(a); const own = [a.el.isConnected, a.el.inert, sc.lists()].join();
      a.close(); rest(); const ownGone = [a.el.isConnected, sc.lists()].join();
      const b = closedFor("B"); const atSignIn = [b.el.isConnected, b.el.inert, sc.lists()].join();
      const byBrowser = grab(b), bGone = [b.el.isConnected, sc.lists()].join();
      const c = closedFor("B"); const byHandler = grab(c, true), cGone = [c.el.isConnected, sc.lists()].join();
      const got = { sliding, own, ownGone, atSignIn, byBrowser, bGone, byHandler, cGone };
      A("tenth review: a sheet the last member closed, still sliding out when another member signs in, takes no input, is not opened again by a grab (none reaches it; one sent straight to its handler is refused), and leaves; its own member's grab opens it again",
        JSON.stringify(got) === JSON.stringify({ sliding: "true,/1", own: "true,false,ME/0", ownGone: "false,/0", atSignIn: "true,true,/1", byBrowser: "inert", bGone: "false,/0", byHandler: "fired", cGone: "false,/0" })
        && core.includes("        if (closing && (layer.who !== (S2.session.profileId || null) || layer.left)) return;\n"), JSON.stringify(got));
      /* eleventh review of v5.57: the sign-out route: the member signs out while their sheet slides out (closeFor(null)), then
         another member signs in with no closeFor (a first sign-in: apply names the windows opened for no one, none here) */
      const closedOut = () => { S2s.session.profileId = "ME"; const sh = S2s.sheet({ title: "Thread", html: "" }); rest(); sh.close(); for (let i = 0; i < 4; i++) frame();
        S2s.session.profileId = null; S2s.layer.closeFor(null); S2s.session.profileId = "B"; S2s.layer.adopt("B"); return sh; };
      const d = closedOut(); const outAt = [d.el.inert, sc.lists()].join();
      const outBrowser = grab(d), dGone = [d.el.isConnected, sc.lists()].join();
      const e = closedOut(); const outHandler = grab(e, true), eGone = [e.el.isConnected, sc.lists()].join();
      const gotOut = { outAt, outBrowser, dGone, outHandler, eGone };
      A("eleventh review: a sheet of the member's still sliding out when they sign out takes no input, is not opened again by the next member's grab (none reaches it; one sent straight to its handler is refused), and leaves",
        JSON.stringify(gotOut) === JSON.stringify({ outAt: "true,/1", outBrowser: "inert", dGone: "false,/0", outHandler: "fired", eGone: "false,/0" }), JSON.stringify(gotOut));
      /* eleventh review of v5.57: a sheet closed by code while the member drags it (a confirm whose write lands) goes on
         closing: later moves and the release leave its exit alone (it never comes back up), and it leaves; let go low, or
         dragged back up and let go high */
      const ty = (el) => parseFloat(String(el.style.transform || "").replace("translateY(", "")) || 0;
      const dragClose = (back) => {
        S2s.session.profileId = "ME"; const sh = S2s.sheet({ title: "Withdraw this move?", html: "" }); rest();
        send("pointerdown", S2s.$(".sheet-h", sh.el), pe(300));
        for (let k = 1; k <= 3; k++) { now += 16; send("pointermove", sh.el, pe(300 + k * 30)); frame(); }
        sh.close(); const y0 = ty(sh.el), ys = [];   /* the write landed */
        for (let k = 1; k <= 4; k++) { now += 16; send("pointermove", sh.el, pe(back ? 390 - k * 90 : 390 + k * 30)); frame(); ys.push(ty(sh.el)); }
        now += 16; send("pointerup", sh.el, pe(back ? 30 : 510));
        for (let n = 0; n < 400 && rafQ.length; n++) { frame(); ys.push(ty(sh.el)); }
        return { gone: !sh.el.isConnected, lists: sc.lists(), down: y0 > 0 && ys.every((y) => y >= y0 - 0.5) };
      };
      const lowRel = dragClose(false), highRel = dragClose(true);
      /* eleventh review of v5.57: a sheet the hashchange handler closed (it closes each layer of another page) is not opened
         again by a grab while it slides out: it leaves. Twelfth review of v5.57: closed by the handler as written (it marks the
         layer left) */
      S2s.session.profileId = "ME"; const pg = S2s.sheet({ title: "Withdraw this move?", html: "" }); rest();
      fireHash("hq"); for (let i = 0; i < 4; i++) frame();
      const pageGrab = grab(pg), pGone = [pg.el.isConnected, sc.lists()].join();
      S2s.parse = () => ({ name: "inbox" });
      /* eleventh review of v5.57: the member's own sheet opened before their sign-in landed (named for no one) is theirs once it
         lands (S2.layer.adopt): flicked away, their grab opens it again */
      S2s.session.profileId = null; const q = S2s.sheet({ title: "New message", html: "" }); rest();
      S2s.session.profileId = "ME"; S2s.layer.adopt("ME"); q.close(); for (let i = 0; i < 4; i++) frame();
      grab(q); const early = [q.el.isConnected, sc.lists()].join(); q.close(); rest();
      const gotDrag = { lowRel, highRel, pageGrab, pGone, early };
      A("eleventh review: a sheet closed by code mid-drag goes on closing and leaves, let go low or dragged back up (it froze, or sprang open and then vanished); one closed by a change of page is not opened again by a grab; the member's own sheet opened before their sign-in landed is theirs, so their grab opens it again",
        JSON.stringify(gotDrag) === JSON.stringify({ lowRel: { gone: true, lists: "/0", down: true }, highRel: { gone: true, lists: "/0", down: true }, pageGrab: "fired", pGone: "false,/0", early: "true,ME/0" }), JSON.stringify(gotDrag));
      /* eleventh review of v5.57: in the seconds between another member's sign-in and their page (apply named B; the page is
         still drawn for ME): a window opened from the page (a sheet, a confirm) is named for the page's member, an Inbox
         window (opts.who, S2.confirm too) for its own, and the page drawn for B (S2.layer.closeFor, js/live.js repaint)
         closes the page's and leaves the Inbox's */
      S2s.drawnFor = () => "ME"; S2s.session.profileId = "B";
      const g1 = S2s.sheet({ title: "Withdraw this move?", html: "" }), g2 = S2s.sheet({ title: "Thread", who: "B", html: "" });
      const g3 = S2s.confirm({ title: "Delete this message?", who: "B" }), g4 = S2s.confirm({ title: "Approve this move?" }); rest();
      const gapNames = sc.lists();
      S2s.drawnFor = () => "B"; S2s.layer.closeFor("B"); rest();
      const afterDraw = [g1, g2, g3, g4].map((x) => (x.el.isConnected ? "up" : "gone") + (x.el.inert ? "/inert" : "")).join() + "|" + sc.lists();
      g3.close(); rest(); g2.close(); rest(); delete S2s.drawnFor; S2s.session.profileId = "ME";
      A("eleventh review: before a new member's page is drawn, a window opened from the page is the page's member's and an Inbox window its own; the page drawn for the new member closes the page's (inert as it goes) and leaves the Inbox's",
        gapNames === "ME,B,B,ME/0" && afterDraw === "gone/inert,up/inert,up,gone/inert|B,B/0", JSON.stringify({ gapNames, afterDraw }));
      /* twelfth review of v5.57: a change of page marks a sheet the member closed themselves, still sliding out (leaving), too:
         a grab does not open it over the next page. An address rewritten in place (S2.route's alias, history.replaceState, no
         hashchange) is no change of page: the member's own sheet flicked away there opens again under their grab (it was
         refused, the page's name at the grab differing from the one it opened on). A hash change that keeps the page (an
         in-page address) closes nothing and marks nothing: an open sheet stays, and one flicked away opens again */
      S2s.session.profileId = "ME"; const lv = S2s.sheet({ title: "Thread", html: "" }); rest();
      lv.close(); for (let i = 0; i < 4; i++) frame(); fireHash("hq");
      const leftGrab = grab(lv), lvGone = [lv.el.isConnected, sc.lists()].join();
      S2s.parse = () => ({ name: "hub" }); const rw = S2s.sheet({ title: "New message", html: "" }); rest();
      S2s.parse = () => ({ name: "desk" });   /* S2.route resolves the old link in place */
      rw.close(); for (let i = 0; i < 4; i++) frame(); grab(rw); const rewritten = [rw.el.isConnected, sc.lists()].join(); rw.close(); rest();
      S2s.parse = () => ({ name: "inbox" }); const sp = S2s.sheet({ title: "Thread", html: "" }); rest();
      fireHash("inbox"); const samePage = [sp.el.isConnected, !!sp.el.inert, sc.lists()].join();
      sp.close(); for (let i = 0; i < 4; i++) frame(); grab(sp); const sameBack = [sp.el.isConnected, sc.lists()].join();
      sp.close(); for (let i = 0; i < 4; i++) frame(); fireHash("inbox"); grab(sp); const sameSlid = [sp.el.isConnected, sc.lists()].join(); sp.close(); rest();
      const gotPage = { leftGrab, lvGone, rewritten, samePage, sameBack, sameSlid };
      A("twelfth review: a change of page marks a sheet already sliding out too, so a grab does not open it over the next page; an address rewritten in place is no change of page, so the member's own sheet opens again under their grab; a hash change that keeps the page closes nothing and marks nothing",
        JSON.stringify(gotPage) === JSON.stringify({ leftGrab: "fired", lvGone: "false,/0", rewritten: "true,ME/0", samePage: "true,false,ME/0", sameBack: "true,ME/0", sameSlid: "true,ME/0" }), JSON.stringify(gotPage));
      /* twelfth review of v5.57: the seconds after a sign-out, before the guest page is drawn (the page still drawn for ME, no
         one signed in): a window opened from the page is ME's; the guest page drawn (js/live.js repaint: closeFor(null))
         closes it, inert as it goes; the next member's first sign-in (adopt) never makes it theirs; no grab opens it again,
         and it leaves. Named for no one, it stayed over the guest page, and the next member's sign-in made it theirs: its
         Withdraw sent the last member's move as them */
      const outGap = () => { S2s.drawnFor = () => "ME"; S2s.session.profileId = null; const sh = S2s.sheet({ title: "Withdraw this move?", html: "" }); rest();
        const at = sc.lists(); S2s.drawnFor = () => null; S2s.layer.closeFor(null); for (let i = 0; i < 4; i++) frame();
        S2s.session.profileId = "B"; S2s.layer.adopt("B"); return { sh, at }; };
      const og1 = outGap(); const oNamed = og1.at, oAfter = [og1.sh.el.isConnected, og1.sh.el.inert, sc.lists()].join(), oBrowser = grab(og1.sh), oGone = [og1.sh.el.isConnected, sc.lists()].join();
      const og2 = outGap(); const oHandler = grab(og2.sh, true), o2Gone = [og2.sh.el.isConnected, sc.lists()].join();
      delete S2s.drawnFor; S2s.session.profileId = "ME";
      const gotOutGap = { oNamed, oAfter, oBrowser, oGone, oHandler, o2Gone };
      A("twelfth review: a window opened from the page after a sign-out, before the guest page is drawn, is the page's member's: the guest page drawn closes it (inert as it goes), the next member's first sign-in does not make it theirs, no grab opens it again, and it leaves",
        JSON.stringify(gotOutGap) === JSON.stringify({ oNamed: "ME/0", oAfter: "true,true,/1", oBrowser: "inert", oGone: "false,/0", oHandler: "fired", o2Gone: "false,/0" }), JSON.stringify(gotOutGap));
      /* sixteenth review of v5.57: a page's onClose that throws (S2.sheet's done) is reported and the close ends. Two sheets on a
         phone, opened with motion on; Reduce Motion is turned on; the member leaves the page (the hashchange walk). done runs
         inside each close, the first one's onClose throws, and the walk still closes the second and draws the next page (it
         stopped at the throw: the address changed, the page was not drawn, and the second sheet stayed open over it) */
      let routed = 0; S2s.route = () => { routed++; }; S2s.parse = () => ({ name: "inbox" });
      const th1 = S2s.sheet({ title: "Thread", html: "", onClose: () => { throw new Error("onClose failed"); } }); rest();
      const th2 = S2s.sheet({ title: "Withdraw this move?", html: "" }); rest();
      S2s.reduce.matches = true;
      let hashThrew = ""; try { fireHash("hq"); } catch (e) { hashThrew = String(e && e.message); }
      S2s.reduce.matches = false; S2s.route = () => {};
      const walkedOut = [hashThrew, routed, th1.el.isConnected, th2.el.isConnected, sc.lists(), scErrs.join("; ")].join("|");
      A("sixteenth review: a page's onClose that throws as its sheet closes (run inside the close once Reduce Motion was turned on) is reported, and leaving the page still closes the page's other sheets and draws the next page",
        walkedOut === "|1|false|false|/0|S2.sheet: the page's onClose failed Error: onClose failed", walkedOut);
    }
    {
      /* eighth review of v5.57: the survey that closeFor closes keeps its draft only for the member it was typed for, and a
         survey opened for another member starts from their own (js/survey.js keep and open, run as written) */
      const sv = R("src/s2/js/survey.js");
      const stSrc = sv.slice(sv.indexOf("  /* ---------- state ---------- */"), sv.indexOf("\n", sv.indexOf("  function keep() {")) + 1);
      /* ninth review of v5.57: through the opening's read of the member's own kept draft, so the order of the two is run */
      const opSrc = sv.slice(sv.indexOf("    var who = (S2.session && S2.session.profileId) || null;\n"), sv.indexOf("\n", sv.indexOf("    else if (kept) console.warn(")) + 1);
      const TEXT = JSON.parse((sv.match(/var TEXT = (\[[^\]]*\]);/) || [, "null"])[1]);
      const store = {}, sc = { KEY: "s2", TEXT, console: { warn() {} }, S2: { session: { profileId: "ME" }, store: { get: (k, d) => (k in store ? JSON.parse(store[k]) : d), set: (k, v) => { store[k] = JSON.stringify(v); } } } };
      vm.createContext(sc); vm.runInContext(STRICT + stSrc + "\nfunction openDraft() {\n" + opSrc + "}\n", sc, { filename: "survey.js (the draft)" });
      sc.openDraft(); sc.draft.worked = "my answer"; sc.keep();
      const kept = JSON.stringify(Object.keys(store));
      sc.S2.session.profileId = "B"; sc.draft.worked = "my answer, more"; sc.keep();   /* the close after B signed in */
      const closed = JSON.stringify(Object.keys(store)) + "|" + (store["survey.s2.ME"] ? JSON.parse(store["survey.s2.ME"]).draft.worked : null);
      sc.openDraft(); const opened = sc.draft.worked + "|" + sc.draftFor;
      sc.draft.worked = "their answer"; sc.keep();
      const theirs = JSON.parse(store["survey.s2.B"] || "{}").draft;
      A("eighth review: the survey keeps a draft only for the member it was typed for (its close after another member signed in kept it under theirs), and a survey opened for another member starts empty, then keeps theirs",
        stSrc.includes("var draftFor = null;") && opSrc.length > 60 && kept === JSON.stringify(["survey.s2.ME"]) && closed === JSON.stringify(["survey.s2.ME"]) + "|my answer"
        && opened === "|B" && !!theirs && theirs.worked === "their answer", JSON.stringify({ kept, closed, opened, theirs }));
      sc.S2.session.profileId = "ME"; sc.openDraft(); const back = sc.draft.worked + "|" + sc.draftFor;
      A("ninth review: a member's own kept draft comes back when the survey opens for them after another member's (the draft in hand is set aside first, then theirs is read)",
        Array.isArray(TEXT) && TEXT.length >= 3 && opSrc.includes("    var kept = rec().draft;\n") && opSrc.indexOf("if (draftFor !== who)") < opSrc.indexOf("var kept = rec().draft;") && back === "my answer|ME", back);
    }
    {
      /* twelfth review of v5.57: the survey's window names the member its draft is for (js/survey.js, the whole file run as
         written over a stand-in page): opened for a new member while the page is still drawn for the last member, it is
         theirs, so their page's draw (S2.layer.closeFor) leaves it open */
      const sv = R("src/s2/js/survey.js"), opened = [], store = {};
      const el = () => ({ innerHTML: "", textContent: "", style: {}, dataset: {}, hidden: false, offsetHeight: 400, animate: null,
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener() {}, removeEventListener() {}, setAttribute() {},
        getAttribute: () => null, toggleAttribute() {}, focus() {}, closest: () => null });
      const S2v = { esc: String, session: { profileId: "B" }, drawnFor: () => "ME", flow() {}, has: () => true, reduce: { matches: true }, layer: { top: () => null },
        store: { get: (k, d) => (k in store ? JSON.parse(store[k]) : d), set: (k, v) => { store[k] = JSON.stringify(v); } }, $: () => el(), $$: () => [],
        write: () => new Promise(() => {}), toast() {}, sheet(o) { opened.push(o); return { el: el(), body: el(), close() {} }; } };
      const errs = [], vc = { S2: S2v, console: { error: (m) => errs.push(m), warn() {}, log() {} }, window: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} },
        document: { addEventListener() {}, documentElement: { classList: { contains: () => false } }, visibilityState: "visible" }, Date, JSON, Promise, Math, Object, Array, String };
      vm.createContext(vc); vm.runInContext(STRICT + sv, vc, { filename: "survey.js" });
      vc.S2.survey.open({ from: "daily" });
      const named = opened.map((o) => o.who).join();
      A("twelfth review: the survey's window names the member its draft is for (the member signed in), not the page's, so a survey that opens itself for a new member before their page is drawn stays open once it is",
        named === "B" && errs.length === 0, JSON.stringify({ named, errs }));
    }
  }

  console.log("\n5c. The page's floor, its clock and its error boxes (RUN; third review of v5.57)");
  {
    /* the functions as written, run with the league's clock (S2.us) */
    const grab = (name) => {
      const i = inbox.indexOf("  function " + name + "("); if (i < 0) return "";
      const line = inbox.slice(i, inbox.indexOf("\n", i));
      return line.split("{").length === line.split("}").length ? line : inbox.slice(i, inbox.indexOf("\n  }\n", i) + 4);
    };
    const c = { S2: { notifs: { list: [], dms: [] } }, uid: () => "ME" };
    vm.createContext(c); vm.runInContext(STRICT + usSrc, c);
    vm.runInContext(STRICT + ["stamp", "later", "ownDecision", "answers", "answeredAt", "justBefore", "floorOf", "ownCase"].map(grab).join("\n"), c, { filename: "inbox.js (the floor)" });
    const t = (k, f) => "2026-12-13T12:00:" + String(k).padStart(2, "0") + "." + (f || "000000") + "+00:00", u = (k, f) => us(t(k, f));
    const fl = (i, to, read, dms, list) => { c.S2.notifs.dms = dms || []; c.S2.notifs.list = list || []; return c.floorOf(i, i.kind === "cases" ? "case" : "dm", c.stamp(to), read ? c.stamp(read) : null); };
    const dm = (from, to, k, read) => ({ sender_id: from, recipient_id: to, created_at: t(k), read_at: read ? t(k) : null });
    const conv = { kind: "messages", ref: "YOU" };
    A("justBefore writes a microsecond earlier as the league writes a time, across a second, and S2.us reads it back",
      c.justBefore(us("2026-12-13T19:06:01.000000Z")) === "2026-12-13T19:06:00.999999Z" && c.justBefore(us("2026-12-13T19:06:01.123456Z")) === "2026-12-13T19:06:01.123455Z"
      && us(c.justBefore(u(7, "000123"))) === u(7, "000123") - 1);
    let r = fl(conv, t(1), null, [dm("YOU", "ME", 1, true), dm("ME", "YOU", 3)]);
    A("a conversation: the member's own newer reply with nothing unread before it stands (the second record's floor)", r.us === u(3), JSON.stringify(r));
    r = fl(conv, t(1), null, [dm("YOU", "ME", 1, true), dm("YOU", "ME", 2, false), dm("ME", "YOU", 3)]);
    A("...a message still unread before it stops the bound a microsecond short of it (the third record's cap)", r.us === u(2) - 1 && r.ts === c.justBefore(u(2)) && us(r.ts) === u(2) - 1, JSON.stringify(r));
    r = fl(conv, t(1), null, [dm("YOU", "ME", 1, true), dm("ME", "YOU", 2), dm("YOU", "ME", 3, false)]);
    A("...one unread after the member's reply leaves the reply as the bound", r.us === u(2), JSON.stringify(r));
    const to0 = t(1); r = fl(conv, to0, null, [dm("YOU", "ME", 1, true), dm("ME", "YOU", 0)]);
    A("...with no own part newer than the page's bound, that bound stands", r.us === u(1) && r.ts === to0, JSON.stringify(r));
    const cs = (thread, more) => ({ kind: "cases", ref: "c1", rec: Object.assign({ profile_id: "ME", status: "open", response: null, decided_at: null, created_at: t(0), thread: thread }, more || {}) });
    const msg = (who, k) => ({ author_id: who, created_at: t(k) });
    r = fl(cs([msg("STAFF", 2), msg("ME", 3)]), t(1), t(1));
    A("a case: an answer past the member's read mark before their reply caps the bound", r.us === u(2) - 1, JSON.stringify(r));
    r = fl(cs([msg("STAFF", 2), msg("ME", 3)]), t(1), t(2));
    A("...read already, the reply stands", r.us === u(3), JSON.stringify(r));
    r = fl(cs([msg("ME", 3)]), t(1), null, [], [{ param: "c1", read: false, ts: t(2), us: u(2) }]);
    A("...an alert about the case still unread caps it too", r.us === u(2) - 1, JSON.stringify(r));
    r = fl(cs([msg("ME", 3)], { status: "resolved", response: "Decided.", decided_at: t(2) }), t(1), null);
    A("...and a decision with its statement is an answer (one definition with answeredAt)", r.us === u(2) - 1 && c.answeredAt(cs([msg("ME", 3)], { status: "resolved", response: "Decided.", decided_at: t(2) }).rec).us === u(2), JSON.stringify(r));
    r = fl(cs([msg("FILER", 2), msg("ME", 3)], { profile_id: "FILER" }), t(1), null);
    A("...a club filing's filer writing is not an answer to the seat reading it (v5.06), so the reply stands", r.us === u(3), JSON.stringify(r));
    /* fourth review of v5.57: who made the decision (decided_by) */
    const dec = (by, more) => Object.assign({ profile_id: "ME", status: "resolved", response: "Decided.", decided_at: t(4), decided_by: by, created_at: t(0), thread: [] }, more || {});
    A("fourth review: a decision the member made (their own withdrawal) or the filer made is not an answer; one a staffer made, or a job (none named), is",
      c.answers(dec("ME")).length === 0 && c.answers(dec("FILER", { profile_id: "FILER" })).length === 0 && c.answers(dec("STAFF")).length === 1 && c.answers(dec(null)).length === 1
      && c.answeredAt(dec("STAFF")).us === u(4) && c.answeredAt(dec("ME")) === null, JSON.stringify([c.answers(dec("ME")), c.answers(dec("STAFF")), c.answers(dec(null))]));
    r = fl({ kind: "cases", ref: "c1", rec: dec("ME", { response: "Withdrawn by the player on December 13, 2026, 8:00:30 PM ET (Rule 2.3).", decided_at: t(3) }) }, t(1), null);
    A("...and the member's own decision is their own part of the case, so a removal's floor reaches it (the case left for good)", r.us === u(3) && r.ts === t(3), JSON.stringify(r));
    r = fl({ kind: "cases", ref: "c1", rec: dec("STAFF", { decided_at: t(3), thread: [msg("ME", 2)] }) }, t(1), null);
    A("...while a staffer's decision is not the member's: past their reply it is an answer, and the reply stands", r.us === u(2), JSON.stringify(r));
    r = fl(Object.assign(cs([msg("ME", 3)]), { alsoUnread: { ts: t(2), us: u(2) } }), t(1), null);
    A("...an unread alert about the case read from the league past the pages on hand (alsoUnread, hideMsg) caps the floor as one on hand does",
      r.us === u(2) - 1 && r.ts === c.justBefore(u(2)), JSON.stringify(r));
    const sc = {}; vm.createContext(sc);
    vm.runInContext(STRICT + (inbox.match(/  var announced = \{\};[^\n]*\n[\s\S]*?  function sayOnce\(key, msg, html\) \{[\s\S]*?\n  \}/) || [""])[0], sc);
    const box = '<div class="empty-state err" role="alert">x</div>';
    const s1 = sc.sayOnce && sc.sayOnce("mine", "down", box), s2 = sc.sayOnce && sc.sayOnce("mine", "down", box), s3 = sc.sayOnce && sc.sayOnce("mine", "other words", box);
    if (sc.announced) sc.announced.mine = null;
    const s4 = sc.sayOnce && sc.sayOnce("mine", "other words", box);
    A("an error box drawn again with the same words has no role=alert; new words, or the same after a good read cleared it, announce it again",
      !!s1 && s1.includes('role="alert"') && !s2.includes('role="alert"') && s3.includes('role="alert"') && s4.includes('role="alert"'), JSON.stringify([s1, s2, s3, s4]));
    A("fifth review: each time a box is said is counted (saidN), and a drawing that says nothing is not",
      !!sc.saidN && sc.saidN.mine === 3 && !("alerts" in sc.saidN), JSON.stringify(sc.saidN));
    /* fourth review of v5.57: the Inbox's Try again and its listener, as written, with the page stood in */
    const tick5 = () => new Promise((res) => setImmediate(res));
    const clickSrc = (() => { const i = inbox.indexOf('  document.addEventListener("click", function (e) {\n    var b = e.target.closest("[data-inbox-older], [data-inbox-retry], [data-inbox-retry-alerts]");'); return i < 0 ? "" : inbox.slice(i, inbox.indexOf("\n  });\n", i) + 6); })();
    const rt = { handlers: [], paints: 0, toasts: [], announced: {}, saidN: {}, Promise };
    rt.document = { addEventListener: (k, fn) => { if (k === "click") rt.handlers.push(fn); } };
    rt.S2 = { $: () => ({}), toast: (m) => rt.toasts.push(m), notifs: { alertsErr: null, mineErr: null } };
    rt.paintInbox = () => { rt.paints++; }; rt.me = () => ({});
    vm.createContext(rt); vm.runInContext(STRICT + clickSrc, rt, { filename: "inbox.js (Try again)" });
    const press = async (attr, read) => {
      const btn = { disabled: false, hasAttribute: (a) => a === attr };
      rt.S2.notifs.reload = rt.S2.notifs.mine = rt.S2.notifs.older = read;
      rt.paints = 0; if (rt.handlers[0]) rt.handlers[0]({ target: { closest: () => btn } }); await tick5(); return btn;
    };
    const tries = {};
    rt.announced.alerts = "down"; rt.S2.notifs.alertsErr = "down"; await press("data-inbox-retry-alerts", () => Promise.resolve());
    tries.same = rt.announced.alerts === null && rt.paints === 1;
    rt.announced.alerts = "down"; rt.S2.notifs.alertsErr = "down"; await press("data-inbox-retry-alerts", () => { rt.S2.notifs.alertsErr = "other words"; return Promise.resolve(); });
    tries.newWords = rt.announced.alerts === "down" && rt.paints === 0;
    rt.announced.alerts = "down"; rt.S2.notifs.alertsErr = "down"; await press("data-inbox-retry-alerts", () => { rt.S2.notifs.alertsErr = null; return Promise.resolve(); });
    tries.success = rt.paints === 0;
    rt.announced.mine = "gone"; rt.S2.notifs.mineErr = "gone"; await press("data-inbox-retry", () => Promise.resolve());
    tries.mine = rt.announced.mine === null && rt.paints === 1;
    rt.S2.notifs.mineErr = null; await press("data-inbox-older", () => Promise.resolve(0));
    tries.older = rt.paints === 0;
    const failed = await press("data-inbox-retry", () => Promise.reject(new Error("The league could not be reached.")));
    tries.refused = rt.toasts[rt.toasts.length - 1] === "The league could not be reached." && failed.disabled === false;
    /* fifth review of v5.57: the same words, said meanwhile by a repaint of a later read (its count changed), are not said again */
    rt.announced.alerts = "down"; rt.S2.notifs.alertsErr = "down";
    await press("data-inbox-retry-alerts", () => { rt.saidN.alerts = (rt.saidN.alerts || 0) + 1; return Promise.resolve(); });
    tries.saidMeanwhile = rt.announced.alerts === "down" && rt.paints === 0;
    rt.S2.notifs.alertsErr = "down"; await press("data-inbox-retry-alerts", () => Promise.resolve());
    tries.sameAfter = rt.announced.alerts === null && rt.paints === 1;
    A("fourth review: Try again that fails again in the same words clears what was said and repaints, so the box says it again; new words, a read that succeeds, or Show older add nothing; a read that rejects says so and frees the button",
      clickSrc.length > 300 && rt.handlers.length === 1 && ["same", "newWords", "success", "mine", "older", "refused"].every((k) => tries[k]), JSON.stringify(tries));
    A("fifth review: ...but not when a repaint said them since the click (saidN moved): said once, not twice; the next Try again with nothing said meanwhile says them again",
      tries.saidMeanwhile === true && tries.sameAfter === true && Object.keys(tries).length === 8, JSON.stringify(tries));
    const lsSrc = (() => { const i = inbox.indexOf('  S2.live.on("notifs", function () {'); return i < 0 ? "" : inbox.slice(i, inbox.indexOf("\n  });\n", i) + 6); })();
    const ls = { announced: { mine: "gone", alerts: "down" }, navs: 0, paints: 0, who: "ME", waitsFor: "ME", floorRead: { "c-c1": 3 }, acting: { "c-c1": { n: 1, wait: [] } } };
    ls.uid = () => ls.who;
    ls.S2 = { live: { on: (k, fn) => { if (k === "notifs") ls.fn = fn; } }, $: () => null, nav: { sync() {} }, notifs: { mineErr: null, alertsErr: "down" } };
    ls.refreshNav = () => { ls.navs++; }; ls.paintInbox = () => { ls.paints++; }; ls.me = () => ({});
    vm.createContext(ls); vm.runInContext(STRICT + lsSrc, ls, { filename: "inbox.js (notifs)" }); if (ls.fn) ls.fn();
    A("fourth review: a read that succeeds clears what was said with the Inbox off screen (only the Inbox's own repaint cleared it), and one still failing keeps it",
      !!ls.fn && ls.announced.mine === null && ls.announced.alerts === "down" && ls.paints === 0 && ls.navs === 1, JSON.stringify(ls.announced));
    /* eighth review of v5.57: the waits end at a change of member, told by the member and not by the list (a list of none
       also comes with the count or the cases landing before the alerts are read) */
    const wNow = () => JSON.stringify([ls.floorRead, Object.keys(ls.acting), ls.waitsFor]);
    const w0 = wNow(); ls.fn(null); const w1 = wNow();
    ls.who = "B"; ls.fn(null); const w2 = wNow();
    ls.who = null; ls.floorRead = { "c-c2": 4 }; ls.fn(null); const w3 = wNow();
    A("eighth review: the Inbox's waits (a removal waiting on its read, the acts holding it) end when the member changes, at a sign-out too, and only then: a list of none for the same member keeps them",
      w0 === w1 && w0 === JSON.stringify([{ "c-c1": 3 }, ["c-c1"], "ME"]) && w2 === JSON.stringify([{}, [], "B"]) && w3 === JSON.stringify([{}, [], null]), JSON.stringify({ w0, w1, w2, w3 }));
  }

  console.log("\n5d. Two removals at once: the toasts, Ctrl+Z and the focus (RUN, with js/core.js's own toast and hq.js's own repaint; fifth, sixth and seventh reviews of v5.57)");
  {
    /* an open case's Remove waits for its floor read (alerts paged past the ones on hand); other removals land meanwhile.
       js/inbox.js, js/core.js's toast (its group, its Ctrl+Z list on window) and js/pages/hq.js's repaint() and keep() run as
       written, in a vm with a tiny DOM that parses the markup the Inbox draws, so a removed item's row leaves the DOM and the
       focus is kept as the page keeps it (sixth review of v5.57: a stand-in repaint that redrew nothing kept rows the page
       drops). A focused node that leaves the DOM leaves the focus on <body>, as a browser does. Each row's fade (leave) is
       ended by the test, so a repaint can land inside it */
    let DOC = null, ANIMS = [];
    const fixup = () => { if (DOC && DOC.activeElement !== DOC.body && !(DOC.activeElement && DOC.activeElement.isConnected)) DOC.activeElement = DOC.body; };
    const VOID = new Set(["br", "hr", "img", "input", "meta", "link", "wbr"]);
    class El {
      constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.parentNode = null; this.attrs = {}; this.listeners = {}; this._html = ""; }
      get className() { return this.attrs["class"] || ""; }
      set className(v) { this.attrs["class"] = String(v); }
      get classList() {
        const self = this, set = () => new Set(self.className.split(/\s+/).filter(Boolean));
        return { add(c) { const x = set(); x.add(c); self.className = [...x].join(" "); }, remove(c) { const x = set(); x.delete(c); self.className = [...x].join(" "); }, contains(c) { return set().has(c); } };
      }
      setAttribute(k, v) { this.attrs[k] = String(v); }
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
      hasAttribute(k) { return k in this.attrs; }
      removeAttribute(k) { delete this.attrs[k]; }
      appendChild(c) { if (c.parentNode) c.remove(); c.parentNode = this; this.children.push(c); return c; }
      remove() { if (!this.parentNode) return; const sib = this.parentNode.children, i = sib.indexOf(this); if (i >= 0) sib.splice(i, 1); this.parentNode = null; fixup(); }
      get isConnected() { let n = this; while (n) { if (n === DOC.body) return true; n = n.parentNode; } return false; }
      get nextElementSibling() { if (!this.parentNode) return null; const sib = this.parentNode.children; return sib[sib.indexOf(this) + 1] || null; }
      get previousElementSibling() { if (!this.parentNode) return null; const sib = this.parentNode.children; return sib[sib.indexOf(this) - 1] || null; }
      addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
      contains(x) { while (x) { if (x === this) return true; x = x.parentNode; } return false; }
      focus() { if (this.isConnected) DOC.activeElement = this; }
      click() { (this.listeners.click || []).forEach((f) => f({ target: this })); }
      animate() { const a = { onfinish: null, oncancel: null }; ANIMS.push(a); return a; }
      matches(sel) { return sel.split(/\s*,\s*/).some((s) => { let nd = false; s = s.replace(/:not\(:disabled\)/, () => { nd = true; return ""; }); if (nd && this.hasAttribute("disabled")) return false; return matchSel(this, s); }); }
      set innerHTML(h) { this._html = h; this.children.forEach((c) => { c.parentNode = null; }); this.children = []; parseInto(this, h); fixup(); }
      get innerHTML() { return this._html; }
      get words() { const m = /<span>([^<]*)<\/span>/.exec(this._html); return m ? m[1] : ""; }
    }
    const parseInto = (el, html) => {
      const re = /<(\/?)([a-zA-Z][\w-]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*(\/?)>/g; let m; const stack = [el];
      while ((m = re.exec(html))) {
        if (m[1]) { const t = m[2].toUpperCase(); for (let i = stack.length - 1; i > 0; i--) if (stack[i].tagName === t) { stack.length = i; break; } continue; }
        const c = new El(m[2]), ar = /([\w:-]+)(?:="([^"]*)")?/g; let a;
        while ((a = ar.exec(m[3] || ""))) c.setAttribute(a[1], a[2] === undefined ? "" : a[2].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
        stack[stack.length - 1].appendChild(c);
        if (!m[4] && !VOID.has(m[2].toLowerCase())) stack.push(c);
      }
    };
    const one = (el, sel) => {
      const re = /(\.[\w-]+)|(\[([\w-]+)(?:="([^"]*)")?\])|(^[a-z][\w-]*)|(#[\w-]+)/gi; let m, any = false;
      while ((m = re.exec(sel))) {
        any = true;
        if (m[1] && !el.classList.contains(m[1].slice(1))) return false;
        if (m[2] && (m[4] === undefined ? !el.hasAttribute(m[3]) : el.getAttribute(m[3]) !== m[4])) return false;
        if (m[5] && el.tagName !== m[5].toUpperCase()) return false;
        if (m[6] && el.getAttribute("id") !== m[6].slice(1)) return false;
      }
      return any;
    };
    const matchSel = (el, sel) => {
      const parts = sel.trim().split(/\s+(?![^\[]*\])/); if (!one(el, parts[parts.length - 1])) return false;
      let at = parts.length - 2, n = el.parentNode;
      while (at >= 0 && n) { if (one(n, parts[at])) at--; n = n.parentNode; }
      return at < 0;
    };
    const qsa = (root, sel) => { const out = []; const walk = (n) => n.children.forEach((x) => { if (x.matches(sel)) out.push(x); walk(x); }); walk(root); return out; };
    const toastSrc = core.slice(core.indexOf("  function toastRoot() {"), core.indexOf("  /* ---------- the one orchestrated reveal per page"));
    const keepSrc = hq.slice(hq.indexOf("  function repaint(name, html) {"), hq.indexOf("  function timeHtml(g) {"));
    const hqSheetSrc = hq.slice(hq.indexOf("  function sheet(o) {"), hq.indexOf("  function closeOnLinks(sh) {"));   /* twelfth review of v5.57 */
    A("...the harness finds the toast and hq.js's repaint, keep and sheet where it reads them",
      toastSrc.length > 500 && keepSrc.includes("function keep(scope, fn, fallback) {") && keepSrc.includes("function repaint(name, html) {") && hqSheetSrc.includes("var sh = S2.sheet(o);"));
    const T0 = Date.parse("2026-12-13T12:00:00Z"), ts = (k) => new Date(T0 + k * 60000).toISOString().slice(0, 19) + ".000000+00:00";
    const load = () => {
      DOC = { body: new El("body"), hidden: false, listeners: {}, createElement: (t) => new El(t), addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
        dispatchEvent(ev) { (this.listeners[ev.type] || []).forEach((f) => f(ev)); return true; } };   /* ninth review of v5.57: an edit's s2:msgchanged */
      DOC.activeElement = DOC.body; ANIMS = [];
      const writes = [], win = {}, gate = [], ctl = {}, held = [], confirms = [], lis = {}, sheets = [], drawn = { v: "ME" }, hqs = [];
      const S2 = { page: true, session: { profileId: "ME" }, drawnFor: () => drawn.v, ic: () => "", fmt: String, nav: { info: {}, draw: {}, sync() {} }, live: { on(k, fn) { (lis[k] = lis[k] || []).push(fn); }, emit() {} },
        esc: (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]),
        $: (sel, root) => qsa(root || DOC.body, sel)[0] || null, $$: (sel, root) => qsa(root || DOC.body, sel),
        /* seventh review of v5.57: a write can be refused (ctl[rpc] "fail") or held for the test to land (ctl[rpc] "hold": held) */
        /* eighth review of v5.57: each write records the member it names (opts.as) and the one signed in when it is built
           (by), and, as the write door does (js/live.js writeImpl), one that names another member is refused */
        /* ninth review of v5.57: and one that names no member goes by the member the page was drawn for (js/live.js drawnFor:
           drawn.v), which another member's sign-in leaves on the last member until the page is drawn for them */
        write(rpc, args, opts) {
          const w = { rpc, args: JSON.parse(JSON.stringify(args)), as: opts ? opts.as : undefined, by: S2.session.profileId };
          writes.push(w);
          if ((w.as || drawn.v || w.by) !== w.by) { w.refused = true; const e = new Error("Another member signed in on this browser. Reload the page to go on."); e.code = "S2_CHANGED_HANDS"; return Promise.reject(e); }
          if (ctl[rpc] === "fail") return Promise.reject(new Error("refused"));
          if (ctl[rpc] === "hold") return new Promise((res, rej) => held.push({ rpc, ok: () => res({ data: 1 }), no: () => rej(new Error("refused")) }));
          return Promise.resolve({ data: 1 });
        }, confirm(o) { confirms.push(o); }, reduce: { matches: true }, forms: null,
        /* ninth review of v5.57: S2.sheet (the message menu and the edit sheet): its markup parsed, its close noted */
        sheet(o) { const el = new El("section"); el.innerHTML = o.html || ""; const sh = { el, title: o.title, who: o.who, closed: false, close() { sh.closed = true; } }; sheets.push(sh); return sh; },
        _hq: { M: { ago: () => "now" }, ST: { filter: "all" }, closeOnLinks: (x) => x, empty: () => "", head: () => "", me: () => ({}), plural: (n, w) => n + " " + w, refreshNav() {},
          repaint() {}, sheet: null, tabName: (K, f) => f, tag: (t, x) => x } };   /* twelfth review of v5.57: sheet is hq.js's own, set below */
      S2._hq.esc = S2.esc;
      /* the 400 ms fallback in leave() is for a hidden tab; here each fade is ended by the test (finish) */
      const c = { S2, document: DOC, CSS: { escape: String }, console, setTimeout: (fn, ms) => (ms === 400 ? 0 : setTimeout(fn, ms)), clearTimeout, setInterval, clearInterval,
        CustomEvent: function (type, o) { this.type = type; this.detail = o && o.detail; },
        requestAnimationFrame: (fn) => setTimeout(fn, 16), performance, Promise, Date, Math, JSON, addEventListener(t, fn) { (win[t] = win[t] || []).push(fn); } };
      c.window = c; vm.createContext(c);
      vm.runInContext(STRICT + "(function () {" + usSrc + "})();", c);
      vm.runInContext(STRICT + "(function () {\n" + toastSrc + "\n})();", c, { filename: "core.js (toast)" });
      vm.runInContext(STRICT + "(function () {\n" + keepSrc + "\n  S2._hq.repaint = repaint;\n})();", c, { filename: "hq.js (repaint, keep)" });
      /* twelfth review of v5.57: the thread and alert windows reach S2.sheet through hq.js's own sheet(o), run as written: hqs
         records what S2.sheet receives through it, so a wrapper that drops the member (opts.who, js/core.js layerWho) is seen */
      const hqS2 = Object.create(S2); hqS2.sheet = (o) => { hqs.push(o); return { el: new El("section"), close() {} }; };
      S2._hq.sheet = vm.runInContext(STRICT + "(function (S2) {\n" + hqSheetSrc + "\n  return sheet;\n})", c, { filename: "hq.js (sheet)" })(hqS2);
      vm.runInContext(STRICT + inbox, c, { filename: "inbox.js" });
      /* fifty alerts on hand, read, and more to read (N.more); cases c1 and c2: a staff answer, read, then the member's own
         reply from their phone while each one's sheet was open (it drew through the staff answer) */
      const N = { list: [], cases: [], dms: [], marks: { "case": {}, dm: {} }, gen: 0, pending: 0, unreadTotal: null, more: true, mineErr: null, alertsErr: null,
        flushSettled() {}, sync() {}, name: (x) => x, isGone: () => false, mine: () => Promise.resolve(), reload: () => Promise.resolve(), recount: () => Promise.resolve(),
        firstUnreadAbout: (param, after) => new Promise((res, rej) => gate.push({ res, rej, param, after })) };
      for (let k = 49; k >= 0; k--) { const t = ts(100 + k); N.list.push({ id: "a" + k, ts: t, us: S2.us(t), at: Math.floor(S2.us(t) / 1000), type: "request", title: "Alert " + k, body: "", read: true, param: null, route: "#/x" }); }
      [["c1", 200], ["c2", 205]].forEach(([id, at]) => {
        N.cases.push({ id, profile_id: "ME", type: "complaint", status: "open", response: null, created_at: ts(0), decided_at: null, decided_by: null, route: "office", subject: "Case " + id,
          thread: [{ id: id + "m1", author_id: "S1", body: "staff answer", created_at: ts(at) }, { id: id + "m2", author_id: "ME", body: "my reply", created_at: ts(at + 20) }] });
        N.marks["case"][id] = { read: { ts: ts(at), us: S2.us(ts(at)) } };
      });
      S2.notifs = N;
      const list = new El("div"); list.setAttribute("data-w", "inbox"); DOC.body.appendChild(list);
      const outside = new El("button"); outside.className = "tab"; DOC.body.appendChild(outside);
      S2._inbox.paintInbox({});
      const opener = (id) => qsa(list, '.hqx-open[data-id="' + id + '"]')[0] || null, rm = (id) => qsa(list, '.hqx-rm[data-id="' + id + '"]')[0] || null;
      /* a row's Remove (hq.js act("msg-hide")), pressed where it is; a stale sheet's Remove, with the focus given back to the
         row that opened it and the newest part the sheet drew (data-through) */
      const press = (id) => { const b = rm(id); if (b) b.focus(); S2._inbox.hideMsg({}, id); };
      const sheetRemove = (id) => { const o = opener(id); if (o) o.focus(); S2._inbox.hideMsg({}, id, ts(id === "c-c1" ? 200 : 205)); };
      const finish = () => { while (ANIMS.length) { const a = ANIMS.shift(); if (a.onfinish) a.onfinish(); } };
      const ctrlZ = () => (win.keydown || []).forEach((f) => f({ defaultPrevented: false, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: "z", target: DOC.body, preventDefault() {} }));
      const toasts = () => qsa(DOC.body, ".toast").filter((t) => !t.classList.contains("leave"));
      const grouped = () => toasts().filter((t) => t.getAttribute("data-group") === "inbox-hide"), plain = () => toasts().filter((t) => !t.hasAttribute("data-group") && !t.classList.contains("err"));
      const keyed = (t) => /aria-keyshortcuts/.test(t.innerHTML);
      const undos = () => writes.filter((w) => w.rpc === "inbox_hide" && w.args.p_hide === false).map((w) => w.args.p_kind + ":" + w.args.p_ref);
      const hides = () => writes.filter((w) => w.rpc === "inbox_hide" && w.args.p_hide !== false).map((w) => w.args.p_kind + ":" + w.args.p_ref);
      const rows = () => qsa(list, "[data-row]").map((x) => x.getAttribute("data-row"));
      const where = () => { const a = DOC.activeElement; if (!a) return "null"; if (a === DOC.body) return "body"; return (a.classList.contains("hqx-rm") ? "rm:" : "") + (a.getAttribute("data-id") || a.getAttribute("data-w") || a.className); };
      /* seventh review of v5.57: the open item's reply form, sent; and Withdraw on a trade request, confirmed (S2.confirm's
         onOk, with the sheet's own Withdraw button and error line) */
      const reply = (id, text) => {
        const form = new El("form"); form.setAttribute("data-inbox-reply", id);
        const ta = new El("textarea"); ta.value = text; form.appendChild(ta);
        const er = new El("p"); er.className = "hqx-err"; er.hidden = true; form.appendChild(er);
        const sub = new El("button"); sub.setAttribute("type", "submit"); form.appendChild(sub);
        (DOC.listeners.submit || []).forEach((f) => f({ target: { closest: (sel) => (sel === "[data-inbox-reply]" ? form : null) }, preventDefault() {} }));
        return { form, ta, er };
      };
      const withdraw = (id) => {
        const b = { getAttribute: (k) => (k === "data-inbox-withdraw" ? id : null), closest: () => null, parentNode: null }, n0 = confirms.length;
        (DOC.listeners.click || []).forEach((f) => f({ target: { closest: (sel) => (sel === "[data-inbox-withdraw]" ? b : null) } }));
        const o = confirms[n0]; if (!o) return null;
        const el = new El("div"); el.innerHTML = '<button data-cf="ok"></button><p data-wd-err="" hidden=""></p>';
        const sh = { el, closed: false, close() { sh.closed = true; } };
        o.onOk(sh);
        return { sh, err: qsa(el, "[data-wd-err]")[0] };
      };
      /* ninth review of v5.57: a message row's menu (a right-click on it), then Edit with new words and Save, or Delete
         confirmed (S2.confirm's onOk, with its own error line) */
      const menu = (id, act, text) => {
        (DOC.listeners.contextmenu || []).forEach((f) => f({ target: { closest: (sel) => (sel === "[data-msg]" ? { dataset: { msg: id } } : null) }, preventDefault() {} }));
        const m = sheets[sheets.length - 1]; if (!m || m.title !== "Message") return null;
        const n0 = confirms.length, k0 = sheets.length;
        (m.el.listeners.click || []).forEach((f) => f({ target: { closest: (sel) => (sel === "button[data-x]" ? { dataset: { x: act } } : null) } }));
        if (act === "edit") {
          const ed = sheets[k0]; if (!ed) return null;
          qsa(ed.el, "#msgEdit")[0].value = text;
          (ed.el.listeners.click || []).forEach((f) => f({ target: { closest: (sel) => (sel === "button[data-x]" ? { dataset: { x: "save" }, disabled: false } : null) } }));
          return { sh: ed, err: qsa(ed.el, ".hqx-err")[0] };
        }
        const o = confirms[n0]; if (!o) return null;
        const el = new El("div"); el.innerHTML = '<button data-cf="ok"></button><p data-del-err="" hidden=""></p>';
        const sh = { el, closed: false, close() { sh.closed = true; } };
        o.onOk(sh);
        return { sh, err: qsa(el, "[data-del-err]")[0] };
      };
      return { S2, N, gate, list, outside, opener, rm, press, sheetRemove, finish, ctrlZ, toasts, grouped, plain, keyed, undos, hides, rows, where, writes, ctl, held, confirms, reply, withdraw, lis, sheets, drawn, menu, hqs };
    };
    const settle = async () => { for (let k = 0; k < 10; k++) await new Promise((res) => setImmediate(res)); };
    {
      const h = load();
      A("...the Inbox is drawn from the data: the two cases, then the alerts, newest first", h.rows().slice(0, 4).join() === "c-c2,c-c1,n-a49,n-a48", h.rows().slice(0, 4).join());
    }
    {
      const h = load();
      h.sheetRemove("c-c1"); await settle();
      const waited = h.gate.length === 1 && h.toasts().length === 0;
      /* the second Remove, on alert 48's row, while the read is out: two rows past c1's, so a landing that moved the focus
         would show (seventh review of v5.57: on a49's row, the row after c1 was the one the focus had moved to) */
      h.press("n-a48"); await settle(); h.finish(); await settle();
      const secondFocus = h.where();
      h.gate.shift().res(null); await settle(); h.finish(); await settle();   /* the floor read lands: no unread alert about c1 */
      const got = { waited, secondFocus, grouped: h.grouped().map((t) => t.words), plain: h.plain().map((t) => t.words), focus: h.where(), keyOnPlain: h.plain().some(h.keyed) };
      h.ctrlZ(); await settle(); got.ctrlZ = h.undos().slice();
      const act = h.plain()[0] && qsa(h.plain()[0], ".toast-act")[0]; if (act) act.click(); await settle(); got.button = h.undos().slice();
      A("fifth review: a removal whose floor read lands after a newer one keeps its own Undo in a toast of its own, naming its item (sixth review); the newer keeps the Undo slot and Ctrl+Z",
        got.waited && got.grouped.join() === "Removed from your Inbox" && got.plain.join() === "Removed from your Inbox: Case c1" && !got.keyOnPlain
        && got.ctrlZ.join() === "alert:a48" && got.button.join() === "alert:a48,case:c1", JSON.stringify(got));
      A("...and its landing leaves the focus where the member moved it (the row after the newer removal, not the row after c1)", got.secondFocus === "n-a47" && got.focus === "n-a47", JSON.stringify(got));
    }
    {
      const h = load();
      h.sheetRemove("c-c1"); await settle();
      h.gate.shift().res(null); await settle(); h.finish(); await settle();
      const got = { toasts: h.toasts().length, grouped: h.grouped().length, keyed: h.grouped().some(h.keyed), words: h.grouped().map((t) => t.words).join(), focus: h.where() };
      h.ctrlZ(); await settle(); got.ctrlZ = h.undos().slice();
      A("...while one alone, landing late, is the latest: the Undo slot, Ctrl+Z, the plain words, and the focus to the next row as at once",
        got.toasts === 1 && got.grouped === 1 && got.keyed && got.words === "Removed from your Inbox" && got.focus === "n-a49" && got.ctrlZ.join() === "case:c1", JSON.stringify(got));
    }
    {
      const h = load();
      h.sheetRemove("c-c1"); await settle();
      DOC.activeElement = DOC.body;   /* the member clicked the page's background */
      h.gate.shift().res(null); await settle(); h.finish(); await settle();
      A("...and a focus that fell to the page moves on to the next row too", h.where() === "n-a49", h.where());
    }
    {
      /* sixth review of v5.57, order (a): the newer removal is undone (Ctrl+Z) before the late one lands */
      const h = load();
      h.sheetRemove("c-c1"); await settle();
      h.press("n-a49"); await settle(); h.finish(); await settle();
      h.ctrlZ(); await settle();
      h.gate.shift().res(null); await settle(); h.finish(); await settle();
      const got = { grouped: h.grouped().map((t) => t.words), keyed: h.grouped().some(h.keyed), plain: h.plain().length };
      h.ctrlZ(); await settle(); got.undos = h.undos().slice();
      A("sixth review: a late removal whose newer one was undone before it landed takes the Undo slot and Ctrl+Z (none is held), so a second Ctrl+Z puts it back",
        got.grouped.join() === "Removed from your Inbox" && got.keyed && got.plain === 0 && got.undos.join() === "alert:a49,case:c1", JSON.stringify(got));
    }
    {
      /* sixth review of v5.57, order (b): an older removal holds the slot; two stale sheets are removed and both reads go out;
         the first lands while the second is out, then the second's read fails */
      const h = load();
      h.press("n-a49"); await settle(); h.finish(); await settle();
      h.sheetRemove("c-c1"); await settle(); h.sheetRemove("c-c2"); await settle();
      h.gate.shift().res(null); await settle(); h.finish(); await settle();   /* c1 lands: newer than a49, which holds the slot */
      const got = { grouped: h.grouped().map((t) => t.words), keyed: h.grouped().some(h.keyed), plain: h.plain().length, rows: h.rows().slice(0, 2).join() };
      h.gate.shift().rej(new Error("offline")); await settle();   /* c2's read fails: nothing removed, said */
      got.err = h.toasts().filter((t) => t.classList.contains("err")).map((t) => t.words);
      got.c2 = h.rows().indexOf("c-c2") >= 0;
      h.ctrlZ(); await settle(); got.undos = h.undos().slice();
      A("sixth review: a late removal newer than the one holding the slot takes it (the older toast gives way), and Ctrl+Z puts back the late one, not the older",
        got.grouped.join() === "Removed from your Inbox" && got.keyed && got.plain === 0 && got.undos.join() === "case:c1"
        && got.err.join() === "It could not be removed. offline" && got.c2, JSON.stringify(got));
    }
    {
      /* sixth review of v5.57: the stale sheet's Remove waits on its read; the member removes the same case from its row (at
         once), then puts it back; the read lands */
      const h = load();
      h.sheetRemove("c-c1"); await settle();
      h.press("c-c1"); await settle(); h.finish(); await settle();
      const gone = h.rows().indexOf("c-c1") < 0;
      h.ctrlZ(); await settle(); h.finish(); await settle();
      const back = h.rows().indexOf("c-c1") >= 0, hides0 = h.hides().length, toasts0 = h.toasts().length;
      h.gate.shift().res(null); await settle(); h.finish(); await settle();
      const got = { gone, back, after: h.rows().indexOf("c-c1") >= 0, hides: h.hides().length - hides0, toasts: h.toasts().length - toasts0, undos: h.undos() };
      A("sixth review: a read still out when the same item is removed at once lands on nothing: an Undo made meanwhile stands, with no second removal and no toast",
        got.gone && got.back && got.after && got.hides === 0 && got.toasts === 0 && got.undos.join() === "case:c1", JSON.stringify(got));
    }
    {
      /* ...and one that fails then says nothing: the member's own removal, made at once, stands */
      const h = load();
      h.sheetRemove("c-c1"); await settle();
      h.press("c-c1"); await settle(); h.finish(); await settle();
      h.gate.shift().rej(new Error("offline")); await settle();
      const got = { errs: h.toasts().filter((t) => t.classList.contains("err")).map((t) => t.words), gone: h.rows().indexOf("c-c1") < 0, hides: h.hides() };
      A("...and a read still out that fails after the same item was removed at once says nothing: that removal stands",
        got.errs.length === 0 && got.gone && got.hides.join() === "case:c1", JSON.stringify(got));
    }
    {
      /* sixth review of v5.57: the member answers the case (the open item's reply form) while the stale sheet's removal waits on
         its read. The reply drops the removal: landing after it, inbox_hide would take the case away through the member's own
         reply, just sent */
      const h = load();
      h.sheetRemove("c-c1"); await settle();
      const form = new El("form"); form.setAttribute("data-inbox-reply", "c-c1");
      const ta = new El("textarea"); ta.value = "my answer"; form.appendChild(ta);
      const er = new El("p"); er.className = "hqx-err"; er.hidden = true; form.appendChild(er);
      const sub = new El("button"); sub.setAttribute("type", "submit"); form.appendChild(sub);
      (DOC.listeners.submit || []).forEach((f) => f({ target: { closest: (sel) => (sel === "[data-inbox-reply]" ? form : null) }, preventDefault() {} }));
      await settle();
      h.gate.shift().res(null); await settle(); h.finish(); await settle();
      const got = { replied: h.writes.filter((w) => w.rpc === "action_messages.insert").map((w) => w.args.row.request_id + ":" + w.args.row.body), hides: h.hides(), stays: h.rows().indexOf("c-c1") >= 0,
        toasts: h.toasts().map((t) => t.words) };
      A("sixth review: a reply sent while a removal waits on its read drops the removal: the case stays, with no removal sent and no Undo offered",
        got.replied.join() === "c1:my answer" && got.hides.length === 0 && got.stays && got.toasts.join() === "Reply sent", JSON.stringify(got));
    }
    {
      /* sixth review of v5.57: the read lands, and a repaint (a new alert's) comes inside the row's fade: keep() puts the focus
         on the list, which the press left nowhere else */
      const h = load();
      h.sheetRemove("c-c1"); await settle();
      h.gate.shift().res(null); await settle();
      h.S2._inbox.paintInbox({});
      const mid = h.where();
      h.finish(); await settle();
      A("sixth review: a repaint inside the leaving row's fade leaves the focus on the list, and the fade's end still moves it to the next row",
        mid === "inbox" && h.where() === "n-a49", mid + " then " + h.where());
    }
    {
      /* a repaint while the read is out: keep() gives the focus to the new opener of the same row, not the one the press saw */
      const h = load();
      h.sheetRemove("c-c1"); await settle();
      h.S2._inbox.paintInbox({});
      const mid = h.where();
      h.gate.shift().res(null); await settle(); h.finish(); await settle();
      A("sixth review: after a repaint while the read was out, the landing still moves the focus from the row's new opener to the next row",
        mid === "c-c1" && h.where() === "n-a49", mid + " then " + h.where());
    }
    {
      /* the member moves the focus out of the list while the read is out */
      const h = load();
      h.sheetRemove("c-c1"); await settle();
      h.outside.focus();
      h.gate.shift().res(null); await settle(); h.finish(); await settle();
      A("sixth review: a focus the member moved out of the list while the read was out stays there", h.where() === "tab" && h.rows().indexOf("c-c1") < 0, h.where());
    }
    {
      /* the stays branch landing after a newer press: an answer newer than the member's own part arrived meanwhile */
      const h = load();
      h.sheetRemove("c-c1"); await settle();
      h.press("n-a49"); await settle(); h.finish(); await settle();
      h.N.cases.filter((x) => x.id === "c1")[0].thread.push({ id: "c1m3", author_id: "S1", body: "a newer answer", created_at: ts(230) });
      h.gate.shift().res(null); await settle(); h.finish(); await settle();
      const got = { plain: h.plain().map((t) => t.words), grouped: h.grouped().map((t) => t.words), keyOnPlain: h.plain().some(h.keyed), c1: h.rows().indexOf("c-c1") >= 0, focus: h.where() };
      A("sixth review: a late removal that stays (something newer arrived) says so in a toast of its own naming the item, and leaves the slot and the focus where they were",
        got.plain.join() === "Something newer arrived, so it stays in your Inbox: Case c1" && got.grouped.join() === "Removed from your Inbox" && !got.keyOnPlain
        && got.c1 && got.focus === "n-a48", JSON.stringify(got));
    }
    /* seventh review of v5.57: a reply or a withdrawal sent while a removal waits on its read holds the removal until the
       act lands (acting, actOn): written, the act drops it; refused, the removal goes on, or says it could not be made */
    const errs = (h) => h.toasts().filter((t) => t.classList.contains("err")).map((t) => t.words);
    const has = (h, id) => h.rows().indexOf(id) >= 0;
    {
      const h = load(); h.ctl["action_messages.insert"] = "fail";
      h.sheetRemove("c-c1"); await settle();
      const r = h.reply("c-c1", "my answer"); await settle();
      h.gate.shift().res(null); await settle(); h.finish(); await settle();
      const got = { hides: h.hides(), c1: has(h, "c-c1"), grouped: h.grouped().map((t) => t.words), formErr: !r.er.hidden && r.er.textContent };
      A("seventh review: a reply refused while a removal waits on its read leaves the removal to go on: the read lands, the case leaves with its Undo, and the form says the reply was not sent",
        got.hides.join() === "case:c1" && !got.c1 && got.grouped.join() === "Removed from your Inbox" && got.formErr === "refused", JSON.stringify(got));
    }
    {
      const h = load(); h.ctl["action_messages.insert"] = "hold";
      h.sheetRemove("c-c1"); await settle();
      h.reply("c-c1", "my answer"); await settle();
      h.gate.shift().res(null); await settle(); h.finish(); await settle();   /* the read lands while the reply is out: it waits */
      const mid = { hides: h.hides().length, c1: has(h, "c-c1"), toasts: h.toasts().length };
      h.held.shift().no(); await settle(); h.finish(); await settle();
      const got = { mid, hides: h.hides(), c1: has(h, "c-c1"), grouped: h.grouped().map((t) => t.words) };
      A("...a read that lands while the reply is out waits for it, and the reply refused, the removal goes on",
        mid.hides === 0 && mid.c1 && mid.toasts === 0 && got.hides.join() === "case:c1" && !got.c1 && got.grouped.join() === "Removed from your Inbox", JSON.stringify(got));
    }
    {
      const h = load(); h.ctl["action_messages.insert"] = "hold";
      h.sheetRemove("c-c1"); await settle();
      h.reply("c-c1", "my answer"); await settle();
      h.gate.shift().res(null); await settle(); h.finish(); await settle();
      h.held.shift().ok(); await settle(); h.finish(); await settle();
      const got = { hides: h.hides(), c1: has(h, "c-c1"), toasts: h.toasts().map((t) => t.words) };
      A("...and the reply written, the waiting removal is dropped: the case stays, with no removal sent and no Undo offered",
        got.hides.length === 0 && got.c1 && got.toasts.join() === "Reply sent", JSON.stringify(got));
    }
    {
      const h = load(); h.ctl["action_messages.insert"] = "hold";
      h.sheetRemove("c-c1"); await settle();
      h.reply("c-c1", "my answer"); await settle();
      h.gate.shift().rej(new Error("offline")); await settle();   /* the read fails while the reply is out */
      const mid = h.toasts().length;
      h.held.shift().no(); await settle();
      const got = { mid, errs: errs(h), hides: h.hides().length, c1: has(h, "c-c1") };
      A("...a read that fails while the reply is out says so once the reply is refused, and removes nothing",
        mid === 0 && got.errs.join() === "It could not be removed. offline" && got.hides === 0 && got.c1, JSON.stringify(got));
    }
    {
      const h = load(); h.ctl["action_messages.insert"] = "hold";
      h.sheetRemove("c-c1"); await settle();
      h.reply("c-c1", "my answer"); await settle();
      h.gate.shift().rej(new Error("offline")); await settle();
      h.held.shift().ok(); await settle();
      const got = { toasts: h.toasts().map((t) => t.words), hides: h.hides().length };
      A("...and says nothing once the reply is written (the member answered it)", got.toasts.join() === "Reply sent" && got.hides === 0, JSON.stringify(got));
    }
    {
      /* a Remove pressed again while the reply is out reads again under its own number and wins over the reply: its read,
         landing first, removes at once with the reply still out */
      const h = load(); h.ctl["action_messages.insert"] = "hold";
      h.sheetRemove("c-c1"); await settle();
      h.reply("c-c1", "my answer"); await settle();
      h.sheetRemove("c-c1"); await settle();
      const reads = h.gate.length;
      const g2 = h.gate.splice(1, 1)[0]; if (g2) g2.res(null);   /* the second press's read lands first (none sent fails below) */
      await settle(); h.finish(); await settle();
      const mid = { hides: h.hides().length, c1: has(h, "c-c1") };
      h.held.shift().ok(); await settle();
      h.gate.shift().res(null); await settle(); h.finish(); await settle();   /* the first press's read: its number is gone */
      const got = { reads, mid, hides: h.hides(), c1: has(h, "c-c1"), grouped: h.grouped().map((t) => t.words) };
      A("...a Remove pressed again while the reply is out reads again and wins over the reply: its read removes at once, the reply still out, and only once",
        reads === 2 && mid.hides === 1 && !mid.c1 && got.hides.join() === "case:c1" && !got.c1 && got.grouped.join() === "Removed from your Inbox", JSON.stringify(got));
    }
    {
      /* two acts out (a reply, then Withdraw from the same sheet): the removal waits for the last of them */
      const h = load(); h.ctl["action_messages.insert"] = "hold"; h.ctl.withdraw_trade_request = "hold";
      h.sheetRemove("c-c1"); await settle();
      h.reply("c-c1", "my answer"); await settle(); h.withdraw("c-c1"); await settle();
      h.gate.shift().res(null); await settle(); h.finish(); await settle();
      h.held.shift().no(); await settle(); h.finish(); await settle();   /* the reply refused: the withdrawal is still out */
      const mid = { hides: h.hides().length, c1: has(h, "c-c1") };
      h.held.shift().ok(); await settle(); h.finish(); await settle();
      const got = { mid, hides: h.hides().length, c1: has(h, "c-c1"), toasts: h.toasts().map((t) => t.words) };
      A("...with a reply and a withdrawal out, the removal waits for the last of them, and the withdrawal written drops it",
        mid.hides === 0 && mid.c1 && got.hides === 0 && got.c1 && got.toasts.join() === "Trade request withdrawn", JSON.stringify(got));
    }
    {
      const h = load();
      h.sheetRemove("c-c1"); await settle();
      const w = h.withdraw("c-c1"); await settle();
      h.gate.shift().res(null); await settle(); h.finish(); await settle();
      const got = { sent: h.writes.filter((x) => x.rpc === "withdraw_trade_request").map((x) => x.args.p_request), closed: !!(w && w.sh.closed), hides: h.hides(), c1: has(h, "c-c1"), toasts: h.toasts().map((t) => t.words) };
      A("seventh review: a withdrawal written while a removal waits on its read drops the removal: the request stays, with no removal sent, and the only word is the withdrawal's",
        got.sent.join() === "c1" && got.closed && got.hides.length === 0 && got.c1 && got.toasts.join() === "Trade request withdrawn", JSON.stringify(got));
    }
    {
      const h = load(); h.ctl.withdraw_trade_request = "hold";
      h.sheetRemove("c-c1"); await settle();
      h.withdraw("c-c1"); await settle();
      h.gate.shift().res(null); await settle(); h.finish(); await settle();
      const mid = h.hides().length;
      h.held.shift().ok(); await settle(); h.finish(); await settle();
      const got = { mid, hides: h.hides(), c1: has(h, "c-c1"), toasts: h.toasts().map((t) => t.words) };
      A("...a read that lands while the withdrawal is out waits for it, and the withdrawal written drops the removal",
        mid === 0 && got.hides.length === 0 && got.c1 && got.toasts.join() === "Trade request withdrawn", JSON.stringify(got));
    }
    {
      const h = load(); h.ctl.withdraw_trade_request = "fail";
      h.sheetRemove("c-c1"); await settle();
      const w = h.withdraw("c-c1"); await settle();
      h.gate.shift().res(null); await settle(); h.finish(); await settle();
      const got = { said: w && !w.err.hidden && w.err.textContent, open: !!(w && !w.sh.closed), hides: h.hides(), c1: has(h, "c-c1"), grouped: h.grouped().map((t) => t.words) };
      A("...and a withdrawal refused leaves the removal to go on, its confirm saying why",
        got.said === "refused" && got.open && got.hides.join() === "case:c1" && !got.c1 && got.grouped.join() === "Removed from your Inbox", JSON.stringify(got));
    }
    /* seventh review of v5.57: another member (B) signs in on this browser (another tab) while this member's removal is still
       undoable, waiting on its read, or being written; B's Inbox (none here) is drawn */
    const handOver = async (h) => {
      h.S2.session.profileId = "B"; h.N.list = []; h.N.cases = []; h.N.dms = []; h.N.marks = { "case": {}, dm: {} }; h.N.unreadTotal = 0;
      (h.lis.notifs || []).forEach((f) => f(null));   /* eighth review of v5.57: the clear's own notifs event (js/live.js notifsFor) */
      h.S2._inbox.paintInbox({}); await settle();
    };
    {
      const h = load();
      h.press("n-a49"); await settle(); h.finish(); await settle();
      await handOver(h);
      h.ctrlZ(); await settle(); h.finish(); await settle();
      const got = { undos: h.undos(), rows: h.rows(), errs: errs(h) };
      A("seventh review: an Undo after another member signed in puts nothing back and sends nothing, and says why (it drew the last member's alert in the new member's Inbox)",
        got.undos.length === 0 && got.rows.length === 0 && got.errs.join() === "Another member is signed in now, so it was not put back.", JSON.stringify(got));
    }
    {
      const h = load();
      h.press("n-a49"); await settle(); h.finish(); await settle();
      h.ctl.inbox_hide = "hold"; h.ctrlZ(); await settle();
      await handOver(h);
      h.held.shift().no(); await settle();
      const got = { undos: h.undos(), errs: errs(h) };
      A("...an Undo sent before and refused after says nothing to them", got.undos.join() === "alert:a49" && got.errs.length === 0, JSON.stringify(got));
    }
    {
      const h = load(); h.ctl.inbox_hide = "hold";
      h.press("n-a49"); await settle(); h.finish(); await settle();
      const offered = h.grouped().length;
      await handOver(h);
      h.held.shift().no(); await settle(); h.finish(); await settle();
      const got = { offered, left: h.grouped().length, rows: h.rows(), errs: errs(h) };
      A("...a removal refused after it closes its Undo and puts nothing back in their Inbox, saying nothing to them",
        got.offered === 1 && got.left === 0 && got.rows.length === 0 && got.errs.length === 0, JSON.stringify(got));
    }
    {
      const h = load();
      h.sheetRemove("c-c1"); await settle();
      await handOver(h);
      h.gate.shift().rej(new Error("You signed out.")); await settle();
      const got = { toasts: h.toasts().map((t) => t.words), hides: h.hides().length };
      A("...a removal's read that fails after it says nothing to them (it said the removal failed over their Inbox)", got.toasts.length === 0 && got.hides === 0, JSON.stringify(got));
    }
    {
      const h = load(); h.N.list[0].read = false; h.N.unreadTotal = 1; h.S2._inbox.paintInbox({});
      h.ctl.inbox_read = "hold";
      h.S2._inbox.openMsg({}, "n-a49"); await settle();
      const sent = h.writes.filter((w) => w.rpc === "inbox_read").length;
      await handOver(h);
      h.held.shift().no(); await settle();
      const got = { sent, total: h.N.unreadTotal, errs: errs(h) };
      A("...a read of an alert refused after it puts nothing back and says nothing to them (it raised their unread count by the last member's)",
        got.sent === 1 && got.total === 0 && got.errs.length === 0, JSON.stringify(got));
    }
    {
      const h = load(); h.N.list[0].read = false; h.N.unreadTotal = 1; h.S2._inbox.paintInbox({});
      h.ctl.inbox_read_all = "hold";
      h.S2._inbox.readAll({}); await settle();
      const sent = h.writes.filter((w) => w.rpc === "inbox_read_all").length;
      await handOver(h);
      h.held.shift().no(); await settle();
      const got = { sent, total: h.N.unreadTotal, errs: errs(h) };
      A("...and so does a Mark all read refused after it", got.sent === 1 && got.total === 0 && got.errs.length === 0, JSON.stringify(got));
    }
    /* eighth review of v5.57: each Inbox write names the member who pressed, and the write door sends it only as them. A write
       queued behind another on the same item is built when that one lands, by when another member may have signed in */
    const line = (w) => w.rpc + (w.rpc === "inbox_hide" ? (w.args.p_hide === false ? ":undo" : ":hide") : "") + ":" + w.as + ":" + w.by + (w.refused ? ":refused" : "");
    {
      const h = load(); [0, 1, 2].forEach((k) => { h.N.list[k].read = false; }); h.N.unreadTotal = 3; h.S2._inbox.paintInbox({});
      h.S2._inbox.openMsg({}, "n-a49"); await settle();
      h.press("n-a48"); await settle(); h.finish(); await settle();
      h.ctrlZ(); await settle(); h.finish(); await settle();
      h.S2._inbox.readAll({}); await settle();
      const got = h.writes.map(line);
      A("eighth review: each Inbox write names the member who pressed: a read, a removal, its Undo and Mark all read",
        JSON.stringify(got) === JSON.stringify(["inbox_read:ME:ME", "inbox_hide:hide:ME:ME", "inbox_hide:undo:ME:ME", "inbox_read_all:ME:ME"]), JSON.stringify(got));
    }
    {
      const h = load(); h.ctl.inbox_hide = "hold";
      h.press("n-a49"); await settle(); h.finish(); await settle();
      h.ctrlZ(); await settle(); h.finish(); await settle();   /* the Undo waits behind its removal, still out */
      const queued = h.writes.length;
      await handOver(h);
      h.held.shift().ok(); await settle(); h.finish(); await settle();
      const got = { queued, writes: h.writes.map(line), held: h.held.length, errs: errs(h), rows: h.rows() };
      A("eighth review: an Undo queued behind its removal and built after another member signed in names the member who pressed and is refused: nothing is put back for the new member, and nothing is said to them",
        got.queued === 1 && JSON.stringify(got.writes) === JSON.stringify(["inbox_hide:hide:ME:ME", "inbox_hide:undo:ME:B:refused"]) && got.held === 0 && got.errs.length === 0 && got.rows.length === 0,
        JSON.stringify(got));
    }
    {
      const h = load(); h.N.list[0].read = false; h.N.unreadTotal = 1; h.S2._inbox.paintInbox({});
      h.ctl.inbox_read = "hold";
      h.S2._inbox.openMsg({}, "n-a49"); await settle();
      h.press("n-a49"); await settle(); h.finish(); await settle();   /* the removal waits behind the read, still out */
      const queued = h.writes.length;
      await handOver(h);
      h.held.shift().ok(); await settle(); h.finish(); await settle();
      const got = { queued, writes: h.writes.map(line), errs: errs(h), rows: h.rows() };
      A("...and so is a removal queued behind its read (it went out as the new member, against their own alert or conversation of the same name)",
        got.queued === 1 && JSON.stringify(got.writes) === JSON.stringify(["inbox_read:ME:ME", "inbox_hide:hide:ME:B:refused"]) && got.errs.length === 0 && got.rows.length === 0, JSON.stringify(got));
    }
    {
      /* eighth review of v5.57: a change of member ends the last member's waits (inbox.js's notifs listener) */
      const h = load();
      h.sheetRemove("c-c1"); await settle();   /* this member's removal waits on its read */
      const asked0 = h.gate.length;
      await handOver(h);
      /* the new member's Inbox holds an item of the same name, whose removal reads first too */
      h.N.cases = [{ id: "c1", profile_id: "B", type: "complaint", status: "open", response: null, created_at: ts(0), decided_at: null, decided_by: null, route: "office", subject: "Case c1",
        thread: [{ id: "b1", author_id: "S1", body: "staff answer", created_at: ts(200) }, { id: "b2", author_id: "B", body: "their reply", created_at: ts(220) }] }];
      h.N.marks["case"].c1 = { read: { ts: ts(200), us: h.S2.us(ts(200)) } }; h.S2._inbox.paintInbox({});
      h.sheetRemove("c-c1"); await settle();
      const asked1 = h.gate.length;
      h.gate[0].res(null); await settle(); h.finish(); await settle();   /* the last member's read lands: it removes nothing */
      const mid = h.hides().length;
      const g1 = h.gate[1]; if (g1) g1.res(null); await settle(); h.finish(); await settle();   /* none when the new member's press was dropped */
      const got = { asked0, asked1, mid, hides: h.writes.filter((w) => w.rpc === "inbox_hide").map(line) };
      A("eighth review: a change of member ends the last member's waits: the new member's Remove of an item of the same name reads for itself and removes it, and the last member's late read removes nothing",
        got.asked0 === 1 && got.asked1 === 2 && got.mid === 0 && JSON.stringify(got.hides) === JSON.stringify(["inbox_hide:hide:B:B"]), JSON.stringify(got));
    }
    {
      const h = load();
      h.press("n-a49"); await settle(); h.finish(); await settle();
      h.S2.session.profileId = null; h.N.list = null; h.N.cases = null; h.N.dms = null; h.N.marks = null; h.N.unreadTotal = null;
      (h.lis.notifs || []).forEach((f) => f(null)); await settle();
      h.ctrlZ(); await settle(); h.finish(); await settle();
      const got = { undos: h.undos(), errs: errs(h) };
      A("eighth review: an Undo after a sign-out puts nothing back, sends nothing, and says the member is signed out (it said another member had signed in)",
        got.undos.length === 0 && JSON.stringify(got.errs) === JSON.stringify(["You are signed out now, so it was not put back."]), JSON.stringify(got));
    }
    /* ninth review of v5.57: another member (B) signs in and their Inbox is drawn at once (js/live.js notifsFor), while their
       page waits on the league read: the page is still drawn for this member (drawn.v). Their own thread's reply, message,
       Withdraw, edit and deletion name them and go out; a row of the page still drawn for this member names this one */
    const theirInbox = (h) => {
      h.N.cases = [{ id: "c9", profile_id: "B", type: "trade_request", status: "open", response: null, created_at: ts(0), decided_at: null, decided_by: null, route: "office", subject: "Case c9",
        thread: [{ id: "b9s", author_id: "S1", body: "staff answer", created_at: ts(300) }, { id: "b9m", author_id: "B", body: "their reply", created_at: ts(320) }] }];
      h.N.dms = [{ id: "d1", sender_id: "X", recipient_id: "B", body: "hello", created_at: ts(310), read_at: null, deleted_at: null, edited_at: null }];
      h.N.marks = { "case": { c9: { read: { ts: ts(300), us: h.S2.us(ts(300)) } } }, dm: {} };
      h.S2._inbox.paintInbox({});
    };
    {
      const h = load();
      h.S2.msgAttrs("action", { id: "pm", body: "on the page" }, { edit: true, del: true });   /* a row of this member's page (Team HQ) */
      await handOver(h); theirInbox(h);
      h.S2._inbox.openMsg({}, "c-c9"); await settle();   /* their thread, drawn for them: its rows name them */
      const r1 = h.reply("c-c9", "to the office"); await settle();
      const r2 = h.reply("d-X", "to X"); await settle();
      const w = h.withdraw("c-c9"); await settle();
      const e1 = h.menu("b9m", "edit", "their reply, edited"); await settle();
      const e2 = h.menu("b9m", "del"); await settle();
      const e3 = h.menu("pm", "edit", "from the page"); await settle();
      const e4 = h.menu("pm", "del"); await settle();
      const got = { writes: h.writes.filter((x) => x.rpc !== "inbox_read").map(line), quiet: [r1.er.hidden === true, r2.er.hidden === true, !!w && !w.err.textContent, !!e1 && !e1.err.textContent, !!e2 && !e2.err.textContent],
        stale: [e3 && e3.err.textContent, e4 && e4.err.textContent], toasts: h.toasts().map((t) => t.words) };
      A("ninth review: before their page is drawn, the new member's own reply, message, Withdraw, edit and deletion in their own thread name them and go out (each was refused, saying another member had signed in); an edit or a deletion on a row of the page still drawn for the last member is refused",
        JSON.stringify(got.writes) === JSON.stringify(["action_messages.insert:B:B", "direct_messages.insert:B:B", "withdraw_trade_request:B:B", "edit_message:B:B", "delete_message:B:B", "edit_message:ME:B:refused", "delete_message:ME:B:refused"])
        && got.quiet.every(Boolean) && got.stale.every((x) => x === "Another member signed in on this browser. Reload the page to go on."), JSON.stringify(got));
      /* tenth review of v5.57: each of the new member's own writes said so and closed its sheet; and a row of the page redrawn
         in place before the page is drawn for them (Team HQ's loadOffice, the Staff Desk's quiet repaint, from reads made under
         the last member's role) is still the last member's (S2.drawnFor): its deletion names them and is refused */
      h.S2.msgAttrs("action", { id: "pm2", body: "redrawn on the page" }, { edit: true, del: true });
      const e5 = h.menu("pm2", "del"); await settle();
      const got10 = { toasts: got.toasts, closed: [w && w.sh.closed, e1 && e1.sh.closed, e2 && e2.sh.closed], last: h.writes.filter((x) => x.rpc !== "inbox_read").map(line).slice(-1)[0], err: e5 && e5.err.textContent };
      A("tenth review: the new member's reply, message, Withdraw, edit and deletion each say so and close their sheets, and a row of the page redrawn before the page is drawn for them names the last member (its deletion is refused)",
        JSON.stringify(got10.toasts) === JSON.stringify(["Reply sent", "Message sent", "Trade request withdrawn", "Message edited", "Message deleted"]) && got10.closed.every((x) => x === true)
        && got10.last === "delete_message:ME:B:refused" && got10.err === "Another member signed in on this browser. Reload the page to go on.", JSON.stringify(got10));
      /* eleventh review of v5.57: each window names the member it is drawn for (who: js/core.js layerWho): their thread, its
         Withdraw and its rows' menus, edits and deletions name them; a row of the page still drawn for this member names this one */
      const wins = { thread: h.hqs.length ? h.hqs[h.hqs.length - 1].who : "none", sheets: h.sheets.map((x) => x.title + ":" + x.who), confirms: h.confirms.map((o) => o.title + ":" + o.who) };
      A("eleventh review: before their page is drawn, the new member's thread, its Withdraw and its rows' menu, edit and delete windows name them; the windows of a row of the page still drawn for the last member name the last member",
        JSON.stringify(wins) === JSON.stringify({ thread: "B", sheets: ["Message:B", "Edit your message:B", "Message:B", "Message:ME", "Edit your message:ME", "Message:ME", "Message:ME"],
          confirms: ["Withdraw your trade request?:B", "Delete this message?:B", "Delete this message?:ME", "Delete this message?:ME"] }), JSON.stringify(wins));
    }
    {
      /* tenth review of v5.57: a page's row drawn before any page is drawn for a member (S2.drawnFor names no one yet) names the
         member signed in: its edit goes out as them, says so and closes */
      const h = load(); h.drawn.v = null;
      h.S2.msgAttrs("action", { id: "pm0", body: "early" }, { edit: true, del: true });
      const e = h.menu("pm0", "edit", "early, edited"); await settle();
      const got = { writes: h.writes.filter((x) => x.rpc !== "inbox_read").map(line), toasts: h.toasts().map((t) => t.words), closed: !!e && e.sh.closed };
      A("...and a page's row drawn before any page is drawn for a member names the member signed in (its edit goes out, says so and closes)",
        JSON.stringify(got.writes) === JSON.stringify(["edit_message:ME:ME"]) && got.toasts.join() === "Message edited" && got.closed === true, JSON.stringify(got));
      const w0 = h.sheets.map((x) => x.title + ":" + x.who).join();
      A("...and its windows name the member signed in (eleventh review of v5.57)", w0 === "Message:ME,Edit your message:ME", w0);
    }
    {
      /* eleventh review of v5.57: an alert's window names the member the Inbox is drawn for: this member's, then, once another
         member signed in (their page not drawn yet), theirs */
      const h = load(); const a49 = h.N.list.filter((n) => n.id === "a49");
      h.S2._inbox.openMsg({}, "n-a49"); await settle(); const mine = h.hqs.length ? h.hqs[h.hqs.length - 1].who : "none";
      await handOver(h); h.N.list = a49; h.S2._inbox.paintInbox({}); await settle();
      h.S2._inbox.openMsg({}, "n-a49"); await settle(); const theirs = h.hqs.length ? h.hqs[h.hqs.length - 1].who : "none";
      A("eleventh review: an alert's window names the member the Inbox is drawn for, also before a new member's page is drawn (the page still drawn for the last member)",
        mine === "ME" && theirs === "B" && h.drawn.v === "ME" && h.hqs.length === 2, JSON.stringify({ mine, theirs, drawn: h.drawn.v, n: h.hqs.length }));
    }
    {
      /* ninth review of v5.57: this member's reply, Withdraw, edit and deletion, sent before another member signed in and
         landing after, say nothing to them (it told them "Reply sent", "Message deleted") */
      const h = load(); ["action_messages.insert", "withdraw_trade_request", "edit_message", "delete_message"].forEach((k) => { h.ctl[k] = "hold"; });
      h.S2._inbox.openMsg({}, "c-c1"); await settle();   /* draws this member's own reply's row (c1m2) */
      const r = h.reply("c-c1", "my answer"); await settle();
      h.withdraw("c-c1"); await settle();
      h.menu("c1m2", "edit", "my reply, edited"); await settle();
      h.menu("c1m2", "del"); await settle();
      const sent = h.writes.filter((x) => x.rpc !== "inbox_read").map(line), out = h.held.length;
      await handOver(h);
      h.held.splice(0).forEach((x) => x.ok()); await settle(); h.finish(); await settle();
      const got = { sent, out, toasts: h.toasts().map((t) => t.words), form: r.er.hidden };
      A("ninth review: a reply, a Withdraw, an edit and a deletion sent before another member signed in and landing after say nothing to them",
        JSON.stringify(got.sent) === JSON.stringify(["action_messages.insert:ME:ME", "withdraw_trade_request:ME:ME", "edit_message:ME:ME", "delete_message:ME:ME"]) && got.out === 4
        && got.toasts.length === 0 && got.form === true, JSON.stringify(got));
    }
    {
      const h = load(); ["action_messages.insert", "withdraw_trade_request"].forEach((k) => { h.ctl[k] = "hold"; });
      const r = h.reply("c-c1", "my answer"); await settle();
      const w = h.withdraw("c-c1"); await settle();
      await handOver(h);
      h.held.splice(0).forEach((x) => x.no()); await settle(); h.finish(); await settle();
      const got = { toasts: h.toasts().map((t) => t.words), form: r.er.hidden, wd: !!w && w.err.textContent };
      A("...and a reply or a Withdraw refused after says nothing either (their forms were the last member's, in sheets closed at the change)",
        got.toasts.length === 0 && got.form === true && !got.wd, JSON.stringify(got));
    }
    {
      /* ninth review of v5.57: a read queued behind another read of the same conversation (a message arrived while the first
         was out, and the member opened it again), and a Mark all read queued behind another, each built after another member
         signed in, name the member who pressed and are refused. (A removal's Undo puts an alert back read, so nothing reads
         behind it) */
      const h = load();
      h.N.dms = [{ id: "dm1", sender_id: "X", recipient_id: "ME", body: "hi", created_at: ts(150), read_at: null, deleted_at: null, edited_at: null }]; h.S2._inbox.paintInbox({});
      h.ctl.inbox_read = "hold";
      h.S2._inbox.openMsg({}, "d-X"); await settle();
      h.N.dms.unshift({ id: "dm2", sender_id: "X", recipient_id: "ME", body: "again", created_at: ts(160), read_at: null, deleted_at: null, edited_at: null }); h.S2._inbox.paintInbox({});
      h.S2._inbox.openMsg({}, "d-X"); await settle();   /* the second read waits behind the first, still out */
      const queued = h.writes.length;
      await handOver(h);
      h.held.shift().ok(); await settle();
      const got = { queued, writes: h.writes.map(line), errs: errs(h) };
      A("ninth review: a read queued behind another read of the same conversation, built after another member signed in, names the member who opened it and is refused, saying nothing to them",
        got.queued === 1 && JSON.stringify(got.writes) === JSON.stringify(["inbox_read:ME:ME", "inbox_read:ME:B:refused"]) && got.errs.length === 0, JSON.stringify(got));
    }
    {
      const h = load(); h.N.list[0].read = false; h.N.unreadTotal = 1; h.S2._inbox.paintInbox({});
      h.ctl.inbox_read_all = "hold";
      h.S2._inbox.readAll({}); await settle();
      /* a new alert lands while that one is out, and Mark all read is pressed again: it waits behind the first */
      const t50 = ts(150); h.N.list.unshift({ id: "a50", ts: t50, us: h.S2.us(t50), at: Math.floor(h.S2.us(t50) / 1000), type: "request", title: "Alert 50", body: "", read: false, param: null, route: "#/x" });
      h.N.unreadTotal = 1; h.S2._inbox.paintInbox({});
      h.S2._inbox.readAll({}); await settle();
      const queued = h.writes.length;
      await handOver(h);
      h.held.shift().ok(); await settle();
      const got = { queued, writes: h.writes.map(line), errs: errs(h) };
      A("...and so is a Mark all read queued behind another",
        got.queued === 1 && JSON.stringify(got.writes) === JSON.stringify(["inbox_read_all:ME:ME", "inbox_read_all:ME:B:refused"]) && got.errs.length === 0, JSON.stringify(got));
    }
    {
      /* seventh review of v5.57: a toast replaced through its group gives up the Undo slot only on its own next tick (100 ms),
         and only if it still holds it; a real wait lets that tick run before the late removal lands */
      const h = load();
      h.sheetRemove("c-c1"); await settle();
      h.press("n-a49"); await settle(); h.finish(); await settle();
      h.press("n-a48"); await settle(); h.finish(); await settle();   /* a48's toast takes the group from a49's */
      await new Promise((r) => setTimeout(r, 250));
      h.gate.shift().res(null); await settle(); h.finish(); await settle();
      const got = { plain: h.plain().map((t) => t.words), grouped: h.grouped().length, keyOnPlain: h.plain().some(h.keyed) };
      h.ctrlZ(); await settle(); got.ctrlZ = h.undos().slice();
      A("sixth review, run (seventh review): a toast replaced through its group gives up the slot only if it still holds it, so a late removal landing after its tick leaves the slot and Ctrl+Z with the newest",
        got.plain.join() === "Removed from your Inbox: Case c1" && got.grouped === 1 && !got.keyOnPlain && got.ctrlZ.join() === "alert:a48", JSON.stringify(got));
    }
  }

  console.log("\n6. The grant audit");
  const audit = R("tools/sql/grant-audit.sql");
  A("check 4b lists the three doors, so a lost grant is found", /-- 4b\)[\s\S]*?'inbox_hide'[\s\S]*?'inbox_read'[\s\S]*?'inbox_read_all'/.test(audit));
  /* v5.57 (sixth review of v5.57): the door's own test, after every migration, so a new foreign key to profiles is found the
     day it is added and not the day a deletion is refused. v5.57 (seventh review of v5.57): it searched the whole door, so a
     name quoted outside the three lists the door's own test reads passed here while the door refused it. It reads those
     lists alone now, and its code is pinned whole, as tools/grant-audit-column-grants-v549.test.cjs pins checks 8 and 11b,
     so a clause dropped, added or changed is found */
  {
    const sqlCode = (t) => t.replace(/'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === "'" ? m : " "));
    const section = (t, mark) => { const i = t.indexOf(mark); if (i < 0) return ""; const re = /\n-- \d+[a-z]?\) /g; re.lastIndex = i + 1; const m = re.exec(t); return t.slice(i, m ? m.index + 1 : t.length); };
    const LISTS = [
      "               coalesce((select substring(p.prosrc from 'v_erase constant text\\[\\] := array\\[(.*?)\\]')",
      "                             || substring(p.prosrc from 'v_unlink constant text\\[\\] := array\\[(.*?)\\]')",
      "                             || substring(p.prosrc from 'v_history constant text\\[\\] := array\\[(.*?)\\]')",
      "                         from pg_proc p where p.oid = to_regprocedure('public.office_delete_member(uuid,text,text)')), '')) = 0",
    ].join("\n");
    const C14_CODE = [
      "select 'member-link-unsorted', format('%s.%s', cl.relname, a.attname), '', false",
      "from pg_constraint kc join pg_class cl on cl.oid = kc.conrelid",
      "  join pg_namespace ns on ns.oid = cl.relnamespace and ns.nspname = 'public'",
      "  join pg_attribute a on a.attrelid = kc.conrelid and a.attnum = any (kc.conkey)",
      "where kc.contype = 'f' and kc.confrelid = 'public.profiles'::regclass and kc.conrelid <> 'public.profiles'::regclass",
      "  and position('''' || format('%s.%s', cl.relname, a.attname) || '''' in",
      LISTS,
      "union all",
    ].join("\n");
    const pinned = (t) => sqlCode(section(t, "-- 14)")).trim() === C14_CODE;
    const missing = (t) => C14_CODE.split("\n").find((l) => !sqlCode(section(t, "-- 14)")).includes(l)) || "the lines are there, but one was added, moved or split";
    const c14 = section(audit, "-- 14)");
    const prose = (t) => t.split("\n").filter((l) => /^\s*--/.test(l)).map((l) => l.replace(/^\s*--\s*/, "")).join(" ");
    A("check 14 reports a column that points at a member and is in none of the member-delete door's three lists, the ones its own test reads (its code, exactly; a missing door or a renamed list reports every column)",
      pinned(audit), missing(audit));
    A("...it sits after check 13's post log check and before 4, and its comment says why it reads the lists alone and that it was run on production, with no dashes",
      audit.indexOf("'post-log-readable'") > 0 && audit.indexOf("'post-log-readable'") < audit.indexOf("-- 14)") && audit.indexOf("-- 14)") < audit.indexOf("-- 4) client RPCs")
      && prose(c14).includes("(v5.57, seventh review) it searches only the door's three lists (v_erase, v_unlink and v_history), the ones the door's own test reads. It searched the whole door, so a name quoted anywhere else in it")
      && prose(c14).includes("A list renamed or reshaped finds nothing, so every column is reported. Run alone on production on 2026-12-14: zero rows")
      && !DASHES.test(prose(c14)) && !/ - /.test(prose(c14)));
    /* the lists, read here with check 14's own patterns (Postgres's . matches a line end, JavaScript's does not) */
    const pats = (sqlCode(c14).match(/substring\(p\.prosrc from '[^']*'\)/g) || []).map((x) => x.slice("substring(p.prosrc from '".length, -2));
    const fn36 = door36.slice(door36.indexOf("create or replace function public.office_delete_member("), door36.indexOf("create or replace function public.office_restore_member("));
    const L36 = pats.map((x) => { const m = fn36.match(new RegExp(x.split("(.*?)").join("([\\s\\S]*?)"))); return m ? m[1] : null; });
    A("...the door's record declares the three lists as check 14 reads them, its own test reads those three and no other, and a name it quotes only outside them (v_plain's season_registration_removals.profile_id) is in none",
      pats.length === 3 && L36.every((x) => x && x.length > 20) && L36[1] === "'guild_members.profile_id'"
      && L36[0].startsWith("'availability.profile_id', ") && L36[2].includes("'action_requests.assigned_to'")
      && fn36.length > 5000 && count(fn36, "if not (r.fk = any (v_erase || v_unlink || v_history)) then") === 1 && count(fn36, " constant text[] := array[") === 4
      && fn36.includes("'season_registration_removals.profile_id'") && !L36.join("").includes("'season_registration_removals.profile_id'"), JSON.stringify(L36.map((x) => x && x.length)));
    const inSection = (from, to) => (t) => { const s = section(t, "-- 14)"); return t.split(s).join(s.split(from).length === 2 ? s.split(from).join(to) : s); };
    const MUT14 = [
      ["the whole door searched again (the sixth review's check)", inSection(LISTS, "               coalesce((select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.office_delete_member(uuid,text,text)')), '')) = 0")],
      ["v_history no longer read", inSection("\n                             || substring(p.prosrc from 'v_history constant text\\[\\] := array\\[(.*?)\\]')", "")],
      ["v_plain read in place of v_unlink", inSection("'v_unlink constant", "'v_plain constant")],
      ["a column let through", inSection("kc.conrelid <> 'public.profiles'::regclass\n", "kc.conrelid <> 'public.profiles'::regclass\n  and a.attname <> 'decided_by'\n")],
      ["`and false` added", inSection("kc.contype = 'f'", "kc.contype = 'f' and false")],
      ["another schema's tables", inSection("ns.nspname = 'public'", "ns.nspname = 'auth'")],
      ["the test turned around", inSection("'')) = 0", "'')) > 0")],
      ["another signature of the door", inSection("office_delete_member(uuid,text,text)", "office_delete_member(uuid,text)")],
      ["the position clause commented out", inSection("\n  and position(", "\n--  and position(")],
      ["union in place of union all", inSection("= 0\nunion all", "= 0\nunion")],
    ];
    const caught = MUT14.filter(([, f]) => { const t = f(audit); return t !== audit && !pinned(t); }).length;
    A("the real file passes the pin and every one of " + MUT14.length + " edits fails it (mutation check)", pinned(audit) && caught === MUT14.length,
      MUT14.filter(([, f]) => { const t = f(audit); return t === audit || pinned(t); }).map(([k]) => k).join("; "));
  }

  console.log("\n7. Rule 1.3, as the book renders it");
  const bctx = { CG: { ROUTES: {}, AFTER: {} } }; vm.createContext(bctx);
  vm.runInContext(R("src/live/part3_content.js"), bctx);
  const pub2 = R("src/live/part5b_public2.js");
  const rff = (pub2.match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/) || [])[0];
  A("the live renderer is found once", !!rff && count(pub2, "CG.rulebookForFormat = function(rb, fmt){") === 1);
  vm.runInContext(rff || "", bctx);
  const sec = (fmt, id) => { const b = bctx.CG.rulebookForFormat(bctx.CG.CONTENT.rulebook, fmt); for (const c of b.chapters) for (const s of c.sections) if (s.id === id) return (s.paragraphs || []).join(" "); return ""; };
  const NEW13 = "A member may remove an alert, a conversation or a filing (Rule 1.4) from their own Inbox on the league\u2019s website. Removal changes only that member\u2019s view: nothing is deleted, the other members of a conversation and the league office see it as before, and what was removed is marked as read. A removed conversation or filing returns to the Inbox when anything new about it arrives, and a returned conversation shows only the messages sent after its removal. What a member has read in the Inbox, by opening an item or by marking all items read, is kept by the league and is shown as read on every device.";
  A("basic and full: a member may remove an item from their own Inbox; what they read is kept on every device", sec("basic", "1.3").includes(NEW13) && sec("full", "1.3").includes(NEW13));
  A("...after the rule on editing and deleting a message", sec("basic", "1.3").indexOf("is not shown to anyone on the website.") < sec("basic", "1.3").indexOf("A member may remove an alert"));
  A("the Season 2 site's rulebook is rebuilt with it", R("src/s2/js/rulebook.js").includes("A removed conversation or filing returns to the Inbox when anything new about it arrives"));

  console.log("\n8. The changelog");
  const log = (bctx.CG.CONTENT.rulebook.changelog || []).find((e) => e.version === "5.57");
  const logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
  A("v5.57 (found by version), dated 2026-12-16 (its ship date), says the Inbox keeps what was read, lets a member remove an item, and names Rule 1.3",
    !!log && log.dateIso === "2026-12-16" && /Inbox/.test(logT) && /Mark all read/.test(logT) && /remove/i.test(logT) && /Rule 1\.3/.test(logT), logT.slice(0, 200));
  A("the entry keeps the house rules: no dashes, no spaced hyphens", !!log && !DASHES.test(logT) && !/ - /.test(logT));

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
