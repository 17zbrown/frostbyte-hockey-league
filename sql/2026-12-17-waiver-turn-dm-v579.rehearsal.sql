-- v5.79 rehearsal: the record's SQL (sql/2026-12-17-waiver-turn-dm-v579.sql), byte for byte, between probes, in ONE
-- execute_sql call: one transaction on the live database ended by an uncaught raise (no exception handler anywhere), so
-- everything rolls back. The discord_dms rows it writes are never committed, so the bot (which sends committed rows)
-- sends nothing; the bells and the waiver's turns roll back with them.
begin;
-- T0 the state before: the advance's grants, and the newest discord_dms, notifications and club_notices rows
select set_config('reh.acl', (select coalesce(p.proacl::text, '') from pg_proc p where p.oid = 'public._market_waiver_advance(uuid,timestamptz)'::regprocedure), true),
       set_config('reh.dm0', (select count(*)::text from public.discord_dms), true),
       set_config('reh.cn0', (select count(*)::text from public.club_notices), true),
       set_config('reh.nt0', (select count(*)::text from public.notifications), true);

-- v5.79 (2026-12-17): when a Season 2 waiver turn opens, the club's Owner, GM and AGM get a Discord DM as well as the site
-- notice.
--
-- Commissioner, 2026-12-17, asked whether each club's management is notified when it is their turn on a Season 2 waiver.
-- It was not, except on the site: _market_waiver_advance (v5.34) tells the club on turn through public.club_notify with
-- p_room false, which writes a bell for each of the three seats and nothing else (no club_notices row, so the bot posts
-- nothing; no trigger on public.notifications; no public.discord_dms row). On the first live waiver (STL waived Themay7,
-- C, Dec 16 10:55 PM ET; order UTA, FLA, BOS, COL, SEA, NYI, CHI; 205.7-minute turns) UTA's turn lapsed at 11:25 AM ET
-- with all three UTA bells unread, and FLA's three were still unread at 1 PM ET.
-- Answers, 2026-12-17 (asked with the exact text shown):
--   the DM text: "Approve as written";
--   a turn that opens in the quiet hours (10 PM to 8 AM ET, Rule S2.5): "Send at once", the DM goes out when the turn
--     opens, at night too, and names when the turn ends;
--   the last club in the order: "Keep the line", it is told the player joins the training camp pool if it does not claim;
--   the turn already open when this ships: "Yes, DM that club once".
--
-- What changes:
--   1. public._market_waiver_turn_dm(p_waiver uuid), new: the approved DM, written once, for the turn open on a waiver,
--      to each distinct seat holder (Owner, GM, AGM) of the club on turn, through the market DM lane
--      (public._market_dm, v4.58: the gateway bot's bot/dms.mjs sends each committed row once; a seat with no Discord
--      link gets the bell only). A seat held by the same member twice gets one DM, as club_notify gives one bell.
--   2. public._market_waiver_advance: right after the turn's club_notify, one line calls it. Patched by the full exact
--      anchor, asserted to match once; the guard below refuses any live definition but the one this was written against
--      (md5 a37195f79bb6a5b83b9788b075fbb05a), so this file also fails on a second run.
--   3. The turn open when this ships gets its DM once (the commissioner's yes). Every open waiver is held FOR UPDATE
--      while that runs, so market_tick (SKIP LOCKED) cannot open the next turn under the old definition in the meantime:
--      a turn opened before the commit is DMed here, one opened after it by the patched _market_waiver_advance.
-- Kept: the site notice word for word (bell title, body, view), and the club's Discord room hears nothing (front-office
-- notices stay out of it, commissioner 2026-09-26). The link is wrapped as <https://...> (No link previews; bot/dms.mjs
-- also sends with flags 4). The DM goes nowhere else: no room, no channel, no staff alert.
-- Rule S2.5 now says the club's Owner, General Manager and Assistant General Manager are notified "on the site and by
-- Discord message" when its turn begins (it said "on the site").
-- Undo: create or replace _market_waiver_advance with the call line taken out (the rehearsal's T5 proves that gives back
-- the definition as it was, byte for byte, md5 a37195f79bb6a5b83b9788b075fbb05a), then drop the helper.

