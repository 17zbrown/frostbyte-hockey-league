-- v4.69b (2026-11-29): the discipline vote, the vote on appeal and the spamming heading, in the database.
--
-- The rulings (commissioner, 2026-11-29): "All bans and suspensions over the time allowed to be handed out by staff at
-- default are to be voted on by all participating commissioners and staff. Staff or commissioners involved in the offense
-- in any way are not eligible to cast a vote"; "minimum of 3 but the poll to vote must be available for at least 24 hours";
-- an appeal of a voted sanction is decided by a new vote ("yes I like this. Add it"); and "the vote on the new spamming
-- rule passed and that can be added to the rulebook". Rules 7.1, 7.2, 7.5, 7.6 and 7.7 carry them. The vote itself is held
-- by hand outside the website (ruled 2026-11-23: impromptu ban or suspension votes are held by hand, nothing to build), and
-- a commissioner enters the result, so a commissioner's doors still take any length.
--
-- What this record changes (every function by an anchored text patch, each anchor asserted to match exactly once):
--  1. public.conduct_reasons(): spamming joins the Rule 7.7 headings ('spam', "Spamming"), in the rule's order before
--     other. conduct_reason_text and every door that takes heading codes read this list, so nothing else changes.
--  2. public._issue_suspension: a second suspension in a season is never turned into the rest of the season silently, by
--     a commissioner either (the rest of the season takes effect only by the vote): without "keep the length", it is
--     refused with the way forward, and a commissioner enters a voted one as a suspension through a season. Its
--     refusals past a committee manager's limits now name the vote.
--  3. public.extend_suspension, request_suspension, decide_suspension_request, check_suspended_appearances: their
--     sentences name the vote past the limits, and a member out for the season has nothing to extend (Rule 7.2 paragraph 4).
--  4. public.suspension_decided_by_vote(s): the ONE test of a sanction past a committee manager's limits (through a season,
--     more than eighteen (18) games, or a last day past manager_date_ceiling of its start), the departure suspension of
--     paragraph 7 aside. guard_appeal_decider and lift_suspension use it: such a sanction's appeal, and its lifting, are
--     entered only by a commissioner, as the result of the new vote (Rule 7.6). Before this a committee manager could
--     decide or lift one alone.
-- The staff gate's sentence ("Only a commissioner can discipline a member of league staff") gains the vote (Rule 7.1).
-- Comments that record rulings stay; each patched place gains a v4.69 line.

do $pre$
declare v text;
begin
  if to_regprocedure('public.suspension_decided_by_vote(public.suspensions)') is not null then
    raise exception 'v4.69b: suspension_decided_by_vote already exists';
  end if;
  foreach v in array array[
    'conduct_reasons():912690a8887a48da60ec7d6d45de8e6a',
    '_issue_suspension(uuid,text,integer,timestamptz,integer,text,text[],text,boolean,uuid):7be4245c7682bc9b7ac470c09a61dd1f',
    'extend_suspension(uuid,integer,integer,text):0d544c016eaa9cb9823a625177a352e3',
    'request_suspension(uuid,text,integer,timestamptz,integer,text,text[],text,uuid):9f1e8f4d28e8ba5284fad8e49bc85cd9',
    'decide_suspension_request(uuid,boolean,text):ef20ea3643155db179744bac2cde2553',
    'check_suspended_appearances(uuid):e04c0ceab462bde2fd75762bcb7e9c76',
    'guard_appeal_decider():481c978fb8040a47b2883bf66fc1cbad',
    'lift_suspension(uuid):a8a309707d727b52bd988df49a5dde8d'] loop
    if md5(pg_get_functiondef(('public.' || split_part(v, ':', 1))::regprocedure)) <> split_part(v, ':', 2) then
      raise exception 'v4.69b: % is not the text this record was written against; read the live definition first', split_part(v, ':', 1);
    end if;
  end loop;
end $pre$;

