-- v5.00 (2026-12-02): the database half of the rulings the commissioner made on the review of v4.91 to v4.93.
--
-- Commissioner, 2026-12-02, asked whether to send every fix with a recommendation on each call: "Yes, send all", which
-- made each recommendation a ruling. This record carries R2 to R6; R1 (Rule 7.1) is rule text only, R7 (trade requests
-- outside the Trade Hub setting) and R9 (the classic case-thread read) are site only, and R8 (message edit and delete on
-- the Season 2 site) ships on its own. Held, and not touched here: the rest of db/s2-deadline (the sweep, the deadline
-- post, decided requests, bells) and the dormant Rule 7.8 abandonment work.
--
--   R2  Expulsion appeals (ban-grounds 1): only a commissioner decides the appeal of a ban. guard_appeal_decider treats an
--       appeal with no suspension named, from a member banned when it is decided, as an expulsion appeal and refuses
--       anyone but a commissioner; for a ban entered from November 30, 2026, the commissioner enters a new vote's result.
--   R3  Extensions (lift-served-rule71 1): an extension is a new decision, appealable once on its own. suspensions gains
--       extended_at (extend_suspension stamps it); an appeal records the decision it contests (action_requests.appeal_of,
--       set by link_appeal under the per-member lock), and the one-appeal index is one per decision:
--       action_requests_one_appeal_per_decision (suspension_id, appeal_of) NULLS NOT DISTINCT replaces
--       action_requests_one_appeal_per_suspension. The flood guard's cap exemption reads the same test. The extension
--       notice says so. The Season 2 league read carries extended_at so the appeal form can tell.
--   R4  Departure suspensions (lift-served-rule71 3): a non-commissioner lifts one only after the member's appeal of it is
--       granted (resolved); commissioners keep the power (Rules 7.2 paragraph 7 and 7.6 paragraph 3).
--   R5  Trade requests (F3, appeals-cases 2): one open trade request per player at a time, counted on route manager, for
--       every filer and under the per-member lock; the league office's five-open cap no longer applies to one.
--   R6  Old requests (audit-thread-privacy 7): a club's seats read, answer and see the thread of only the current season's
--       trade requests (ar_read, ar_update, can_see_request, which am_read, am_insert and message_history follow).
-- Nothing here posts or DMs anyone at apply time.
--
-- Applied as migration v498_rulings_r1_r7 (2026-12-02); its self-checks passed and tools/sql/grant-audit.sql returned zero
-- rows.
-- Shipped as v5.00: a parallel session pushed v4.98 and v4.99 (the FAQ rewrite fixes) to origin/main after this
-- migration was applied, so the release took the next free number. The text below is the migration as applied; the
-- comments it wrote into the functions say v4.98 and mean this release.
-- INCIDENT: the s2_league part of R3 below broke the Season 2 site's league read for about eight minutes (s2_league runs as
-- the caller, who cannot read public.suspensions); sql/2026-12-02-league-read-hotfix-v500b.sql took it out again.
-- Rehearsal: sql/2026-12-02-rulings-r1-r7-v500.rehearsal.sql.
-- REHEARSAL (2026-12-02, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back):
-- R0 before: R2 a committee manager denied an expulsion appeal 1; R3 an appeal of the extension after one of the
-- suspension refused; R4 a committee manager lifted a departure suspension with no appeal true; R5 a second open trade
-- request went in, with five league cases open a trade request refused; R6 a seat reads a Season 1 request 1, opens its
-- thread true, answers it 1; R1 record ran; R2 R2 a committee manager deciding an expulsion appeal 42501, a commissioner
-- 1; R3 a second appeal of the suspension refused, an appeal of the extension went in, a second appeal of the extension
-- refused, the notice says so true, extended_at stamped true; R4 a committee manager lifting a departure suspension with
-- no appeal 42501, after the appeal was granted true, a commissioner with no appeal true; R5 a second open trade request
-- 42501, one after the first is answered true, with five league cases open a trade request went in and a sixth
-- complaint refused; R6 a seat reads a Season 1 request 0, opens its thread false, answers it 0; this season's: reads 1,
-- opens true, answers 1; the league read carries extended_at true". A run of R0 alone came first and found the same. A
-- first full run failed R3 as written: its probe suspension was issued and extended in one transaction, where now() is one
-- instant, so the extension carried the suspension's own time; the probe now issues it a day earlier (a real extension
-- always comes later). Afterwards production had no extended_at or appeal_of column, the old one-appeal index, no
-- Season 2 roster spot, no seated Owner and no rehearsal row: nothing stuck.

