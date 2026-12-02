-- v4.93 (2026-12-01): the older case and appeal holes a read-only review of v4.87 and v4.89 found (P items).
--
-- Commissioner, 2026-12-01, asked whether to send the fixes that review confirmed: "Yes, send fixes". v4.91 and v4.92
-- shipped the privacy leaks and the loose ends. Held, and not touched here: Rule 7.1 and the self-ruling checks, and the
-- rest of db/s2-deadline (the sweep of open trade requests, the deadline post, decided requests, bells).
--
--   P3  link_appeal linked an appeal filed with no suspension to the member's newest unappealed suspension or warning,
--       whatever it was about, so an appeal of a trade reversal used up an old suspension's one appeal (Rule 7.6), and
--       v4.89's cap exemption read the same set. An appeal is now linked only to the suspension or warning the member
--       names (the Season 2 form asks which). One appeal per suspension is a unique index, and the flood guard takes a
--       per-member advisory lock, so two filings sent at once cannot both pass the caps or the one-appeal check.
--   P4  The open-request cap counted a club's trade requests, which only the club can close, and refused a forfeit
--       appeal, which has 48 hours (Rule 7.6). It now counts only league office cases, and lets past a forfeit appeal
--       (one per game, the forfeiting club's seats only, within 48 hours: guard_forfeit_appeal) and an appeal of a named
--       suspension not yet appealed. A general appeal with no suspension stays under the cap.
--   P5  A filing's route and club were whatever the site sent. guard_case_insert now sets the route from the kind of case
--       for every filer through the API (a trade request goes to a club's front office, everything else to the league
--       office), and a trade request must name the club the filer is rostered on that season (Rule 2.3). The office doors
--       that take a case id (assign_case, discipline_from_case) refuse a case routed to a club for anyone but a
--       commissioner. (v4.92 fixed route and club after filing, and took club cases out of the casework nudge.)
--       Deadline: from Season 2 a trade request is refused once the season's movement is locked (Rule 2.4), as the
--       site already says. This is part 1 of db/s2-deadline's record (fa8c595), guard_trade_request_deadline, word for
--       word in its logic; its part 2 (the sweep) waits for the commissioner.
--   P7  notify_action_message rang every commissioner on each reply to a trade request, and only the club's GM among the
--       seats. A reply on a trade request now reaches the club's three seats except its author, and the commissioners
--       only when the club has no front office, as notify_action_request does since v3.23 (Rule 2.3).
--   P9  ban_player took an empty reason, so the ban screen showed "Contact the league office." instead of the grounds
--       Rule 7.2 promises; it now requires the grounds. An expelled member keeps their session (the ban screen), and the
--       one filing open to them is an appeal (Rule 7.6): guard_case_insert refuses any other kind from a banned filer.
-- Nothing here posts or DMs anyone at apply time.
--
-- Applied as migration v493_case_filing_rules (2026-12-01); its self-checks passed and tools/sql/grant-audit.sql returned
-- zero rows.
-- Rehearsal: sql/2026-12-01-case-filing-rules-v493.rehearsal.sql.
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back):
-- R0 before: a trade reversal appeal was linked to the suspension true; a complaint went to the club true, a trade
-- request to a club A is not on went in true, a staffer claimed the trade request true; a reply rang the commissioner
-- 1 and the Owner 0; a banned member filed a complaint true, a ban went in with no grounds true; with four league
-- cases and a trade request open a complaint refused; R1 record ran; R2 P3 a trade reversal appeal stays unlinked
-- true, an appeal naming it is linked true, a second one refused, the index is there true; P5 a complaint routed to a
-- club lands with the office true in the current season true, a trade request to a club A is not on refused 42501, a
-- staffer assigning it refused 42501, ruling from it refused 42501, the commissioner may true; deadline: a trade
-- request after Season 2's movement locks refused, hint trade_requests_closed; P7 a reply on a seated club's request
-- rings the Owner 1 and the commissioner 0, on a club with no front office the commissioner 1, on a league case the
-- commissioner 1; P9 a banned member's complaint refused 42501, their appeal goes in to the office true, a ban with
-- blank grounds refused (true), with grounds true; P4 with four league cases and a trade request open a complaint went
-- in, then at five a named appeal went in, a general appeal refused (true)". A run of R0 alone came first and found
-- the same. Not exercised here: two filings sent at once (the lock and the unique index are pinned by the
-- self-checks), and a forfeit appeal past the cap (it needs a real forfeit). Afterwards production still had the old
-- link_appeal, no one-appeal index, no deadline trigger, no seated Owner and no rehearsal row: nothing stuck.

