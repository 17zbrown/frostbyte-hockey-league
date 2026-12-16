-- Rehearsal for sql/2026-12-13-inbox-hide-bounds-v557.sql (written as v5.55; see its numbering note). The main session runs each part on production as ONE execute_sql
-- call: "begin;", the record's text from its "create or replace function" on (carried below byte for byte between the
-- markers; tools/inbox-read-hide-v557.test.cjs pins it), then that part's probe. Each part ends in an uncaught error, so
-- everything rolls back (part B ends in the door's refusal, and if the door ever let the call through, in a raise of its
-- own), and neither has an exception handler. Agents never run it. Results are counts and booleans only; they are recorded
-- in the record's REHEARSAL block. Every probe picks its members and rows by query, so this file names no member.
begin;
-- >>> record
create or replace function public.inbox_hide(p_kind text, p_ref uuid, p_hide boolean, p_through timestamp with time zone default null)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v5.55: removes one Inbox item from its owner's view (p_hide true), or puts it back (false: the page's Undo). Removing an
   item marks what it holds read, so a removed item never lights the bell; putting it back leaves it read. A conversation or
   a case is removed up to p_through, the newest item the page showed: anything newer brings it back. Answers 1, or raises.
   Second record of v5.55 (second review): a removal never stops short of the member's own newest part of the item, which is
   never news to them (a tab that had not heard the member's own reply from another device removed up to an older part, and
   the reply brought the item straight back); and an Undo puts back the bound its removal replaced (p_through, sent back by
   the page; none clears it), never a later one. It always cleared it, so a conversation removed a second time showed, after
   Undo, the messages the first removal had cut */
declare
  v_me uuid := (select auth.uid());
  v_through timestamptz := p_through;
  v_own timestamptz;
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
    if p_hide then
      /* the member's own newest part: their newest message in the conversation, or their newest reply on the case that the
         page shows (a staff-only note never is) */
      if p_kind = 'dm' then
        select max(m.created_at) into v_own from public.direct_messages m
         where m.sender_id = v_me and m.recipient_id = p_ref and m.deleted_at is null;
      else
        select max(m.created_at) into v_own from public.action_messages m
         where m.request_id = p_ref and m.author_id = v_me and not coalesce(m.internal, false) and m.deleted_at is null;
      end if;
      v_through := greatest(p_through, v_own);   /* greatest() passes over a null: no own part leaves p_through */
    end if;
    /* a removal keeps the later of two bounds (review of v5.55: a stale tab's removal stopped short of a stored one); an Undo
       puts back the one it names, and with none named clears it, never moving it later than it stands */
    insert into public.inbox_marks as k (profile_id, kind, ref, hidden_through, read_through)
    values (v_me, p_kind, p_ref, v_through, case when p_hide and p_kind = 'case' then v_through end)
    on conflict (profile_id, kind, ref) do update set
      hidden_through = case when p_hide then greatest(k.hidden_through, excluded.hidden_through)
                            when excluded.hidden_through is null then null
                            else least(k.hidden_through, excluded.hidden_through) end,
      read_through = case when p_hide and p_kind = 'case' then greatest(k.read_through, excluded.read_through) else k.read_through end,
      updated_at = now();
    if p_hide and p_kind = 'dm' then
      update public.direct_messages m set read_at = now()
       where m.recipient_id = v_me and m.sender_id = p_ref and m.read_at is null and m.created_at <= v_through;
    elsif p_hide then
      update public.notifications x set read = true
       where x.profile_id = v_me and x.link_param = p_ref::text and not x.read and x.created_at <= v_through;
    end if;
    n := 1;
  else
    raise exception 'An Inbox item is an alert, a conversation or a case, not %.', coalesce(p_kind, 'nothing') using errcode = '22023';
  end if;
  return n;
end $function$;

