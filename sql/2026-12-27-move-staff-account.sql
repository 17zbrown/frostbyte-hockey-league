-- Data fix (2026-12-27, no version): a staff member's account moves to the new Discord account they made after losing
-- the old one.
--
-- Commissioner, 2026-12-27: "replace the current <old account> who is on staff with <new account> who recently joined
-- as the [new] account is a new new account from the same person. transfer the roles, previous stats, and anything else
-- linked." The evening before, the member filed an EA ID change request from the new account (request 4ed9da04): their
-- old phone broke, they lost their passwords, and they named the old account and its EA ID. Names are masked in this
-- file (the public repo carries no member names): the block reads every name, EA ID and persona from the profiles.
--
-- The accounts (profile ids only):
--   old    eefd9d4e-cd51-4747-8251-90244e1d9379  staff (applications, officiating), Season 1 Boston goaltender (13
--          games), drafted by St. Louis in Season 2 round 7, removed by the office 2026-12-17 and in the training camp
--          pool since. The member's second account: the 2026-10-09 merge record moved their first account's stats and
--          EA identity here.
--   new    2eb5f76a-8b3c-4878-a5d2-69af5d949a4a  signed in 2026-12-26, a member, same console and console name.
--   first  42f9c5e1-b6b4-40a0-855d-6f02314835a5  banned 2026-10-05 as hacked, holds no EA identity. Left alone.
-- Rule 1.1: "An account that the league office approves to replace a member's account, including a replacement for an
-- account the member no longer controls, is not a second account under this paragraph." The commissioner's instruction
-- is that approval.
--
-- What moves to the new account, in place (UPDATE of the member column, no release or signing, so no cap, deadline or
-- waiver rule runs), each statement guarded by its exact row count:
--   the Season 1 roster spot (Boston, goaltender) and its contracts (3, all expired), both sign-ups (Season 1 assigned,
--   Season 2 in the training camp pool), the 3 pool requests, the Season 2 draft pick and its 3 board archive rows, the
--   2 removal records, the 4 roster stints (the original Boston stint reopened, so the history has no seam), the 13 box
--   score lines, the random assignment, availability (4) and its nudges (2), the survey answer, the approved staff
--   application, the 17 application ballots, the lineup slots and who saved them (8 goalie, 11 saved, 2 after the lock),
--   the 12 server picks, the 2 trades they proposed, the 17 club notices they caused, the 278 site notices, the resolved
--   complaint that named them, the EA ID and EA account link, the staff role and departments, and the time zone.
-- The member's EA ID change request is resolved with a statement, which sends the member one site notice (no Discord).
-- What stays on the old account, and why:
--   the 4 Season 1 award ballots (the Season 1 vote closed, Rule 9.2, and guard_award_ballot refuses any change), the 37
--   direct messages (sent to the old Discord account), its guild row and sign-in rows (keyed by the old Discord account),
--   the audit history, and the old name where notices and news wrote it. The old account ends a member with nothing
--   linked. It keeps one rating row at 0 games, as the engine keeps for every member (refresh_player_overall, v3.74), so
--   it shows the league center like any member with no games. It is not banned or deleted: the commissioner did not ask.
-- Switched off for one statement each, at the end of the block (lock_timeout 500 ms, a lock that does not block reads;
-- the block checks the lock mode and that every trigger is on again):
--   on_role_change_notify, for the two role statements: it would post a staff welcome to the staff channel and send
--   two role notices, and the commissioner asked for neither (the member is not new to the staff).
--   aa_stamp_ballot_time, for the ballot statement: the Staff Desk would show 17 votes cast today.
--   stamp_availability_trg, for the availability statement: it restamps submitted_at on every update.
-- Allowed side effects: role_sync_queue rows (the bot moves the Discord roles), live_marks, the EA audit rows
-- (ea_id_changed and ea_account_link_changed for each account), one site notice to the member, and the account_moved
-- audit row. The block raises if anything else is written: a Discord request in pg_net, a direct message, a club notice,
-- another notice for either account, an application decision, a Season 1 forfeit or an unexpected audit row.
--
-- How it runs: ONE execute_sql call holding the guard block below and the record between its two marker lines. The
-- guard compares the md5 of the record as run with this file's, so a call that arrives changed runs nothing. The
-- rehearsal adds one closing block, do $rh$ begin raise exception 'REHEARSAL OK: %', current_setting('rh.result',
-- true); end $rh$;, so the whole call rolls back.
--
-- Rehearsal 1 (2026-12-27, about 8:45 PM ET; one transaction on the live database, rolled back by its own error): the
-- guard matched the file, and every step through section 11 passed: the roles landed with the welcome trigger off, the
-- ballots kept their cast times and availability its submitted times, the rating followed the 13 lines (83 before and
-- after), and the new account read in the training camp pool exactly as the old one had. It stopped at the after-move
-- counts: the old account kept one rating row, at 0 games. refresh_player_overall keeps such a row for every member
-- (v3.74; 171 members had one that day), so sections 10 and 12 now expect exactly that row, and nothing more.
-- Rehearsal 2 (2026-12-27, 9:12 PM ET; one transaction on the live database, rolled back by a closing raise): every
-- section passed. Result: REHEARSAL OK: 23 kinds of row moved (13 box-score lines, 1 spot, 4 stints, 3 contracts, 2
-- sign-ups, 1 pick, 17 ballots, 4 availability answers, 278 notices and the rest), Discord requests 0, DMs 0, club
-- notices 0, one notice to the member, audit {ea_id_changed: 2, ea_account_link_changed: 2}, overall 83 before and 83
-- after on the new account (85, the league center, on the old one), both uuid scans conserved, the trigger locks held
-- 94 ms, 1478 ms in all.
-- Applied 2026-12-27, 9:14 PM ET (02:14:42 UTC): the same text without the closing raise, one execute_sql call, which
-- committed with the same result (trigger locks held 93 ms, 1401 ms in all). Read back afterwards: the new account is
-- staff with both departments, the EA ID and an overall of 83; the old account is a member with no EA ID; the request
-- is resolved; the audit holds the four identity rows and account_moved; six role syncs were queued, and the gateway
-- bot reported 5 synced, 3 patched, 0 errors at 02:15:08 UTC. Not a migration: a one-time data fix, so no
-- apply_migration and no grant change (no function, table or grant was created or altered).

