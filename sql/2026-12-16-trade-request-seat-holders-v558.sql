-- v5.58 (2026-12-16): the request door refuses a trade request from a member who holds a club seat (ruling R11).
--
-- Commissioner, 2026-12-03 ("Yes, send all" to the recommendations after the review of v4.97 to v5.03), ruling R11: seat
-- holders get no trade request card. Rule 2.6 paragraph 3: a manager "may not be included in a trade, until the role is
-- vacated", and a request goes to the filer's own front office, which a seat holder is part of.
--
-- Why: found by the eighth review of v5.57 and left out of it on purpose. On a page load whose seat lookup the league
-- refused (the teams read in src/s2/js/live.js viewerOf), the site read the refusal as "no seat": a seat holder was shown
-- their club from the roster without the seat, and the trade request card was offered to them. Nothing in the database
-- refused the filing either, so a seat holder's request was filed with their own front office and rang its other seats.
-- The site's half of v5.58 keeps the seat unknown after a refused lookup (no card while it is), and reads the member again
-- once; this record is the league's half, so no page, old or new, can file one.
--
-- What it does:
--   1. public.guard_case_insert (trigger ab_guard_case_insert, BEFORE INSERT on action_requests, the request door): a trade
--      request whose filer (new.profile_id) holds an Owner, General Manager or Assistant General Manager seat at the time of
--      the request is refused, errcode 42501, in the words the site shows. Who holds a seat is public.holds_club_seat (any
--      club's owner_profile_id, gm_profile_id or agm_profile_id), the one definition the application doors read since v4.58
--      (sql/2026-11-24-s2-application-conflicts-v458.sql). ar_insert lets a member file only their own case, so the filer is
--      the caller; trusted writers and calls with no signed-in member (service role, jobs) pass untouched, as before.
--   2. public.notify_action_message (trigger trg_action_message, AFTER INSERT on action_messages): the filer's reply on a
--      decided trade request reopens it only while the filer holds no club seat. A seat taken after the request was decided
--      otherwise brought it back open by a reply; the reply now stays on the closed request, as v5.06 already keeps one that
--      would leave a player with two open requests.
--   Nothing else changes: no grant (create or replace keeps them), and no other refusal, message or route. Already filed: on
--   2026-12-16 action_requests holds no trade request at all (the Season 1 ones were removed on 2026-11-23, and Season 2's
--   puck drop is today), so nothing filed is closed or touched. A request still open when its filer later takes a seat
--   stays open for the front office to answer: the ruling is about filing one.
--
-- Written against the definitions read on 2026-12-16 (md5 of prosrc): guard_case_insert 6c2ac9d7a26a35ebc4b47f6477c196c6
-- (sql/2026-12-03-fix-first-v506.sql), notify_action_message e97811ca7fe1482f065d0f8b6976f762 (the same record) and
-- holds_club_seat 8a034fd0f287319476eb55f294adc927. Each patch is anchored on the full exact text, which must match once.
--
-- REHEARSAL (2026-12-16, main session, one transaction on the live database, rolled back by a closing raise;
-- sql/2026-12-16-trade-request-seat-holders-v558.rehearsal.sql). S, a member who holds a club seat and is rostered on that
-- club this season; P, a member rostered this season with no seat; each filing and reply made as that member (the API's
-- role and claims), each pass undone before the next.
--   B (the live definitions): T1 S's trade request was filed, routed to S's own club (the gap); T2 P's was filed with P's
--     own club; T3 S's reply on S's denied request reopened it (reviewing); T4 P's reply on P's reopened it.
--   A (this record, then the same passes): the record's self-checks passed; T1 S was refused, 42501, "Owners, General
--     Managers and Assistant General Managers cannot request a trade: a manager may not be traded while they hold the seat
--     (Rules 2.3 and 2.6). Step down from your club seat first, then file the request."; T2 P's was filed with P's own club,
--     route manager; T3 S's request stayed denied; T4 P's reply still reopened theirs.
--   Result: REHEARSAL OK (rolled back): B {"t1": "filed", "t2": "filed", "t3": "reviewing", "t4": "reviewing", "t1_route":
--     "manager", "t2_route": "manager", "t1_own_club": true, "t2_own_club": true}; A {"t1": "refused", "t2": "filed", "t3":
--     "denied", "t4": "reviewing", "t1_words": (the words above), "t2_route": "manager", "t2_own_club": true}.
--   A first run stopped at the rehearsal's own setup (guard_decision_statement: "A request is filed open, with no decision on
--     it."); T3 and T4 now file the request open and then decide it, as the league's doors do. Afterward no trade request,
--     rehearsal case or reply was left, both functions kept their md5 above and net.http_request_queue was empty.
--
-- Applied as migration v558_trade_request_seat_holders (2026-12-16 16:39:33 UTC; the patch, pre-check and self-checks below,
-- which passed); tools/sql/grant-audit.sql returned zero rows. New md5 of prosrc: guard_case_insert
-- 84f2a995b7c1062a3ed2ada1c1bf0670, notify_action_message 930752a06e2e4753cfd574a66022f714.

do $pre$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.guard_case_insert()'::regprocedure) is distinct from '6c2ac9d7a26a35ebc4b47f6477c196c6'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.notify_action_message()'::regprocedure) is distinct from 'e97811ca7fe1482f065d0f8b6976f762'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.holds_club_seat(uuid)'::regprocedure) is distinct from '8a034fd0f287319476eb55f294adc927' then
    raise exception 'v5.58 seat holders: guard_case_insert, notify_action_message or holds_club_seat is not the definition this record was written against (read 2026-12-16)';
  end if;
