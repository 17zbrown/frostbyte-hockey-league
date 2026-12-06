/* v5.11 (2026-12-05): clubs belong to seasons, the database part. Pins the two SQL records: release step (a), the structure
   with Season 1 and Season 2 backfilled so nothing visible changes (sql/2026-12-05-season-clubs-v511.sql), and release step
   (c), the Season 2 switch (sql/2026-12-05-season-clubs-switch-v511c.sql). The rulings (commissioner, 2026-12-05): "Our 7
   teams for season 2 will be the following: Ottawa Senators, Boston Bruins, Florida Panthers, New York Islanders, Columbus
   Blue Jackets, Chicago Blackhawks, Colorado Avalanche, Carolina Hurricanes" (all eight confirmed); "Keep the unused Club
   Ids somewhere safe for me ... but do not display the old team IDs publicly on the site or discord"; "Keep S1 history
   intact"; "remove conferences for season 2. The top 4 teams in points make the playoffs".
   Run: node tools/season-clubs-sql-v511.test.cjs */
const fs = require("fs"), path = require("path");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const SNOWFLAKE = /(^|[^0-9])[0-9]{17,19}([^0-9]|$)/;
const count = (s, x) => s.split(x).length - 1;
/* the executable text: every line that is not a -- comment (the rehearsal section is all comment lines) */
const code = (s) => s.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");
const fnBlock = (s, sig) => { const i = s.indexOf("create or replace function " + sig); return i < 0 ? "" : s.slice(i, s.indexOf("$function$;", i) + 11); };

const A_FILE = "sql/2026-12-05-season-clubs-v511.sql", C_FILE = "sql/2026-12-05-season-clubs-switch-v511c.sql";
const a = R(A_FILE), c = R(C_FILE), ax = code(a), cx = code(c);
const OLD8 = ["BOS", "DAL", "DET", "NYI", "PIT", "SEA", "UTA", "VAN"], GONE = ["DAL", "DET", "PIT", "SEA", "UTA", "VAN"];
const NEW6 = ["OTT", "FLA", "CBJ", "CHI", "COL", "CAR"], S2 = ["BOS", "NYI"].concat(NEW6);

console.log("\n1. Release step (a): the membership table and the one definition");
A("team_seasons: season and club, cascade, division nullable, one row per season and club",
  /create table if not exists public\.team_seasons \(\s*season_id uuid not null references public\.seasons\(id\) on delete cascade,\s*team_id\s+uuid not null references public\.teams\(id\) on delete cascade,\s*division\s+text null,\s*primary key \(season_id, team_id\)\s*\);/.test(ax));
A("team_seasons: RLS on, revoked from every API role, then readable by all and writable by none",
  ax.includes("alter table public.team_seasons enable row level security;") && ax.includes("revoke all on table public.team_seasons from public, anon, authenticated;")
  && ax.includes("grant select on table public.team_seasons to anon, authenticated;") && ax.includes("create policy team_seasons_read on public.team_seasons for select using (true);")
  && !/grant (insert|update|delete|all)[^;]*team_seasons/i.test(ax) && !/policy[^;]*on public\.team_seasons for (insert|update|delete|all)/i.test(ax));
A("team_seasons marks the live pulse's league domain on insert, update and delete, as teams does",
  ["ins", "upd", "del"].every((k) => new RegExp("create trigger live_mark_team_seasons_" + k + " after (insert|update|delete) on public\\.team_seasons referencing[^;]*public\\._live_mark\\('league', '', ''\\);").test(ax)));
const scid = fnBlock(ax, "public.season_club_ids(p_season uuid default null)");
A("season_club_ids: sql, stable, empty search path, setof uuid, current season, then the newest", /returns setof uuid\s+language sql\s+stable\s+set search_path to ''/.test(scid)
  && scid.includes("coalesce(p_season, public.current_season_id(),") && scid.includes("(select s.id from public.seasons s order by s.number desc limit 1))") && !/security definer/i.test(scid));
