-- Numbering: written and applied as v5.55 (migration v555_inbox_read_hide); a parallel change shipped as v5.55 first (the
-- Discord automation's run report) and another as v5.56 (the weekly availability reminder), so this ships as
-- v5.57. The body below is exactly what was applied, so its comments and messages still say v5.55 and name
-- the records by their v555 file names.
-- v5.57 (2026-12-13): the Inbox keeps what a member has read, on every device, and lets a member remove an item from their
-- own view. Commissioner, 2026-12-13: "Fix the site inbox and allow messages to be deleted from view, and the mark all as
-- read button seems to allow old messages to appear as unread after a next load or something. Can you double check the
-- inbox functions to make sure it works properly?"
--
-- Why old items came back unread (a read-only map of the Season 2 Inbox, 2026-12-13, three independent hunts):
--   1. Mark all read wrote only notifications.read. A conversation was read only through direct_messages.read_at, written
--      when it was opened, and a case only in a map in the browser's own storage (S2.store "inbox.seen"), so both came back
--      unread on the next load and on every other device, and the button did nothing at all when only they were unread.
--   2. Opening an alert in the Inbox was never saved: it stayed read only until the page reloaded.
--   3. A decided case turned unread again whenever action_requests.updated_at moved (a staff-only note, a reassignment, the
--      member's own withdrawal), because the page read updated_at as the decision's time; decided_at is that time.
--   4. A game's "Your night" recaps were deleted and sent again on every re-import of the game (ingest-stats), so a recap a
--      member had read came back unread, at the top, as a new alert.
-- And nothing in the Inbox could be removed from view.
--
-- What this record adds:
--   1. notifications.hidden_at: an alert the member removed from their Inbox. The row stays on record; the Inbox and every
--      unread count leave it out.
--   2. public.inbox_marks: the member's own marks on a case or a conversation, kept by the league, so every device agrees.
--      read_through is the newest answer on a case the member has read; hidden_through is the newest item of a case or a
--      conversation they removed from view. A case or a conversation removed from view returns when something newer
--      arrives (a conversation then shows only what came after). Each stamp is the item's own server time, sent back by the
--      page, never a device clock, so an answer that lands while the page is open is never marked read unseen.
--   3. Three doors, the only writers of those marks (SECURITY DEFINER, empty search_path, granted to authenticated alone):
--      inbox_read(kind, ref, through) marks one item read: an alert; a conversation, its messages up to through; a case, its
--      read mark and the member's own alerts about it (its answers and decisions, linked by the case id).
--      inbox_hide(kind, ref, hide, through) removes one item from its owner's view, or puts it back (the page's Undo).
--      Removing an item marks what it holds read, so a removed item never lights the bell.
--      inbox_read_all(alerts_through, dms_through, cases) is Mark all read: every alert and every message to the member up to
--      the newest the page holds, and each case the page shows, up to its newest answer there.
--   4. The member-delete door (office_delete_member, office_restore_member) lists inbox_marks with the member's other private
--      rows, so a deletion erases them and a restore puts them back (the door refuses a new column that points at a member
--      until it is sorted). Each patch anchors on the full exact text and raises unless it matches exactly once. A
--      conversation's mark names the other member in ref, which is not a foreign key: it stays when that member is deleted,
--      and a restore brings the conversation back as its owner left it.
--   5. The cases each member had read, which until now only their own browser knew: every answered case a member's Inbox
--      shows (their own filings, and the current season's statistics corrections and forfeit appeals of the club whose seat
--      they hold, as ar_read lets them read) is marked read up to its newest answer, so the first load after this change
--      lights no old answer. Where the member holds an unread alert about the case, the case stays unread from that alert
--      on, as the alert says. The bell's old door marked every alert read, so an answer whose alert was read counts as read.
--   6. inbox_marks joins supabase_realtime, so a case read or an item removed on one device reaches the member's other open
--      tabs at once (review of v5.57: a tab read the marks only on its own reads, so it kept the item unread or shown, and
--      counted in the bell, until a reload). A mark's key is a row id of its own, not (profile_id, kind, ref): Realtime sends
--      a deletion to every listener on a table, unchecked by RLS, with the row's key, and a conversation's ref names the
--      other member (only the member-delete door deletes a mark).
-- A decision statement edited after the decision (notify_action_status: "The decision on your ... was updated") does not
-- move decided_at, so the case does not light again; its alert says so, unread, and opening the case reads it.
-- Not here: the recaps (netlify/functions/ingest-stats.js now leaves an unchanged recap alone and corrects a changed one in
-- place, so its read state and its place in the Inbox hold) and the page (js/inbox.js, js/live.js, js/core.js). Rule 1.3
-- gains the member's right to remove an item from their own Inbox.
--
-- Undo (a draft, not applied): drop the three doors; alter publication supabase_realtime drop table public.inbox_marks; drop
-- table public.inbox_marks; alter table public.notifications drop column hidden_at; and take 'inbox_marks.profile_id' (twice)
-- and 'inbox_marks' back out of the member-delete door's lists.
--
-- REHEARSAL (2026-12-13, on production: five transactions, each the record and then one part, each ended by an uncaught
-- error, so all rolled back; read after: no hidden_at column, no inbox_marks table, no doors, the member-delete door as it
-- was). sql/2026-12-13-inbox-read-hide-v557.rehearsal.sql carries the record byte for byte. Every self-check passed, all
-- five times.
--   part A, the doors as the API sees them, for the recipient of the newest unread direct message (who filed an answered case):
--     The seed: 29 case marks for 22 members; 6 of them stay unread from an unread alert about the case; the member's own case
--     mark is at or before its newest answer.
--     An alert read: 1, then 0 again (never a refusal). The conversation read to before its oldest unread message: 0; to one
--     microsecond before its newest: 0 (no older message was unread); to its newest: 1. The case read: 1 (its mark; none of
--     its alerts was unread). An alert removed: 1, hidden and read, 3 unread left in view; put back: 1, shown and still read.
--     The conversation and the case removed: 1 and 1, and the owner sees both marks (the case read to its answer, both
--     hidden). A removal from a stale tab (a bound one day older): 1, and the mark kept the newer bound (true); put back: 1,
--     cleared. Mark all read: 3 alerts, 0 messages, 1 case, 1 skipped (another member's complaint, out of sight:
--     can_see_request false); then 0 unread alerts in view and 0 unread messages. Another member reads 0 of these marks and
--     0 marks not their own. Other members: 2791 unread alerts before and after, 28 marks, untouched.
--     A case's own alerts (the member holding the most unread alerts about their own case: 5, 2 of them at its newest answer):
--     read to one microsecond before that answer: 4 (3 alerts and the mark), 2 left; read to it: 3, 0 left, the mark at it.
--   part B, another member reads the member's alert: refused, P0002 "That alert is not in your Inbox."
--   part C, the member reads another member's complaint, out of their sight: refused, P0002 "That case is not in your Inbox."
--   part D, the member writes a mark directly: refused, 42501 permission denied for table inbox_marks.
--   part E, a signed-out visitor calls Mark all read: refused, 42501 permission denied for function inbox_read_all.

-- 1. the alerts a member removed from view
alter table public.notifications add column hidden_at timestamptz;
comment on column public.notifications.hidden_at is 'v5.55: when the member removed this alert from their Inbox (inbox_hide); null while it shows. The row stays on record.';

-- 2. the member's own marks on cases and conversations (read through the API by their owner only; written only by the doors)
-- (keyed by a row id of its own, the member's item unique: a deletion's Realtime event carries the key to every listener, see 6)
create table public.inbox_marks (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('case', 'dm')),
  ref uuid not null,
  read_through timestamptz,
  hidden_through timestamptz,
  updated_at timestamptz not null default now(),
  unique (profile_id, kind, ref)
);
comment on table public.inbox_marks is 'v5.55: a member''s own Inbox marks. kind case: ref is action_requests.id; kind dm: ref is the other member''s profiles.id. read_through: the newest answer on a case they read. hidden_through: the newest item of a case or a conversation they removed from view. Written only by inbox_read, inbox_hide and inbox_read_all.';
alter table public.inbox_marks enable row level security;
revoke all on table public.inbox_marks from public, anon, authenticated;
grant select on table public.inbox_marks to authenticated;
create policy "member reads own inbox marks" on public.inbox_marks for select using (profile_id = (select auth.uid()));

