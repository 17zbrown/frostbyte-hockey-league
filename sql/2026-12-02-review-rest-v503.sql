-- v5.03 (2026-12-02; shipped as v5.03, applied as migration v502_review_rest: the FAQ guides took v5.02 the same day, so
-- the comments below keep v5.02): the rest of the review of v4.91 to v4.93, the items that needed no ruling ("THE REST").
--
-- Commissioner, 2026-12-02, asked whether to send every fix from that review with a recommendation on each call: "Yes, send
-- all". v4.97 shipped the urgent six, v5.00 the rulings, v5.01 message edit and delete. Held, and not touched here: the
-- rest of db/s2-deadline (the sweep, the deadline post, decided requests, bells) and the dormant Rule 7.8 abandonment work.
--
-- Trade requests
--   trade-requests 3, live-state 2: notify_action_message uses notify_action_request's one definition, "no seat other than
--     the filer", so a filer who is the club's only seat no longer leaves a reply ringing nobody; it rings the seats only
--     on this season's request (ruling R6: no other is theirs to read), else the commissioners; calls by schema.
--   trade-requests 4: guard_case_insert takes a trade request's club from the filer's roster spot this season; the form
--     sends none, and a club an hour stale is replaced, never refused.
--   audit-thread-privacy 1: a staffer who files a trade request reads neither the edit history nor internal notes on it
--     (message_history_office_read, am_read). 5: the role helpers in that policy and in admin_audit's are scalar
--     subqueries (one call per query, not per row).
--   audit-thread-privacy 2 and 6: weekly_staff_report and player_rap_sheet leave clubs' trade requests out.
--   audit-thread-privacy 3: _archive_case is the one way a case is archived to admin_audit; it always stores the whole
--     row (route included), so the staff filter of v4.91 sees it. 4: staff_activity applies that filter too.
-- Appeals
--   F5: an expelled member appeals the ban once: a second appeal while one is open or once it is decided is refused.
--   ban-grounds 4: that appeal passes the five-open cap (the ten-minute rate check stays).
--   appeals-cases 3: public.suspension_record and the league read carry extended_at, so the appeal form can tell a decision
--     already appealed (v5.00's first try read public.suspensions inside s2_league, which runs as the caller: the v5.00b
--     incident. The view reads it with its owner's rights, and the rehearsal reads it as anon and as a member).
-- Rule 7.1
--   lift-served-rule71 0: decide_suspension_request refuses a non-commissioner when the request's case was filed by them
--     or names them. 2: one helper, _official_involved_in_suspension (the filer or target of the suspension's case, the
--     filer of a request that made or extends it, the official who extended it), refuses a non-commissioner in
--     lift_suspension, extend_suspension and the appeal decision. 7: the refusals of assign_case, decide_position_change
--     and discipline_from_case send the matter to another official or a commissioner, without em dashes.
-- Notices
--   lift-served-rule71 4: a lift tells a member who holds a roster spot that they may be dressed again, in any mode.
--   lift-served-rule71 6: a lift of a rostered member's suspension rings the club's seats (site bells, no room post), as a
--     served one does.
--   ban-grounds 5: ban_player's grounds test is any non-space character.
-- Nothing here posts or DMs anyone at apply time.
--
-- Applied as migration v502_review_rest (2026-12-02); its self-checks passed and tools/sql/grant-audit.sql (with its new
-- checks 11b and 12) returned zero rows. Then a rolled-back probe as anon, a member and a staff member read the league,
-- the record, the cases, the messages, the history and the audit without error.
-- Rehearsal: sql/2026-12-02-review-rest-v503.rehearsal.sql.
-- REHEARSAL (2026-12-02, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back):
-- R0 before: TR3 the only seat's own reply rang the commissioner 0; TR4 a request naming another club 42501; ATP1 the
-- filing staffer reads the internal note 1; ATP4 a staffer's activity lists archived trade requests true; R71-0 the manager
-- who filed the case decided its request went in; R71-2 the manager whose case it came from lifted it went in; R71-4 the
-- lift says dressed again false, the club's Owner told 0; BG5 a ban with blank grounds went in; BG4 with five open cases
-- the expulsion appeal refused; F5 a second expulsion appeal went in; AC3 a guest's league read carries extended_at false;
-- R1 record ran; R2 TR3 the only seat's own reply rang the commissioner 1; TR4 a request naming another club went in to
-- its own true; ATP1 the filing staffer reads the internal note 0; ATP4 a staffer's activity lists archived trade requests
-- false; R71-0 the manager who filed the case decided its request refused 42501; R71-2 the manager whose case it came from
-- lifted it refused 42501; R71-4 the lift says dressed again true, the club's Owner told 1; BG5 a ban with blank grounds
-- refused; BG4 with five open cases the expulsion appeal went in; F5 a second expulsion appeal refused; AC3 a guest's
-- league read carries extended_at true; still working: the commissioner reads the note 1, the archived requests in the
-- activity true, the commissioner lifts it true, a ban with grounds true, a member's league read and record true". A run
-- of R0 alone came first and found the same. A first full run counted the lift's club notice as a room post; with p_room
-- false club_notify rings the seats instead, and that probe's club had none, so the probe now seats an Owner and counts
-- their bell. Not exercised: the weekly report and the rap sheet (each a one-line route filter, held by the self-checks),
-- and _archive_case, which nothing calls yet (the held sweep is its first caller). Afterwards production had no
-- extended_at on the view, no helper, no rehearsal row, no seated Owner and no Season 2 roster spot: nothing stuck.

create or replace function public._official_involved_in_suspension(p_suspension uuid, p_uid uuid)
  returns boolean
  language sql
  stable security definer
  set search_path to ''
as $$
  /* v5.02 (review of v4.93, lift-served-rule71 2; Rule 7.1): what the tools can tell about an official's part in a
     suspension, beyond its own member and its issuer (each door tests those itself): the filer or the target of the case it
     came from, the filer of a suspension request that made it or extends it, and the official who extended it */
  select p_uid is not null and exists (
    select 1 from public.suspensions s where s.id = p_suspension and (
         exists (select 1 from public.action_requests c where c.id = s.request_id and p_uid in (c.profile_id, c.target_profile_id))
      or exists (select 1 from public.suspension_requests q where (q.suspension_id = s.id or q.extends_id = s.id) and q.filed_by = p_uid)
      or exists (select 1 from public.admin_audit a where a.action = 'suspension_extended' and a.target_id = s.id::text and a.actor = p_uid)));
$$;
revoke all on function public._official_involved_in_suspension(uuid, uuid) from public, anon, authenticated;

create or replace function public._archive_case(p_request uuid, p_action text, p_extra jsonb default '{}'::jsonb)
  returns void
  language plpgsql
  security definer
  set search_path to ''
as $$
declare r public.action_requests;
begin
  /* v5.02 (review of v4.93, audit-thread-privacy 3): the one way a case goes into admin_audit. The whole row is always
     stored under 'row', route included, so the v4.91 filter that hides a club's trade request from staff (it looks for
     route 'manager' anywhere in the detail) always sees it; a copy of only the messages or the bells would slip past */
  select * into r from public.action_requests where id = p_request;
  if r.id is null then raise exception 'That case no longer exists.'; end if;
  perform public.log_admin_action(p_action, 'action_request', p_request::text,
    coalesce(p_extra, '{}'::jsonb) || jsonb_build_object('row', to_jsonb(r),
      'messages', coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at) from public.action_messages m where m.request_id = p_request), '[]'::jsonb)));