do $patch$
declare
  v_fn text[] := array['public.guard_action_request_flood()', 'public.guard_action_request_flood()', 'public.guard_action_request_flood()',
                       'public.link_appeal()', 'public.assign_case(uuid,uuid)', 'public.discipline_from_case(uuid,uuid,text,integer,timestamp with time zone,integer,text,text[],text,boolean,text)',
                       'public.notify_action_message()', 'public.ban_player(uuid,text)'];
  v_old text[] := array[
    $o$  if public.is_commissioner() or public.is_staff() or coalesce(current_setting('app.abandonment_case', true), '') = '1' then return new; end if;
$o$,
    $o$    where profile_id = new.profile_id and status not in ('resolved','denied');$o$,
    $o$  if v_open >= 5 and not (new.type = 'appeal' and exists (
       select 1 from public.suspensions x
        where x.profile_id = new.profile_id and x.status <> 'lifted'
          and (new.suspension_id is null or x.id = new.suspension_id)
          and not exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = x.id))) then$o$,
    $o$  if new.suspension_id is null then
    select x.* into s from public.suspensions x
     where x.profile_id = new.profile_id and x.status <> 'lifted'
       /* v4.86 (commissioner, 2026-12-01): discipline may be appealed at any time, so no 48-hour window here */
       and not exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = x.id)
     order by x.created_at desc limit 1;   /* v4.30: the newest not yet appealed */
    if s.id is null then
      select x.* into s from public.suspensions x
       where x.profile_id = new.profile_id and x.status <> 'lifted'
         and (public.suspension_running_at(x, now()) or x.created_at > now() - interval '48 hours')
       order by x.created_at desc limit 1;
    end if;
    new.suspension_id := s.id;
  else$o$,
    $o$  if not (public.is_staff() or public.is_commissioner()) then raise exception 'Staff only.'; end if;$o$,
    $o$  if not found then raise exception 'That case no longer exists.'; end if;$o$,
    $o$    perform notify_commissioners(array[new.author_id], 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text);
    if r.route = 'manager' and r.team_id is not null then
      perform create_notification(t.gm_profile_id, 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text)
        from teams t where t.id = r.team_id and t.gm_profile_id is not null and t.gm_profile_id <> new.author_id;
    end if;$o$,
    $o$  if p_profile is null then raise exception 'No player specified.'; end if;$o$];
  v_new text[] := array[
    $n$  if public.is_commissioner() or public.is_staff() or coalesce(current_setting('app.abandonment_case', true), '') = '1' then return new; end if;
  /* v4.93 (review of v4.89, P3): one filer's filings are counted one at a time, so two sent at once cannot both pass the
     caps (each later query in this trigger takes a fresh snapshot under read committed) */
  perform pg_advisory_xact_lock(hashtext('action_requests:' || new.profile_id::text));
$n$,
    $n$    where profile_id = new.profile_id and status not in ('resolved','denied')
      and coalesce(route, '') <> 'manager';   /* v4.93 (P4): a club's trade requests are the club's to close, not the member's */$n$,
    $n$  /* v4.93 (review of v4.89, P3 and P4): past the cap go a forfeit appeal (one per game, the forfeiting club's seats,
     within 48 hours of the forfeit: guard_forfeit_appeal, Rule 7.6) and an appeal of a suspension or warning the member
     names and has not appealed; a general appeal with no suspension stays under the cap (v4.89 read any unappealed row of
     the member, which link_appeal no longer links) */
  if v_open >= 5 and not (new.type = 'forfeit_appeal'
       or (new.type = 'appeal' and new.suspension_id is not null and exists (
            select 1 from public.suspensions x
             where x.id = new.suspension_id and x.profile_id = new.profile_id and x.status <> 'lifted'
               and not exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = x.id)))) then$n$,
    $n$  if new.suspension_id is null then
    /* v4.93 (review of v4.89, P3): an appeal is linked only to the suspension or warning its filer names (the Season 2 form
       asks which). This branch linked one filed with none to the member's newest unappealed row whatever it was about, so
       an appeal of a trade reversal used up an old suspension's one appeal (Rule 7.6). Kept from that query, a ruling:
       v4.86 (commissioner, 2026-12-01): discipline may be appealed at any time, so no 48-hour window here */
    null;
  else$n$,
    $n$  if not (public.is_staff() or public.is_commissioner()) then raise exception 'Staff only.'; end if;
  /* v4.93 (review of v4.89, P5): a case routed to a club's front office (a trade request, Rule 2.3) is not the office's */
  if not public.is_commissioner() and exists (select 1 from public.action_requests a where a.id = p_request and a.route = 'manager') then
    raise exception 'A trade request is between the player and their club''s front office (Rule 2.3); the league office does not take it up.'
      using errcode = '42501';
  end if;$n$,
    $n$  if not found then raise exception 'That case no longer exists.'; end if;
  /* v4.93 (review of v4.89, P5): a case routed to a club's front office (a trade request, Rule 2.3) is not the office's */
  if not public.is_commissioner() and exists (select 1 from public.action_requests a where a.id = p_request and a.route = 'manager') then
    raise exception 'A trade request is between the player and their club''s front office (Rule 2.3); the league office does not rule on it.'
      using errcode = '42501';
  end if;$n$,
    $n$    /* v4.93 (review of v4.89, P7; Rule 2.3 and v3.23): a reply on a trade request reaches the club's three seats except
       its author, and the commissioners only when the club has no front office, as notify_action_request does; it rang
       every commissioner and only the GM. A reply on any other case reaches the league office as before */
    if r.route = 'manager' and r.team_id is not null then
      perform create_notification(v.seat, 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text)
        from (select distinct x.seat from public.teams t, unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) x(seat)
               where t.id = r.team_id and x.seat is not null and x.seat <> new.author_id) v;
      if not exists (select 1 from public.teams t where t.id = r.team_id
                      and coalesce(t.owner_profile_id, t.gm_profile_id, t.agm_profile_id) is not null) then
        perform notify_commissioners(array[new.author_id], 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text);
      end if;
    else
      perform notify_commissioners(array[new.author_id], 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text);
    end if;$n$,
    $n$  if p_profile is null then raise exception 'No player specified.'; end if;
  /* v4.93 (review of v4.89, P9): Rule 7.2 shows the expelled member the grounds at sign-in, so a ban states them */
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'Write the grounds for the ban: the member is shown them when they sign in (Rule 7.2).';
  end if;$n$];
  v_def text; v_out text; i int; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_old, 1) <> array_length(v_new, 1) then
    raise exception 'v4.93: % functions, % anchors, % replacements', array_length(v_fn, 1), array_length(v_old, 1), array_length(v_new, 1);
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v4.93: anchor % in % matched % times', i, v_fn[i], n; end if;
    execute replace(v_def, v_old[i], v_new[i]);
    v_out := pg_get_functiondef(v_fn[i]::regprocedure);
    if replace(v_out, v_new[i], v_old[i]) <> v_def then raise exception 'v4.93: % changed by more than patch %', v_fn[i], i; end if;
  end loop;
