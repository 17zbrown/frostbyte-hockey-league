/* v5.11 (2026-12-05): the playoffs read a season's own clubs, and a season can play one table (commissioner: "remove
   conferences for season 2. The top 4 teams in points make the playoffs and the bracket will be 1 v4 and 2 v 3", the two
   winners meeting in the final). Pins sql/2026-12-05-season-clubs-playoffs-v511b.sql: seasons.playoff_field, the season's
   divisions, standings_order by season, the one-table seeds, bracket and rounds, the clinches, Season 1 read exactly as
   before (its rows captured 2026-12-05), the s2_league anchor and the rolled-back rehearsal.
   Run: node tools/season-clubs-playoffs-v511.test.cjs */
const fs = require("fs"), path = require("path");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const REC = "sql/2026-12-05-season-clubs-playoffs-v511b.sql";
const rec = R(REC), old = R("sql/2026-11-01-playoff-autopilot-v442.sql"), structure = R("sql/2026-12-05-season-clubs-v511.sql");
/* the newest body of a function in a record: from its create to the closing $function$; */
const fnOf = (src, name) => {
  const i = src.lastIndexOf("create or replace function public." + name + "(");
  return i < 0 ? "" : src.slice(i, src.indexOf("$function$;", src.indexOf("$function$", i) + 10) + 11);
};
const fn = (name) => fnOf(rec, name);
const code = (t) => t.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ").replace(/\s+/g, " ").trim();
const record = rec.slice(0, rec.indexOf("-- REHEARSAL (for the main session"));

console.log("\n1. The record");
A("it quotes the rulings it builds", rec.includes('"remove conferences for season 2. The top 4 teams in points make the playoffs and the bracket will be 1 v4 and 2 v 3."')
  && rec.includes('"Keep S1 history intact"') && rec.includes("(then the two winners meet in the final)"));
A("it runs after the structure record, which defines what it reads", structure.includes("create table if not exists public.team_seasons (")
  && structure.includes("create or replace function public.season_club_ids(p_season uuid default null)")
  && structure.includes("standings_order, _playoff_seed_draw, _draw_playoff_round,") && rec.includes("Applied right after sql/2026-12-05-season-clubs-v511.sql"));
A("seasons.playoff_field: null or at least two", record.includes("alter table public.seasons add column if not exists playoff_field int\n  constraint seasons_playoff_field_check check (playoff_field is null or playoff_field >= 2);"));
const trg = fn("trg_season_playoff_field");
A("a new season takes the field of the season before it; a given field stands", trg.includes("if new.playoff_field is null then")
  && trg.includes("new.playoff_field := (select s.playoff_field from public.seasons s where s.number < new.number order by s.number desc limit 1);"));
A("the field holds once a playoff round is drawn (Rule 8.1)", trg.includes("and exists (select 1 from public.games g where g.season_id = new.id and g.stage = 'playoff') then")
  && trg.includes("using errcode = 'check_violation'") && record.includes("create trigger season_playoff_field_trg before insert or update of playoff_field on public.seasons"));
A("the definer functions run with an empty search path and no API role executes them",
  ["trg_season_playoff_field", "_draw_playoff_round", "check_playoff_clinches"].every((f) => /security definer\n set search_path to ''/.test(fn(f)))
  && ["trg_season_playoff_field()", "_season_divisions(uuid)", "_bracket_order(int)", "standings_order(uuid, text)", "_playoff_seed_draw(uuid)",
      "_draw_playoff_round(uuid, integer, text, boolean)", "check_playoff_clinches(uuid)"].every((s) => record.includes("revoke all on function public." + s + " from public, anon, authenticated;")));
A("every function it writes has an empty search path", (record.match(/create or replace function public\.[\s\S]*?\nas \$function\$/g) || []).every((h) => h.includes("set search_path to ''"))
  && (record.match(/create or replace function/g) || []).length === 9);
A("the Friday standings post (service role) can still read the standings", record.includes("grant execute on function public._season_divisions(uuid) to service_role;")
  && record.includes("has_function_privilege('service_role', 'public.standings_order(uuid, text)', 'execute')"));