-- 1) the live definition must be the one this patch was written against (_market_waiver_advance as v5.34 left it)
do $guard$
declare v_md5 text := md5(pg_get_functiondef('public._market_waiver_advance(uuid,timestamptz)'::regprocedure));
begin
  if v_md5 <> 'a37195f79bb6a5b83b9788b075fbb05a' then
    raise exception 'v5.79: _market_waiver_advance is not the definition this patch was written against (md5 %)', v_md5;
  end if;
  if to_regprocedure('public._market_dm(uuid,text)') is null or to_regprocedure('public.club_notify(uuid,text,text,text,uuid,text,text,text,boolean)') is null then
    raise exception 'v5.79: _market_dm or club_notify is missing';
  end if;
end $guard$;

-- 2) the DM, written once
create function public._market_waiver_turn_dm(p_waiver uuid)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v5.79 (commissioner, 2026-12-17): the club on turn on a Season 2 waiver is told by Discord DM as well as on the site.
   The site notice (club_notify, p_room false) reached its Owner, GM and AGM as bells only, and on the first live waiver
   UTA's turn lapsed with all three unread. One DM to each distinct seat holder of the club whose turn is open, through
   the market DM lane (public._market_dm: the gateway bot sends each committed row once, and a seat with no Discord link
   gets the bell only). The text was approved word for word ("Approve as written"); the last club keeps the training camp
   pool sentence ("Keep the line"); it is sent when the turn opens, at night too, naming when the turn ends ("Send at
   once"). Never the club's room: a front-office notice stays out of it (commissioner, 2026-09-26). The link is wrapped
   in <...> so it never unfurls (bot/dms.mjs also sends with flags 4), and the name loses < and > as the site notice's
   does. Callers: _market_waiver_advance as it opens a turn, and v5.79's one DM for the turn open when it shipped. */
declare v_w public.market_waivers; v_team uuid; v_name text; v_club text; v_from text; v_when text; v_text text;
begin
  select w.* into v_w from public.market_waivers w where w.id = p_waiver;
  if not found then raise exception '_market_waiver_turn_dm: no waiver %', p_waiver; end if;
  if v_w.status <> 'open' or v_w.turn_idx < 1 or v_w.turn_idx > coalesce(cardinality(v_w.turn_order), 0) or v_w.turn_ends_at is null then
    raise exception '_market_waiver_turn_dm: waiver % has no open turn (status %, turn %)', p_waiver, v_w.status, v_w.turn_idx;
  end if;
  v_team := v_w.turn_order[v_w.turn_idx];
  select replace(replace(coalesce(nullif(p.gamertag, ''), p.display_name, 'a player'), '<', ''), '>', '') into v_name
    from public.profiles p where p.id = v_w.profile_id;
  select t.name into v_club from public.teams t where t.id = v_team;
  select t.name into v_from from public.teams t where t.id = v_w.from_team_id;
  v_when := to_char(v_w.turn_ends_at at time zone 'America/New_York', 'Dy, Mon FMDD, FMHH12:MI AM') || ' ET';
  v_text := 'Your club''s turn on waivers: the ' || coalesce(v_club, 'club') || ' may claim ' || coalesce(v_name, 'a player')
    || ' (' || public._pos_word(v_w.position) || ', ' || public._money(v_w.salary) || '), waived by the ' || coalesce(v_from, 'club')
    || ', until ' || v_when || '. A claim wins at once and needs an open roster spot, cap room for the salary and the Season 2 minimums. Your club may also pass. '
    || case when v_w.turn_idx < cardinality(v_w.turn_order) then 'After your turn the offer moves to the next club in the waiver order.'
            else 'Your club is the last in the waiver order: if it does not claim them, they join the training camp pool.' end
    || ' Claim or pass on the Training camp page: <https://chelgamingleague.com/#/camp>';
  perform public._market_dm(s.id, v_text)
     from (select distinct x.id from public.teams t, unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) x(id)
            where t.id = v_team and x.id is not null) s;
