-- Data fix (2026-12-27, applied 2026-12-28): the account a staff member replaced is banned, at the commissioner's request.
--
-- Why: sql/2026-12-27-move-staff-account.sql moved the member's staff role, EA ID, statistics, roster history and
-- everything else linked from their old account (eefd9d4e) to their new Discord account (2eb5f76a). The old account
-- was left as an empty member account. Asked what should happen to it, the commissioner answered "Ban it" (2026-12-27).
-- The member lost the phone that held the old account, so nobody the league knows controls it any more.
--
-- How: public.ban_player under the commissioner's claims, the one door for a ban (Rule 7.2). It finds nothing to remove
-- (no roster spot, no sign-up, no seat, no open filing). The next discord-sync pass bans the old Discord account from
-- the server, and the gateway bot records that departure as it does after every ban.
-- Not an expulsion of anyone: app.quiet_expulsion is on for this transaction, so announce_expulsion_move posts nothing
-- to #league-moves and records league_moves_post_skipped instead (the switch v5.13 made for the merge recipe).
-- notify_ban_event still sends its staff notice (notify_staff_ch, no pings), naming the new account in the grounds so
-- staff can see a replaced account was retired, not a staffer expelled. The grounds name no one by a literal: the new
-- account's league name is read from its profile.
--
-- Rehearsal (2026-12-28, 9:00 AM ET; one transaction on the live database, rolled back by a closing raise): every check
-- passed. Result: REHEARSAL OK: Discord requests 1 (the staff notice), DMs 0, club notices 0, league-moves posts 0,
-- notices 0, role syncs 1, audit {discipline_removal: 1, league_moves_post_skipped: 1}, the old account gained only its
-- ban_events row and a role sync, 238 ms.
-- Applied 2026-12-28, 9:01 AM ET (14:01:18 UTC): the same text without the closing raise, with the same result (204 ms).
-- The staff notice was delivered (HTTP 204). The discord-sync pass at 14:02:08 UTC banned the old Discord account: the
-- member list went from 338 to 337, its guild_members row reads present = false, and the gateway bot recorded the
-- departure (guild_departures, was_registered false). The new account stayed staff (staffChecked 6, staffMissing 0).
-- Not a migration: no function, table or grant changed.

do $guard$
declare q text := current_query(); i int; j int;
begin
  i := position(E'-- >>> record\n' in q);
  j := position(E'\n-- <<< record' in q);
  if i = 0 or j < i then
    raise exception 'ban guard: the record markers were not found in the call';
  end if;
  if md5(substr(q, i + 14, j - i - 14)) is distinct from ('c8423235d1c5ba94' || '0b369fd0e8a86c81') then
    raise exception 'ban guard: the record as run differs from the reviewed file (md5 %)', md5(substr(q, i + 14, j - i - 14));
  end if;