end
$patch$;

/* P3: one appeal per suspension, held by the database itself (0 duplicates on 2026-12-01) */
create unique index if not exists action_requests_one_appeal_per_suspension on public.action_requests (suspension_id)
  where type = 'appeal' and suspension_id is not null;

/* P5 and P9: guard_case_insert, written whole (v4.89 made it; its unclaimed and dated-now rule is kept) */
create or replace function public.guard_case_insert() returns trigger
  language plpgsql security definer set search_path to '' as $fn$
declare v_season uuid;
begin
  if public.trusted_writer() or (select auth.uid()) is null then return new; end if;
  /* v4.93 (review of v4.89, P9): an expelled member keeps their session but not the league; the one filing open to them
     is an appeal (Rule 7.6), which the ban screen offers */
  if exists (select 1 from public.profiles p where p.id = new.profile_id and p.banned) and new.type is distinct from 'appeal' then
    raise exception 'Your access to the league has been revoked. The one filing open to you is an appeal of the expulsion (Rule 7.6).'
      using errcode = '42501';
  end if;
  /* v4.93 (review of v4.89, P8): a case is filed under the current season unless the site names one; the Season 2 site
     names none, and the guards that read a season (the position change cutoff) read the same one */
  new.season_id := coalesce(new.season_id, public.current_season_id());
  /* v4.93 (review of v4.89, P5): where a case goes follows its kind, for every filer through the API. A trade request goes
     to the front office of the club the filer is rostered on that season (Rule 2.3); everything else goes to the league
     office. The site sent the route and the club, and nothing checked them */
  if new.type = 'trade_request' then
    new.route := 'manager';
    v_season := new.season_id;
    if new.team_id is null or not exists (select 1 from public.roster_spots rs
                                           where rs.profile_id = new.profile_id and rs.season_id = v_season and rs.team_id = new.team_id) then
      raise exception 'A trade request goes to the front office of the club you are rostered on this season (Rule 2.3).' using errcode = '42501';
    end if;
  else
    new.route := 'commissioner';
  end if;
  if public.is_commissioner() or (public.is_staff() and not public.is_media_only_staff((select auth.uid()))) then return new; end if;
  /* v4.89 (B5): a member's case is filed unclaimed and dated now (assign_case is the door that claims one) */
  new.assigned_to := null;
  new.assigned_at := null;
  new.created_at := now();
  return new;
