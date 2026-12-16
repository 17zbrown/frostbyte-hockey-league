-- Numbering: written and applied as v5.55 (migration v555_inbox_hide_bounds); a parallel change shipped as v5.55 first (the
-- Discord automation's run report) and another as v5.56 (the weekly availability reminder), so this ships as
-- v5.57. The body below is exactly what was applied, so its comments and messages still say v5.55 and name
-- the records by their v555 file names.
-- v5.57 (2026-12-13), second record: where a removal from the Inbox stops, and what its Undo puts back. Commissioner,
-- 2026-12-13: "Fix the site inbox and allow messages to be deleted from view ... Can you double check the inbox functions to
-- make sure it works properly?" sql/2026-12-13-inbox-read-hide-v557.sql (applied as v555_inbox_read_hide) made the doors;
-- a second review of v5.57 found two ways a removal left the wrong thing in view, both in public.inbox_hide:
--   1. A removal from a tab that had not heard the member's own newest part of the item brought it straight back. No tab
--      hears the member's own messages (the page listens for messages sent TO the member), so after a reply from their
--      phone, Remove on their computer sent the older part as the bound, and the reply, newer than it, brought the
--      conversation back as "You: ..." on every device within a second. The same for a case they had answered from another
--      device. v5.57's greatest() kept the later of two stored bounds only; a first removal (or one after an Undo) had none.
--      Now a removal never stops short of the member's own newest part of the item (their newest message in the
--      conversation, their newest reply on the case), which is never news to them; the read the removal makes goes as far.
--   2. Undo cleared the bound, so a conversation removed a second time (after a newer message brought it back) showed, after
--      Undo, every message the first removal had cut, on every device, with no way back to the shorter view. Now the page
--      sends back the bound its removal replaced (p_through with p_hide false; none clears it) and the Undo puts it back.
--      An Undo never moves the bound later than it stands (least), so it can only put back, never remove more.
-- An alert's removal and Undo are unchanged. The refusals, the read an Undo leaves (read), the grants and the empty
-- search_path are as before (create or replace keeps the grants; they are stated again below). The page's half is
-- js/inbox.js (applyLocal's was, rpcArgs). Rule 1.3 already says a removed item returns when something newer arrives.
--
-- Undo (a draft, not applied): run the inbox_hide definition in sql/2026-12-13-inbox-read-hide-v557.sql again.
--
-- REHEARSAL (2026-12-13, on production: two transactions, each this record and then one part, each ended by an uncaught
-- error, so both rolled back; read after: inbox_hide's text as it was (the first record's), 29 marks, none hidden, no alert
-- hidden). sql/2026-12-13-inbox-hide-bounds-v557.rehearsal.sql carries the record byte for byte. The self-checks passed both
-- times.
--   part A, as the API sees it (every probe picked by query):
--     Mark all read, run first: the member holding the newest unread message: 1 expected, 1 read, 0 left unread. An
--     answered case whose mark was set a day before its newest answer (so unread): can_see_request true, the mark a day back
--     (true), Mark all read: 1 case, 0 skipped, the mark now at the answer (true).
--     Undo: the conversation of the newest message, removed to that message (bound there: true), removed again a minute later
--     (true), Undo naming the first bound: back at the first (true); an Undo naming a later bound left it at the first
--     (true); an Undo naming none cleared it (true); 0 of its messages left unread (an Undo leaves them read).
--     The own floor: the conversation whose newest part is the member's own (their message newer than the other's newest:
--     true; 0 of the other's unread before), removed to the other's newest: the bound is the member's own message (true), 0
--     left unread. A case whose newest reply is its filer's own (after its filing: true; can_see_request true), removed to
--     its filing time: the bound is the filer's reply (true), the case read to it (true); removed again a second later: the
--     later bound kept (true).
--     An alert, unchanged: removed 1, hidden and read (true); put back 1, shown and still read (true).
--   part B, a signed-out visitor removes an item: refused, 42501 permission denied for function inbox_hide.

create or replace function public.inbox_hide(p_kind text, p_ref uuid, p_hide boolean, p_through timestamp with time zone default null)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v5.55: removes one Inbox item from its owner's view (p_hide true), or puts it back (false: the page's Undo). Removing an
   item marks what it holds read, so a removed item never lights the bell; putting it back leaves it read. A conversation or
   a case is removed up to p_through, the newest item the page showed: anything newer brings it back. Answers 1, or raises.
   Second record of v5.55 (second review): a removal never stops short of the member's own newest part of the item, which is
   never news to them (a tab that had not heard the member's own reply from another device removed up to an older part, and
   the reply brought the item straight back); and an Undo puts back the bound its removal replaced (p_through, sent back by
   the page; none clears it), never a later one. It always cleared it, so a conversation removed a second time showed, after
   Undo, the messages the first removal had cut */