alter table public.suspensions add column if not exists extended_at timestamptz;
comment on column public.suspensions.extended_at is
  'v4.98 (R3): when the suspension was last extended (extend_suspension); an extension is a new decision, appealable once on its own (Rule 7.6)';
alter table public.action_requests add column if not exists appeal_of timestamptz;
comment on column public.action_requests.appeal_of is
  'v4.98 (R3): the decision an appeal contests: its suspension''s created_at, or extended_at once extended (link_appeal sets it)';

do $patch$
declare
  v_fn text[] := array['public.extend_suspension(uuid,integer,integer,text,text[])', 'public.extend_suspension(uuid,integer,integer,text,text[])',
                       'public.extend_suspension(uuid,integer,integer,text,text[])', 'public.link_appeal()', 'public.link_appeal()',
                       'public.guard_action_request_flood()', 'public.guard_action_request_flood()', 'public.guard_action_request_flood()',
                       'public.guard_appeal_decider()', 'public.lift_suspension(uuid)', 'public.can_see_request(uuid)',
                       'public.s2_league(integer,text[],uuid[])'];
  v_old text[] := array[
    $o$    update public.suspensions set games_total = games_total + p_games,
$o$,
    $o$    update public.suspensions set ends_at = v_new,
$o$,
    $o$    ' You may appeal at any time (Rule 7.6).', 'rulebook', null);$o$,
    $o$    if exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = new.suspension_id) then
      raise exception 'You have already appealed this suspension. Each suspension may be appealed once (Rule 7.6).';
    end if;
$o$,
    $o$  else
    new.dept := coalesce(new.dept, 'officiating');$o$,
    $o$  if public.is_commissioner() or public.is_staff() or coalesce(current_setting('app.abandonment_case', true), '') = '1' then return new; end if;
$o$,
    $o$  if v_open >= 5 and not (new.type = 'forfeit_appeal'$o$,
    $o$               and not exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = x.id)))) then$o$,
    $o$  if new.suspension_id is not null then
    select * into s from public.suspensions where id = new.suspension_id;$o$,
    $o$  if not (public.is_commissioner() or public.is_any_committee_manager(auth.uid())$o$,
    $o$      or (r.route = 'manager' and public.is_gm_of(r.team_id))
$o$,
    $o$                  'lifted_at', x.lifted_at, 'created_at', x.created_at)$o$];
  v_new text[] := array[
    $n$    /* v4.98 (commissioner, 2026-12-02, ruling R3): an extension is a new decision, appealable once on its own */
    update public.suspensions set games_total = games_total + p_games, extended_at = now(),
$n$,
    $n$    update public.suspensions set ends_at = v_new, extended_at = now(),   /* v4.98 (R3) */
$n$,
    $n$    ' An extension is a new decision: you may appeal it on its own, once, at any time (Rule 7.6).', 'rulebook', null);   /* v4.98 (R3) */$n$,
    $n$    /* v4.98 (commissioner, 2026-12-02, ruling R3: an extension is a new decision, appealable once on its own): an appeal
       records the decision it contests, the suspension as issued or as last extended, and each decision is appealed once
       (the index action_requests_one_appeal_per_decision). One filer's filings are counted one at a time (the flood
       guard's lock, taken here too: that guard lets staff and commissioners through before it) */
    perform pg_advisory_xact_lock(hashtext('action_requests:' || new.profile_id::text));
    new.appeal_of := coalesce(s.extended_at, s.created_at);
    if exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = new.suspension_id
                and a.appeal_of is not distinct from new.appeal_of) then
      raise exception 'You have already appealed this decision. Each decision may be appealed once, and an extension is a new decision you may appeal on its own (Rule 7.6).';
    end if;