do $guard$
declare q text := current_query(); i int; j int;
begin
  i := position(E'-- >>> record\n' in q);
  j := position(E'\n-- <<< record' in q);
  if i = 0 or j < i then
    raise exception 'move guard: the record markers were not found in the call';
  end if;
  if md5(substr(q, i + 14, j - i - 14)) is distinct from ('5fb1aa1e2e6d7d60' || 'f99b79efe2d3fa4c') then
    raise exception 'move guard: the record as run differs from the reviewed file (md5 %)', md5(substr(q, i + 14, j - i - 14));
  end if;
end $guard$;
-- >>> record
do $move$
declare
  v_old       constant uuid := 'eefd9d4e-cd51-4747-8251-90244e1d9379';
  v_new       constant uuid := '2eb5f76a-8b3c-4878-a5d2-69af5d949a4a';
  v_first     constant uuid := '42f9c5e1-b6b4-40a0-855d-6f02314835a5';
  v_commish   constant uuid := 'fa5f47dc-5380-4965-9258-82ed954b6fa7';
  v_s1        constant uuid := '0f1198ee-c6e0-451b-b108-2c7b1e7b6bcc';
  v_s2        constant uuid := 'a7c6a1ef-13a1-4096-8a4f-43d7007bea4c';
  v_case      constant uuid := '4ed9da04-c82f-4379-94a4-566540272a48';
  v_complaint constant uuid := 'deffa697-3505-4ccd-a65d-8a7ba497d8be';
  v_spot      constant uuid := '03c61b1b-701e-4b76-a1a9-798ed2aa2c93';
  v_pick      constant uuid := 'c1186eec-ad3b-46e8-a3ef-9b6d008375b5';
  v_t0        constant timestamptz := now();
  /* what the old account holds before the move (read 2026-12-27); every other count below is zero, for both accounts */
  v_expect    constant jsonb := '{"old.roster_spots": 1, "old.contracts": 3, "old.season_registrations": 2,
    "old.random_assignments": 1, "old.availability": 4, "old.availability_nudges": 2, "old.roster_tenures": 4,
    "old.roster_spot_removals": 2, "old.market_pool_requests": 3, "old.season_survey_responses": 1,
    "old.staff_applications": 1, "old.game_stats": 13, "old.draft_picks": 1, "old.draft_board_removals": 3,
    "old.application_ballots": 17, "old.award_ballots": 4, "old.lineup_goalie": 8, "old.lineup_updated_by": 11,
    "old.lineup_post_lock_by": 2, "old.game_vetoes": 12, "old.trades": 2, "old.club_notices": 17,
    "old.case_target": 1, "old.position_overalls": 1}';
  v_count_sql constant text := $q$
    with ids(who, pid) as (values ('old', $1::uuid), ('new', $2::uuid))
    select jsonb_object_agg(ids.who || '.' || x.k, x.n) from ids cross join lateral (values
      ('roster_spots',            (select count(*) from public.roster_spots t where t.profile_id = ids.pid)),
      ('contracts',               (select count(*) from public.contracts t where t.profile_id = ids.pid)),
      ('season_registrations',    (select count(*) from public.season_registrations t where t.profile_id = ids.pid)),
      ('random_assignments',      (select count(*) from public.random_assignments t where t.profile_id = ids.pid)),
      ('availability',            (select count(*) from public.availability t where t.profile_id = ids.pid)),
      ('availability_nudges',     (select count(*) from public.availability_nudges t where t.profile_id = ids.pid)),
      ('roster_tenures',          (select count(*) from public.roster_tenures t where t.profile_id = ids.pid)),
      ('roster_spot_removals',    (select count(*) from public.roster_spot_removals t where t.profile_id = ids.pid)),
      ('market_pool_requests',    (select count(*) from public.market_pool_requests t where t.profile_id = ids.pid)),
      ('season_survey_responses', (select count(*) from public.season_survey_responses t where t.profile_id = ids.pid)),
      ('staff_applications',      (select count(*) from public.staff_applications t where t.profile_id = ids.pid)),
      ('game_stats',              (select count(*) from public.game_stats t where t.profile_id = ids.pid)),
      ('draft_picks',             (select count(*) from public.draft_picks t where t.player_id = ids.pid)),
      ('draft_board_removals',    (select count(*) from public.draft_board_removals t where t.profile_id = ids.pid)),
      ('draft_boards',            (select count(*) from public.draft_boards t where t.profile_id = ids.pid)),
      ('application_ballots',     (select count(*) from public.application_ballots t where t.voter_id = ids.pid)),
      ('award_ballots',           (select count(*) from public.award_ballots t where t.voter_id = ids.pid)),
      ('lineup_goalie',           (select count(*) from public.game_lineups t where t.goalie = ids.pid)),
      ('lineup_skater',           (select count(*) from public.game_lineups t where ids.pid in (t.center, t.lw, t.rw, t.ld, t.rd))),
      ('lineup_updated_by',       (select count(*) from public.game_lineups t where t.updated_by = ids.pid)),
      ('lineup_post_lock_by',     (select count(*) from public.game_lineups t where t.post_lock_by = ids.pid)),
      ('game_vetoes',             (select count(*) from public.game_vetoes t where t.updated_by = ids.pid)),
      ('trades',                  (select count(*) from public.trades t where t.from_profile_id = ids.pid)),
      ('club_notices',            (select count(*) from public.club_notices t where t.actor_profile_id = ids.pid)),
      ('case_target',             (select count(*) from public.action_requests t where t.target_profile_id = ids.pid)),
      ('position_overalls',       (select count(*) from public.player_position_overalls t where t.profile_id = ids.pid)),
      ('squad_move_history',      (select count(*) from public.squad_move_history t where t.profile_id = ids.pid)),
      ('weekly_cap_exceptions',   (select count(*) from public.weekly_cap_exceptions t where t.profile_id = ids.pid)),
      ('stat_credit_withdrawals', (select count(*) from public.stat_credit_withdrawals t where t.profile_id = ids.pid)),
      ('gp_credits',              (select count(*) from public.gp_credits t where t.profile_id = ids.pid)),
      ('suspensions',             (select count(*) from public.suspensions t where t.profile_id = ids.pid)),
      ('committee_seats',         (select count(*) from public.committees t where t.manager_profile_id = ids.pid)),
      ('committee_applications',  (select count(*) from public.committee_applications t where t.profile_id = ids.pid)),
      ('club_seats',              (select count(*) from public.teams t where ids.pid in (t.owner_profile_id, t.gm_profile_id, t.agm_profile_id))),
      ('market_lots',             (select count(*) from public.market_lots t where t.profile_id = ids.pid)),
      ('market_boards',           (select count(*) from public.market_boards t where t.profile_id = ids.pid)),
      ('market_waivers',          (select count(*) from public.market_waivers t where t.profile_id = ids.pid)),
      ('position_group_changes',  (select count(*) from public.position_group_changes t where t.profile_id = ids.pid)),
      ('registration_removals',   (select count(*) from public.season_registration_removals t where t.profile_id = ids.pid))
    ) as x(k, n)
  $q$;
  v_apps_sql constant text := $q$
    select md5(string_agg(s, ',' order by s)) from (
      select 'o' || id::text || ':' || status::text from public.owner_applications
      union all select 's' || id::text || ':' || status::text from public.staff_applications
      union all select 'm' || id::text || ':' || status::text from public.management_applications
      union all select 'c' || id::text || ':' || status::text from public.committee_applications) q(s)
  $q$;
  /* every uuid column of every table in public, counted for both accounts: [old, new] per column naming either */
  v_scan_sql  constant text := $q$
    select coalesce(jsonb_object_agg(q.k, jsonb_build_array(q.o, q.n)), '{}') from (
      select c.relname || '.' || a.attname as k,
             (xpath('/row/o/text()', x))[1]::text::int as o, (xpath('/row/n/text()', x))[1]::text::int as n
        from pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid = a.attrelid
        join pg_catalog.pg_namespace s on s.oid = c.relnamespace
        cross join lateral pg_catalog.query_to_xml(pg_catalog.format(
          'select count(*) filter (where %1$I = %2$L::uuid) as o, count(*) filter (where %1$I = %3$L::uuid) as n from %4$I.%5$I',
          a.attname, $1, $2, s.nspname, c.relname), false, true, '') as x
       where s.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition and a.attnum > 0 and not a.attisdropped
         and a.atttypid = 'pg_catalog.uuid'::pg_catalog.regtype) q
    where q.o > 0 or q.n > 0
  $q$;
  o public.profiles; nw public.profiles;
  v_have jsonb; v_after jsonb; v_bad jsonb; v_n int; v_moved jsonb := '{}';
  v_stint uuid; v_joined timestamptz; v_jhow text; v_pick_at timestamptz; v_gs uuid[];
  v_pool0 jsonb; v_ppo0 jsonb; v_ballots0 jsonb; v_avail0 jsonb; v_forfeits0 text; v_apps0 text; v_apps1 text;
  v_q0 bigint; v_dm0 bigint; v_eac text; v_grant text; v_statement text; v_lock text; v_ovr_new int; v_ovr_old int;
  v_audit jsonb; v_rsq bigint; v_marks bigint; v_bell bigint; v_posts bigint; v_any_q bigint; v_dms bigint; v_notices bigint;
  v_scan0 jsonb; v_scan1 jsonb; v_ovr_old_after int; v_ddl_t timestamptz;
