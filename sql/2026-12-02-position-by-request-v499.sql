-- v4.99 (2026-12-02): a sign-up's position changes only through a Position change request, before the draft too.
-- FAQ rewrite audit item 10 (docs/audits/2026-12-01-faq-rewrite-gaps.md): re-submitting the Register form ("change your
-- sign-up" on You, Your season) upserted season_registrations with the position pills' value, and the "update own pending
-- reg" policy and guard_registration_columns let a member change their own position that way, while Rules 0.3 p4 and
-- 2.9 p1 say a declared position changes only by request. Asked whether a member may keep editing the position until the
-- draft, the commissioner answered (2026-12-02, relayed by the FAQ guide session): "No, by request only".
--
-- guard_registration_columns (BEFORE INSERT OR UPDATE on season_registrations) refuses an UPDATE that changes position
-- when a signed-in member makes it on their own sign-up, or on anyone's unless they are league staff. Still allowed:
--   decide_position_change (staff decide a request; it already refuses a staffer deciding their own),
--   set_player_position and any commissioner (commissioner powers ruling), the service role and app.role_grant
--   (trusted_writer), and database-internal work with no signed-in caller (auth.uid() is null: jobs, migrations).
-- A first sign-up still declares its position (INSERT is untouched). Deliberate limit: a member who withdraws their
-- sign-up while registration is open and signs up again declares a position afresh, because the old sign-up is gone (Rule
-- 1.1 p3 lets them register again); the staff hear of every withdrawal (withdraw_registration's notice).
-- Patched by text: the anchor is the guard's existing early return for the trusted, commissioners and staff, matched
-- exactly once, and the new refusal goes in front of it, so staff editing their OWN position are refused as well.
--
-- Rehearsal, 2026-12-02: this file, then a probe, in one transaction on the live database, rolled back by a closing raise.
--   T1 a member re-submitting their own sign-up (the site's upsert) with a new position: refused, 42501,
--      hint position_by_request; T2 the same upsert with the position unchanged goes through (one row) and the position
--      stays; T3 a staffer changing their own sign-up's position: refused the same way; T4 an update with no signed-in
--      caller (database-internal work) lands; T5 a commissioner changes a member's position (one row). T4 and T5 undid
--      themselves (SQLSTATE ZZ001) inside the block that ends in the uncaught raise.
--   Result: REHEARSAL OK: T1 T2 T3 T4 T5 (member 57b9d472 kept C, staffer LW)
--   Afterwards guard_registration_columns had no position refusal and the member's position still read C: nothing stuck.
-- Applied as migration v499_position_by_request; tools/sql/grant-audit.sql returned zero rows.

do $patch$
declare d text; n int;
  o text := $o$  if public.trusted_writer() or public.is_commissioner() or public.is_staff() then return new; end if;$o$;
  nw text := $n$  /* v4.99 (commissioner, 2026-12-02: "No, by request only"): a declared position changes only through a Position
     change request (Rules 0.3 p4 and 2.9 p1), before the draft too. A signed-in member may not change it by editing a
     sign-up, their own included when they are staff; decide_position_change (staff), commissioners, the trusted
     writer and database-internal work (no signed-in caller) still may. A first sign-up (INSERT) declares it freely */
  if tg_op = 'UPDATE' and new.position is distinct from old.position and auth.uid() is not null
     and not (public.trusted_writer() or public.is_commissioner())
     and (new.profile_id = auth.uid() or not public.is_staff()) then
    raise exception 'A position changes only through a Position change request in the Action Center (Rule 2.9).'
      using errcode = '42501', hint = 'position_by_request';
  end if;
  if public.trusted_writer() or public.is_commissioner() or public.is_staff() then return new; end if;$n$;
begin
  d := pg_get_functiondef('public.guard_registration_columns()'::regprocedure);
  n := (length(d) - length(replace(d, o, ''))) / length(o);
  if n <> 1 then raise exception 'v4.99: the anchor in guard_registration_columns matched % times', n; end if;
  execute replace(d, o, nw);
end $patch$;

-- self-checks
do $chk$
declare d text := pg_get_functiondef('public.guard_registration_columns()'::regprocedure);
begin
  if position('hint = ''position_by_request''' in d) = 0
     or position('and (new.profile_id = auth.uid() or not public.is_staff()) then' in d) = 0
     or position('if tg_op = ''UPDATE'' and new.position is distinct from old.position and auth.uid() is not null' in d) = 0 then
    raise exception 'v4.99 check: guard_registration_columns lacks the position refusal';
  end if;
  if position('hint = ''position_by_request''' in d) > position('if public.trusted_writer() or public.is_commissioner() or public.is_staff() then return new; end if;' in d) then
    raise exception 'v4.99 check: the refusal must come before the trusted, commissioner and staff early return';
  end if;
  if not (select prosecdef from pg_proc where oid = 'public.guard_registration_columns()'::regprocedure) then
    raise exception 'v4.99 check: guard_registration_columns lost SECURITY DEFINER';
  end if;
  if (select count(*) from pg_trigger where tgrelid = 'public.season_registrations'::regclass and not tgisinternal
        and tgfoid = 'public.guard_registration_columns()'::regprocedure) <> 2 then
    raise exception 'v4.99 check: the insert and update triggers are not both on guard_registration_columns';
  end if;
end $chk$;