-- 3. the doors
create or replace function public.inbox_read(p_kind text, p_ref uuid, p_through timestamp with time zone default null)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v5.55: one Inbox item read by its owner (an alert; a conversation, up to p_through; a case, up to p_through, with the
   owner's own alerts about it). p_through is the newest item the page showed, in the league's own time. Answers the rows it
   changed: 0 means it was read already, never a refusal; an item that is not the member's raises */
declare
  v_me uuid := (select auth.uid());
  n integer := 0;
begin
  if v_me is null then raise exception 'Sign in with Discord first.' using errcode = '42501'; end if;
  if p_ref is null then raise exception 'No Inbox item was named.' using errcode = '22023'; end if;
  if p_kind = 'alert' then
    update public.notifications x set read = true where x.id = p_ref and x.profile_id = v_me and not x.read;
    get diagnostics n = row_count;
    if n = 0 and not exists (select 1 from public.notifications x where x.id = p_ref and x.profile_id = v_me) then
      raise exception 'That alert is not in your Inbox.' using errcode = 'P0002';
    end if;
  elsif p_kind = 'dm' then
    if p_through is null then raise exception 'A conversation is read up to its newest message, and none was named.' using errcode = '22023'; end if;
    update public.direct_messages m set read_at = now()
     where m.recipient_id = v_me and m.sender_id = p_ref and m.read_at is null and m.created_at <= p_through;
    get diagnostics n = row_count;
  elsif p_kind = 'case' then
    if p_through is null then raise exception 'A case is read up to its newest answer, and none was named.' using errcode = '22023'; end if;
    if not public.can_see_request(p_ref) then raise exception 'That case is not in your Inbox.' using errcode = 'P0002'; end if;
    insert into public.inbox_marks as k (profile_id, kind, ref, read_through) values (v_me, 'case', p_ref, p_through)
      on conflict (profile_id, kind, ref) do update set read_through = greatest(k.read_through, excluded.read_through), updated_at = now();
    update public.notifications x set read = true
     where x.profile_id = v_me and x.link_param = p_ref::text and not x.read and x.created_at <= p_through;
    get diagnostics n = row_count;
    n := n + 1;
  else
    raise exception 'An Inbox item is an alert, a conversation or a case, not %.', coalesce(p_kind, 'nothing') using errcode = '22023';
  end if;
  return n;
end $function$;

create or replace function public.inbox_hide(p_kind text, p_ref uuid, p_hide boolean, p_through timestamp with time zone default null)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v5.55: removes one Inbox item from its owner's view (p_hide true), or puts it back (false: the page's Undo). Removing an
   item marks what it holds read, so a removed item never lights the bell; putting it back leaves it read. A conversation or
   a case is removed up to p_through, the newest item the page showed: anything newer brings it back. Answers 1, or raises */
