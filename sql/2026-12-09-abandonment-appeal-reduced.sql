-- Data fix (2026-12-09): carry out the commissioner's appeal decision on the Club abandonment suspension issued
-- 2026-12-06 (suspension b0ebc961-53e4-4ba6-a9cb-2e695c4eca7c, an Owner who left the Chicago Blackhawks before the
-- Season 2 draft; Rule 1.5, Rule 7.2 paragraph 8).
--
-- The appeal (action_requests cb4c2a91-fd80-4f8d-b346-78fac5b6542b, route commissioner) was resolved on the site at
-- 2026-12-10 00:55 UTC with the decision "Suspension length reduced to one(1) season, ending after Season 2, and a full
-- management ban." The decision reached the member as a site notice, but resolving an appeal changes no suspension, so
-- the suspension still ran through Season 3. Commissioner, 2026-12-09: "Reduce the [member's] suspension to 1 season in
-- length (end of season 2)."
--
-- What changes: until_season 3 -> 2 (suspension_running_at keeps a seasons suspension running until the season numbered
-- until_season is complete, so it now ends when Season 2 is completed), one line appended to the grounds in the house
-- form extensions use, and an admin_audit row. Nothing else: the member was removed from the roster and seats when the
-- suspension was issued (Rule 7.2 paragraph 2), and a reduction restores none of that.
--
-- Quiet by design: the member was already told by the appeal decision. No trigger on suspensions fires on until_season
-- or reason (the notice, league-moves and removal triggers watch INSERT, status, mode, venue and scope), and the
-- self-checks below prove no notification was written and nothing joined the pg_net queue.
--
-- Rule 7.2 paragraph 8 sets at least two (2) full seasons for an Owner who abandons a club before the draft, decided by
-- vote, and Rule 7.6 paragraph 2 decides an appeal of a voted sanction by a new vote. This reduction is the
-- commissioner's ruling on the appeal; the rule text is unchanged.
--
-- Not done here: the "full management ban" half of the decision. The league has no mechanism that bars a member from
-- front-office seats or owner applications; it stays recorded in the appeal's decision text.

do $fix$
declare
  v_id     constant uuid := 'b0ebc961-53e4-4ba6-a9cb-2e695c4eca7c';
  v_appeal constant uuid := 'cb4c2a91-fd80-4f8d-b346-78fac5b6542b';
  v_comm   constant uuid := 'fa5f47dc-5380-4965-9258-82ed954b6fa7';   -- the commissioner who decided the appeal
  v_line   constant text := E'\nReduced on appeal (Rule 7.6) by the commissioner on December 9, 2026 to one (1) full season, Season 2: the suspension ends when Season 2 is completed.';
  s public.suspensions;
  v_xid text := (pg_current_xact_id()::text::bigint % 4294967296)::text;
  v_q0 bigint := coalesce((select max(id) from net.http_request_queue), 0);
  v_len text;
begin
  select * into s from public.suspensions where id = v_id for update;
  if s.id is null then raise exception 'FIX: suspension % not found', v_id; end if;
  if s.status <> 'active' or s.mode <> 'seasons' or s.until_season is distinct from 3 or s.scope <> 'play' then
    raise exception 'FIX: suspension is not the one expected (status %, mode %, until_season %, scope %)', s.status, s.mode, s.until_season, s.scope;
  end if;
  if position('Reduced on appeal' in s.reason) > 0 then raise exception 'FIX: already reduced'; end if;
  if not exists (select 1 from public.action_requests a where a.id = v_appeal and a.suspension_id = v_id
                  and a.profile_id = s.profile_id and a.type = 'appeal' and a.status = 'resolved'
                  and a.response like 'Suspension length reduced to one(1) season, ending after Season 2%') then
    raise exception 'FIX: the appeal decision is not on record as expected';
  end if;

  update public.suspensions set until_season = 2, reason = reason || v_line where id = v_id;
  insert into public.admin_audit (actor, action, target_type, target_id, detail)
  values (v_comm, 'suspension_reduced', 'suspension', v_id::text,
          jsonb_build_object('profile', s.profile_id, 'until_season_from', 3, 'until_season_to', 2, 'appeal', v_appeal));

  -- self-checks
  select * into s from public.suspensions where id = v_id;
  if s.until_season <> 2 or s.status <> 'active' or s.mode <> 'seasons' or right(s.reason, length(v_line)) <> v_line then
    raise exception 'FIX: the row does not say what was meant';
  end if;
  if not public.suspension_running_at(s, now()) or not public.is_suspended(s.profile_id) then
    raise exception 'FIX: the suspension stopped running; Season 2 has not been played';
  end if;
  v_len := public._league_moves_len(s);
  if v_len <> 'for all of Season 2' then raise exception 'FIX: the length now reads "%"', v_len; end if;
  if exists (select 1 from public.notifications where xmin::text = v_xid) then
    raise exception 'FIX: a notification was written; this was meant to be quiet';
  end if;
  if exists (select 1 from net.http_request_queue where id > v_q0) then
    raise exception 'FIX: something joined the pg_net queue; this was meant to be quiet';
  end if;
end $fix$;

-- Rehearsal (2026-12-09): one transaction on the live database, rolled back by a closing raise. Every FIX self-check
-- above passed (the suspension and the appeal decision were the ones expected, the row kept until_season 2 and the new
-- line, it still runs, its length reads "for all of Season 2", no notification written, nothing queued for pg_net).
-- Result: REHEARSAL OK: until_season 2, running t, length "for all of Season 2", audit rows 1, ends with "n, Season 2:
-- the suspension ends when Season 2 is completed." Afterwards the live row still read until_season 3: nothing stuck.
-- Applied 2026-12-10 00:59 UTC in one transaction with its schema_migrations row (data_abandonment_appeal_reduced):
-- until_season 2, status active, one suspension_reduced audit row; suspension_record shows until_season 2; no new
-- notification or league-moves post. tools/sql/grant-audit.sql returned zero rows.
