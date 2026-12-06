-- Rehearsal for sql/2026-12-05-discipline-announcements-v513.sql. The main session runs it on production as ONE execute_sql
-- call: one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol
-- step 2). Agents never run it. Its probes suspend, warn, extend, lift, ban and unban members as a commissioner; they write
-- site notices, club notices, audit rows and discord_post_log claims and queue posts through pg_net, all inside the
-- transaction, so nothing leaves (pg_net is transactional). The #league-moves webhook is read into a variable and compared;
-- it is never printed.
--
-- The record's text from "-- record body" on is carried below byte for byte between the markers
-- (tools/discipline-announcements-v513.test.cjs pins it).
--
-- K a commissioner; M a member rostered in the current season with no suspension this season and none running, T M's club;
-- U1 and U2 members with no roster spot this season and no suspension ever; S a member of league staff with none running.
-- Each probe runs in its own block that ends in a caught 'probe' raise. It captures max(id) of net.http_request_queue first
-- and counts only the rows after it queued for the #league-moves webhook (v5.13 review, item 6: each statement takes a
-- fresh snapshot, so a plain count by URL drifts when the pg_net worker drains the queue or another session posts).
--   R0 before: a games suspension of M and a ban of U2 queue nothing for #league-moves (the baseline: the feature is new).
--   R1 the record runs.
--   R2 after:
--     P1 a games suspension of M queues exactly one post that names M, T, the games and the headings and leaves out the
--        written grounds, with flags 4 and no pings, and one claim; posting the same suspension again (a re-fired trigger
--        or a second door) queues nothing; an extension and an early lift with no appeal queue nothing;
--     P2 a formal warning queues nothing; P3 a suspension from staff duties only queues nothing; P4 a departure
--        suspension queues nothing;
--     P5 a date suspension of U1 queues one post with the date, the fallback heading and no club;
--     P6 a suspension of M through the season queues one post that still names T (the removal fires on the same insert);
--     P7 a ban of U2 queues one expulsion post (pill and bold gamertag) without the grounds, a second ban queues nothing,
--        the unban queues one lift post; one claim each;
--     P8 under app.mgmt_quiet nothing posts and the skip is in admin_audit; P9 with the webhook unset nothing posts, the
--        skip is in admin_audit and no claim is taken;
--     P10 an appeal of M's suspension granted, then the lift: one overturn post (member, club, length, Rule 7.6), one
--        claim; deciding the appeal again queues nothing; P11 the other order, lift first (nothing) then the grant (one);
--     P12 an appeal denied, then an early lift: nothing; P13 a suspension issued quietly (never announced, like one from
--        before v5.13), its appeal granted and lifted: nothing;
--     P14 a Rule 2.5-shaped row (enforce_unsigned_contracts: no venue, codes, club or issuer) queues nothing;
--     P15 a ban under app.quiet_expulsion queues nothing and is in admin_audit; its lift (never announced) queues nothing;
--     P16 a ban of U2, its appeal granted, then the unban: the lift post says overturned on appeal (Rule 7.6).

begin;

