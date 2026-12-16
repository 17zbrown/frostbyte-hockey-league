-- Rehearsal for sql/2026-12-13-inbox-hide-floor-v557.sql (written as v5.55; see its numbering note). The main session runs each part on production as ONE execute_sql
-- call: "begin;", the record's text from its "do $pre$" on (carried below byte for byte between the markers;
-- tools/inbox-read-hide-v557.test.cjs pins it), then that part's probe. Each part ends in an uncaught error, so everything
-- rolls back (part B ends in the door's refusal, and if the door ever let the call through, in a raise of its own), and
-- neither has an exception handler. Agents never run it. Part A builds its own messages, answers and alert inside the
-- transaction, an hour or two ahead of now() so they are the newest parts of their conversation and case (and two trade
-- requests, which two members withdraw), and picks its
-- members and rows by query, so this file names no member. Results are booleans only; they are recorded in the record's
-- REHEARSAL block. Each door call is its own statement, and each check after it another: in one statement a check reads a
-- row as it stood before the call.
begin;
-- >>> record
do $pre$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.inbox_hide(text, uuid, boolean, timestamptz)'::regprocedure)
     is distinct from '4d57c4ae986c77fa0636f2ce77e88b05' then
    raise exception 'v5.55 floor: inbox_hide is not the second record''s definition (sql/2026-12-13-inbox-hide-bounds-v555.sql)';
  end if;
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.withdraw_trade_request(uuid)'::regprocedure)
     is distinct from 'df9b41d2f1238f4ebe05973b4a9532b1' then
    raise exception 'v5.55 floor: withdraw_trade_request is not v5.06''s definition (sql/2026-12-03-fix-first-v506.sql)';
  end if;
end $pre$;

create or replace function public._inbox_case_answer_after(p_me uuid, p_case uuid, p_after timestamp with time zone)
 returns timestamp with time zone
 language sql
 stable
 set search_path to ''
as $function$
  /* v5.55 (third review of v5.55): the oldest answer to the member on a case that is newer than p_after and past their read
     mark (public.inbox_marks), or null. An answer is what js/inbox.js answers() calls one: a message in the case's thread
     from someone other than the member and the case's filer (a club filing another seat made is the club's), not a
     staff-only note and not deleted; or the decision with its statement, at decided_at. inbox_hide's floor stops before
     it, and withdraw_trade_request moves the member's read mark through their own withdrawal only when there is none.
     Internal: the doors that read it run as their owner, and no client calls it */
  select min(a.t) from (
      select m.created_at as t from public.action_messages m join public.action_requests r on r.id = m.request_id
       where m.request_id = p_case and m.author_id is distinct from p_me and m.author_id is distinct from r.profile_id
         and not coalesce(m.internal, false) and m.deleted_at is null
      union all
      select coalesce(r.decided_at, r.created_at) from public.action_requests r
       where r.id = p_case and coalesce(r.response, '') <> '' and r.status in ('resolved', 'denied')) a
   where a.t > p_after
     and a.t > coalesce((select k.read_through from public.inbox_marks k
                          where k.profile_id = p_me and k.kind = 'case' and k.ref = p_case), '-infinity')
$function$;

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
   Undo, the messages the first removal had cut.
   Third record of v5.55 (third review): that floor never passes a part the member has not read (a message from the other
   member still unread; on a case, an answer past their read mark or an alert about it unread). It stops a microsecond
   before the oldest one newer than p_through, which stays unread and keeps the item in view: a member's own message does
   not show they saw what came before it (one written through New message never shows the conversation), and the floor
   read and removed such a message unseen. And an Undo never sets a bound that does not stand: over none it leaves none
   (another device's Undo cleared it), so it can only put back, never remove more */
declare
  v_me uuid := (select auth.uid());
  v_through timestamptz := p_through;
  v_own timestamptz;
  v_unread timestamptz;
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
      /* the member's own newest part (their newest message in the conversation, or their newest reply on the case that the
         page shows: a staff-only note never is), and the oldest part newer than p_through that they have not read: a message
         from the other member still unread; on a case, an answer past their read mark (public._inbox_case_answer_after) or
         an alert about it still unread */
      if p_kind = 'dm' then
        select max(m.created_at) into v_own from public.direct_messages m
         where m.sender_id = v_me and m.recipient_id = p_ref and m.deleted_at is null;
        select min(m.created_at) into v_unread from public.direct_messages m
         where m.sender_id = p_ref and m.recipient_id = v_me and m.read_at is null and m.deleted_at is null and m.created_at > p_through;
      else
        select max(m.created_at) into v_own from public.action_messages m
         where m.request_id = p_ref and m.author_id = v_me and not coalesce(m.internal, false) and m.deleted_at is null;
        v_unread := least(public._inbox_case_answer_after(v_me, p_ref, p_through),
          (select min(x.created_at) from public.notifications x
            where x.profile_id = v_me and x.link_param = p_ref::text and not x.read and x.created_at > p_through));
      end if;
      /* never short of the member's own part, never past an unread one (it is newer than p_through, so the bound never
         falls below p_through); least() passes over a null: nothing unread leaves the member's own part */
      if v_own > p_through then
        v_through := least(v_own, v_unread - interval '1 microsecond');
      end if;
    end if;
    /* a removal keeps the later of two bounds (review of v5.55: a stale tab's removal stopped short of a stored one); an Undo
       puts back the one it names, never later than it stands, and with none named, or none standing, leaves none */
    insert into public.inbox_marks as k (profile_id, kind, ref, hidden_through, read_through)
    values (v_me, p_kind, p_ref, case when p_hide then v_through end, case when p_hide and p_kind = 'case' then v_through end)
    on conflict (profile_id, kind, ref) do update set
      hidden_through = case when p_hide then greatest(k.hidden_through, excluded.hidden_through)
                            when k.hidden_through is null or p_through is null then null
                            else least(k.hidden_through, p_through) end,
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

create or replace function public.withdraw_trade_request(p_request uuid) returns void
language plpgsql security definer set search_path to '' as $f$
declare v_uid uuid := auth.uid(); r public.action_requests; v_name text; v_answer timestamptz;
begin
  /* v5.06 (commissioner, 2026-12-03, "Yes, send all"; Rule 2.3): the player who filed a trade request may withdraw it while
     it is open. The withdrawal is its decision, with a statement saying so (guard_decision_statement), and the club's seats
     are told. Nothing else changes: a withdrawn request stays on the record */
  if v_uid is null then raise exception 'Sign in to withdraw a request.' using errcode = '42501'; end if;
  select * into r from public.action_requests where id = p_request for update;
  if r.id is null or r.profile_id is distinct from v_uid or r.type is distinct from 'trade_request' then
    raise exception 'Only the player who filed a trade request may withdraw it (Rule 2.3).' using errcode = '42501';
  end if;
  if r.status in ('resolved', 'denied') then
    raise exception 'This trade request is already decided, so there is nothing to withdraw.' using errcode = '22023';
  end if;
  /* v5.55 (third review of v5.55): an answer to the member they have not read, looked for before the withdrawal is made (the
     withdrawal is a decision, which public._inbox_case_answer_after counts) */
  v_answer := public._inbox_case_answer_after(v_uid, r.id, '-infinity');
  update public.action_requests
     set status = 'resolved', updated_at = now(),
         response = 'Withdrawn by the player on ' || to_char(now() at time zone 'America/New_York', 'FMMonth FMDD, YYYY, FMHH12:MI:SS AM') || ' ET (Rule 2.3).'
   where id = r.id;
  /* v5.55 (third review of v5.55): the withdrawal is the member's own decision, never news to them, so their read mark moves
     through it (public.inbox_marks, at decided_at, which stamp_case_decided has just set), unless an answer they have not
     read waits before it: that one stays news, and opening the case reads both. The Inbox counts a decision with its
     statement as an answer (js/inbox.js answers), so withdrawing lit the member's own case unread on every device */
  if v_answer is null then
    insert into public.inbox_marks as k (profile_id, kind, ref, read_through)
    select v_uid, 'case', q.id, q.decided_at from public.action_requests q where q.id = r.id and q.decided_at is not null
    on conflict (profile_id, kind, ref) do update set read_through = greatest(k.read_through, excluded.read_through), updated_at = now();
  end if;
  if r.team_id is not null and r.season_id = public.current_season_id() then
    select coalesce(nullif(gamertag, ''), 'A player') into v_name from public.profiles where id = v_uid;
    perform public.create_notification(x.seat, 'request', 'Trade request withdrawn', v_name || ' withdrew their trade request.', 'actions', r.id::text)
       from (select distinct s.seat from public.teams t, unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) s(seat)
              where t.id = r.team_id and s.seat is not null and s.seat <> v_uid) x;
  end if;
end $f$;

revoke all on function public._inbox_case_answer_after(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.inbox_hide(text, uuid, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.inbox_hide(text, uuid, boolean, timestamptz) to authenticated;
revoke all on function public.withdraw_trade_request(uuid) from public, anon, authenticated;
grant execute on function public.withdraw_trade_request(uuid) to authenticated;

-- self-checks: the new definitions are the live ones, with their grants and their empty search_path
do $chk$
declare
  v_fn regprocedure := 'public.inbox_hide(text, uuid, boolean, timestamptz)'::regprocedure;
  v_wd regprocedure := 'public.withdraw_trade_request(uuid)'::regprocedure;
  v_an regprocedure := 'public._inbox_case_answer_after(uuid, uuid, timestamptz)'::regprocedure;
begin
  if not exists (select 1 from pg_proc p where p.oid = v_fn and p.prosrc like '%v_unread%'
                 and p.prosrc like '%v_through := least(v_own, v_unread - interval ''1 microsecond'');%'
                 and p.prosrc like '%public._inbox_case_answer_after(v_me, p_ref, p_through)%'
                 and p.prosrc like '%when k.hidden_through is null or p_through is null then null%'
                 and p.prosrc like '%case when p_hide then v_through end, case when p_hide and p_kind = ''case'' then v_through end%'
                 and p.prosrc like '%m.created_at <= v_through%') then
    raise exception 'v5.55 floor check: inbox_hide is not the third record''s definition';
  end if;
  if not exists (select 1 from pg_proc p where p.oid = v_wd
                 and p.prosrc like '%v_answer := public._inbox_case_answer_after(v_uid, r.id, ''-infinity'');%update public.action_requests%'
                 and p.prosrc like '%if v_answer is null then%greatest(k.read_through, excluded.read_through)%'
                 and p.prosrc like '%Withdrawn by the player on%' and p.prosrc like '%Trade request withdrawn%') then
    raise exception 'v5.55 floor check: withdraw_trade_request is not the third record''s definition';
  end if;
  if not exists (select 1 from pg_proc p where p.oid = v_an and p.provolatile = 's' and not p.prosecdef
                 and p.prosrc like '%m.author_id is distinct from r.profile_id%' and p.prosrc like '%r.status in (''resolved'', ''denied'')%') then
    raise exception 'v5.55 floor check: _inbox_case_answer_after is not the third record''s definition';
  end if;
  if has_function_privilege('anon', v_fn, 'execute') or not has_function_privilege('authenticated', v_fn, 'execute')
     or has_function_privilege('anon', v_wd, 'execute') or not has_function_privilege('authenticated', v_wd, 'execute') then
    raise exception 'v5.55 floor check: inbox_hide or withdraw_trade_request is not granted to authenticated alone';
  end if;
  if has_function_privilege('anon', v_an, 'execute') or has_function_privilege('authenticated', v_an, 'execute') then
    raise exception 'v5.55 floor check: _inbox_case_answer_after is open to a client';
  end if;
  if exists (select 1 from pg_proc p where p.oid in (v_fn, v_wd, v_an) and p.proconfig is distinct from array['search_path=""']) then
    raise exception 'v5.55 floor check: a function lost its empty search_path';
  end if;
  if not (select bool_and(p.prosecdef) from pg_proc p where p.oid in (v_fn, v_wd)) then
    raise exception 'v5.55 floor check: inbox_hide or withdraw_trade_request is not SECURITY DEFINER';
  end if;
end $chk$;
-- <<< record

-- part A (run alone after the record)
do $probe$
declare
  v_out jsonb := '{}'::jsonb;
  v_a uuid; v_o uuid; v_t0 timestamptz := now() + interval '1 hour';
  v_case uuid; v_f uuid; v_x uuid; v_t1 timestamptz := now() + interval '2 hours'; v_al uuid;
  v_p1 uuid; v_p2 uuid; v_tr1 uuid; v_tr2 uuid;
begin
  -- a conversation: the pair of the newest message; a case: the newest filed, and a member other than its filer to answer it
  select x.recipient_id, x.sender_id into v_a, v_o from public.direct_messages x where x.deleted_at is null order by x.created_at desc limit 1;
  select r.id, r.profile_id into v_case, v_f from public.action_requests r order by r.created_at desc limit 1;
  select p.id into v_x from public.profiles p where p.id <> v_f and p.id <> v_a order by p.created_at limit 1;
  if v_a is null or v_case is null or v_x is null then
    raise exception 'v5.55 floor REHEARSAL A: the probe''s rows are not there (a conversation %, a case %, an answerer %)', v_a is not null, v_case is not null, v_x is not null;
  end if;
  v_out := v_out || jsonb_build_object('dm_no_bound_before', not exists (select 1 from public.inbox_marks k where k.profile_id = v_a and k.kind = 'dm' and k.ref = v_o and k.hidden_through is not null));
  insert into public.direct_messages (sender_id, recipient_id, body, created_at, read_at) values
    (v_o, v_a, 'v5.55 rehearsal m1', v_t0, now()),
    (v_o, v_a, 'v5.55 rehearsal u2', v_t0 + interval '1 second', null),
    (v_a, v_o, 'v5.55 rehearsal r3', v_t0 + interval '2 seconds', null);

  -- 1. the other member's message unread between what the page showed and the member's own reply: the bound stops a
  --    microsecond before it, and it stays unread
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.inbox_hide('dm', v_o, true, v_t0);
  execute 'reset role';
  v_out := v_out || jsonb_build_object(
    'dm_cap_bound', (select k.hidden_through = v_t0 + interval '1 second' - interval '1 microsecond' from public.inbox_marks k where k.profile_id = v_a and k.kind = 'dm' and k.ref = v_o),
    'dm_cap_unread_kept', (select x.read_at is null from public.direct_messages x where x.sender_id = v_o and x.recipient_id = v_a and x.created_at = v_t0 + interval '1 second'));

  -- 2. that message read (on another device): the member's own reply stands, as the second record has it
  update public.direct_messages x set read_at = now() where x.sender_id = v_o and x.recipient_id = v_a and x.created_at = v_t0 + interval '1 second';
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.inbox_hide('dm', v_o, true, v_t0);
  execute 'reset role';
  v_out := v_out || jsonb_build_object('dm_floor_own_when_read', (select k.hidden_through = v_t0 + interval '2 seconds' from public.inbox_marks k where k.profile_id = v_a and k.kind = 'dm' and k.ref = v_o));

  -- 3. Undo naming the earlier bound puts it back; 4. Undo naming none clears it, and an Undo naming a bound over none
  --    leaves none; 5. an Undo for an item with no mark row writes a row with no bound
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.inbox_hide('dm', v_o, false, v_t0 + interval '1 second' - interval '1 microsecond');
  execute 'reset role';
  v_out := v_out || jsonb_build_object('undo_puts_back', (select k.hidden_through = v_t0 + interval '1 second' - interval '1 microsecond' from public.inbox_marks k where k.profile_id = v_a and k.kind = 'dm' and k.ref = v_o));
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.inbox_hide('dm', v_o, false, null);
  execute 'reset role';
  v_out := v_out || jsonb_build_object('undo_none_clears', (select k.hidden_through is null from public.inbox_marks k where k.profile_id = v_a and k.kind = 'dm' and k.ref = v_o));
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.inbox_hide('dm', v_o, false, v_t0);
  execute 'reset role';
  v_out := v_out || jsonb_build_object('undo_over_none_leaves_none', (select k.hidden_through is null from public.inbox_marks k where k.profile_id = v_a and k.kind = 'dm' and k.ref = v_o));
  delete from public.inbox_marks k where k.profile_id = v_a and k.kind = 'dm' and k.ref = v_o;
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.inbox_hide('dm', v_o, false, v_t0);
  execute 'reset role';
  v_out := v_out || jsonb_build_object('undo_no_row_no_bound', (select count(*) = 1 and bool_and(k.hidden_through is null) from public.inbox_marks k where k.profile_id = v_a and k.kind = 'dm' and k.ref = v_o));

  -- 6. no own part newer than what the page showed: its bound stands
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.inbox_hide('dm', v_o, true, v_t0 + interval '3 seconds');
  execute 'reset role';
  v_out := v_out || jsonb_build_object('dm_no_own_newer_keeps_bound', (select k.hidden_through = v_t0 + interval '3 seconds' from public.inbox_marks k where k.profile_id = v_a and k.kind = 'dm' and k.ref = v_o));

  -- 7. a case: an answer past the filer's read mark, before their own reply: the bound and the read stop a microsecond before it
  insert into public.action_messages (request_id, author_id, body, created_at) values (v_case, v_x, 'v5.55 rehearsal answer', v_t1 + interval '1 second');
  insert into public.action_messages (request_id, author_id, body, created_at) values (v_case, v_f, 'v5.55 rehearsal reply', v_t1 + interval '2 seconds');
  insert into public.inbox_marks as k (profile_id, kind, ref, read_through) values (v_f, 'case', v_case, v_t1)
    on conflict (profile_id, kind, ref) do update set read_through = excluded.read_through, hidden_through = null;
  perform set_config('request.jwt.claims', json_build_object('sub', v_f, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_out := v_out || jsonb_build_object('case_visible', public.can_see_request(v_case));
  perform public.inbox_hide('case', v_case, true, v_t1);
  execute 'reset role';
  v_out := v_out || jsonb_build_object(
    'case_cap_bound', (select k.hidden_through = v_t1 + interval '1 second' - interval '1 microsecond' from public.inbox_marks k where k.profile_id = v_f and k.kind = 'case' and k.ref = v_case),
    'case_cap_read', (select k.read_through = v_t1 + interval '1 second' - interval '1 microsecond' from public.inbox_marks k where k.profile_id = v_f and k.kind = 'case' and k.ref = v_case));

  -- 8. that answer read (the mark past it): the filer's own reply stands
  update public.inbox_marks k set read_through = v_t1 + interval '1 second' where k.profile_id = v_f and k.kind = 'case' and k.ref = v_case;
  perform set_config('request.jwt.claims', json_build_object('sub', v_f, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.inbox_hide('case', v_case, true, v_t1);
  execute 'reset role';
  v_out := v_out || jsonb_build_object('case_floor_own_when_read', (select k.hidden_through = v_t1 + interval '2 seconds' from public.inbox_marks k where k.profile_id = v_f and k.kind = 'case' and k.ref = v_case));

  -- 9. an alert about the case still unread, before the filer's next reply: the bound stops a microsecond before it, and it
  --    stays unread
  insert into public.notifications (profile_id, type, title, body, link_view, link_param, created_at)
    values (v_f, 'action_reply', 'v5.55 rehearsal', 'v5.55 rehearsal', 'actions', v_case::text, v_t1 + interval '3 seconds') returning id into v_al;
  insert into public.action_messages (request_id, author_id, body, created_at) values (v_case, v_f, 'v5.55 rehearsal reply 2', v_t1 + interval '4 seconds');
  perform set_config('request.jwt.claims', json_build_object('sub', v_f, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.inbox_hide('case', v_case, true, v_t1 + interval '2 seconds');
  execute 'reset role';
  v_out := v_out || jsonb_build_object(
    'case_alert_cap_bound', (select k.hidden_through = v_t1 + interval '3 seconds' - interval '1 microsecond' from public.inbox_marks k where k.profile_id = v_f and k.kind = 'case' and k.ref = v_case),
    'case_alert_kept_unread', (select not x.read from public.notifications x where x.id = v_al));

  -- 10. an alert's removal and Undo, unchanged
  perform set_config('request.jwt.claims', json_build_object('sub', v_f, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_out := v_out || jsonb_build_object('alert_hide', public.inbox_hide('alert', v_al, true));
  v_out := v_out || jsonb_build_object('alert_hidden_read', (select x.hidden_at is not null and x.read from public.notifications x where x.id = v_al));
  v_out := v_out || jsonb_build_object('alert_unhide', public.inbox_hide('alert', v_al, false));
  v_out := v_out || jsonb_build_object('alert_back_read', (select x.hidden_at is null and x.read from public.notifications x where x.id = v_al));
  execute 'reset role';
  -- 11. a member withdraws their own trade request with no answer waiting: their read mark moves through the withdrawal, so
  --     it is no answer to them. 12. With an answer waiting unread, the mark stays and the case stays news. Both requests are
  --     filed here with no session, as the table's owner (guard_case_insert lets that through as written), by two members
  --     other than the ones above
  select p.id into v_p1 from public.profiles p where p.deleted_at is null and not coalesce(p.banned, false)
     and p.id not in (v_a, v_o, v_f, v_x) order by p.created_at limit 1;
  select p.id into v_p2 from public.profiles p where p.deleted_at is null and not coalesce(p.banned, false)
     and p.id not in (v_a, v_o, v_f, v_x, v_p1) order by p.created_at limit 1;
  perform set_config('request.jwt.claims', '', true);
  insert into public.action_requests (profile_id, type, route, status, subject, details, team_id, season_id)
    values (v_p1, 'trade_request', 'manager', 'open', 'v5.55 rehearsal', 'v5.55 rehearsal', public._club_this_season(v_p1), public.current_season_id())
    returning id into v_tr1;
  insert into public.action_requests (profile_id, type, route, status, subject, details, team_id, season_id)
    values (v_p2, 'trade_request', 'manager', 'open', 'v5.55 rehearsal', 'v5.55 rehearsal', public._club_this_season(v_p2), public.current_season_id())
    returning id into v_tr2;
  insert into public.action_messages (request_id, author_id, body) values (v_tr2, v_x, 'v5.55 rehearsal answer');
  perform set_config('request.jwt.claims', json_build_object('sub', v_p1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.withdraw_trade_request(v_tr1);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_p2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.withdraw_trade_request(v_tr2);
  execute 'reset role';
  v_out := v_out || jsonb_build_object(
    'withdraw_marks_read', (select k.read_through = q.decided_at and q.status = 'resolved' from public.inbox_marks k join public.action_requests q on q.id = k.ref
                             where k.profile_id = v_p1 and k.kind = 'case' and k.ref = v_tr1),
    'withdraw_no_answer_left', public._inbox_case_answer_after(v_p1, v_tr1, '-infinity') is null,
    'withdraw_answer_waiting_no_mark', not exists (select 1 from public.inbox_marks k where k.profile_id = v_p2 and k.kind = 'case' and k.ref = v_tr2 and k.read_through is not null),
    'withdraw_answer_still_news', public._inbox_case_answer_after(v_p2, v_tr2, '-infinity') is not null,
    'withdraw_both_resolved', (select count(*) = 2 from public.action_requests q where q.id in (v_tr1, v_tr2) and q.status = 'resolved' and q.decided_at is not null),
    'answer_helper_closed', not has_function_privilege('authenticated', 'public._inbox_case_answer_after(uuid, uuid, timestamptz)'::regprocedure, 'execute'));
  raise exception 'v5.55 floor REHEARSAL A (rolled back): %', v_out;
end $probe$;

-- part B (run alone after the record, in place of A): a signed-out visitor removes an item; refused, uncaught
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public.inbox_hide('alert', gen_random_uuid(), true);
do $b$ begin raise exception 'v5.55 floor REHEARSAL B: the door let a signed-out call through'; end $b$;
