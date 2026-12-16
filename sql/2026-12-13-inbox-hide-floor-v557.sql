-- Numbering: written and applied as v5.55 (migration v555_inbox_hide_floor); a parallel change shipped as v5.55 first (the
-- Discord automation's run report) and another as v5.56 (the weekly availability reminder), so this ships as
-- v5.57. The body below is exactly what was applied, so its comments and messages still say v5.55 and name
-- the records by their v555 file names.
-- v5.57 (2026-12-13), third record: a removal from the Inbox never reads a part the member has not seen, an Undo never sets a
-- bound that does not stand, and a member's own withdrawal is never shown to them as an answer. Commissioner, 2026-12-13:
-- "Fix the site inbox and allow messages to be deleted from view ... Can you double check the inbox functions to make sure
-- it works properly?" sql/2026-12-13-inbox-read-hide-v557.sql (v555_inbox_read_hide) made the doors and
-- sql/2026-12-13-inbox-hide-bounds-v557.sql (v555_inbox_hide_bounds) gave public.inbox_hide its floor and its Undo bound; a
-- third review of v5.57, before the page shipped, found three ways the league still did more than the member asked:
--   1. The floor (a removal never stops short of the member's own newest part) passed messages the member had not read. A
--      member's own message does not show they saw what came before it: one written through New message (js/flows.js, a
--      bare form) never shows the conversation, and an open sheet is not drawn again when a message arrives. So with an
--      open conversation showing the other member's 12:01 message, their 12:02 message unread, and the member's own 12:03
--      reply sent from their phone, Remove from the open sheet (which the page sends up to 12:01, saying "Something newer
--      arrived, so it stays in your Inbox") stored 12:03 and read the 12:02 message: the conversation left every device
--      and that message was never shown anywhere. Now the floor stops a microsecond before the oldest part newer than
--      p_through that the member has not read (a message from the other member still unread; on a case, an answer past
--      their read mark, or an alert about it unread), which stays unread and keeps the item in view. With nothing unread
--      before it, the member's own part stands, as the second record has it (a reply sent from the phone after reading
--      everything there no longer brings the conversation straight back).
--   2. An Undo over no bound set one: least() passes over a null, so an Undo naming 12:02, landing after another device's
--      Undo had cleared the bound, removed 12:02 and everything before it again, though the member had undone both
--      removals. Now an Undo over none leaves none, and an Undo for an item with no mark row writes a row with no bound
--      (the second record's accepted limit, a bound written by an Undo, is gone with it).
--   3. Withdrawing a trade request (withdraw_trade_request, Rule 2.3) is the request's decision, and the Inbox counts a
--      decision with its statement as an answer (js/inbox.js answeredAt), so the member's own withdrawal lit their case
--      unread on every device. The withdrawal now moves the member's read mark through it, in the same transaction, unless
--      an answer they have not read waits before it (that one stays news, and opening the case reads both).
-- The answer definition the floor and the withdrawal read is written once, public._inbox_case_answer_after (the page's own
-- copy is js/inbox.js answers). An alert's removal and Undo, the refusals, the read an Undo leaves (read), the withdrawal's
-- statement and the seats' notice, the grants and the empty search_path are as before (create or replace keeps the
-- grants; they are stated again below). The page's half is js/inbox.js: applyLocal draws the same floor, so the page says
-- what the league stores. Rule 1.3 already says a removed item returns when something newer arrives; Rule 2.3 is unchanged.
--
-- The second record's REHEARSAL notes said its case probe was "a case whose newest reply is its filer's own"; the probe took
-- the case holding the newest filer reply across all cases and did not check for a later reply from anyone else. The bounds
-- it proved hold either way. The probes below build their own rows inside the rolled-back transaction, so each one tests the
-- state it names.
--
-- Undo (a draft, not applied): run the inbox_hide definition in sql/2026-12-13-inbox-hide-bounds-v557.sql and the
-- withdraw_trade_request definition in sql/2026-12-03-fix-first-v506.sql again, then drop public._inbox_case_answer_after.
--
-- REHEARSAL (production, the evening of 2026-12-13 Eastern; sql/2026-12-13-inbox-hide-floor-v557.rehearsal.sql). Each part
-- was one transaction ended by an uncaught error, so all of it rolled back, and no message, alert or post left:
--   part A: the record's anchors held, its three definitions went in and its self-checks passed; then 25 checks on rows the
--     probe built, every one true. A conversation with the other member's message unread between what the page showed and
--     the member's own reply: the bound stopped a microsecond before it and it stayed unread (dm_cap_bound,
--     dm_cap_unread_kept). With that message read, the member's own reply stood (dm_floor_own_when_read). Undo naming the
--     earlier bound put it back, Undo naming none cleared it, an Undo naming a bound over none left none, and an Undo with
--     no mark row wrote a row with no bound (undo_puts_back, undo_none_clears, undo_over_none_leaves_none,
--     undo_no_row_no_bound). No own part newer than the page's bound: that bound stood (dm_no_own_newer_keeps_bound). A case
--     (can_see_request true) with an answer past the filer's read mark before their reply: the bound and the read mark
--     stopped a microsecond before it (case_cap_bound, case_cap_read); with it read, the reply stood
--     (case_floor_own_when_read); an alert about the case unread before the next reply stopped the bound and stayed unread
--     (case_alert_cap_bound, case_alert_kept_unread). An alert's removal and Undo answered 1 each and left it read and back
--     (alert_hidden_read, alert_back_read). Two trade requests filed in the probe and withdrawn by their filers: with no
--     answer waiting, the read mark moved to decided_at and no answer was left (withdraw_marks_read,
--     withdraw_no_answer_left); with an answer waiting unread, no read mark was written and the answer stayed news
--     (withdraw_answer_waiting_no_mark, withdraw_answer_still_news); both resolved with decided_at set
--     (withdraw_both_resolved). public._inbox_case_answer_after is closed to authenticated (answer_helper_closed).
--   part B (run with the record's anchors, the helper and the grants as written here; the two doors' bodies change nothing
--     a refused call reaches): a signed-out call of inbox_hide was refused, 42501 permission denied for function inbox_hide.

-- the live definitions are the second record's inbox_hide and v5.06's withdraw_trade_request (md5 of their text, read
-- 2026-12-13): this record replaces only what it has read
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
