-- v5.44 rehearsal: the record's patch and self-checks byte for byte, between probes as anon and authenticated, in ONE
-- transaction ended by an uncaught raise (no exception handler anywhere), so everything rolls back. Run with execute_sql.
begin;
set local role anon;
select set_config('reh.t0', clock_timestamp()::text, true);
select set_config('reh.before_len', length(public.s2_league()::text)::text, true);
select set_config('reh.before_ms', round(extract(epoch from clock_timestamp() - current_setting('reh.t0')::timestamptz) * 1000)::text, true);
select set_config('reh.before_rows', (select jsonb_agg(jsonb_build_object('n', r->'number', 'has_key', r ? 'quota_min') order by (r->>'number')::int)
                                        from jsonb_array_elements(public.s2_league(2, array['seasons'])->'seasons') r)::text, true);
reset role;
do $patch$
declare v_def text := pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure); n int;
        a text := $a$
                  'draft_rounds', s.draft_rounds, 'playoff_min_gp', s.playoff_min_gp,
$a$;
        b text := $b$
                  'draft_rounds', s.draft_rounds, 'playoff_min_gp', s.playoff_min_gp,
                  /* v5.44: the season's roster minimums {F, D, G} from public.season_rules, the one figure every check
                     enforces (null where the season has none); the site keeps no copy of its own */
                  'quota_min', public.season_rules(s.id)->'quota_min',
$b$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.44: s2_league anchor found % times', n; end if;
  execute replace(v_def, a, b);
end $patch$;

-- self-checks
do $chk$
declare s2 uuid := (select id from public.seasons where number = 2); rows jsonb; v_bad int; d text;
begin
  if s2 is null then raise exception 'v5.44 check: Season 2 is missing'; end if;
  rows := public.s2_league(2, array['seasons'])->'seasons';
  if jsonb_typeof(rows) <> 'array' or jsonb_array_length(rows) < 2 then raise exception 'v5.44 check: the seasons section is %', rows; end if;
  -- every row carries the key, equal to season_rules for its season (JSON null where it has none)
  select count(*) into v_bad from jsonb_array_elements(rows) r
   where not (r ? 'quota_min')
      or r->'quota_min' is distinct from coalesce(public.season_rules((r->>'id')::uuid)->'quota_min', 'null'::jsonb);
  if v_bad > 0 then raise exception 'v5.44 check: % season rows disagree with season_rules (%)', v_bad, rows; end if;
  if (select r->'quota_min' from jsonb_array_elements(rows) r where (r->>'number')::int = 2) <> '{"F":6,"D":4,"G":1}'::jsonb then
    raise exception 'v5.44 check: Season 2 reads %', (select r->'quota_min' from jsonb_array_elements(rows) r where (r->>'number')::int = 2);
  end if;
  if (select r->'quota_min' from jsonb_array_elements(rows) r where (r->>'number')::int = 1) <> 'null'::jsonb then
    raise exception 'v5.44 check: Season 1 has minimums now';
  end if;
  d := pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure);
  if position('''quota_min'', public.season_rules(s.id)->''quota_min''' in d) = 0 or position('SECURITY DEFINER' in d) > 0
     or position('SET search_path TO ''''' in d) = 0 then
    raise exception 'v5.44 check: s2_league is not the patched INVOKER read with an empty search_path';
  end if;
end $chk$;
set local role anon;
select set_config('reh.t1', clock_timestamp()::text, true);
select set_config('reh.after_len', length(public.s2_league()::text)::text, true);
select set_config('reh.after_ms', round(extract(epoch from clock_timestamp() - current_setting('reh.t1')::timestamptz) * 1000)::text, true);
select set_config('reh.anon_rows', (select jsonb_agg(jsonb_build_object('n', r->'number', 'min', r->'quota_min') order by (r->>'number')::int)
                                      from jsonb_array_elements(public.s2_league(2, array['seasons'])->'seasons') r)::text, true);
select set_config('reh.anon_s1', (select jsonb_agg(jsonb_build_object('n', r->'number', 'min', r->'quota_min') order by (r->>'number')::int)
                                    from jsonb_array_elements(public.s2_league(1, array['seasons'])->'seasons') r)::text, true);
reset role;
set local role authenticated;
select set_config('reh.auth_rows', (select jsonb_agg(jsonb_build_object('n', r->'number', 'min', r->'quota_min') order by (r->>'number')::int)
                                      from jsonb_array_elements(public.s2_league(2, array['seasons'])->'seasons') r)::text, true);
reset role;
do $reh$ begin
  raise exception 'v5.44 REHEARSAL (rolled back): before: anon full read % chars in % ms, rows %; after: anon full read % chars in % ms; anon Season 2 read %; anon Season 1 read %; authenticated %',
    current_setting('reh.before_len'), current_setting('reh.before_ms'), current_setting('reh.before_rows'),
    current_setting('reh.after_len'), current_setting('reh.after_ms'), current_setting('reh.anon_rows'),
    current_setting('reh.anon_s1'), current_setting('reh.auth_rows');
end $reh$;
