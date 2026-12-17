-- v5.72 (2026-12-17): a staff alert in the staff notifications channel when a club requests a training camp pool player
-- for a game, and another when the player accepts.
--
-- Commissioner, 2026-12-17: "Also send staff alerts in the staff notifications channel when a team requests a TC and when
-- the TC accepts the request." (The same request asked for the Staff Desk's Availability page, a website change in
-- src/s2/js/pages/deskav.js with no database change: league staff already read every club's availability, filed sheets and
-- training camp requests through the existing RLS policies, each gated on public.is_staff() or public.is_commissioner(),
-- both of which read the ban.)
--
-- What was there: a request (public.market_pool_request, v4.59 with later edits) tells the player on the site and by
-- Discord direct message, and an answer (public.market_pool_answer) tells the club's management. League staff heard of
-- neither; Rule S2.5 lets them see every request before the night's lock, but only by opening a club's pages.
--
-- One new function and one trigger, and no door is changed:
--   public.market_pool_request_staff_alert(), AFTER INSERT OR UPDATE OF status ON public.market_pool_requests, FOR EACH
--   ROW (trigger market_pool_requests_staff_alert). It posts through public.notify_staff_ch, the one staff notifications
--   door (v463: every automated staff post goes to #staff-casework, the general staff webhook the fallback; it turns club
--   names and gamertags into pills that ping nobody, sets allowed_mentions to none and posts through
--   public.discord_http_post, which adds the no-preview flag, audit check 7). Exactly two events post:
--     1. a new row whose status is pending: "**Training camp request**: the <club> asked <player> to play <vs or at
--        OPP on Day, Mon D, H:MM PM ET>. The player answers on the site before the night's lineup lock at H:MM PM ET
--        (Rule S2.5)." The game words are the doors' own (public._market_pool_game_words) and the lock is
--        public.night_lock_at, the one definition of the night's lock.
--     2. a row moving from pending to accepted: "**Training camp request accepted**: <player> will play for the <club>
--        <game words> (Rule S2.5)."
--   Each ends with the Staff Desk link to that club's Availability page opened on that game's night
--   (https://chelgamingleague.com/#/desk?tab=availability&club=<CODE>&g=<game id>).
-- Why a trigger: market_pool_request is the only writer that inserts a request (its ON CONFLICT ... DO NOTHING inserts no
-- row for a request already live, so a repeated press posts nothing), and market_pool_answer is the only writer that sets
-- accepted, always from pending. Every other status change (declined, withdrawn, closed, lapsed, the sweep's game_at and
-- code_dm_at updates) posts nothing. A trigger on the table holds the two events in one place for every door, a future
-- one included, and the doors' own notices stay as they were.
-- Privacy: the post names the club, the player and the game, never who in the front office pressed (requested_by stays
-- unreadable, as the column grants keep it). The staff notifications channel is open only to league staff and the
-- commissioners, who see every request before the lock under Rule S2.5; nothing goes to a public channel.
-- Fail loud: a request whose club, game words or lineup lock cannot be read raises, so the write that fired it fails with
-- the reason rather than posting an empty or broken message (a null in the text would empty the whole post). None can be
-- missing for a row the doors wrote: they refuse a request for a game that is not scheduled and open. A player with no
-- gamertag and no display name is named "a training camp player", as public.availability_unanswered says "a player".
-- Grants: revoked from public, anon and authenticated. A trigger function runs as its owner when the trigger fires, and
-- PostgREST cannot call it.
--
-- Rehearsal, 2026-12-17, before the apply: one transaction on the live database, rolled back by a closing raise. The body
-- below, then sql/2026-12-17-tc-request-staff-alerts-v572.rehearsal.sql (no exception handler anywhere). pg_net is
-- transactional, so the posts the probe queued were never sent. The self-check below passed inside it, then the probe, on
-- the first open game (Thursday 2026-12-17, 9:00 PM Eastern, Florida's home game against Boston), with three pool players:
-- REHEARSAL OK: T1 one post to the staff webhook, flags 4, allowed_mentions {"parse": []}: **Training camp request**: the
-- @pill asked @pill to play vs BOS on Thu, Dec 17, 9:00 PM ET. The player answers on the site before the night's lineup
-- lock at 8:30 PM ET (Rule S2.5). https://chelgamingleague.com/#/desk?tab=availability&club=FLA&g=<game>; T2 a repeated
-- request posted 0; T3 one post: **Training camp request accepted**: @pill will play for the @pill vs BOS on Thu, Dec 17,
-- 9:00 PM ET (Rule S2.5). https://chelgamingleague.com/#/desk?tab=availability&club=FLA&g=<game>; T4 a withdrawn
-- acceptance posted 0; T5 three requests posted 3, their lapse, closing and withdrawal 0
-- (@pill: _pillify turned the club's name into its role pill and the player's gamertag into their member pill, as every
-- staff post does; allowed_mentions keeps both from pinging.)
-- Nothing stuck: afterward the function and the trigger did not exist and no probe row was left (pg_proc, pg_trigger and
-- market_pool_requests, 0 rows each).
-- Applied as migration v571_tc_request_staff_alerts (2026-12-17 15:51 UTC; the body below, its six self-checks passing inside
-- it), then the grant audit (tools/sql/grant-audit.sql), run whole on production: zero rows.
-- Numbering: built as v5.68 and rehearsed under that number, renumbered v5.71 before the apply, and shipped as v5.72
-- (parallel releases took v5.68 to v5.71 first). The texts differ only in those marks. The body below is as applied, so
-- its comments and errors say v5.71, and the migration keeps the name v571_tc_request_staff_alerts.

create or replace function public.market_pool_request_staff_alert()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
/* v5.71 (Rules S2.5 and S2.8; commissioner, 2026-12-17: "Also send staff alerts in the staff notifications channel when a
   team requests a TC and when the TC accepts the request."): one post to the staff notifications channel
   (public.notify_staff_ch) when a club requests a training camp pool player for a game, and one when the player accepts.
   Every other change to a request posts nothing. The post never names who in the front office pressed. */
declare
  v_tag text; v_code text; v_club text; v_words text; v_lock timestamptz; v_link text;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending' then return null; end if;
  elsif not (old.status = 'pending' and new.status = 'accepted') then
    return null;
  end if;
  select coalesce(nullif(p.gamertag, ''), nullif(p.display_name, '')) into v_tag from public.profiles p where p.id = new.profile_id;
  v_tag := coalesce(v_tag, 'a training camp player');
  select t.code, nullif(trim(coalesce(t.city, '') || ' ' || coalesce(t.name, '')), '') into v_code, v_club
    from public.teams t where t.id = new.team_id;
  v_words := public._market_pool_game_words(new.game_id, new.team_id);
  v_lock := public.night_lock_at(new.game_id);
  if v_code is null or v_club is null or v_words is null or v_lock is null then
    raise exception 'The staff alert for training camp request % could not name its club, game or lineup lock', new.id;
  end if;
  v_link := 'https://chelgamingleague.com/#/desk?tab=availability&club=' || v_code || '&g=' || new.game_id::text;
  if tg_op = 'INSERT' then
    perform public.notify_staff_ch('casework',
      '**Training camp request**: the ' || v_club || ' asked ' || v_tag || ' to play ' || v_words || '. The player answers on the site before the night''s lineup lock at '
        || to_char(v_lock at time zone 'America/New_York', 'FMHH12:MI AM') || ' ET (Rule S2.5). ' || v_link, false);
  else
    perform public.notify_staff_ch('casework',
      '**Training camp request accepted**: ' || v_tag || ' will play for the ' || v_club || ' ' || v_words || ' (Rule S2.5). ' || v_link, false);
  end if;
  return null;
end $$;
revoke all on function public.market_pool_request_staff_alert() from public, anon, authenticated;

create or replace trigger market_pool_requests_staff_alert
  after insert or update of status on public.market_pool_requests
  for each row execute function public.market_pool_request_staff_alert();

do $chk$
begin
  /* the function: a definer trigger function that looks for names nowhere, and one of it */
  perform 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'market_pool_request_staff_alert' and p.prosecdef
     and p.prorettype = 'trigger'::regtype and p.proconfig = array['search_path=""'];
  if not found then raise exception 'v5.71 check: market_pool_request_staff_alert is missing, or not a SECURITY DEFINER trigger function with search_path ""'; end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'market_pool_request_staff_alert') <> 1 then
    raise exception 'v5.71 check: an overload of market_pool_request_staff_alert exists';
  end if;
  /* no API role and not PUBLIC may execute it (a null ACL is PUBLIC's default EXECUTE) */
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'market_pool_request_staff_alert'
                and (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')))
     or has_function_privilege('anon', 'public.market_pool_request_staff_alert()', 'execute')
     or has_function_privilege('authenticated', 'public.market_pool_request_staff_alert()', 'execute') then
    raise exception 'v5.71 check: PUBLIC or an API role can execute market_pool_request_staff_alert';
  end if;
  /* the body posts through the staff door only, and never reads who pressed */
  perform 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'market_pool_request_staff_alert'
     and p.prosrc ~ 'public\.notify_staff_ch\(' and p.prosrc !~ '(requested_by|ended_by|net\.http_post|discord_dms)';
  if not found then raise exception 'v5.71 check: market_pool_request_staff_alert must post through public.notify_staff_ch alone and never read requested_by or ended_by'; end if;
  /* the trigger: one, enabled, after insert or a status update, for each row */
  if (select count(*) from pg_trigger t
       where t.tgrelid = 'public.market_pool_requests'::regclass and not t.tgisinternal
         and t.tgfoid = 'public.market_pool_request_staff_alert()'::regprocedure) <> 1 then
    raise exception 'v5.71 check: market_pool_request_staff_alert is not fired by exactly one trigger on public.market_pool_requests';
  end if;
  perform 1 from pg_trigger t
   where t.tgrelid = 'public.market_pool_requests'::regclass and t.tgname = 'market_pool_requests_staff_alert' and t.tgenabled = 'O'
     and pg_get_triggerdef(t.oid) ~ 'AFTER INSERT OR UPDATE OF status ON public\.market_pool_requests FOR EACH ROW EXECUTE FUNCTION (public\.)?market_pool_request_staff_alert\(\)';
  if not found then raise exception 'v5.71 check: trigger market_pool_requests_staff_alert is missing, disabled, or not AFTER INSERT OR UPDATE OF status FOR EACH ROW'; end if;
end $chk$;
