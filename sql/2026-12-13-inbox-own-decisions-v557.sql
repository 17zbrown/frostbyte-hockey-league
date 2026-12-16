-- Numbering: written and applied as v5.56 (migration v556_inbox_own_decisions); a parallel change shipped as v5.56 first (the
-- weekly availability reminder), so this ships as v5.57. The body below is exactly what was applied, so its
-- comments and messages still say v5.56 and name the records by their v556 file names.
-- v5.57 (2026-12-13), fourth record: a decision a member made on their own case is never shown to them as an answer, and no
-- member can date a message. Commissioner, 2026-12-13: "Fix the site inbox and allow messages to be deleted from view ...
-- Can you double check the inbox functions to make sure it works properly?" sql/2026-12-13-inbox-read-hide-v557.sql,
-- sql/2026-12-13-inbox-hide-bounds-v557.sql and sql/2026-12-13-inbox-hide-floor-v557.sql (applied as v555_inbox_read_hide,
-- v555_inbox_hide_bounds and v555_inbox_hide_floor; see their numbering notes) made the doors, the removal's floor and its
-- Undo bound. A fourth review of v5.57, before the page shipped, found:
--   1. The third record's withdrawal read mark missed a withdrawal made with an answer waiting unread. The member's open
--      sheet on the phone drawn at 20:00:01, the front office's reply at 20:00:05 (an open sheet is not drawn again) and
--      Withdraw pressed at 20:00:30: no mark was written (the reply was unread), opening the case on the desktop read
--      through 20:00:05, and the next read brought in the withdrawal at 20:00:30, which the Inbox counts as an answer. The
--      case showed "New answer" on every device, its only unread answer the member's own withdrawal, and a case they had
--      removed came back. The mark could also read unseen a reply committed during the withdrawal with an earlier time.
--      Now the league records who made each decision (action_requests.decided_by, stamped by stamp_case_decided with the
--      caller's account as it stamps decided_at, none for a job; no client writes it), and a decision the member or the
--      filer made is never an answer to them, as their own messages never are (public._inbox_case_answer_after, and
--      js/inbox.js answers, its page copy). It is the member's own part of the case (inbox_hide's floor), and the
--      withdrawal moves no read mark. A trade request withdrawn before this record names its player (the backfill below).
--   2. A member could date a message. dm_insert and am_insert check who sends it, not when, and the API roles may insert
--      created_at (and, on a direct message, read_at). A message dated 2099 sat on top of the recipient's Inbox; removing
--      it stored a bound in 2099, which cut every later message in the conversation from view and from the bell for good.
--      An answer dated 2099 on a case made the member's opening of it read every later answer and the decision unseen,
--      and a message dated before a decision joined the record Rule 1.3 keeps. Now _message_insert_clean dates every
--      message an API role writes (now(), the column's default) and leaves a new direct message unread. A door that runs
--      as its owner, and a job, keep the dates they write: none writes one today (answer_checkin, decide_position_change
--      and discipline_from_case leave the default), and the rehearsals date their own rows as the owner.
--   3. Accepted, not fixed: two devices undoing removals of one conversation inside the Realtime lag can cut it again (the
--      shortcut marker in inbox_hide). The third record's header said an Undo "can only put back, never remove more";
--      inbox_hide's comment now says what it does.
-- What it does not change: every door's refusals and messages, the read a removal makes, an alert's removal and Undo, and
-- a staffer's, a front office's or a job's decision, which is an answer to the member as before (decided_by names the
-- staffer or is null; neither is the member or the filer).
--
-- REHEARSAL (production, 2026-12-13, sql/2026-12-13-inbox-own-decisions-v557.rehearsal.sql; each part one transaction ending
-- in an uncaught error, so nothing stayed):
--   A (setup, record, probe): all 20 checks true. backfill_withdrawn (a trade request withdrawn under the third record's
--     door names its player), insert_sets_no_decider, dm_dated_by_league (a direct message an API role dated 2099 and marked
--     read was stored at now(), unread), am_dated_by_league, owner_keeps_date, service_keeps_date, withdrawal_names_member,
--     withdrawal_moves_no_mark, withdrawal_no_answer, filer_decision_no_answer_to_other, answer_waiting_stays_news,
--     read_through_answer_nothing_news, remove_reaches_own_withdrawal (the fourth review's case: the removal stored the
--     withdrawal's own time, so the case left for good), decision_names_decider, decision_is_answer,
--     later_change_keeps_decider, decider_not_writable, reopen_keeps_decider, job_decision_names_no_one,
--     internal_fns_closed. The record's own self-checks passed on the way.
--   B (record, then a signed-out call): "permission denied for function withdraw_trade_request" (42501), uncaught.
--
-- Applied as migration v556_inbox_own_decisions; tools/sql/grant-audit.sql returned zero rows after it.

do $pre$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.inbox_hide(text, uuid, boolean, timestamptz)'::regprocedure)
     is distinct from '5b9f5a42b4dd29361f114b5ae74c568a' then
    raise exception 'v5.56 own decisions: inbox_hide is not the third record''s definition (sql/2026-12-13-inbox-hide-floor-v556.sql)';
  end if;
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public._inbox_case_answer_after(uuid, uuid, timestamptz)'::regprocedure)
     is distinct from '1ae01fd6cb9fec86175170ce4fe8f6c0' then
    raise exception 'v5.56 own decisions: _inbox_case_answer_after is not the third record''s definition (sql/2026-12-13-inbox-hide-floor-v556.sql)';
  end if;
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.withdraw_trade_request(uuid)'::regprocedure)
     is distinct from 'd276aefa6109cd0ee046d1cd6c8c0847' then
    raise exception 'v5.56 own decisions: withdraw_trade_request is not the third record''s definition (sql/2026-12-13-inbox-hide-floor-v556.sql)';
  end if;
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.stamp_case_decided()'::regprocedure)
     is distinct from '617d75c0f38457ab9f8ac4418c2ded05' then
    raise exception 'v5.56 own decisions: stamp_case_decided is not v5.09''s definition (sql/2026-12-03-cases-and-desk-v509.sql)';
  end if;
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public._message_insert_clean()'::regprocedure)
     is distinct from '44698694da7774aa3addde38babcf0b3' then
    raise exception 'v5.56 own decisions: _message_insert_clean is not v4.56''s definition (sql/2026-11-23-message-edit-delete-v456.sql)';
  end if;
  if exists (select 1 from pg_attribute a where a.attrelid = 'public.action_requests'::regclass and a.attname = 'decided_by' and not a.attisdropped) then
    raise exception 'v5.56 own decisions: action_requests already has decided_by';
  end if;
end $pre$;

-- 1. who made each decision
alter table public.action_requests add column decided_by uuid references public.profiles(id) on delete set null;
comment on column public.action_requests.decided_by is
  'v5.56 (fourth review of v5.56): the account that made the last decision on a filing (the member withdrawing their own request, a staffer, a front office), stamped by stamp_case_decided with decided_at; null for a job, before any decision, and for a decision made before v5.56 other than a withdrawal. No client writes it. A decision the member or the filer made is never an answer to them (public._inbox_case_answer_after, js/inbox.js answers).';

-- a trade request its player withdrew (withdraw_trade_request, v5.06) is that player's own decision. This runs before
-- stamp_case_decided is replaced below: the v5.09 trigger leaves the new column as the update writes it, the guards let an
-- update with no session through, and guard_decision_statement does not fire (neither status nor response changes)
update public.action_requests r set decided_by = r.profile_id
 where r.type = 'trade_request' and r.status = 'resolved' and r.response like 'Withdrawn by the player on %' and r.decided_by is null;

create or replace function public.stamp_case_decided()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  /* v5.01 (commissioner, 2026-12-02, ruling R8; review of v4.93, audit-thread-privacy 8): a filing's decision is stamped
     once it is made and kept through a reopen, so the messages written before it stay the record (Rule 1.3 paragraph 5) */
  /* v5.56 (fourth review of v5.56): and who made it (decided_by): the account of the call that moved the status
     (auth.uid(): the member withdrawing their own request, a staffer, a front office), none for a job. Stamped here or kept,
     like decided_at, so no client writes it. The Inbox never shows a member a decision they or the filer made as an
     answer (public._inbox_case_answer_after) */
  if tg_op = 'INSERT' then
    new.decided_at := null;
    new.last_decision := null;
    new.decided_by := null;
  elsif new.status in ('resolved', 'denied') and old.status is distinct from new.status then
    new.decided_at := now();
    new.last_decision := new.status;   /* v5.09 (ruling R4): the decision itself, kept through a reopen */
    new.decided_by := (select auth.uid());
  else
    new.decided_at := old.decided_at;
    new.last_decision := old.last_decision;
    new.decided_by := old.decided_by;
  end if;
  return new;
end $function$;

-- 2. the league dates every message a page writes
create or replace function public._message_insert_clean()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
/* v4.56: a message is born unedited and undeleted. Only edit_message and delete_message set these. */
begin
  new.edited_at := null; new.deleted_at := null; new.deleted_by := null;
  /* v5.56 (fourth review of v5.56): and the league dates it. An API role (anon, authenticated: a page writing the row itself)
     never sets when a message was sent, nor marks a new direct message read. dm_insert and am_insert check who sends it, not
     when: a message dated 2099 sat on top of the recipient's Inbox and, removed, cut every later message from view for good
     (inbox_hide stored a bound in 2099), and one dated before a decision joined the record Rule 1.3 keeps. A door that runs
     as its owner, and a job, keep the dates they write. INVOKER on purpose: current_user is then the role that wrote the
     row (the record's self-check holds it) */
  if current_user in ('anon', 'authenticated') then
    new.created_at := now();
    if tg_table_name = 'direct_messages' then new.read_at := null; end if;
  end if;
  return new;
end $function$;

-- 3. a decision the member or the filer made is theirs, never an answer
create or replace function public._inbox_case_answer_after(p_me uuid, p_case uuid, p_after timestamp with time zone)
 returns timestamp with time zone
 language sql
 stable
 set search_path to ''
as $function$
  /* v5.56 (third review of v5.56): the oldest answer to the member on a case that is newer than p_after and past their read
     mark (public.inbox_marks), or null. An answer is what js/inbox.js answers() calls one: a message in the case's thread
     from someone other than the member and the case's filer (a club filing another seat made is the club's), not a
     staff-only note and not deleted; or the decision with its statement, at decided_at. inbox_hide's floor stops before it.
     v5.56 (fourth review of v5.56): a decision the member or the filer made (decided_by: a withdrawal) is theirs, as their
     messages are, never an answer; withdraw_trade_request no longer moves the member's read mark through it.
     Internal: the doors that read it run as their owner, and no client calls it */
  select min(a.t) from (
      select m.created_at as t from public.action_messages m join public.action_requests r on r.id = m.request_id
       where m.request_id = p_case and m.author_id is distinct from p_me and m.author_id is distinct from r.profile_id
         and not coalesce(m.internal, false) and m.deleted_at is null
      union all
      select coalesce(r.decided_at, r.created_at) from public.action_requests r
       where r.id = p_case and coalesce(r.response, '') <> '' and r.status in ('resolved', 'denied')
         and r.decided_by is distinct from p_me and r.decided_by is distinct from r.profile_id) a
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
/* v5.56: removes one Inbox item from its owner's view (p_hide true), or puts it back (false: the page's Undo). Removing an
   item marks what it holds read, so a removed item never lights the bell; putting it back leaves it read. A conversation or
   a case is removed up to p_through, the newest item the page showed: anything newer brings it back. Answers 1, or raises.
   Second record of v5.56 (second review): a removal never stops short of the member's own newest part of the item, which is
   never news to them (a tab that had not heard the member's own reply from another device removed up to an older part, and
   the reply brought the item straight back); and an Undo puts back the bound its removal replaced (p_through, sent back by
   the page; none clears it), never a later one. It always cleared it, so a conversation removed a second time showed, after
   Undo, the messages the first removal had cut.
   Third record of v5.56 (third review): that floor never passes a part the member has not read (a message from the other
   member still unread; on a case, an answer past their read mark or an alert about it unread). It stops a microsecond
   before the oldest one newer than p_through, which stays unread and keeps the item in view: a member's own message does
   not show they saw what came before it (one written through New message never shows the conversation), and the floor
   read and removed such a message unseen. And an Undo over no bound leaves none (another device's Undo cleared it).
   Fourth record of v5.56 (fourth review): a decision the member made on a case (their own withdrawal, decided_by) is their
   own part, as their reply is, and never an answer. The third record said an Undo "can only put back, never remove more":
   an Undo puts back the bound its page held before the removal, so over a bound another device's Undo cleared, which that
   page had not heard yet, it puts the cleared bound back (the shortcut below) */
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
      /* the member's own newest part (their newest message in the conversation; on the case, their newest reply that the
         page shows, a staff-only note never is, or a decision they made on it), and the oldest part newer than p_through
         that they have not read: a message from the other member still unread; on a case, an answer past their read mark
         (public._inbox_case_answer_after) or an alert about it still unread */
      if p_kind = 'dm' then
        select max(m.created_at) into v_own from public.direct_messages m
         where m.sender_id = v_me and m.recipient_id = p_ref and m.deleted_at is null;
        select min(m.created_at) into v_unread from public.direct_messages m
         where m.sender_id = p_ref and m.recipient_id = v_me and m.read_at is null and m.deleted_at is null and m.created_at > p_through;
      else
        select max(m.created_at) into v_own from public.action_messages m
         where m.request_id = p_ref and m.author_id = v_me and not coalesce(m.internal, false) and m.deleted_at is null;
        /* v5.56 (fourth review of v5.56): a decision the member made on it (their own withdrawal) is their own part too */
        v_own := greatest(v_own, (select r.decided_at from public.action_requests r where r.id = p_ref and r.decided_by = v_me));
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
    /* a removal keeps the later of two bounds (review of v5.56: a stale tab's removal stopped short of a stored one); an Undo
       puts back the one it names, never later than it stands, and with none named, or none standing, leaves none */
    -- shortcut: an Undo names the bound its page held before the removal (p_through), so when another device's Undo cleared
    -- that bound and this page's removal landed before the page heard it, this Undo puts the cleared bound back (two devices
    -- inside the Realtime lag; fourth review of v5.56). Make the Undo a compare-and-swap on the bound its removal stored
    -- (inbox_hide answering it) if a conversation is ever reported cut again after both Undos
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
declare v_uid uuid := auth.uid(); r public.action_requests; v_name text;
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
  update public.action_requests
     set status = 'resolved', updated_at = now(),
         response = 'Withdrawn by the player on ' || to_char(now() at time zone 'America/New_York', 'FMMonth FMDD, YYYY, FMHH12:MI:SS AM') || ' ET (Rule 2.3).'
   where id = r.id;
  /* v5.56 (fourth review of v5.56): the withdrawal is the member's own decision (stamp_case_decided records decided_by),
     which the Inbox never shows them as an answer, so it moves no read mark. The third record of v5.56 moved their read
     mark through it unless an answer waited unread: with one waiting, opening the case on another device read through the
     answer and the withdrawal then lit the case unread on every device, and the mark could read unseen a reply committed
     during the withdrawal with an earlier time */
  if r.team_id is not null and r.season_id = public.current_season_id() then
    select coalesce(nullif(gamertag, ''), 'A player') into v_name from public.profiles where id = v_uid;
    perform public.create_notification(x.seat, 'request', 'Trade request withdrawn', v_name || ' withdrew their trade request.', 'actions', r.id::text)
       from (select distinct s.seat from public.teams t, unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) s(seat)
              where t.id = r.team_id and s.seat is not null and s.seat <> v_uid) x;
  end if;
