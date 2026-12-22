-- v5.85 (2026-12-17): when a club requests a training camp pool player for a game, the database records how many of the
-- club's eligible rostered players had said Available for that game at that moment, so the Staff Desk shows the count
-- the request limit of Rule S2.5 turns on, as the answers stood when the request was made.
-- Numbering: built, rehearsed and applied as v5.85 (migration v585_tc_request_asked_count, 2026-12-17 22:19 UTC);
-- shipped as v6.12, the next number free on origin when the site's side went out, after the rulebook session's
-- release (built as v5.84, shipped as v6.05), whose request doors try to stop what the mark flags. The comments, the
-- column comments and the errors below keep v5.85, and v5.84 for that release.
--
-- Commissioner, 2026-12-17, approving the rulebook session's position-ruling list ("Approve all (a)"): Rule S2.5 ¶1, edit 17
-- (Q3 a), "...a pool player may be requested only for a game in which, when the request is made, fewer than six (6) of the
-- club's eligible rostered players have said they are available", and edit 18 (Q2 a), "A club that breaks either condition,
-- whether before or after the lineup locks (Rule 5.3), is dealt with by the league office under Chapter 7, and its lineup is
-- not for that reason ineligible under Rule 5.2." Q2 (a) is why nothing here refuses: the database records, the Staff Desk
-- shows, the league office decides. Roster-first stays unenforced in the database (v3.80, "remove the mechanic for it").
--
-- What was there: availability is one row per member and week (public.availability: nights, submitted_at,
-- first_submitted_at, late, late_at). submitted_at moves with a change to any night of the week, so nothing tells what a
-- player had answered for one game at an earlier moment. The Staff Desk (src/s2/js/pages/deskav.js) counted the answers as
-- they stand and marked only the requests still in play, with a shortcut: a request made when six had already said
-- Available, that ended unplayed, carried no mark.
--
-- What changes:
--   1. public.market_pool_requests gains asked_available and asked_eligible (integer; null on the 27 requests made before
--      this record, whose counts no record can rebuild). No column grant: the counts come from the club's availability, which
--      only the club and the league read (policy "availability visible to club + league"), and everyone reads a request row
--      once the night locks. Realtime sends a role only the columns it may select, as it already does for requested_by and
--      code_dm_at.
--   2. public.market_pool_request_asked(), BEFORE INSERT OR UPDATE OF asked_available, asked_eligible, FOR EACH ROW
--      (trigger market_pool_requests_asked). On insert it writes asked_eligible, the club's eligible rostered players
--      (an active roster spot this season, not a camp squad, not suspended, not banned: the roster
--      public.availability_unanswered reminds, less any camp squad), and asked_available, those of them for whom
--      public.available_for_game is true. The database owns the two columns, as public.stamp_availability owns an
--      availability row's stamps: whatever an insert puts there is replaced, and an update keeps them as they were
--      taken. A trigger, as v5.72's staff alert is, so every door, a future one included, takes the count.
--      public.market_pool_request, the only writer today, inserts with ON CONFLICT ... DO NOTHING, so a repeated press
--      leaves the first request's count as it was. Suspended and banned are read as the request is made:
--      public.is_suspended (a suspension that runs now and covers play, which public.guard_lineup_suspended refuses in
--      any lineup slot public.set_game_lineup fills) is the reading v5.84 gave the request doors (src/s2/js/model.js
--      suspended, which hq.js canIce leaves out of its count). On the same roster, suspensions and answers this count
--      is never above the door's. The door reads the roster and suspensions as of its page's last league read, so a
--      suspension that ended, or a player who joined, since that read counts here and not there, and a request the page
--      allowed can carry the Staff Desk's mark; the mark states the count, the league office judges (Chapter 7).
--   3. public.market_pool_request_counts(p_requests uuid[]): the Staff Desk's read of the two counts. League staff and the
--      commissioners only (public.is_staff() or public.is_commissioner(), both of which read the ban); anyone else is
--      refused, never answered empty.
--   4. public.available_for_game(p_profile, p_game) (v3.65, no caller since v3.80) reads an answer as the site does
--      (src/s2/js/pages/lineups.js avGame, and public.availability_unanswered): the week's row, the night key by the game's
--      Eastern day among the game days of its week and stage, voided games included, that night's answer for the game, and
--      only when the night holds no per-game answers, the night's own st. Until now it took a yes for the game from any
--      night and never read st, so a game moved to another day kept the answer given under its old night. Late answers
--      count (Rule 5.1, v5.82). Its grants are unchanged: postgres and service_role.
-- Not here: the Staff Desk's read and words (deskav.js, v5.85); the rulebook (Rule S2.5 belongs to the rulebook session);
-- the Benched callout, which keeps reading every Available answer as the night stands, late ones included (v5.81, v5.82).
-- Locks: ADD COLUMN holds ACCESS EXCLUSIVE on market_pool_requests until commit, and Team HQ, the camp page, the lineup
-- builder and the Staff Desk read that table, so the function that takes no table lock comes first and everything after the
-- ALTER is quick catalog work (TRAP, 2026-12-17: a lock held past anon's 3 s statement timeout takes the site down).
-- lock_timeout is 2 s, so the record never queues the site's reads behind a long wait for the lock.
--
-- Rehearsal, 2026-12-17, before the apply: one transaction on the live database, rolled back by a closing raise. The body
-- below, then sql/2026-12-17-tc-request-asked-count-v585.rehearsal.sql (no exception handler anywhere). The self-check
-- below passed inside it, then the probe:
-- REHEARSAL OK: A 1053 answers of 117 rostered players' club games compared (696 of them Available), 0 read differently
-- from the site, 0 would have under v3.65; B a home game recorded the count the probe took (6 of 15; its club is left
-- out of this public record, ninth review), the 99s supplied replaced; C a repeated request inserted 0 rows; D an
-- update naming the counts kept 6 of 15; E the acceptance kept them; F the staff read returned 1 row (6 of 15) and none
-- for an unknown id; G a member fails the gate, anon cannot run the read, no API role selects the counts; the probe
-- took 367 ms
-- (so the lock the ALTER took was held well under a second; the v3.65 reading agrees with the site on every answer of the
-- season so far, so the redefinition changes no answer today, only the edge cases above.)
-- Applied 2026-12-17 at 22:19 UTC as migration v585_tc_request_asked_count; its self-check passed.
-- Grant audit after the apply (tools/sql/grant-audit.sql, with this version's two names on check 12's list of private
-- columns, its new check 15, and market_pool_request_counts on check 4b): zero rows.
-- The live bodies, read back after the apply, are this record's byte for byte: md5(prosrc) of available_for_game
-- 3843e936054ae14081b158c3dc36ed2c (1711 characters), market_pool_request_asked 3a7b3cb0887e9578a17946ff5e4102c8 (1109)
-- and market_pool_request_counts 33755f2258bc8b1648a515c35421bc33 (762). A later record that replaces one guards on these.

set local lock_timeout = '2s';   -- market_pool_requests is altered below: never queue the site's reads behind a long wait

-- 4. the one reading of "said Available for this game" (no table lock, so it comes before the ALTER)
create or replace function public.available_for_game(p_profile uuid, p_game uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  /* v5.85 (Rule S2.5): whether the player said Available for the game, read as the site reads an answer
     (src/s2/js/pages/lineups.js avGame; public.availability_unanswered): the week's row (w<N>, pre<N>, po<N>), the night
     key n1, n2, n3 by the game's Eastern day among the game days of its week and stage, voided games included, that
     night's answer for this game, and only when the night holds no per-game answers, the night's own st. A late answer
     counts (Rule 5.1). v3.65 took a yes for the game from any night and never read st. */
  select coalesce((
    select case when nullif(nullif(a.nights -> k.nk -> 'games', '{}'::jsonb), 'null'::jsonb) is not null
                then a.nights -> k.nk -> 'games' ->> p_game::text = 'yes'
                else a.nights -> k.nk ->> 'st' = 'yes' end
      from (select g.season_id,
                   case coalesce(g.stage, 'regular') when 'preseason' then 'pre' when 'playoff' then 'po' else 'w' end
                     || g.week as wk,
                   'n' || (select count(distinct (x.scheduled_at at time zone 'America/New_York')::date)
                             from public.games x
                            where x.season_id = g.season_id and x.week = g.week
                              and coalesce(x.stage, 'regular') = coalesce(g.stage, 'regular')
                              and (x.scheduled_at at time zone 'America/New_York')::date
                                  <= (g.scheduled_at at time zone 'America/New_York')::date) as nk
              from public.games g
             where g.id = p_game) k
      join public.availability a on a.season_id = k.season_id and a.profile_id = p_profile and a.week_key = k.wk), false)
$$;

-- 1. the two counts, on the request
alter table public.market_pool_requests
  add column asked_available integer,
  add column asked_eligible integer;
comment on column public.market_pool_requests.asked_available is 'v5.85 (Rule S2.5): how many of the club''s eligible rostered players had said Available for the game when the request was made (public.available_for_game), taken by trigger market_pool_requests_asked at the insert and never changed. Null on requests made before v5.85. League staff read it through public.market_pool_request_counts; no API role has a column grant.';
comment on column public.market_pool_requests.asked_eligible is 'v5.85: how many eligible rostered players the club had when the request was made (an active roster spot this season, not a camp squad, not suspended, not banned). Null on requests made before v5.85.';

-- 2. taken at the insert, kept on update
-- shortcut: a suspension is judged as the request is made, not for its game, so a date suspension that ends before the
-- game leaves that player out of both counts (the request doors read it the same way since v5.84); revisit both together
-- if the commissioner reads eligible as eligible for that game (public.suspension_running_at at the game's time).
create or replace function public.market_pool_request_asked()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
/* v5.85 (Rule S2.5; commissioner, 2026-12-17, "Approve all (a)": a pool player "may be requested only for a game in which,
   when the request is made, fewer than six (6) of the club's eligible rostered players have said they are available"):
   the count that rule turns on, taken as the request is written and kept as it was taken. The database owns the two
   columns, as public.stamp_availability owns an availability row's stamps. Nothing is refused here (Q2 a: a breach is for
   the league office under Chapter 7). */
begin
  if tg_op = 'UPDATE' then
    new.asked_available := old.asked_available;
    new.asked_eligible := old.asked_eligible;
    return new;
  end if;
  select count(*)::int, (count(*) filter (where public.available_for_game(rs.profile_id, new.game_id)))::int
    into new.asked_eligible, new.asked_available
    from public.roster_spots rs
   where rs.season_id = new.season_id and rs.team_id = new.team_id and rs.status = 'active'
     and rs.squad is distinct from 'tc'
     and not public.is_suspended(rs.profile_id) and not public.is_banned(rs.profile_id);
  return new;
end $$;
revoke all on function public.market_pool_request_asked() from public, anon, authenticated;

create trigger market_pool_requests_asked
  before insert or update of asked_available, asked_eligible on public.market_pool_requests
  for each row execute function public.market_pool_request_asked();

-- 3. the Staff Desk's read
create or replace function public.market_pool_request_counts(p_requests uuid[])
returns table(id uuid, asked_available integer, asked_eligible integer)
language plpgsql
stable
security definer
set search_path to ''
as $$
/* v5.85: the Staff Desk's read of the counts taken at each training camp request (trigger market_pool_requests_asked). They
   come from the club's availability, which only the club and the league read, so no API role has a grant on the two
   columns and this is the one door to them: league staff and the commissioners (is_staff() and is_commissioner() both
   read the ban). Anyone else is refused, never answered empty. */
begin
  if not (public.is_staff() or public.is_commissioner()) then
    raise exception 'Only league staff can read the counts taken at training camp requests.' using errcode = '42501';
  end if;
  return query
    select q.id, q.asked_available, q.asked_eligible from public.market_pool_requests q where q.id = any(p_requests);
end $$;
revoke all on function public.market_pool_request_counts(uuid[]) from public, anon, authenticated;
grant execute on function public.market_pool_request_counts(uuid[]) to authenticated;

do $chk$
declare v_def text;
begin
  /* 4. available_for_game: one, STABLE SECURITY DEFINER, no search path, the site's reading (the night key, then st), and
     still callable only by postgres and service_role (a null ACL is PUBLIC's default EXECUTE) */
  select pg_get_functiondef(p.oid) into v_def from pg_proc p
   where p.oid = to_regprocedure('public.available_for_game(uuid,uuid)') and p.prosecdef and p.provolatile = 's'
     and p.proconfig = array['search_path=""'];
  if v_def is null or position('''st''' in v_def) = 0 or position('America/New_York' in v_def) = 0 then
    raise exception 'v5.85 check: public.available_for_game is missing, not a STABLE SECURITY DEFINER function with search_path "", or does not read the night key and st';
  end if;
  if (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'available_for_game') <> 1 then
    raise exception 'v5.85 check: an overload of public.available_for_game exists';
  end if;
  if has_function_privilege('anon', 'public.available_for_game(uuid,uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.available_for_game(uuid,uuid)', 'execute')
     or exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 where p.oid = 'public.available_for_game(uuid,uuid)'::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
    raise exception 'v5.85 check: PUBLIC or an API role can execute public.available_for_game';
  end if;
  /* 1. the two counts: nullable integers, and no API role may read them */
  if (select count(*) from pg_attribute where attrelid = 'public.market_pool_requests'::regclass and not attisdropped
        and attname in ('asked_available', 'asked_eligible') and atttypid = 'integer'::regtype and not attnotnull) <> 2 then
    raise exception 'v5.85 check: market_pool_requests.asked_available and asked_eligible must be nullable integers';
  end if;
  if has_column_privilege('anon', 'public.market_pool_requests', 'asked_available', 'select')
     or has_column_privilege('authenticated', 'public.market_pool_requests', 'asked_available', 'select')
     or has_column_privilege('anon', 'public.market_pool_requests', 'asked_eligible', 'select')
     or has_column_privilege('authenticated', 'public.market_pool_requests', 'asked_eligible', 'select') then
    raise exception 'v5.85 check: an API role can read the counts taken at a request';
  end if;
  /* 2. the trigger function counts through the one reading and the roster's own tests, no API role runs it, and exactly
     one trigger fires it: before an insert or an update naming the counts, for each row */
  perform 1 from pg_proc p
   where p.oid = to_regprocedure('public.market_pool_request_asked()') and p.prosecdef and p.prorettype = 'trigger'::regtype
     and p.proconfig = array['search_path=""'] and p.prosrc ~ 'public\.available_for_game\('
     and p.prosrc ~ 'public\.is_suspended\(' and p.prosrc ~ 'public\.is_banned\(';
  if not found then raise exception 'v5.85 check: market_pool_request_asked is missing, not a SECURITY DEFINER trigger function with search_path "", or does not count through available_for_game, is_suspended and is_banned'; end if;
  if has_function_privilege('anon', 'public.market_pool_request_asked()', 'execute')
     or has_function_privilege('authenticated', 'public.market_pool_request_asked()', 'execute')
     or exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 where p.oid = 'public.market_pool_request_asked()'::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
    raise exception 'v5.85 check: PUBLIC or an API role can execute market_pool_request_asked';
  end if;
  if (select count(*) from pg_trigger t where t.tgrelid = 'public.market_pool_requests'::regclass and not t.tgisinternal
        and t.tgfoid = 'public.market_pool_request_asked()'::regprocedure) <> 1 then
    raise exception 'v5.85 check: market_pool_request_asked is not fired by exactly one trigger on public.market_pool_requests';
  end if;
  perform 1 from pg_trigger t
   where t.tgrelid = 'public.market_pool_requests'::regclass and t.tgname = 'market_pool_requests_asked' and t.tgenabled = 'O'
     and pg_get_triggerdef(t.oid) ~ 'BEFORE INSERT OR UPDATE OF asked_available, asked_eligible ON public\.market_pool_requests FOR EACH ROW EXECUTE FUNCTION (public\.)?market_pool_request_asked\(\)';
  if not found then raise exception 'v5.85 check: trigger market_pool_requests_asked is missing, disabled, or not BEFORE INSERT OR UPDATE OF the two counts FOR EACH ROW'; end if;
  /* 3. the staff read: SECURITY DEFINER with no search path, refusing all but staff and the commissioners, callable by
     authenticated and by neither PUBLIC nor anon */
  perform 1 from pg_proc p
   where p.oid = to_regprocedure('public.market_pool_request_counts(uuid[])') and p.prosecdef
     and p.proconfig = array['search_path=""']
     and p.prosrc ~ 'if not \(public\.is_staff\(\) or public\.is_commissioner\(\)\) then\s+raise exception';
  if not found then raise exception 'v5.85 check: market_pool_request_counts is missing, not SECURITY DEFINER with search_path "", or not refusing all but staff and the commissioners'; end if;
  if not has_function_privilege('authenticated', 'public.market_pool_request_counts(uuid[])', 'execute')
     or has_function_privilege('anon', 'public.market_pool_request_counts(uuid[])', 'execute')
     or exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 where p.oid = 'public.market_pool_request_counts(uuid[])'::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
    raise exception 'v5.85 check: market_pool_request_counts must be executable by authenticated and by neither PUBLIC nor anon';
  end if;
end $chk$;
