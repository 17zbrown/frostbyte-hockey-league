-- v5.53 rehearsal for sql/2026-12-13-availability-notice-room-reap-v553.sql: one transaction on the live database, rolled
-- back by its closing raise. It runs as this text with :rooms replaced exactly as in the migration (the ids never enter the
-- repo). T0 runs the migration's guard against the sweep running now (the v5.52 build) and expects its refusal; the caught
-- refusal is safe because the closing raise still rolls the whole call back. Then the insert and $chk$ run as recorded
-- (the guard is not repeated: it refuses until the v5.53 sweep is deployed). The probes read the channel reads of
-- 2026-12-13 18:37 UTC (net._http_response 182011 to 182018, kept six hours), each naming its own room:
-- T1 every id is a message read from its own room; T2 each is the bot's single embed with no text, titled
-- "Availability in: " or "Availability updated: "; T3 each pairs with its own club_notices availability row (same room,
-- title and body, under 15 seconds apart), one to one; T4 the 163 other messages read from those rooms are left alone and
-- none is an availability notice; T5 one reap row. Nothing here reaches Discord: a sweep cannot read an uncommitted reap.
begin;
do $t0$
begin
  begin
    execute $g$do $guard$
begin
  if not exists (select 1 from public.job_hosts where fn = 'discord-sync')
     or exists (select 1 from public.job_hosts where fn = 'discord-sync' and (host <> 'edge' or edge_build is distinct from '79e037e3aefd')) then
    raise exception 'v5.53 guard: the discord-sync sweep on Edge is not the v5.53 build; deploy it before queueing messages';
  end if;
end $guard$;$g$;
    raise exception 'T0: the guard let the sweep running now through';
  exception when raise_exception then
    if sqlerrm not like 'v5.53 guard:%' then raise; end if;
  end;
end $t0$;
insert into public.app_config (key, value, updated_at)
values ('discord_reap', '{"roles":[],"channels":[],"messages":{:rooms}}', now());