A("season_club_ids: revoked from public, executable by anon, authenticated and the service role (REST readers)",
  ax.includes("revoke all on function public.season_club_ids(uuid) from public;") && ax.includes("grant execute on function public.season_club_ids(uuid) to anon, authenticated, service_role;"));
A("backfill: Season 1 and Season 2 each get today's clubs with today's divisions", /insert into public\.team_seasons \(season_id, team_id, division\)\s*select s\.id, t\.id, t\.division from public\.seasons s cross join public\.teams t where s\.number in \(1, 2\)\s*on conflict \(season_id, team_id\) do nothing;/.test(ax));
const copyFwd = fnBlock(ax, "public.copy_season_clubs_forward()");
A("a new season starts with the previous season's clubs and divisions (AFTER INSERT on seasons), and never raises in the flip",
  copyFwd.includes("where s.number < new.number order by s.number desc limit 1") && copyFwd.includes("select new.id, ts.team_id, ts.division from public.team_seasons ts where ts.season_id = v_prev")
  && !/raise exception/.test(copyFwd) && /create trigger a_season_copies_clubs_trg after insert on public\.seasons\s+for each row execute function public\.copy_season_clubs_forward\(\);/.test(ax));
const joins = fnBlock(ax, "public.team_joins_open_seasons()");
/* v5.11 (review 2026-12-05, should-fix 4): the classic Control Center always sends a division, which must not split a one-table season */
A("a club joins a season with its division only when that season already has divisions, else null",
  joins.replace(/\s+/g, " ").includes("select s.id, new.id, case when exists (select 1 from public.team_seasons x where x.season_id = s.id and nullif(x.division, '') is not null) then new.division end from public.seasons s")
  && !joins.includes("select s.id, new.id, new.division from"));
A("a club created by any door joins every season not yet complete (AFTER INSERT on teams), with a shortcut marker",
  joins.includes("from public.seasons s where s.status <> 'complete'") && /shortcut: /.test(joins)
  && /create trigger a_team_joins_seasons_trg after insert on public\.teams\s+for each row execute function public\.team_joins_open_seasons\(\);/.test(ax));

console.log("\n2. The guard: a club outside a season takes no player, trade, offer or seat");
const guard = fnBlock(ax, "public.guard_club_in_season()");
A("one guard on the four tables those moves write", [
  /create trigger a_guard_club_in_season_trg before insert or update of team_id, season_id on public\.roster_spots/,
  /create trigger a_guard_club_in_season_trg before insert on public\.trades/,
  /create trigger a_guard_club_in_season_trg before insert on public\.contract_offers/,
  /create trigger a_guard_club_in_season_trg before update of owner_profile_id, gm_profile_id, agm_profile_id on public\.teams/].every((re) => re.test(ax)));
A("it reads the one definition for the row's own season (the offer's by its start season, a seat's the current)",
  guard.includes("public.season_club_ids(v_season)") && guard.includes("v_season := new.season_id; v_ids := array[new.team_id];")
  && guard.includes("v_ids := array[new.from_team_id, new.to_team_id]") && guard.includes("where s.number = new.start_season"));
A("nobody is exempt (no commissioner or trusted-writer bypass), ending a seat always passes, an unknown table raises",
  !/is_commissioner|trusted_writer/.test(guard) && guard.includes("(new.owner_profile_id is null or new.owner_profile_id is not distinct from old.owner_profile_id)")
  && guard.includes("raise exception 'guard_club_in_season is not written for table %'"));