declare
  v_me uuid := (select auth.uid());
  v_through timestamptz := p_through;
  v_own timestamptz;
  n integer := 0;
begin
  if v_me is null then raise exception 'Sign in with Discord first.' using errcode = '42501'; end if;
  if p_ref is null or p_hide is null then raise exception 'No Inbox item was named.' using errcode = '22023'; end if;
  if p_kind = 'alert' then
    update public.notifications x set hidden_at = case when p_hide then now() end, read = (x.read or p_hide)
     where x.id = p_ref and x.profile_id = v_me;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'That alert is not in your Inbox.' using errcode = 'P0002'; end if;
  elsif p_kind in ('dm', 'case') then
    if p_hide and p_through is null then raise exception 'An item is removed up to the newest part of it you saw, and none was named.' using errcode = '22023'; end if;
    if p_kind = 'case' and not public.can_see_request(p_ref) then raise exception 'That case is not in your Inbox.' using errcode = 'P0002'; end if;
    if p_kind = 'dm' and not exists (select 1 from public.direct_messages m
        where (m.sender_id = v_me and m.recipient_id = p_ref) or (m.sender_id = p_ref and m.recipient_id = v_me)) then
      raise exception 'That conversation is not in your Inbox.' using errcode = 'P0002';
    end if;
    if p_hide then
      /* the member's own newest part: their newest message in the conversation, or their newest reply on the case that the
         page shows (a staff-only note never is) */
      if p_kind = 'dm' then
        select max(m.created_at) into v_own from public.direct_messages m
         where m.sender_id = v_me and m.recipient_id = p_ref and m.deleted_at is null;
      else
        select max(m.created_at) into v_own from public.action_messages m
         where m.request_id = p_ref and m.author_id = v_me and not coalesce(m.internal, false) and m.deleted_at is null;
      end if;
      v_through := greatest(p_through, v_own);   /* greatest() passes over a null: no own part leaves p_through */
    end if;
    /* a removal keeps the later of two bounds (review of v5.55: a stale tab's removal stopped short of a stored one); an Undo
       puts back the one it names, and with none named clears it, never moving it later than it stands */
    insert into public.inbox_marks as k (profile_id, kind, ref, hidden_through, read_through)
    values (v_me, p_kind, p_ref, v_through, case when p_hide and p_kind = 'case' then v_through end)
    on conflict (profile_id, kind, ref) do update set
      hidden_through = case when p_hide then greatest(k.hidden_through, excluded.hidden_through)
                            when excluded.hidden_through is null then null
                            else least(k.hidden_through, excluded.hidden_through) end,
      read_through = case when p_hide and p_kind = 'case' then greatest(k.read_through, excluded.read_through) else k.read_through end,
      updated_at = now();
    if p_hide and p_kind = 'dm' then
      update public.direct_messages m set read_at = now()
       where m.recipient_id = v_me and m.sender_id = p_ref and m.read_at is null and m.created_at <= v_through;
    elsif p_hide then
      update public.notifications x set read = true
       where x.profile_id = v_me and x.link_param = p_ref::text and not x.read and x.created_at <= v_through;
    end if;
    n := 1;
  else
    raise exception 'An Inbox item is an alert, a conversation or a case, not %.', coalesce(p_kind, 'nothing') using errcode = '22023';
  end if;
  return n;
end $function$;

revoke all on function public.inbox_hide(text, uuid, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.inbox_hide(text, uuid, boolean, timestamptz) to authenticated;

-- self-checks: the new definition is the live one, with its grants and its empty search_path
do $chk$
declare
  v_fn regprocedure := 'public.inbox_hide(text, uuid, boolean, timestamptz)'::regprocedure;
begin
  if not exists (select 1 from pg_proc p where p.oid = v_fn and p.prosrc like '%v_own%'
                 and p.prosrc like '%least(k.hidden_through, excluded.hidden_through)%' and p.prosrc like '%m.created_at <= v_through%') then
    raise exception 'v5.55 bounds check: inbox_hide is not the second record''s definition';
  end if;
  if has_function_privilege('anon', v_fn, 'execute') or not has_function_privilege('authenticated', v_fn, 'execute') then
    raise exception 'v5.55 bounds check: inbox_hide is not granted to authenticated alone';
  end if;
  if (select p.proconfig from pg_proc p where p.oid = v_fn) is distinct from array['search_path=""'] then
    raise exception 'v5.55 bounds check: inbox_hide lost its empty search_path';
  end if;
  if not (select p.prosecdef from pg_proc p where p.oid = v_fn) then
    raise exception 'v5.55 bounds check: inbox_hide is not SECURITY DEFINER';
  end if;
end $chk$;