-- 4 (first, the patches below call it). The one test of a sanction decided by vote.
create or replace function public.suspension_decided_by_vote(s public.suspensions)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  /* v4.69 (commissioner, 2026-11-29): past a committee manager's limits (Rule 7.2: eighteen (18) games, or a last day no
     more than fourteen (14) days from its start, manager_date_ceiling) or through a season, a sanction is decided by the
     vote of league staff and the commissioners, and its appeal by a new vote (Rule 7.6). The departure suspension of Rule
     7.2 paragraph 7 was never voted on, so it is not one. A warning never is. A sanction entered before the vote existed
     (before midnight Eastern on November 30, 2026; Rule 7.2 says so) was a commissioner's own ruling under the old rule,
     not a vote, so it keeps the old appeal and lift path: review 2026-11-30 found nine such season-long suspensions active,
     one of them running to season 99, that a shape-only test would have called voted. */
  select s.id is not null and s.mode <> 'warning' and coalesce(s.grounds, '') <> 'departure'
     and s.created_at >= timestamptz '2026-11-30 00:00:00 America/New_York'
     and (s.mode = 'seasons'
          or (s.mode = 'games' and coalesce(s.games_total, 0) > 18)
          or (s.mode = 'date' and s.ends_at > public.manager_date_ceiling(s.created_at)));
$function$;
revoke all on function public.suspension_decided_by_vote(public.suspensions) from public, anon, authenticated;

-- The patcher: one function's live text, each anchor replaced exactly once, executed, and read back.
create or replace function pg_temp.v469_patch(p_fn text, p_pairs text[])
returns void language plpgsql as $f$
declare v_src text; v_new text; i int; n int;
begin
  v_src := pg_get_functiondef(p_fn::regprocedure);
  v_new := v_src;
  for i in 1 .. array_length(p_pairs, 1) / 2 loop
    n := (length(v_new) - length(replace(v_new, p_pairs[2*i-1], ''))) / length(p_pairs[2*i-1]);
    if n <> 1 then raise exception 'v4.69b: % anchor % matched % times: %', p_fn, i, n, left(p_pairs[2*i-1], 80); end if;
    v_new := replace(v_new, p_pairs[2*i-1], p_pairs[2*i]);
  end loop;
  execute v_new;
  if pg_get_functiondef(p_fn::regprocedure) <> v_new then raise exception 'v4.69b: % did not read back as patched', p_fn; end if;
end $f$;

-- 1. the heading
select pg_temp.v469_patch('public.conduct_reasons()', array[
  $a$    ('inappropriate', 'Posting inappropriate content'),
$a$,
  $b$    ('inappropriate', 'Posting inappropriate content'),
    ('spam',          'Spamming'),   -- v4.69 (commissioner, 2026-11-29: "the vote on the new spamming rule passed"), Rule 7.7
$b$]);

-- 2. _issue_suspension
select pg_temp.v469_patch('public._issue_suspension(uuid,text,integer,timestamptz,integer,text,text[],text,boolean,uuid)', array[
  $a$raise exception 'Only a commissioner can discipline a member of league staff or a commissioner (Rule 7.2).';$a$,
  $b$raise exception 'Only a commissioner can discipline a member of league staff or a commissioner, and a longer sanction or a ban goes to the vote of Rule 7.2 (Rule 7.1).';$b$,
  $a$      if not v_commish then
        raise exception '% was already suspended this season, so a second suspension runs for the rest of the season unless the official sets a shorter length (Rule 7.2). Keep the length you set, up to 14 days or 18 games, or file a suspension request for the rest of the season and a commissioner decides it.', v_gt;
      end if;
      v_mode := 'seasons'; v_until := v_snum; v_auto := true;$a$,
  $b$      /* v4.69 (commissioner, 2026-11-29): the rest of the season takes effect only by the vote of Rule 7.2, so it is never
         imposed silently, by a commissioner either; a commissioner enters a voted one as a suspension through a season
         (mode seasons, which this branch lets through), and every other second suspension keeps the length set */
      if v_mode <> 'seasons' then
        raise exception '% was already suspended this season, so a second suspension presumptively runs for the rest of the season, and that takes effect only by a vote of league staff and the commissioners (Rule 7.2). %', v_gt,
          case when v_commish then 'Keep the length you set, or once the vote has passed, enter a suspension through the season.'
               else 'Keep the length you set, up to 14 days or 18 games, or file a suspension request for the rest of the season, which goes to the vote.' end;
      end if;$b$,
  $a$Anything longer is applied for: file a suspension request and a commissioner approves it. A ban is a commissioner ruling (Rule 7.2).$a$,
  $b$Anything longer is applied for: file a suspension request, and it goes to a vote of league staff and the commissioners. A ban is decided by that vote too (Rule 7.2).$b$,
  $a$A committee manager can suspend to a date up to 14 days away. Anything longer is applied for: file a suspension request and a commissioner approves it (Rule 7.2).$a$,
  $b$A committee manager can suspend to a date up to 14 days away. Anything longer is applied for: file a suspension request, and it goes to a vote of league staff and the commissioners (Rule 7.2).$b$,
  $a$raise exception 'A season-long suspension is a commissioner ruling. Issue a shorter one, or file a suspension request and a commissioner decides it (Rule 7.2).';$a$,
  $b$raise exception 'A suspension for the rest of a season is decided by a vote of league staff and the commissioners (Rule 7.2). Issue a shorter one, or file a suspension request, which goes to the vote.';$b$]);