/* v5.11 (review 2026-12-05, should-fix 7) */
A("a seat goes on a club of any season not yet complete (a later season's club is staffed ahead), else the current season's; the refusal names the open seasons",
  guard.replace(/\s+/g, " ").includes("if exists (select 1 from public.team_seasons ts join public.seasons s on s.id = ts.season_id where ts.team_id = new.id and s.status <> 'complete') then return new; end if;")
  && guard.includes("v_season := public.current_season_id(); v_ids := array[new.id];")
  && guard.includes("select 'Season ' || string_agg(s.number::text, ' or Season ' order by s.number) into v_when")
  && guard.includes("v_when := coalesce(v_when, 'Season ' || (select s.number from public.seasons s where s.id = v_season), 'the current season');")
  && a.slice(a.indexOf("-- ---- REHEARSAL BEGIN ----")).includes("T14b a seat on X, in Season 99 only, went in") && a.slice(a.indexOf("-- ---- REHEARSAL BEGIN ----")).includes("(e like 'The Stars do not play in Season 2, so no one takes a seat%')"));
A("its refusal says which club and which season, as a check violation", guard.includes("raise exception 'The % do not play in %, so %. A club is added to a season first.'")
  && guard.includes("using errcode = 'check_violation'"));
A("the guard's trigger names sort first, so it refuses before any other trigger writes", (ax.match(/create trigger (a_guard_club_in_season_trg)/g) || []).length === 4);

console.log("\n3. The retired EA ids' home, the unique indexes and the legacy division");
A("team_private: commissioner only, RLS on, revoked from every API role and granted to none",
  /create table if not exists public\.team_private \(\s*team_id\s+uuid primary key references public\.teams\(id\),\s*ea_club_id\s+text,\s*ea_club_name text,\s*saved_at\s+timestamptz default now\(\),\s*note\s+text\s*\);/.test(ax)
  && ax.includes("alter table public.team_private enable row level security;") && ax.includes("revoke all on table public.team_private from public, anon, authenticated;")
  && ax.includes("using (public.is_commissioner()) with check (public.is_commissioner());") && !/grant [^;]*team_private/i.test(ax + cx));
A("partial unique indexes: one EA club and one Discord role per club", ax.includes("create unique index if not exists teams_ea_club_id_key on public.teams (ea_club_id)\n  where ea_club_id is not null and ea_club_id <> '';")
  && ax.includes("create unique index if not exists teams_discord_role_id_key on public.teams (discord_role_id)\n  where discord_role_id is not null and discord_role_id <> '';"));
A("teams.division drops NOT NULL and is marked legacy; VAN founded in Season 1", ax.includes("alter table public.teams alter column division drop not null;")
  && ax.includes("update public.teams set founded_season = 1 where code = 'VAN' and founded_season is null;"));

