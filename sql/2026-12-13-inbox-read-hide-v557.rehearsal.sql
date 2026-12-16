-- Rehearsal for sql/2026-12-13-inbox-read-hide-v557.sql (written as v5.55; see its numbering note). The main session runs each part on production as ONE execute_sql
-- call: "begin;", the record's text from "-- 1. the alerts" on (carried below byte for byte between the markers;
-- tools/inbox-read-hide-v557.test.cjs pins it), then that part's probe. Each part ends in an uncaught error, so everything
-- rolls back (parts B to E end in their door's refusal, and if a door ever let the call through, in a raise of their own),
-- and none has an exception handler. Agents never run it. Results are counts and booleans only; they are
-- recorded in the record's REHEARSAL block. Part A's "before" is read after the record's seed (section 5) ran. Every part
-- picks its members and rows by query, so this file names no member: part A probes the recipient of the newest unread
-- direct message who holds an answered case, then the member holding the most unread alerts about their own case; every
-- change rolls back with the rest.
begin;
-- >>> record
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
-- <<< record

-- part A (run alone after the record): the member reads, removes, puts back and marks all read, as the API sees them
do $probe$
declare
  v_m uuid;
  v_o uuid;
  v_other uuid;
  v_case uuid; v_ans timestamptz; v_hidden_case uuid;
  v_a1 uuid; v_a2 uuid; v_dm timestamptz;
  v_m2 uuid; v_case2 uuid; v_ans2 timestamptz; v_dm0 timestamptz;
  v_out jsonb := '{}'::jsonb;
  n int; j jsonb;
begin
  select x.recipient_id, x.sender_id into v_m, v_o from public.direct_messages x
   where x.read_at is null and x.deleted_at is null
     and exists (select 1 from public.action_requests r join public.action_messages m on m.request_id = r.id
                  where r.profile_id = x.recipient_id and m.author_id <> r.profile_id and not coalesce(m.internal, false) and m.deleted_at is null)
   order by x.created_at desc limit 1;
  select r.id, max(m.created_at) into v_case, v_ans from public.action_requests r
    join public.action_messages m on m.request_id = r.id and m.author_id <> r.profile_id and not coalesce(m.internal, false) and m.deleted_at is null
   where r.profile_id = v_m group by r.id order by max(m.created_at) desc limit 1;
  select max(x.created_at), min(x.created_at) into v_dm, v_dm0 from public.direct_messages x where x.sender_id = v_o and x.recipient_id = v_m and x.read_at is null;
  select x.id into v_a1 from public.notifications x where x.profile_id = v_m and not x.read and x.link_param is distinct from v_case::text order by x.created_at desc limit 1;
  select x.id into v_a2 from public.notifications x where x.profile_id = v_m and not x.read and x.link_param is distinct from v_case::text and x.id <> v_a1 order by x.created_at desc limit 1;
  select r.id into v_hidden_case from public.action_requests r where r.profile_id <> v_m and r.type = 'complaint' order by r.created_at desc limit 1;
  select p.id into v_other from public.profiles p where p.id not in (v_m, v_o) and p.deleted_at is null order by p.created_at limit 1;
  if v_m is null or v_case is null or v_dm is null or v_a1 is null or v_a2 is null or v_hidden_case is null then
    raise exception 'v5.55 REHEARSAL A: the probe''s rows are not there (member %, case %, dm %, alerts % %, another case %)', v_m is not null, v_case, v_dm, v_a1, v_a2, v_hidden_case;
  end if;
  v_out := v_out || jsonb_build_object('before', jsonb_build_object(
    'unread_alerts', (select count(*) from public.notifications x where x.profile_id = v_m and not x.read),
    'case_alerts_unread', (select count(*) from public.notifications x where x.profile_id = v_m and not x.read and x.link_param = v_case::text),
    'unread_dms', (select count(*) from public.direct_messages x where x.recipient_id = v_m and x.read_at is null),
    'dm_early_expected', (select count(*) from public.direct_messages x where x.sender_id = v_o and x.recipient_id = v_m and x.read_at is null and x.created_at < v_dm),
    'others_unread', (select count(*) from public.notifications x where x.profile_id <> v_m and not x.read),
    'seeded_marks', (select count(*) from public.inbox_marks k where k.kind = 'case'),
    'seeded_members', (select count(distinct k.profile_id) from public.inbox_marks k where k.kind = 'case'),
    'seeded_left_unread', (select count(*) from public.inbox_marks k where k.kind = 'case' and exists (
      select 1 from public.notifications x where x.profile_id = k.profile_id and x.link_param = k.ref::text and not x.read)),
    'probe_case_mark', (select k.read_through <= v_ans from public.inbox_marks k where k.profile_id = v_m and k.kind = 'case' and k.ref = v_case)));

  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  -- the other member's complaint is one this member cannot see (so Mark all read below must skip it)
  v_out := v_out || jsonb_build_object('other_case_visible', public.can_see_request(v_hidden_case));
  -- an alert: read once (1), then again (0, not a refusal)
  v_out := v_out || jsonb_build_object('alert_read', public.inbox_read('alert', v_a1), 'alert_read_again', public.inbox_read('alert', v_a1));
  -- a conversation: a bound before its oldest unread message reads nothing (0); one microsecond before the newest reads every
  -- older one (dm_early_expected) and leaves that message; its own time reads it (1)
  v_out := v_out || jsonb_build_object('dm_read_none', public.inbox_read('dm', v_o, v_dm0 - interval '1 microsecond'));
  v_out := v_out || jsonb_build_object('dm_read_early', public.inbox_read('dm', v_o, v_dm - interval '1 microsecond'));
  v_out := v_out || jsonb_build_object('dm_read', public.inbox_read('dm', v_o, v_dm));
  -- a case: its mark, and the member's own alerts about it up to its newest answer
  v_out := v_out || jsonb_build_object('case_read', public.inbox_read('case', v_case, v_ans));
  -- an alert removed from view, then put back (it stays read)
  v_out := v_out || jsonb_build_object('alert_hide', public.inbox_hide('alert', v_a2, true));
  v_out := v_out || jsonb_build_object('alert_hidden_unread_visible', (select count(*) from public.notifications x where not x.read and x.hidden_at is null),
    'alert_hidden_row', (select jsonb_build_object('hidden', x.hidden_at is not null, 'read', x.read) from public.notifications x where x.id = v_a2));
  -- (each read of a door's result is its own statement: a subquery in the door's own statement sees the rows from before it)
  v_out := v_out || jsonb_build_object('alert_unhide', public.inbox_hide('alert', v_a2, false));
  v_out := v_out || jsonb_build_object('alert_back_row', (select jsonb_build_object('hidden', x.hidden_at is not null, 'read', x.read) from public.notifications x where x.id = v_a2));
  -- a conversation and a case removed from view, and the conversation put back
  v_out := v_out || jsonb_build_object('dm_hide', public.inbox_hide('dm', v_o, true, v_dm), 'case_hide', public.inbox_hide('case', v_case, true, v_ans));
  v_out := v_out || jsonb_build_object('marks_seen_by_owner', (select jsonb_agg(jsonb_build_object('kind', k.kind, 'read', k.read_through = v_ans, 'hidden', k.hidden_through is not null) order by k.kind) from public.inbox_marks k));
  -- a removal from a tab that had not seen the newest message (an older bound) keeps the newer one
  v_out := v_out || jsonb_build_object('dm_hide_stale', public.inbox_hide('dm', v_o, true, v_dm - interval '1 day'));
  v_out := v_out || jsonb_build_object('dm_hide_kept_newest', (select k.hidden_through = v_dm from public.inbox_marks k where k.kind = 'dm' and k.ref = v_o));
  v_out := v_out || jsonb_build_object('dm_unhide', public.inbox_hide('dm', v_o, false));
  v_out := v_out || jsonb_build_object('dm_mark_after_unhide', (select k.hidden_through is null from public.inbox_marks k where k.kind = 'dm' and k.ref = v_o));
  -- Mark all read: everything up to now, the member's case, and a case they cannot see (skipped, not refused)
  j := public.inbox_read_all(now(), now(), jsonb_build_array(jsonb_build_object('id', v_case, 'through', v_ans), jsonb_build_object('id', v_hidden_case, 'through', now())));
  v_out := v_out || jsonb_build_object('read_all', j);
  v_out := v_out || jsonb_build_object('unread_visible_after', (select count(*) from public.notifications x where not x.read and x.hidden_at is null),
    'unread_dms_after', (select count(*) from public.direct_messages x where x.recipient_id = v_m and x.read_at is null));
  -- another member reads none of these marks
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  v_out := v_out || jsonb_build_object('marks_of_the_member_seen_by_another', (select count(*) from public.inbox_marks k where k.profile_id = v_m),
    'marks_not_theirs_seen_by_another', (select count(*) from public.inbox_marks k where k.profile_id <> v_other));
  execute 'reset role';
  -- what the first member's doors changed, read before the second member's probe below (which reads alerts of its own)
  v_out := v_out || jsonb_build_object('after', jsonb_build_object(
    'case_alerts_unread', (select count(*) from public.notifications x where x.profile_id = v_m and not x.read and x.link_param = v_case::text),
    'marks', (select count(*) from public.inbox_marks k where k.profile_id = v_m),
    'others_unread', (select count(*) from public.notifications x where x.profile_id <> v_m and not x.read),
    'others_marks', (select count(*) from public.inbox_marks k where k.profile_id <> v_m)));
  -- a case's own alerts read with it: the member holding the most unread alerts about their own case reads it up to just
  -- before its newest answer (that answer's alerts stay unread), then up to it (all read)
  select x.profile_id, r.id, max(x.created_at) into v_m2, v_case2, v_ans2 from public.notifications x
    join public.action_requests r on x.link_param = r.id::text and r.profile_id = x.profile_id
   where not x.read group by 1, 2 order by count(*) desc limit 1;
  if v_m2 is null or v_case2 is null then
    raise exception 'v5.55 REHEARSAL A: no member holds an unread alert about their own case; so far: %', v_out;
  end if;
  v_out := v_out || jsonb_build_object('linked_before', (select count(*) from public.notifications x where x.profile_id = v_m2 and not x.read and x.link_param = v_case2::text),
    'linked_newest', (select count(*) from public.notifications x where x.profile_id = v_m2 and not x.read and x.link_param = v_case2::text and x.created_at = v_ans2));
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_out := v_out || jsonb_build_object('linked_read_early', public.inbox_read('case', v_case2, v_ans2 - interval '1 microsecond'));
  v_out := v_out || jsonb_build_object('linked_left_early', (select count(*) from public.notifications x where not x.read and x.link_param = v_case2::text));
  v_out := v_out || jsonb_build_object('linked_read', public.inbox_read('case', v_case2, v_ans2));
  v_out := v_out || jsonb_build_object('linked_left', (select count(*) from public.notifications x where not x.read and x.link_param = v_case2::text),
    'linked_mark_is_answer', (select k.read_through = v_ans2 from public.inbox_marks k where k.kind = 'case' and k.ref = v_case2));
  execute 'reset role';
  raise exception 'v5.55 REHEARSAL A (rolled back): %', v_out;
end $probe$;

-- parts B to D probe the recipient of the newest unread direct message (probe.m) and its sender (probe.o), as part A does.
-- Each part names its target before it takes the member's role, where the row level security would hide it
-- part B (run alone after the record, in place of A): another member reads the probed member's alert; refused, uncaught
select set_config('probe.m', (select x.recipient_id::text from public.direct_messages x where x.read_at is null and x.deleted_at is null order by x.created_at desc limit 1), true);
select set_config('probe.alert', (select x.id::text from public.notifications x where x.profile_id = current_setting('probe.m')::uuid order by x.created_at desc limit 1), true);
select set_config('request.jwt.claims', json_build_object('sub', (select p.id from public.profiles p where p.id <> current_setting('probe.m')::uuid and p.deleted_at is null order by p.created_at limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.inbox_read('alert', current_setting('probe.alert')::uuid);
do $g$ begin raise exception 'v5.55 REHEARSAL B: another member read the alert; it should have been refused'; end $g$;

-- part C (in place of A): the probed member reads another member's complaint, one they cannot see; refused, uncaught
select set_config('probe.m', (select x.recipient_id::text from public.direct_messages x where x.read_at is null and x.deleted_at is null order by x.created_at desc limit 1), true);
select set_config('probe.case', (select r.id::text from public.action_requests r where r.profile_id <> current_setting('probe.m')::uuid and r.type = 'complaint' order by r.created_at desc limit 1), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('probe.m')::uuid, 'role', 'authenticated')::text, true);
set local role authenticated;
select public.inbox_read('case', current_setting('probe.case')::uuid, now());
do $g$ begin raise exception 'v5.55 REHEARSAL C: the member read a case out of their sight; it should have been refused'; end $g$;

-- part D (in place of A): the probed member writes a mark directly; refused, uncaught
select set_config('probe.m', (select x.recipient_id::text from public.direct_messages x where x.read_at is null and x.deleted_at is null order by x.created_at desc limit 1), true);
select set_config('probe.o', (select x.sender_id::text from public.direct_messages x where x.read_at is null and x.deleted_at is null order by x.created_at desc limit 1), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('probe.m')::uuid, 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.inbox_marks (profile_id, kind, ref, read_through) values (current_setting('probe.m')::uuid, 'dm', current_setting('probe.o')::uuid, now());
do $g$ begin raise exception 'v5.55 REHEARSAL D: the member wrote a mark directly; it should have been refused'; end $g$;

-- part E (in place of A): a signed-out visitor calls a door; refused, uncaught
set local role anon;
select public.inbox_read_all(now(), now(), '[]'::jsonb);
do $g$ begin raise exception 'v5.55 REHEARSAL E: a signed-out visitor called a door; it should have been refused'; end $g$;
