-- Numbering: written and applied as v5.56 (migration v556_inbox_decider_set_null); a parallel change shipped as v5.56 first (the
-- weekly availability reminder), so this ships as v5.57. The body below is exactly what was applied, so its
-- comments and messages still say v5.56 and name the records by their v556 file names.
-- v5.57 (2026-12-14), fifth record: deleting the account that decided a case clears action_requests.decided_by, as its
-- foreign key says. Commissioner, 2026-12-13: "Fix the site inbox and allow messages to be deleted from view ... Can you
-- double check the inbox functions to make sure it works properly?" sql/2026-12-13-inbox-own-decisions-v557.sql (applied as
-- v556_inbox_own_decisions) added decided_by, the account that made a case's last decision, "on delete set null", and made
-- stamp_case_decided keep it through every update that makes no decision, so no client writes it. A fifth review of v5.57,
-- before the page shipped, found:
--   1. That keep also undid the foreign key's own action. Deleting a profile runs an update setting decided_by to null on
--      every case naming it, through this table's triggers, and stamp_case_decided put the old id back. On a case row
--      written before the delete's transaction the key looked unchanged to the constraint, so the delete went through and
--      decided_by went on naming a profile that no longer existed, with no error (a restore of the nightly dump then fails
--      to add the constraint back, docs/RESTORE.md); on a row written in the same transaction the delete failed (23503).
--      Nothing on the site deletes a profile (v5.36 keeps a tombstone); the dashboard's Delete user does, as would a delete
--      by hand.
--      Now the keep lets a null through when the account it would keep is gone, and nothing else: a write that clears or
--      changes decided_by while its account stands is undone as before (from a signed-in member who is not a commissioner,
--      guard_case_fields refuses it before this trigger runs).
-- What it does not change: the stamps (a new filing names no one, a decision names its caller, a reopen and any other change
-- keep the decider), every door, and the Inbox. No case named a decider when this was written, so no row is repaired; the
-- self-check below finds none naming a missing profile.
--
-- REHEARSAL (production, 2026-12-14, sql/2026-12-14-inbox-decider-set-null-v557.rehearsal.sql; each part one transaction
-- ending in an uncaught error, so nothing stayed: a read afterwards found the fourth record's definition live and no
-- rehearsal account, profile or case):
--   B (setup, then the delete with the fourth record's definition live): "insert or update on table action_requests
--     violates foreign key constraint action_requests_decided_by_fkey" (23503), uncaught. A rehearsal cannot hold a row
--     older than its own transaction, so it shows the refusal and not the silent case; that one is how Postgres checks a
--     key an update leaves unchanged (RI_FKey_fk_upd_check_required: no check unless the row was written in the same
--     transaction), which the fifth review reproduced in a stand-in, with no Postgres engine to run it on here.
--   A (setup, record, probe): all 13 checks true: decision_names_decider, second_names_decider,
--     clear_undone_while_decider_stands, other_undone, later_change_keeps_decider, profile_deleted, set_null_on_delete,
--     decision_kept, other_case_untouched, null_stays_null, new_decision_names_caller, auth_delete_clears, stamp_closed.
--
-- Applied as migration v556_inbox_decider_set_null; tools/sql/grant-audit.sql returned zero rows after it.

do $pre$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.stamp_case_decided()'::regprocedure)
     is distinct from 'e807c8a9797d9e126141ce460a55be64' then
    raise exception 'v5.56 decider set null: stamp_case_decided is not the fourth record''s definition (sql/2026-12-13-inbox-own-decisions-v556.sql)';
  end if;
  if not exists (select 1 from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
                 where c.conrelid = 'public.action_requests'::regclass and c.contype = 'f' and a.attname = 'decided_by'
                   and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'n') then
    raise exception 'v5.56 decider set null: action_requests.decided_by does not name a profile with on delete set null';
  end if;
end $pre$;

create or replace function public.stamp_case_decided()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  /* v5.01 (commissioner, 2026-12-02, ruling R8; review of v4.93, audit-thread-privacy 8): a filing's decision is stamped
     once it is made and kept through a reopen, so the messages written before it stay the record (Rule 1.3 paragraph 5) */
  /* v5.56 (fourth review of v5.56): and who made it (decided_by): the account of the call that moved the status
     (auth.uid(): the member withdrawing their own request, a staffer, a front office), none for a job. Stamped here or kept,
     like decided_at, so no client writes it. The Inbox never shows a member a decision they or the filer made as an
     answer (public._inbox_case_answer_after) */
  if tg_op = 'INSERT' then
    new.decided_at := null;
    new.last_decision := null;
    new.decided_by := null;
  elsif new.status in ('resolved', 'denied') and old.status is distinct from new.status then
    new.decided_at := now();
    new.last_decision := new.status;   /* v5.09 (ruling R4): the decision itself, kept through a reopen */
    new.decided_by := (select auth.uid());
  else
    new.decided_at := old.decided_at;
    new.last_decision := old.last_decision;
    /* v5.56 (fifth review of v5.56): kept, unless the account it names is gone. Deleting a profile sets decided_by to null
       through this trigger (the foreign key's on delete set null), and keeping the old id left the case naming a profile
       that no longer existed, with no error; a null is let through only then. It runs as its owner, so no profile is hidden
       from it */
    new.decided_by := case when new.decided_by is null and not exists (select 1 from public.profiles p where p.id = old.decided_by)
                           then null else old.decided_by end;
  end if;
  return new;
end $function$;

revoke all on function public.stamp_case_decided() from public, anon, authenticated;

-- self-checks: the definition with its trigger, closed to every client, and no case naming a missing profile
do $chk$
declare
  v_st regprocedure := 'public.stamp_case_decided()'::regprocedure;
begin
  if not exists (select 1 from pg_proc p where p.oid = v_st and p.prosecdef and p.proconfig = array['search_path=""']
                 and p.prosrc like '%new.decided_by := null;%new.decided_by := (select auth.uid());%new.decided_by := case when new.decided_by is null and not exists (select 1 from public.profiles p where p.id = old.decided_by)%then null else old.decided_by end;%'
                 and p.prosrc like '%ruling R8%' and p.prosrc like '%v5.09 (ruling R4)%') then
    raise exception 'v5.56 decider set null check: stamp_case_decided is not this record''s definition';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgfoid = v_st and t.tgname = 'trg_stamp_case_decided' and t.tgenabled <> 'D'
                 and t.tgrelid = 'public.action_requests'::regclass) then
    raise exception 'v5.56 decider set null check: the trigger that stamps a decision is missing or disabled';
  end if;
  if has_function_privilege('anon', v_st, 'execute') or has_function_privilege('authenticated', v_st, 'execute') then
    raise exception 'v5.56 decider set null check: stamp_case_decided is open to a client';
  end if;
  if exists (select 1 from public.action_requests r where r.decided_by is not null
             and not exists (select 1 from public.profiles p where p.id = r.decided_by)) then
    raise exception 'v5.56 decider set null check: a case names a decider whose profile is gone';
  end if;
end $chk$;