end $$;
revoke all on function public._archive_case(uuid, text, jsonb) from public, anon, authenticated;

-- appeals-cases 3: the public record carries extended_at, read with the view's owner rights; everything else is as it was
create or replace view public.suspension_record with (security_invoker = false) as
 select s.id, s.profile_id, s.mode, s.games_total, s.ends_at, s.until_season, s.status, s.served_at, s.lifted_at, s.created_at,
    s.season_id, s.team_id, s.reason_codes, s.scope, s.venue, s.request_id,
    ((select count(*) from public.suspension_games g where g.suspension_id = s.id))::integer as games_served,
    public.suspension_running_at(s.*, now()) as running,
    case when public.is_commissioner() or public.is_staff() or s.profile_id = auth.uid() then s.reason else null::text end as reason,
    case when public.is_commissioner() or public.is_staff() then s.created_by else null::uuid end as created_by,
    coalesce(s.grounds, (select c.type from public.action_requests c where c.id = s.request_id and c.type = 'abandonment')) as grounds,
    s.extended_at   -- v5.02 (appeals-cases 3)
   from public.suspensions s
  where public.is_commissioner() or public.is_staff() or s.profile_id = auth.uid() or (s.mode <> 'warning' and s.status <> 'lifted');

do $patch$
declare
  v_fn text[] := array[
    'public.notify_action_message()', 'public.notify_action_message()', 'public.guard_case_insert()',
    'public.weekly_staff_report()', 'public.weekly_staff_report()', 'public.player_rap_sheet(uuid)', 'public.staff_activity(integer)',
    'public.decide_suspension_request(uuid,boolean,text)', 'public.lift_suspension(uuid)', 'public.extend_suspension(uuid,integer,integer,text,text[])',
    'public.guard_appeal_decider()', 'public.assign_case(uuid,uuid)', 'public.decide_position_change(uuid,boolean,text)',
    'public.discipline_from_case(uuid,uuid,text,integer,timestamp with time zone,integer,text,text[],text,boolean,text)',
    'public.lift_suspension(uuid)', 'public.lift_suspension(uuid)', 'public.ban_player(uuid,text)', 'public.link_appeal()',
    'public.guard_action_request_flood()', 'public.s2_league(integer,text[],uuid[])'];
  v_old text[] := array[
    $o$  select profile_id, route, team_id, status, type, coalesce(subject, type::text, 'ticket') as subj into r$o$,
    $o$    if r.route = 'manager' and r.team_id is not null then
      perform create_notification(v.seat, 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text)
        from (select distinct x.seat from public.teams t, unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) x(seat)
               where t.id = r.team_id and x.seat is not null and x.seat <> new.author_id) v;
      if not exists (select 1 from public.teams t where t.id = r.team_id
                      and coalesce(t.owner_profile_id, t.gm_profile_id, t.agm_profile_id) is not null) then
        perform notify_commissioners(array[new.author_id], 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text);
      end if;
    else
      perform notify_commissioners(array[new.author_id], 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text);
    end if;$o$,
    $o$    v_season := new.season_id;
    if new.team_id is null or not exists (select 1 from public.roster_spots rs
                                           where rs.profile_id = new.profile_id and rs.season_id = v_season and rs.team_id = new.team_id) then$o$,
    $o$  select count(*) into v_opened from public.action_requests where created_at > now()-interval '7 days';$o$,
    $o$  select count(*) into v_resolved from public.action_requests where status in ('resolved','denied') and updated_at > now()-interval '7 days';$o$,
    $o$       from public.action_requests where target is not null and v_tag is not null and lower(target)=lower(v_tag)),'[]'::jsonb)$o$,
    $o$    from (select * from public.admin_audit order by created_at desc limit least(coalesce(p_limit,20),50)) a$o$,
    $o$    if v_req.filed_by = v_uid then$o$,
    $o$    if s.profile_id = auth.uid() then raise exception 'You can''t rule on yourself. A commissioner has to.'; end if;$o$,
    $o$    if s.profile_id = auth.uid() then raise exception 'You can''t rule on yourself.'; end if;$o$,
    $o$      raise exception 'You imposed this suspension, so another official decides the appeal (Rule 7.6).';
    end if;$o$,
    $o$'This case involves you $o$ || chr(8212) || $o$ a commissioner has to take it.'$o$,   -- the old text's dash, by code point
    $o$'This is your own request $o$ || chr(8212) || $o$ a colleague or commissioner has to decide it.'$o$,
    $o$'This case involves you. A commissioner has to rule on it.'$o$,
    $o$                     when s.mode = 'games' and exists (select 1 from public.roster_spots rs$o$,
    $o$  /* v4.89: a withdrawn warning is logged as one, as _issue_suspension logs warning_issued */$o$,
    $o$  if nullif(btrim(coalesce(p_reason, '')), '') is null then$o$,
    $o$  else
    new.appeal_of := null;   /* v4.98 (R3): an appeal that names no suspension contests no recorded decision */$o$,
    $o$  if v_open >= 5 and coalesce(new.route, '') <> 'manager' and not (new.type = 'forfeit_appeal'$o$,
    $o$                  'lifted_at', x.lifted_at, 'created_at', x.created_at)$o$];
  v_new text[] := array[
    $n$  select profile_id, route, team_id, status, type, season_id, coalesce(subject, type::text, 'ticket') as subj into r$n$,
    $n$    /* v5.02 (review of v4.93, trade-requests 3 and live-state 2; ruling R6): notify_action_request's one definition, "no
       seat other than the filer": a filer who is the club's only seat no longer leaves a reply ringing nobody. The seats are
       rung only on this season's request (a club's seats read no other, ar_read), else the commissioners. Calls by schema */
    if r.route = 'manager' and r.team_id is not null and r.season_id = public.current_season_id()
       and exists (select 1 from public.teams t, unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) x(seat)
                    where t.id = r.team_id and x.seat is not null and x.seat <> r.profile_id) then
      perform public.create_notification(v.seat, 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text)
        from (select distinct x.seat from public.teams t, unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) x(seat)
               where t.id = r.team_id and x.seat is not null and x.seat <> new.author_id) v;
    else
      perform public.notify_commissioners(array[new.author_id], 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text);
    end if;$n$,
    $n$    v_season := new.season_id;
    /* v5.02 (review of v4.93, trade-requests 4): the club is read here, from the filer's roster spot this season; the form
       sends none, and a club an hour stale (a trade, a claim, the draft) is replaced, never refused */
    select rs.team_id into new.team_id from public.roster_spots rs
     where rs.profile_id = new.profile_id and rs.season_id = v_season order by rs.created_at desc limit 1;
    if new.team_id is null then$n$,
    $n$  select count(*) into v_opened from public.action_requests where created_at > now()-interval '7 days'
     and coalesce(route, '') <> 'manager';   /* v5.02 (audit-thread-privacy 2): a club's trade requests are not league casework */$n$,
    $n$  select count(*) into v_resolved from public.action_requests where status in ('resolved','denied') and updated_at > now()-interval '7 days'
     and coalesce(route, '') <> 'manager';   /* v5.02 */$n$,
    $n$       from public.action_requests where target is not null and v_tag is not null and lower(target)=lower(v_tag)
        and coalesce(route, '') <> 'manager'),'[]'::jsonb)   /* v5.02 (audit-thread-privacy 6): no club's trade request */$n$,
    $n$    /* v5.02 (review of v4.93, audit-thread-privacy 4): a staffer reads what the admin_audit policy lets them read: no row
       that holds a club's trade request (v4.91) */
    from (select * from public.admin_audit a0
           where public.is_commissioner() or not jsonb_path_exists(coalesce(a0.detail, '{}'::jsonb), '$.** ? (@.route == "manager")')
           order by created_at desc limit least(coalesce(p_limit,20),50)) a$n$,
    $n$    /* v5.02 (review of v4.93, lift-served-rule71 0; Rule 7.1): nor on a request whose case they filed or are named in */
    if exists (select 1 from public.action_requests c where c.id = v_req.case_id and v_uid in (c.profile_id, c.target_profile_id)) then
      raise exception 'SUSPENSION REQUEST: This case involves you, so another committee manager or a commissioner decides the request (Rule 7.1).' using errcode = '42501';
    end if;
    if v_req.filed_by = v_uid then$n$,
    $n$    if s.profile_id = auth.uid() then raise exception 'You can''t rule on yourself. A commissioner has to.'; end if;
    /* v5.02 (review of v4.93, lift-served-rule71 2; Rule 7.1): nor on a suspension they had a part in */
    if public._official_involved_in_suspension(p_id, auth.uid()) then
      raise exception 'You had a part in this suspension (its case, its request or an extension), so another official or a commissioner lifts it (Rule 7.1).' using errcode = '42501';
    end if;$n$,
    $n$    if s.profile_id = auth.uid() then raise exception 'You can''t rule on yourself.'; end if;
    /* v5.02 (review of v4.93, lift-served-rule71 2; Rule 7.1) */
    if public._official_involved_in_suspension(p_id, auth.uid()) then
      raise exception 'You had a part in this suspension (its case, its request or an earlier extension), so another official or a commissioner extends it (Rule 7.1).' using errcode = '42501';
    end if;$n$,
    $n$      raise exception 'You imposed this suspension, so another official decides the appeal (Rule 7.6).';
    end if;
    /* v5.02 (review of v4.93, lift-served-rule71 2; Rules 7.1 and 7.6) */
    if public._official_involved_in_suspension(new.suspension_id, auth.uid()) then
      raise exception 'You had a part in this suspension (its case, its request or an extension), so another official decides the appeal (Rule 7.6).' using errcode = '42501';
    end if;$n$,
    $n$'This case involves you, so another official or a commissioner takes it (Rule 7.1).'$n$,
    $n$'This is your own request, so another official or a commissioner decides it (Rule 7.1).'$n$,
    $n$'This case involves you, so another official or a commissioner rules on it (Rule 7.1).'$n$,
    $n$                     /* v5.02 (lift-served-rule71 4): by the roster spot, whatever the mode */
                     when exists (select 1 from public.roster_spots rs$n$,
    $n$  /* v5.02 (review of v4.93, lift-served-rule71 6): a lift of a rostered member's suspension tells the club's seats, as a
     served one does (site bells only, no room post) */
  if s.mode <> 'warning' and s.scope <> 'staff' then
    perform public.club_notify(rs.team_id, 'check',
        coalesce((select gamertag from public.profiles where id = s.profile_id),'A player')||'''s suspension was lifted',
        'They may be dressed again from the club''s next game (Rule 7.2).', null, 'manager', null, null, false)
       from public.roster_spots rs where rs.profile_id = s.profile_id and rs.season_id = public.current_season_id();
  end if;
  /* v4.89: a withdrawn warning is logged as one, as _issue_suspension logs warning_issued */$n$,
    $n$  if coalesce(p_reason, '') !~ '\S' then   /* v5.02 (ban-grounds 5): btrim strips only spaces, so a tab or a newline passed */$n$,
    $n$  else
    /* v5.02 (review of v4.93, F5): an expelled member appeals the ban once (Rule 7.6): a second appeal while one is open or
       once it is decided is refused; the ban screen shows the one filed and its decision */
    if exists (select 1 from public.profiles bp where bp.id = new.profile_id and bp.banned) then
      perform pg_advisory_xact_lock(hashtext('action_requests:' || new.profile_id::text));
      if exists (select 1 from public.action_requests a join public.profiles bp on bp.id = a.profile_id
                  where a.profile_id = new.profile_id and a.type = 'appeal' and a.suspension_id is null
                    and a.created_at >= coalesce(bp.banned_at, '-infinity'::timestamptz)) then
        raise exception 'You have already appealed this expulsion. It may be appealed once (Rule 7.6); its decision is shown on this screen.';
      end if;
    end if;
    new.appeal_of := null;   /* v4.98 (R3): an appeal that names no suspension contests no recorded decision */$n$,
    $n$  if v_open >= 5 and coalesce(new.route, '') <> 'manager' and not (new.type = 'forfeit_appeal'
       or (new.type = 'appeal' and new.suspension_id is null and exists (select 1 from public.profiles bp where bp.id = new.profile_id and bp.banned))   /* v5.02 (ban-grounds 4) */$n$,
    $n$                  'lifted_at', x.lifted_at, 'created_at', x.created_at,
                  'extended_at', x.extended_at)   /* v5.02 (appeals-cases 3): from public.suspension_record, which the caller may read */$n$];
  v_def text; v_out text; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_fn, 1) <> array_length(v_new, 1) then
    raise exception 'v5.02: % functions, % anchors, % replacements', array_length(v_fn, 1), array_length(v_old, 1), array_length(v_new, 1);
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v5.02: anchor % in % matched % times', i, v_fn[i], n; end if;
    execute replace(v_def, v_old[i], v_new[i]);
    v_out := pg_get_functiondef(v_fn[i]::regprocedure);
    if replace(v_out, v_new[i], v_old[i]) <> v_def then raise exception 'v5.02: % changed by more than patch %', v_fn[i], i; end if;
  end loop;
end $patch$;

-- audit-thread-privacy 1 and 5: a staffer who filed a trade request reads no edit history or internal note on it; the role
-- helpers are scalar subqueries, evaluated once per query
alter policy message_history_office_read on public.message_history using (
  source <> 'direct' and ((select public.is_commissioner())
    or ((select public.is_staff()) and (source <> 'action'
        or exists (select 1 from public.action_messages m join public.action_requests r on r.id = m.request_id
                    where m.id = message_history.message_id and coalesce(r.route, '') <> 'manager' and public.can_see_request(r.id))))));
alter policy am_read on public.action_messages using (
  public.can_see_request(request_id) and (coalesce(internal, false) = false or (select public.is_commissioner())
    or ((select public.is_staff()) and exists (select 1 from public.action_requests r where r.id = request_id and coalesce(r.route, '') <> 'manager'))));
alter policy "office reads audit" on public.admin_audit using (
  (select public.is_commissioner())
  or ((select public.is_staff()) and not jsonb_path_exists(coalesce(detail, '{}'::jsonb), '$.** ? (@.route == "manager")')));

do $check$
declare d text;
begin
  d := pg_get_functiondef('public.notify_action_message()'::regprocedure);
  if position('perform notify_commissioners(' in d) > 0 or position('perform create_notification(v.seat' in d) > 0
     or position('x.seat <> r.profile_id' in d) = 0 then raise exception 'v5.02 check: notify_action_message'; end if;
  if position('select rs.team_id into new.team_id' in pg_get_functiondef('public.guard_case_insert()'::regprocedure)) = 0 then raise exception 'v5.02 check: guard_case_insert'; end if;
  if (select count(*) from regexp_matches(pg_get_functiondef('public.weekly_staff_report()'::regprocedure), 'coalesce\(route, ''''\) <> ''manager''', 'g')) <> 2 then
    raise exception 'v5.02 check: weekly_staff_report';
  end if;
  if position('_official_involved_in_suspension' in pg_get_functiondef('public.lift_suspension(uuid)'::regprocedure)) = 0
     or position('_official_involved_in_suspension' in pg_get_functiondef('public.extend_suspension(uuid,integer,integer,text,text[])'::regprocedure)) = 0
     or position('_official_involved_in_suspension' in pg_get_functiondef('public.guard_appeal_decider()'::regprocedure)) = 0 then
    raise exception 'v5.02 check: the involvement helper is not in every door';
  end if;
  if exists (select 1 from pg_proc p where p.proname in ('assign_case', 'decide_position_change', 'discipline_from_case')
              and position(chr(8212) in pg_get_functiondef(p.oid)) > 0 and position('a commissioner has to take it' in pg_get_functiondef(p.oid)) > 0) then
    raise exception 'v5.02 check: a refusal still has its em dash';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'suspension_record' and column_name = 'extended_at')
     or not has_table_privilege('anon', 'public.suspension_record', 'SELECT') then
    raise exception 'v5.02 check: suspension_record';
  end if;
  if has_function_privilege('authenticated', 'public._official_involved_in_suspension(uuid,uuid)', 'execute')
     or has_function_privilege('authenticated', 'public._archive_case(uuid,text,jsonb)', 'execute') then
    raise exception 'v5.02 check: a private helper is executable by an API role';
  end if;
end $check$;
