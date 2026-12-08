-- Data fix (2026-12-08): the Season 2 owner applications of the members the commissioner seated as club Owners by hand
-- on Saturday, Dec 5 are marked approved, quietly, so they leave the pending queue.
-- Commissioner, 2026-12-08: "Can you remove all the owner applications of the members that we manually accepted on
-- Saturday and mark them as approved quietly?"
--
-- Which rows: every PENDING owner application of the current season whose applicant is, today, the Owner of a Season 2
-- club (season_club_ids). That is exactly five (asserted): the Boston, Chicago, Colorado, Florida and New York Islanders
-- Owners, all seated by hand on Saturday (the Chicago Owner was seated to Columbus that night and moved quietly in v5.17).
-- Each is decided and awarded by the commissioner, with awarded_club set to the club they own, which is also their first
-- pick (asserted). Left alone on purpose: the Ottawa Owner, who filed no application (Ottawa stays "not yet confirmed" in
-- owner_decision_watch); the applicant whose application was withdrawn; members who are a club's GM but applied to own
-- one; and the other pending applicants. Nothing else changes: no seat moves, no roster or club rows.
--
-- Quiet: decide_owner_application is not used, because it seats the applicant (they are already seated) and sends the
-- "Owner application approved" notice. This sets the same switches the office doors set, for this transaction only:
--   app.app_decide   = on   guard_app_decision keeps the status and decided_* columns (it reverts them otherwise),
--                           and guard_owner_app_deadline and guard_owner_app_one_edit stand aside
--   app.app_award    = on   guard_app_decision keeps the awarded_* columns
--   app.owner_notice = rpc  notify_owner_app_status sends nothing
-- The gateway bot listens to INSERTs on owner_applications only (bot/chel-bot.mjs DESK_TABLES), so an update posts
-- nothing to Discord. The self-checks raise when this transaction wrote a notification or a staff notice, or when
-- anything joined the pg_net queue.

do $fix$
declare
  v_comm uuid := 'fa5f47dc-5380-4965-9258-82ed954b6fa7';   -- the commissioner who seated them
  v_xid  text := (pg_current_xact_id()::text::bigint % 4294967296)::text;
  v_q0   bigint;
  v_n    int;
  v_bad  int;
begin
  if not exists (select 1 from public.profiles where id = v_comm and role = 'commissioner') then
    raise exception 'FIX: the deciding profile is not a commissioner';
  end if;
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;

  create temp table _fix_targets on commit drop as
    select a.id, concat_ws(' ', nullif(btrim(t.city), ''), t.name) as club, a.preferred_club
      from public.owner_applications a
      join public.teams t on t.owner_profile_id = a.profile_id
                         and t.id in (select public.season_club_ids(a.season_id))
     where a.season_id = public.current_season_id()
       and a.status = 'pending';
  select count(*) into v_n from _fix_targets;
  if v_n <> 5 then raise exception 'FIX: expected 5 pending applications of seated Owners, found %', v_n; end if;
  select count(*) into v_bad from _fix_targets where lower(btrim(preferred_club)) is distinct from lower(club);
  if v_bad <> 0 then raise exception 'FIX: % target(s) own a club that is not their first pick', v_bad; end if;

  perform set_config('app.app_decide', 'on', true);
  perform set_config('app.app_award', 'on', true);
  perform set_config('app.owner_notice', 'rpc', true);
  update public.owner_applications a
     set status = 'approved', decided_by = v_comm, decided_at = now(),
         awarded_club = f.club, awarded_by = v_comm, awarded_at = now(), updated_at = now()
    from _fix_targets f
   where a.id = f.id and a.status = 'pending';
  get diagnostics v_n = row_count;
  perform set_config('app.owner_notice', '', true);
  perform set_config('app.app_award', '', true);
  perform set_config('app.app_decide', 'off', true);
  if v_n <> 5 then raise exception 'FIX: updated % rows, expected 5', v_n; end if;

  -- self-checks: the rows say what we meant, and nobody was told
  select count(*) into v_bad from public.owner_applications a join _fix_targets f on f.id = a.id
   where a.status <> 'approved' or a.decided_by is distinct from v_comm or a.decided_at is null
      or a.awarded_club is distinct from f.club or a.awarded_by is distinct from v_comm or a.awarded_at is null
      or public._owner_app_held_club(a.id) is not null;
  if v_bad <> 0 then raise exception 'FIX: % row(s) did not keep the decision (a guard reverted it)', v_bad; end if;
  if exists (select 1 from public.notifications where xmin::text = v_xid) then
    raise exception 'FIX: a notification was written; this was meant to be quiet';
  end if;
  if exists (select 1 from net.http_request_queue where id > v_q0) then
    raise exception 'FIX: something joined the pg_net queue; this was meant to be quiet';
  end if;
end $fix$;

-- Rehearsal (2026-12-08): one transaction on the live database, rolled back by a closing raise. Every FIX self-check
-- above passed (five targets, each one's first pick is the club they own, the decision kept, no notification written,
-- nothing queued for pg_net); the probe found no discord_dms row written and six owner applications still pending.
-- Result: REHEARSAL OK: approved [Boston Bruins, Chicago Blackhawks, Colorado Avalanche, Florida Panthers, New York
-- Islanders], dms written 0, still pending 6. Afterwards the season still showed eleven pending: nothing stuck.
-- Applied 2026-12-08 22:37 UTC in one transaction with its schema_migrations row (data_owner_apps_approved_quietly):
-- five approved, six pending, zero "Owner application" notifications. tools/sql/grant-audit.sql returned zero rows.