console.log("\n4. The readers scoped to the season's clubs");
const gaps = fnBlock(ax, "public.draft_management_gaps()");
A("draft_management_gaps stays zero-argument (start_draft calls it bare) and reads the current season's clubs",
  /create or replace function public\.draft_management_gaps\(\)\s+returns jsonb/.test(ax) && gaps.includes("where t.id in (select public.season_club_ids())")
  && gaps.includes("(t.owner_profile_id is null or t.gm_profile_id is null)") && !/draft_management_gaps\(p_/.test(ax) && /set search_path to ''/.test(gaps));
const picks = fnBlock(ax, "public.generate_draft_picks(p_season_number integer, p_rounds integer)");
A("generate_draft_picks gives picks to that season's clubs only, and refuses a season that does not exist",
  picks.includes("for v_team in select c.id from public.season_club_ids(v_season) c(id) loop") && picks.includes("There is no Season %") && /set search_path to ''/.test(picks) && !/from public\.teams/.test(picks));
const exists = fnBlock(ax, "public._owner_club_exists(p_name text)");
A("_owner_club_exists matches a club of the current season only", exists.includes("where t.id in (select public.season_club_ids())") && /set search_path to ''/.test(exists));

const blk = ax.slice(ax.indexOf("do $patch$"), ax.indexOf("end $patch$"));
const fns = [...blk.slice(blk.indexOf("v_fn text[]"), blk.indexOf("v_old text[]")).matchAll(/'(public\.[^']+)'/g)].map((m) => m[1]);
const olds = [...blk.slice(blk.indexOf("v_old text[]"), blk.indexOf("v_new text[]")).matchAll(/\$o\$([\s\S]*?)\$o\$/g)].map((m) => m[1]);
const news = [...blk.slice(blk.indexOf("v_new text[]"), blk.indexOf("i int; d text")).matchAll(/\$n\$([\s\S]*?)\$n\$/g)].map((m) => m[1]);
A("the patch table: 28 anchors, one function, one old text and one new text each", fns.length === 28 && olds.length === 28 && news.length === 28, [fns.length, olds.length, news.length]);
A("every anchor must match exactly once, and every patch must take", blk.includes("if n <> 1 then raise exception 'v5.11: anchor % in % matched % times', i, v_fn[i], n; end if;")
  && blk.includes("if position(v_new[i] in d) = 0 then raise exception 'v5.11: patch % in % did not take', i, v_fn[i]; end if;"));
A("no anchor appears twice in the table, and no new text keeps its old text unchanged", new Set(olds).size === olds.length && olds.every((o, i) => o !== news[i]));
const of = (fn) => fns.map((f, i) => f === fn ? i : -1).filter((i) => i >= 0);
const gdb = of("public.generate_draft_board(integer, integer, text, uuid[])");
A("generate_draft_board: all eight club sources (count, pool, as_drawn, random, manual, lottery fallback, its two tables) read the season",
  gdb.length === 8 && gdb.every((i) => /public\.teams/.test(olds[i]) && news[i].includes("season_club_ids(v_cur_id)")) && news[gdb[0]].includes("if v_cur_id is null then raise exception"));
const arr = of("public._assign_reg_random(uuid, text, boolean, text)");
A("_assign_reg_random: its five draws (exact, any, depth, overflow, camp) read the registration's season",
  arr.length === 6 && arr.filter((i) => news[i].includes("season_club_ids(v_reg.season_id)")).length === 5);
for (const [fn, re] of [
  ["public._place_for_unused_picks(uuid, integer)", /where t\.id in \(select public\.season_club_ids\(p_season\)\) loop/],
  ["public.start_next_season(uuid)", /where t\.id in \(select public\.season_club_ids\(s\.id\)\)/],
  ["public.apply_mgmt_salaries()", /where id in \(select public\.season_club_ids\(\)\) loop/],
  ["public.owner_decision_watch()", /where t\.id in \(select public\.season_club_ids\(s\.id\)\)\s+\/\*[^*]*\*\/\s+and \(t\.owner_profile_id is null/],
  ["public.rankings_set_order(text[])", /and t\.id in \(select public\.season_club_ids\(\)\)\)\) then/],
  ["public._owner_app_autoplace(uuid)", /and id in \(select public\.season_club_ids\(v_app\.season_id\)\)/]]) {
  A(fn + " reads the season's clubs", of(fn).some((i) => re.test(news[i])));
}
A("_staff_attention: clubs without an EA club and without an Owner count this season's clubs",
  of("public._staff_attention()").length === 2 && of("public._staff_attention()").every((i) => news[i].includes("where id in (select public.season_club_ids()) and")));
const ofc = of("public.office_found_owner_club(uuid, text)").map((i) => news[i]).join("\n");
A("office_found_owner_club brings a franchise that played before back by membership, never a second row with its code",
  ofc.includes("select t.id into v_team from public.teams t where upper(t.code) = upper(v_f.code);") && ofc.includes("already plays in Season %")
  && /if v_team is null then\s+select id into v_league[\s\S]*returning id into v_team;\s+end if;/.test(ofc));
A("office_found_owner_club writes the membership and the season's ownership snapshot row",
  ofc.includes("insert into public.team_seasons (season_id, team_id, division) values (v_app.season_id, v_team, v_div)")
  && ofc.includes("insert into public.season_owner_baseline (season_id, team_id, owner_profile_id) values (v_app.season_id, v_team, null)"));