do $setup$
declare k uuid; m uuid; t uuid; u1 uuid; u2 uuid; s uuid; cur uuid := public.current_season_id();
begin
  select p.id into k from public.profiles p where p.role = 'commissioner' and not p.banned order by p.id limit 1;
  select rs.profile_id, rs.team_id into m, t from public.roster_spots rs join public.profiles p on p.id = rs.profile_id
   where rs.season_id = cur and rs.status = 'active' and p.role = 'member' and not p.banned
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id and (q.season_id = cur or q.status = 'active'))
   order by rs.profile_id limit 1;
  select p.id into u1 from public.profiles p where p.role = 'member' and not p.banned and p.id is distinct from m
     and not exists (select 1 from public.roster_spots rs where rs.profile_id = p.id and rs.season_id = cur)
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id)
   order by p.id limit 1;
  select p.id into u2 from public.profiles p where p.role = 'member' and not p.banned and p.id is distinct from m and p.id is distinct from u1
     and not exists (select 1 from public.roster_spots rs where rs.profile_id = p.id and rs.season_id = cur)
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id)
   order by p.id limit 1;
  select p.id into s from public.profiles p where p.role = 'staff' and not p.banned
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id and q.status = 'active')
   order by p.id limit 1;
  if k is null or m is null or t is null or u1 is null or u2 is null or s is null then
    raise exception 'setup: K, M, T, U1, U2 or S not found';
  end if;
  if not exists (select 1 from public.app_config where key = 'discord_transactions_webhook' and value <> '') then
    raise exception 'setup: the #league-moves webhook is not set';
  end if;
  perform set_config('rh.k', k::text, true); perform set_config('rh.m', m::text, true); perform set_config('rh.t', t::text, true);
  perform set_config('rh.u1', u1::text, true); perform set_config('rh.u2', u2::text, true); perform set_config('rh.s', s::text, true);
end $setup$;

do $r0$
declare k uuid := current_setting('rh.k'); m uuid := current_setting('rh.m'); u2 uuid := current_setting('rh.u2');
  v_url text; q0 bigint; n1 int; got text := '';
begin
  select value into v_url from public.app_config where key = 'discord_transactions_webhook';
  begin
    select coalesce(max(id), 0) into q0 from net.http_request_queue;
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    perform public.suspend_player(m, 'games', null, 6, 'v513 rehearsal written grounds', array['vulgar', 'slurs'], 'play', true, null);
    perform public.ban_player(u2, 'v513 rehearsal ban grounds');
    execute 'reset role';
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    got := 'R0 before: a suspension and a ban queued ' || n1 || ' #league-moves posts';
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || 'R0 ERR ' || sqlerrm; end if; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if got <> 'R0 before: a suspension and a ban queued 0 #league-moves posts' then raise exception 'R0: not as expected: %', got; end if;
  perform set_config('rh.log', got, true);
end $r0$;

