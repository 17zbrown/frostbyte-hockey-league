-- v5.13 (2026-12-05): a suspension from play, an expulsion and the lifting of an expulsion are announced in #league-moves.
--
-- Commissioner, 2026-12-05: "Add suspension announcements to be sent to the #league-moves channel". Asked which events
-- besides a suspension starting, they chose only "Expulsions (bans)" (post when a member is expelled, and when an
-- expulsion is lifted). Asked whether the post comes down when a suspension is vacated on appeal, they ruled the same day:
-- "Leave the post up, and an overturned ruling from an appeal shall also be posted in the league-moves channel".
-- So four events post, and nothing else does:
--   1. a suspension from play starts (scope 'play' or 'both'; mode games, date or seasons);
--   2. a member is expelled (profiles.banned turns true);
--   3. an expulsion is lifted (profiles.banned turns false), worded "overturned on appeal" when the lift follows a granted
--      appeal of that ban (the appeal link_appeal marked with the ban's banned_at), else "lifted";
--   4. a suspension is overturned on appeal: lifted (lift_suspension, the one door that vacates) with an appeal of it
--      granted (status 'resolved', or last_decision 'resolved' through a reopen: lift_suspension's own v5.09 test). The
--      grant and the lift are two steps the office takes in either order, so an AFTER UPDATE trigger on each table calls
--      _announce_suspension_overturn and the claim 'suspension_overturned:<id>' keeps it to one post. Only a suspension
--      whose start was announced (claim 'suspension:<id>') gets one, so none from before v5.13 ever does.
-- The original post stays up: pg_net returns no message id, and the ruling keeps it.
-- Never posted: a formal warning (Rule 7.2: "seen only by the member and the league office"); a suspension from staff
-- duties only (scope 'staff', not a league move); an extension, an early lift with no granted appeal, or a served
-- suspension; the seven old departure suspensions (grounds 'departure', history since v4.44, and no door issues one any
-- more); a suspension with no venue (review item 2: only enforce_unsigned_contracts, the Rule 2.5 contract door, and the
-- departure rows leave it null, _issue_suspension always sets one, and that door's transactions row already posts
-- "Contract voided" under Rule 2.5); a suspension the dormant Rule 7.8 work would issue (app.abandonment_ruling, which
-- CLAUDE.md says is never announced); and anything written under app.mgmt_quiet = 'on', the quiet switch
-- notify_discord_transaction already honors for this channel (v4.53). Only _close_club_season sets it, and it saves and
-- restores it; a commissioner-ordered records fix is quiet only if that session sets it by hand.
--
-- Quiet expulsion (review item 1): a ban that retires a hacked member's old account (the merge recipe in memory,
-- merging-member-accounts.md, ends with ban_player(old)) is not an expulsion of anyone. That transaction runs
--   perform set_config('app.quiet_expulsion', 'on', true);
-- before ban_player(old); the switch is transaction-local, and announce_expulsion_move honors it. Every quiet skip (either
-- switch) writes an admin_audit row 'league_moves_post_skipped' with the reason, so nothing is skipped silently. A lift
-- posts only when its expulsion was announced (claim 'expelled:<profile>:<banned_at epoch>'), so lifting a quiet ban, or
-- one of the bans from before v5.13, posts nothing.
--
-- What a post says (Rule 7.2 paragraph 6: "The league's public record of a suspension shows its length, its headings and
-- whether it is running or served; the written grounds are shown only to the member and to league staff"):
--   the member, as public._mention (their Discord pill if linked, else their gamertag in bold); their club, as
--   public._team_tag, when the suspension carries the club they were rostered on in the season (suspensions.team_id, set
--   by _issue_suspension at the moment of issue, so it survives the season-long removal that fires on the same insert);
--   the length (games, through a date at 11:59 PM Eastern, or the season wording notify_suspension and CG.suspensionLen
--   already use); and the headings. Never suspensions.reason: _issue_suspension stores the heading labels AND the written
--   grounds there (conduct_reason_text(codes, reason)), so the post reads reason_codes alone.
--   Headings: public.conduct_reason_text(reason_codes, null), the database's one label list (public.conduct_reasons(),
--   twin of CG.CONDUCT_REASONS) with no note; with no codes, the same fallback CG.suspensionHeadings shows on the public
--   record ('Discord conduct' for venue 'discord', 'Conduct on the ice' for venue 'ice'). A suspension with no venue does
--   not post (above), so every post has a heading line.
--   An expulsion post names the member and says they are expelled; the lift post says the expulsion is lifted or
--   overturned on appeal. The member shows as their pill with the gamertag in bold beside it (review item 10: discord-sync
--   bans an expelled member from the guild, and a pill for a non-member can render as an unknown user). Neither reads
--   ban_reason or banned_by.
--   The overturn post: "<member> of <club>: the suspension <length> is overturned on appeal (Rule 7.6)." with the same
--   length wording (public._league_moves_len, one definition for both posts).
--
-- Once only: every post claims a row on public.discord_post_log (primary key kind + ref), the claim table the bot, the
-- jobs and the DM sender already share. Kind 'league_moves'; ref 'suspension:<id>' for a suspension, and for an expulsion
-- 'expelled:<profile>:<banned_at epoch>' and 'expulsion_lifted:<profile>:<the lifted ban's banned_at epoch>', so each
-- expulsion and its lift post once however often a trigger fires, and a later ban of the same member is its own event;
-- 'suspension_overturned:<id>' for an overturn.
-- A second ban_player on a member already expelled flips nothing, so it posts nothing.
-- Where: one definition every door reaches. AFTER INSERT on public.suspensions (suspend_player, discipline_from_case,
-- decide_suspension_request and the vote all go through _issue_suspension; enforce_unsigned_contracts inserts directly);
-- AFTER UPDATE OF banned on public.profiles when the value flips (ban_player and unban_player are the only writers; the
-- vote's result is entered through them); AFTER UPDATE OF status on public.suspensions (to 'lifted') and AFTER UPDATE OF
-- status, last_decision on public.action_requests (an appeal of a suspension granted), both through
-- _announce_suspension_overturn.
-- Failure: the post is a pg_net enqueue (public.discord_http_post, grant audit check 7), sent after the commit, so Discord
-- refusing it or timing out never rolls back the suspension or the ban; its outcome lands in net._http_response. The
-- writers beside it (notify_suspension's #staff-casework post, notify_ban_event, notify_trade_block) do not catch the
-- enqueue, and neither does this. A missing webhook is not skipped silently: no claim is taken and an admin_audit row
-- 'league_moves_post_skipped' names the event, so the post can be found and sent by hand. _league_moves_post never raises
-- (review item 9): a call with no reference or message is logged the same way and returns false, so no sanction rolls
-- back over a post.
-- Not changed: notify_suspension (the member's site notice and the #staff-casework post) and notify_ban_event.
--
-- Rehearsal: sql/2026-12-05-discipline-announcements-v513.rehearsal.sql (carries the record from "-- record body" on, byte
-- for byte; tools/discipline-announcements-v513.test.cjs pins it).
-- REHEARSAL 2026-12-05: one transaction on the live database, rolled back by a closing raise. Probes P1 to P16 all passed:
-- start, warning, staff-only, departure, no-club, season, expel/unexpel, quiet, no webhook, overturn both orders, denied
-- early lift, unannounced overturn, Rule 2.5 contract row, quiet expulsion, overturned expulsion. Result: REHEARSAL OK
-- (rolled back): R0 before: 0 queued; ... P16 ... says overturned on appeal true.
-- Applied as migration v513_discipline_announcements (2026-12-05); tools/sql/grant-audit.sql returned zero rows.

-- record body
-- the one door to #league-moves for these posts: claim once, then enqueue
create or replace function public._league_moves_post(p_ref text, p_content text)
returns boolean
language plpgsql
security definer
set search_path to ''
as $fn$
/* v5.13 (commissioner, 2026-12-05: "Add suspension announcements to be sent to the #league-moves channel"): the
   webhook is read here, inside the database, and never leaves it. The claim on discord_post_log comes before the enqueue
   and in the same transaction, so a rolled-back event takes its claim with it and a committed one posts exactly once. */
declare v_url text; v_claimed int;
begin
  /* v5.13 (review, item 9): never raises. A raise here would roll back the suspension or the ban that fired it, and a
     sanction never rolls back over a post; a bad call is recorded instead, so it can be found and posted by hand */
  if p_ref is null or p_content is null then
    perform public.log_admin_action('league_moves_post_skipped', 'discord_post', coalesce(p_ref, '(no reference)'),
      jsonb_build_object('why', 'a #league-moves post was called without a reference or a message'));
    return false;
  end if;
  select c.value into v_url from public.app_config c where c.key = 'discord_transactions_webhook' and c.value <> '';
  if v_url is null then
    /* fail loud without undoing the sanction: no claim, so the event can still be posted by hand */
    perform public.log_admin_action('league_moves_post_skipped', 'discord_post', p_ref,
      jsonb_build_object('why', 'app_config discord_transactions_webhook is not set'));
    return false;
  end if;
  insert into public.discord_post_log (kind, ref) values ('league_moves', p_ref) on conflict do nothing;
  get diagnostics v_claimed = row_count;
  if v_claimed = 0 then return false; end if;   -- already posted: a re-fired trigger or a second door
  /* a new message with no rich embed: flags 4 (no link previews); a member or club pill may render but pings nobody */
  perform public.discord_http_post(url := v_url,
    body := jsonb_build_object('content', left(p_content, 1900), 'flags', 4,
                               'allowed_mentions', jsonb_build_object('parse', jsonb_build_array())));
  return true;
end $fn$;

-- a suspension's length in words, one wording for the start post and the overturn post
create or replace function public._league_moves_len(s public.suspensions)
returns text
language plpgsql
stable
security definer
set search_path to ''
as $fn$
/* v5.13: worded as notify_suspension and CG.suspensionLen word it; the overturn post (commissioner, 2026-12-05: "an
   overturned ruling from an appeal shall also be posted in the league-moves channel") names the same length */
declare v_snum int; v_sstart timestamptz;
begin
  select se.number, se.starts_at into v_snum, v_sstart from public.seasons se where se.id = s.season_id;
  return case s.mode
    when 'games' then 'for ' || coalesce(s.games_total::text, '?') || ' game' || case when s.games_total = 1 then '' else 's' end
    when 'date' then coalesce('through ' || to_char(s.ends_at at time zone 'America/New_York', 'FMDay, FMMonth FMDD, YYYY')
                              || ' at 11:59 PM Eastern', 'until further notice')
    else case when v_snum is null then 'through Season ' || coalesce(s.until_season::text, '?')
              when s.created_at < v_sstart   -- v4.30b: issued between seasons, before its season began
                then 'for all of Season ' || v_snum || case when s.until_season > v_snum then ' through Season ' || s.until_season else '' end
              when s.until_season > v_snum then 'for the rest of Season ' || v_snum || ' and all of Season ' || s.until_season
              else 'for the rest of Season ' || v_snum end end;
end $fn$;

-- a suspension from play starts
create or replace function public.announce_suspension_move()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
/* v5.13 (commissioner, 2026-12-05): a suspension from play is announced in #league-moves with the member, their club,
   the length and the headings (Rule 7.2). The written grounds (the reason column) are never read here. */
declare v_head text;
begin
  if new.mode = 'warning'                                  -- a formal warning: the member and the league office only
     or new.scope not in ('play', 'both')                  -- staff duties only: not a league move
     or new.status <> 'active'
     or coalesce(new.grounds, '') = 'departure'            -- v4.44: the seven old Rule 1.1 suspensions are history
     /* v5.13 (review, item 2): no venue means a door other than _issue_suspension, which always sets one: the Rule 2.5
        contract door (enforce_unsigned_contracts), whose own transactions row already posts "Contract voided" with
        Rule 2.5, and the old departure rows. Posting it here would announce it twice and under the wrong rule */
     or new.venue is null
     or coalesce(current_setting('app.abandonment_ruling', true), '') = '1' then   -- the dormant Rule 7.8 work is never announced
    return null;
  end if;
  if coalesce(current_setting('app.mgmt_quiet', true), '') = 'on' then
    /* v5.13 (review, item 4): a quiet run (v4.53's switch, set only by _close_club_season, which saves and restores it, or
       by hand in a commissioner-ordered records fix) posts nothing, and says so in the audit log */
    perform public.log_admin_action('league_moves_post_skipped', 'discord_post', 'suspension:' || new.id,
      jsonb_build_object('why', 'app.mgmt_quiet is on'));
    return null;
  end if;
  /* the headings: the database's one label list, with no note; the public record's fallback when none was ticked (the
     venue is set here, so there is always a heading) */
  v_head := coalesce(public.conduct_reason_text(new.reason_codes, null),
                     case new.venue when 'discord' then 'Discord conduct' when 'ice' then 'Conduct on the ice' end);
  perform public._league_moves_post('suspension:' || new.id,
    '⛔ ' || public._mention(new.profile_id)
    || case when new.team_id is not null then ' of ' || public._team_tag(new.team_id) else '' end
    || ' is suspended ' || public._league_moves_len(new) || ' (Rule 7.2).'
    || case when cardinality(new.reason_codes) > 1 then ' Headings: ' else ' Heading: ' end || v_head || '.');
  return null;
end $fn$;

-- a suspension vacated on appeal: posted once both halves hold, the appeal granted and the suspension lifted
create or replace function public._announce_suspension_overturn(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $fn$
/* v5.13 (commissioner, 2026-12-05, asked whether the #league-moves post comes down when a suspension is vacated on
   appeal: "Leave the post up, and an overturned ruling from an appeal shall also be posted in the league-moves channel").
   Overturned on appeal means lifted (lift_suspension, the one door that vacates) with an appeal of it granted: the
   definition lift_suspension itself reads since v5.09 (status 'resolved', or last_decision 'resolved' through a reopen).
   The grant and the lift are two steps the office takes in either order, so both triggers call this and the claim keeps
   it to one post. An early lift with no granted appeal is not a ruling on appeal and posts nothing. */
/* shortcut: any granted appeal of the suspension counts, including one of an extension alone (appeal_of = extended_at);
   revisit if the office starts granting an extension's appeal and then lifting the whole suspension for another reason */
declare s public.suspensions;
begin
  select x.* into s from public.suspensions x where x.id = p_id;
  if s.id is null or s.status <> 'lifted' then return false; end if;
  if not exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = p_id
                  and (a.status = 'resolved' or a.last_decision = 'resolved')) then
    return false;
  end if;
  /* only a suspension whose start was announced: one from before v5.13, a quiet one or one with no webhook was never
     posted, so its overturn is not either */
  if not exists (select 1 from public.discord_post_log l where l.kind = 'league_moves' and l.ref = 'suspension:' || p_id) then
    return false;
  end if;
  if coalesce(current_setting('app.mgmt_quiet', true), '') = 'on' then
    perform public.log_admin_action('league_moves_post_skipped', 'discord_post', 'suspension_overturned:' || p_id,
      jsonb_build_object('why', 'app.mgmt_quiet is on'));
    return false;
  end if;
  return public._league_moves_post('suspension_overturned:' || p_id,
    '↩️ ' || public._mention(s.profile_id)
    || case when s.team_id is not null then ' of ' || public._team_tag(s.team_id) else '' end
    || ': the suspension ' || public._league_moves_len(s) || ' is overturned on appeal (Rule 7.6).');
end $fn$;

create or replace function public.announce_overturn_move()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
/* v5.13: the lift (public.suspensions) or the grant (public.action_requests), whichever comes second, posts */
begin
  if tg_table_name = 'suspensions' then
    perform public._announce_suspension_overturn(new.id);
  else
    perform public._announce_suspension_overturn(new.suspension_id);
  end if;
  return null;
end $fn$;

-- a member is expelled, or an expulsion is lifted
create or replace function public.announce_expulsion_move()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
/* v5.13 (commissioner, 2026-12-05, chose "Expulsions (bans)"): an expulsion and its lifting are announced in
   #league-moves by the member's name alone; the grounds stay with the member and league staff (Rule 7.2). */
declare v_who text; v_ref text; v_why text;
begin
  /* v5.13 (review, item 1): a ban that retires a hacked member's old account (the merge recipe ends with ban_player(old))
     is not an expulsion of anyone, so that transaction sets app.quiet_expulsion = 'on' first; v4.53's quiet switch also
     holds. Either skip is recorded in the audit log */
  v_why := case when coalesce(current_setting('app.quiet_expulsion', true), '') = 'on' then 'app.quiet_expulsion is on'
                when coalesce(current_setting('app.mgmt_quiet', true), '') = 'on' then 'app.mgmt_quiet is on' end;
  if v_why is not null then
    perform public.log_admin_action('league_moves_post_skipped', 'discord_post',
      case when new.banned then 'expelled:' else 'expulsion_lifted:' end || new.id, jsonb_build_object('why', v_why));
    return null;
  end if;
  /* v5.13 (review, item 10): discord-sync bans an expelled member from the guild, and a pill for someone who is not a
     member can render as an unknown user, so the gamertag is shown in bold beside it */
  v_who := public._mention(new.id);
  if v_who like '<@%' then v_who := v_who || ' (**' || coalesce(nullif(new.gamertag, ''), 'a member') || '**)'; end if;
  if new.banned and not old.banned then
    perform public._league_moves_post('expelled:' || new.id || ':' || extract(epoch from coalesce(new.banned_at, now())),
      '🚫 ' || v_who || ' is expelled from the league (Rule 7.2).');
  elsif old.banned and not new.banned then
    /* v5.13 (review, item 1): a lift posts only when its expulsion was announced, so lifting a ban from before v5.13, or
       a quiet one, posts nothing */
    v_ref := new.id || ':' || extract(epoch from coalesce(old.banned_at, now()));
    if exists (select 1 from public.discord_post_log l where l.kind = 'league_moves' and l.ref = 'expelled:' || v_ref) then
      perform public._league_moves_post('expulsion_lifted:' || v_ref,
        /* v5.13 (commissioner, 2026-12-05): an expulsion overturned on appeal says so. Its appeal is the one link_appeal
           marked with this ban (appeal_of = banned_at, no suspension), granted; otherwise it is a plain lift */
        case when exists (select 1 from public.action_requests a where a.profile_id = new.id and a.type = 'appeal'
                            and a.suspension_id is null and a.appeal_of = old.banned_at
                            and (a.status = 'resolved' or a.last_decision = 'resolved'))
             then '↩️ The expulsion of ' || v_who || ' is overturned on appeal (Rule 7.6).'
             else '↩️ The expulsion of ' || v_who || ' is lifted (Rule 7.2).' end);
    end if;
  end if;
  return null;
end $fn$;

drop trigger if exists announce_suspension_move_trg on public.suspensions;
create trigger announce_suspension_move_trg after insert on public.suspensions
  for each row execute function public.announce_suspension_move();

drop trigger if exists announce_expulsion_move_trg on public.profiles;
create trigger announce_expulsion_move_trg after update of banned on public.profiles
  for each row when (old.banned is distinct from new.banned) execute function public.announce_expulsion_move();

drop trigger if exists announce_overturn_move_trg on public.suspensions;
create trigger announce_overturn_move_trg after update of status on public.suspensions
  for each row when (new.status = 'lifted' and old.status is distinct from new.status) execute function public.announce_overturn_move();

drop trigger if exists announce_overturn_move_trg on public.action_requests;
create trigger announce_overturn_move_trg after update of status, last_decision on public.action_requests
  for each row when (new.type = 'appeal' and new.suspension_id is not null and (new.status = 'resolved' or new.last_decision = 'resolved')
                     and (old.status is distinct from new.status or old.last_decision is distinct from new.last_decision))
  execute function public.announce_overturn_move();

-- internal only: Postgres grants EXECUTE to PUBLIC on every new function, and Supabase to anon and authenticated
revoke all on function public._league_moves_post(text, text) from public, anon, authenticated;
revoke all on function public._league_moves_len(public.suspensions) from public, anon, authenticated;
revoke all on function public.announce_suspension_move() from public, anon, authenticated;
revoke all on function public._announce_suspension_overturn(uuid) from public, anon, authenticated;
revoke all on function public.announce_overturn_move() from public, anon, authenticated;
revoke all on function public.announce_expulsion_move() from public, anon, authenticated;

-- self-checks: each must hold, or the migration fails and nothing is applied
do $check$
declare f text; d text; t text;
begin
  foreach f in array array['public._league_moves_post(text,text)', 'public._league_moves_len(public.suspensions)',
                           'public.announce_suspension_move()', 'public._announce_suspension_overturn(uuid)',
                           'public.announce_overturn_move()', 'public.announce_expulsion_move()'] loop
    if not exists (select 1 from pg_proc p where p.oid = f::regprocedure and p.prosecdef and p.proconfig = array['search_path=""']) then
      raise exception 'v5.13 check: % is not SECURITY DEFINER with an empty search_path', f;
    end if;
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute')
       or exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   where p.oid = f::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
      raise exception 'v5.13 check: an API role or PUBLIC can execute %', f;
    end if;
  end loop;

  select pg_get_triggerdef(tg.oid) into t from pg_trigger tg
   where tg.tgrelid = 'public.suspensions'::regclass and tg.tgname = 'announce_suspension_move_trg' and not tg.tgisinternal;
  if t is null or t !~ 'AFTER INSERT ON public\.suspensions FOR EACH ROW EXECUTE FUNCTION (public\.)?announce_suspension_move\(\)' then
    raise exception 'v5.13 check: the suspension trigger is missing or wrong: %', t;
  end if;
  select pg_get_triggerdef(tg.oid) into t from pg_trigger tg
   where tg.tgrelid = 'public.profiles'::regclass and tg.tgname = 'announce_expulsion_move_trg' and not tg.tgisinternal;
  if t is null or t !~ 'AFTER UPDATE OF banned ON public\.profiles FOR EACH ROW WHEN \(\(old\.banned IS DISTINCT FROM new\.banned\)\) EXECUTE FUNCTION (public\.)?announce_expulsion_move\(\)' then
    raise exception 'v5.13 check: the expulsion trigger is missing or wrong: %', t;
  end if;
  select pg_get_triggerdef(tg.oid) into t from pg_trigger tg
   where tg.tgrelid = 'public.suspensions'::regclass and tg.tgname = 'announce_overturn_move_trg' and not tg.tgisinternal;
  if t is null or t !~ '^CREATE TRIGGER announce_overturn_move_trg AFTER UPDATE OF status ON public\.suspensions FOR EACH ROW WHEN .*lifted.* EXECUTE FUNCTION (public\.)?announce_overturn_move\(\)$' then
    raise exception 'v5.13 check: the overturn trigger on suspensions is missing or wrong: %', t;
  end if;
  select pg_get_triggerdef(tg.oid) into t from pg_trigger tg
   where tg.tgrelid = 'public.action_requests'::regclass and tg.tgname = 'announce_overturn_move_trg' and not tg.tgisinternal;
  if t is null or t !~ '^CREATE TRIGGER announce_overturn_move_trg AFTER UPDATE OF status, last_decision ON public\.action_requests FOR EACH ROW WHEN .*appeal.*resolved.* EXECUTE FUNCTION (public\.)?announce_overturn_move\(\)$' then
    raise exception 'v5.13 check: the overturn trigger on action_requests is missing or wrong: %', t;
  end if;

  d := pg_get_functiondef('public.announce_suspension_move()'::regprocedure);
  if d ~ 'new\.reason\M' then raise exception 'v5.13 check: the suspension post reads the written grounds'; end if;
  if position('new.mode = ''warning''' in d) = 0 or position('new.scope not in (''play'', ''both'')' in d) = 0
     or position('coalesce(new.grounds, '''') = ''departure''' in d) = 0 or position('new.status <> ''active''' in d) = 0
     or position('or new.venue is null' in d) = 0 then
    raise exception 'v5.13 check: an excluded case (warning, staff duties, departure, not active, no venue) is not excluded';
  end if;
  if position('public.conduct_reason_text(new.reason_codes, null)' in d) = 0 then
    raise exception 'v5.13 check: the headings are not the database''s labels without the note';
  end if;
  if position('jsonb_build_object(''why'', ''app.mgmt_quiet is on'')' in d) = 0 then
    raise exception 'v5.13 check: the quiet skip of a suspension leaves no audit row';
  end if;
  d := pg_get_functiondef('public._announce_suspension_overturn(uuid)'::regprocedure);
  if d ~ 's\.reason\M' or position('a.type = ''appeal'' and a.suspension_id = p_id' in d) = 0
     or position('l.ref = ''suspension:'' || p_id' in d) = 0 or position('s.status <> ''lifted''' in d) = 0 then
    raise exception 'v5.13 check: the overturn post lost its lifted, granted-appeal or announced-start test, or reads the grounds';
  end if;
  d := pg_get_functiondef('public.announce_expulsion_move()'::regprocedure);
  if d ~ '(ban_reason|banned_by)' then raise exception 'v5.13 check: the expulsion post reads the ban''s grounds'; end if;
  if position('app.quiet_expulsion' in d) = 0 or position('l.ref = ''expelled:'' || v_ref' in d) = 0 then
    raise exception 'v5.13 check: the expulsion post lost its quiet switch or the lift''s announced-expulsion test';
  end if;
  d := pg_get_functiondef('public._league_moves_post(text,text)'::regprocedure);
  if position('''discord_transactions_webhook''' in d) = 0 or position('public.discord_http_post(' in d) = 0
     or position('insert into public.discord_post_log (kind, ref) values (''league_moves'', p_ref) on conflict do nothing' in d) = 0
     or position('''flags'', 4' in d) = 0 or position('jsonb_build_object(''parse'', jsonb_build_array())' in d) = 0
     or d ~ 'net\.http_post' or d ~* 'raise\s+exception' then
    raise exception 'v5.13 check: the post door lost its webhook read, claim, flags 4, empty mentions or the no-preview path, or can raise';
  end if;

  -- what must not change: the member's notice and the staff posts stay as they were
  if not exists (select 1 from pg_trigger where tgrelid = 'public.suspensions'::regclass and tgname = 'on_suspension_notify')
     or not exists (select 1 from pg_trigger where tgrelid = 'public.ban_events'::regclass and tgname = 'notify_ban_event_trg') then
    raise exception 'v5.13 check: notify_suspension or notify_ban_event lost its trigger';
  end if;
end $check$;