end $function$;
revoke all on function public._market_waiver_turn_dm(uuid) from public, anon, authenticated;

-- 3) _market_waiver_advance calls it as each turn opens: one line after the turn's club_notify, by the full exact anchor
do $patch$
declare v_def text := pg_get_functiondef('public._market_waiver_advance(uuid,timestamptz)'::regprocedure); n int;
        a text := $a$
                else 'Your club is the last in the waiver order: if it does not claim them, they join the training camp pool.' end,
        null, 'camp', null, null, false);
      return;$a$;
        b text := $b$
                else 'Your club is the last in the waiver order: if it does not claim them, they join the training camp pool.' end,
        null, 'camp', null, null, false);
      /* v5.79 (commissioner, 2026-12-17): and by Discord DM to each of those seats, as the turn opens, at night too */
      perform public._market_waiver_turn_dm(v_w.id);
      return;$b$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.79: _market_waiver_advance anchor found % times', n; end if;
  execute replace(v_def, a, b);
end $patch$;

-- 4) self-checks
do $chk$
declare v_def text := pg_get_functiondef('public._market_waiver_advance(uuid,timestamptz)'::regprocedure);
        v_dm text := pg_get_functiondef('public._market_waiver_turn_dm(uuid)'::regprocedure);
        c text := $c$      perform public._market_waiver_turn_dm(v_w.id);$c$;
begin
  if (length(v_def) - length(replace(v_def, c, ''))) / length(c) <> 1 then
    raise exception 'v5.79 check: _market_waiver_advance does not call the DM exactly once';
  end if;
  if position('perform public.club_notify(v_team, ''waive'', ''Your turn on waivers: '' || v_clean,' in v_def) = 0
     or position('null, ''camp'', null, null, false);' in v_def) = 0 then
    raise exception 'v5.79 check: the site notice moved';
  end if;
  if position('<https://chelgamingleague.com/#/camp>' in v_dm) = 0 or position('perform public._market_dm(s.id, v_text)' in v_dm) = 0
     or position('club_notices' in v_dm) > 0 or position('notify_discord' in v_dm) > 0 then
    raise exception 'v5.79 check: the DM is not the market DM lane with its wrapped link, or it posts somewhere else';
  end if;
  if not (select p.prosecdef from pg_proc p where p.oid = 'public._market_waiver_turn_dm(uuid)'::regprocedure)
     or has_function_privilege('anon', 'public._market_waiver_turn_dm(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public._market_waiver_turn_dm(uuid)', 'execute')
     or has_function_privilege('anon', 'public._market_waiver_advance(uuid,timestamptz)', 'execute')
     or has_function_privilege('authenticated', 'public._market_waiver_advance(uuid,timestamptz)', 'execute') then
    raise exception 'v5.79 check: a helper is not SECURITY DEFINER, or a client role may execute one';
  end if;
end $chk$;

-- 5) the turn open when this ships, once (commissioner, 2026-12-17: "Yes, DM that club once"). Every open waiver is held
--    until the commit, so market_tick (FOR UPDATE SKIP LOCKED) opens no turn under the old definition meanwhile; a row
--    market_tick holds at this moment is waited for and read again as it committed (READ COMMITTED). A turn whose clock
--    has run out is left to the next tick, which opens the next club's turn with its DM.
do $now$
declare r record;
begin
  for r in select w.id, w.turn_idx, w.turn_ends_at from public.market_waivers w where w.status = 'open' order by w.waived_at for update loop
    if r.turn_idx > 0 and r.turn_ends_at > clock_timestamp() then
      perform public._market_waiver_turn_dm(r.id);
    end if;
  end loop;
end $now$;