/* (t below is the standings' own tot alias and the clinch loop's record; the teams rows are read as tm or t only for id, code and name) */
A("nothing in it reads the legacy teams.division", !/nullif\(t\.division|tm\.division|coalesce\(t\.division|from public\.teams t where coalesce/.test(code(record)));
A("no dashes in the record", !DASHES.test(rec));

console.log("\n2. The season's clubs and divisions");
const divs = fn("_season_divisions"), so = fn("standings_order");
A("_season_divisions: that season's team_seasons divisions, in divisions.sort_order", code(divs).includes("from public.team_seasons ts left join public.divisions d on d.name = ts.division where ts.season_id = p_season and nullif(ts.division, '') is not null")
  && divs.includes("array_agg(x.division order by x.so nulls last, x.division)"));
A("standings_order takes the season's clubs and their division that season", code(so).includes("from public.season_club_ids(p_season) c(id) join public.teams t on t.id = c.id left join public.team_seasons ts on ts.season_id = p_season and ts.team_id = t.id"));
A("a season with no divisions returns its one table whatever division is asked", code(so).includes("where p_division is null or nullif(ts.division, '') = p_division or cardinality(public._season_divisions(p_season)) = 0"));
/* everything but the club source is v4.40's standings, character for character */
const tail = (body) => { const c = code(body); const w = c.indexOf("with g as ("); const cl = c.indexOf("club as (", w), tot = c.indexOf("tot as (", cl); return c.slice(w, cl) + c.slice(tot); };
A("the points, tiebreakers and order are v4.40's unchanged", tail(so) === tail(fnOf(old, "standings_order")) && tail(so).includes('t.division collate "C", t.code collate "C"'), tail(so).slice(0, 120));

console.log("\n3. Seeds, bracket and rounds");
const seed = fn("_playoff_seed_draw"), draw = fn("_draw_playoff_round"), rounds = fn("playoff_rounds"), names = fn("playoff_round_name");
A("one table seeds the top playoff_field of the league table, the Rule 8.2 tie check kept", seed.includes("if v_field is not null then")
  && seed.includes("where y.pos <= v_field and y.unbroken);") && seed.includes("where x.pos <= v_field order by x.pos)));")
  && seed.includes("format('Season %s has %s clubs and its bracket takes the top %s', v_num, v_n, v_field)"));
A("two divisions: the season's divisions, exactly two, every club in one, each counted from the season", seed.includes("v_divs := public._season_divisions(p_season);")
  && seed.includes("if cardinality(v_divs) <> 2 then") && seed.includes("where nullif(ts.division, '') is null;")
  && seed.includes("select count(*) into v_n from public.standings_order(p_season, v_div);") && !seed.includes("from public.divisions"));
A("the draw reads the season's divisions, never the divisions table", draw.includes("v_divs := cardinality(public._season_divisions(p_season));") && !code(draw).includes("from public.divisions"));
A("round 1 of one table pairs bracket neighbors, the higher seed at home", draw.includes("v_br := public._bracket_order(v_field);")
  && draw.includes("if v_br[2 * v_i + 2] <= v_field then\n          v_hi := v_hi || v_seeds[v_br[2 * v_i + 1]];\n          v_lo := v_lo || v_seeds[v_br[2 * v_i + 2]];"));
A("later rounds pair neighboring parts of the bracket, never a reseed", draw.includes("v_g := (2 ^ (p_round - 1))::int;")
  && draw.includes("if v_br[v_i] <= v_field and v_seeds[v_br[v_i]] = any(v_adv) then v_seed := v_br[v_i]; v_cnt := v_cnt + 1; end if;")
  && draw.includes("v_hi := v_hi || v_seeds[least(v_alive[2 * v_i + 1], v_alive[2 * v_i + 2])];")
  && draw.includes("v_adv := v_adv || v_seeds[1 : array_length(v_br, 1) - v_field];"));
A("the series a round should hold, and the frozen seeds' size, by format", draw.includes("then case when p_round - 1 = 1 then v_field - array_length(v_br, 1) / 2")
  && draw.includes("else array_length(v_br, 1) / (2 ^ (p_round - 1))::int end") && draw.includes("<> coalesce(v_field, v_per * v_divs) then"));
/* v5.11 (review 2026-12-05, should-fix 3): Rule 8.3 and S2.9 give the higher seed home ice in every series, the final
   included, and Rule 8.1 fixes the seeding, so one table's final reads the frozen seeds, never the live table; two
   divisions keep the league-wide table and the tie flag */
A("one table's final: the two clubs left in frozen seed order, no tie raised; two divisions: the league-wide table and the tie flag as before",
  code(draw).includes("if v_field is not null then v_champs := array(select x.c from unnest(v_seeds) with ordinality x(c, o) where x.c = any(v_adv) order by x.o); "
    + "else v_champs := array(select x.code from public.standings_order(p_season, null) x where x.code = any(v_adv) order by x.pos); end if;")
  && code(draw).includes("if v_field is null then v_final_tie := (select count(distinct (x.pts, x.h2h, x.rw, x.diff, x.gf)) from public.standings_order(p_season, null) x where x.code = any(v_champs)) = 1; end if;")
  && code(fnOf(old, "_draw_playoff_round")).includes("v_champs := array(select x.code from public.standings_order(p_season, null) x where x.code = any(v_adv) order by x.pos);")
  && code(fnOf(old, "_draw_playoff_round")).includes("v_final_tie := (select count(distinct (x.pts, x.h2h, x.rw, x.diff, x.gf)) from public.standings_order(p_season, null) x where x.code = any(v_champs)) = 1;")
  && draw.includes("'the final needs two clubs and the bracket has %s'"));
/* the two-division path and the schedule are v4.40's, character for character */
const oldDraw = code(fnOf(old, "_draw_playoff_round")), newDraw = code(draw);
const keep = [
  "for v_blk in 0 .. v_divs - 1 loop v_block := v_seeds[v_blk * v_per + 1 : v_blk * v_per + v_per]; for v_i in 0 .. v_games1 - 1 loop v_hi := v_hi || v_block[v_byes + v_i + 1]; v_lo := v_lo || v_block[v_per - v_i]; end loop; end loop;",
  "for v_blk in 0 .. v_divs - 1 loop v_adv := v_adv || v_seeds[v_blk * v_per + 1 : v_blk * v_per + v_byes]; end loop;",
  "v_pow := 1; while v_pow * 2 <= v_per loop v_pow := v_pow * 2; end loop; v_games1 := case when v_per = v_pow then v_per / 2 else v_per - v_pow end; v_byes := v_per - 2 * v_games1; v_s2 := v_games1 + v_byes;"];
A("the two-division round 1, byes and round shape are v4.40's", keep.every((k) => oldDraw.includes(k) && newDraw.includes(k)));
const sched = (c) => c.slice(c.indexOf("v_today := (now() at time zone"));
A("the week, the 2-2-3 slate, home ice by game and the notices are v4.40's", sched(newDraw) === sched(oldDraw) && sched(newDraw).length > 2000);
const divRound = (c) => c.slice(c.indexOf("for v_blk in 0 .. v_divs - 1 loop v_block := array(select x.c"), c.indexOf("if coalesce(array_length(v_hi, 1), 0) = 0 then"));
A("a divisional round is v4.40's", divRound(newDraw) === divRound(oldDraw).replace(/end if; end if; $/, "end if; end if; ") && divRound(newDraw).length > 400, divRound(newDraw).slice(0, 80));
A("rounds: one table ceil(log2 N), two divisions as before", rounds.includes("case when f.field is not null then ceil(ln(f.field) / ln(2) - 1e-9)::int")
  && rounds.includes("else 1 + ceil(ln(public.playoff_per_div(p_season)) / ln(2) - 1e-9)::int end"));
A("names: one table semi-final then final; two divisions keep theirs", names.includes("when x.field is not null then case x.k - p_round when 1 then 'semi-final' when 2 then 'quarter-final'")
  && ["'division final'", "'division semi-final'", "'division quarter-final'", "'division round '"].every((s) => names.includes(s)));

/* the bracket and the one-table draw, replicated line for line from the record, run on fields of two to eight */
const bracket = (f) => { let v = [1]; while (v.length < f) { const m = v.length * 2, nb = []; v.forEach((x) => nb.push(x, m + 1 - x)); v = nb; } return v; };
A("the bracket order is the record's loop", fn("_bracket_order").includes("foreach x in array v loop v_nb := v_nb || x || (v_m + 1 - x); end loop;")
  && fn("_bracket_order").includes("while array_length(v, 1) < p_field loop"));
A("bracket slots: [1,2], [1,4,2,3], [1,8,4,5,2,7,3,6]", JSON.stringify(bracket(2)) === "[1,2]" && JSON.stringify(bracket(4)) === "[1,4,2,3]"
  && JSON.stringify(bracket(3)) === "[1,4,2,3]" && JSON.stringify(bracket(8)) === "[1,8,4,5,2,7,3,6]");
const kOf = (f) => Math.ceil(Math.log(f) / Math.LN2 - 1e-9);
/* play a field through: win(hi, lo) says who wins a series; returns each round's series as [hi, lo] seed numbers */
function play(f, win) {
  const br = bracket(f), k = kOf(f), out = [];
  let r1 = [];
  for (let i = 0; i < br.length / 2; i++) if (br[2 * i + 1] <= f) r1.push([br[2 * i], br[2 * i + 1]]);
  out.push(r1);
  let adv = r1.map(([h, l]) => win(h, l)).concat(Array.from({ length: br.length - f }, (_, i) => i + 1));
  for (let r = 2; r <= k; r++) {
    const exp = r - 1 === 1 ? f - br.length / 2 : br.length / Math.pow(2, r - 1);
    if (out[r - 2].length !== exp) throw new Error("round " + (r - 1) + " holds " + out[r - 2].length + " series, expected " + exp);
    let pairs = [];
    if (r === k) { const two = adv.slice().sort((a, b) => a - b); pairs = [[two[0], two[1]]]; }   // v5.11: the final by the frozen seeds, the lower number at home
    else {
      const g = Math.pow(2, r - 1), alive = [];
      for (let b = 0; b < br.length / g; b++) { const left = br.slice(b * g, (b + 1) * g).filter((s) => s <= f && adv.indexOf(s) >= 0); if (left.length !== 1) throw new Error("part " + b + " has " + left.length); alive.push(left[0]); }
      for (let i = 0; i < alive.length / 2; i++) pairs.push([Math.min(alive[2 * i], alive[2 * i + 1]), Math.max(alive[2 * i], alive[2 * i + 1])]);
    }
    out.push(pairs); adv = pairs.map(([h, l]) => win(h, l));
  }
  return out;
}
const chalk = (h) => h, J = (x) => JSON.stringify(x);
A("Season 2's four: 1 v 4 and 2 v 3, the winners in the final, two rounds", kOf(4) === 2 && J(play(4, chalk)) === "[[[1,4],[2,3]],[[1,2]]]");
A("an upset: the 1 v 4 winner meets the 2 v 3 winner, the higher seed at home", J(play(4, (h, l) => (h === 1 ? l : h))) === "[[[1,4],[2,3]],[[2,4]]]");
A("eight: 1/8, 4/5, 2/7, 3/6, then neighbors, never a reseed", J(play(8, (h, l) => (h === 2 || h === 4 ? l : h))) === "[[[1,8],[4,5],[2,7],[3,6]],[[1,5],[3,7]],[[1,3]]]");
A("six and three: the top seeds rest through round 1", J(play(6, chalk)) === "[[[4,5],[3,6]],[[1,4],[2,3]],[[1,2]]]" && J(play(3, chalk)) === "[[[2,3]],[[1,2]]]" && J(play(2, chalk)) === "[[[1,2]]]");

console.log("\n4. Clinches");
const cl = fn("check_playoff_clinches");
A("the season's clubs, their division that season", code(cl).includes("from public.season_club_ids(p_season) c(id) join public.teams tm on tm.id = c.id left join public.team_seasons ts on ts.season_id = p_season and ts.team_id = tm.id"));
A("one table races the league for its top playoff_field; two divisions race inside the division", cl.includes("v_berths := coalesce(v_field, v_per);")
  && cl.includes("where (v_field is not null or r.division = t.division) and r.team_id <> t.team_id and r.maxpts >= t.pts;") && cl.includes("if rivals_alive <= v_berths - 1 and t.pts > 0 then")
  && cl.includes("case when v_field is not null then 'league''s top ' else t.division || ' Division''s top ' end"));
A("pg_safeupdate: the temp table's delete and update keep `where true` (v3.01)", cl.includes("delete from pg_temp._clinch_calc where true;") && cl.includes("update pg_temp._clinch_calc set maxpts = pts + 2*remaining where true;")
  && cl.includes("/* v3.01: `where true` is NOT noise."));

console.log("\n5. The site's read, the self-checks and the rehearsal");
A("s2_league's seasons rows gain playoff_field on one exact anchor, once", record.includes("v_old constant text := '''playoff_floor_ruled'', s.playoff_floor_ruled,';")
  && record.includes("if n <> 1 then raise exception 'v5.11: the s2_league seasons anchor matched % times', n; end if;")
  && record.includes("''playoff_field'', s.playoff_field,';") && !/ea_club_id/.test(record.slice(record.indexOf("do $patch$"), record.indexOf("end $patch$;"))));
/* Season 1's rows, read from the live definitions on 2026-12-05 before this record, are held by the self-checks and the probe alike */
const S1 = { East: "1:BOS:East:58:0:22:9:210:false 2:NYI:East:57:0:22:-58:221:false 3:DET:East:56:0:22:-43:170:false 4:PIT:East:45:0:18:-12:177:false",
  West: "1:VAN:West:88:0:42:106:268:false 2:SEA:West:84:0:38:94:244:false 3:UTA:West:38:0:13:-58:166:false 4:DAL:West:33:0:12:-38:155:false",
  league: "1:VAN:West:88:0:42:106:268:false 2:SEA:West:84:0:38:94:244:false 3:BOS:East:58:0:22:9:210:false 4:NYI:East:57:0:22:-58:221:false 5:DET:East:56:0:22:-43:170:false 6:PIT:East:45:0:18:-12:177:false 7:UTA:West:38:0:13:-58:166:false 8:DAL:West:33:0:12:-38:155:false" };
const checks = record.slice(record.indexOf("do $check$"), record.indexOf("end $check$;"));
const reh = rec.slice(rec.indexOf("-- ---- REHEARSAL BEGIN ----"), rec.indexOf("-- ---- REHEARSAL END ----"));
A("Season 1's three tables are held by the self-checks and the rehearsal", Object.values(S1).every((s) => checks.includes("'" + s + "'") && reh.includes("'" + s + "'")));
A("Season 1's seeds, rounds and names are held too", ['\'{"seeds": ["BOS", "NYI", "DET", "VAN", "SEA", "UTA"]}\'::jsonb', "array['division semi-final', 'division final', 'final']"].every((s) => checks.includes(s) && reh.includes(s))
  && checks.includes("Season 1 must keep its two divisions"));
A("the rehearsal is commented out line by line and ends in an uncaught raise", reh.split("\n").slice(1).filter((l) => l.trim()).every((l) => l.startsWith("--"))
  && reh.includes("--   raise exception 'REHEARSAL OK (rolled back):%', out;") && !/exception when others/.test(reh)
  && (reh.match(/exception when /g) || []).length === 2 && (reh.match(/exception when check_violation then get stacked diagnostics con = constraint_name;/g) || []).length === 2);
A("it simulates two divisions and Season 2's one table of eight, 1 v 4 and 2 v 3, through to a champion", reh.includes("j->>'name' is distinct from 'division semi-finals'")
  && reh.includes("jsonb_build_array(jsonb_build_object('home', c[1], 'away', c[5]), jsonb_build_object('home', c[2], 'away', c[3]))")
  && reh.includes("jsonb_build_array(jsonb_build_object('home', c[2], 'away', c[5]))") && reh.includes("a.category = 'champion') is distinct from c[2]")
  && reh.includes("public.playoff_rounds(s3) <> 2") && reh.includes("'%out of the league''s top four (Rule 8.1)%'"));
A("the rehearsal moves the live table after seeding (c5 above c2) and still expects c2 at home in the final, with no tie flag",
  reh.includes("raise exception 'R4 setup: the live table did not put c5 above c2';") && reh.indexOf("R4 setup: the live table") < reh.indexOf("raise exception 'R4 the final: %', j;")
  && reh.includes("select 1 from public.notifications where title = 'Season 3 final: home ice needs a ruling'"));
/* v5.11 (review 2026-12-05, should-fix 6): one definition of "this season has divisions" */
const anchor6 = "  if exists (select 1 from public.team_seasons ts where ts.season_id = v_app.season_id and nullif(ts.division, '') is not null) then";
const patch6 = record.slice(record.indexOf("-- Part 8b"), record.indexOf("-- Part 9"));
A("office_found_owner_club asks public._season_divisions, patched on the exact line the structure record writes, once",
  structure.split(anchor6).length === 2 && patch6.includes("v_old constant text := $o$" + anchor6 + "$o$;")
  && patch6.includes("if cardinality(public._season_divisions(v_app.season_id)) > 0 then$n$;")
  && patch6.includes("if n <> 1 then") && patch6.includes("'public.office_found_owner_club(uuid, text)'::regprocedure")
  && checks.includes("v5.11 check: office_found_owner_club does not ask public._season_divisions"));
A("the result is recorded before applying, or still marked not applied", /NOT APPLIED YET|REHEARSAL \(2026-12-\d\d/.test(rec));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
