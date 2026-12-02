-- v4.97 (2026-12-02): the security and data holes a read-only review of v4.91 to v4.93 put first (FIX FIRST).
--
-- Commissioner, 2026-12-02, asked whether to send every fix from that review with a recommendation on each call: "Yes,
-- send all". These six ship on their own, first; the rulings and the rest follow in later versions. Held, and not
-- touched here: the rest of db/s2-deadline (the sweep, the deadline post, decided requests, bells) and the dormant
-- Rule 7.8 abandonment work.
--
--   ban-grounds 0   ban_player ran its own roster delete with no season filter after _remove_for_discipline had
--                   cleared every season not yet completed. Season 1 is complete, so a ban took the member's Season 1
--                   roster spot out of the archive, closed their Season 1 stint as banned, and posted "Removed (banned)"
--                   to that club's room. _remove_for_discipline is now the one door: ban_player's own seat, roster and
--                   contract clean-up is gone (each was a repeat of a step there).
--   critic 0,       guard_case_fields let office staff rewrite a case's filer, kind, positions and target, so one
--   live-state 0    staffer could forge a member's position change and approve it (decide_position_change rewrites
--                   whoever profile_id names), or retype a league case as a trade request, which hid it from every
--                   Staff Desk. Anyone but a commissioner now changes only the decision (status, answer) and, for
--                   office staff, who works the case (assign_case). The Staff Desk now lists office casework by route.
--   ban-grounds 2   An expelled member could edit their own profile, EA ID included, which took the expelled account
--                   out of the Rule 1.1 bar on its alternate accounts. guard_profile_role refuses every self-edit by a
--                   banned member (a commissioner and the league's jobs still edit the profile). With that door shut, an
--                   expelled account's EA ID changes only by a commissioner's hand. NOT done: the review also suggested
--                   that _filing_bar match an expelled account by the EA IDs on its past sign-ups. That would bar the
--                   member whose hacked account was banned and who plays on a new account with the same EA ID
--                   (sql/2026-10-09-merge-jugg-accounts.sql: the commissioner freed the old account's EA ID on purpose,
--                   as the hacked-account recipe does). Production check (2026-12-02): of the five banned
--                   accounts, the three with an archived sign-up and an EA ID still carry that EA ID; the fourth is the
--                   hacked account above. No expelled account has changed its own EA ID.
--   ban-grounds 3   is_commissioner() did not read the ban, as is_staff() has since v4.60, so a banned commissioner kept
--                   every commissioner door, lifting their own ban included. It reads the ban now; the role is kept so
--                   an unban by another commissioner restores it. (The v4.60 shortcut marker named this trigger.)
--   F2              guard_case_insert kept a season the filer sent, so naming Season 1 took a trade request past the
--                   own-club test (a Season 1 roster spot) and the Season 2 deadline. A trade request is always the
--                   current season's, and anyone but office staff files under the current season whatever was sent.
-- (The sixth, #/case waiting for the session, is site only.) Nothing here posts or DMs anyone at apply time.
--
-- Applied as migration v495_case_and_ban_guards (2026-12-02); its self-checks passed and tools/sql/grant-audit.sql returned
-- zero rows.
-- Shipped as v4.97: a parallel session pushed v4.95 and v4.96 (the FAQ rewrite fixes) to origin/main after this
-- migration was applied, so the release took the next free number. The text below is the migration as applied, and the comments it wrote
-- into the functions say v4.95; they mean this release.
-- Rehearsal: sql/2026-12-02-case-and-ban-guards-v497.rehearsal.sql.
-- REHEARSAL (2026-12-02, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back):
-- R0 before: a ban took the Season 1 spot true, closed the stint as banned 1, wrote a club notice 1; a staffer changed
-- the filer 1, the position 1, the target 1, the kind to trade request 1; a banned member changed their EA ID 1 true; a
-- banned commissioner passes is_commissioner true and lifted their own ban true; a trade request naming Season 1 went in
-- true under Season 1 true; R1 record ran; R2 ban-grounds 0 the Season 1 spot kept true, the Season 1 stint still open
-- true, club notices 0, the Season 2 sign-up withdrawn true and archived true, banned true; critic 0 a staffer changing
-- the filer 42501, the position 42501, the target 42501, the kind 42501, the words 42501; marks it reviewing 1, takes it
-- true; the commissioner corrects the kind 1; ban-grounds 2 a banned member changing their EA ID 42501, their gamertag
-- 42501; a commissioner edits it 1, a member who is not banned edits their own 1; ban-grounds 3 a banned commissioner
-- passes is_commissioner false, lifting their own ban refused; another commissioner passes true and lifts it true; F2 a
-- trade request naming Season 1 42501; a member's complaint naming Season 1 is filed under the current season true, a
-- staffer's keeps Season 1 true". A run of R0 alone came first and found the same. Not exercised here: a trade request
-- by a member rostered in Season 2 (no one is yet; the own-club test is v4.93's, unchanged). Afterwards production still
-- had the old is_commissioner, ban_player and guard_case_fields, no rehearsal case and no rehearsal EA ID: nothing stuck.
-- No one has been banned since Season 1 completed (the last ban was 2026-10-27), so no Season 1 roster needs repair.

do $patch$
declare
  v_fn text[] := array['public.ban_player(uuid,text)', 'public.guard_case_fields()', 'public.guard_profile_role()',
                       'public.guard_case_insert()'];
  v_old text[] := array[
    $o$  perform public._remove_for_discipline(p_profile, 'banned');
  update public.teams set owner_profile_id=null where owner_profile_id=p_profile;
  update public.teams set gm_profile_id   =null where gm_profile_id   =p_profile;
  update public.teams set agm_profile_id  =null where agm_profile_id  =p_profile;
  perform set_config('app.roster_reason', 'banned', true);
  delete from public.roster_spots where profile_id=p_profile;
  perform set_config('app.roster_reason', '', true);
  update public.contracts set status='expired', updated_at=now() where profile_id=p_profile and status='active';
  update public.contracts set status='voided', updated_at=now() where profile_id=p_profile and status='signed';
$o$,
    $o$  /* v4.92 (review of v4.89, L4): anyone who is not office staff$o$,
    $o$  if public.trusted_writer() or public.is_commissioner() then return new; end if;
$o$,
    $o$  new.season_id := coalesce(new.season_id, public.current_season_id());
$o$];
  v_new text[] := array[
    $n$  perform public._remove_for_discipline(p_profile, 'banned');
  /* v4.95 (review of v4.93, ban-grounds 0): _remove_for_discipline is the one door. The clean-up that followed here (the
     seats, an unfiltered roster delete, the contracts) found nothing left only while no season was complete; once Season 1
     completed, its delete took a member's Season 1 roster spot out of the archive, closed their Season 1 stint as banned
     and posted "Removed (banned)" to that club's room. A completed season's roster stays as it was played */
$n$,
    $n$  /* v4.95 (review of v4.93, critic 0 and live-state 0): office staff work a case; they do not rewrite it. A staffer who
     was neither its filer nor its target could change its filer, kind, positions and target, so forge a member's position
     change and approve it (decide_position_change rewrites whoever profile_id names), or retype a league case as a trade
     request, which hid it from every Staff Desk. Anyone but a commissioner changes only the decision (status, answer) and,
     below for office staff only, who is working it (assign_case); the rest is a commissioner's to correct */
  if (to_jsonb(new) - 'status' - 'response' - 'updated_at' - 'assigned_to' - 'assigned_at')
     is distinct from (to_jsonb(old) - 'status' - 'response' - 'updated_at' - 'assigned_to' - 'assigned_at') then
    raise exception 'A case''s filer, kind, positions, target and words are fixed once it is filed. A commissioner can correct them.'
      using errcode = '42501';
  end if;
  /* v4.92 (review of v4.89, L4): anyone who is not office staff$n$,
    $n$  if public.trusted_writer() or public.is_commissioner() then return new; end if;
  /* v4.95 (review of v4.93, ban-grounds 2): an expelled member keeps a session (the ban screen) but changes nothing on their
     profile. A new EA ID took the expelled account out of the Rule 1.1 bar on its alternate accounts, and a new gamertag or
     picture changed the Season 1 pages. A commissioner and the league's own jobs (trusted_writer) still edit it */
  if old.banned and old.id = (select auth.uid()) then
    raise exception 'Your access to the league has been revoked, so your profile cannot be changed (Rule 7.2).' using errcode = '42501';
  end if;
$n$,
    $n$  /* v4.95 (review of v4.93, F2): naming Season 1 took a trade request past the own-club test (a Season 1 roster spot) and
     the Season 2 deadline. A trade request is always the current season's, and anyone but office staff files under the
     current season whatever the site sent */
  if new.type = 'trade_request'
     or not (public.is_commissioner() or (public.is_staff() and not public.is_media_only_staff((select auth.uid())))) then
    new.season_id := public.current_season_id();
  else
    new.season_id := coalesce(new.season_id, public.current_season_id());
  end if;
$n$];
  v_def text; v_out text; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_fn, 1) <> array_length(v_new, 1) then
    raise exception 'v4.95: % functions, % anchors, % replacements', array_length(v_fn, 1), array_length(v_old, 1), array_length(v_new, 1);
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v4.95: anchor % in % matched % times', i, v_fn[i], n; end if;
    execute replace(v_def, v_old[i], v_new[i]);
    v_out := pg_get_functiondef(v_fn[i]::regprocedure);
    if replace(v_out, v_new[i], v_old[i]) <> v_def then raise exception 'v4.95: % changed by more than patch %', v_fn[i], i; end if;
  end loop;
end $patch$;

-- ban-grounds 3: CREATE OR REPLACE keeps the grants (anon keeps EXECUTE: anon-readable policies call it)
create or replace function public.is_commissioner()
  returns boolean
  language sql
  stable security definer
  set search_path to ''
as $$
  /* v4.95 (review of v4.93, ban-grounds 3): an expelled commissioner holds no commissioner power (Rule 7.2), as v4.60 made
     is_staff() read the ban. ban_player keeps the role so an unban by another commissioner restores it; before this a
     banned commissioner kept every commissioner door, lifting their own ban included */
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'commissioner' and not banned);
$$;

do $check$
declare d text;
begin
  d := pg_get_functiondef('public.ban_player(uuid,text)'::regprocedure);
  if position('delete from public.roster_spots' in d) > 0 or position('update public.teams' in d) > 0 or position('update public.contracts' in d) > 0
     or position('perform public._remove_for_discipline(p_profile, ''banned'');' in d) = 0 then
    raise exception 'v4.95 check: ban_player still has its own clean-up';
  end if;
  d := pg_get_functiondef('public.guard_case_fields()'::regprocedure);
  if position('- ''assigned_to'' - ''assigned_at'')' in d) = 0 or position('A case''''s filer, kind, positions, target and words are fixed' in d) = 0 then
    raise exception 'v4.95 check: guard_case_fields';
  end if;
  d := pg_get_functiondef('public.guard_profile_role()'::regprocedure);
  if position('if old.banned and old.id = (select auth.uid()) then' in d) = 0 then raise exception 'v4.95 check: guard_profile_role'; end if;
  d := pg_get_functiondef('public.guard_case_insert()'::regprocedure);
  if position('if new.type = ''trade_request''' || chr(10) || '     or not (public.is_commissioner()' in d) = 0 then raise exception 'v4.95 check: guard_case_insert'; end if;
  d := pg_get_functiondef('public.is_commissioner()'::regprocedure);
  if position('role = ''commissioner'' and not banned' in d) = 0 then raise exception 'v4.95 check: is_commissioner'; end if;
  if not has_function_privilege('anon', 'public.is_commissioner()', 'execute') or not has_function_privilege('authenticated', 'public.is_commissioner()', 'execute') then
    raise exception 'v4.95 check: is_commissioner lost a grant the policies need';
  end if;
end $check$;