end $pre$;

do $patch$
declare
  v_fn text[] := array['public.guard_case_insert()', 'public.notify_action_message()'];
  v_old text[] := array[
    $o$    new.route := 'manager';
    v_season := new.season_id;
$o$,
    $o$                and public._open_trade_request(r.profile_id, new.request_id) is null)) then
$o$];
  v_new text[] := array[
    $n$    new.route := 'manager';
    v_season := new.season_id;
    /* v5.58 (commissioner, 2026-12-03, "Yes, send all", ruling R11: seat holders get no trade request card): a member who
       holds an Owner, General Manager or Assistant General Manager seat files no trade request (Rule 2.3). A manager may not
       be traded while they hold the seat (Rule 2.6), and the request would go to their own front office. The seat is read at
       the time of the request (public.holds_club_seat, the application doors' one definition), so a page that could not read
       it (the eighth review of v5.57: a refused seat lookup read as no seat) cannot file one */
    if public.holds_club_seat(new.profile_id) then
      raise exception 'Owners, General Managers and Assistant General Managers cannot request a trade: a manager may not be traded while they hold the seat (Rules 2.3 and 2.6). Step down from your club seat first, then file the request.'
        using errcode = '42501';
    end if;
$n$,
    $n$                and public._open_trade_request(r.profile_id, new.request_id) is null
                /* v5.58 (ruling R11): nor while its filer holds a club seat (a seat taken since the request was decided), so
                   a reply never makes a seat holder's request open again; guard_case_insert refuses them a new one */
                and not public.holds_club_seat(r.profile_id))) then
$n$];
  i int; d text; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_old, 1) <> array_length(v_new, 1) then
    raise exception 'v5.58 seat holders: the patch arrays differ in length';
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    d := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(d) - length(replace(d, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v5.58 seat holders: anchor % in % matched % times', i, v_fn[i], n; end if;
    d := replace(d, v_old[i], v_new[i]);
    if position(v_new[i] in d) = 0 then raise exception 'v5.58 seat holders: patch % in % did not take', i, v_fn[i]; end if;
    execute d;
  end loop;
end $patch$;

-- self-checks: each must hold, or the migration fails and nothing is applied
do $chk$
declare
  g text := (select p.prosrc from pg_proc p where p.oid = 'public.guard_case_insert()'::regprocedure);
  m text := (select p.prosrc from pg_proc p where p.oid = 'public.notify_action_message()'::regprocedure);
  r text := 'if public.holds_club_seat(new.profile_id) then';
  at_check int; at_branch int; at_club int;
begin
  at_check := position(r in g);
  at_branch := position($b$if new.type = 'trade_request' then
    new.route := 'manager';$b$ in g);
  at_club := position('new.team_id := public._club_this_season(new.profile_id);' in g);
  if at_check = 0 or (length(g) - length(replace(g, r, ''))) / length(r) <> 1 then
    raise exception 'v5.58 check: guard_case_insert does not refuse a seat holder exactly once';
  end if;
  if not (at_branch > 0 and at_branch < at_check and at_check < at_club) then
    raise exception 'v5.58 check: the seat refusal is not inside the trade request branch, before the club is read';
  end if;
  if position('cannot request a trade: a manager may not be traded while they hold the seat (Rules 2.3 and 2.6).' in g) = 0 then
    raise exception 'v5.58 check: the refusal''s words';
  end if;
  if (length(m) - length(replace(m, 'and not public.holds_club_seat(r.profile_id))) then', ''))) / length('and not public.holds_club_seat(r.profile_id))) then') <> 1 then
    raise exception 'v5.58 check: notify_action_message does not keep a seat holder''s request closed';
  end if;
  if exists (select 1 from pg_proc p
              where p.oid in ('public.guard_case_insert()'::regprocedure, 'public.notify_action_message()'::regprocedure)
                and (not p.prosecdef or p.proconfig is distinct from array['search_path=""'])) then
    raise exception 'v5.58 check: a patched function is not a DEFINER with an empty search_path';
  end if;
  if has_function_privilege('anon', 'public.guard_case_insert()', 'execute') or has_function_privilege('authenticated', 'public.guard_case_insert()', 'execute')
     or has_function_privilege('anon', 'public.notify_action_message()', 'execute') or has_function_privilege('authenticated', 'public.notify_action_message()', 'execute')
     or exists (select 1 from pg_proc p, aclexplode(p.proacl) a
                 where p.oid in ('public.guard_case_insert()'::regprocedure, 'public.notify_action_message()'::regprocedure) and a.grantee = 0) then
    raise exception 'v5.58 check: a patched function''s grants changed';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.action_requests'::regclass and t.tgname = 'ab_guard_case_insert'
                    and t.tgfoid = 'public.guard_case_insert()'::regprocedure and t.tgenabled = 'O')
     or not exists (select 1 from pg_trigger t where t.tgrelid = 'public.action_messages'::regclass and t.tgname = 'trg_action_message'
                    and t.tgfoid = 'public.notify_action_message()'::regprocedure and t.tgenabled = 'O') then
    raise exception 'v5.58 check: a patched function''s trigger is missing or disabled';
  end if;
end $chk$;
