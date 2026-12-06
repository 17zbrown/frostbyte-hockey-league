-- v5.16 (2026-12-06): Club abandonment joins the discipline headings, and it may be recorded wherever the conduct took place.
--
-- Commissioner, 2026-12-06, on the Staff Desk's "Suspend through a season" form: "add a check box under the Headings section
-- for Club Abandonment". Asked how it should work, given that the headings showed only for "In the league Discord" and that
-- any heading made the suspension one for conduct in a league space (Rule 7.7: a Discord timeout for its whole length), they
-- chose "Show it for both places": Club abandonment is offered whichever place is picked, and it is the only heading allowed
-- with "On the ice", so it never times the member out of the Discord by itself.
--
-- The model: public.conduct_reasons() now returns league_space for each heading. A Rule 7.7 heading (league_space true)
-- makes the suspension one for conduct in a league space (venue 'discord'); Club abandonment (Rule 1.5, league_space false)
-- is recorded under its heading and leaves the venue to the other headings. public.conduct_league_space(codes) is the one
-- test, read by the three doors that set a venue:
--   1. _issue_suspension: venue 'discord' only when a league-space heading is given (or the official is a committee
--      manager acting alone, who must still give one league-space heading).
--   2. extend_suspension: a league-space heading on an extension turns the suspension into one for a league space; Club
--      abandonment alone adds its heading and keeps the venue.
--   3. correct_suspension_venue: 'discord' needs a league-space heading; 'ice' keeps Club abandonment and refuses a Rule 7.7
--      heading (it no longer drops every heading silently).
-- conduct_reasons() changes its return type, so it is dropped and created again with its old grants (PUBLIC, anon,
-- authenticated, service_role execute; it is a read-only list). No object depends on it in pg_depend (checked 2026-12-06:
-- 0 rows); conduct_reason_text reads r.code and r.label only.
--
-- REHEARSAL 2026-12-06: one transaction on the live database, rolled back by a closing raise
-- (sql/2026-12-06-abandonment-heading-v516.rehearsal.sql). Result: REHEARSAL OK (rolled back): T1 venue ice, codes
-- {abandonment}, post names the heading true, leaves out the grounds true; T2 discord with abandonment alone refused, ice
-- with spam refused, to discord with spam: discord {abandonment,spam}; T3 abandonment + vulgar venue discord; T4 null.
-- Applied as migration v516_abandonment_heading (2026-12-06); tools/sql/grant-audit.sql returned zero rows.

-- record body
begin;

create or replace function pg_temp.v516_patch(p_fn text, p_pairs text[]) returns void language plpgsql as $f$
declare v_src text; v_new text; i int; n int;
begin
  v_src := pg_get_functiondef(p_fn::regprocedure);
  v_new := v_src;
  for i in 1 .. array_length(p_pairs, 1) / 2 loop
    n := (length(v_new) - length(replace(v_new, p_pairs[2*i-1], ''))) / length(p_pairs[2*i-1]);
    if n <> 1 then raise exception 'v5.16: % anchor % matched % times: %', p_fn, i, n, left(p_pairs[2*i-1], 80); end if;
    v_new := replace(v_new, p_pairs[2*i-1], p_pairs[2*i]);
  end loop;
  execute v_new;
  if pg_get_functiondef(p_fn::regprocedure) <> v_new then raise exception 'v5.16: % did not read back as patched', p_fn; end if;
end $f$;

-- 1. the headings, with where each one places the conduct
drop function public.conduct_reasons();
create function public.conduct_reasons()
 returns table(code text, label text, league_space boolean)
 language sql
 immutable
 set search_path to 'public'
as $function$
  select * from (values
    ('vulgar',        'Vulgar language',                true),
    ('slurs',         'Slurs',                          true),
    ('inappropriate', 'Posting inappropriate content',  true),
    ('spam',          'Spamming',                       true),   -- v4.69 (commissioner, 2026-11-29: "the vote on the new spamming rule passed"), Rule 7.7
    ('abandonment',   'Club abandonment',               false),  -- v5.16 (commissioner, 2026-12-06), Rule 1.5: recorded wherever the conduct took place
    ('other',         'Other',                          true)
  ) v(code, label, league_space);
$function$;
grant execute on function public.conduct_reasons() to public, anon, authenticated, service_role;

-- 2. the one test: the Rule 7.7 headings among the codes, or null when there are none
create or replace function public.conduct_league_space(p_codes text[])
 returns text[]
 language sql
 immutable
 set search_path to ''
as $function$
  /* v5.16: a heading of Rule 7.7 makes a ruling one for conduct in a league space; Club abandonment (Rule 1.5) does not */
  select array_agg(distinct x.c order by x.c)
    from unnest(coalesce(p_codes, '{}')) x(c)
    join public.conduct_reasons() r on r.code = x.c and r.league_space;
$function$;
revoke all on function public.conduct_league_space(text[]) from public, anon, authenticated;

