-- v6.14 (2026-12-22): four database notices follow the rulebook's wording pass of the same version.
--
-- Commissioner, 2026-12-22: "I want the rulebook to sound like a team of lawyers wrote it but it needs to be simple to
-- read and easy to understand." and "Make any changes you need without asking unless it is a large scale change,
-- addition, or reduction."
--
-- Why: v6.14 renames, in the rulebook, three places the Season 2 site calls something else, and rewrites one outcome of
-- Rule 5.1. Four notices the database sends still used the old words (found by the second readers of that pass and by
-- one read of every function body in public, 2026-12-22, about 4:25 PM ET):
--   reset_mgmt_on_owner_change     the club room notice said "the Management page". Team HQ's tab is "Front office"
--                                  (Rule 2.6, src/s2/js/pages/hq.js HQ_TABS).
--   office_withdraw_registration   the member's bell said "from the Register page". There is no such page: the Season
--                                  page carries the Register button (src/s2/js/pages/league.js).
--   _watch_season_switch           the commissioners' bell said "the Seasons page". The page is "Season".
--   availability_nudge_tick        the staff bell said "a warning, or a release from the club". A club has no release:
--                                  a player leaves a roster by waivers, by trade or by the league office's removal
--                                  (Rules 2.2 and S2.4), and Rule 5.1 now says "removal from the club's roster".
--
-- What this record does: four text swaps in four functions, each made by exact text in the live definition
-- (pg_get_functiondef), which must hold the old text exactly once. Each function must still be the body read on
-- 2026-12-22 (md5 of prosrc, below), so a release that lands in between stops this record with nothing changed.
-- CREATE OR REPLACE keeps grants, owner, SECURITY DEFINER and search_path, and the self-check compares them with a copy
-- taken before the first swap. No table is altered and no table lock is taken. No function is called, so nothing is
-- sent.
--
-- Not here: "check the schedule desk" in the game-night post of jobs/discord-scheduler.js (that post is switched off,
-- ruling of 2026-12-13) and comments that quote the old book.
--
-- REHEARSED on production 2026-12-22, about 4:30 PM ET: this record inside one transaction, then a probe that read each
-- function's new text and grants and ended in an uncaught raise, so everything rolled back and nothing was sent:
--   REHEARSAL OK (rolled back): [1 reset_mgmt_on_owner_change(): new text in, anon f, authenticated f]
--   [2 office_withdraw_registration(uuid,text): new text in, anon f, authenticated t]
--   [3 _watch_season_switch(): new text in, anon f, authenticated f]
--   [4 availability_nudge_tick(): new text in, anon f, authenticated f]
-- APPLIED 2026-12-22, about 4:44 PM ET, as v614_page_names_notices, after the four bodies were read again and still
-- matched the md5s below. Read back after: all four hold the new text, grants as in the rehearsal (only
-- office_withdraw_registration runs for a signed-in member), all four still SECURITY DEFINER.
-- tools/sql/grant-audit.sql (the copy on main at v6.13) then returned zero rows.
-- Test: tools/rules-wording-v614.test.cjs.

set local lock_timeout = '2s';

-- 1) the swaps
create temp table page_names_rows (ord int not null, fn text not null, before_md5 text not null, old_text text not null, new_text text not null) on commit drop;
insert into pg_temp.page_names_rows (ord, fn, before_md5, old_text, new_text) values
  (1, 'public.reset_mgmt_on_owner_change()', '0d36458efe5ad71c266f8255ce33d12f',
   $o$with the Management page the Owner''s alone (Rule 2.6).$o$,
   $n$with the Front office tab the Owner''s alone (Rule 2.6).$n$),
  (2, 'public.office_withdraw_registration(uuid,text)', 'b67ff0acfdf19d1fb6aa6daa6175ea1d',
   $o$Sign up again from the Register page if registration is still open.$o$,
   $n$Sign up again from the Season page if registration is still open.$n$),
  (3, 'public._watch_season_switch()', '3dabf35bf90c7a4c2e1bd35b6d68b33f',
   $o$Check the Seasons page and #season.$o$,
   $n$Check the Season page and #season.$n$),
  (4, 'public.availability_nudge_tick()', '99481668d8a3d651c58710860f874b24',
   $o$Review them under Rule 5.1: a warning, or a release from the club.$o$,
   $n$Review them under Rule 5.1: a warning, or removal from the club''s roster (Rule S2.4).$n$);

-- 2) every patched function as it stands before the first swap
create temp table page_names_before on commit drop as
select p.oid as fn_oid, p.prosecdef, p.proconfig, p.proacl::text as acl, p.proowner, p.provolatile,
       pg_get_function_arguments(p.oid) as args, pg_get_function_result(p.oid) as result, md5(p.prosrc) as src_md5
  from pg_proc p
 where p.oid in (select (r.fn::regprocedure)::oid from pg_temp.page_names_rows r);

-- 3) the patch
do $patch$
declare r record; v_def text; n int;
begin
  if (select count(*) from pg_temp.page_names_rows) <> 4 or (select count(distinct fn) from pg_temp.page_names_rows) <> 4
     or (select count(*) from pg_temp.page_names_before) <> 4 then
    raise exception 'v6.14: expected four rows in four functions';
  end if;
  for r in select * from pg_temp.page_names_rows order by ord loop
    if (select md5(p.prosrc) from pg_proc p where p.oid = r.fn::regprocedure) is distinct from r.before_md5 then
      raise exception 'v6.14: % is not the body read on 2026-12-22, so read it again before patching it', r.fn;
    end if;
    v_def := pg_get_functiondef(r.fn::regprocedure);
    n := (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text);
    if n <> 1 then
      raise exception 'v6.14: row % (%): the old text is in the live definition % times, not once', r.ord, r.fn, n;
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end $patch$;

-- 4) self-checks
do $chk$
declare r record; v_def text; n int;
begin
  for r in select * from pg_temp.page_names_rows order by ord loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    n := (length(v_def) - length(replace(v_def, r.new_text, ''))) / length(r.new_text);
    if n <> 1 or position(r.old_text in v_def) > 0 then
      raise exception 'v6.14 check: row % (%): the new text is there % times and the old text is % there', r.ord, r.fn, n,
        case when position(r.old_text in v_def) > 0 then 'still' else 'not' end;
    end if;
  end loop;
  -- no function in public still says any of the four old phrases
  select count(*) into n from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
     and (position('Management page' in p.prosrc) > 0 or position('Register page' in p.prosrc) > 0
       or position('Seasons page' in p.prosrc) > 0 or position('a release from the club' in p.prosrc) > 0);
  if n <> 0 then raise exception 'v6.14 check: % functions still use an old page name or "a release from the club"', n; end if;
  -- nothing but the four bodies changed
  select count(*) into n from pg_temp.page_names_before b0 join pg_proc p on p.oid = b0.fn_oid
   where p.prosecdef = b0.prosecdef and p.proconfig is not distinct from b0.proconfig and p.proacl::text is not distinct from b0.acl
     and p.proowner = b0.proowner and p.provolatile = b0.provolatile
     and pg_get_function_arguments(p.oid) = b0.args and pg_get_function_result(p.oid) = b0.result
     and md5(p.prosrc) <> b0.src_md5;
  if n <> 4 then raise exception 'v6.14 check: % of 4 functions changed their body and nothing else', n; end if;
end $chk$;
