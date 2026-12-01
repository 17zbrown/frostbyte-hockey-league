-- Data fix (2026-12-01): one catch-up notice, on the site only, to the member serving the Discord-conduct suspension
-- 1f5424fc-8dc1-425d-8aa2-268d596201b8 (its venue was corrected to 'discord' in v4.74, after it was issued, so its notice
-- of Nov 26 said nothing about the Discord timeout or the bar on sign-ups and applications).
--
-- Commissioner, 2026-12-01: "everything else can go with your recommendations" (ruling 6 of the v4.74 review: one short
-- catch-up notice, its exact text approved first). The text was drafted in the v4.77 report. Asked "Send the notice as
-- drafted, or change the text first?", the commissioner answered: "do not send DMs about suspensions. It should be a
-- notification via the site." So the approved text goes out as a site notification and nothing else: no discord_dms row.
-- create_notification only inserts a notifications row (no trigger on notifications), and the bot relays discord_dms only.
--
-- The block refuses to run twice (a second notice with this title to this member), checks that exactly one notification
-- was written and that no DM was queued, and leaves an admin_audit row.
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): one
-- notification, no DM, audit row 1". NOT YET SENT: the real run was stopped by the session's permission check, because the
-- commissioner's approval reached this session through another session; it waits for the commissioner's go-ahead here.

do $notice$
declare
  v_sid constant uuid := '1f5424fc-8dc1-425d-8aa2-268d596201b8';
  v_title constant text := 'About your suspension';
  v_body constant text := 'Your suspension is recorded as one for conduct in the league Discord (Rule 7.7). While it runs you are also in a timeout in the league Discord, renewed until it is served or lifted, and you may not sign up for a season or apply for any position. Nothing else about your suspension changes.';
  v_pid uuid; v_dms int;
begin
  select s.profile_id into v_pid from public.suspensions s
   where s.id = v_sid and s.status = 'active' and s.venue = 'discord' and public.discord_conduct_running(s, now());
  if v_pid is null then raise exception 'catch-up notice: the suspension is not running as Discord conduct'; end if;
  if exists (select 1 from public.notifications where profile_id = v_pid and title = v_title) then
    raise exception 'catch-up notice: already sent';
  end if;
  select count(*) into v_dms from public.discord_dms;
  perform public.create_notification(v_pid, 'flag', v_title, v_body, 'rulebook', null);
  if (select count(*) from public.notifications where profile_id = v_pid and title = v_title and body = v_body) <> 1 then
    raise exception 'catch-up notice: the notification was not written exactly once';
  end if;
  if (select count(*) from public.discord_dms) <> v_dms then raise exception 'catch-up notice: a DM was queued'; end if;
  perform public.log_admin_action('catch_up_notice_sent', 'suspension', v_sid::text, jsonb_build_object(
    'profile', v_pid, 'channel', 'site notification only', 'title', v_title, 'body', v_body,
    'ruling', 'commissioner, 2026-12-01: do not send DMs about suspensions. It should be a notification via the site.'));
end
$notice$;

-- SENT 2026-12-01 22:24:37 UTC from the main session, where the commissioner gave the go-ahead quoted above (the block run
-- exactly as written): one site notification to the member, no DM (discord_dms unchanged), admin_audit row
-- catch_up_notice_sent. A second run raises 'catch-up notice: already sent'.