-- 3. extend_suspension, request_suspension, decide_suspension_request, check_suspended_appearances
select pg_temp.v469_patch('public.extend_suspension(uuid,integer,integer,text)', array[
  $a$raise exception 'Only a commissioner can discipline a member of league staff or a commissioner (Rule 7.2).';$a$,
  $b$raise exception 'Only a commissioner can discipline a member of league staff or a commissioner, and a longer sanction or a ban goes to the vote of Rule 7.2 (Rule 7.1).';$b$,
  $a$A committee manager extends in steps of three games, to a total of 18 at most. Anything longer is applied for: file a suspension request to extend it, and a commissioner approves it (Rule 7.2).$a$,
  $b$A committee manager extends in steps of three games, to a total of 18 at most. Anything longer is applied for: file a suspension request to extend it, and it goes to a vote of league staff and the commissioners (Rule 7.2).$b$,
  $a$to at most 14 days from the day it was issued. Anything longer is applied for: file a suspension request to extend it, and a commissioner approves it (Rule 7.2).$a$,
  $b$to at most 14 days from the day it was issued. Anything longer is applied for: file a suspension request to extend it, and it goes to a vote of league staff and the commissioners (Rule 7.2).$b$,
  $a$raise exception 'A suspension for the rest of a season cannot be extended by staff. A commissioner rules on it.';$a$,
  $b$raise exception 'A member suspended for the rest of a season has no suspension left to extend. Further misconduct is ruled on under paragraph 1 of Rule 7.2, by the vote of league staff and the commissioners for anything past 14 days or 18 games.';$b$]);

