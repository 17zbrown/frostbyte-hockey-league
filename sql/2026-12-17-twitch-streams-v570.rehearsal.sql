-- Ships as v5.70 (sql/2026-12-17-twitch-streams-v570.sql, Numbering); run as written for v5.67, kept as run.
-- v5.67 rehearsal: run on production 2026-12-17 as ONE statement (this DO block holds the whole migration body), ended by
-- an UNCAUGHT raise, so nothing was kept. The member probes ran as the role the site uses (authenticated,
-- request.jwt.claims). Result:
--   stored=17 malformed=0 live_now=0 live_without_channel=0 games_with_twitch_url=0 | check_valid=true anchor=1
--   only_anchor=true | grants anon=true authenticated=true | owner people=386/386 keyed=386 twitch=17 live=0 |
--   pulse_people_marks=1 | anon people=386 twitch=17 own_matches=true | member people=386 twitch=17
--   malformed:refused(23514) good:rows=1 kept=true clear:rows=1
-- (games.twitch_url is on no game and nothing writes it, so a member's own channel is the only stream source.)

do $reh$
declare
  out text := '';
  a text := $a$'platform', p.platform, 'banned', p.banned, 'deleted', p.deleted_at is not null)$a$;
  b text := $b$'platform', p.platform, 'banned', p.banned, 'deleted', p.deleted_at is not null, 'twitch', p.twitch, 'live', p.live)$b$;
  v_old text := pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure);
  v_new text; n int; m0 bigint; j jsonb; com uuid; live0 boolean;
begin
  -- 0. What is stored now (counts only: no member's channel goes into this record)
  out := out || ' stored=' || (select count(*) from public.profiles where twitch is not null)
             || ' malformed=' || (select count(*) from public.profiles where twitch is not null and twitch !~ '^[A-Za-z0-9_]{1,25}$')
             || ' live_now=' || (select count(*) from public.profiles where live)
             || ' live_without_channel=' || (select count(*) from public.profiles where live and twitch is null)
             || ' games_with_twitch_url=' || (select count(*) from public.games where twitch_url is not null);

  -- 1. The check (the record's part 1)
  execute 'alter table public.profiles drop constraint if exists profiles_twitch_login';
  execute $q$alter table public.profiles add constraint profiles_twitch_login check (twitch is null or twitch ~ '^[A-Za-z0-9_]{1,25}$')$q$;
  out := out || ' | check_valid=' || exists (select 1 from pg_constraint where conname = 'profiles_twitch_login'
                                              and conrelid = 'public.profiles'::regclass and convalidated);

  -- 2. The patch (the record's part 2)
  n := (length(v_old) - length(replace(v_old, a, ''))) / length(a);
  out := out || ' anchor=' || n;
  if n <> 1 then raise exception 'v5.67: the s2_league people anchor matched % times', n; end if;
  execute replace(v_old, a, b);
  v_new := pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure);
  out := out || ' only_anchor=' || (replace(v_new, b, a) = v_old);

  -- 3. The record's self-checks, printed
  out := out || ' | grants anon=' || (has_column_privilege('anon', 'public.profiles', 'twitch', 'SELECT')
                                       and has_column_privilege('anon', 'public.profiles', 'live', 'SELECT'))
             || ' authenticated=' || (has_column_privilege('authenticated', 'public.profiles', 'twitch', 'SELECT')
                                       and has_column_privilege('authenticated', 'public.profiles', 'live', 'SELECT'));
  j := public.s2_league(null, array['people']);
  out := out || ' | owner people=' || jsonb_array_length(j -> 'people') || '/' || (select count(*) from public.profiles)
             || ' keyed=' || (select count(*) from jsonb_array_elements(j -> 'people') e where e ? 'twitch' and e ? 'live')
             || ' twitch=' || (select count(*) from jsonb_array_elements(j -> 'people') e where e ->> 'twitch' is not null)
             || ' live=' || (select count(*) from jsonb_array_elements(j -> 'people') e where (e ->> 'live')::boolean);

  -- 4. The pulse carries a live flip: the first profiles write of this transaction marks the people domain (any member
  --    with a channel; every write below is rolled back)
  select id, live into com, live0 from public.profiles where twitch is not null and deleted_at is null order by id limit 1;
  if com is null then raise exception 'rehearsal: no member has a channel on file'; end if;
  select coalesce(max(id), 0) into m0 from public.live_marks;
  update public.profiles set live = not coalesce(live, false) where id = com;
  out := out || ' | pulse_people_marks=' || (select count(*) from public.live_marks where id > m0 and domain = 'people');
  update public.profiles set live = live0 where id = com;

  -- 5. anon reads the league
  execute 'set local role anon';
  j := public.s2_league(null, array['people']);
  execute 'reset role';
  out := out || ' | anon people=' || jsonb_array_length(j -> 'people')
             || ' twitch=' || (select count(*) from jsonb_array_elements(j -> 'people') e where e ->> 'twitch' is not null)
             || ' own_matches=' || coalesce((select e ->> 'twitch' from jsonb_array_elements(j -> 'people') e where (e ->> 'id')::uuid = com)
                                            = (select twitch from public.profiles where id = com), false);

  -- 6. That member, through the role the site uses: reads, a malformed channel, a good one, clearing it
  perform set_config('request.jwt.claims', json_build_object('sub', com, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  j := public.s2_league(null, array['people']);
  out := out || ' | member people=' || jsonb_array_length(j -> 'people')
             || ' twitch=' || (select count(*) from jsonb_array_elements(j -> 'people') e where e ->> 'twitch' is not null);
  begin
    update public.profiles set twitch = 'twitch.tv/some name' where id = com;
    out := out || ' malformed:ALLOWED!';
  exception when others then out := out || ' malformed:refused(' || sqlstate || ')'; end;
  begin
    update public.profiles set twitch = 'Some_Name17', live = false where id = com;
    get diagnostics n = row_count;
    out := out || ' good:rows=' || n || ' kept=' || coalesce((select twitch = 'Some_Name17' from public.profiles where id = com), false);
  exception when others then out := out || ' good:refused(' || sqlstate || ' ' || sqlerrm || ')'; end;
  begin
    update public.profiles set twitch = null, live = false where id = com;
    get diagnostics n = row_count;
    out := out || ' clear:rows=' || n;
  exception when others then out := out || ' clear:refused(' || sqlstate || ' ' || sqlerrm || ')'; end;
  execute 'reset role';

  raise exception 'REHEARSAL v5.67 (rolled back):%', out;
end
$reh$;