-- the probes. Every row this transaction writes carries created_at = now(), the transaction's start (an earlier row has an
-- earlier one), so each stage's rows are the ones with that stamp not already seen.
do $t$
declare v_w public.market_waivers; v_def text; v_acl text; v_old text; v_n int; v_k int; v_seats int; v_seen uuid[];
        v_fla text; v_next text; v_last text; v_night text; v_club text;
        v_dm0 int := current_setting('reh.dm0')::int; v_cn0 int := current_setting('reh.cn0')::int; v_nt0 int := current_setting('reh.nt0')::int;
        a text := $a$
        null, 'camp', null, null, false);
      return;$a$;
        b text := $b$
        null, 'camp', null, null, false);
      /* v5.79 (commissioner, 2026-12-17): and by Discord DM to each of those seats, as the turn opens, at night too */
      perform public._market_waiver_turn_dm(v_w.id);
      return;$b$;
begin
  select w.* into v_w from public.market_waivers w where w.status = 'open' order by w.waived_at limit 1;
  if not found then raise exception 'T1 failed: no open waiver to rehearse on'; end if;
  if v_w.turn_idx < 1 or v_w.turn_ends_at <= clock_timestamp() then raise exception 'T1 failed: the open waiver has no running turn (turn %)', v_w.turn_idx; end if;

  -- T1 step 5 queued one DM per distinct seat with a Discord link of the club on turn, the same approved text to each
  select count(distinct x.id) into v_seats from public.teams t, unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) x(id)
    join public.profiles p on p.id = x.id where t.id = v_w.turn_order[v_w.turn_idx] and p.discord_id is not null;
  select count(*), count(distinct d.content), min(d.content), array_agg(d.id) into v_n, v_k, v_fla, v_seen from public.discord_dms d where d.created_at = now();
  select t.name into v_club from public.teams t where t.id = v_w.turn_order[v_w.turn_idx];
  if v_n <> v_seats or v_seats < 1 or v_k <> 1
     or v_fla <> 'Your club''s turn on waivers: the ' || v_club || ' may claim Themay7 (C, $0.75M), waived by the Blues, until '
                 || to_char(v_w.turn_ends_at at time zone 'America/New_York', 'Dy, Mon FMDD, FMHH12:MI AM') || ' ET. A claim wins at once and needs an open roster spot, cap room for the salary and the Season 2 minimums. Your club may also pass. After your turn the offer moves to the next club in the waiver order. Claim or pass on the Training camp page: <https://chelgamingleague.com/#/camp>'
     or exists (select 1 from public.discord_dms d where d.created_at = now() and (d.kind <> 'market' or d.sent_at is not null or d.discord_id is null))
     or exists (select 1 from public.notifications n where n.created_at = now()) then
    raise exception 'T1 failed: % DMs for % seats, % texts: %', v_n, v_seats, v_k, v_fla;
  end if;

  -- T2 the next turn opens (as a pass or a lapse opens it): the next club's seats get their bells and one DM each
  perform public._market_waiver_advance(v_w.id, clock_timestamp());
  select w.* into v_w from public.market_waivers w where w.id = v_w.id;
  select count(distinct x.id) into v_seats from public.teams t, unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) x(id)
    join public.profiles p on p.id = x.id where t.id = v_w.turn_order[v_w.turn_idx] and p.discord_id is not null;
  select count(*), min(d.content) into v_n, v_next from public.discord_dms d where d.created_at = now() and d.id <> all(v_seen);
  v_seen := v_seen || array(select d.id from public.discord_dms d where d.created_at = now() and d.id <> all(v_seen));
  select t.name into v_club from public.teams t where t.id = v_w.turn_order[v_w.turn_idx];
  if v_n <> v_seats or position('the ' || v_club || ' may claim Themay7' in v_next) = 0 or position('After your turn the offer moves' in v_next) = 0
     or (select count(*) from public.notifications n where n.created_at = now() and n.title = 'Your turn on waivers: Themay7' and n.link_view = 'camp') <> v_seats then
    raise exception 'T2 failed: % DMs for % seats: %', v_n, v_seats, v_next;
  end if;

  -- T3 a turn opened in the quiet hours (a waiver or a pass at 11:30 PM ET) DMs at once and names the turn's end the next morning
  perform public._market_waiver_advance(v_w.id, ('2026-12-17 23:30'::timestamp) at time zone 'America/New_York');
  select w.* into v_w from public.market_waivers w where w.id = v_w.id;
  select count(*), min(d.content) into v_n, v_night from public.discord_dms d where d.created_at = now() and d.id <> all(v_seen);
  v_seen := v_seen || array(select d.id from public.discord_dms d where d.created_at = now() and d.id <> all(v_seen));
  if v_n < 1 or position('until Fri, Dec 18, 11:25 AM ET.' in v_night) = 0
     or v_w.turn_ends_at <> public._waiver_clock_add(v_w.season_id, ('2026-12-17 23:30'::timestamp) at time zone 'America/New_York', v_w.turn_minutes) then
    raise exception 'T3 failed: % DMs: %', v_n, v_night;
  end if;

  -- T4 the last club keeps the training camp pool sentence in place of the next-club one
  while v_w.turn_idx < cardinality(v_w.turn_order) loop
    v_seen := v_seen || array(select d.id from public.discord_dms d where d.created_at = now() and d.id <> all(v_seen));
    perform public._market_waiver_advance(v_w.id, clock_timestamp());
    select w.* into v_w from public.market_waivers w where w.id = v_w.id;
  end loop;
  select min(d.content) into v_last from public.discord_dms d where d.created_at = now() and d.id <> all(v_seen);
  if v_w.status <> 'open' or position('Your club is the last in the waiver order: if it does not claim them, they join the training camp pool. Claim or pass on the Training camp page: <https://chelgamingleague.com/#/camp>' in v_last) = 0
     or position('After your turn' in v_last) > 0 then
    raise exception 'T4 failed: %', v_last;
  end if;

  -- T5 with the one call taken out, _market_waiver_advance is byte for byte the definition v5.34 left
  v_def := pg_get_functiondef('public._market_waiver_advance(uuid,timestamptz)'::regprocedure);
  v_old := md5(replace(v_def, b, a));
  if v_old <> 'a37195f79bb6a5b83b9788b075fbb05a' then raise exception 'T5 failed: md5 %', v_old; end if;

  -- T6 grants: the advance's are as they were, and the new helper's match them (owner and service_role only)
  select coalesce(p.proacl::text, '') into v_acl from pg_proc p where p.oid = 'public._market_waiver_advance(uuid,timestamptz)'::regprocedure;
  if v_acl <> current_setting('reh.acl') or v_acl <> (select coalesce(p.proacl::text, '') from pg_proc p where p.oid = 'public._market_waiver_turn_dm(uuid)'::regprocedure) then
    raise exception 'T6 failed: % / %', v_acl, (select coalesce(p.proacl::text, '') from pg_proc p where p.oid = 'public._market_waiver_turn_dm(uuid)'::regprocedure);
  end if;

  -- T7 the club rooms heard nothing (no club_notices row), and every DM written was a market DM
  if (select count(*) from public.club_notices) <> v_cn0 or exists (select 1 from public.discord_dms d where d.created_at = now() and d.kind <> 'market') then
    raise exception 'T7 failed: a club_notices row or a non-market DM was written';
  end if;

  raise exception 'REHEARSAL OK: T1 T2 T3 T4 T5 T6 T7 | dms +% (before %), bells +% (before %), acl % | NOW: % | NEXT: % | NIGHT: % | LAST: %',
    (select count(*) from public.discord_dms) - v_dm0, v_dm0, (select count(*) from public.notifications) - v_nt0, v_nt0, v_acl,
    v_fla, v_next, v_night, v_last;
end $t$;