select pg_temp.v469_patch('public.request_suspension(uuid,text,integer,timestamptz,integer,text,text[],text,uuid)', array[
  $a$so there is nothing to extend. A commissioner rules on it (Rule 7.2).', v_name;$a$,
  $b$so there is nothing to extend. Further misconduct is ruled on under paragraph 1 of Rule 7.2.', v_name;$b$]);

select pg_temp.v469_patch('public.decide_suspension_request(uuid,boolean,text)', array[
  $a$raise exception 'SUSPENSION REQUEST: This request is past a committee manager''s limit (14 days or 18 games), so a commissioner decides it.' using errcode = '42501';$a$,
  $b$/* v4.69 (commissioner, 2026-11-29): past the limit a request goes to the vote of league staff and the commissioners
         (Rule 7.2), held by hand, and a commissioner enters its result here (approving or denying) */
      raise exception 'SUSPENSION REQUEST: This request is past a committee manager''s limit (14 days or 18 games), so it goes to a vote of league staff and the commissioners (Rule 7.2), and a commissioner enters the result.' using errcode = '42501';$b$]);

select pg_temp.v469_patch('public.check_suspended_appearances(uuid)', array[
  $a$commissioner decides whether to extend their suspension (Rule 7.2); any other staff member files a suspension request.'$a$,
  $b$commissioner decides an extension within their limits, and a vote of league staff and the commissioners decides a longer one (Rule 7.2); any other staff member files a suspension request.'$b$,
  $a$'management warned; a committee manager or a commissioner decides an extension.'$a$,
  $b$'management warned; a committee manager or a commissioner decides an extension within their limits, and the vote decides a longer one (Rule 7.2).'$b$]);

-- 4. the appeal and the lifting of a voted sanction are a commissioner's to enter
select pg_temp.v469_patch('public.guard_appeal_decider()', array[
  $a$  if new.suspension_id is not null then
    select * into s from public.suspensions where id = new.suspension_id;
    if s.created_by = auth.uid() then
      raise exception 'You imposed this suspension, so another official decides the appeal (Rule 7.6).';
    end if;
  end if;$a$,
  $b$  if new.suspension_id is not null then
    select * into s from public.suspensions where id = new.suspension_id;
    if s.created_by = auth.uid() then
      raise exception 'You imposed this suspension, so another official decides the appeal (Rule 7.6).';
    end if;
    /* v4.69 (commissioner, 2026-11-29): a sanction decided by vote is appealed to a new vote, from which the same members
       are excluded (Rule 7.6); a commissioner enters its result, and a commissioner returned above */
    if public.suspension_decided_by_vote(s) then
      raise exception 'This sanction was decided by a vote of league staff and the commissioners, so its appeal is decided by a new vote, from which the members excluded from the first vote are excluded again (Rules 7.2 and 7.6). A commissioner enters the result.';
    end if;
  end if;$b$]);

select pg_temp.v469_patch('public.lift_suspension(uuid)', array[
  $a$  if not (public.is_commissioner() or public.is_any_committee_manager(auth.uid())$a$,
  $b$  /* v4.69 (commissioner, 2026-11-29): a sanction decided by vote is undone only by a new vote on appeal (Rule 7.6), and a
     commissioner enters that result */
  if not public.is_commissioner() and public.suspension_decided_by_vote((select x from public.suspensions x where x.id = p_id)) then
    raise exception 'This suspension was decided by a vote of league staff and the commissioners (Rule 7.2). Only a new vote on appeal lifts it (Rule 7.6), and a commissioner enters the result.';
  end if;
  if not (public.is_commissioner() or public.is_any_committee_manager(auth.uid())$b$]);

do $chk$
begin
  if not exists (select 1 from public.conduct_reasons() r where r.code = 'spam' and r.label = 'Spamming')
     or (select string_agg(code, ',') from public.conduct_reasons()) <> 'vulgar,slurs,inappropriate,spam,other' then
    raise exception 'v4.69b check: the headings are not vulgar, slurs, inappropriate, spam, other';
  end if;
  if position('v_mode := ''seasons''; v_until := v_snum; v_auto := true;' in pg_get_functiondef('public._issue_suspension(uuid,text,integer,timestamptz,integer,text,text[],text,boolean,uuid)'::regprocedure)) > 0 then
    raise exception 'v4.69b check: _issue_suspension still turns a second suspension into the rest of the season';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public'
                and p.proname in ('_issue_suspension', 'extend_suspension', 'request_suspension', 'decide_suspension_request', 'check_suspended_appearances')
                and pg_get_functiondef(p.oid) ~ '(and a commissioner approves it|a commissioner decides it \(Rule 7\.2\)|A commissioner rules on it|limit \(14 days or 18 games\), so a commissioner decides it|decides whether to extend their suspension)') then
    raise exception 'v4.69b check: a discipline door still says a commissioner decides alone past the limits';
  end if;
  if position('suspension_decided_by_vote(s)' in pg_get_functiondef('public.guard_appeal_decider()'::regprocedure)) = 0
     or position('suspension_decided_by_vote((select x from public.suspensions x where x.id = p_id))' in pg_get_functiondef('public.lift_suspension(uuid)'::regprocedure)) = 0 then
    raise exception 'v4.69b check: the appeal guard or the lift does not read suspension_decided_by_vote';
  end if;
  if exists (select 1 from public.suspensions x where x.created_at < timestamptz '2026-11-30 00:00:00 America/New_York'
               and public.suspension_decided_by_vote(x)) then
    raise exception 'v4.69b check: a sanction entered before the vote existed reads as decided by vote';
  end if;
  if has_function_privilege('authenticated', 'public.suspension_decided_by_vote(public.suspensions)', 'execute') then
    raise exception 'v4.69b check: suspension_decided_by_vote is callable by a client role';
  end if;
end $chk$;

-- Rehearsal, 2026-11-30 (final): one transaction on the live database, rolled back by a closing raise. The call carried
-- this record exactly as written (top-level comment lines aside) and then sql/2026-11-29-discipline-vote-v469.rehearsal.sql.
-- Every anchor matched exactly once, every patched function read back as written, and the $chk$ block passed. D1: the
-- headings and "Spamming". D2: suspension_decided_by_vote on every shape, false for a sanction entered before
-- 2026-11-30, and false for every sanction on file (the nine season-long commissioner rulings included). D3: the new
-- sentences. D4: the grants. D5: as a commissioner, a first suspension to a date with the spamming heading (reason_codes
-- {spam}), then a second one without keep-length refused in the new words, the same with keep-length issued as a date,
-- and, once lifted, a suspension through the season entered (the vote's road). D6: a staffer lifting that voted sanction
-- meets the vote's words; a staffer lifting a 2026-10 season-long ruling meets the old words. An earlier run (2026-11-30,
-- before the cutoff and D5/D6 were added) passed D1 to D4.
-- Result: REHEARSAL OK: D1 D2 D3 D4 D5 D6
-- Afterwards: suspension_decided_by_vote does not exist, _issue_suspension still has the md5 the precheck names, and no
-- suspension row was left behind.
