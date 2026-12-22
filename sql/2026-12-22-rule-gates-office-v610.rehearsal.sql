-- REHEARSAL for v6.10 (sql/2026-12-22-rule-gates-office-v610.sql) on the live database. The main session runs this
-- whole file as ONE execute_sql call: one call is one transaction, and the closing uncaught raise rolls all of it back.
-- Agents never run it. There is no transaction statement here. The record is below byte for byte, then one probe block.
--
-- Handlers: the probe block has none of its own, so nothing can catch its closing raise and nothing before it can
-- commit. Inside it, a pass that acts as a person undoes itself (SQLSTATE ZZ001, caught by that code alone), and a
-- refusal a probe expects is caught by its own code alone (P0001). Any other error ends the run and rolls it back.
-- There is no "when others" anywhere. This is the form of sql/2026-12-19-office-undo-waiver-v597.rehearsal.sql.
--
-- No table lock is taken: the record replaces function bodies, and the probes read, and write a few rows inside passes
-- that undo themselves. The forfeit path of the appearance check and the discipline doors that write are never run.
--
-- The result names no member: it carries counts, yes or no, refusal texts and game days.
-- Expected result: ERROR "REHEARSAL OK (rolled back): {...}". "REHEARSAL FAILED" lists the probes that did not hold.
-- A probe with no real row to act on says NOT RUN and why, and does not fail the run.
-- Read P5b before the apply: each pair it counts is a forfeit the next box score written to that game would record.
-- The probes are the reviewed package's own P2 to P5. P1, P6 and P7 probed the rows that are held.
-- It ran once, on production, on 2026-12-22 at 3:42 PM ET, and ended as expected. The record's header holds the result.
-- The record is applied, so a second run stops at the patch (each old text is gone).

set local lock_timeout = '2s';

-- 0) what this record stands on
do $pre$
declare n int;
begin
  if to_regprocedure('public.suspension_was_running_at(public.suspensions,timestamp with time zone)') is null then
    raise exception 'v6.10 gates: public.suspension_was_running_at is missing (the v5.87 record)';
  end if;
  if to_regclass('public.role_conflict_exemptions') is null then
    raise exception 'v6.10 gates: the exemption table is missing';
  end if;
  /* mirror-management-v1 takes the exemption bypass out of two doors on the reading that the Season 1 exemptions ended
     at the rollover (start_next_season empties the table). A row here means someone holds an exemption today. */
  select count(*) into n from public.role_conflict_exemptions;
  if n > 0 then
    raise exception 'v6.10 gates: role_conflict_exemptions holds % rows. Read them with the commissioner before this record takes the bypass away (Rule 2.7).', n;
  end if;
end $pre$;

