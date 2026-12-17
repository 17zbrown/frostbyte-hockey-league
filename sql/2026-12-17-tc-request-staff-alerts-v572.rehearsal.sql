-- v5.72 rehearsal probe: run in ONE execute_sql call right after the body of
-- sql/2026-12-17-tc-request-staff-alerts-v572.sql (its own do $chk$ block runs first). It ends in an UNCAUGHT raise, so the
-- call fails with 'REHEARSAL OK: ...' and everything rolls back: the function, the trigger, the probe's rows and the posts
-- it queued (pg_net is transactional, so nothing reaches Discord). No exception handler anywhere.
-- It writes the table straight, as postgres, so no door's own notice runs: only the new trigger posts.
--   T1  a new request (pending) queues exactly one post, to the staff notifications webhook, with the no-preview flag, no
--       pings, the club, the player, the game words, the night's lock and the desk link for that club and game
--   T2  the same request again, through the door's ON CONFLICT ... DO NOTHING, inserts nothing and posts nothing
--   T3  the player accepting (pending to accepted) queues exactly one post, "Training camp request accepted"
--   T4  the player withdrawing the acceptance (accepted to declined) posts nothing
--   T5  a second request posts once; the night's lock lapsing it (pending to lapsed) posts nothing; a request closed
--       (pending to closed) and a club's withdrawal (pending to withdrawn) post nothing
-- Other jobs queue pg_net requests all the time (the Edge jobs' pg_cron calls among them), and a statement sees what they
-- commit, so every count reads only this probe's posts: queued after the marker and carrying the rehearsal game's id,
-- which every post of the trigger does (in its desk link); the T1 and T3 counts also say how many of those went to the
-- staff notifications webhook. The texts are reported with pills and the game id masked, so the record names no member.
do $probe$
declare
  v_s uuid := public.current_season_id(); v_hook text; v_g record; v_team uuid; v_code text; v_p1 uuid; v_p2 uuid; v_p3 uuid;
  v_q0 bigint; v_id uuid; v_id2 uuid; v_n int; v_n_hook int; v_body jsonb; v_c1 text; v_c2 text;
  v_mask text := '<@&?[0-9]+>';
begin
  select value into v_hook from public.app_config where key = 'discord_staff_casework_webhook' and value <> '';
  if v_hook is null then select value into v_hook from public.app_config where key = 'discord_staff_webhook' and value <> ''; end if;
  if v_hook is null then raise exception 'P0 FAIL: no staff webhook is configured, so notify_staff_ch posts nothing and the probe cannot see a post'; end if;

  /* a regular-season game of the current season whose night is still open, and three signed-up players on no roster with
     no live request for it */
  select g.id, g.home_team_id, g.scheduled_at into v_g from public.games g
   where g.season_id = v_s and g.status = 'scheduled' and not coalesce(g.voided, false) and coalesce(g.stage, 'regular') = 'regular'
     and clock_timestamp() < public.night_lock_at(g.id)
   order by g.scheduled_at limit 1;
  if v_g.id is null then raise exception 'P0 FAIL: no open game to rehearse on'; end if;
  v_team := v_g.home_team_id; select t.code into v_code from public.teams t where t.id = v_team;
  select (array_agg(x.profile_id order by x.rn))[1], (array_agg(x.profile_id order by x.rn))[2], (array_agg(x.profile_id order by x.rn))[3]
    into v_p1, v_p2, v_p3
    from (select r.profile_id, row_number() over (order by r.created_at) rn
            from public.season_registrations r
           where r.season_id = v_s
             and not exists (select 1 from public.roster_spots rs where rs.season_id = v_s and rs.profile_id = r.profile_id)
             and not exists (select 1 from public.market_pool_requests q where q.game_id = v_g.id and q.profile_id = r.profile_id
                              and q.status in ('pending', 'accepted'))) x
   where x.rn <= 3;
  if v_p3 is null then raise exception 'P0 FAIL: fewer than three pool players to rehearse with'; end if;

  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;

  /* T1 */
  insert into public.market_pool_requests (season_id, game_id, team_id, profile_id, game_at, requested_by)
    values (v_s, v_g.id, v_team, v_p1, v_g.scheduled_at, v_p1) returning id into v_id;
  select count(*), count(*) filter (where q.url = v_hook) into v_n, v_n_hook from net.http_request_queue q
   where q.id > v_q0 and position(v_g.id::text in convert_from(q.body, 'UTF8')) > 0;
  if v_n <> 1 or v_n_hook <> 1 then raise exception 'T1 FAIL: a new request queued % post(s), % of them to the staff webhook', v_n, v_n_hook; end if;
  select convert_from(q.body, 'UTF8')::jsonb into v_body from net.http_request_queue q
   where q.id > v_q0 and position(v_g.id::text in convert_from(q.body, 'UTF8')) > 0;
  if coalesce((v_body ->> 'flags')::int, 0) & 4 = 0 then raise exception 'T1 FAIL: the post lacks the no-preview flag: %', v_body - 'content'; end if;
  if v_body -> 'allowed_mentions' <> jsonb_build_object('parse', jsonb_build_array()) then raise exception 'T1 FAIL: the post may ping: %', v_body -> 'allowed_mentions'; end if;
  v_c1 := v_body ->> 'content';
  if v_c1 !~ '^\*\*Training camp request\*\*: the ' or position(public._market_pool_game_words(v_g.id, v_team) in v_c1) = 0
     or position(to_char(public.night_lock_at(v_g.id) at time zone 'America/New_York', 'FMHH12:MI AM') || ' ET (Rule S2.5)' in v_c1) = 0
     or position('https://chelgamingleague.com/#/desk?tab=availability&club=' || v_code || '&g=' || v_g.id::text in v_c1) = 0
     or length(v_c1) > 1900 then
    raise exception 'T1 FAIL: unexpected text: %', regexp_replace(v_c1, v_mask, '@pill', 'g');
  end if;

  /* T2 */
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
  insert into public.market_pool_requests (season_id, game_id, team_id, profile_id, game_at, requested_by)
    values (v_s, v_g.id, v_team, v_p1, v_g.scheduled_at, v_p1)
    on conflict (game_id, team_id, profile_id) where status in ('pending', 'accepted') do nothing;
  select count(*) into v_n from net.http_request_queue q where q.id > v_q0 and position(v_g.id::text in convert_from(q.body, 'UTF8')) > 0;
  if v_n <> 0 then raise exception 'T2 FAIL: a repeated request queued % post(s)', v_n; end if;

  /* T3 */
  update public.market_pool_requests set status = 'accepted', answered_at = clock_timestamp() where id = v_id;
  select count(*), count(*) filter (where q.url = v_hook) into v_n, v_n_hook from net.http_request_queue q
   where q.id > v_q0 and position(v_g.id::text in convert_from(q.body, 'UTF8')) > 0;
  if v_n <> 1 or v_n_hook <> 1 then raise exception 'T3 FAIL: an acceptance queued % post(s), % of them to the staff webhook', v_n, v_n_hook; end if;
  select convert_from(q.body, 'UTF8')::jsonb ->> 'content' into v_c2 from net.http_request_queue q
   where q.id > v_q0 and position(v_g.id::text in convert_from(q.body, 'UTF8')) > 0;
  if v_c2 !~ '^\*\*Training camp request accepted\*\*: ' or position(' will play for the ' in v_c2) = 0
     or position(public._market_pool_game_words(v_g.id, v_team) || ' (Rule S2.5). https://chelgamingleague.com/#/desk?tab=availability&club=' || v_code || '&g=' || v_g.id::text in v_c2) = 0 then
    raise exception 'T3 FAIL: unexpected text: %', regexp_replace(v_c2, v_mask, '@pill', 'g');
  end if;

  /* T4 */
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
  update public.market_pool_requests set status = 'declined', answered_at = clock_timestamp() where id = v_id;
  select count(*) into v_n from net.http_request_queue q where q.id > v_q0 and position(v_g.id::text in convert_from(q.body, 'UTF8')) > 0;
  if v_n <> 0 then raise exception 'T4 FAIL: a withdrawn acceptance queued % post(s)', v_n; end if;

  /* T5 */
  insert into public.market_pool_requests (season_id, game_id, team_id, profile_id, game_at, requested_by)
    values (v_s, v_g.id, v_team, v_p2, v_g.scheduled_at, v_p2) returning id into v_id2;
  update public.market_pool_requests set status = 'lapsed', ended_at = clock_timestamp(), note = 'Not answered before the night''s lineups locked.' where id = v_id2;
  insert into public.market_pool_requests (season_id, game_id, team_id, profile_id, game_at, requested_by)
    values (v_s, v_g.id, v_team, v_p3, v_g.scheduled_at, v_p3) returning id into v_id2;
  update public.market_pool_requests set status = 'closed', ended_at = clock_timestamp(), note = 'Rehearsal.' where id = v_id2;
  insert into public.market_pool_requests (season_id, game_id, team_id, profile_id, game_at, requested_by)
    values (v_s, v_g.id, v_team, v_p2, v_g.scheduled_at, v_p2) returning id into v_id2;
  update public.market_pool_requests set status = 'withdrawn', ended_at = clock_timestamp(), ended_by = v_p2 where id = v_id2;
  select count(*) into v_n from net.http_request_queue q where q.id > v_q0 and position(v_g.id::text in convert_from(q.body, 'UTF8')) > 0;
  if v_n <> 3 then raise exception 'T5 FAIL: three requests then a lapse, a closing and a withdrawal queued % post(s), not 3', v_n; end if;

  raise exception 'REHEARSAL OK: T1 one post to the staff webhook, flags %, allowed_mentions %: %; T2 a repeated request posted 0; T3 one post: %; T4 a withdrawn acceptance posted 0; T5 three requests posted 3, their lapse, closing and withdrawal 0',
    (v_body ->> 'flags'), (v_body -> 'allowed_mentions'),
    regexp_replace(replace(v_c1, v_g.id::text, '<game>'), v_mask, '@pill', 'g'),
    regexp_replace(replace(v_c2, v_g.id::text, '<game>'), v_mask, '@pill', 'g');
end $probe$;
