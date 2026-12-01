-- v4.86 (2026-12-01): the database says what Rule 7.6 now says: discipline may be appealed at any time.
--
-- Commissioner, 2026-12-01: "fix the suspension notices to the recently defined format. If it is a player infraction that
-- results in the individual's suspension or ban, they can appeal at any time. Game infraction appeals have a 48 hour
-- deadline." (Rule 7.6 as v4.85 wrote it: discipline at any time, a decision on a game within forty-eight (48) hours of
-- the league's capture of the final score, each once.)
--
-- What changes (four functions, patched by exact text, each anchor must match exactly once):
--   1. notify_suspension: the notice a suspended member reads said "you have 48 hours from now". It now says the member may
--      appeal at any time, once.
--   2. extend_suspension: the "extended" notice said "You may appeal within 48 hours". It now says at any time.
--   3. _issue_suspension: the refusal shown to staff who give no reason said the member "has 48 hours to appeal". Reworded.
--   4. link_appeal (BEFORE INSERT on action_requests): an appeal filed with no suspension named was linked only to a
--      suspension still running or issued in the last 48 hours, so an appeal of a served suspension reached the office
--      linked to nothing. It now links the member's newest suspension not yet appealed, whatever its age. The fallback
--      that answers "You have already appealed this suspension" keeps its window on purpose: without it, a member whose
--      old suspension was appealed long ago could never file another appeal.
-- Not here: appeals of a decision on a game are filed as their own cases (forfeit appeal, stats correction) and keep their
-- own guards; no database notice states their deadline. No grant changes (CREATE OR REPLACE keeps grants).
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction on the live database, rolled back by a closing raise):
--   T1 an appeal filed with no suspension named, by a member whose only unappealed suspension was served more than 48
--      hours ago, is linked to that suspension; T2 a second appeal of it is refused ("You have already appealed this
--      suspension"); T3 none of the three notice functions still says 48 hours.
--   Result: REHEARSAL OK (rolled back): T1 an appeal of a served suspension older than 48 hours is linked to it; T2 a second
--   appeal of it is refused; T3 notices still saying 48 hours: 0
--   Afterwards production held no rehearsal case and notify_suspension still had the old text: nothing stuck.
-- Applied as migration v486_appeal_any_time (2026-12-01); its self-checks passed and tools/sql/grant-audit.sql returned zero rows.

do $patch$
declare
  v_fn  text[] := array['public.notify_suspension()', 'public.extend_suspension(uuid,integer,integer,text,text[])',
                        'public._issue_suspension(uuid,text,integer,timestamptz,integer,text,text[],text,boolean,uuid)',
                        'public.link_appeal()'];
  v_old text[] := array[
    $o$' If you want to appeal, you have 48 hours from now and must state your grounds:$o$,
    $o$' You may appeal within 48 hours (Rule 7.6).'$o$,
    $o$the member has 48 hours to appeal them (Rule 7.6).$o$,
    $o$       and (public.suspension_running_at(x, now()) or x.created_at > now() - interval '48 hours')
       and not exists$o$];
  v_new text[] := array[
    $n$' You may appeal at any time, once, and must state your grounds:$n$,
    $n$' You may appeal at any time (Rule 7.6).'$n$,
    $n$the member may appeal them at any time (Rule 7.6).$n$,
    $n$       /* v4.86 (commissioner, 2026-12-01): discipline may be appealed at any time, so no 48-hour window here */
       and not exists$n$];
  v_def text; i int;
begin
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    if (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]) <> 1 then
      raise exception 'v4.86 patch %: the anchor in % does not match exactly once', i, v_fn[i];
    end if;
    execute replace(v_def, v_old[i], v_new[i]);
  end loop;
end $patch$;

do $chk$
declare d text;
begin
  d := pg_get_functiondef('public.notify_suspension()'::regprocedure);
  if d like '%48 hours%' or d not like '%You may appeal at any time, once, and must state your grounds:%' then raise exception 'v4.86 check: notify_suspension'; end if;
  d := pg_get_functiondef('public.extend_suspension(uuid,integer,integer,text,text[])'::regprocedure);
  if d like '%48 hours%' or d not like '%You may appeal at any time (Rule 7.6).%' then raise exception 'v4.86 check: extend_suspension'; end if;
  d := pg_get_functiondef('public._issue_suspension(uuid,text,integer,timestamptz,integer,text,text[],text,boolean,uuid)'::regprocedure);
  if d like '%48 hours%' or d not like '%the member may appeal them at any time (Rule 7.6).%' then raise exception 'v4.86 check: _issue_suspension'; end if;
  d := pg_get_functiondef('public.link_appeal()'::regprocedure);
  if (length(d) - length(replace(d, 'interval ''48 hours''', ''))) / length('interval ''48 hours''') <> 1 then raise exception 'v4.86 check: link_appeal keeps the window in the fallback only'; end if;
end $chk$;