$n$,
    $n$  else
    new.appeal_of := null;   /* v4.98 (R3): an appeal that names no suspension contests no recorded decision */
    new.dept := coalesce(new.dept, 'officiating');$n$,
    $n$  /* v4.98 (commissioner, 2026-12-02, ruling R5): one open trade request per player at a time, counted on route manager,
     for every filer (staff and commissioners included, so before their return below) and under the per-member lock. The
     league office's cap below does not count or apply to one: a club's request is the club's to close (F3, appeals-cases 2) */
  if new.route = 'manager' then
    perform pg_advisory_xact_lock(hashtext('action_requests:' || new.profile_id::text));
    if exists (select 1 from public.action_requests a where a.profile_id = new.profile_id and a.route = 'manager'
                and a.status not in ('resolved', 'denied')) then
      raise exception 'You already have an open trade request. Your club''s front office answers it before you file another (Rule 2.3).'
        using errcode = '42501';
    end if;
  end if;
  if public.is_commissioner() or public.is_staff() or coalesce(current_setting('app.abandonment_case', true), '') = '1' then return new; end if;
$n$,
    $n$  if v_open >= 5 and coalesce(new.route, '') <> 'manager' and not (new.type = 'forfeit_appeal'$n$,
    $n$               and not exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = x.id
                                and a.appeal_of is not distinct from coalesce(x.extended_at, x.created_at))))) then   /* v4.98 (R3): this decision */$n$,
    $n$  /* v4.98 (commissioner, 2026-12-02, ruling R2): only a commissioner decides the appeal of a ban, and for a ban entered
     from November 30, 2026, enters the result of a new vote (Rules 7.2 and 7.6). The ban screen's appeal names no
     suspension, so an appeal with none, from a member banned when it is decided, is an expulsion appeal; a committee
     manager could close one, and could not have lifted the ban had they granted it (unban_player) */
  if new.suspension_id is null and exists (select 1 from public.profiles p where p.id = new.profile_id and p.banned) then
    raise exception 'An appeal of an expulsion is decided only by a commissioner; for a ban entered on or after November 30, 2026, the commissioner enters the result of a new vote of league staff and the commissioners (Rules 7.2 and 7.6).'
      using errcode = '42501';
  end if;
  if new.suspension_id is not null then
    select * into s from public.suspensions where id = new.suspension_id;$n$,
    $n$  /* v4.98 (commissioner, 2026-12-02, ruling R4): a suspension for leaving the league Discord (Rule 7.2 paragraph 7) is
     lifted only once the member's appeal of it is granted (Rule 7.6 paragraph 3); a commissioner keeps the power to lift
     one at any time */
  if not public.is_commissioner() and coalesce(s.grounds, '') = 'departure'
     and not exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = p_id and a.status = 'resolved') then
    raise exception 'A suspension for leaving the league Discord is lifted only when the member''s appeal of it is granted (Rules 7.2 and 7.6). Grant the appeal first; a commissioner may lift it at any time.'
      using errcode = '42501';
  end if;
  if not (public.is_commissioner() or public.is_any_committee_manager(auth.uid())$n$,
    $n$      /* v4.98 (commissioner, 2026-12-02, ruling R6): a club's seats read only the current season's trade requests, so a
         later front office does not read what players wrote to an earlier one (Rule 2.3) */
      or (r.route = 'manager' and public.is_gm_of(r.team_id) and r.season_id = (select public.current_season_id()))
$n$,
    $n$                  'lifted_at', x.lifted_at, 'created_at', x.created_at,
                  'extended_at', (select s.extended_at from public.suspensions s where s.id = x.id))   /* v4.98 (R3): the appeal form tells a decision already appealed */$n$];
  v_def text; v_out text; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_fn, 1) <> array_length(v_new, 1) then
    raise exception 'v4.98: % functions, % anchors, % replacements', array_length(v_fn, 1), array_length(v_old, 1), array_length(v_new, 1);
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v4.98: anchor % in % matched % times', i, v_fn[i], n; end if;
    execute replace(v_def, v_old[i], v_new[i]);
    v_out := pg_get_functiondef(v_fn[i]::regprocedure);
    if replace(v_out, v_new[i], v_old[i]) <> v_def then raise exception 'v4.98: % changed by more than patch %', v_fn[i], i; end if;
  end loop;
end $patch$;