-- 1) the changes: (order, function, finding, old text, new text). Rows of one function are applied in this order.
create temp table rule_gates_office_rows (ord int not null, fn text not null, finding text not null, old_text text not null, new_text text not null) on commit drop;
insert into pg_temp.rule_gates_office_rows (ord, fn, finding, old_text, new_text) values
  (1, 'public.apply_application_decision(text,uuid,boolean)', 'management-8', $o$else 'The league office did not approve your application to own a club this time. You can reapply any time.' end, null, null);$o$, $n$/* v6.10 (audit of 2026-12-22, mirror-management-8; Rule 2.6): an owner application is decided only after
                applications close (guard_owner_app_hold), and one filed again after the close is refused
                (guard_owner_app_deadline), so "You can reapply any time." was not true of it. The staff denial below
                keeps those words: a staff application may be filed again at any time. */
             else 'The league office did not approve your application to own a club this time. You may apply again when owner applications open for a later season (Rule 2.6).' end, null, null);$n$),
  (2, 'public.apply_application_decision(text,uuid,boolean)', 'management-v1', $o$elsif public.holds_club_seat(v_app.profile_id)
            and not public.is_role_exempt(v_app.profile_id)
            and not public.is_media_only_list(v_app.departments) then$o$, $n$/* v6.10 (audit of 2026-12-22, mirror-management-v1; Rule 2.7: "No staff role is exempt from this rule."): the club
         seat test stands alone. It passed an application that named Media alone, and a member with a
         role_conflict_exemptions row. Season 2 has no Media role (commissioner, 2026-10-22: "we will not have that role
         next season"), and the Season 1 exemptions ended at the rollover (the v4.58 record, point 6). */
      elsif public.holds_club_seat(v_app.profile_id) then$n$),
  (3, 'public.decide_owner_application(uuid,boolean,text)', 'management-8', $o$v_note := 'Your application to own a club was not approved this time. You can reapply any time.';$o$, $n$/* v6.10 (audit of 2026-12-22, mirror-management-8; Rule 2.6): the decision comes after applications close and a
       refile after the close is refused, so "any time" was not true (apply_application_decision says the same) */
    v_note := 'Your application to own a club was not approved this time. You may apply again when owner applications open for a later season (Rule 2.6).';$n$),
  (4, 'public.set_staff_profile(uuid,text[],text)', 'management-v1', $o$if v_role = 'staff'
     and public.holds_club_seat(p_target)
     and not public.is_role_exempt(p_target)
     and not public.is_media_only_list(p_departments) then
    raise exception 'That staff member holds a club seat, so Media is the only department they may carry (Rule 2.7). Vacate the seat first to add other departments.';$o$, $n$/* v6.10 (audit of 2026-12-22, mirror-management-v1; Rule 2.7: "No staff role is exempt from this rule."): the comment
     above is the rule as it stood in Season 1. Season 2 has no Media role and no exemption, so a staff member who holds
     a club seat carries no department at all until the seat is vacated (the v4.58 record, point 6). */
  if v_role = 'staff'
     and public.holds_club_seat(p_target) then
    raise exception 'That staff member holds a club seat. No league staff role may be held alongside a club seat (Rule 2.7). Vacate the seat first.';$n$),
  (5, 'public._issue_suspension(uuid,text,integer,timestamp with time zone,integer,text,text[],text,boolean,uuid)', 'discipline-14', $o$if v_mode <> 'warning' and coalesce(btrim(v_text),'') = '' then
    raise exception 'Say why. A suspension has to state its grounds: the member may appeal them at any time (Rule 7.6).';$o$, $n$/* v6.10 (audit of 2026-12-22, mirror-discipline-14; Rule 7.2: "the notice states the length and the grounds"): a
     formal warning states its grounds too. A warning under a heading always had words. Only a warning for conduct on the
     ice with nothing written got through, and reached the member as "No reason was recorded." */
  if coalesce(btrim(v_text),'') = '' then
    raise exception 'Say why. A warning or a suspension has to state its grounds: the member is told them and may appeal at any time (Rules 7.2 and 7.6).';$n$),
  (6, 'public.check_suspended_appearances(uuid)', 'discipline-v2', $o$and public.suspension_running_at(
             (select x from public.suspensions x where x.id = s.id and x.status = 'active') ,
             coalesce(g.scheduled_at, now()))$o$, $n$/* v6.10 (audit of 2026-12-22, mirror-discipline-v2; Rule 7.2: "a game played while the player's playing
          suspension runs"): the suspension as it stood at puck drop (suspension_was_running_at, the v5.87 reading), not
          by its status today. A suspension to a date is marked served within minutes of 11:59 PM on its last day, so a
          late game of that night that went final after midnight, and a box score filed the next day, passed unchecked.
          A lifted suspension stays out: the join above reads active and served only.
          Review, 2026-12-22: a served suspension is read only for a game that began before it was marked served. A
          suspension counted in games is read from the games counted toward it, and a counted game that is voided or
          reopened later loses its count (count_suspension_games, which counts again only for an active suspension).
          By its terms alone such a suspension would read as running for good, and every later game the player
          dressed for would be recorded as a forfeit. A served suspension with no served time on it is left out. */
       and public.suspension_was_running_at(s, coalesce(g.scheduled_at, now()))
       and (s.status = 'active' or coalesce(g.scheduled_at, now()) < s.served_at)$n$);

-- 2) every patched function as it stands before the first change, for the self-check
create temp table rule_gates_office_before on commit drop as
select p.oid as fn_oid, p.prosecdef, p.proconfig, p.proacl::text as acl, p.proowner, p.provolatile,
       pg_get_function_arguments(p.oid) as args, pg_get_function_result(p.oid) as result, md5(p.prosrc) as src_md5
  from pg_proc p
 where p.oid in (select distinct (r.fn::regprocedure)::oid from pg_temp.rule_gates_office_rows r);

