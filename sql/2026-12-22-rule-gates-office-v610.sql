-- v6.10 (2026-12-22): rule gates for club management and discipline. From the full audit of 2026-12-22, the two-way
-- check of the rulebook against what the site's functions do.
--
-- The commissioner asked that the website's league operations mirror the rulebook and that the rulebook mirror them.
-- Commissioner, 2026-12-22 (as recorded in sql/2026-12-22-notice-copy-v604.sql): "Make any changes you need without
-- asking unless it is a large scale change, addition, or reduction."
--
-- What this record does: six anchored changes in five functions. Each change is made by exact text in the live
-- definition (pg_get_functiondef) and must match exactly once, or the record stops and nothing is changed. CREATE OR
-- REPLACE keeps every function's grants, owner, SECURITY DEFINER and search_path, and the closing self-check compares
-- all of them with a copy taken before the first change. No function is created or dropped, no table is altered, no
-- index is built and no table lock is taken: replacing a function blocks no caller (the rehearsal-lock trap of
-- 2026-12-17). The two temporary tables are dropped at commit. No rule is changed and no ruling is reopened: every gate
-- here enforces a rule as it is published. On 2026-12-22 not one row in the database was touched by any of them (the
-- counts are in the rehearsal result below).
--
-- Finding by finding (the ids are the audit's, file mirror-fix-db.json):
--
--   mirror-management-8 (Rule 2.6). A denied owner applicant was told "You can reapply any time." An owner application is
--     decided only after applications close (guard_owner_app_hold) and a refile after the close is refused
--     (guard_owner_app_deadline), so the sentence was false whenever a deadline is set. Both doors that send it
--     (apply_application_decision and decide_owner_application) now say "You may apply again when owner applications open
--     for a later season (Rule 2.6)." The staff denial keeps "any time": Rule 2.6 lets a staff application be filed again
--     at any time.
--
--   mirror-management-v1 (Rule 2.7: "No staff role is exempt from this rule."). The staff branch of
--     apply_application_decision still passed a club seat holder whose application named Media alone, or who had a
--     role_conflict_exemptions row, and set_staff_profile carried the same two terms. The Media tests on a profile were
--     switched off for Season 2 (is_media_only_staff, is_media_staff), but is_media_only_list has no switch. Both doors
--     now test the club seat alone. Authority: Rule 2.7 as published, and the v4.58 record, point 6: "No Media exception
--     and no role_conflict_exemptions bypass." (commissioner, 2026-10-22: "we will not have that role next season"). The
--     first block below refuses to run while role_conflict_exemptions holds a row, so nobody loses an exemption that is
--     in use without the commissioner reading it first. set_staff_profile's refusal no longer offers Media as the way out.
--
--   mirror-discipline-14 (Rule 7.2: "the notice states the length and the grounds"). _issue_suspension required grounds
--     for a suspension and not for a formal warning, so a warning for conduct on the ice with nothing written reached the
--     member as "No reason was recorded." The test now covers a warning. A warning under a heading always had words, so
--     only that one case changes. The refusal reads "Say why. A warning or a suspension has to state its grounds: the
--     member is told them and may appeal at any time (Rules 7.2 and 7.6)."
--
--   mirror-discipline-v2 (Rule 7.2: a player in a box score "for a game played while the player's playing suspension
--     runs"). check_suspended_appearances asked whether the suspension is running by its status today. A suspension to a
--     date is marked served within five minutes of 11:59 PM on its last day, so a late game of that night that went
--     final after midnight, and a box score filed the next day, passed unchecked. The test is now
--     public.suspension_was_running_at, the reading the v5.87 record wrote for the same fault in the camp alert: the
--     suspension as it stood at puck drop. A lifted suspension stays out, as before (the join still reads active and
--     served only), so a suspension vacated on appeal forfeits nothing.
--     Review, 2026-12-22: a served suspension is read only for a game that began before it was marked served
--     (suspensions.served_at, set by mark_served_suspensions, the one writer of that status). The reading counts the
--     games served, and a counted game that is voided or reopened after the suspension is served loses its count for
--     good (count_suspension_games counts again only for an active suspension). Without the limit, a suspension served
--     weeks ago would then read as still running, and the check runs on every game that goes final, so each later game
--     the player dressed for would be a forfeit with a public post. The limit can only take a flag away: it never adds
--     one, and a game played while the suspension ran began before the suspension was marked served.
--
-- Held for the commissioner, on purpose (the package this record was cut from carried them as rows 7 to 10, and they
-- stay in the audit's decision list with a recommendation):
--   mirror-signup-v1     The EA ID, console and console name lock lifts when a member's only sign-up is withdrawn or
--                        removed (Rule 1.1, rulings of 2026-12-03 and 2026-12-11). Closing it means keeping a record of
--                        a sign-up the member withdrew themselves, which the league does not keep today.
--   mirror-signup-v4     The account delete door holds a deletion for any waiver or pool request of a season not
--                        complete, settled or not. Loosening a destructive door is the commissioner's call.
--   mirror-management-2, mirror-discipline-8, mirror-discipline-3, mirror-discipline-v1, mirror-discipline-v4: as the
--                        package's report lists them (who assigns the club on an owner application, a committee
--                        manager suspending to a date, appeals of a management ban, vacating a served suspension,
--                        announcing a reduced suspension).
--
-- Nothing here posts to Discord, rings a bell or sends a message. A notice already sent is not edited.
--
-- Undo: run the patch block with old_text and new_text exchanged (the self-check proves every new text is in its
-- function exactly once), and leave the closing pin out.
--
-- Run it as ONE transaction (apply_migration does): the lock timeout and the two temporary tables last for that
-- transaction only.
--
-- How it was made: written offline, by a session with no production access, against the live bodies of 2026-12-22,
-- and reviewed the same day by a second one, as a record of ten rows. The main session cut it to these six with a
-- script that slices the reviewed rows and never retypes them (the audit's notes, gates-office-tools/split-v610.cjs),
-- proved each anchor against the live bodies (old text exactly once, new text absent), and added the closing pin (md5
-- of each patched body), because the record reaches the database inline.
--
-- REHEARSED on production, 2026-12-22 3:42 PM ET (sql/2026-12-22-rule-gates-office-v610.rehearsal.sql: this record
-- byte for byte, then the probes P2 to P5, ending in an uncaught raise, so everything rolled back). The first run was
-- the first time Postgres parsed it, and it passed:
--   REHEARSAL OK (rolled back): P2_owner_denial office_door true, classic_door true, staff_denial_kept true.
--   P2_pending_owner_applications 0. P3_staff_holding_a_club_seat 0. P3_pending_staff_applications_from_seat_holders 0.
--   P3_exemption_rows 0. P3a_seat_holder_refused "NOT RUN: no staff member holds a club seat". P3b_other_staff_saved
--   "went through". P4_warning_without_grounds "Say why. A warning or a suspension has to state its grounds: the member
--   is told them and may appeal at any time (Rules 7.2 and 7.6)." P4_warnings_on_record_with_nothing_written 0.
--   P5a_served_date_suspensions 0. P5b_unflagged_pairs 0, P5b_games 0, P5b_pairs_from_a_served_suspension 0,
--   P5b_pairs_the_served_limit_leaves_out 0. P5c_check_runs returned 0, flags_written 0.
--   So no game is forfeited by the new reading, no staff member holds a club seat, nobody holds an exemption and no
--   warning on record is without grounds. P3a could not run for want of a staff member with a club seat: the refusal's
--   text is proved by the self-check and the pin.
-- APPLIED 2026-12-22 3:43 PM ET with apply_migration as v610_rule_gates_office (migration 20261222204313). The closing
-- pin passed, so each of the 5 bodies is the one proved offline. Read back: 5 functions carry "v6.10 (audit of".
-- tools/sql/grant-audit.sql after the apply: the two rows it returned before it (column-not-granted on
-- market_pool_requests.asked_available and asked_eligible, which the Staff Desk release clears) and no other.
-- Test: tools/rule-gates-office-v610.test.cjs.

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