begin
  /* 0. The commissioner's claims: every guard below passes a commissioner, none needs the trusted door */
  perform set_config('request.jwt.claims', json_build_object('sub', v_commish, 'role', 'authenticated')::text, true);
  if not public.is_commissioner() then raise exception 'move: the claims do not read as an unbanned commissioner'; end if;
  perform set_config('lock_timeout', '2s', true);

  /* 1. Both accounts, locked, and exactly as mapped */
  select * into o from public.profiles where id = v_old for update;
  select * into nw from public.profiles where id = v_new for update;
  if o.id is null or nw.id is null then raise exception 'move: an account is missing'; end if;
  if o.role::text <> 'staff' or o.banned or o.deleted_at is not null or o.departments is null
     or coalesce(btrim(o.ea_id), '') = '' or coalesce(o.ea_player_id, '') = '' or coalesce(btrim(o.platform_gamertag), '') = ''
     or o.created_at::date <> date '2026-10-05' then
    raise exception 'move: the old account is not as mapped';
  end if;
  if nw.role::text <> 'member' or nw.banned or nw.deleted_at is not null or nw.departments is not null
     or nw.ea_id is not null or nw.ea_player_id is not null or not coalesce(nw.in_guild, false)
     or nw.discord_id is null or nw.discord_id = o.discord_id or nw.platform is distinct from o.platform
     or lower(btrim(coalesce(nw.platform_gamertag, ''))) <> lower(btrim(o.platform_gamertag))
     or nw.created_at::date <> date '2026-12-26' then
    raise exception 'move: the new account is not as mapped';
  end if;
  /* the new account's own request names the old account's EA ID, and asks for nothing else */
  if not exists (select 1 from public.action_requests a where a.id = v_case and a.type = 'ea_id_change' and a.status = 'open'
                  and a.profile_id = v_new and lower(btrim(a.requested_ea_id)) = lower(btrim(o.ea_id))
                  and a.requested_platform is null and a.requested_platform_gamertag is null) then
    raise exception 'move: the EA ID change request is not as mapped';
  end if;
  if not exists (select 1 from public.profiles f where f.id = v_first and f.banned and f.ea_id is null and f.ea_player_id is null)
     or exists (select 1 from public.profiles x where x.id <> v_old
                 and (x.ea_player_id = o.ea_player_id or lower(btrim(coalesce(x.ea_id, ''))) = lower(btrim(o.ea_id)))) then
    raise exception 'move: another profile carries the EA identity';
  end if;
  execute v_count_sql into v_have using v_old, v_new;
  select coalesce(jsonb_object_agg(h.key, h.value), '{}') into v_bad from jsonb_each(v_have) h
   where h.value::text::bigint <> coalesce((v_expect ->> h.key)::bigint, 0);
  if v_bad <> '{}'::jsonb then raise exception 'move: holdings not as mapped (count found): %', v_bad; end if;
  if exists (select 1 from jsonb_object_keys(v_expect) e(k) where not v_have ? e.k) then
    raise exception 'move: an expected count names no counted table';
  end if;
  select array_agg(s.id order by s.id) into v_gs from public.game_stats s where s.profile_id = v_old;
  if exists (select 1 from public.game_stats s join public.games g on g.id = s.game_id
              where s.id = any (v_gs) and (g.season_id <> v_s1 or g.status::text <> 'final' or not s.is_goalie
                                           or s.ea_player_id is distinct from o.ea_player_id))
     or exists (select 1 from public.stat_credit_withdrawals w where w.ea_player_id = o.ea_player_id) then
    raise exception 'move: the box-score lines are not the 13 final Season 1 goaltender lines';
  end if;
  if not exists (select 1 from public.roster_spots r where r.id = v_spot and r.profile_id = v_old and r.season_id = v_s1
                  and r.position::text = 'G' and r.on_block is false) then
    raise exception 'move: the roster spot is not as mapped (on_block must be false, not null: notify_trade_block)';
  end if;
  /* _roster_tenure_track needs exactly one open stint, on the club being left */
  select count(*) into v_n from public.roster_tenures x where x.profile_id = v_old and x.left_at is null;
  if v_n <> 1 then raise exception 'move: the old account has % open stints, expected 1', v_n; end if;
  select x.id, x.joined_at, x.joined_how into strict v_stint, v_joined, v_jhow
    from public.roster_tenures x where x.profile_id = v_old and x.spot_id = v_spot and x.left_at is null;
  select d.picked_at into v_pick_at from public.draft_picks d
   where d.id = v_pick and d.player_id = v_old and d.used and not coalesce(d.skipped, false);
  if v_pick_at is null
     or exists (select 1 from public.draft_board_removals x where x.profile_id = v_old and (x.pick_id <> v_pick or x.restored_at is not null)) then
    raise exception 'move: the draft pick or its board archive is not as mapped';
  end if;
  if exists (select 1 from public.application_ballots b where b.voter_id = v_old and 'pending' = coalesce(case b.app_type::text
               when 'owner' then (select a.status::text from public.owner_applications a where a.id = b.application_id)
               when 'staff' then (select a.status::text from public.staff_applications a where a.id = b.application_id)
               when 'management' then (select a.status::text from public.management_applications a where a.id = b.application_id)
               when 'committee' then (select a.status::text from public.committee_applications a where a.id = b.application_id) end, 'pending'))
     or exists (select 1 from public.staff_applications a where a.profile_id = v_old and a.status::text <> 'approved') then
    raise exception 'move: a ballot sits on a pending application, or the staff application is not the approved one';
  end if;
  if exists (select 1 from public.game_vetoes v join public.games g on g.id = v.game_id where v.updated_by = v_old and g.status::text <> 'final')
     or exists (select 1 from public.game_lineups l join public.games g on g.id = l.game_id
                 where v_old in (l.goalie, l.updated_by, l.post_lock_by) and g.status::text <> 'final')
     or exists (select 1 from public.market_pool_requests m where m.profile_id = v_old and m.status::text not in ('withdrawn', 'closed'))
     or not exists (select 1 from public.action_requests a where a.id = v_complaint and a.type = 'complaint'
                     and a.status = 'resolved' and a.target_profile_id = v_old) then
    raise exception 'move: a game, a pool request or the complaint is not as mapped';
  end if;

  /* 2. What must read the same afterwards */
  select to_jsonb(mp) - 'profile_id' into v_pool0 from public.market_pool(v_s2) mp where mp.profile_id = v_old;
  if v_pool0 is null then raise exception 'move: the old account is not in the Season 2 training camp pool'; end if;
  select jsonb_agg(jsonb_build_object('pos', p.pos_cat, 'gp', p.gp, 'headline', p.headline) order by p.pos_cat), max(p.overall) filter (where p.headline)
    into v_ppo0, v_ovr_old from public.player_position_overalls p where p.profile_id = v_old;
  select jsonb_agg(jsonb_build_object('id', b.id, 'c', b.created_at, 'u', b.updated_at) order by b.id) into v_ballots0
    from public.application_ballots b where b.voter_id = v_old;
  select jsonb_agg(to_jsonb(a) - 'profile_id' order by a.season_id, a.week_key) into v_avail0
    from public.availability a where a.profile_id = v_old;
  select md5(string_agg(to_jsonb(g)::text, ',' order by g.id)) into v_forfeits0 from public.games g where g.season_id = v_s1;
  execute v_apps_sql into v_apps0;
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
  select count(*) into v_dm0 from public.discord_dms;
  execute v_scan_sql into v_scan0 using v_old, v_new;

  /* 3. Season 2: both sign-ups in ONE statement (the network sweep never sees the new account with only one), the pool
     requests, then the draft: the board archive BEFORE the pick, or _draft_pick_clears_boards puts the old account back
     on three clubs' boards and stamps the archive restored */
  update public.season_registrations set profile_id = v_new where profile_id = v_old;
  get diagnostics v_n = row_count; if v_n <> 2 then raise exception 'move: sign-ups % rows, expected 2', v_n; end if;
  v_moved := v_moved || jsonb_build_object('season_registrations', v_n);
  update public.market_pool_requests set profile_id = v_new where profile_id = v_old;
  get diagnostics v_n = row_count; if v_n <> 3 then raise exception 'move: pool requests % rows, expected 3', v_n; end if;
  v_moved := v_moved || jsonb_build_object('market_pool_requests', v_n);
  update public.draft_board_removals set profile_id = v_new where profile_id = v_old and pick_id = v_pick and restored_at is null;
  get diagnostics v_n = row_count; if v_n <> 3 then raise exception 'move: board archive % rows, expected 3', v_n; end if;
  v_moved := v_moved || jsonb_build_object('draft_board_removals', v_n);
  update public.draft_picks set player_id = v_new where id = v_pick and player_id = v_old and used;
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'move: draft pick % rows, expected 1', v_n; end if;
  v_moved := v_moved || jsonb_build_object('draft_picks', v_n);
  if (select d.picked_at from public.draft_picks d where d.id = v_pick) is distinct from v_pick_at
     or exists (select 1 from public.draft_boards b where b.profile_id in (v_old, v_new))
     or (select count(*) from public.draft_board_removals x where x.profile_id = v_new and x.pick_id = v_pick and x.restored_at is null) <> 3 then
    raise exception 'move: the pick moved but its record changed (picked_at, the boards or the archive)';
  end if;
  update public.roster_spot_removals set profile_id = v_new where profile_id = v_old;
  get diagnostics v_n = row_count; if v_n <> 2 then raise exception 'move: removal records % rows, expected 2', v_n; end if;
  v_moved := v_moved || jsonb_build_object('roster_spot_removals', v_n);

  /* 4. The Season 1 spot, then its stints. _roster_tenure_track closes the open stint as 'spot passed to another
     account' and opens a seam stint for the new account: the seam goes first (roster_tenures_one_open), then the
     original stint reopens under the new account with its own start, then the closed stints follow */
  update public.roster_spots set profile_id = v_new where id = v_spot and profile_id = v_old;
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'move: roster spot % rows, expected 1', v_n; end if;
  v_moved := v_moved || jsonb_build_object('roster_spots', v_n);
  delete from public.roster_tenures
   where profile_id = v_new and spot_id = v_spot and left_at is null and joined_how = 'spot passed from another account';
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'move: seam stint % rows, expected 1', v_n; end if;
  update public.roster_tenures set profile_id = v_new, left_at = null, left_how = null
   where id = v_stint and profile_id = v_old and left_at is not null and left_how = 'spot passed to another account';
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'move: reopened stint % rows, expected 1', v_n; end if;
  update public.roster_tenures set profile_id = v_new where profile_id = v_old;
  get diagnostics v_n = row_count; if v_n <> 3 then raise exception 'move: closed stints % rows, expected 3', v_n; end if;
  v_moved := v_moved || jsonb_build_object('roster_tenures', v_n + 1);
  execute 'set constraints all immediate';   -- runs the deferred roster checks here, not at commit
  if (select count(*) from public.roster_tenures x where x.profile_id = v_new) <> 4
     or (select count(*) from public.roster_tenures x where x.profile_id = v_new and x.left_at is null) <> 1
     or not exists (select 1 from public.roster_tenures x where x.id = v_stint and x.profile_id = v_new and x.left_at is null
                     and x.left_how is null and x.joined_at = v_joined and x.joined_how is not distinct from v_jhow)
     or exists (select 1 from public.roster_tenures x where x.profile_id in (v_old, v_new)
                 and (x.joined_how like 'spot passed%' or x.left_how like 'spot passed%')) then
    raise exception 'move: the stints did not follow the spot as one unbroken history';
  end if;

  /* 5. Contracts and the rest of the record, each in place */
  update public.contracts set profile_id = v_new where profile_id = v_old;
  get diagnostics v_n = row_count; if v_n <> 3 then raise exception 'move: contracts % rows, expected 3', v_n; end if;
  v_moved := v_moved || jsonb_build_object('contracts', v_n);
  update public.random_assignments set profile_id = v_new where profile_id = v_old;
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'move: random assignment % rows, expected 1', v_n; end if;
  v_moved := v_moved || jsonb_build_object('random_assignments', v_n);
  update public.availability_nudges set profile_id = v_new where profile_id = v_old;
  get diagnostics v_n = row_count; if v_n <> 2 then raise exception 'move: availability nudges % rows, expected 2', v_n; end if;
  v_moved := v_moved || jsonb_build_object('availability_nudges', v_n);
  update public.season_survey_responses set profile_id = v_new where profile_id = v_old;
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'move: survey answer % rows, expected 1', v_n; end if;
  v_moved := v_moved || jsonb_build_object('season_survey_responses', v_n);
  update public.staff_applications set profile_id = v_new where profile_id = v_old and status::text = 'approved';
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'move: staff application % rows, expected 1', v_n; end if;
  v_moved := v_moved || jsonb_build_object('staff_applications', v_n);
  update public.game_lineups set goalie = v_new where goalie = v_old;
  get diagnostics v_n = row_count; if v_n <> 8 then raise exception 'move: lineup goalie slots % rows, expected 8', v_n; end if;
  v_moved := v_moved || jsonb_build_object('lineup_goalie', v_n);
  update public.game_lineups set updated_by = v_new where updated_by = v_old;
  get diagnostics v_n = row_count; if v_n <> 11 then raise exception 'move: lineups saved % rows, expected 11', v_n; end if;
  v_moved := v_moved || jsonb_build_object('lineup_updated_by', v_n);
  update public.game_lineups set post_lock_by = v_new where post_lock_by = v_old;
  get diagnostics v_n = row_count; if v_n <> 2 then raise exception 'move: lineups saved after the lock % rows, expected 2', v_n; end if;
  v_moved := v_moved || jsonb_build_object('lineup_post_lock_by', v_n);
  update public.game_vetoes set updated_by = v_new where updated_by = v_old;
  get diagnostics v_n = row_count; if v_n <> 12 then raise exception 'move: server picks % rows, expected 12', v_n; end if;
  v_moved := v_moved || jsonb_build_object('game_vetoes', v_n);
  update public.trades set from_profile_id = v_new where from_profile_id = v_old;
  get diagnostics v_n = row_count; if v_n <> 2 then raise exception 'move: trades % rows, expected 2', v_n; end if;
  v_moved := v_moved || jsonb_build_object('trades', v_n);
  update public.club_notices set actor_profile_id = v_new where actor_profile_id = v_old;
  get diagnostics v_n = row_count; if v_n <> 17 then raise exception 'move: club notices % rows, expected 17', v_n; end if;
  v_moved := v_moved || jsonb_build_object('club_notices', v_n);

  /* 6. The 13 box-score lines in ONE statement, never split between the accounts: the weekly and series limit checks
     re-judge every game a moved line touches, and must find the same counts */
  update public.game_stats set profile_id = v_new where profile_id = v_old;
  get diagnostics v_n = row_count;
  if v_n <> 13 or (select count(*) from public.game_stats s where s.id = any (v_gs) and s.profile_id = v_new) <> 13 then
    raise exception 'move: box-score lines % rows, not all on the new account (a withdrawal unlinks one silently)', v_n;
  end if;
  v_moved := v_moved || jsonb_build_object('game_stats', v_n);
  if (select md5(string_agg(to_jsonb(g)::text, ',' order by g.id)) from public.games g where g.season_id = v_s1) is distinct from v_forfeits0 then
    raise exception 'move: moving the lines changed a Season 1 game (a weekly or series limit re-judged it)';
  end if;

  /* 7. The EA identity, after the spot and stints (the relink finds club evidence): the old account first, for the
     unique index on the persona and so no name matches two members; app.ea_change is the reason audit_ea_identity
     writes (Rule 1.1: every change is recorded), saved and put back */
  v_eac := current_setting('app.ea_change', true);
  perform set_config('app.ea_change', 'request ' || v_case::text || ': the member''s account moved to their new Discord account (commissioner, 2026-12-27)', true);
  update public.profiles set ea_id = null, ea_player_id = null, platform_gamertag = null
   where id = v_old and ea_player_id = o.ea_player_id;
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'move: old identity % rows, expected 1', v_n; end if;
  update public.profiles set ea_id = o.ea_id, ea_player_id = o.ea_player_id, timezone = coalesce(timezone, o.timezone)
   where id = v_new and ea_id is null and ea_player_id is null;
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'move: new identity % rows, expected 1', v_n; end if;
  perform set_config('app.ea_change', coalesce(v_eac, ''), true);
  if not exists (select 1 from public.profiles p where p.id = v_old and p.ea_id is null and p.ea_player_id is null and p.platform_gamertag is null)
     or not exists (select 1 from public.profiles p where p.id = v_new and p.ea_id = o.ea_id and p.ea_player_id = o.ea_player_id
                     and p.timezone is not distinct from coalesce(nw.timezone, o.timezone)
                     and p.platform_gamertag is not distinct from nw.platform_gamertag) then
    raise exception 'move: the EA identity did not land as written (a guard put a column back)';
  end if;

  /* 8. The site notices: the member's own history */
  update public.notifications set profile_id = v_new where profile_id = v_old;
  get diagnostics v_n = row_count; if v_n < 278 then raise exception 'move: notices % rows, expected at least 278', v_n; end if;
  v_moved := v_moved || jsonb_build_object('notifications', v_n);

  /* 9. The resolved complaint that named the old account, and the member's request, resolved with a statement
     (guard_decision_statement wants one, stamp_case_decided stamps the commissioner, notify_action_status sends the
     member one site notice) */
  update public.action_requests set target_profile_id = v_new
   where id = v_complaint and type = 'complaint' and status = 'resolved' and target_profile_id = v_old;
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'move: complaint % rows, expected 1', v_n; end if;
  v_moved := v_moved || jsonb_build_object('case_target', v_n);
  v_statement := 'Approved. Your EA ID ' || o.ea_id || ' is on this account now. Everything from your old account '
    || o.gamertag || ' moved here with it, including your staff role, your statistics, your roster history and your Season 2 sign-up.';
  update public.action_requests set status = 'resolved', response = v_statement, updated_at = now()
   where id = v_case and status = 'open' and profile_id = v_new;
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'move: request % rows, expected 1', v_n; end if;
  if not exists (select 1 from public.action_requests a where a.id = v_case and a.status = 'resolved' and a.last_decision = 'resolved'
                  and a.decided_by = v_commish and a.response = v_statement) then
    raise exception 'move: the request did not read back resolved by the commissioner';
  end if;

  /* 10. The ratings, rebuilt by the engine for both (neither the sign-up nor the spot move re-rates), last of the data
     steps; the trusted door saved and put back, never reset to '' (the v5.91 trap). The engine keeps a row at no games for
     every member (refresh_player_overall, v3.74: "a row for the signed-up group (even at no games)"), so the old account
     keeps exactly one rating row, at 0 games and the league center, like the 171 members with no games on 2026-12-27 */
  v_grant := current_setting('app.role_grant', true);
  perform set_config('app.role_grant', 'on', true);
  perform public.refresh_player_overall(v_new);
  perform public.refresh_player_overall(v_old);
  perform set_config('app.role_grant', coalesce(v_grant, ''), true);
  select p.overall into v_ovr_new from public.player_position_overalls p where p.profile_id = v_new and p.headline;
  if (select jsonb_agg(jsonb_build_object('pos', p.pos_cat, 'gp', p.gp, 'headline', p.headline) order by p.pos_cat)
        from public.player_position_overalls p where p.profile_id = v_new) is distinct from v_ppo0
     or (select overall from public.profiles where id = v_new) is distinct from v_ovr_new
     or (select count(*) from public.player_position_overalls p where p.profile_id = v_old) <> 1
     or exists (select 1 from public.player_position_overalls p where p.profile_id = v_old and (coalesce(p.gp, 0) <> 0 or not p.headline))
     or v_ovr_new is distinct from v_ovr_old then
    raise exception 'move: the rating did not follow the lines (% before, % after)', v_ovr_old, v_ovr_new;
  end if;
  select p.overall into v_ovr_old_after from public.profiles p where p.id = v_old;
  select to_jsonb(mp) - 'profile_id' into v_have from public.market_pool(v_s2) mp where mp.profile_id = v_new;
  if v_have is distinct from v_pool0 or exists (select 1 from public.market_pool(v_s2) mp where mp.profile_id = v_old) then
    raise exception 'move: the new account does not read in the training camp pool as the old one did: % (was %)', v_have, v_pool0;
  end if;

  /* 11. The role and the two stamped tables, with a trigger off for one statement each, last, so the locks are held
     for the shortest time. ENABLE/DISABLE TRIGGER takes SHARE ROW EXCLUSIVE, which blocks writes to the table, not
     reads (checked below). The new account is made staff BEFORE the old one steps down, so the electorate never
     shrinks */
  perform set_config('lock_timeout', '500ms', true);
  v_ddl_t := clock_timestamp();
  alter table public.profiles disable trigger on_role_change_notify;
  select string_agg(l.mode, ',' order by l.mode) into v_lock from pg_locks l
   where l.locktype = 'relation' and l.relation = 'public.profiles'::regclass and l.pid = pg_backend_pid();
  if v_lock like '%AccessExclusiveLock%' then raise exception 'move: switching the trigger off took a lock that blocks readers (%)', v_lock; end if;
  update public.profiles set role = 'staff', departments = o.departments where id = v_new and role = 'member' and departments is null;
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'move: new role % rows, expected 1', v_n; end if;
  alter table public.application_ballots disable trigger aa_stamp_ballot_time;
  update public.application_ballots set voter_id = v_new where voter_id = v_old;
  get diagnostics v_n = row_count; if v_n <> 17 then raise exception 'move: ballots % rows, expected 17', v_n; end if;
  v_moved := v_moved || jsonb_build_object('application_ballots', v_n);
  alter table public.application_ballots enable trigger aa_stamp_ballot_time;
  update public.profiles set role = 'member', departments = null where id = v_old and role = 'staff';
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'move: old role % rows, expected 1', v_n; end if;
  alter table public.profiles enable trigger on_role_change_notify;
  alter table public.availability disable trigger stamp_availability_trg;
  update public.availability set profile_id = v_new where profile_id = v_old;
  get diagnostics v_n = row_count; if v_n <> 4 then raise exception 'move: availability % rows, expected 4', v_n; end if;
  v_moved := v_moved || jsonb_build_object('availability', v_n);
  alter table public.availability enable trigger stamp_availability_trg;
  if (select count(*) from pg_trigger t
       where (t.tgrelid, t.tgname) in (('public.profiles'::regclass, 'on_role_change_notify'),
                                       ('public.application_ballots'::regclass, 'aa_stamp_ballot_time'),
                                       ('public.availability'::regclass, 'stamp_availability_trg'))
         and t.tgenabled = 'O') <> 3 then
    raise exception 'move: a trigger switched off for one statement is not on again';
  end if;

  /* 12. Read back the whole move */
  if not exists (select 1 from public.profiles p where p.id = v_new and p.role::text = 'staff' and p.departments = o.departments)
     or not exists (select 1 from public.profiles p where p.id = v_old and p.role::text = 'member' and p.departments is null) then
    raise exception 'move: the roles did not land as written';
  end if;
  if (select jsonb_agg(jsonb_build_object('id', b.id, 'c', b.created_at, 'u', b.updated_at) order by b.id)
        from public.application_ballots b where b.voter_id = v_new) is distinct from v_ballots0 then
    raise exception 'move: the ballots changed on the way (their cast times must stay)';
  end if;
  if (select jsonb_agg(to_jsonb(a) - 'profile_id' order by a.season_id, a.week_key)
        from public.availability a where a.profile_id = v_new) is distinct from v_avail0 then
    raise exception 'move: availability changed on the way (its submitted times must stay)';
  end if;
  execute v_apps_sql into v_apps1;
  if v_apps1 is distinct from v_apps0 then raise exception 'move: an application changed status inside the move'; end if;
  select jsonb_object_agg(case when e.key = 'old.award_ballots' then e.key else 'new.' || substr(e.key, 5) end, e.value)
    into v_after from jsonb_each(v_expect) e;
  v_after := v_after || '{"old.position_overalls": 1}';   -- the at-rest row of section 10
  execute v_count_sql into v_have using v_old, v_new;
  select coalesce(jsonb_object_agg(h.key, h.value), '{}') into v_bad from jsonb_each(v_have) h
   where h.value::text::bigint <> coalesce((v_after ->> h.key)::bigint, 0);
  if v_bad <> '{}'::jsonb then raise exception 'move: after the move, holdings not as expected (count found): %', v_bad; end if;
  /* and across the whole database: rows naming either account move, they do not appear or vanish, except the member's
     one new notice, the old account's rating row at no games (section 10) and the role syncs queued for both; the old
     account keeps only what this record leaves on it */
  execute v_scan_sql into v_scan1 using v_old, v_new;
  select coalesce(jsonb_object_agg(d.k, jsonb_build_object('before', d.b, 'after', d.a)), '{}') into v_bad
    from (select coalesce(x.key, y.key) as k, x.value as b, y.value as a
            from jsonb_each(v_scan0) x full join jsonb_each(v_scan1) y on y.key = x.key) d
   where d.k not in ('role_sync_queue.profile_id', 'live_marks.ref')
     and coalesce((d.b ->> 0)::int, 0) + coalesce((d.b ->> 1)::int, 0) + case when d.k in ('notifications.profile_id', 'player_position_overalls.profile_id') then 1 else 0 end
         <> coalesce((d.a ->> 0)::int, 0) + coalesce((d.a ->> 1)::int, 0);
  if v_bad <> '{}'::jsonb then raise exception 'move: rows naming the two accounts appeared or vanished: %', v_bad; end if;
  select coalesce(jsonb_object_agg(y.key, y.value), '{}') into v_bad from jsonb_each(v_scan1) y
   where (y.value ->> 0)::int > 0
     and y.key not in ('award_ballots.voter_id', 'discord_dms.profile_id', 'guild_members.profile_id', 'profiles.id', 'role_sync_queue.profile_id',
                       'player_position_overalls.profile_id');
  if v_bad <> '{}'::jsonb then raise exception 'move: the old account still holds: %', v_bad; end if;

  /* 13. Nothing went out that the commissioner did not ask for (pg_net is transactional: these rows are the posts) */
  select count(*) filter (where q.url ilike '%discord%'), count(*) into v_posts, v_any_q from net.http_request_queue q where q.id > v_q0;
  select count(*) - v_dm0 into v_dms from public.discord_dms;
  select count(*) into v_notices from public.club_notices c where c.created_at >= v_t0;
  select count(*) into v_bell from public.notifications n where n.created_at >= v_t0 and n.profile_id in (v_old, v_new);
  select coalesce(jsonb_object_agg(action, n), '{}') into v_audit
    from (select a.action, count(*) as n from public.admin_audit a
           where a.created_at >= v_t0
             and (a.actor is not distinct from v_commish or a.target_id in (v_old::text, v_new::text)
                  or a.detail::text like '%' || v_old::text || '%' or a.detail::text like '%' || v_new::text || '%')
           group by a.action) q;   -- this call's rows (actor defaults to auth.uid()) and any row about the two accounts
  select count(*) into v_rsq from public.role_sync_queue r where r.created_at >= v_t0 and r.profile_id in (v_old, v_new);
  select count(*) into v_marks from public.live_marks m where m.at >= v_t0;
  if v_posts <> 0 or v_dms <> 0 or v_notices <> 0 then
    raise exception 'move: % Discord requests, % direct messages and % club notices were written (expected none)', v_posts, v_dms, v_notices;
  end if;
  if v_bell <> 1 or not exists (select 1 from public.notifications n where n.created_at >= v_t0 and n.profile_id = v_new
                                  and n.type = 'request' and n.link_param = v_case::text) then
    raise exception 'move: % new notices for the two accounts (expected the one request notice to the member)', v_bell;
  end if;
  if v_audit is distinct from '{"ea_id_changed": 2, "ea_account_link_changed": 2}'::jsonb then
    raise exception 'move: unexpected audit rows: %', v_audit;
  end if;

  /* 14. The record of the move */
  perform public.log_admin_action('account_moved', 'profile', v_new::text, jsonb_build_object(
    'from', v_old, 'to', v_new, 'first_account', v_first, 'request', v_case,
    'why', 'The commissioner asked on 2026-12-27 for the member''s staff role, statistics and everything linked to move from the account they can no longer sign in to, to their new Discord account. Rule 1.1: an account the league office approves to replace a member''s account is not a second account.',
    'moved', v_moved,
    'kept_on_old', 'the 4 Season 1 award ballots (the vote closed, Rule 9.2), the direct messages sent to the old Discord account, its guild and sign-in rows, the audit history, the old name where notices and news wrote it, and a rating row at no games (the engine keeps one for every member)',
    'kept_stamps', 'the ballots kept their cast times and availability its submitted times (their stamp triggers were off for that one statement)',
    'quiet', 'no staff welcome and no role notices (on_role_change_notify was off for the two role statements)',
    'overall', jsonb_build_object('old_before', v_ovr_old, 'new_after', v_ovr_new)));

  perform set_config('rh.result', format('moved %s | Discord requests %s (all pg_net %s), DMs %s, club notices %s, notices to the two accounts %s, audit %s, role syncs %s, live marks %s | overall %s, now %s on the new account and %s on the old | profiles lock %s | scan before %s after %s | trigger locks held %s ms | %s ms in all',
    v_moved::text, v_posts, v_any_q, v_dms, v_notices, v_bell, v_audit::text, v_rsq, v_marks, v_ovr_old, v_ovr_new, coalesce(v_ovr_old_after::text, 'none'), v_lock,
    v_scan0::text, v_scan1::text, round(extract(epoch from clock_timestamp() - v_ddl_t) * 1000), round(extract(epoch from clock_timestamp() - v_t0) * 1000)), true);
end $move$;
-- <<< record