declare
  v_me uuid := (select auth.uid());
  n integer := 0;
begin
  if v_me is null then raise exception 'Sign in with Discord first.' using errcode = '42501'; end if;
  if p_ref is null or p_hide is null then raise exception 'No Inbox item was named.' using errcode = '22023'; end if;
  if p_kind = 'alert' then
    update public.notifications x set hidden_at = case when p_hide then now() end, read = (x.read or p_hide)
     where x.id = p_ref and x.profile_id = v_me;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'That alert is not in your Inbox.' using errcode = 'P0002'; end if;
  elsif p_kind in ('dm', 'case') then
    if p_hide and p_through is null then raise exception 'An item is removed up to the newest part of it you saw, and none was named.' using errcode = '22023'; end if;
    if p_kind = 'case' and not public.can_see_request(p_ref) then raise exception 'That case is not in your Inbox.' using errcode = 'P0002'; end if;
    if p_kind = 'dm' and not exists (select 1 from public.direct_messages m
        where (m.sender_id = v_me and m.recipient_id = p_ref) or (m.sender_id = p_ref and m.recipient_id = v_me)) then
      raise exception 'That conversation is not in your Inbox.' using errcode = 'P0002';
    end if;
    /* a removal keeps the later of two bounds (review of v5.55): a tab that had not seen the newest part (the member's own reply
       from another device reaches no other tab) removed up to an older one, which brought the item back with nothing new.
       Undo clears it */
    insert into public.inbox_marks as k (profile_id, kind, ref, hidden_through, read_through)
    values (v_me, p_kind, p_ref, case when p_hide then p_through end, case when p_hide and p_kind = 'case' then p_through end)
    on conflict (profile_id, kind, ref) do update set hidden_through = case when p_hide then greatest(k.hidden_through, excluded.hidden_through) end,
      read_through = case when p_hide and p_kind = 'case' then greatest(k.read_through, excluded.read_through) else k.read_through end,
      updated_at = now();
    if p_hide and p_kind = 'dm' then
      update public.direct_messages m set read_at = now()
       where m.recipient_id = v_me and m.sender_id = p_ref and m.read_at is null and m.created_at <= p_through;
    elsif p_hide then
      update public.notifications x set read = true
       where x.profile_id = v_me and x.link_param = p_ref::text and not x.read and x.created_at <= p_through;
    end if;
    n := 1;
  else
    raise exception 'An Inbox item is an alert, a conversation or a case, not %.', coalesce(p_kind, 'nothing') using errcode = '22023';
  end if;
  return n;