A("office_found_owner_club: a division only in a season that has them, and its message reads without one",
  ofc.includes("ts.season_id = v_app.season_id and nullif(ts.division, '') is not null") && ofc.includes("Season % has no divisions, so the new club joins without one.")
  && ofc.includes("' join the league' || coalesce(' in the ' || v_div || ' division', '') || ', and ' ||"));
const lg = of("public.s2_league(integer, text[], uuid[])");
A("s2_league('teams') keeps every row and adds seasons [{n, division}] in number order, never an EA club id",
  lg.length === 1 && news[lg[0]].includes("'seasons', (select coalesce(jsonb_agg(jsonb_build_object('n', ss.number, 'division', ts.division) order by ss.number), '[]'::jsonb)")
  && news[lg[0]].includes("from public.teams t))") && !/where[^)]*season_club_ids/.test(news[lg[0]]) && !/ea_club/.test(news[lg[0]]));
A("the playoff readers are left to the playoffs record", !/(standings_order|_playoff_seed_draw|_draw_playoff_round|check_playoff_clinches|playoff_rounds|playoff_round_name|playoff_autopilot)\(/.test(ax));
A("every function this record writes whole has an empty search path; every new SECURITY DEFINER one is revoked from the API roles",
  [...ax.matchAll(/create or replace function (public\.[a-z_]+)\(/g)].every((m) => /set search_path to ''/.test(fnBlock(ax, m[1]) || ax.slice(ax.indexOf(m[0]), ax.indexOf("$function$;", ax.indexOf(m[0])))))
  && ["copy_season_clubs_forward", "team_joins_open_seasons", "guard_club_in_season"].every((f) => ax.includes("revoke all on function public." + f + "() from public, anon, authenticated;")));

console.log("\n5. Step (a)'s self-checks and rehearsal");
const chk = ax.slice(ax.indexOf("do $check$"), ax.indexOf("end $check$"));
A("self-checks: both seasons hold eight clubs with their divisions, every Season 1 game's clubs are Season 1 clubs", chk.includes("Season 1 and Season 2 each hold the eight clubs")
  && chk.includes("a backfilled division differs") && chk.includes("a club that played Season 1 is not a Season 1 club"));
A("self-checks: grants, RLS, triggers, indexes, every scoped reader, the eight board sources and the five draws",
  ["team_seasons is readable by all", "team_private is reachable by an API role", "season_club_ids is not executable", "teams.division still NOT NULL",
   "the unique indexes on teams", "a trigger is missing", "does not read the season''s clubs", "at all eight sources", "at all five draws",
   "s2_league carries the seasons and never an EA club id", "draft_management_gaps"].every((x) => chk.includes(x)));
const rehA = a.slice(a.indexOf("-- ---- REHEARSAL BEGIN ----"), a.indexOf("-- ---- REHEARSAL END ----"));
A("step (a) leaves a commented rehearsal that rolls back with an uncaught raise and never commits",
  rehA.length > 2000 && rehA.split("\n").filter((l) => l.trim()).every((l) => /^--/.test(l)) && rehA.includes("raise exception 'REHEARSAL OK (rolled back):%', out;") && !/^--\s*commit\s*;/im.test(rehA));
A("its probes cover the guard on all four tables, the board, the picks, a new season and a new club, and a second EA club",
  ["T5 seat on X", "T6 spot on X", "T7 trade with X", "T8 offer from X", "T10 board clubs", "T11 generate_draft_picks", "T14 a new season", "T15 a new club", "T16 a second row"].every((x) => rehA.includes(x)));

console.log("\n6. Release step (c): the switch");
const pre = cx.slice(cx.indexOf("do $pre$"), cx.indexOf("end $pre$"));
A("it refuses unless step (a) and the playoffs record are applied, the new codes are absent and Season 2 has no board or games",
  pre.includes("apply sql/2026-12-05-season-clubs-v511.sql first") && pre.includes("apply the playoffs record first (seasons.playoff_field)")
  && pre.includes("a Season 2 club code is already on public.teams") && pre.includes("Season 2 already has draft picks or games"));
A("it refuses while a departing club holds a seat, a Season 2 spot, a live contract, an open offer or an open trade", pre.includes("a departing club still holds a seat"));
/* v5.11 (review 2026-12-05, should-fix 5): the release order, enforced by the database */
A("it refuses unless a discord-sync run on the v5.11 build (its seasonClubs field) wrote its result in the last 15 minutes",
  pre.replace(/\s+/g, " ").includes("if not exists (select 1 from public.app_config c where c.key = 'rl_discord-sync_result' and jsonb_typeof(c.value::jsonb -> 'seasonClubs') = 'number' and (c.value::jsonb ->> 'at')::timestamptz > now() - interval '15 minutes') then")
  && pre.includes("no discord-sync run on the v5.11 build in the last 15 minutes")
  && /seasonClubs: clubsOk \? teams\.length : null,/.test(R("jobs/discord-sync.js")));
A("the six new clubs come from nhl_franchises: founded in Season 2, no division, the existing clubs' league",
  /insert into public\.teams \(code, name, city, division, color, founded_season, league_id\)\s*select f\.code, f\.club_name, f\.city, null, f\.color, 2, \(select distinct t\.league_id from public\.teams t where t\.code in \('BOS','NYI'\)\)\s*from public\.nhl_franchises f\s*where f\.code in \('OTT','FLA','CBJ','CHI','COL','CAR'\);/.test(cx));
A("Season 2 becomes BOS, NYI and the six new clubs with no division; the departing six leave Season 2 only",
  /delete from public\.team_seasons ts using public\.seasons s, public\.teams t\s*where s\.id = ts\.season_id and s\.number = 2 and t\.id = ts\.team_id and t\.code in \('DAL','DET','PIT','SEA','UTA','VAN'\);/.test(cx)
  && cx.includes("where s.number = 2 and t.code in ('BOS','NYI','OTT','FLA','CBJ','CHI','COL','CAR')\non conflict (season_id, team_id) do update set division = null;")
  && !/delete from public\.team_seasons[^;]*number = 1/.test(cx));
A("Season 2 plays one table, the top four (the playoffs record's column); Season 1 is not touched",
  cx.includes("update public.seasons set playoff_field = 4 where number = 2;") && count(cx, "playoff_field =") === 1);
A("Season 2's ownership snapshot follows its clubs: the departing rows out, the six new in with no Owner",
  /delete from public\.season_owner_baseline b using public\.seasons s, public\.teams t\s*where s\.id = b\.season_id and s\.number = 2 and t\.id = b\.team_id and t\.code in \('DAL','DET','PIT','SEA','UTA','VAN'\);/.test(cx)
  && cx.includes("select s.id, t.id, null from public.seasons s, public.teams t\n where s.number = 2 and t.code in ('OTT','FLA','CBJ','CHI','COL','CAR')"));
const mv = cx.slice(cx.indexOf("do $move$"), cx.indexOf("end $move$"));
A("the EA clubs are copied to team_private (a plain insert), compared, and only then cleared on teams",
  mv.indexOf("insert into public.team_private") >= 0 && mv.indexOf("insert into public.team_private") < mv.indexOf("update public.teams set ea_club_id = null, ea_club_name = null")
  && mv.includes("a saved EA club differs from its row") && !/team_private[^;]*on conflict/.test(mv));
A("the six roles are read from the rows, merged into any pending reap as strings, then cleared; the rooms are kept",
  mv.includes("select coalesce(jsonb_agg(t.discord_role_id order by t.code), '[]'::jsonb) into v_roles") && mv.includes("coalesce(v_old->'roles', '[]'::jsonb) || v_roles")
  && mv.includes("'channels', coalesce(v_old->'channels', '[]'::jsonb)") && mv.includes("update public.teams set discord_role_id = null where code = any (v_codes);")
  && !/discord_channel_id\s*=/.test(cx) && !/channel/.test(mv.replace(/'channels'|v_old->'channels'|\/\*[\s\S]*?\*\//g, "")));
const chkC = cx.slice(cx.indexOf("do $check$"), cx.indexOf("end $check$"));
A("self-check: Season 1 keeps the eight clubs with East and West unchanged", chkC.includes("'BOS:East,DAL:West,DET:East,NYI:East,PIT:East,SEA:West,UTA:West,VAN:West'"));
A("self-check: Season 2 is exactly the eight ruled clubs, without divisions", chkC.includes("'BOS:-,CAR:-,CBJ:-,CHI:-,COL:-,FLA:-,NYI:-,OTT:-'"));
A("self-checks: no EA club or role on two rows, every departing row cleared with its room kept, six EA clubs kept, the reap is snowflake strings",
  chkC.includes("an EA club or a Discord role is held by two clubs") && chkC.includes("discord_channel_id is null")
  && chkC.includes("the six EA clubs are not all kept") && chkC.includes("'^[0-9]{17,19}$'") && chkC.includes("no role a club still uses"));
const rehC = c.slice(c.indexOf("-- ---- REHEARSAL BEGIN ----"), c.indexOf("-- ---- REHEARSAL END ----"));
A("step (c) leaves a commented rehearsal that rolls back and never commits", rehC.length > 1000 && rehC.split("\n").filter((l) => l.trim()).every((l) => /^--/.test(l))
  && rehC.includes("raise exception 'REHEARSAL OK (rolled back):%', out;") && !/^--\s*commit\s*;/im.test(rehC));

console.log("\n7. The codes are the ruled ones, and nothing secret is in either file");
const ruled = "Ottawa Senators, Boston Bruins, Florida Panthers, New York Islanders, Columbus Blue Jackets, Chicago Blackhawks, Colorado Avalanche, Carolina Hurricanes";
const flat = (t) => t.replace(/\n--\s*/g, " ").replace(/\s+/g, " ");
A("both records quote the ruling naming all eight clubs", flat(a).includes(ruled) && flat(c).includes(ruled));
A("the departing six and the S1 eight agree: S2 keeps BOS and NYI, the rest of Season 1 leaves", JSON.stringify(OLD8.filter((x) => !S2.includes(x))) === JSON.stringify(GONE)
  && GONE.every((x) => cx.includes("'" + x + "'")) && NEW6.every((x) => cx.includes("'" + x + "'")));
A("no Discord snowflake in either file (the repo is public)", !SNOWFLAKE.test(a) && !SNOWFLAKE.test(c));
A("no EA club id or Discord id is written as a literal", !/(ea_club_id|discord_role_id|discord_channel_id)\s*=\s*'[0-9]/.test(ax + cx) && !/values \('discord_reap', '\{/.test(cx));
A("no em or en dash in either file", !DASHES.test(a) && !DASHES.test(c));
A("no unqualified delete in either file", !/\bdelete\s+from\s+[a-zA-Z_."]+\s*;/i.test(ax + cx));

console.log("\n8. The grant audit lists the new client RPC");
const audit = R("tools/sql/grant-audit.sql");
const list4b = (audit.match(/-- 4b\)[^\n]*\n[^\n]*\n[^\n]*\nfrom unnest\(array\[([^\]]*)\]\)/) || [])[1] || "";
const names4b = (list4b.match(/'([a-z_0-9]+)'/g) || []).map((x) => x.slice(1, -1));
A("check 4b lists season_club_ids (the jobs and the site call rpc/season_club_ids)", names4b.includes("season_club_ids"));
A("check 4b stays sorted", JSON.stringify(names4b) === JSON.stringify(names4b.slice().sort()));

console.log("\n" + (fail ? "FAIL " + fail + " of " + n : "PASS " + n));
process.exit(fail ? 1 : 0);