-- 3) the patch: each old text must be in its function's live definition exactly once
do $patch$
declare r record; v_def text; n int; v_rows int; v_fns int;
begin
  select count(*), count(distinct fn) into v_rows, v_fns from pg_temp.rule_gates_office_rows;
  if v_rows <> 6 or v_fns <> 5 or (select count(distinct ord) from pg_temp.rule_gates_office_rows) <> 6 then
    raise exception 'v6.10 gates: % rows in % functions, expected 6 rows in 5', v_rows, v_fns;
  end if;
  if exists (select 1 from pg_temp.rule_gates_office_rows where old_text = '' or new_text = '' or old_text = new_text) then
    raise exception 'v6.10 gates: a row has an empty text, or changes nothing';
  end if;
  if (select count(*) from pg_temp.rule_gates_office_before) <> 5 then
    raise exception 'v6.10 gates: % functions were read before the patch, expected 5', (select count(*) from pg_temp.rule_gates_office_before);
  end if;
  for r in select * from pg_temp.rule_gates_office_rows order by ord loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    n := (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text);
    if n <> 1 then
      raise exception 'v6.10 gates: row % (%): the old text is in the live definition % times, not once: %', r.ord, r.fn, n, left(r.old_text, 90);
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end $patch$;

-- 4) self-checks
do $chk$
declare r record; v_def text; n int;
begin
  -- every row landed: its new text is in the function exactly once, and its old text is gone
  for r in select * from pg_temp.rule_gates_office_rows order by ord loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    n := (length(v_def) - length(replace(v_def, r.new_text, ''))) / length(r.new_text);
    if n <> 1 then
      raise exception 'v6.10 gates check: row % (%): the new text is in the function % times, not once', r.ord, r.fn, n;
    end if;
    if position(r.old_text in v_def) > 0 then
      raise exception 'v6.10 gates check: row % (%): the old text is still in the function', r.ord, r.fn;
    end if;
  end loop;
  -- these are gone from the whole function, comments aside
  for r in select * from (values
    ('public.apply_application_decision(text,uuid,boolean)', 'public.is_role_exempt('),
    ('public.apply_application_decision(text,uuid,boolean)', 'public.is_media_only_list('),
    ('public.apply_application_decision(text,uuid,boolean)', 'to own a club this time. You can reapply any time.'),
    ('public.decide_owner_application(uuid,boolean,text)', 'You can reapply any time.'),
    ('public.set_staff_profile(uuid,text[],text)', 'public.is_role_exempt('),
    ('public.set_staff_profile(uuid,text[],text)', 'public.is_media_only_list('),
    ('public.set_staff_profile(uuid,text[],text)', 'so Media is the only department they may carry'),
    ('public._issue_suspension(uuid,text,integer,timestamp with time zone,integer,text,text[],text,boolean,uuid)', 'if v_mode <> ''warning'' and coalesce(btrim(v_text),'''') = '''' then'),
    ('public.check_suspended_appearances(uuid)', 'x.status = ''active'''),
    ('public.check_suspended_appearances(uuid)', 'public.suspension_running_at(')
    ) t(fn, frag) loop
    if position(r.frag in pg_get_functiondef(r.fn::regprocedure)) > 0 then
      raise exception 'v6.10 gates check: % still holds "%"', r.fn, r.frag;
    end if;
  end loop;
  -- the staff denial keeps its words: Rule 2.6 lets a staff application be filed again at any time
  if position('did not approve your staff application this time. You can reapply any time.'
              in pg_get_functiondef('public.apply_application_decision(text,uuid,boolean)'::regprocedure)) = 0 then
    raise exception 'v6.10 gates check: the staff denial lost its sentence';
  end if;
  -- the appearance check still leaves a lifted suspension out, and reads the suspension as it stood at puck drop
  v_def := pg_get_functiondef('public.check_suspended_appearances(uuid)'::regprocedure);
  if position('and s.status in (''active'',''served'')' in v_def) = 0
     or position('and public.suspension_was_running_at(s, coalesce(g.scheduled_at, now()))' in v_def) = 0 then
    raise exception 'v6.10 gates check: check_suspended_appearances does not read active and served suspensions as they stood at puck drop';
  end if;
  -- (review, 2026-12-22) ...and a served suspension only for a game that began before it was marked served
  if position('and (s.status = ''active'' or coalesce(g.scheduled_at, now()) < s.served_at)' in v_def) = 0
     or not exists (select 1 from pg_attribute a where a.attrelid = 'public.suspensions'::regclass and a.attname = 'served_at'
                       and a.atttypid = 'timestamp with time zone'::regtype and not a.attisdropped) then
    raise exception 'v6.10 gates check: check_suspended_appearances does not hold a served suspension to games that began before it was served';
  end if;
  -- nothing but the bodies changed: definer, search_path, grants, owner, volatility, arguments and result are as before,
  -- and every one of the 5 bodies did change
  select count(*) into n from pg_temp.rule_gates_office_before b join pg_proc p on p.oid = b.fn_oid
   where p.prosecdef = b.prosecdef and p.proconfig is not distinct from b.proconfig and p.proacl::text is not distinct from b.acl
     and p.proowner = b.proowner and p.provolatile = b.provolatile
     and pg_get_function_arguments(p.oid) = b.args and pg_get_function_result(p.oid) = b.result
     and md5(p.prosrc) <> b.src_md5;
  if n <> 5 then
    raise exception 'v6.10 gates check: % of 5 functions changed their body and nothing else', n;
  end if;
  /* the pin: each patched body is the one proved offline (md5 of prosrc, from the live bodies of 2026-12-22 with these
     rows applied). The record is sent to the database inline, so a row that arrived changed in any way stops it here. */
  for r in select * from (values
    ('public.apply_application_decision(text,uuid,boolean)', '374ea0fb2c366b537bb54c64f2126c9f'),
    ('public.decide_owner_application(uuid,boolean,text)', 'ba15b631fe6d5f777d67f30d4952d877'),
    ('public.set_staff_profile(uuid,text[],text)', '0d00bf23b42c45bfb7da028360a3bb1a'),
    ('public._issue_suspension(uuid,text,integer,timestamp with time zone,integer,text,text[],text,boolean,uuid)', 'f2483732c8f41bac720c1f8c9524ff79'),
    ('public.check_suspended_appearances(uuid)', '928b8efe96bb6c1bf60a72aaba1ab63a')
    ) t(fn, body_sum) loop
    if (select md5(p.prosrc) from pg_proc p where p.oid = r.fn::regprocedure) is distinct from r.body_sum then
      raise exception 'v6.10 gates check: the body of % is not the one proved offline', r.fn;
    end if;
  end loop;
