-- Numbering: written and applied as v5.56 (migration v556_inbox_delete_door_decider); a parallel change shipped as v5.56 first (the
-- weekly availability reminder), so this ships as v5.57. The body below is exactly what was applied, so its
-- comments and messages still say v5.56 and name the records by their v556 file names.
-- v5.57 (sixth review of v5.57, 2026-12-14): the member-delete door sorts action_requests.decided_by.
--
-- Commissioner, 2026-12-13: "Fix the site inbox and allow messages to be deleted from view, and the mark all as read button
-- seems to allow old messages to appear as unread after a next load or something. Can you double check the inbox functions
-- to make sure it works properly?"
--
-- Why: the fourth record (sql/2026-12-13-inbox-own-decisions-v557.sql, applied as v556_inbox_own_decisions on 2026-12-14
-- at 04:41:39 UTC) added action_requests.decided_by, a foreign key to profiles, and put it in none of office_delete_member's
-- lists. Before that door changes anything it walks every foreign key to profiles and refuses one it has no rule for
-- ("office_delete_member: action_requests.decided_by points at a member and has no rule in this door yet. Nothing was
-- deleted."), so from then on the commissioner's Delete account (v5.36, the Staff Desk) refused every deletion. None was
-- asked for meanwhile: the newest member_deletions row is 2026-12-12 17:14 UTC, and the Postgres log from 04:41 to 15:45
-- UTC holds the refusal once, at 15:42:33 UTC, from this record's own rehearsal B (it was applied at 15:44:11 UTC). The
-- fourth record's header said every door's refusals and messages were unchanged; this door's were not.
--
-- What it does: 'action_requests.decided_by' joins v_history beside 'action_requests.assigned_to', so a decision the deleted
-- member made stays on its case, naming the account's tombstone (Former member), as an assignment does. The door keeps the
-- profile row, so the foreign key's on delete set null (the fifth record) never runs from it. Nothing else in the door
-- changes, nor its grants (create or replace keeps them). The self-check finds every foreign key to profiles quoted in the
-- door's text, so the whole class is checked and not only this column; on 2026-12-14 that matched the door's own test (its
-- three lists, v_erase, v_unlink and v_history) for all 116 columns. Grant audit check 14 (tools/sql/grant-audit.sql)
-- checks the same after every migration from now on, against the three lists alone (seventh review of v5.57: a name quoted
-- elsewhere in the door, as its delete order quotes season_registration_removals.profile_id, passed a search of the whole
-- text while the door refused it): this one had no check to find it.
--
-- REHEARSAL (production, 2026-12-14, one transaction each, ended by an uncaught raise exception, so everything rolled back;
-- sql/2026-12-14-inbox-delete-door-decider-v557.rehearsal.sql). Its setup makes its own accounts: a filer, a member who
-- decided the filer's case (decided_by names them) and a commissioner, the role set as the league's own doors set it.
--   B (the live door, before this record): office_delete_member, called by the rehearsal commissioner for the decider,
--     refused: "office_delete_member: action_requests.decided_by points at a member and has no rule in this door yet.
--     Nothing was deleted." (the regression, as a commissioner meets it)
--   A (this record, then the same call): the record's checks passed, and {"door_answered": true, "account_deleted": true,
--     "filer_untouched": true, "deletion_recorded": true, "case_names_decider": true, "caller_is_commissioner": true,
--     "decision_names_tombstone": true}
--   Afterward no rehearsal account, profile or case was left, member_deletions still held its one row, the door's text was
--   unchanged (md5 7f835df3aa7f4eb01a562979b9fdb1a3) and net.http_request_queue was empty.
--
-- Applied as migration v556_inbox_delete_door_decider. tools/sql/grant-audit.sql, check 14 included, returned zero rows
-- after it (it returned action_requests.decided_by before).

do $pre$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.office_delete_member(uuid,text,text)'::regprocedure)
     is distinct from '7f835df3aa7f4eb01a562979b9fdb1a3' then
    raise exception 'v5.56 delete door: office_delete_member is not the definition this record was written against (read 2026-12-14)';
  end if;
end $pre$;

do $patch$
declare
  d text; n int;
  a1 text := $a$    'action_messages.author_id', 'action_messages.deleted_by', 'action_requests.assigned_to', 'action_requests.profile_id',
$a$;
  b1 text := $b$    'action_messages.author_id', 'action_messages.deleted_by', 'action_requests.assigned_to', 'action_requests.decided_by',
    'action_requests.profile_id',
$b$;
begin
  d := pg_get_functiondef('public.office_delete_member(uuid,text,text)'::regprocedure);
  n := (length(d) - length(replace(d, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'v5.56 delete door: the v_history anchor was found % times', n; end if;
  execute replace(d, a1, b1);
end $patch$;

do $chk$
declare
  d text; f text;
begin
  select p.prosrc into d from pg_proc p where p.oid = 'public.office_delete_member(uuid,text,text)'::regprocedure;
  if position($q$'action_requests.assigned_to', 'action_requests.decided_by',$q$ in d) = 0 then
    raise exception 'v5.56 delete door check: action_requests.decided_by is not in v_history';
  end if;
  /* the door's own test, for every foreign key to profiles from another public table: each is named in one of its lists */
  select string_agg(x.fk, ', ' order by x.fk) into f
    from (select format('%s.%s', cl.relname, a.attname) as fk
            from pg_constraint kc join pg_class cl on cl.oid = kc.conrelid
            join pg_namespace ns on ns.oid = cl.relnamespace and ns.nspname = 'public'
            join pg_attribute a on a.attrelid = kc.conrelid and a.attnum = any (kc.conkey)
           where kc.contype = 'f' and kc.confrelid = 'public.profiles'::regclass and kc.conrelid <> 'public.profiles'::regclass) x
   where position('''' || x.fk || '''' in d) = 0;
  if f is not null then raise exception 'v5.56 delete door check: % point at a member and have no rule in office_delete_member', f; end if;
  if (select p.prosecdef and p.proconfig = array['search_path=""'] from pg_proc p
       where p.oid = 'public.office_delete_member(uuid,text,text)'::regprocedure) is not true then
    raise exception 'v5.56 delete door check: office_delete_member is not a DEFINER with an empty search_path';
  end if;
  if has_function_privilege('anon', 'public.office_delete_member(uuid,text,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.office_delete_member(uuid,text,text)', 'execute')
     or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = 'public.office_delete_member(uuid,text,text)'::regprocedure and a.grantee = 0) then
    raise exception 'v5.56 delete door check: office_delete_member grants changed';
  end if;
end $chk$;