end $function$;

create or replace function public.inbox_read_all(p_alerts_through timestamp with time zone, p_dms_through timestamp with time zone, p_cases jsonb default '[]'::jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v5.55: Mark all read. Every alert and every message to the member up to the newest the page holds (one that arrives while
   the page is open stays unread), and each case the page shows ([{id, through}]), up to its newest answer there. A case the
   member can no longer see (a seat lost, a season over) is left alone and counted as skipped. Answers the counts */
declare
  v_me uuid := (select auth.uid());
  v_cases jsonb := coalesce(p_cases, '[]'::jsonb);
  v_a integer := 0;
  v_d integer := 0;
  v_c integer := 0;
  v_s integer := 0;
  e jsonb;
  v_id uuid;
  v_t timestamptz;
begin
  if v_me is null then raise exception 'Sign in with Discord first.' using errcode = '42501'; end if;
  if jsonb_typeof(v_cases) <> 'array' then raise exception 'The cases to mark read are a list.' using errcode = '22023'; end if;
  if jsonb_array_length(v_cases) > 500 then raise exception 'At most 500 cases are marked read at once.' using errcode = '22023'; end if;
  if p_alerts_through is not null then
    update public.notifications x set read = true where x.profile_id = v_me and not x.read and x.created_at <= p_alerts_through;
    get diagnostics v_a = row_count;
  end if;
  if p_dms_through is not null then
    update public.direct_messages m set read_at = now() where m.recipient_id = v_me and m.read_at is null and m.created_at <= p_dms_through;
    get diagnostics v_d = row_count;
  end if;
  for e in select x.value from jsonb_array_elements(v_cases) x loop
    v_id := nullif(e->>'id', '')::uuid;
    v_t := nullif(e->>'through', '')::timestamptz;
    if v_id is null or v_t is null then raise exception 'Each case to mark read names its id and its newest answer.' using errcode = '22023'; end if;
    if not public.can_see_request(v_id) then v_s := v_s + 1; continue; end if;
    insert into public.inbox_marks as k (profile_id, kind, ref, read_through) values (v_me, 'case', v_id, v_t)
      on conflict (profile_id, kind, ref) do update set read_through = greatest(k.read_through, excluded.read_through), updated_at = now();
    v_c := v_c + 1;
  end loop;
  return jsonb_build_object('alerts', v_a, 'dms', v_d, 'cases', v_c, 'skipped', v_s);
end $function$;

revoke all on function public.inbox_read(text, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.inbox_hide(text, uuid, boolean, timestamptz) from public, anon, authenticated;
revoke all on function public.inbox_read_all(timestamptz, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.inbox_read(text, uuid, timestamptz) to authenticated;
grant execute on function public.inbox_hide(text, uuid, boolean, timestamptz) to authenticated;
grant execute on function public.inbox_read_all(timestamptz, timestamptz, jsonb) to authenticated;

-- 4. the member-delete door: inbox_marks is the member's own private data, erased with the account and put back on a restore
do $patch$
declare
  d text; n int;
  a1 text := $a$'forum_threads.author_id', 'guild_departures.profile_id', 'management_applications.nominee_id',$a$;
  b1 text := $b$'forum_threads.author_id', 'guild_departures.profile_id', 'inbox_marks.profile_id', 'management_applications.nominee_id',$b$;
  a2 text := $a$'availability_nudges.profile_id', 'notifications.profile_id', 'discord_dms.profile_id',$a$;
  b2 text := $b$'availability_nudges.profile_id', 'notifications.profile_id', 'inbox_marks.profile_id', 'discord_dms.profile_id',$b$;
  a3 text := $a$array['notifications', 'draft_boards', 'draft_board_removals',$a$;
  b3 text := $b$array['notifications', 'inbox_marks', 'draft_boards', 'draft_board_removals',$b$;
begin
  d := pg_get_functiondef('public.office_delete_member(uuid, text, text)'::regprocedure);
  n := (length(d) - length(replace(d, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'v5.55: office_delete_member v_erase anchor found % times', n; end if;
  n := (length(d) - length(replace(d, a2, ''))) / length(a2);
  if n <> 1 then raise exception 'v5.55: office_delete_member v_plain anchor found % times', n; end if;
  execute replace(replace(d, a1, b1), a2, b2);
  d := pg_get_functiondef('public.office_restore_member(uuid, text)'::regprocedure);
  n := (length(d) - length(replace(d, a3, ''))) / length(a3);
  if n <> 1 then raise exception 'v5.55: office_restore_member v_quiet anchor found % times', n; end if;
  execute replace(d, a3, b3);
end $patch$;

-- 5. the cases members had read (see the header): one mark per member and answered case, read up to its newest answer, or to
-- just before the member's oldest unread alert about it. The answer is what the Inbox calls one (js/inbox.js answeredAt):
-- a message on the case's thread from someone other than this member and its filer, not a staff-only note and not deleted,
-- or the decision with its statement, at decided_at (at the filing for a decision with no decided_at, as the page reads it;
-- none on 2026-12-13)
insert into public.inbox_marks (profile_id, kind, ref, read_through)
select v.profile_id, 'case', v.id,
       coalesce((select min(x.created_at) - interval '1 microsecond' from public.notifications x
                  where x.profile_id = v.profile_id and x.link_param = v.id::text and not x.read), v.answered)
  from (select s.profile_id, r.id, greatest(
               (select max(m.created_at) from public.action_messages m
                 where m.request_id = r.id and m.author_id is distinct from s.profile_id and m.author_id is distinct from r.profile_id
                   and not m.internal and m.deleted_at is null),
               case when coalesce(r.response, '') <> '' and r.status in ('resolved', 'denied') then coalesce(r.decided_at, r.created_at) end) as answered
          from public.action_requests r
         cross join lateral (
           select r.profile_id
           union
           select t.x from public.teams tm cross join unnest(array[tm.owner_profile_id, tm.gm_profile_id, tm.agm_profile_id]) t(x)
            where r.type in ('stats_correction', 'forfeit_appeal') and tm.id = r.team_id and r.season_id = public.current_season_id()
         ) s(profile_id)
         where s.profile_id is not null) v
 where v.answered is not null;

-- 6. Realtime: the member's other open tabs hear a mark change (after the seed, so the seed sends nothing)
do $rt$
begin
  if not exists (select 1 from pg_publication_tables t where t.pubname = 'supabase_realtime' and t.schemaname = 'public' and t.tablename = 'inbox_marks') then
    alter publication supabase_realtime add table public.inbox_marks;
  end if;
end $rt$;

-- 7. self-checks: raise when anything is wrong
do $chk$
declare d text; f text;
begin
  if not exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'notifications' and c.column_name = 'hidden_at') then
    raise exception 'v5.55 check: notifications.hidden_at is missing';
  end if;
  if not (select c.relrowsecurity from pg_class c where c.oid = 'public.inbox_marks'::regclass) then
    raise exception 'v5.55 check: inbox_marks does not have row level security on';
  end if;
  if (select array_agg(a.attname::text order by a.attname) from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
       where i.indrelid = 'public.inbox_marks'::regclass and i.indisprimary) is distinct from array['id']
     or not exists (select 1 from pg_constraint c where c.conrelid = 'public.inbox_marks'::regclass and c.contype = 'u'
                     and pg_get_constraintdef(c.oid) = 'UNIQUE (profile_id, kind, ref)') then
    raise exception 'v5.55 check: inbox_marks is not keyed by its own row id with each member''s item unique';
  end if;
  if not exists (select 1 from pg_publication_tables t where t.pubname = 'supabase_realtime' and t.schemaname = 'public' and t.tablename = 'inbox_marks') then
    raise exception 'v5.55 check: inbox_marks is not in supabase_realtime';
  end if;
  if exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'inbox_marks' and p.cmd <> 'SELECT')
     or (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = 'inbox_marks') <> 1 then
    raise exception 'v5.55 check: inbox_marks has a policy other than its owner''s read';
  end if;
  if has_table_privilege('anon', 'public.inbox_marks', 'select') or has_table_privilege('authenticated', 'public.inbox_marks', 'insert')
     or has_table_privilege('authenticated', 'public.inbox_marks', 'update') or has_table_privilege('authenticated', 'public.inbox_marks', 'delete')
     or not has_table_privilege('authenticated', 'public.inbox_marks', 'select') then
    raise exception 'v5.55 check: inbox_marks grants are wrong';
  end if;
  foreach f in array array['public.inbox_read(text, uuid, timestamptz)', 'public.inbox_hide(text, uuid, boolean, timestamptz)', 'public.inbox_read_all(timestamptz, timestamptz, jsonb)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('SECURITY DEFINER' in d) = 0 or position('SET search_path TO ''''' in d) = 0 or position('exception when' in lower(d)) > 0 then
      raise exception 'v5.55 check: % is not a DEFINER with an empty search_path and no handler', f;
    end if;
    if has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute')
       or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = f::regprocedure and a.grantee = 0) then
      raise exception 'v5.55 check: % grants are wrong', f;
    end if;
  end loop;
  d := pg_get_functiondef('public.office_delete_member(uuid, text, text)'::regprocedure);
  if (length(d) - length(replace(d, '''inbox_marks.profile_id''', ''))) / length('''inbox_marks.profile_id''') <> 2 then
    raise exception 'v5.55 check: office_delete_member does not list inbox_marks.profile_id in v_erase and v_plain';
  end if;
  d := pg_get_functiondef('public.office_restore_member(uuid, text)'::regprocedure);
  if position($q$array['notifications', 'inbox_marks', 'draft_boards',$q$ in d) = 0 then
    raise exception 'v5.55 check: office_restore_member does not put inbox_marks back quietly';
  end if;
  -- the seed: every answered case's filer holds a mark, no mark names a case that is gone, and no member's unread alert
  -- about a case is older than the mark that calls the case read
  if exists (select 1 from public.action_requests r
              where r.profile_id is not null
                and ((coalesce(r.response, '') <> '' and r.status in ('resolved', 'denied'))
                     or exists (select 1 from public.action_messages m where m.request_id = r.id and m.author_id is distinct from r.profile_id and not m.internal and m.deleted_at is null))
                and not exists (select 1 from public.inbox_marks k where k.profile_id = r.profile_id and k.kind = 'case' and k.ref = r.id)) then
    raise exception 'v5.55 check: an answered case''s filer holds no read mark';
  end if;
  if exists (select 1 from public.inbox_marks k where k.kind = 'case' and not exists (select 1 from public.action_requests r where r.id = k.ref)) then
    raise exception 'v5.55 check: a case mark names a case that is gone';
  end if;
  if exists (select 1 from public.inbox_marks k join public.notifications x on x.profile_id = k.profile_id and x.link_param = k.ref::text
              where k.kind = 'case' and not x.read and x.created_at <= k.read_through) then
    raise exception 'v5.55 check: a case reads as read over an unread alert about it';
  end if;
end $chk$;