end $chk$;

-- THE PROBES. Same transaction as the record above. The closing raise is uncaught, so everything rolls back.
do $probe$
declare
  out jsonb := '{}'::jsonb;
  bad text[] := '{}';
  c uuid;              -- a commissioner in good standing, to act as
  m uuid;              -- the member a probe acts as or on
  t uuid;              -- a staff member
  v_reg uuid; v_season uuid; v_game uuid;
  v_depts text[]; v_tz text;
  v_j jsonb; v_msg text; v_msg2 text; v_hint text; v_def text;
  n int; n2 int; n3 int; v_ret int; v_ever boolean;
begin
  select p.id into c from public.profiles p
   where p.role::text = 'commissioner' and not coalesce(p.banned, false) and p.deleted_at is null order by p.id limit 1;
  if c is null then
    raise exception 'REHEARSAL FAILED (rolled back): no commissioner in good standing to act as';
  end if;

  -- P2 management-8: the sentence each door sends a denied owner applicant, and the staff denial left as it was
  v_def := pg_get_functiondef('public.apply_application_decision(text,uuid,boolean)'::regprocedure);
  v_j := jsonb_build_object(
    'office_door', position('did not approve your application to own a club this time. You may apply again when owner applications open for a later season (Rule 2.6).' in v_def) > 0,
    'classic_door', position('was not approved this time. You may apply again when owner applications open for a later season (Rule 2.6).'
                             in pg_get_functiondef('public.decide_owner_application(uuid,boolean,text)'::regprocedure)) > 0,
    'staff_denial_kept', position('did not approve your staff application this time. You can reapply any time.' in v_def) > 0);
  out := out || jsonb_build_object('P2_owner_denial', v_j,
    'P2_pending_owner_applications', (select count(*) from public.owner_applications a where a.status = 'pending'));
  if v_j <> '{"office_door": true, "classic_door": true, "staff_denial_kept": true}'::jsonb then bad := bad || 'P2'::text; end if;

  -- P3 management-v1: who the club seat test touches today, then the staff profile door as a commissioner
  select count(*) into n from public.profiles p where p.role::text = 'staff' and public.holds_club_seat(p.id);
  select count(*) into n2 from public.staff_applications a where a.status = 'pending' and public.holds_club_seat(a.profile_id);
  select count(*) into n3 from public.role_conflict_exemptions;
  out := out || jsonb_build_object('P3_staff_holding_a_club_seat', n, 'P3_pending_staff_applications_from_seat_holders', n2,
                                   'P3_exemption_rows', n3);
  -- a. a staff member who holds a club seat: saving their staff profile as it is, is refused with the new words
  t := null;
  select p.id, p.departments, p.timezone into t, v_depts, v_tz from public.profiles p
   where p.role::text = 'staff' and public.holds_club_seat(p.id) order by p.id limit 1;
  if t is null then
    out := out || jsonb_build_object('P3a_seat_holder_refused', 'NOT RUN: no staff member holds a club seat');
  else
    v_msg := null;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
      begin
        perform public.set_staff_profile(t, v_depts, v_tz);
        v_msg := 'WENT THROUGH';
      exception when sqlstate 'P0001' then
        v_msg := sqlerrm;
      end;
      execute 'reset role'; perform set_config('request.jwt.claims', '', true);
      raise exception using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null;
    end;
    out := out || jsonb_build_object('P3a_seat_holder_refused', v_msg);
    if v_msg is distinct from 'That staff member holds a club seat. No league staff role may be held alongside a club seat (Rule 2.7). Vacate the seat first.' then
      bad := bad || 'P3a'::text;
    end if;
  end if;
  -- b. a staff member with no club seat: the same save goes through, as before
  t := null;
  select p.id, p.departments, p.timezone into t, v_depts, v_tz from public.profiles p
   where p.role::text = 'staff' and not public.holds_club_seat(p.id) and not coalesce(p.banned, false) and p.deleted_at is null
   order by p.id limit 1;
  if t is null then
    out := out || jsonb_build_object('P3b_other_staff_saved', 'NOT RUN: no staff member without a club seat');
  else
    v_msg := null;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
      begin
        perform public.set_staff_profile(t, v_depts, v_tz);
        v_msg := 'went through';
      exception when sqlstate 'P0001' then
        v_msg := sqlerrm;
      end;
      execute 'reset role'; perform set_config('request.jwt.claims', '', true);
      raise exception using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null;
    end;
    out := out || jsonb_build_object('P3b_other_staff_saved', v_msg);
    if v_msg is distinct from 'went through' then bad := bad || 'P3b'::text; end if;
  end if;

  -- P4 discipline-14: a commissioner issues a formal warning with no heading and nothing written. Refused, before any
  -- row is written, by the door every warning from a person goes through.
  m := null;
  select p.id into m from public.profiles p
   where p.role::text = 'member' and not coalesce(p.banned, false) and p.deleted_at is null order by p.id limit 1;
  if m is null then
    out := out || jsonb_build_object('P4_warning_without_grounds', 'NOT RUN: no member to act on');
  else
    v_msg := null;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
      begin
        perform public.suspend_player(m, 'warning', null::timestamptz, null::integer, null::text);
        v_msg := 'WENT THROUGH';
      exception when sqlstate 'P0001' then
        v_msg := sqlerrm;
      end;
      execute 'reset role'; perform set_config('request.jwt.claims', '', true);
      raise exception using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null;
    end;
    out := out || jsonb_build_object('P4_warning_without_grounds', v_msg);
    if v_msg is distinct from 'Say why. A warning or a suspension has to state its grounds: the member is told them and may appeal at any time (Rules 7.2 and 7.6).' then
      bad := bad || 'P4'::text;
    end if;
  end if;
  out := out || jsonb_build_object('P4_warnings_on_record_with_nothing_written',
    (select count(*) from public.suspensions s where s.mode = 'warning' and coalesce(btrim(s.reason), '') = ''));

  -- P5 discipline-v2
  -- a. the reading, on real suspensions to a date that are served: one hour before each ended, the new test says
  --    running, and the old test (the status today) said not running
  select count(*),
         count(*) filter (where public.suspension_was_running_at(s, s.ends_at - interval '1 hour')),
         count(*) filter (where public.suspension_running_at(s, s.ends_at - interval '1 hour'))
    into n, n2, n3
    from public.suspensions s
   where s.status = 'served' and s.mode = 'date' and s.scope in ('play', 'both')
     and s.ends_at is not null and s.ends_at - interval '1 hour' > s.created_at;
  out := out || jsonb_build_object('P5a_served_date_suspensions', n, 'P5a_running_an_hour_before_the_end_new_test', n2,
                                   'P5a_running_an_hour_before_the_end_old_test', n3);
  if n3 <> 0 then bad := bad || 'P5a'::text; end if;
  -- b. the census: every (final game, player) the patched check would flag today that carries no flag yet, by the
  --    check's own test. READ THIS BEFORE THE APPLY: each pair is a forfeit, with its #games post and its written
  --    warnings, that the next box score written to that game would record.
  create temp table rule_gates_office_census on commit drop as
  select distinct gs.game_id, gs.profile_id, s.status as suspension_status,
         (coalesce(g.scheduled_at, now()) at time zone 'America/New_York')::date as game_day
    from public.games g
    join public.game_stats gs on gs.game_id = g.id and gs.profile_id is not null and gs.team_id is not null
    join public.suspensions s on s.profile_id = gs.profile_id and s.scope in ('play','both') and s.mode <> 'warning'
                             and s.status in ('active','served')
   where g.status::text = 'final' and not coalesce(g.voided, false)
     and public.suspension_was_running_at(s, coalesce(g.scheduled_at, now()))
     and (s.status = 'active' or coalesce(g.scheduled_at, now()) < s.served_at)
     and not exists (select 1 from public.admin_audit a where a.action = 'suspended_appearance'
                      and a.target_id = g.id::text and a.detail->>'profile' = gs.profile_id::text);
  select count(distinct (x.game_id, x.profile_id)), count(distinct x.game_id),
         count(distinct (x.game_id, x.profile_id)) filter (where x.suspension_status = 'served')
    into n, n2, n3 from pg_temp.rule_gates_office_census x;
  out := out || jsonb_build_object('P5b_unflagged_pairs', n, 'P5b_games', n2, 'P5b_pairs_from_a_served_suspension', n3,
    'P5b_game_days', (select coalesce(jsonb_agg(d.game_day order by d.game_day), '[]'::jsonb)
                        from (select distinct x.game_day from pg_temp.rule_gates_office_census x order by 1 limit 20) d));
  --    (review) ...and what the served limit leaves out: pairs a served suspension would claim by its terms alone for
  --    a game that began after it was marked served. Above 0 means a suspension reads as running past its end (a
  --    counted game voided or reopened since), and without the limit each of these would be a forfeit too.
  select count(distinct (gs.game_id, gs.profile_id)) into n
    from public.games g
    join public.game_stats gs on gs.game_id = g.id and gs.profile_id is not null and gs.team_id is not null
    join public.suspensions s on s.profile_id = gs.profile_id and s.scope in ('play','both') and s.mode <> 'warning'
                             and s.status = 'served'
   where g.status::text = 'final' and not coalesce(g.voided, false)
     and public.suspension_was_running_at(s, coalesce(g.scheduled_at, now()))
     and (s.served_at is null or coalesce(g.scheduled_at, now()) >= s.served_at);
  out := out || jsonb_build_object('P5b_pairs_the_served_limit_leaves_out', n);
  -- c. the patched check runs: the newest final game with nothing to flag returns 0 and writes no flag
  select g.id into v_game from public.games g
   where g.status::text = 'final' and not coalesce(g.voided, false)
     and not exists (select 1 from pg_temp.rule_gates_office_census x where x.game_id = g.id)
   order by g.scheduled_at desc nulls last limit 1;
  if v_game is null then
    out := out || jsonb_build_object('P5c_check_runs', 'NOT RUN: no final game without a pair');
  else
    select count(*) into n from public.admin_audit a where a.action = 'suspended_appearance';
    v_ret := public.check_suspended_appearances(v_game);
    select count(*) into n2 from public.admin_audit a where a.action = 'suspended_appearance';
    out := out || jsonb_build_object('P5c_check_runs', jsonb_build_object('returned', v_ret, 'flags_written', n2 - n));
    if v_ret is distinct from 0 or n2 <> n then bad := bad || 'P5c'::text; end if;
  end if;

  if array_length(bad, 1) is null then
    raise exception 'REHEARSAL OK (rolled back): %', out;
  end if;
  raise exception 'REHEARSAL FAILED (rolled back): % | %', bad, out;
end $probe$;