-- 3. _issue_suspension
select pg_temp.v516_patch('public._issue_suspension(uuid,text,integer,timestamptz,integer,text,text[],text,boolean,uuid)', array[
  $a$    if coalesce(array_length(p_codes,1),0) = 0 then
      raise exception 'Pick at least one heading: what was it about the chat that broke the rules?';$a$,
  $b$    /* v5.16: Club abandonment alone is not a ruling on the chat; a committee manager still names a Rule 7.7 heading */
    if public.conduct_league_space(p_codes) is null then
      raise exception 'Pick at least one heading: what was it about the chat that broke the rules?';$b$,
  $a$  v_venue := case when coalesce(array_length(p_codes,1),0) > 0 or v_comonly then 'discord' else 'ice' end;$a$,
  $b$  /* v5.16 (commissioner, 2026-12-06): only a Rule 7.7 heading places the conduct in a league space (and so times the
     member out in the Discord); Club abandonment (Rule 1.5) is recorded under its heading wherever it took place */
  v_venue := case when public.conduct_league_space(p_codes) is not null or v_comonly then 'discord' else 'ice' end;$b$]);

-- 4. extend_suspension
select pg_temp.v516_patch('public.extend_suspension(uuid,integer,integer,text,text[])', array[
  $a$    if v_com and not v_off and coalesce(s.venue,'ice') <> 'discord' and v_codes is null then$a$,
  $b$    if v_com and not v_off and coalesce(s.venue,'ice') <> 'discord' and public.conduct_league_space(v_codes) is null then$b$,
  $a$    update public.suspensions set venue = 'discord',$a$,
  $b$    /* v5.16: Club abandonment alone adds its heading and keeps the venue; a Rule 7.7 heading makes it a league space */
    update public.suspensions set venue = case when public.conduct_league_space(v_codes) is not null then 'discord' else venue end,$b$,
  $a$  v_discord := (v_codes is not null or s.venue = 'discord') and s.scope in ('play', 'both');$a$,
  $b$  v_discord := (public.conduct_league_space(v_codes) is not null or s.venue = 'discord') and s.scope in ('play', 'both');$b$]);

-- 5. correct_suspension_venue
select pg_temp.v516_patch('public.correct_suspension_venue(uuid,text,text[],text)', array[
  $a$  if p_venue = 'discord' then
    select array_agg(distinct c order by c) into v_codes from unnest(coalesce(p_codes, '{}')) c;
    if coalesce(array_length(v_codes, 1), 0) = 0 then raise exception 'Pick at least one heading of Rule 7.7.'; end if;
    select string_agg(c, ', ') into v_bad from unnest(v_codes) c where c not in (select code from public.conduct_reasons());
    if v_bad is not null then raise exception 'Not a conduct heading: %', v_bad; end if;
  end if;$a$,
  $b$  /* v5.16: every heading is checked; 'discord' needs a Rule 7.7 heading, and 'ice' keeps Club abandonment (Rule 1.5) and
     refuses a Rule 7.7 heading instead of dropping it */
  select array_agg(distinct c order by c) into v_codes from unnest(coalesce(p_codes, '{}')) c;
  select string_agg(c, ', ') into v_bad from unnest(coalesce(v_codes, '{}')) c where c not in (select code from public.conduct_reasons());
  if v_bad is not null then raise exception 'Not a conduct heading: %', v_bad; end if;
  if p_venue = 'discord' and public.conduct_league_space(v_codes) is null then
    raise exception 'Pick at least one heading of Rule 7.7.';
  end if;
  if p_venue = 'ice' and public.conduct_league_space(v_codes) is not null then
    raise exception 'Conduct on the ice is not written under the headings of Rule 7.7; only Club abandonment may be kept.';
  end if;$b$]);

-- 6. self-checks
do $chk$
begin
  if (select string_agg(code || ':' || league_space, ',') from public.conduct_reasons())
     <> 'vulgar:true,slurs:true,inappropriate:true,spam:true,abandonment:false,other:true' then
    raise exception 'v5.16: conduct_reasons() is not the six headings in order';
  end if;
  if public.conduct_league_space(array['abandonment']) is not null
     or public.conduct_league_space(array['abandonment','spam']) <> array['spam']
     or public.conduct_league_space(null) is not null then
    raise exception 'v5.16: conduct_league_space() is wrong';
  end if;
  if public.conduct_reason_text(array['abandonment'], 'x') <> 'Club abandonment: x' then
    raise exception 'v5.16: conduct_reason_text does not label Club abandonment';
  end if;
  if not has_function_privilege('authenticated', 'public.conduct_reasons()', 'execute')
     or not has_function_privilege('anon', 'public.conduct_reasons()', 'execute')
     or has_function_privilege('authenticated', 'public.conduct_league_space(text[])', 'execute')
     or has_function_privilege('anon', 'public.conduct_league_space(text[])', 'execute') then
    raise exception 'v5.16: grants are not as meant';
  end if;
  if pg_get_functiondef('public._issue_suspension(uuid,text,integer,timestamptz,integer,text,text[],text,boolean,uuid)'::regprocedure)
       !~ 'conduct_league_space\(p_codes\) is not null or v_comonly'
     or pg_get_functiondef('public.extend_suspension(uuid,integer,integer,text,text[])'::regprocedure) !~ 'else venue end'
     or pg_get_functiondef('public.correct_suspension_venue(uuid,text,text[],text)'::regprocedure) !~ 'only Club abandonment may be kept' then
    raise exception 'v5.16: a door was not patched';
  end if;
end $chk$;

commit;
