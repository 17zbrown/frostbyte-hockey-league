-- v4.84 (2026-12-01): no Discord DM about a suspension; the member is told on the league's website only.
--
-- Commissioner, 2026-12-01, asked whether to send a catch-up notice as a site notice and a DM: "do not send DMs about
-- suspensions. It should be a notification via the site."
--
-- A read-only sweep of production and origin/main (21 agents, 2026-12-01) found ONE live DM about suspensions:
-- notify_suspension() (trigger on_suspension_notify, AFTER INSERT on suspensions), reached by every issuing path
-- (suspend_player, discipline_from_case, decide_suspension_request, enforce_unsigned_contracts, the dormant abandonment
-- rule). Warnings, extensions, lifts, served suspensions, bans and unbans already sent none. One more way out: an appeal
-- filed by a hand-made API call with route 'manager' and any team_id DMed that club's Owner, GM and AGM ("filed a ... appeal",
-- notify_action_request's manager branch), because the ar_insert policy checks only profile_id.
--
-- What changes:
--   1. notify_suspension: the discord_dms block is removed. The site notice and the #staff-casework post stay. The DM
--      carried the one thing the notice lacked, the way to appeal: the notice now opens the member's cases (link view
--      'actions': #/you?tab=inbox&show=cases for a member, S2.notifRoute) and says to use File a case there.
--   2. link_appeal (BEFORE INSERT, runs for every appeal): an appeal's route is 'commissioner', as guard_forfeit_appeal and
--      guard_stats_correction already set theirs and as the site files it (src/s2/js/flows.js). The trade-request DM to a
--      club's front office (Rule 2.3) is untouched. Complaints and position changes can still be hand-routed to a club (a
--      misroute that sends no DM about a suspension; flagged, not changed here).
--   3. flip_season_status (cron season-status-flip, every 10 minutes) marked season-long suspensions served without a word,
--      racing mark_served_suspensions (every 5 minutes), which tells the member ("Your suspension is over") and the club:
--      whichever ran first won, so a season-long suspension could end untold, against Rule 7.2. It now calls
--      mark_served_suspensions, the one door that serves a suspension.
--   4. lift_suspension told a member whose formal warning was withdrawn "Your suspension has been lifted ... You may be
--      dressed again". A withdrawn warning now says so.
-- Not here (the commissioner's scope): ban and unban notices, a notice from correct_suspension_venue, and the dormant Rule 7.8
-- DMs (_abandonment_send_checkin, notify_action_request's abandonment branch), which CLAUDE.md says not to touch. Channel
-- posts (a club room's removal line, #staff-casework) are not DMs and stay. No bot, job or Edge change: bot/dms.mjs has no
-- per-kind logic and the timeout pass reads discord_timeout_board.
-- Applied as migration v484_suspension_notices_site_only (2026-12-01); its self-checks passed and tools/sql/grant-audit.sql
-- returned zero rows.
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): R0
-- before: suspension DMs 1; appeal DMs to the Owner 1; R1 record ran; R2 one notice (actions, File a case) and no DM; the
-- hand-routed appeal stored as commissioner, no DM to the Owner; trade request DMed the Owner 1; a withdrawn warning says
-- so". Afterwards production still had the DM block in notify_suspension, no rehearsal case or suspension, and no seated
-- Owner: nothing stuck.

do $patch$
declare
  v_fn text[] := array['public.notify_suspension()', 'public.notify_suspension()', 'public.notify_suspension()',
                       'public.link_appeal()', 'public.flip_season_status()', 'public.lift_suspension(uuid)'];
  v_old text[] := array[
    $o$  begin
    insert into public.discord_dms (profile_id, discord_id, kind, content)
      select p.id, p.discord_id, 'suspension',
        left(':no_entry: **You have been suspended '||v_len||'.** Reason: '||
             coalesce(nullif(btrim(new.reason),''),'not stated')||'. '||v_takes||
             ' To appeal you have 48 hours and must state your grounds (Rule 7.6): https://chelgamingleague.com/#/hub/actions', 1900)
        from public.profiles p where p.id = new.profile_id and coalesce(p.discord_id,'') <> ''
          and new.grounds is distinct from 'departure';   /* v4.30: a member who left the server cannot receive a DM */
  exception when others then
    raise warning 'suspension DM failed for %: %', new.profile_id, sqlerrm;
  end;
$o$,
    $o$  perform public.create_notification(new.profile_id, 'flag', 'You have been suspended', v_body, 'rulebook', null);$o$,
    $o$' If you want to appeal, you have 48 hours from now and must state your grounds (Rule 7.6).'$o$,
    $o$  if new.type <> 'appeal' then return new; end if;$o$,
    $o$  update public.suspensions su set status='served', served_at=now()
    where su.status='active' and su.mode='seasons' and su.until_season is not null
      and exists (select 1 from public.seasons s
                  where s.status='complete' and s.number >= su.until_season);$o$,
    $o$  perform public.create_notification(s.profile_id, 'flag', 'Your suspension has been lifted',
    case when s.grounds = 'departure'$o$];
  v_new text[] := array[
    $n$  /* v4.84 (commissioner, 2026-12-01: "do not send DMs about suspensions. It should be a notification via the site."):
     the Discord DM that stood here is gone; the site notice above is the member's notice (Rule 7.2) */
$n$,
    $n$  /* v4.84: the notice opens the member's cases, where an appeal is filed (the removed DM carried the way to appeal) */
  perform public.create_notification(new.profile_id, 'flag', 'You have been suspended', v_body, 'actions', null);$n$,
    $n$' If you want to appeal, you have 48 hours from now and must state your grounds: use File a case in your inbox on the league''s website (Rule 7.6).'$n$,
    $n$  if new.type <> 'appeal' then return new; end if;
  /* v4.84: an appeal goes to the league office, as the site files it; a hand-made route 'manager' with any club DMed that
     club's front office about a suspension (notify_action_request's manager branch) */
  new.route := 'commissioner';$n$,
    $n$  /* v4.84: a season-long suspension is served by mark_served_suspensions, the one door that also tells the member and
     the club (Rule 7.2); this flip marked them served silently and raced it */
  perform public.mark_served_suspensions();$n$,
    $n$  perform public.create_notification(s.profile_id, 'flag',
    case when s.mode = 'warning' then 'Your warning has been withdrawn' else 'Your suspension has been lifted' end,
    case when s.mode = 'warning'   /* v4.84: a withdrawn warning is not a lifted suspension */
         then 'The league office withdrew the formal warning on your record (Chapter 7).'
         when s.grounds = 'departure'$n$];
  v_def text; v_out text; i int; n int;
begin
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v4.84: anchor % in % matched % times', i, v_fn[i], n; end if;
    execute replace(v_def, v_old[i], v_new[i]);
    v_out := pg_get_functiondef(v_fn[i]::regprocedure);
    if replace(v_out, v_new[i], v_old[i]) <> v_def then raise exception 'v4.84: % changed by more than patch %', v_fn[i], i; end if;
  end loop;
end
$patch$;

do $check$
declare ns text := pg_get_functiondef('public.notify_suspension()'::regprocedure);
begin
  if position('discord_dms' in ns) > 0 then raise exception 'v4.84 check: notify_suspension still writes discord_dms'; end if;
  if position('''You have been suspended'', v_body, ''actions''' in ns) = 0 or position('notify_staff_ch(''casework''' in ns) = 0 then
    raise exception 'v4.84 check: the site notice or the staff post is gone';
  end if;
  if position('new.route := ''commissioner'';' in pg_get_functiondef('public.link_appeal()'::regprocedure)) = 0 then
    raise exception 'v4.84 check: link_appeal does not set the route';
  end if;
  if position('perform public.mark_served_suspensions();' in pg_get_functiondef('public.flip_season_status()'::regprocedure)) = 0
     or position('update public.suspensions' in pg_get_functiondef('public.flip_season_status()'::regprocedure)) > 0 then
    raise exception 'v4.84 check: flip_season_status still serves suspensions itself';
  end if;
  if position('Your warning has been withdrawn' in pg_get_functiondef('public.lift_suspension(uuid)'::regprocedure)) = 0 then
    raise exception 'v4.84 check: lift_suspension has no warning wording';
  end if;
end
$check$;