revoke all on function public.inbox_hide(text, uuid, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.inbox_hide(text, uuid, boolean, timestamptz) to authenticated;

-- self-checks: the new definition is the live one, with its grants and its empty search_path
do $chk$
declare
  v_fn regprocedure := 'public.inbox_hide(text, uuid, boolean, timestamptz)'::regprocedure;
begin
  if not exists (select 1 from pg_proc p where p.oid = v_fn and p.prosrc like '%v_own%'
                 and p.prosrc like '%least(k.hidden_through, excluded.hidden_through)%' and p.prosrc like '%m.created_at <= v_through%') then
    raise exception 'v5.55 bounds check: inbox_hide is not the second record''s definition';
  end if;
  if has_function_privilege('anon', v_fn, 'execute') or not has_function_privilege('authenticated', v_fn, 'execute') then
    raise exception 'v5.55 bounds check: inbox_hide is not granted to authenticated alone';
  end if;
  if (select p.proconfig from pg_proc p where p.oid = v_fn) is distinct from array['search_path=""'] then
    raise exception 'v5.55 bounds check: inbox_hide lost its empty search_path';
  end if;
  if not (select p.prosecdef from pg_proc p where p.oid = v_fn) then
    raise exception 'v5.55 bounds check: inbox_hide is not SECURITY DEFINER';
  end if;
end $chk$;
-- <<< record

-- part A (run alone after the record): Mark all read first (the message and case halves move what was unread), then the
-- removal bounds, as the API sees them. Expectations are read as the database owner before each member acts.
do $probe$
declare
  v_out jsonb := '{}'::jsonb;
  j jsonb;
  -- Mark all read: a member with unread messages; a member's answered case, its mark set a day back first (so it is unread)
  v_m4 uuid; v_d4 timestamptz; v_n4 int;
  v_m5 uuid; v_case5 uuid; v_ans5 timestamptz;
  -- Undo puts back: the conversation of the newest message; the first removal at that message, the second a minute later
  -- (as a newer message would), both at or after the member's own newest part, so the floor leaves them as sent
  v_m uuid; v_o uuid; v_t1 timestamptz; v_t3 timestamptz;
  -- own floor: a conversation whose newest part is the member's own; a case whose newest reply is its filer's own
  v_m2 uuid; v_o2 uuid; v_r timestamptz; v_s timestamptz; v_unread2 int;
  v_m3 uuid; v_case3 uuid; v_c3 timestamptz; v_s3 timestamptz;
  -- an alert, unchanged
  v_a uuid;
begin
  select x.recipient_id, max(x.created_at) into v_m4, v_d4 from public.direct_messages x
   where x.read_at is null group by x.recipient_id order by max(x.created_at) desc limit 1;
  select count(*) into v_n4 from public.direct_messages x where x.recipient_id = v_m4 and x.read_at is null and x.created_at <= v_d4;
  select r.profile_id, r.id, max(m.created_at) into v_m5, v_case5, v_ans5 from public.action_requests r
    join public.action_messages m on m.request_id = r.id and m.author_id <> r.profile_id and not coalesce(m.internal, false) and m.deleted_at is null
   group by r.profile_id, r.id order by max(m.created_at) desc limit 1;
  select x.recipient_id, x.sender_id, x.created_at into v_m, v_o, v_t1 from public.direct_messages x
   where x.deleted_at is null order by x.created_at desc limit 1;
  v_t3 := v_t1 + interval '1 minute';
  select y.sender_id, y.recipient_id, max(y.created_at) into v_m2, v_o2, v_s
    from public.direct_messages y where y.deleted_at is null
   group by y.sender_id, y.recipient_id
  having max(y.created_at) > coalesce((select max(x.created_at) from public.direct_messages x
                                        where x.sender_id = y.recipient_id and x.recipient_id = y.sender_id and x.deleted_at is null), 'infinity')
   order by max(y.created_at) desc limit 1;
  select max(x.created_at) into v_r from public.direct_messages x where x.sender_id = v_o2 and x.recipient_id = v_m2 and x.deleted_at is null;
  select r.profile_id, r.id, r.created_at, max(m.created_at) into v_m3, v_case3, v_c3, v_s3 from public.action_requests r
    join public.action_messages m on m.request_id = r.id and m.author_id = r.profile_id and not coalesce(m.internal, false) and m.deleted_at is null
   group by r.profile_id, r.id, r.created_at order by max(m.created_at) desc limit 1;
  if v_m4 is null or v_case5 is null or v_m is null or v_m2 is null or v_r is null or v_case3 is null then
    raise exception 'v5.55 bounds REHEARSAL A: the probe''s rows are not there (unread messages %, answered case %, a conversation %, own-last conversation % %, case reply %)',
      v_m4 is not null, v_case5 is not null, v_m is not null, v_m2 is not null, v_r is not null, v_case3 is not null;
  end if;

  -- 1. Mark all read, first, for the member holding unread messages
  v_out := v_out || jsonb_build_object('mar_dms_expected', v_n4);
  perform set_config('request.jwt.claims', json_build_object('sub', v_m4, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  j := public.inbox_read_all(null, v_d4, '[]'::jsonb);
  v_out := v_out || jsonb_build_object('mar_dms', j->'dms', 'mar_dms_unread_after', (select count(*) from public.direct_messages x where x.recipient_id = v_m4 and x.read_at is null and x.created_at <= v_d4));
  execute 'reset role';
  -- ...and for an answered case whose mark stands a day before its newest answer
  insert into public.inbox_marks as k (profile_id, kind, ref, read_through) values (v_m5, 'case', v_case5, v_ans5 - interval '1 day')
    on conflict (profile_id, kind, ref) do update set read_through = excluded.read_through;
  perform set_config('request.jwt.claims', json_build_object('sub', v_m5, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_out := v_out || jsonb_build_object('mar_case_visible', public.can_see_request(v_case5),
    'mar_case_before', (select k.read_through = v_ans5 - interval '1 day' from public.inbox_marks k where k.kind = 'case' and k.ref = v_case5));
  j := public.inbox_read_all(null, null, jsonb_build_array(jsonb_build_object('id', v_case5, 'through', v_ans5)));
  v_out := v_out || jsonb_build_object('mar_cases', j->'cases', 'mar_skipped', j->'skipped',
    'mar_case_after_is_answer', (select k.read_through = v_ans5 from public.inbox_marks k where k.kind = 'case' and k.ref = v_case5));
  execute 'reset role';

  -- 2. Undo puts back the bound its removal replaced
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.inbox_hide('dm', v_o, true, v_t1);
  v_out := v_out || jsonb_build_object('undo_first_bound', (select k.hidden_through = v_t1 from public.inbox_marks k where k.kind = 'dm' and k.ref = v_o));
  perform public.inbox_hide('dm', v_o, true, v_t3);
  v_out := v_out || jsonb_build_object('undo_second_bound', (select k.hidden_through = v_t3 from public.inbox_marks k where k.kind = 'dm' and k.ref = v_o));
  perform public.inbox_hide('dm', v_o, false, v_t1);
  v_out := v_out || jsonb_build_object('undo_puts_back_first', (select k.hidden_through = v_t1 from public.inbox_marks k where k.kind = 'dm' and k.ref = v_o));
  perform public.inbox_hide('dm', v_o, false, v_t3);
  v_out := v_out || jsonb_build_object('undo_never_later', (select k.hidden_through = v_t1 from public.inbox_marks k where k.kind = 'dm' and k.ref = v_o));
  perform public.inbox_hide('dm', v_o, false, null);
  v_out := v_out || jsonb_build_object('undo_none_clears', (select k.hidden_through is null from public.inbox_marks k where k.kind = 'dm' and k.ref = v_o),
    'undo_left_read', (select count(*) from public.direct_messages x where x.sender_id = v_o and x.recipient_id = v_m and x.read_at is null and x.created_at <= v_t3));
  execute 'reset role';

  -- 3. a removal never stops short of the member's own newest part
  select count(*) into v_unread2 from public.direct_messages x where x.sender_id = v_o2 and x.recipient_id = v_m2 and x.read_at is null and x.created_at <= v_s;
  v_out := v_out || jsonb_build_object('own_newer_than_theirs', v_s > v_r, 'own_unread_before', v_unread2);
  perform set_config('request.jwt.claims', json_build_object('sub', v_m2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.inbox_hide('dm', v_o2, true, v_r);
  v_out := v_out || jsonb_build_object('own_dm_bound_is_own', (select k.hidden_through = v_s from public.inbox_marks k where k.kind = 'dm' and k.ref = v_o2),
    'own_dm_unread_after', (select count(*) from public.direct_messages x where x.sender_id = v_o2 and x.recipient_id = v_m2 and x.read_at is null and x.created_at <= v_s));
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_m3, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_out := v_out || jsonb_build_object('own_case_visible', public.can_see_request(v_case3), 'own_case_reply_after_filing', v_s3 > v_c3);
  perform public.inbox_hide('case', v_case3, true, v_c3);
  v_out := v_out || jsonb_build_object('own_case_bound_is_own', (select k.hidden_through = v_s3 from public.inbox_marks k where k.kind = 'case' and k.ref = v_case3),
    'own_case_read_to_own', (select k.read_through >= v_s3 from public.inbox_marks k where k.kind = 'case' and k.ref = v_case3));
  perform public.inbox_hide('case', v_case3, true, v_s3 + interval '1 second');
  v_out := v_out || jsonb_build_object('later_bound_kept', (select k.hidden_through = v_s3 + interval '1 second' from public.inbox_marks k where k.kind = 'case' and k.ref = v_case3));
  -- 4. an alert's removal and Undo, unchanged
  select x.id into v_a from public.notifications x where x.profile_id = v_m3 order by x.created_at desc limit 1;
  if v_a is not null then
    -- each door call is its own statement: a check in the same statement reads the row as it stood before the call
    v_out := v_out || jsonb_build_object('alert_hide', public.inbox_hide('alert', v_a, true));
    v_out := v_out || jsonb_build_object('alert_hidden_read', (select x.hidden_at is not null and x.read from public.notifications x where x.id = v_a));
    v_out := v_out || jsonb_build_object('alert_unhide', public.inbox_hide('alert', v_a, false));
    v_out := v_out || jsonb_build_object('alert_back_read', (select x.hidden_at is null and x.read from public.notifications x where x.id = v_a));
  end if;
  execute 'reset role';
  raise exception 'v5.55 bounds REHEARSAL A (rolled back): %', v_out;
end $probe$;

-- part B (run alone after the record, in place of A): a signed-out visitor removes an item; refused, uncaught
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public.inbox_hide('alert', gen_random_uuid(), true);
do $b$ begin raise exception 'v5.55 bounds REHEARSAL B: the door let a signed-out call through'; end $b$;