end $f$;

revoke all on function public.stamp_case_decided() from public, anon, authenticated;
revoke all on function public._message_insert_clean() from public, anon, authenticated;
revoke all on function public._inbox_case_answer_after(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.inbox_hide(text, uuid, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.inbox_hide(text, uuid, boolean, timestamptz) to authenticated;
revoke all on function public.withdraw_trade_request(uuid) from public, anon, authenticated;
grant execute on function public.withdraw_trade_request(uuid) to authenticated;

-- self-checks: the column, the backfill, the new definitions with their triggers, grants and empty search_path
do $chk$
declare
  v_fn regprocedure := 'public.inbox_hide(text, uuid, boolean, timestamptz)'::regprocedure;
  v_wd regprocedure := 'public.withdraw_trade_request(uuid)'::regprocedure;
  v_an regprocedure := 'public._inbox_case_answer_after(uuid, uuid, timestamptz)'::regprocedure;
  v_st regprocedure := 'public.stamp_case_decided()'::regprocedure;
  v_mc regprocedure := 'public._message_insert_clean()'::regprocedure;
begin
  if not exists (select 1 from pg_attribute a where a.attrelid = 'public.action_requests'::regclass and a.attname = 'decided_by'
                 and a.atttypid = 'uuid'::regtype and not a.attisdropped)
     or not exists (select 1 from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
                    where c.conrelid = 'public.action_requests'::regclass and c.contype = 'f' and a.attname = 'decided_by'
                      and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'n') then
    raise exception 'v5.56 own decisions check: action_requests.decided_by is not a uuid naming a profile (on delete set null)';
  end if;
  if exists (select 1 from public.action_requests r where r.type = 'trade_request' and r.status = 'resolved'
             and r.response like 'Withdrawn by the player on %' and r.decided_by is distinct from r.profile_id) then
    raise exception 'v5.56 own decisions check: a withdrawn trade request does not name its player as its decider';
  end if;
  if not exists (select 1 from pg_proc p where p.oid = v_st and p.prosecdef
                 and p.prosrc like '%new.decided_by := null;%new.decided_by := (select auth.uid());%new.decided_by := old.decided_by;%'
                 and p.prosrc like '%ruling R8%' and p.prosrc like '%v5.09 (ruling R4)%') then
    raise exception 'v5.56 own decisions check: stamp_case_decided is not this record''s definition';
  end if;
  if not exists (select 1 from pg_proc p where p.oid = v_mc and not p.prosecdef
                 and p.prosrc like '%new.edited_at := null; new.deleted_at := null; new.deleted_by := null;%'
                 and p.prosrc like '%if current_user in (''anon'', ''authenticated'') then%new.created_at := now();%if tg_table_name = ''direct_messages'' then new.read_at := null; end if;%') then
    raise exception 'v5.56 own decisions check: _message_insert_clean is not this record''s definition, or is not INVOKER';
  end if;
  if (select count(*) from pg_trigger t where t.tgfoid = v_mc and t.tgname = 'trg_message_insert_clean' and t.tgenabled <> 'D'
        and t.tgrelid in ('public.direct_messages'::regclass, 'public.action_messages'::regclass)) <> 2
     or not exists (select 1 from pg_trigger t where t.tgfoid = v_st and t.tgname = 'trg_stamp_case_decided' and t.tgenabled <> 'D'
                    and t.tgrelid = 'public.action_requests'::regclass) then
    raise exception 'v5.56 own decisions check: a trigger that dates a message or stamps a decision is missing or disabled';
  end if;
  if not exists (select 1 from pg_proc p where p.oid = v_an and p.provolatile = 's' and not p.prosecdef
                 and p.prosrc like '%r.decided_by is distinct from p_me and r.decided_by is distinct from r.profile_id%'
                 and p.prosrc like '%m.author_id is distinct from r.profile_id%') then
    raise exception 'v5.56 own decisions check: _inbox_case_answer_after is not this record''s definition';
  end if;
  if not exists (select 1 from pg_proc p where p.oid = v_fn
                 and p.prosrc like '%v_own := greatest(v_own, (select r.decided_at from public.action_requests r where r.id = p_ref and r.decided_by = v_me));%'
                 and p.prosrc like '%v_through := least(v_own, v_unread - interval ''1 microsecond'');%'
                 and p.prosrc like '%when k.hidden_through is null or p_through is null then null%'
                 and p.prosrc like '%-- shortcut: an Undo names the bound its page held before the removal%') then
    raise exception 'v5.56 own decisions check: inbox_hide is not this record''s definition';
  end if;
  if not exists (select 1 from pg_proc p where p.oid = v_wd
                 and p.prosrc not like '%inbox_marks%' and p.prosrc not like '%v_answer%'
                 and p.prosrc like '%Withdrawn by the player on%' and p.prosrc like '%Trade request withdrawn%') then
    raise exception 'v5.56 own decisions check: withdraw_trade_request is not this record''s definition';
  end if;
  if has_function_privilege('anon', v_fn, 'execute') or not has_function_privilege('authenticated', v_fn, 'execute')
     or has_function_privilege('anon', v_wd, 'execute') or not has_function_privilege('authenticated', v_wd, 'execute') then
    raise exception 'v5.56 own decisions check: inbox_hide or withdraw_trade_request is not granted to authenticated alone';
  end if;
  if exists (select 1 from pg_proc p where p.oid in (v_an, v_st, v_mc)
             and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))) then
    raise exception 'v5.56 own decisions check: an internal function is open to a client';
  end if;
  if exists (select 1 from pg_proc p where p.oid in (v_fn, v_wd, v_an, v_st, v_mc) and p.proconfig is distinct from array['search_path=""']) then
    raise exception 'v5.56 own decisions check: a function lost its empty search_path';
  end if;
  if not (select bool_and(p.prosecdef) from pg_proc p where p.oid in (v_fn, v_wd, v_st)) then
    raise exception 'v5.56 own decisions check: inbox_hide, withdraw_trade_request or stamp_case_decided is not SECURITY DEFINER';
  end if;
end $chk$;
