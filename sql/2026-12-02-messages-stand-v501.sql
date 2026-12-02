-- v5.01 (2026-12-02): ruling R8's database half: once a filing is first decided, its messages stay the record.
--
-- Commissioner, 2026-12-02, asked whether to send every fix from the review of v4.91 to v4.93 with a recommendation on each
-- call: "Yes, send all". R8 ports the v4.56 message edit and delete doors to the Season 2 site (site only), and with it
-- audit-thread-privacy 8: Rule 1.3 paragraph 5 says a message on a filing may be changed only until the filing is
-- decided, and "from then on the message stands as the record". A filer's reply flips a resolved or denied filing back to
-- reviewing (notify_action_message), and edit_message and delete_message read only the current status, so every author
-- could again edit or delete what they wrote before the decision.
--
--   action_requests.decided_at: when the filing was last decided (resolved or denied), stamped by the new BEFORE UPDATE
--   trigger trg_stamp_case_decided and never cleared by a reopen. It sorts after ab_guard_case_fields, so a member or a
--   seat cannot set it (that guard compares the row before the stamp); a filing is born undecided.
--   edit_message and delete_message: an author changes a message on a filing only while it is open AND the message was
--   written after its last decision. Staff and commissioners keep deleting under v4.56's rules.
--   Backfill: the 20 filings on file are all decided; each takes its updated_at (the decision is its last change).
-- Nothing here posts or DMs anyone at apply time.
--
-- Applied as migration v501_messages_stand (2026-12-02); its self-checks passed and tools/sql/grant-audit.sql returned zero
-- rows. Then a rolled-back probe as a member, a staff member and anon read decided_at, edited_at and s2_league without
-- error (the v5.00b lesson: probe as the role the site reads as).
-- Rehearsal: sql/2026-12-02-messages-stand-v501.rehearsal.sql.
-- REHEARSAL (2026-12-02, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back):
-- R0 before: the filing reopened true, the filer edited a message from before the decision true; R1 record ran; R2
-- decided_at stamped true, the filing reopened true and kept decided_at true, the filer editing a message from before the
-- decision refused LOCKED, deleting it refused LOCKED, editing the reply after it true, a plain update leaves decided_at
-- set true, the commissioner deleting the old message true; decided filings without decided_at 0". A run of R0 alone
-- came first and found the same, and the whole run was made once before the version number moved (v4.99 to v5.01) with
-- the same result; this is the run of the text below. The doors were called as the member and the commissioner
-- (authenticated), as the site calls them.

alter table public.action_requests add column if not exists decided_at timestamptz;
comment on column public.action_requests.decided_at is
  'v5.01 (R8): when the filing was last decided; a reopen by reply does not clear it, so messages written before it stand as the record (Rule 1.3)';

-- the backfill runs before the trigger exists: the trigger keeps decided_at as it was on any update that decides nothing
update public.action_requests set decided_at = updated_at
 where status in ('resolved', 'denied') and decided_at is null;

create or replace function public.stamp_case_decided()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $$
begin
  /* v5.01 (commissioner, 2026-12-02, ruling R8; review of v4.93, audit-thread-privacy 8): a filing's decision is stamped
     once it is made and kept through a reopen, so the messages written before it stay the record (Rule 1.3 paragraph 5) */
  if tg_op = 'INSERT' then
    new.decided_at := null;
  elsif new.status in ('resolved', 'denied') and old.status is distinct from new.status then
    new.decided_at := now();
  else
    new.decided_at := old.decided_at;
  end if;
  return new;
end $$;
revoke all on function public.stamp_case_decided() from public, anon, authenticated;
drop trigger if exists trg_stamp_case_decided on public.action_requests;
create trigger trg_stamp_case_decided before insert or update on public.action_requests
  for each row execute function public.stamp_case_decided();

do $patch$
declare
  v_fn text[] := array['public.edit_message(text,uuid,text)', 'public.delete_message(text,uuid)'];
  v_old text[] := array[
    $o$           r.status not in ('resolved', 'denied'), public.can_see_request(m.request_id)$o$,
    $o$    select m.author_id, m.body, m.deleted_at, m.created_at, r.status not in ('resolved', 'denied'),$o$];
  v_new text[] := array[
    $n$           /* v5.01 (ruling R8): open, and written after the filing's last decision (a reopen does not unlock it) */
           r.status not in ('resolved', 'denied') and (r.decided_at is null or m.created_at > r.decided_at), public.can_see_request(m.request_id)$n$,
    $n$    select m.author_id, m.body, m.deleted_at, m.created_at,
           r.status not in ('resolved', 'denied') and (r.decided_at is null or m.created_at > r.decided_at),   /* v5.01 (R8) */$n$];
  v_def text; v_out text; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_fn, 1) <> array_length(v_new, 1) then
    raise exception 'v5.01: % functions, % anchors, % replacements', array_length(v_fn, 1), array_length(v_old, 1), array_length(v_new, 1);
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v5.01: anchor % in % matched % times', i, v_fn[i], n; end if;
    execute replace(v_def, v_old[i], v_new[i]);
    v_out := pg_get_functiondef(v_fn[i]::regprocedure);
    if replace(v_out, v_new[i], v_old[i]) <> v_def then raise exception 'v5.01: % changed by more than patch %', v_fn[i], i; end if;
  end loop;
end $patch$;

do $check$
begin
  if (select count(*) from pg_proc p where p.proname in ('edit_message', 'delete_message')
        and position('(r.decided_at is null or m.created_at > r.decided_at)' in pg_get_functiondef(p.oid)) > 0) <> 2 then
    raise exception 'v5.01 check: edit_message and delete_message';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_stamp_case_decided' and tgrelid = 'public.action_requests'::regclass)
     or 'trg_stamp_case_decided' < 'ab_guard_case_fields' then
    raise exception 'v5.01 check: the stamp trigger';
  end if;
  if has_function_privilege('authenticated', 'public.stamp_case_decided()', 'execute') then raise exception 'v5.01 check: the stamp is executable'; end if;
  if exists (select 1 from public.action_requests where status in ('resolved', 'denied') and decided_at is null) then
    raise exception 'v5.01 check: a decided filing has no decided_at';
  end if;
end $check$;