do $chk$
declare v jsonb; n_rooms int; n_ids int; h text;
begin
  select value::jsonb into v from public.app_config where key = 'discord_reap';
  if v is null then raise exception 'v5.53 record check: discord_reap was not written'; end if;
  if jsonb_array_length(coalesce(v->'roles', '[]'::jsonb)) <> 0 or jsonb_array_length(coalesce(v->'channels', '[]'::jsonb)) <> 0 then
    raise exception 'v5.53 record check: a role or room is on the reap list';
  end if;
  if jsonb_typeof(v->'messages') <> 'object' then raise exception 'v5.53 record check: messages is not an object'; end if;
  select count(*) into n_rooms from jsonb_object_keys(v->'messages');
  if n_rooms <> 8 then raise exception 'v5.53 record check: % rooms, not 8', n_rooms; end if;
  /* every room on the list is a current club room */
  if exists (select 1 from jsonb_object_keys(v->'messages') k
              where not exists (select 1 from public.teams t where t.discord_channel_id = k)) then
    raise exception 'v5.53 record check: a room on the list is not a club room';
  end if;
  /* strings, never JSON numbers: a number loses digits in the sweep's JSON.parse, and Discord answers the wrong id with 404,
     which the reap counts as done (the v4.78b trap) */
  if exists (select 1 from jsonb_each(v->'messages') r where jsonb_typeof(r.value) <> 'array')
     or exists (select 1 from jsonb_each(v->'messages') r, jsonb_array_elements(r.value) e
                 where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[0-9]{17,20}$') then
    raise exception 'v5.53 record check: every message id must be a snowflake string';
  end if;
  select count(*), md5(string_agg(r.key || ':' || (e #>> '{}'), ',' order by r.key collate "C", (e #>> '{}') collate "C"))
    into n_ids, h
    from jsonb_each(v->'messages') r, jsonb_array_elements(r.value) e;
  if n_ids <> 511 then raise exception 'v5.53 record check: % ids, not 511', n_ids; end if;
  if h <> '4a7f348ade9bb2142a31bcb1e78aa0db' then
    raise exception 'v5.53 record check: the list is not the 511 availability notices read on 2026-12-13';
  end if;
end $chk$;
do $t$
declare v jsonb; n1 int; n2 int; n3 int; n3r int; n4 int; n4a int; n5 int; n_read int;
begin
  select value::jsonb into v from public.app_config where key = 'discord_reap';
  with lst as materialized (select r.key as ch, e #>> '{}' as mid from jsonb_each(v->'messages') r, jsonb_array_elements(r.value) e),
       rd as materialized (select x.content::jsonb->'channel'->>'id' as ch, m from net._http_response x, jsonb_array_elements(x.content::jsonb->'messages') m
               where x.id between 182011 and 182018 and x.status_code = 200)
  select count(*),
         count(*) filter (where rd.m->>'author' = 'Chel Gaming' and not (rd.m->>'viaWebhook')::boolean and coalesce(rd.m->>'content', '') = ''
                            and jsonb_array_length(rd.m->'embeds') = 1 and (rd.m->'embeds'->>0) ~ '^📅 Availability (in|updated): ')
    into n1, n2 from lst join rd on rd.ch = lst.ch and rd.m->>'id' = lst.mid;
  if n1 <> 511 then raise exception 'T1: % of the 511 ids are messages read from their own room', n1; end if;
  if n2 <> 511 then raise exception 'T2: % of the 511 are the bot''s single availability embed with no text', n2; end if;
  with lst as materialized (select r.key as ch, e #>> '{}' as mid from jsonb_each(v->'messages') r, jsonb_array_elements(r.value) e),
       rd as materialized (select x.content::jsonb->'channel'->>'id' as ch, m->>'id' as mid, (m->>'at')::timestamptz as at, m->'embeds'->>0 as emb
                from net._http_response x, jsonb_array_elements(x.content::jsonb->'messages') m where x.id between 182011 and 182018),
       cand as (select rd.*, split_part(substring(emb from 3), ' :: ', 1) as ttl, substring(emb from position(' :: ' in emb) + 4) as descr
                  from rd join lst using (ch, mid)),
       rows as materialized (select n.id, t.discord_channel_id as ch, n.title, n.body, n.posted_at from public.club_notices n join public.teams t on t.id = n.team_id
                 where n.kind = 'availability' and (n.title like 'Availability in: %' or n.title like 'Availability updated: %')),
       c2 as (select cand.*, (select r.body from rows r where r.ch = cand.ch and r.title = cand.ttl and starts_with(cand.descr, r.body)
                               order by length(r.body) desc limit 1) as body0 from cand),
       cn as (select c2.*, row_number() over (partition by ch, ttl, body0 order by at, mid) as k from c2),
       rn as (select rows.*, row_number() over (partition by ch, title, body order by posted_at, id) as k from rows),
       pr as (select cn.mid, rn.id from cn join rn on rn.ch = cn.ch and rn.title = cn.ttl and rn.body = cn.body0 and rn.k = cn.k
               where abs(extract(epoch from (rn.posted_at - cn.at))) < 15)
  select count(distinct mid), count(distinct id) into n3, n3r from pr;
  if n3 <> 511 or n3r <> 511 then raise exception 'T3: % ids pair with % notice rows, not 511 one to one', n3, n3r; end if;
  with lst as materialized (select r.key as ch, e #>> '{}' as mid from jsonb_each(v->'messages') r, jsonb_array_elements(r.value) e),
       rd as materialized (select x.content::jsonb->'channel'->>'id' as ch, m from net._http_response x, jsonb_array_elements(x.content::jsonb->'messages') m
               where x.id between 182011 and 182018)
  select count(*), count(*) filter (where not exists (select 1 from lst where lst.ch = rd.ch and lst.mid = rd.m->>'id')),
         count(*) filter (where not exists (select 1 from lst where lst.ch = rd.ch and lst.mid = rd.m->>'id') and (rd.m->'embeds'->>0) ~ 'Availability (in|updated): ')
    into n_read, n4, n4a from rd;
  if n_read <> 674 or n4 <> 163 or n4a <> 0 then raise exception 'T4: % read, % left alone, % of those an availability notice', n_read, n4, n4a; end if;
  select count(*) into n5 from public.app_config where key = 'discord_reap';
  if n5 <> 1 then raise exception 'T5: % reap rows', n5; end if;
end $t$;
do $v$ begin raise exception 'REHEARSAL OK: T0 T1 T2 T3 T4 T5'; end $v$;
