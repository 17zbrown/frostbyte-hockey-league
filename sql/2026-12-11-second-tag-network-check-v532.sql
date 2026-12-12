-- v5.32 (2026-12-11): the second-tagging network check (Rule 1.1). Commissioner, 2026-12-10: "set up the second tag
-- tracking and send alerts to the staff notifications." Their idea of 2026-12-05: compare the network of a member signing
-- up for the first time with the networks of the members already in the league, as LeagueGaming does (Xbox, PSN and EA
-- never expose a console's address, so the website's sign-ins are the evidence). Commissioner, 2026-12-10, on consent:
-- "Can we build into our standard privacy policy so we do not have to have people manually click an agree button?" So a
-- line on the sign-up form accepts the rulebook and the Privacy page, with no checkbox. Commissioner, 2026-12-11,
-- verbatim: remove the "including the network check for second accounts", so that line names no part of the check.
-- Commissioner, 2026-12-11: "Make sure the second tag check is togglable on and off in the control center. Push it
-- silently when ready and do not mention any checker except in the privacy policy page." So the Privacy page alone
-- describes the check (Rule 1.1 and the Your data panel do not), the Control Center's System tab holds its switch (part 2,
-- network_check_switch), and no changelog names it. The reports to #staff-notifications stay: asked again that day,
-- "Yes, keep them". Commissioner, 2026-12-10, on cost and exit: "is this going to significantly increase any supabase or
-- netlify usage i will need to pay for and will it be easy to turn off/remove if needed?" So it is one small database job
-- (no Netlify, no Edge Function), it has an off switch, and tools/sql/network-check-remove.sql takes it out completely.
-- (Built as v5.27, renumbered v5.28 when Utah took 5.27, rehearsed as v5.31 (runs A to C below), and renumbered v5.32
-- when the Season page fix took 5.31 that evening. A renumber changes only version labels: in comments, in messages
-- and in the version the switch writes to its audit detail. Nothing was applied before it shipped as v5.32.)
--
-- What it does:
--   1. public.network_marks: one row per member and network, holding an HMAC-SHA256 of the network keyed by a Vault
--      secret made here (network_check_key). The address itself is never stored, and nothing reads the table through the
--      API: RLS on, every privilege revoked (grant audit check 13). It has no foreign key to profiles, on purpose: the key
--      would lock profiles, the site's most-read table, here and in the removal; step a deletes the marks of a deleted
--      account within a minute instead.
--   2. public._network_mark(ip, key): the one definition of a network (an IPv4 address; an IPv4-mapped IPv6 address read
--      as its IPv4 address; otherwise the /64 of an IPv6 address), its keyed hash, and whether it is a shared exit.
--   3. public.network_check_sweep(), every minute (pg_cron network-check):
--      a. deletes each mark one (1) year after the last sighting it records, and the pair claims with it (the rule's
--         promise), and the marks of a deleted account; then tells the commissioners when a member named in an earlier
--         #staff-notifications report has since joined league staff (they can read that post now, so it should come
--         down). Both run even while the check is paused;
--      b. stops there while app_config network_check_enabled is off (the house switch, as signup_reminder_enabled:
--         "off", "0", "false", "no" or "paused" pause it; unset means on; the Control Center sets it, part 2);
--      c. reads auth.sessions and never writes it: Supabase Auth keeps each session's client address in
--         auth.sessions.ip and rewrites it at every sign-in and token refresh (refreshed_at, and updated_at with it: 443 of
--         443 refreshed sessions on 2026-12-10), so the sessions touched since the window opened give the networks
--         members use the site from while signed in;
--      d. compares each member signing up for a season for the first time (their first-ever registration is in an
--         upcoming or active season) with every other member, and reports each pair that shares a network once: to
--         #staff-notifications through notify_staff_ch, or, when either account is a staffer or a commissioner, to the
--         commissioners alone (a site notification, the two members left out), because a report naming a staffer would
--         reach that staffer. "Strong": two or more shared networks, or either account banned or suspended; a pair first
--         reported as a check is reported once more when it turns strong. "Strong" counts only networks whose recorded
--         periods of use (each member's first to last sighting there) come within seven (7) days of each other, so
--         carrier addresses met months apart do not add up when each member met them in one stretch. At most three (3)
--         reports a minute, strong first (the rest wait, unclaimed, for the next run): pg_net never retries, and a post
--         Discord turned away would leave its claim behind. Each report runs in its own block: one that fails is written
--         for the watchdog and the others still go out. A channel report waits, unclaimed, while no staff hook is set
--         (notify_staff_ch would post nothing). A network held by five (5) or more members is left out;
--      e. tells the commissioners (a site notification, each at most every six hours) when members signed in during the
--         last two hours and nothing was recorded for them, or when a network holds five or more members: the two ways
--         the check could go wrong without an error (Supabase Auth storing no address, or one address for everyone).
--      The deletions, the staff check, steps c, d and e and each report run in their own block, so one failing part never
--      undoes another: a failure is written to app_config rl_network-check_result (ok false), which automation_watchdog
--      section 2 reports at most every six hours, and the next clean run writes ok true once.
--   4. public.network_check_signup(), after every insert or update on season_registrations: when a member files or
--      changes their own sign-up, it records the network of the very session they file it from (the token's session_id
--      names the auth.sessions row). A second account signed in, signed up and signed out between two sweeps is recorded
--      all the same. It never refuses a sign-up: an error goes to app_config rl_network-check-signup_result, which
--      watchdog section 2 reports, and the sign-up goes on (the house rule of trg_registration_overall).
--   5. network-check joins both automation_watchdog lists: jobs that stopped running (section 4) and jobs the database
--      depends on that went missing or were switched off (section 4b). A run that fails is reported by section 3.
--   6. public.network_check_switch(p_on), in part 2: the Control Center's switch (System tab), commissioners only
--      (is_commissioner() reads the ban). With no argument it reads the switch; with one it sets it first. Off is the
--      pause statement of tools/sql/network-check-remove.sql (the switch off and the window start cleared together); on
--      sets the switch and opens the window at that moment, so the sign-up capture records at once. Each change writes an
--      admin_audit row that only the commissioners read (part 2b: the admin_audit read policy and staff_activity() keep
--      a row whose detail names the commissioners as its audience from staff); a repeat writes none.
--
-- Why a sweep and not a trigger on auth.sessions: postgres may create and drop such a trigger (Supabase grants it through
-- supautils.drop_trigger_grants), but its body would run inside every sign-in and token refresh, where an error the body
-- cannot catch (a cancel) or a Supabase Auth schema change becomes a failed sign-in. The sweep keeps league code out of
-- Supabase Auth: it only reads auth.sessions. (The first draft, never applied, said the trigger could not be removed; the
-- 2026-12-10 design review showed that was wrong.)
-- The sign-up capture (part 5) is a trigger too, but on the league's own table and outside Supabase Auth: it runs only
-- when a member files a sign-up, and it can never refuse one.
-- shortcut: a session signed in and signed out between two sweeps (a minute apart) with no sign-up in it is never seen,
-- because signing out deletes the session row; revisit if Supabase Auth ever hands sign-in events to the database, or if
-- a confirmed second account turns out to have been missed this way.
--
-- Traps (from the read-only map of 2026-12-10 and the design review of 2026-12-11):
--   - Recording starts here: network_check_since is the install time, and a session last touched before it is never
--     read (its address was collected before any notice). A member's next visit or token refresh records them.
--   - Pause with the Control Center switch (part 2) or the one statement in tools/sql/network-check-remove.sql: each
--     turns the switch off and clears network_check_since together. Switched on in the Control Center, the window opens
--     at that moment; resumed by hand, the first run after the resume opens it. Either way nothing signed in during a
--     pause is ever recorded. A hand edit of the switch alone, off and back on between two runs, records as if it was
--     never paused (a run clears the window start only when it sees the pause).
--   - Shared exits: one provider's registered address space, which strangers share, is kept as relay and never compared
--     (part 3 lists it). The list is deliberately wider than the provider's published list, whose exits are not all in
--     it, so never "sync" it with that page. Other shared exits and carrier NAT are not recognized: a report is a lead,
--     not a finding. (The repository is public and the commissioner's ruling of 2026-12-11 names the check on the
--     Privacy page alone, so this prose does not explain the list.)
--   - An IPv4-mapped IPv6 address (::ffff:a.b.c.d) is read as its IPv4 address; its /64 would be the same for everyone.
--   - Two sessions of one member on one network in a single run are grouped first: ON CONFLICT DO UPDATE may not touch
--     the same row twice in one statement.
--   - Errors reach Discord: section 2 (a failed step) and section 3 (a failed run, held back six hours per job) post the
--     error text to the watchdog's hook, which is #software-updates while discord_ops_webhook is unset. Nothing here
--     turns text into an address (the mapped form is read by arithmetic), so no error quotes one, and a failed report
--     is written without its pair, so no error names one.
--   - Pause with the switch, never with Supabase's Cron toggle: the job sits in section 4b, which reports an inactive or
--     unscheduled network-check every six hours. Deleting the switch row turns the check back on (unset means on).
--   - Apply this file only after the Privacy page and the sign-up line are live (live_pulse names the build) and open
--     tabs have had a few minutes to update: the notice comes before anything is recorded. Until then the Control
--     Center's switch says it could not be read (network_check_switch does not exist yet).
--   - Apply it early in a quarter hour: automation_watchdog runs at :00, :15, :30 and :45, and a network-check that has
--     not run yet reads to section 4 as a job that stopped (one false alarm).
--   - Every lock this file takes waits at most five seconds (lock_timeout): the trigger locks season_registrations
--     against writes until the commit, a busy table on the last day of sign-ups. Nothing here locks profiles.
--   - A member's token names its session (session_id) and its member (sub). auth.uid() is the member only on their own
--     requests: an office edit of someone's sign-up, a job or the bot records nothing.
--   - notify_staff_ch runs a report through _pillify, which turns every whole word matching a linked member's gamertag
--     into that member's mention. On 2026-12-11 all 364 profiles had a Discord link (so _mention always gives a mention)
--     and no gamertag was a word of the report text.
-- shortcut: a gamertag that is a word of the report text ("lead", "check") would add its member to every report; revisit
-- if a profile without a Discord link appears or a gamertag becomes such a word (the rehearsal's T7 catches it then).
--   - Reports stay in the #staff-notifications history, so a member named there who later joins league staff could read
--     the post: the sweep's staff check tells the commissioners, once per member and report, to delete it.
--   - A commissioner's site notifications stay with them after they leave office.
--   - The switch's admin_audit rows say "audience": "commissioners" in their detail, and part 2b keeps such a row from
--     staff. They stay after a removal, still hidden: the removal script leaves part 2b in place.
-- shortcut: step a deletes the marks of an account whose profiles row is gone; a deletion that keeps the row (a
-- tombstone) must delete the member's network_marks itself, or the Privacy page's promise breaks; revisit when the
-- member delete tool (in build on 2026-12-11) or any other deletion that keeps the profiles row ships.
-- shortcut: the Season 1 backup site (chelgamingleague-classic.netlify.app, a frozen hand deploy of December 6, unlisted
-- and noindex) still shows the Privacy page of July 16, and a member signed in there is swept like any other session;
-- revisit by rebuilding and redeploying it from main (the swap runbook, section 3) if members are ever sent there.

-- every lock below waits at most five seconds: season_registrations (the trigger) is busy
select set_config('lock_timeout', '5s', true);

-- ===================================================================================================== part 1: the marks
create table public.network_marks (
  profile_id uuid not null,   -- no foreign key, on purpose: it would lock profiles; the sweep deletes orphans (step a)
  mark       bytea not null,
  relay      boolean not null default false,
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  primary key (profile_id, mark)
);
create index network_marks_mark on public.network_marks (mark);
alter table public.network_marks enable row level security;
revoke all on table public.network_marks from public, anon, authenticated, service_role;
comment on table public.network_marks is
  'v5.32 (Rule 1.1): HMAC-SHA256 (Vault network_check_key) of each network a member used the site from while signed in, never the address; '
  'relay = a shared exit, never compared; deleted one year after last_seen, or within a minute of its profile (no foreign key), '
  'by public.network_check_sweep()';

-- ======================================================================================== part 2: the key and the switch
do $v$
begin
  if not exists (select 1 from vault.secrets where name = 'network_check_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'network_check_key',
      'v5.32: the HMAC key of public.network_marks (Rule 1.1 network check); it never leaves the database');
  end if;
end $v$;
insert into public.app_config(key, value) values ('network_check_enabled', 'on') on conflict (key) do nothing;
-- the window opens now, whatever an earlier value said (no sighting from before the notice); a pause set early is kept
insert into public.app_config(key, value) values ('network_check_since', now()::text)
  on conflict (key) do update set value = excluded.value, updated_at = now();

-- the Control Center's switch (System tab): commissioners only; off is the pause statement, on lets the next run reopen
create or replace function public.network_check_switch(p_on boolean default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
set lock_timeout to '5s'
as $fn$
/* v5.32 (commissioner, 2026-12-11: "Make sure the second tag check is togglable on and off in the control center"): the
   Control Center's switch (js/pages/control.js, the System tab). Commissioners only: is_commissioner() reads the ban.
   With no argument it reads the switch; with one it sets it first. Off is the pause statement of
   tools/sql/network-check-remove.sql: the switch off and the window start cleared together, so nothing signed in during
   the pause is ever read. On sets the switch and opens the window at that moment itself, so the sign-up capture records
   at once (it records nothing while the window start is empty, and the sweep would set it only at its next run; review,
   2026-12-11), and a window start a racing sweep wrote during the pause is replaced. Each change writes an admin_audit
   row for the commissioners alone (detail audience commissioners, part 2b); asking for the state it is already in writes
   nothing. Returns {"enabled": boolean}, read as the sweep reads the switch ("off", "0", "false", "no" or "paused" pause
   it; unset means on). */
declare v_was text; v_on boolean;
begin
  if not public.is_commissioner() then
    raise exception 'commissioners only' using errcode = '42501';
  end if;
  select lower(btrim(a.value)) into v_was from public.app_config a where a.key = 'network_check_enabled';
  v_on := v_was is null or v_was not in ('off', '0', 'false', 'no', 'paused');
  if p_on is not null and p_on <> v_on then
    insert into public.app_config(key, value) values ('network_check_enabled', case when p_on then 'on' else 'off' end)
      on conflict (key) do update set value = excluded.value, updated_at = now();
    if p_on then
      insert into public.app_config(key, value) values ('network_check_since', now()::text)
        on conflict (key) do update set value = excluded.value, updated_at = now();
    else
      update public.app_config set value = '', updated_at = now() where key = 'network_check_since' and value <> '';
    end if;
    insert into public.admin_audit (actor, action, target_type, target_id, detail)
      values (auth.uid(), case when p_on then 'network_check_on' else 'network_check_off' end, 'app_config',
              'network_check_enabled', jsonb_build_object('from', v_was, 'version', '5.32', 'audience', 'commissioners'));
    v_on := p_on;
  end if;
  return jsonb_build_object('enabled', v_on);
end
$fn$;
revoke all on function public.network_check_switch(boolean) from public, anon, authenticated;
grant execute on function public.network_check_switch(boolean) to authenticated;

-- ======================================================================== part 2b: audit rows for the commissioners alone
-- Every staffer reads admin_audit (the "office reads audit" policy, v5.03) and staff_activity() lists its newest rows on
-- the Staff Desk's Recent activity, so without this a staffer would read each pause of the check, and when the league
-- records nothing (review, 2026-12-11). A row whose detail says "audience": "commissioners" is the commissioners' alone
-- from here: both readers keep the v5.03 rule (no row of a manager-routed request) and gain this one; commissioners
-- still read every row. s2_desk() reads the table as its caller, so the policy covers its audit list too;
-- staff_directory() shows only when each office member last wrote a row, never what the row says. The policy is replaced
-- only if it is still exactly the v5.03 one, and staff_activity is patched by one exact anchor, asserted to match once.
do $p$
declare v_qual text;
begin
  select p.qual into v_qual from pg_policies p
   where p.schemaname = 'public' and p.tablename = 'admin_audit' and p.policyname = 'office reads audit' and p.cmd = 'SELECT';
  if replace(coalesce(v_qual, ''), 'public.', '') <> '(( SELECT is_commissioner() AS is_commissioner) OR (( SELECT is_staff() AS is_staff) AND (NOT jsonb_path_exists(COALESCE(detail, ''{}''::jsonb), ''$.**?(@."route" == "manager")''::jsonpath))))' then
    raise exception 'v5.32: the "office reads audit" policy is not the v5.03 one: %', v_qual;
  end if;
end $p$;
alter policy "office reads audit" on public.admin_audit
  using ((select public.is_commissioner())
         or ((select public.is_staff())
             and not jsonb_path_exists(coalesce(detail, '{}'::jsonb), '$.** ? (@.route == "manager")')
             and coalesce(detail ->> 'audience', '') <> 'commissioners'));
do $sa$
declare v_old text; v_now text; n int;
  a text := 'where public.is_commissioner() or not jsonb_path_exists(coalesce(a0.detail, ''{}''::jsonb), ''$.** ? (@.route == "manager")'')';
  b text := 'where public.is_commissioner() or (not jsonb_path_exists(coalesce(a0.detail, ''{}''::jsonb), ''$.** ? (@.route == "manager")'')'
         || ' and coalesce(a0.detail ->> ''audience'', '''') <> ''commissioners'' /* v5.32: no row for the commissioners alone */)';
begin
  v_old := pg_get_functiondef('public.staff_activity(integer)'::regprocedure);
  n := (length(v_old) - length(replace(v_old, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.32: the staff_activity row filter anchor matched % times', n; end if;
  execute replace(v_old, a, b);
  v_now := pg_get_functiondef('public.staff_activity(integer)'::regprocedure);
  if replace(v_now, b, a) <> v_old then
    raise exception 'v5.32: staff_activity changed by more than its row filter';
  end if;
end $sa$;

-- ===================================================================================== part 3: what a network is
create or replace function public._network_mark(p_ip inet, p_key text, out mark bytea, out relay boolean)
language sql
immutable
strict
set search_path to ''
as $fn$
/* v5.32 (Rule 1.1): the one definition of a network, shared by the sweep and the sign-up capture. An IPv4 address is its
   own network. An IPv4-mapped IPv6 address (::ffff:a.b.c.d) is read as its IPv4 address, by arithmetic (no text is turned
   into an address, so no error can quote one): its /64 would be the same for everyone. Any other IPv6 address counts by
   its /64. mark = HMAC-SHA256 of that text under the Vault key, so the address is never kept.
   relay = one provider's registered address space, exits strangers share. The list is wider than the provider's
   published list on purpose, because its exits are not all published: never "sync" it with that page. */
  select extensions.hmac(case when family(n.addr) = 4 then host(n.addr) else network(set_masklen(n.addr, 64))::text end,
                         p_key, 'sha256'),
         n.addr <<= any (array['173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22',
           '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22',
           '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/12', '172.64.0.0/13', '131.0.72.0/22',
           '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32',
           '2a06:98c0::/29', '2c0f:f248::/32', '2a09:bac0::/29']::inet[])
    from (select case when p_ip <<= '::ffff:0:0/96'::inet then '0.0.0.0'::inet + (p_ip - '::ffff:0.0.0.0'::inet)
                      else p_ip end as addr) n
$fn$;
revoke all on function public._network_mark(inet, text) from public, anon, authenticated;

-- ============================================================================================== part 4: the sweep
create or replace function public.network_check_sweep()
returns integer
language plpgsql
security definer
set search_path to ''
set lock_timeout to '5s'
as $fn$
/* v5.32 (Rule 1.1): the second-tagging network check, every minute (pg_cron network-check). Records the networks members
   use the site from while signed in, as keyed hashes; compares members signing up for a season for the first time with
   every other member; reports each pair once (discord_post_log 'second_tag') and once more if it turns strong
   ('second_tag_strong'). League staff are told in #staff-notifications ('second_tag_channel' remembers which reports went
   there); a pair with a staffer or a commissioner in it goes to the commissioners alone. The deletions, the staff check,
   steps c, d and e and each report run in their own block: a part that fails is written to rl_network-check_result (ok
   false; automation_watchdog section 2 reports it at most every six hours) and the other parts still run; the next clean
   run writes ok true once. Returns the reports sent. */
declare
  r record; v_sent int := 0; v_tries int := 0; v_held int := 0; v_hook boolean; v_n int; v_first boolean; v_ref text;
  v_an text; v_bn text; v_title text; v_body text; v_errors text[] := '{}'; v_ok text;
  v_switch text; v_since timestamptz; v_key text; v_missing int; v_crowded int; v_most int; v_prev timestamptz; v_wd jsonb;
begin
  -- a) one (1) year after the last sighting it records, a mark is deleted, and the pair claims with it (Rule 1.1); the
  --    marks of a deleted account go within a minute (no foreign key: it would lock profiles, the site's most-read
  --    table). This runs while the check is paused too
  begin
    delete from public.network_marks where last_seen < now() - interval '1 year';
    delete from public.network_marks m where not exists (select 1 from public.profiles p where p.id = m.profile_id);
    delete from public.discord_post_log
     where kind in ('second_tag', 'second_tag_strong', 'second_tag_channel', 'second_tag_staffed')
       and posted_at < now() - interval '1 year';
  exception when others then
    v_errors := v_errors || ('deletions: ' || sqlerrm);
  end;

  -- the staff check: a member named in an earlier #staff-notifications report who has since joined league staff can read
  -- that post, so the commissioners are told once per member and report, to delete it. Both members of the pair are left
  -- out (review, 2026-12-11: a commissioner named in the report, beside the staffer, must not be sent it). This runs while
  -- the check is paused too
  -- shortcut: the channel claim, and with it this notice, lasts one year while the Discord post stays, and the notice
  -- trails the appointment by up to a minute; revisit if a report must come down before a member joins league staff
  begin
    for r in
      select c.ref, c.posted_at, p.id, o.id as other_id,
             coalesce(nullif(p.gamertag, ''), nullif(p.display_name, ''), 'a member') as nm,
             coalesce(nullif(o.gamertag, ''), nullif(o.display_name, ''), 'a member') as other
        from public.discord_post_log c
        -- the ids compared as text: a ref that is not two ids (another kind's, or written by hand) never stops the check,
        -- whatever order the planner reads the conditions in
        join public.profiles p on p.id::text in (split_part(c.ref, ':', 1), split_part(c.ref, ':', 2))
        left join public.profiles o on o.id::text in (split_part(c.ref, ':', 1), split_part(c.ref, ':', 2))
                                   and o.id <> p.id
       where c.kind = 'second_tag_channel' and p.role::text in ('staff', 'commissioner')
    loop
      insert into public.discord_post_log(kind, ref) values ('second_tag_staffed', r.id::text || '|' || r.ref) on conflict do nothing;
      get diagnostics v_n = row_count;
      if v_n = 1 then
        perform public.notify_commissioners(array_remove(array[r.id, r.other_id], null), 'flag', 'Second-tagging report names a staff member',
          r.nm || ' is named, with ' || r.other || ', in a second-tagging report posted to #staff-notifications on '
          || to_char(r.posted_at at time zone 'America/New_York', 'FMMonth FMDD, YYYY')
          || ', before they joined league staff, and can read it there now. Delete that post (Rule 1.1).', 'automations', null);
      end if;
    end loop;
  exception when others then
    v_errors := v_errors || ('staff check: ' || sqlerrm);
  end;

  -- b) the off switch: paused records nothing and reports nothing, and the window reopens at the resume
  select lower(btrim(a.value)) into v_switch from public.app_config a where a.key = 'network_check_enabled';
  if v_switch in ('off', '0', 'false', 'no', 'paused') then
    update public.app_config set value = '', updated_at = now() where key = 'network_check_since' and value <> '';
  else
    -- a window start that will not read (a hand edit) reopens the window now: that only narrows what is recorded
    begin
      select nullif(btrim(a.value), '')::timestamptz into v_since from public.app_config a where a.key = 'network_check_since';
    exception when others then
      v_since := null;
      v_errors := v_errors || ('window start: ' || sqlerrm);
    end;
    if v_since is null then
      v_since := now();
      insert into public.app_config(key, value) values ('network_check_since', v_since::text)
        on conflict (key) do update set value = excluded.value, updated_at = now();
    end if;

    -- c) the networks of the sessions touched since the window opened (auth.sessions is read, never written)
    begin
      select s.decrypted_secret into v_key from vault.decrypted_secrets s where s.name = 'network_check_key';
      if v_key is null then raise exception 'v5.32: the network check key is missing from Vault'; end if;
      insert into public.network_marks as m (profile_id, mark, relay, first_seen, last_seen)
      select g.user_id, g.mark, g.relay, g.first_seen, g.last_seen
        from (select x.user_id, nm.mark, bool_or(nm.relay) as relay, min(x.seen) as first_seen, max(x.seen) as last_seen
                from (select s.user_id, s.ip,
                             /* refreshed_at too (stored as UTC, no zone): updated_at moves at a refresh only as a side
                                effect of how Supabase Auth saves, and a sighting should not hang on that */
                             greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'UTC') as seen
                        from auth.sessions s
                       where s.ip is not null
                         and greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'UTC')
                             > greatest(v_since, now() - interval '1 day')
                         and exists (select 1 from public.profiles p where p.id = s.user_id)) x
                cross join lateral public._network_mark(x.ip, v_key) nm
               group by x.user_id, nm.mark) g
       -- a sighting within the hour of the one on record writes nothing, so a quiet minute takes no lock
       where not exists (select 1 from public.network_marks o
                          where o.profile_id = g.user_id and o.mark = g.mark and o.last_seen >= g.last_seen - interval '1 hour')
      on conflict (profile_id, mark) do update set last_seen = excluded.last_seen
        where m.last_seen < excluded.last_seen;
    exception when others then
      v_errors := v_errors || ('recording: ' || sqlerrm);
    end;

    -- d) members signing up for a season for the first time against every other member
    begin
      -- the staff channel's hooks as notify_staff_ch reads them (the casework hook, else the general staff hook): with
      -- neither set it posts nothing and raises nothing, so a channel report waits unclaimed rather than claimed unsent
      v_hook := exists (select 1 from public.app_config a
                         where a.key in ('discord_staff_casework_webhook', 'discord_staff_webhook') and coalesce(a.value, '') <> '');
      for r in
        with newcomer as (
          select distinct g.profile_id
            from public.season_registrations g
            join public.seasons s on s.id = g.season_id and s.status in ('upcoming', 'active')
           where not exists (select 1 from public.season_registrations o join public.seasons so on so.id = o.season_id
                              where o.profile_id = g.profile_id and so.number < s.number)
             and not exists (select 1 from public.season_registration_removals x join public.seasons sx on sx.id = x.season_id
                              where x.profile_id = g.profile_id and sx.number < s.number)),
        -- a network five (5) or more members hold is a public exit (a campus, a venue, a VPN), or Supabase recording one
        -- address for everyone: it proves nothing about two accounts, so it is never compared (step e tells the office)
        crowded as (
          select c.mark from public.network_marks c group by c.mark having count(*) >= 5),
        pair as (
          select least(m1.profile_id, m2.profile_id) as a, greatest(m1.profile_id, m2.profile_id) as b,
                 count(distinct m1.mark)::int as shared,
                 -- networks whose recorded periods of use (each member's first to last sighting there) come within seven
                 -- (7) days of each other: carrier addresses met months apart do not add up when each was met in one stretch
                 -- shortcut: one first and last sighting per member and network, so one carrier exit met twice months
                 -- apart spans everything between; revisit if staff see strong reports for members who share only
                 -- phone-carrier networks (keep the days seen instead)
                 count(distinct m1.mark) filter (where m1.first_seen <= m2.last_seen + interval '7 days'
                                                   and m2.first_seen <= m1.last_seen + interval '7 days')::int as near
            from public.network_marks m1
            join public.network_marks m2 on m2.mark = m1.mark and m2.profile_id <> m1.profile_id and not m2.relay
           where not m1.relay and m1.profile_id in (select n.profile_id from newcomer n)
             and m1.mark not in (select c.mark from crowded c)
           group by 1, 2)
        select p.a, p.b, p.shared,
               coalesce(p.near >= 2 or pa.banned or pb.banned or public.is_suspended(p.a) or public.is_suspended(p.b), false) as strong,
               p.a in (select n.profile_id from newcomer n) as a_new, p.b in (select n.profile_id from newcomer n) as b_new,
               pa.role::text in ('staff', 'commissioner') or pb.role::text in ('staff', 'commissioner') as office,
               coalesce(nullif(pa.gamertag, ''), nullif(pa.display_name, ''), 'a member') as a_name,
               coalesce(nullif(pb.gamertag, ''), nullif(pb.display_name, ''), 'a member') as b_name,
               coalesce(pa.banned, false) as a_banned, coalesce(pb.banned, false) as b_banned,
               public.is_suspended(p.a) as a_susp, public.is_suspended(p.b) as b_susp
          from pair p join public.profiles pa on pa.id = p.a join public.profiles pb on pb.id = p.b
         order by strong desc, a, b
      loop
        -- at most three (3) reports a run, strong first: pg_net never retries, so a burst Discord turned away would leave
        -- claims with no post behind them; the rest wait, unclaimed, for the next minute. At most ten (10) attempts, so
        -- pairs that keep failing cannot hold a run open
        exit when v_sent >= 3 or v_tries >= 10;
        v_ref := r.a::text || ':' || r.b::text;
        -- a pair already told (and already told strong, if it is strong now) is passed over without counting an attempt
        continue when exists (select 1 from public.discord_post_log c where c.kind = 'second_tag' and c.ref = v_ref)
                  and (not r.strong
                       or exists (select 1 from public.discord_post_log c where c.kind = 'second_tag_strong' and c.ref = v_ref));
        if not r.office and not v_hook then v_held := v_held + 1; continue; end if;
        v_tries := v_tries + 1;
        -- each report in its own block: one that fails rolls back its own claims and post and is written for the
        -- watchdog without the pair (the watchdog's hook is no staff channel), and the pairs after it still go out
        begin
          insert into public.discord_post_log(kind, ref) values ('second_tag', v_ref) on conflict do nothing;
          get diagnostics v_n = row_count;
          v_first := v_n = 1;
          if r.strong then
            insert into public.discord_post_log(kind, ref) values ('second_tag_strong', v_ref) on conflict do nothing;
            get diagnostics v_n = row_count;
          end if;
          if not v_first and not (r.strong and v_n = 1) then continue; end if;

          -- the office path names members by gamertag in a site notification; the staff channel by mention
          v_an := case when r.office then r.a_name else public._mention(r.a) end;
          v_bn := case when r.office then r.b_name else public._mention(r.b) end;
          v_title := 'Second-tagging check' || case when not v_first then ', now strong' when r.strong then ', strong' else '' end;
          v_body := v_an || ' and ' || v_bn || ' share '
            || case when r.shared = 1 then 'a sign-in network' else r.shared || ' sign-in networks' end || ' on the website. '
            || case when r.a_new and r.b_new then 'Both are signing up for a season for the first time.'
                    when r.a_new then v_an || ' is signing up for a season for the first time.'
                    else v_bn || ' is signing up for a season for the first time.' end
            || case when r.a_banned then ' ' || v_an || ' is banned.' when r.a_susp then ' ' || v_an || ' is suspended.' else '' end
            || case when r.b_banned then ' ' || v_bn || ' is banned.' when r.b_susp then ' ' || v_bn || ' is suspended.' else '' end
            || ' A match is a lead, not a finding (Rule 1.1).';
          if r.office then
            -- shortcut: notify_commissioners leaves the pair out, so a pair holding every unbanned commissioner reaches no
            -- one and is still claimed; revisit if the league has fewer than three commissioners
            perform public.notify_commissioners(array[r.a, r.b], 'flag', v_title,
              v_body || ' Sent to the commissioners alone, because one of them is on league staff or is a commissioner.', 'users', null);
          else
            perform public.notify_staff_ch(null, '**' || v_title || '**: ' || v_body, false);
            -- the channel keeps its posts: the staff check tells the commissioners if either member later joins league staff
            insert into public.discord_post_log(kind, ref) values ('second_tag_channel', v_ref) on conflict do nothing;
          end if;
          v_sent := v_sent + 1;
        exception when others then
          v_errors := v_errors || ('report: ' || sqlerrm);
        end;
      end loop;
      if v_held > 0 then
        v_errors := v_errors || ('reports: no staff webhook is set, so ' || v_held || ' staff report'
                                 || case when v_held = 1 then ' waits' else 's wait' end || ' unclaimed');
      end if;
    exception when others then
      v_sent := 0;   -- the block's claims, posts and notices rolled back with it, so the next run sends them
      v_errors := v_errors || ('reports: ' || sqlerrm);
    end;

    -- e) the two ways the check could go wrong without an error
    begin
      -- members signed in during the last two hours with nothing recorded: Supabase Auth stopped giving the address
      select count(*) into v_missing
        from (select s.user_id, greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'UTC') as seen
                from auth.sessions s
               where exists (select 1 from public.profiles p where p.id = s.user_id)) x
       where x.seen > greatest(v_since, now() - interval '2 hours') and x.seen < now() - interval '10 minutes'
         and not exists (select 1 from public.network_marks m
                          where m.profile_id = x.user_id and m.last_seen >= x.seen - interval '65 minutes');
      if v_missing > 0 then
        select nullif(a.value, '')::timestamptz into v_prev from public.app_config a where a.key = 'wd_network_check';
        if v_prev is null or now() - v_prev >= interval '6 hours' then
          perform public.notify_commissioners(null, 'flag', 'Network check not recording',
            'The second-tagging network check (Rule 1.1) recorded nothing for ' || v_missing || ' sign-in'
            || case when v_missing = 1 then '' else 's' end || ' of the last two hours.', 'automations', null);
          insert into public.app_config(key, value) values ('wd_network_check', now()::text)
            on conflict (key) do update set value = excluded.value, updated_at = now();
        end if;
      end if;

      -- networks five (5) or more members hold, relay ones too (a relay address recorded for everyone would make every
      -- mark a relay and the check compare nothing): told when there are more of them or a bigger one, at most every six
      -- hours, and remembered smaller as marks expire, so the next growth is told again
      select count(*), coalesce(max(c.n), 0) into v_crowded, v_most
        from (select count(*) as n from public.network_marks group by mark having count(*) >= 5) c;
      select nullif(a.value, '')::jsonb into v_wd from public.app_config a where a.key = 'wd_network_check_crowded';
      if v_crowded > 0 and (v_wd is null
           or ((v_crowded > (v_wd ->> 'networks')::int or v_most > (v_wd ->> 'most')::int)
               and now() - (v_wd ->> 'at')::timestamptz >= interval '6 hours')) then
        perform public.notify_commissioners(null, 'flag', 'Network check: shared networks',
          'The second-tagging network check (Rule 1.1) is not comparing ' || v_crowded || ' network'
          || case when v_crowded = 1 then '' else 's' end || ' held by five or more members (the largest holds ' || v_most
          || '). That many members on one network means a public exit, such as a campus, a venue or a VPN. If one network '
          || 'holds most of the league, Supabase is recording one address for everyone: pause the check.', 'automations', null);
        insert into public.app_config(key, value)
          values ('wd_network_check_crowded', jsonb_build_object('networks', v_crowded, 'most', v_most, 'at', now())::text)
          on conflict (key) do update set value = excluded.value, updated_at = now();
      elsif v_wd is not null and (v_crowded < (v_wd ->> 'networks')::int or v_most < (v_wd ->> 'most')::int) then
        update public.app_config
           set value = jsonb_build_object('networks', least(v_crowded, (v_wd ->> 'networks')::int),
                                          'most', least(v_most, (v_wd ->> 'most')::int), 'at', v_wd ->> 'at')::text,
               updated_at = now()
         where key = 'wd_network_check_crowded';
      end if;
    exception when others then
      v_errors := v_errors || ('health check: ' || sqlerrm);
    end;
  end if;

  -- the run's result as watchdog section 2 reads it: written on a failure, and once when the failure clears. A stored
  -- result that will not read counts as not ok, so the write below replaces it
  begin
    select a.value::jsonb ->> 'ok' into v_ok from public.app_config a where a.key = 'rl_network-check_result';
  exception when others then
    v_ok := null;
  end;
  if cardinality(v_errors) > 0 then
    insert into public.app_config(key, value)
      values ('rl_network-check_result', jsonb_build_object('ok', false, 'lastError', left(array_to_string(v_errors, ' | '), 500),
                                                            'at', clock_timestamp())::text)
      on conflict (key) do update set value = excluded.value, updated_at = now();
  elsif v_ok is distinct from 'true' then
    insert into public.app_config(key, value)
      values ('rl_network-check_result', jsonb_build_object('ok', true, 'at', clock_timestamp())::text)
      on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
  return v_sent;
end;
$fn$;
revoke all on function public.network_check_sweep() from public, anon, authenticated;

-- ============================================================================================ part 5: the sign-up capture
create or replace function public.network_check_signup()
returns trigger
language plpgsql
security definer
set search_path to ''
set lock_timeout to '1s'
as $fn$
/* v5.32 (Rule 1.1): when a member files or changes their own sign-up, record the network of the session they file it from.
   The access token's session_id names the auth.sessions row (read, never written). This closes the sweep's gap: a second
   account signed in, signed up and signed out between two sweeps, since signing out deletes the session row. Office
   edits (auth.uid() is someone else) and writes with no member token (jobs, the bot) record nothing.
   It never refuses a sign-up, as trg_registration_overall never does: an error is written to
   rl_network-check-signup_result (watchdog section 2) and the sign-up goes on; a clean capture after a failure writes ok
   true once. */
declare v_switch text; v_since timestamptz; v_sid uuid; v_key text; v_res text; v_err text;
begin
  begin
    if auth.uid() is distinct from new.profile_id then return null; end if;
    select lower(btrim(a.value)) into v_switch from public.app_config a where a.key = 'network_check_enabled';
    if v_switch in ('off', '0', 'false', 'no', 'paused') then return null; end if;
    select nullif(a.value, '')::timestamptz into v_since from public.app_config a where a.key = 'network_check_since';
    v_sid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
    if v_since is null or v_sid is null then return null; end if;
    select s.decrypted_secret into v_key from vault.decrypted_secrets s where s.name = 'network_check_key';
    if v_key is null then raise exception 'v5.32: the network check key is missing from Vault'; end if;
    insert into public.network_marks as m (profile_id, mark, relay, first_seen, last_seen)
    select x.user_id, nm.mark, nm.relay, x.seen, x.seen
      from (select s.user_id, s.ip, greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'UTC') as seen
              from auth.sessions s
             where s.id = v_sid and s.user_id = new.profile_id and s.ip is not null) x
      cross join lateral public._network_mark(x.ip, v_key) nm
     where x.seen > v_since   -- an address Supabase recorded before the notice is not used
    on conflict (profile_id, mark) do update set last_seen = excluded.last_seen where m.last_seen < excluded.last_seen;
    -- the bookkeeping never undoes the capture above: a failure here is a warning, and the next clean capture writes ok
    -- true (another sign-up holding the result row for over a second must not cost this member their sighting)
    begin
      select a.value::jsonb ->> 'ok' into v_res from public.app_config a where a.key = 'rl_network-check-signup_result';
      if v_res = 'false' then
        update public.app_config set value = jsonb_build_object('ok', true, 'at', clock_timestamp())::text, updated_at = now()
         where key = 'rl_network-check-signup_result';
      end if;
    exception when others then
      raise warning 'v5.32: the sign-up network capture was recorded, but its result could not be marked ok (%)', sqlerrm;
    end;
  exception when others then
    v_err := sqlerrm;
    begin
      insert into public.app_config(key, value)
        values ('rl_network-check-signup_result',
                jsonb_build_object('ok', false, 'lastError', left('sign-up capture: ' || v_err, 500), 'at', clock_timestamp())::text)
        on conflict (key) do update set value = excluded.value, updated_at = now();
    exception when others then
      /* the last resort: the sign-up still goes on, and the server log keeps both errors */
      raise warning 'v5.32: the sign-up network capture failed (%) and so did recording it (%)', v_err, sqlerrm;
    end;
  end;
  return null;
end;
$fn$;
revoke all on function public.network_check_signup() from public, anon, authenticated;
create trigger network_check_signup_trg
  after insert or update on public.season_registrations
  for each row execute function public.network_check_signup();

-- ================================================================================================ part 6: the job
select cron.schedule('network-check', '* * * * *', 'select public.network_check_sweep()');

-- ============================================================================================ part 7: the watchdog lists
do $patch$
declare
  a1 text := $a$select * from (values ('season-status-flip', interval '1 hour'), ('suspension-served', interval '1 hour')) t(jobname, max_age)$a$;
  b1 text := $b$select * from (values ('season-status-flip', interval '1 hour'), ('suspension-served', interval '1 hour'), ('network-check', interval '1 hour')) t(jobname, max_age)$b$;
  a2 text := E'      (''suspension-served'', interval ''1 hour''),   -- v4.92: since v4.87 the only job that serves a suspension and tells the member\n';
  b2 text := a2 || E'      (''network-check'', interval ''1 hour''),   -- v5.32: the second-tagging network check (Rule 1.1)\n';
  v_old text := pg_get_functiondef('public.automation_watchdog()'::regprocedure); v_new text; n int;
begin
  n := (length(v_old) - length(replace(v_old, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'v5.32: the automation_watchdog section 4b anchor matched % times', n; end if;
  n := (length(v_old) - length(replace(v_old, a2, ''))) / length(a2);
  if n <> 1 then raise exception 'v5.32: the automation_watchdog section 4 anchor matched % times', n; end if;
  execute replace(replace(v_old, a1, b1), a2, b2);
  v_new := pg_get_functiondef('public.automation_watchdog()'::regprocedure);
  if replace(replace(v_new, b1, a1), b2, a2) <> v_old then
    raise exception 'v5.32: automation_watchdog changed by more than the two list entries';
  end if;
end
$patch$;

-- ============================================================================================== part 8: self-checks
do $chk$
declare f record; v_n int := 0;
begin
  for f in select p.proname, p.oid, p.prosecdef, p.proconfig, pg_get_userbyid(p.proowner) as owner
             from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in ('network_check_sweep', 'network_check_signup', '_network_mark', 'network_check_switch')
  loop
    v_n := v_n + 1;
    if not ('search_path=""' = any(f.proconfig)) then
      raise exception 'v5.32 check: % has no empty search_path', f.proname;
    end if;
    -- the switch alone is the Control Center's to call (signed in; the function checks the commissioner)
    if has_function_privilege('anon', f.oid, 'EXECUTE')
       or (f.proname <> 'network_check_switch' and has_function_privilege('authenticated', f.oid, 'EXECUTE')) then
      raise exception 'v5.32 check: an API role can execute %', f.proname;
    end if;
    if f.proname = 'network_check_switch' and not has_function_privilege('authenticated', f.oid, 'EXECUTE') then
      raise exception 'v5.32 check: the Control Center cannot call network_check_switch';
    end if;
    if f.proname <> '_network_mark' and (not f.prosecdef or f.owner <> 'postgres') then
      raise exception 'v5.32 check: % is not SECURITY DEFINER owned by postgres', f.proname;
    end if;
    if (f.proname = 'network_check_sweep' and not ('lock_timeout=5s' = any(f.proconfig)))
       or (f.proname = 'network_check_signup' and not ('lock_timeout=1s' = any(f.proconfig)))
       or (f.proname = 'network_check_switch' and not ('lock_timeout=5s' = any(f.proconfig))) then
      raise exception 'v5.32 check: % has the wrong lock_timeout', f.proname;
    end if;
  end loop;
  if v_n <> 4 then raise exception 'v5.32 check: % of the four functions exist (one each expected)', v_n; end if;
  if not exists (select 1 from pg_trigger t
                  where t.tgrelid = 'public.season_registrations'::regclass and t.tgname = 'network_check_signup_trg'
                    and t.tgfoid = 'public.network_check_signup()'::regprocedure and t.tgtype = 21 and t.tgenabled = 'O') then
    raise exception 'v5.32 check: the sign-up capture is not an enabled AFTER INSERT OR UPDATE row trigger on season_registrations';
  end if;
  if exists (select 1 from pg_trigger t where t.tgrelid = 'auth.sessions'::regclass and not t.tgisinternal) then
    raise exception 'v5.32 check: a trigger sits on auth.sessions (the check only reads it)';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.network_marks'::regclass) then
    raise exception 'v5.32 check: RLS is off on network_marks';
  end if;
  if exists (select 1 from pg_constraint c where c.conrelid = 'public.network_marks'::regclass and c.contype = 'f') then
    raise exception 'v5.32 check: network_marks has a foreign key (it would lock profiles; the sweep deletes orphans instead)';
  end if;
  if has_table_privilege('anon', 'public.network_marks', 'SELECT') or has_table_privilege('authenticated', 'public.network_marks', 'SELECT')
     or has_table_privilege('anon', 'public.network_marks', 'INSERT') or has_table_privilege('authenticated', 'public.network_marks', 'INSERT')
     or has_table_privilege('service_role', 'public.network_marks', 'SELECT') then
    raise exception 'v5.32 check: an API role can reach network_marks';
  end if;
  if not exists (select 1 from vault.secrets where name = 'network_check_key') then raise exception 'v5.32 check: no Vault key'; end if;
  -- the network definition: one IPv4 address, its mapped form alike; one IPv6 /64; 32-byte marks; the shared exits as relay
  if (select nm.mark from public._network_mark('198.51.100.7', 'k') nm) is distinct from (select nm.mark from public._network_mark('::ffff:198.51.100.7', 'k') nm)
     or (select nm.mark from public._network_mark('198.51.100.7', 'k') nm) = (select nm.mark from public._network_mark('198.51.100.8', 'k') nm)
     or (select nm.mark from public._network_mark('2001:db8:aa:bb::1', 'k') nm) is distinct from (select nm.mark from public._network_mark('2001:db8:aa:bb::99', 'k') nm)
     or (select nm.mark from public._network_mark('2001:db8:aa:bb::1', 'k') nm) = (select nm.mark from public._network_mark('2001:db8:aa:bc::1', 'k') nm)
     or (select length(nm.mark) from public._network_mark('198.51.100.7', 'k') nm) <> 32
     or (select nm.relay from public._network_mark('198.51.100.7', 'k') nm)
     or not (select nm.relay from public._network_mark('104.28.5.5', 'k') nm)
     or not (select nm.relay from public._network_mark('::ffff:104.28.5.5', 'k') nm)
     or not (select nm.relay from public._network_mark('2a09:bac1::1', 'k') nm) then
    raise exception 'v5.32 check: _network_mark does not read networks as designed';
  end if;
  if not exists (select 1 from cron.job where jobname = 'network-check' and active and schedule = '* * * * *'
                    and command = 'select public.network_check_sweep()') then
    raise exception 'v5.32 check: the network-check job is not scheduled every minute';
  end if;
  if (select count(*) from pg_proc where proname = 'automation_watchdog') <> 1
     or (select (length(prosrc) - length(replace(prosrc, $w$('network-check', interval '1 hour')$w$, '')))
                / length($w$('network-check', interval '1 hour')$w$) from pg_proc where proname = 'automation_watchdog') <> 2 then
    raise exception 'v5.32 check: automation_watchdog does not list network-check in sections 4 and 4b';
  end if;
  if not exists (select 1 from public.app_config where key = 'network_check_since')
     or not exists (select 1 from public.app_config where key = 'network_check_enabled') then
    raise exception 'v5.32 check: the window start or the switch is missing from app_config';
  end if;
  -- part 2b: one read policy on admin_audit, and it and staff_activity() keep the commissioners' rows from staff
  if (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = 'admin_audit' and p.cmd in ('SELECT', 'ALL')) <> 1
     or not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'admin_audit'
                      and p.policyname = 'office reads audit' and p.cmd = 'SELECT'
                      and p.qual like '%route%manager%' and p.qual like '%audience%commissioners%') then
    raise exception 'v5.32 check: the admin_audit read policy does not keep the commissioners'' rows from staff';
  end if;
  if (select prosrc from pg_proc where oid = 'public.staff_activity(integer)'::regprocedure)
       not like $s$%a0.detail ->> 'audience', '') <> 'commissioners'%$s$ then
    raise exception 'v5.32 check: staff_activity lists the commissioners'' rows to staff';
  end if;
end
$chk$;

-- Rehearsal, 2026-12-11, about 6:15 PM ET (the last evening of Season 2 sign-ups; a read just before showed no sign-up in
-- the hour and no session refreshed in ten minutes): two runs, each
-- one transaction on the live database, rolled back by a closing raise; each holds this whole file, and every statement
-- was capped at three seconds. Nothing was sent: pg_net is transactional.
--   A: this file, then one probe block, then the watchdog as its own statement.
--     T0   the cast is real members (three first-time sign-ups, two veterans, a staffer, a commissioner, a banned and a
--          suspended member, others with no session in a day); the switch is on, the key exists, three commissioners.
--     T1   a sign-in records one 32-byte keyed mark, never the address, and the run result reads ok.
--     T2   a refresh within the hour writes nothing; after an hour last_seen moves and first_seen stays; a refresh seen only
--          in refreshed_at counts.
--     T3   an IPv4-mapped address is its IPv4 network. T4: a shared exit is a relay. T5: one IPv6 /64 is one network.
--     T6   a session with no address records nothing; two sessions on one network make one mark.
--     T7   a first-time sign-up sharing a network with a veteran: one #staff-notifications report (queued, then rolled
--          back), naming the newcomer as the one signing up, with no address, no pings and flags 4. T8: it never repeats.
--     T9   a second shared network makes the pair strong, once. T10: a relay is never compared. T11: nor two veterans.
--     T12  a pair with a staffer goes to the commissioners alone (site notices, names, no pings), never to the channel and
--          never to the pair; T12b: a pair with a commissioner reaches only the other commissioners; T12c and T12d: a
--          banned or suspended match is strong at once and says so.
--     T13  a network held by five or more members is not compared; the commissioners are told once, and again only when it
--          has grown and six hours have passed.
--     T14  three reports a run at most, strong pairs first; the rest go on the next run.
--     T15  networks months apart make a plain match; within a week they make it strong.
--     T16  a report that fails is written to the run result (no member id in it) and sent on the next clean run; T16b: with
--          no staff webhook a staff report waits unclaimed and the result says so, while the office report still goes.
--     T17  a sign-up records the network of the session it came from (the token's session_id), and the match is still
--          found after that session ends; an office edit records nothing; an address from before the window is not used;
--          a broken session id is written to rl_network-check-signup_result without refusing the sign-up, and the next
--          clean capture clears it; a paused check records nothing.
--     T18  paused (" Paused ", spaced and capitalized): the sweep records nothing and shuts the window, still deletes
--          year-old marks and claims, and tells the commissioners once about a channel report naming someone now on staff;
--          resumed: nothing from the pause is recorded, a later sign-in is.
--     T18b the Control Center switch: anon cannot call it, a staffer is refused (42501), a commissioner reads it (no audit
--          row), turns it off (window shut, one audit row naming them, a sweep then records nothing) and on again (one
--          audit row; asking again writes none), and the next sweep reopens the window.
--     T19  two sweeps over the real sessions finish ok, and the not-recording watchdog tells the commissioners once.
--     T20  automation_watchdog runs with network-check in sections 4 and 4b.
--   Result (A): REHEARSAL OK: T0-T20 passed; marks 47, claims 34, staff reports 15, commissioner notices 8, commissioners 3; T19 swept 1 real sessions; 1.2 s
--   The first run of A stopped at T18b: the probe called the switch and read app_config in one statement, and a statement
--   reads from the snapshot it began with, so it could not see the switch's own write. The probe now calls the switch in a
--   statement of its own; the function did not change.
--   B: this file, a small setup, then tools/sql/network-check-remove.sql with its table drop swapped for a delete and a
--   check that nothing depends on the table (execute_sql may not drop a table).
--     T21  the removal unschedules the job and clears its history, returns automation_watchdog to its exact text from
--          before v5.32, drops the four functions and the trigger, and deletes the key, the settings, the claims and every
--          mark.
--   Result (B): REHEARSAL OK: T21 passed; 0.1 s
--   Afterwards a read found nothing left: no table, function, trigger, job, key, setting, claim, audit row, queued post,
--   notice or rehearsal session, and automation_watchdog does not name network-check.
--   C, about 7:25 PM ET, after the read-only review of 2026-12-11 changed part 2 (the switch opens the window when
--   switched on; its audit rows name the commissioners as their audience) and added part 2b: one transaction on the live
--   database, rolled back by a closing raise, holding this whole file (comments stripped to fit; every statement capped
--   at three seconds), then T18b as written now, then the removal as in B. A's other tags were not run again: the sweep,
--   the sign-up capture and _network_mark have not changed since A.
--     T18b also proves: switched on, the window opens at that moment, before any sweep; every audit row of the switch
--          names the commissioners as its audience; a staffer finds none of them reading admin_audit directly, through
--          staff_activity(50) or through the Staff Desk's counts (s2_desk), and still reads the other rows; a commissioner
--          finds them on all three.
--     T21  also proves the removal leaves part 2b in place.
--   Result (C): REHEARSAL OK: the record and its self-checks, T18b and T21 passed; 0.3 s
--   Afterwards a read found nothing left, and the admin_audit read policy and staff_activity() in their text from before
--   v5.32.
--
-- Applied 2026-12-11 at 8:02 PM ET, ten minutes after the site's v5.32 went live, as migration
-- v532_second_tag_network_check: this file with the comments outside its statements taken out (every function body and
-- DO block exactly as written). Its self-checks passed; the md5 of each new function's stored body equals that of its
-- body here; tools/sql/grant-audit.sql returned zero rows. The window opened at 8:02:55 PM ET, and the first run, at
-- 8:03 PM, succeeded with nothing to record yet (rl_network-check_result ok true).