-- R3: one appeal per decision. No appeal is linked to a suspension yet and no suspension has been extended (production,
-- 2026-12-02), so nothing needs a value before the index; the self-checks below hold that.
drop index if exists public.action_requests_one_appeal_per_suspension;
create unique index if not exists action_requests_one_appeal_per_decision on public.action_requests (suspension_id, appeal_of) nulls not distinct
  where type = 'appeal' and suspension_id is not null;

-- R6: the seats' clause in the two policies; everything else in them is as it was (v4.93), with the helpers named by schema
alter policy ar_read on public.action_requests using (
  (profile_id = (select auth.uid())) or public.is_commissioner()
  or (coalesce(route, '') <> 'manager' and public.is_staff() and not public.is_media_only_staff((select auth.uid())))
  or (route = 'manager' and public.is_gm_of(team_id) and season_id = (select public.current_season_id()))   -- v4.98 (R6)
  or (type = 'forfeit_appeal' and public.is_gm_of(team_id))
  or (type = 'stats_correction' and public.is_gm_of(team_id)));
alter policy ar_update on public.action_requests using (
  public.is_commissioner()
  or (public.is_staff() and not public.is_media_only_staff((select auth.uid()))
      and target_profile_id is distinct from (select auth.uid()) and profile_id is distinct from (select auth.uid()))
  or (route = 'manager' and public.is_gm_of(team_id) and season_id = (select public.current_season_id())));   -- v4.98 (R6)

do $check$
declare d text;
begin
  d := pg_get_functiondef('public.extend_suspension(uuid,integer,integer,text,text[])'::regprocedure);
  if (length(d) - length(replace(d, 'extended_at = now()', ''))) / length('extended_at = now()') <> 2
     or position('You may appeal at any time (Rule 7.6).' in d) > 0 then raise exception 'v4.98 check: extend_suspension'; end if;
  d := pg_get_functiondef('public.link_appeal()'::regprocedure);
  if position('new.appeal_of := coalesce(s.extended_at, s.created_at);' in d) = 0 or position('new.appeal_of := null;' in d) = 0 then
    raise exception 'v4.98 check: link_appeal';
  end if;
  d := pg_get_functiondef('public.guard_action_request_flood()'::regprocedure);
  if position('if new.route = ''manager'' then' in d) = 0 or position('coalesce(new.route, '''') <> ''manager''' in d) = 0
     or position('a.appeal_of is not distinct from coalesce(x.extended_at, x.created_at)' in d) = 0 then
    raise exception 'v4.98 check: guard_action_request_flood';
  end if;
  if position('An appeal of an expulsion is decided only by a commissioner' in pg_get_functiondef('public.guard_appeal_decider()'::regprocedure)) = 0 then
    raise exception 'v4.98 check: guard_appeal_decider';
  end if;
  if position('coalesce(s.grounds, '''') = ''departure''' in pg_get_functiondef('public.lift_suspension(uuid)'::regprocedure)) = 0 then
    raise exception 'v4.98 check: lift_suspension';
  end if;
  if position('r.season_id = (select public.current_season_id())' in pg_get_functiondef('public.can_see_request(uuid)'::regprocedure)) = 0 then
    raise exception 'v4.98 check: can_see_request';
  end if;
  if position('''extended_at'', (select s.extended_at from public.suspensions s where s.id = x.id)' in pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure)) = 0 then
    raise exception 'v4.98 check: s2_league';
  end if;
  if exists (select 1 from pg_indexes where indexname = 'action_requests_one_appeal_per_suspension')
     or not exists (select 1 from pg_indexes where indexname = 'action_requests_one_appeal_per_decision' and indexdef ~* 'nulls not distinct') then
    raise exception 'v4.98 check: the one-appeal index';
  end if;
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'action_requests' and policyname in ('ar_read', 'ar_update')
        and qual ~ 'current_season_id') <> 2 then
    raise exception 'v4.98 check: ar_read and ar_update';
  end if;
  if exists (select 1 from public.admin_audit where action = 'suspension_extended')
     or exists (select 1 from public.action_requests where type = 'appeal' and suspension_id is not null and appeal_of is null) then
    raise exception 'v4.98 check: an extension or a linked appeal predates the new columns; give it its value before the index';
  end if;
end $check$;