end $guard$;
-- >>> record
do $ban$
declare
  v_old     constant uuid := 'eefd9d4e-cd51-4747-8251-90244e1d9379';
  v_new     constant uuid := '2eb5f76a-8b3c-4878-a5d2-69af5d949a4a';
  v_commish constant uuid := 'fa5f47dc-5380-4965-9258-82ed954b6fa7';
  v_t0      constant timestamptz := now();
  /* every uuid column of every table in public, counted for the old account (as in the move record) */
  v_scan_sql constant text := $q$
    select coalesce(jsonb_object_agg(q.k, q.o), '{}') from (
      select c.relname || '.' || a.attname as k, (xpath('/row/o/text()', x))[1]::text::int as o
        from pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid = a.attrelid
        join pg_catalog.pg_namespace s on s.oid = c.relnamespace
        cross join lateral pg_catalog.query_to_xml(pg_catalog.format(
          'select count(*) filter (where %1$I = %2$L::uuid) as o from %3$I.%4$I', a.attname, $1, s.nspname, c.relname),
          false, true, '') as x
       where s.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition and a.attnum > 0 and not a.attisdropped
         and a.atttypid = 'pg_catalog.uuid'::pg_catalog.regtype) q
    where q.o > 0
  $q$;
  o public.profiles; nw public.profiles;
  v_reason text; v_quiet text; v_q0 bigint; v_dm0 bigint; v_scan0 jsonb; v_scan1 jsonb; v_diff jsonb;
  v_posts bigint; v_any_q bigint; v_dms bigint; v_notices bigint; v_moves bigint; v_audit jsonb; v_bell bigint; v_rsq bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_commish, 'role', 'authenticated')::text, true);
  if not public.is_commissioner() then raise exception 'ban: the claims do not read as an unbanned commissioner'; end if;
  perform set_config('lock_timeout', '2s', true);

  /* 1. The old account is the empty one the move left, and the new account holds what moved */
  select * into o from public.profiles where id = v_old for update;
  select * into nw from public.profiles where id = v_new;
  if o.id is null or o.banned or o.role::text <> 'member' or o.departments is not null or o.ea_id is not null
     or o.ea_player_id is not null or o.discord_id is null then
    raise exception 'ban: the old account is not the empty member account the move left';
  end if;
  if nw.id is null or nw.banned or nw.role::text <> 'staff' or nw.ea_id is null or nw.discord_id is null
     or nw.discord_id = o.discord_id or coalesce(btrim(nw.gamertag), '') = '' then
    raise exception 'ban: the new account does not hold what moved';
  end if;
  if exists (select 1 from public.roster_spots r where r.profile_id = v_old)
     or exists (select 1 from public.season_registrations r where r.profile_id = v_old)
     or exists (select 1 from public.game_stats s where s.profile_id = v_old)
     or exists (select 1 from public.teams t where v_old in (t.owner_profile_id, t.gm_profile_id, t.agm_profile_id))
     or exists (select 1 from public.action_requests a where a.profile_id = v_old) then
    raise exception 'ban: the old account still holds a spot, a sign-up, a game, a seat or a filing';
  end if;

  /* 2. Baselines */
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
  select count(*) into v_dm0 from public.discord_dms;
  execute v_scan_sql into v_scan0 using v_old;

  /* 3. The ban, quiet in #league-moves (the switch saved and put back) */
  v_reason := 'Old account, no longer in the member''s control. The member plays on their new account, ' || btrim(nw.gamertag)
    || ', where their statistics, staff role and roster history moved on December 27, 2026 (Rule 1.1).';
  v_quiet := current_setting('app.quiet_expulsion', true);
  perform set_config('app.quiet_expulsion', 'on', true);
  perform public.ban_player(v_old, v_reason);
  perform set_config('app.quiet_expulsion', coalesce(v_quiet, ''), true);

  /* 4. Read back */
  if not exists (select 1 from public.profiles p where p.id = v_old and p.banned and p.ban_reason = v_reason
                  and p.banned_by = v_commish and p.role::text = 'member')
     or not exists (select 1 from public.profiles p where p.id = v_new and not p.banned and p.role::text = 'staff') then
    raise exception 'ban: the accounts did not read back as written';
  end if;
  /* nothing came back to or left the old account but the ban's own rows */
  execute v_scan_sql into v_scan1 using v_old;
  select coalesce(jsonb_object_agg(d.k, jsonb_build_object('before', d.b, 'after', d.a)), '{}') into v_diff
    from (select coalesce(x.key, y.key) as k, x.value as b, y.value as a
            from jsonb_each(v_scan0) x full join jsonb_each(v_scan1) y on y.key = x.key) d
   where d.b is distinct from d.a;
  if v_diff - 'ban_events.profile_id' - 'role_sync_queue.profile_id' <> '{}'::jsonb
     or (v_diff #>> '{ban_events.profile_id,after}')::int is distinct from coalesce((v_diff #>> '{ban_events.profile_id,before}')::int, 0) + 1 then
    raise exception 'ban: rows naming the old account changed beyond the ban itself: %', v_diff;
  end if;

  /* 5. What went out: the staff notice only (pg_net is transactional: these rows are the posts) */
  select count(*) filter (where q.url ilike '%discord%'), count(*) into v_posts, v_any_q from net.http_request_queue q where q.id > v_q0;
  select count(*) - v_dm0 into v_dms from public.discord_dms;
  select count(*) into v_notices from public.club_notices c where c.created_at >= v_t0;
  select count(*) into v_moves from public.discord_post_log l where l.kind = 'league_moves' and l.posted_at >= v_t0;
  select count(*) into v_bell from public.notifications n where n.created_at >= v_t0 and n.profile_id in (v_old, v_new);
  select count(*) into v_rsq from public.role_sync_queue r where r.created_at >= v_t0 and r.profile_id = v_old;
  select coalesce(jsonb_object_agg(action, n), '{}') into v_audit
    from (select a.action, count(*) as n from public.admin_audit a
           where a.created_at >= v_t0 and (a.actor is not distinct from v_commish or a.target_id like '%' || v_old::text || '%')
           group by a.action) q;
  if v_posts <> 1 or v_dms <> 0 or v_notices <> 0 or v_moves <> 0 or v_bell <> 0 then
    raise exception 'ban: % Discord requests (expected the 1 staff notice), % DMs, % club notices, % league-moves posts, % notices to the two accounts',
      v_posts, v_dms, v_notices, v_moves, v_bell;
  end if;
  if coalesce((v_audit ->> 'league_moves_post_skipped')::int, 0) <> 1 then
    raise exception 'ban: the quiet #league-moves skip was not recorded: %', v_audit;
  end if;

  perform public.log_admin_action('replaced_account_banned', 'profile', v_old::text, jsonb_build_object(
    'replaced_by', v_new, 'why', 'The commissioner answered "Ban it" on 2026-12-27 for the empty account left by the account move (sql/2026-12-27-move-staff-account.sql).',
    'quiet', 'no #league-moves post (app.quiet_expulsion); the staff notice of notify_ban_event was sent'));

  perform set_config('rh.result', format('Discord requests %s (all pg_net %s), DMs %s, club notices %s, league-moves posts %s, notices %s, role syncs %s, audit %s | old account change %s | %s ms',
    v_posts, v_any_q, v_dms, v_notices, v_moves, v_bell, v_rsq, v_audit::text, v_diff::text,
    round(extract(epoch from clock_timestamp() - v_t0) * 1000)), true);
end $ban$;
-- <<< record