-- ===== record (byte for byte from the record's "-- record body") =====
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

-- ===== end of the record =====

do $r2$
declare k uuid := current_setting('rh.k'); m uuid := current_setting('rh.m'); t uuid := current_setting('rh.t');
  u1 uuid := current_setting('rh.u1'); u2 uuid := current_setting('rh.u2'); s uuid := current_setting('rh.s');
  snum int := (select se.number from public.seasons se where se.id = public.current_season_id());
  v_url text; q0 bigint; n0 int; n1 int; n2 int; n3 int; sid uuid; b jsonb; c text; c2 text; ok boolean; got text := '';
  claims text := json_build_object('sub', current_setting('rh.k'), 'role', 'authenticated')::text;
  aid uuid; who2 text;
begin
  select value into v_url from public.app_config where key = 'discord_transactions_webhook';
  /* the expulsion posts show the pill with the gamertag in bold beside it (review item 10), or the bold gamertag alone */
  who2 := public._mention(u2);
  if who2 like '<@%' then who2 := who2 || ' (**' || coalesce(nullif((select gamertag from public.profiles where id = u2), ''), 'a member') || '**)'; end if;

  begin   -- P1 a games suspension of a rostered member; the same post again; an extension and a lift
    select coalesce(max(id), 0) into q0 from net.http_request_queue; n0 := 0;
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    sid := public.suspend_player(m, 'games', null, 6, 'v513 rehearsal written grounds', array['vulgar', 'slurs'], 'play', true, null);
    execute 'reset role';
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    select convert_from(q.body, 'UTF8')::jsonb into b from net.http_request_queue q
     where q.id > q0 and q.url = v_url and convert_from(q.body, 'UTF8')::jsonb->>'content' like '⛔ %' order by q.id desc limit 1;
    c := coalesce(b->>'content', '');
    got := got || 'P1 a games suspension queued ' || (n1 - n0)
      || ', names the member ' || (position(public._mention(m) in c) > 0)
      || ', the club ' || (position(' of ' || public._team_tag(t) in c) > 0)
      || ', the games ' || (position(' is suspended for 6 games (Rule 7.2).' in c) > 0)
      || ', the headings ' || (position(' Headings: Vulgar language, Slurs.' in c) > 0)
      || ', leaves out the written grounds ' || (position('v513 rehearsal' in c) = 0)
      || ', flags 4 ' || (coalesce((b->>'flags')::int, 0) = 4)
      || ', pings nobody ' || (b->'allowed_mentions' = '{"parse": []}'::jsonb)
      || ', one claim ' || (select count(*) from public.discord_post_log where kind = 'league_moves' and ref = 'suspension:' || sid);
    ok := public._league_moves_post('suspension:' || sid, 'v513 rehearsal duplicate');
    select count(*) into n2 from net.http_request_queue where id > q0 and url = v_url;
    got := got || '; posting it again went out ' || ok || ', queued ' || (n2 - n1);
    update public.suspensions set created_at = created_at - interval '1 minute' where id = sid;   -- TRAP: one transaction, one now()
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    perform public.extend_suspension(sid, 3, null, 'v513 rehearsal extension');
    perform public.lift_suspension(sid);
    execute 'reset role';
    select count(*) into n3 from net.http_request_queue where id > q0 and url = v_url;
    got := got || '; an extension and a lift queued ' || (n3 - n2);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P1 ERR ' || sqlerrm; end if; end;
  execute 'reset role';

  begin   -- P2 a formal warning
    select coalesce(max(id), 0) into q0 from net.http_request_queue; n0 := 0;
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    perform public.suspend_player(m, 'warning', null, null, 'v513 rehearsal warning', null, 'play', true, null);
    execute 'reset role';
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    got := got || '; P2 a formal warning went in ' || (select count(*) from public.suspensions where profile_id = m and mode = 'warning' and reason = 'v513 rehearsal warning')
      || ', queued ' || (n1 - n0);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P2 ERR ' || sqlerrm; end if; end;
  execute 'reset role';

  begin   -- P3 a suspension from staff duties only
    select coalesce(max(id), 0) into q0 from net.http_request_queue; n0 := 0;
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    perform public.suspend_player(s, 'date', now() + interval '3 days', null, 'v513 rehearsal staff duties', null, 'staff', true, null);
    execute 'reset role';
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    got := got || '; P3 a suspension from staff duties only went in ' || (select count(*) from public.suspensions where profile_id = s and scope = 'staff' and reason = 'v513 rehearsal staff duties')
      || ', queued ' || (n1 - n0);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P3 ERR ' || sqlerrm; end if; end;
  execute 'reset role';

  begin   -- P4 a departure suspension (no door issues one since v4.44; written directly, as the seven were)
    select coalesce(max(id), 0) into q0 from net.http_request_queue; n0 := 0;
    insert into public.suspensions (profile_id, reason, mode, season_id, status, until_season, grounds)
      values (u1, 'v513 rehearsal departure', 'seasons', public.current_season_id(), 'active', snum, 'departure');
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    got := got || '; P4 a departure suspension queued ' || (n1 - n0);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P4 ERR ' || sqlerrm; end if; end;

  begin   -- P5 a date suspension of a member with no roster spot
    select coalesce(max(id), 0) into q0 from net.http_request_queue; n0 := 0;
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    perform public.suspend_player(u1, 'date', now() + interval '5 days', null, 'v513 rehearsal date grounds', null, 'play', true, null);
    execute 'reset role';
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    select convert_from(q.body, 'UTF8')::jsonb->>'content' into c from net.http_request_queue q
     where q.id > q0 and q.url = v_url and convert_from(q.body, 'UTF8')::jsonb->>'content' like '⛔ %' order by q.id desc limit 1;
    c := coalesce(c, '');
    got := got || '; P5 a date suspension of a member with no roster spot queued ' || (n1 - n0)
      || ', names the member ' || (position(public._mention(u1) in c) > 0)
      || ', the date ' || (c ~ ' is suspended through [A-Z][a-z]+day, [A-Z][a-z]+ [0-9]{1,2}, [0-9]{4} at 11:59 PM Eastern \(Rule 7\.2\)\.')
      || ', the heading ' || (position(' Heading: Conduct on the ice.' in c) > 0)
      || ', no club ' || (c like '⛔ ' || public._mention(u1) || ' is suspended through %')   -- v5.13 (review, item 7): the exact prefix
      || ', leaves out the written grounds ' || (position('v513 rehearsal' in c) = 0);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P5 ERR ' || sqlerrm; end if; end;
  execute 'reset role';

  begin   -- P6 a suspension through the season: the removal from the roster fires on the same insert
    select coalesce(max(id), 0) into q0 from net.http_request_queue; n0 := 0;
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    perform public.suspend_player(m, 'seasons', null, null, 'v513 rehearsal season grounds', array['spam'], 'play', true, snum);
    execute 'reset role';
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    select convert_from(q.body, 'UTF8')::jsonb->>'content' into c from net.http_request_queue q
     where q.id > q0 and q.url = v_url and convert_from(q.body, 'UTF8')::jsonb->>'content' like '⛔ %' order by q.id desc limit 1;
    c := coalesce(c, '');
    got := got || '; P6 a suspension through the season queued ' || (n1 - n0)
      || ', off the roster ' || (not exists (select 1 from public.roster_spots where profile_id = m and season_id = public.current_season_id()))
      || ', names the club ' || (position(' of ' || public._team_tag(t) in c) > 0)
      || ', the length ' || (position(' is suspended for all of Season ' || snum || ' (Rule 7.2).' in c) > 0 or position(' is suspended for the rest of Season ' || snum || ' (Rule 7.2).' in c) > 0)
      || ', the heading ' || (position(' Heading: Spamming.' in c) > 0);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P6 ERR ' || sqlerrm; end if; end;
  execute 'reset role';

  begin   -- P7 a ban, the same ban again, the unban
    select coalesce(max(id), 0) into q0 from net.http_request_queue; n0 := 0;
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    perform public.ban_player(u2, 'v513 rehearsal ban grounds');
    execute 'reset role';
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    select convert_from(q.body, 'UTF8')::jsonb->>'content' into c from net.http_request_queue q
     where q.id > q0 and q.url = v_url and convert_from(q.body, 'UTF8')::jsonb->>'content' like '🚫 %' order by q.id desc limit 1;
    c := coalesce(c, '');
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    perform public.ban_player(u2, 'v513 rehearsal ban grounds again');
    execute 'reset role';
    select count(*) into n2 from net.http_request_queue where id > q0 and url = v_url;
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    perform public.unban_player(u2);
    execute 'reset role';
    select count(*) into n3 from net.http_request_queue where id > q0 and url = v_url;
    select convert_from(q.body, 'UTF8')::jsonb->>'content' into c2 from net.http_request_queue q
     where q.id > q0 and q.url = v_url and convert_from(q.body, 'UTF8')::jsonb->>'content' like '↩️ %' order by q.id desc limit 1;
    c2 := coalesce(c2, '');
    got := got || '; P7 a ban queued ' || (n1 - n0)
      || ', says expelled ' || (c = '🚫 ' || who2 || ' is expelled from the league (Rule 7.2).')
      || ', leaves out the grounds ' || (position('v513 rehearsal' in c) = 0)
      || '; a second ban queued ' || (n2 - n1)
      || '; the unban queued ' || (n3 - n2)
      || ', says lifted ' || (c2 = '↩️ The expulsion of ' || who2 || ' is lifted (Rule 7.2).')
      || '; claims ' || (select count(*) from public.discord_post_log where kind = 'league_moves' and ref like 'expelled:' || u2 || ':%')
      || ' and ' || (select count(*) from public.discord_post_log where kind = 'league_moves' and ref like 'expulsion_lifted:' || u2 || ':%');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P7 ERR ' || sqlerrm; end if; end;
  execute 'reset role';

  begin   -- P8 the quiet switch notify_discord_transaction already honors
    perform set_config('app.mgmt_quiet', 'on', true);
    select coalesce(max(id), 0) into q0 from net.http_request_queue; n0 := 0;
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    sid := public.suspend_player(u1, 'date', now() + interval '5 days', null, 'v513 rehearsal quiet', null, 'play', true, null);
    execute 'reset role';
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    got := got || '; P8 under the quiet switch queued ' || (n1 - n0)
      || ', recorded the skip ' || (select count(*) from public.admin_audit where action = 'league_moves_post_skipped' and target_id = 'suspension:' || sid
                                     and detail->>'why' = 'app.mgmt_quiet is on');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P8 ERR ' || sqlerrm; end if; end;
  execute 'reset role'; perform set_config('app.mgmt_quiet', '', true);

  begin   -- P9 the webhook unset: nothing posts, the skip is recorded, no claim is taken
    update public.app_config set value = '' where key = 'discord_transactions_webhook';
    select coalesce(max(id), 0) into q0 from net.http_request_queue; n0 := 0;
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    sid := public.suspend_player(u1, 'date', now() + interval '5 days', null, 'v513 rehearsal no webhook', null, 'play', true, null);
    execute 'reset role';
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    got := got || '; P9 with no webhook queued ' || (n1 - n0)
      || ', recorded the skip ' || (select count(*) from public.admin_audit where action = 'league_moves_post_skipped' and target_id = 'suspension:' || sid)
      || ', took no claim ' || (not exists (select 1 from public.discord_post_log where kind = 'league_moves' and ref = 'suspension:' || sid));
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P9 ERR ' || sqlerrm; end if; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);

  begin   -- P10 an appeal of M's suspension granted, then the lift (the office's two steps, in this order)
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    sid := public.suspend_player(m, 'games', null, 6, 'v513 rehearsal written grounds', array['vulgar', 'slurs'], 'play', true, null);
    execute 'reset role';
    /* the appeal, filed and decided as table writes under the commissioner's claims (the Staff Desk's Resolve) */
    insert into public.action_requests (profile_id, type, route, details, suspension_id)
      values (m, 'appeal', 'commissioner', 'v513 rehearsal appeal', sid) returning id into aid;
    update public.action_requests set status = 'resolved', response = 'v513 rehearsal appeal granted' where id = aid;
    select coalesce(max(id), 0) into q0 from net.http_request_queue;
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    perform public.lift_suspension(sid);
    execute 'reset role';
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    select convert_from(q.body, 'UTF8')::jsonb->>'content' into c from net.http_request_queue q
     where q.id > q0 and q.url = v_url and convert_from(q.body, 'UTF8')::jsonb->>'content' like '↩️ %' order by q.id desc limit 1;
    c := coalesce(c, '');
    update public.action_requests set status = 'denied', response = 'v513 rehearsal decided again' where id = aid;
    update public.action_requests set status = 'resolved', response = 'v513 rehearsal granted again' where id = aid;
    select count(*) into n2 from net.http_request_queue where id > q0 and url = v_url;
    got := got || '; P10 an appeal granted then the lift queued ' || n1
      || ', says overturned ' || (c = '↩️ ' || public._mention(m) || ' of ' || public._team_tag(t) || ': the suspension for 6 games is overturned on appeal (Rule 7.6).')
      || ', one claim ' || (select count(*) from public.discord_post_log where kind = 'league_moves' and ref = 'suspension_overturned:' || sid)
      || '; deciding it again queued ' || (n2 - n1);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P10 ERR ' || sqlerrm; end if; end;
  execute 'reset role';

  begin   -- P11 the other order: the lift first (no appeal granted yet), then the grant
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    sid := public.suspend_player(m, 'games', null, 6, 'v513 rehearsal written grounds', array['vulgar', 'slurs'], 'play', true, null);
    execute 'reset role';
    insert into public.action_requests (profile_id, type, route, details, suspension_id)
      values (m, 'appeal', 'commissioner', 'v513 rehearsal appeal', sid) returning id into aid;
    select coalesce(max(id), 0) into q0 from net.http_request_queue;
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    perform public.lift_suspension(sid);
    execute 'reset role';
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    update public.action_requests set status = 'resolved', response = 'v513 rehearsal appeal granted' where id = aid;
    select count(*) into n2 from net.http_request_queue where id > q0 and url = v_url;
    select convert_from(q.body, 'UTF8')::jsonb->>'content' into c from net.http_request_queue q
     where q.id > q0 and q.url = v_url and convert_from(q.body, 'UTF8')::jsonb->>'content' like '↩️ %' order by q.id desc limit 1;
    c := coalesce(c, '');
    got := got || '; P11 a lift then the grant queued ' || n1 || ' then ' || (n2 - n1)
      || ', says overturned ' || (position(': the suspension for 6 games is overturned on appeal (Rule 7.6).' in c) > 0);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P11 ERR ' || sqlerrm; end if; end;
  execute 'reset role';

  begin   -- P12 an appeal denied, then an early lift that is not a ruling on appeal
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    sid := public.suspend_player(m, 'games', null, 6, 'v513 rehearsal written grounds', array['vulgar', 'slurs'], 'play', true, null);
    execute 'reset role';
    insert into public.action_requests (profile_id, type, route, details, suspension_id)
      values (m, 'appeal', 'commissioner', 'v513 rehearsal appeal', sid) returning id into aid;
    update public.action_requests set status = 'denied', response = 'v513 rehearsal appeal denied' where id = aid;
    select coalesce(max(id), 0) into q0 from net.http_request_queue;
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    perform public.lift_suspension(sid);
    execute 'reset role';
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    got := got || '; P12 an appeal denied then an early lift queued ' || n1;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P12 ERR ' || sqlerrm; end if; end;
  execute 'reset role';

  begin   -- P13 a suspension never announced (issued quietly, as one from before v5.13 has no claim), vacated on appeal
    perform set_config('app.mgmt_quiet', 'on', true);
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    sid := public.suspend_player(m, 'games', null, 6, 'v513 rehearsal written grounds', array['vulgar', 'slurs'], 'play', true, null);
    execute 'reset role';
    perform set_config('app.mgmt_quiet', '', true);
    insert into public.action_requests (profile_id, type, route, details, suspension_id)
      values (m, 'appeal', 'commissioner', 'v513 rehearsal appeal', sid) returning id into aid;
    select coalesce(max(id), 0) into q0 from net.http_request_queue;
    update public.action_requests set status = 'resolved', response = 'v513 rehearsal appeal granted' where id = aid;
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    perform public.lift_suspension(sid);
    execute 'reset role';
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    got := got || '; P13 a quiet suspension granted on appeal and lifted queued ' || n1;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P13 ERR ' || sqlerrm; end if; end;
  execute 'reset role'; perform set_config('app.mgmt_quiet', '', true);

  begin   -- P14 a Rule 2.5-shaped row: enforce_unsigned_contracts inserts with no venue, codes, club or issuer
    select coalesce(max(id), 0) into q0 from net.http_request_queue;
    insert into public.suspensions (profile_id, reason, mode, season_id, status, until_season)
      values (u1, 'v513 rehearsal Rule 2.5 contract', 'seasons', public.current_season_id(), 'active', snum) returning id into sid;
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    got := got || '; P14 a Rule 2.5 contract suspension went in ' || (select count(*) from public.suspensions where id = sid and venue is null)
      || ', queued ' || n1;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P14 ERR ' || sqlerrm; end if; end;

  begin   -- P15 a ban that retires a hacked member's old account, under app.quiet_expulsion; then its lift
    perform set_config('app.quiet_expulsion', 'on', true);
    select coalesce(max(id), 0) into q0 from net.http_request_queue;
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    perform public.ban_player(u2, 'v513 rehearsal hacked account');
    execute 'reset role';
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    perform set_config('app.quiet_expulsion', '', true);
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    perform public.unban_player(u2);
    execute 'reset role';
    select count(*) into n2 from net.http_request_queue where id > q0 and url = v_url;
    got := got || '; P15 a quiet expulsion queued ' || n1
      || ', recorded the skip ' || (select count(*) from public.admin_audit where action = 'league_moves_post_skipped' and target_id = 'expelled:' || u2
                                     and detail->>'why' = 'app.quiet_expulsion is on')
      || '; its lift queued ' || (n2 - n1);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P15 ERR ' || sqlerrm; end if; end;
  execute 'reset role'; perform set_config('app.quiet_expulsion', '', true);

  begin   -- P16 an expulsion overturned on appeal
    select coalesce(max(id), 0) into q0 from net.http_request_queue;
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    perform public.ban_player(u2, 'v513 rehearsal ban grounds');
    execute 'reset role';
    select count(*) into n1 from net.http_request_queue where id > q0 and url = v_url;
    /* the ban screen's appeal names no suspension; link_appeal marks it with the ban it contests (appeal_of) */
    insert into public.action_requests (profile_id, type, route, details)
      values (u2, 'appeal', 'commissioner', 'v513 rehearsal expulsion appeal') returning id into aid;
    update public.action_requests set status = 'resolved', response = 'v513 rehearsal expulsion appeal granted' where id = aid;
    perform set_config('request.jwt.claims', claims, true); execute 'set local role authenticated';
    perform public.unban_player(u2);
    execute 'reset role';
    select count(*) into n2 from net.http_request_queue where id > q0 and url = v_url;
    select convert_from(q.body, 'UTF8')::jsonb->>'content' into c2 from net.http_request_queue q
     where q.id > q0 and q.url = v_url and convert_from(q.body, 'UTF8')::jsonb->>'content' like '↩️ %' order by q.id desc limit 1;
    c2 := coalesce(c2, '');
    got := got || '; P16 a ban, its appeal granted, the unban queued ' || n1 || ' then ' || (n2 - n1)
      || ', says overturned on appeal ' || (c2 = '↩️ The expulsion of ' || who2 || ' is overturned on appeal (Rule 7.6).');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P16 ERR ' || sqlerrm; end if; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);

  if got <> 'P1 a games suspension queued 1, names the member true, the club true, the games true, the headings true, leaves out the written grounds true, flags 4 true, pings nobody true, one claim 1; posting it again went out false, queued 0; an extension and a lift queued 0'
      || '; P2 a formal warning went in 1, queued 0'
      || '; P3 a suspension from staff duties only went in 1, queued 0'
      || '; P4 a departure suspension queued 0'
      || '; P5 a date suspension of a member with no roster spot queued 1, names the member true, the date true, the heading true, no club true, leaves out the written grounds true'
      || '; P6 a suspension through the season queued 1, off the roster true, names the club true, the length true, the heading true'
      || '; P7 a ban queued 1, says expelled true, leaves out the grounds true; a second ban queued 0; the unban queued 1, says lifted true; claims 1 and 1'
      || '; P8 under the quiet switch queued 0, recorded the skip 1'
      || '; P9 with no webhook queued 0, recorded the skip 1, took no claim true'
      || '; P10 an appeal granted then the lift queued 1, says overturned true, one claim 1; deciding it again queued 0'
      || '; P11 a lift then the grant queued 0 then 1, says overturned true'
      || '; P12 an appeal denied then an early lift queued 0'
      || '; P13 a quiet suspension granted on appeal and lifted queued 0'
      || '; P14 a Rule 2.5 contract suspension went in 1, queued 0'
      || '; P15 a quiet expulsion queued 0, recorded the skip 1; its lift queued 0'
      || '; P16 a ban, its appeal granted, the unban queued 1 then 1, says overturned on appeal true' then
    raise exception 'R2: not as expected: %', got;
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 ' || got, true);
end $r2$;

do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