end $fn$;
revoke all on function public.guard_case_insert() from public, anon, authenticated;

/* P5 deadline: part 1 of db/s2-deadline (fa8c595, commissioner 2026-11-23: "Trade requests should be removed following the
   passing of the trade deadline."), the refusal alone */
create or replace function public.guard_trade_request_deadline()
returns trigger
language plpgsql
security definer
set search_path to ''
as $f$
/* v4.93 (commissioner, 2026-11-23): "Trade requests should be removed following the passing of the trade deadline."
   From Season 2 (market_on) a trade request closes with trades: once the season's moves are locked (Rule 2.4) a new one
   is refused here. The removal of the ones still open (db/s2-deadline part 2) waits for the commissioner. Season 1 passes
   untouched. */
declare v_season uuid;
begin
  if new.type <> 'trade_request' then return new; end if;
  v_season := coalesce(new.season_id, public.current_season_id());
  if v_season is null or not public.market_on(v_season) then return new; end if;
  if public.moves_locked(v_season) then
    raise exception 'Trades are closed for this season (Rule 2.4), and trade requests close with them, so a request cannot be filed now (Rule 2.3).'
      using errcode = 'check_violation', hint = 'trade_requests_closed';
  end if;
  return new;
end $f$;
revoke all on function public.guard_trade_request_deadline() from public, anon, authenticated;
drop trigger if exists trg_trade_request_deadline on public.action_requests;
create trigger trg_trade_request_deadline before insert on public.action_requests
  for each row execute function public.guard_trade_request_deadline();

do $check$
declare d text;
begin
  d := pg_get_functiondef('public.guard_action_request_flood()'::regprocedure);
  if position('pg_advisory_xact_lock(hashtext(''action_requests:'' || new.profile_id::text))' in d) = 0
     or position('coalesce(route, '''') <> ''manager''' in d) = 0 or position('new.type = ''forfeit_appeal''' in d) = 0
     or position('new.suspension_id is null or x.id = new.suspension_id' in d) > 0 then
    raise exception 'v4.93 check: guard_action_request_flood';
  end if;
  d := pg_get_functiondef('public.link_appeal()'::regprocedure);
  if position('order by x.created_at desc limit 1' in d) > 0 then raise exception 'v4.93 check: link_appeal still auto-links'; end if;
  if not exists (select 1 from pg_indexes where tablename = 'action_requests' and indexname = 'action_requests_one_appeal_per_suspension') then
    raise exception 'v4.93 check: the one-appeal index is missing';
  end if;
  if position('a.route = ''manager''' in (select pg_get_functiondef(p.oid) from pg_proc p where p.proname = 'assign_case')) = 0
     or position('a.route = ''manager''' in (select pg_get_functiondef(p.oid) from pg_proc p where p.proname = 'discipline_from_case')) = 0 then
    raise exception 'v4.93 check: an office door still takes a club case';
  end if;
  d := pg_get_functiondef('public.notify_action_message()'::regprocedure);
  if position('t.gm_profile_id is not null and t.gm_profile_id <> new.author_id' in d) > 0 or position('t.owner_profile_id, t.gm_profile_id, t.agm_profile_id' in d) = 0 then
    raise exception 'v4.93 check: notify_action_message';
  end if;
  if position('Write the grounds for the ban' in pg_get_functiondef('public.ban_player(uuid,text)'::regprocedure)) = 0 then
    raise exception 'v4.93 check: ban_player';
  end if;
  d := pg_get_functiondef('public.guard_case_insert()'::regprocedure);
  if position('new.route := ''manager'';' in d) = 0 or position('p.banned) and new.type is distinct from ''appeal''' in d) = 0
     or position('new.season_id := coalesce(new.season_id, public.current_season_id());' in d) = 0 then
    raise exception 'v4.93 check: guard_case_insert';
  end if;
  if (select count(*) from pg_trigger where tgrelid = 'public.action_requests'::regclass and tgname = 'trg_trade_request_deadline' and tgenabled = 'O') <> 1 then
    raise exception 'v4.93 check: the trade request deadline guard is not on';
  end if;
  if has_function_privilege('authenticated', 'public.guard_case_insert()', 'EXECUTE') or has_function_privilege('authenticated', 'public.guard_trade_request_deadline()', 'EXECUTE') then
    raise exception 'v4.93 check: a guard is executable by an API role';
  end if;
end
$check$;
