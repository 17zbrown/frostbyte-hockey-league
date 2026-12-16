-- Rehearsal for sql/2026-12-13-inbox-own-decisions-v557.sql (written as v5.56; see its numbering note). The main session runs each part on production as ONE
-- execute_sql call: "begin;", for part A its setup (before the record: a trade request withdrawn under the third record's
-- door, for the backfill to find), the record's text from its "do $pre$" on (carried below byte for byte between the
-- markers; tools/inbox-read-hide-v557.test.cjs pins it), then that part's probe. Each part ends in an uncaught error, so
-- everything rolls back (part B ends in the door's refusal, and if the door ever let the call through, in a raise of its
-- own), and neither has an exception handler. Agents never run it. Part A files its own trade requests and writes its own
-- messages inside the transaction, and picks its members by query (none banned or deleted), so this file names no member.
-- Results are booleans only; they are recorded in the record's REHEARSAL block. Each door call is its own statement, and
-- each check after it another: in one statement a check reads a row as it stood before the call.
begin;
-- >>> part A setup (part A only)
do $setup$
declare v_p0 uuid; v_tr0 uuid;
begin
  select p.id into v_p0 from public.profiles p where p.deleted_at is null and not coalesce(p.banned, false) order by p.created_at limit 1;
  perform set_config('request.jwt.claims', '', true);
  insert into public.action_requests (profile_id, type, route, status, subject, details, team_id, season_id)
    values (v_p0, 'trade_request', 'manager', 'open', 'v5.56 rehearsal', 'v5.56 rehearsal', public._club_this_season(v_p0), public.current_season_id())
    returning id into v_tr0;
  perform set_config('request.jwt.claims', json_build_object('sub', v_p0, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.withdraw_trade_request(v_tr0);
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('rehearsal.tr0', v_tr0::text, true);
end $setup$;
-- <<< part A setup
-- >>> record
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
-- <<< record

-- part A (run alone after the setup and the record)
do $probe$
declare
  v_out jsonb := '{}'::jsonb;
  v_tr0 uuid := current_setting('rehearsal.tr0')::uuid;
  v_p0 uuid; v_p1 uuid; v_p2 uuid; v_p3 uuid; v_x uuid;
  v_tr1 uuid; v_tr2 uuid; v_tr3 uuid; v_dm uuid; v_am uuid;
  v_ans timestamptz := now() - interval '2 minutes';
begin
  select q.profile_id into v_p0 from public.action_requests q where q.id = v_tr0;
  -- four members other than the setup's: two who withdraw a request, one whose request another account decides, and one
  -- who answers and decides
  select p.id into v_p1 from public.profiles p where p.deleted_at is null and not coalesce(p.banned, false)
     and p.id <> v_p0 order by p.created_at limit 1;
  select p.id into v_p2 from public.profiles p where p.deleted_at is null and not coalesce(p.banned, false)
     and p.id not in (v_p0, v_p1) order by p.created_at limit 1;
  select p.id into v_p3 from public.profiles p where p.deleted_at is null and not coalesce(p.banned, false)
     and p.id not in (v_p0, v_p1, v_p2) order by p.created_at limit 1;
  select p.id into v_x from public.profiles p where p.deleted_at is null and not coalesce(p.banned, false)
     and p.id not in (v_p0, v_p1, v_p2, v_p3) order by p.created_at limit 1;
  if v_p0 is null or v_p1 is null or v_p2 is null or v_p3 is null or v_x is null then
    raise exception 'v5.56 own decisions REHEARSAL A: the probe''s rows are not there';
  end if;

  -- 1. the backfill: the request withdrawn under the third record's door names its player
  v_out := v_out || jsonb_build_object('backfill_withdrawn', (select q.decided_by = q.profile_id from public.action_requests q where q.id = v_tr0));

  -- 2. three trade requests filed with no session, as the table's owner; the third names a decider, which is not kept
  perform set_config('request.jwt.claims', '', true);
  insert into public.action_requests (profile_id, type, route, status, subject, details, team_id, season_id)
    values (v_p1, 'trade_request', 'manager', 'open', 'v5.56 rehearsal', 'v5.56 rehearsal', public._club_this_season(v_p1), public.current_season_id())
    returning id into v_tr1;
  insert into public.action_requests (profile_id, type, route, status, subject, details, team_id, season_id)
    values (v_p2, 'trade_request', 'manager', 'open', 'v5.56 rehearsal', 'v5.56 rehearsal', public._club_this_season(v_p2), public.current_season_id())
    returning id into v_tr2;
  insert into public.action_requests (profile_id, type, route, status, subject, details, team_id, season_id, decided_by)
    values (v_p3, 'trade_request', 'manager', 'open', 'v5.56 rehearsal', 'v5.56 rehearsal', public._club_this_season(v_p3), public.current_season_id(), v_x)
    returning id into v_tr3;
  v_out := v_out || jsonb_build_object('insert_sets_no_decider', (select q.decided_by is null from public.action_requests q where q.id = v_tr3));

  -- 3. a page cannot date a message: v_p1 writes v_p2 a direct message dated 2099 and marked read, and replies on their own
  --    request dated 2099; the league writes now() and leaves the message unread. The owner and the service role keep the
  --    dates they write
  perform set_config('request.jwt.claims', json_build_object('sub', v_p1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.direct_messages (sender_id, recipient_id, body, created_at, read_at)
    values (v_p1, v_p2, 'v5.56 rehearsal dated', '2099-01-01T00:00:00Z', now()) returning id into v_dm;
  insert into public.action_messages (request_id, author_id, body, internal, created_at)
    values (v_tr1, v_p1, 'v5.56 rehearsal dated', false, '2099-01-01T00:00:00Z') returning id into v_am;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  v_out := v_out || jsonb_build_object(
    'dm_dated_by_league', (select m.created_at = now() and m.read_at is null from public.direct_messages m where m.id = v_dm),
    'am_dated_by_league', (select m.created_at = now() from public.action_messages m where m.id = v_am));
  insert into public.direct_messages (sender_id, recipient_id, body, created_at)
    values (v_p2, v_p1, 'v5.56 rehearsal owner', now() - interval '3 minutes') returning id into v_dm;
  v_out := v_out || jsonb_build_object('owner_keeps_date', (select m.created_at = now() - interval '3 minutes' from public.direct_messages m where m.id = v_dm));
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
  insert into public.direct_messages (sender_id, recipient_id, body, created_at)
    values (v_p2, v_p1, 'v5.56 rehearsal service', now() - interval '4 minutes') returning id into v_dm;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  v_out := v_out || jsonb_build_object('service_keeps_date', (select m.created_at = now() - interval '4 minutes' from public.direct_messages m where m.id = v_dm));

  -- 4. v_p1 withdraws their own request with no answer waiting: it names them, moves no read mark, and is no answer to them
  --    or to another reader (a decision the filer made is theirs, as their messages are)
  perform set_config('request.jwt.claims', json_build_object('sub', v_p1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.withdraw_trade_request(v_tr1);
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  v_out := v_out || jsonb_build_object(
    'withdrawal_names_member', (select q.decided_by = v_p1 and q.status = 'resolved' and q.decided_at = now() from public.action_requests q where q.id = v_tr1),
    'withdrawal_moves_no_mark', not exists (select 1 from public.inbox_marks k where k.profile_id = v_p1 and k.kind = 'case' and k.ref = v_tr1),
    'withdrawal_no_answer', public._inbox_case_answer_after(v_p1, v_tr1, '-infinity') is null,
    'filer_decision_no_answer_to_other', public._inbox_case_answer_after(v_x, v_tr1, '-infinity') is null);

  -- 5. the fourth review's case: v_x answered v_p2's request two minutes ago and v_p2 withdraws without reading it: the
  --    answer stays news, and the withdrawal is not one. Once v_p2 has read through the answer (its alert, which this
  --    transaction dates now() where a real one carries the answer's time, read; the case read up to the answer), nothing is
  --    news, and a removal from a tab that showed only the answer stops at the withdrawal, so the case leaves for good
  insert into public.action_messages (request_id, author_id, body, created_at) values (v_tr2, v_x, 'v5.56 rehearsal answer', v_ans);
  perform set_config('request.jwt.claims', json_build_object('sub', v_p2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.withdraw_trade_request(v_tr2);
  execute 'reset role';
  v_out := v_out || jsonb_build_object('answer_waiting_stays_news', public._inbox_case_answer_after(v_p2, v_tr2, '-infinity') = v_ans);
  update public.notifications x set read = true where x.profile_id = v_p2 and x.link_param = v_tr2::text and not x.read;
  execute 'set local role authenticated';
  perform public.inbox_read('case', v_tr2, v_ans);
  execute 'reset role';
  v_out := v_out || jsonb_build_object('read_through_answer_nothing_news', public._inbox_case_answer_after(v_p2, v_tr2, '-infinity') is null);
  execute 'set local role authenticated';
  perform public.inbox_hide('case', v_tr2, true, v_ans);
  execute 'reset role';
  v_out := v_out || jsonb_build_object('remove_reaches_own_withdrawal',
    (select k.hidden_through = q.decided_at and k.read_through = q.decided_at from public.inbox_marks k join public.action_requests q on q.id = k.ref
      where k.profile_id = v_p2 and k.kind = 'case' and k.ref = v_tr2));

  -- 6. a decision another account makes names that account and is an answer to the filer; a later change keeps it, the
  --    owner cannot write it, a reopen keeps it, and a job's decision (no session) names no one
  perform set_config('request.jwt.claims', json_build_object('sub', v_x, 'role', 'authenticated')::text, true);
  update public.action_requests set status = 'denied', response = 'v5.56 rehearsal statement' where id = v_tr3;
  v_out := v_out || jsonb_build_object(
    'decision_names_decider', (select q.decided_by = v_x and q.decided_at = now() from public.action_requests q where q.id = v_tr3),
    'decision_is_answer', public._inbox_case_answer_after(v_p3, v_tr3, '-infinity') = now());
  perform set_config('request.jwt.claims', '', true);
  update public.action_requests set subject = 'v5.56 rehearsal subject' where id = v_tr3;
  v_out := v_out || jsonb_build_object('later_change_keeps_decider', (select q.decided_by = v_x from public.action_requests q where q.id = v_tr3));
  update public.action_requests set decided_by = v_p0 where id = v_tr3;
  v_out := v_out || jsonb_build_object('decider_not_writable', (select q.decided_by = v_x from public.action_requests q where q.id = v_tr3));
  update public.action_requests set status = 'open' where id = v_tr3;
  v_out := v_out || jsonb_build_object('reopen_keeps_decider', (select q.decided_by = v_x and q.status = 'open' from public.action_requests q where q.id = v_tr3));
  update public.action_requests set status = 'resolved', response = 'v5.56 rehearsal statement 2' where id = v_tr3;
  v_out := v_out || jsonb_build_object('job_decision_names_no_one', (select q.decided_by is null and q.status = 'resolved' from public.action_requests q where q.id = v_tr3));

  v_out := v_out || jsonb_build_object('internal_fns_closed', not exists (select 1 from pg_proc p
    where p.oid in ('public._inbox_case_answer_after(uuid, uuid, timestamptz)'::regprocedure, 'public.stamp_case_decided()'::regprocedure, 'public._message_insert_clean()'::regprocedure)
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))));
  raise exception 'v5.56 own decisions REHEARSAL A (rolled back): %', v_out;
end $probe$;

-- part B (run alone after the record, in place of A and without its setup): a signed-out visitor withdraws a request;
-- refused, uncaught
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public.withdraw_trade_request(gen_random_uuid());
do $b$ begin raise exception 'v5.56 own decisions REHEARSAL B: the door let a signed-out call through'; end $b$;
