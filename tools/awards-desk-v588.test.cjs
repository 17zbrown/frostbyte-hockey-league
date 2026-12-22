/* v5.88 (2026-12-17): the Awards desk, a Staff Desk page for the commissioners and the Statistics and imports committee
   manager that ranks the candidates for every award the league hands out, records the pick and publishes it.
   Commissioner, 2026-12-17: "Create a page in the staff desk that is only visible to the commissioners and the statistics
   manager for awarding player of the week awards, season awards, "all team" awards for the season, and other relevant
   awards that are handed out by a league. to assist, give a few different options for each award to help them pick for
   the best options. Align the page with the Apple design skill like the rest of the site. Make the page feel built in, not
   bolted on." The rulings that day: Players of the Week "Your pick, else automatic"; the voted awards "Members vote on
   finalists"; also "Playoff MVP, Player of the Month, GM and Owner of the Year, Most Improved" and the All-CGHL Teams;
   publishing "A but it is posted on the site and in #news"; the posts "Just list the awarded players and their stats".
   The page is drawn and driven in a real browser by tools/ui/deskawards.test.cjs (node tools/ui/run.cjs deskawards): the
   gate, the lede's count, picks with Undo, a replaced pick, the pickers, the finalists and the teams, the publish sheets,
   focus, a phone, a failed read. The public side is driven by tools/ui/awards.test.cjs (the finalists' ballot, the league
   office's awards, the profile) and tools/ui/control.test.cjs (the commissioner's own ballot). This file pins what those
   suites cannot see:
   1. The wiring: the rail entry and its gate, the lede, the forwarders, the script's place, the search entry.
   2. The database record (sql/2026-12-17-awards-desk-v583.sql): the private picks table, the gate in every door, the
      grants, the top five, the finalists, the stories' words, the self-checks, the rehearsal and the apply.
   3. One definition on the public side: the model's finalists and office awards, read by the ballot, the Control Center,
      the Awards page and the profile; the Players of the Week wording by season.
   4. Rules 9.1, 9.2, 9.4 and S2.8 in the rendered book and the Season 2 site's copy; the grant audit's lists; the
      changelog entry, found by its version. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

const desk = R("src/s2/js/pages/desk.js"), aw = R("src/s2/js/pages/deskawards.js"), core = R("src/s2/js/core.js"), model = R("src/s2/js/model.js");
const league = R("src/s2/js/pages/league.js"), control = R("src/s2/js/pages/control.js"), profile = R("src/s2/js/pages/profile.js"), today = R("src/s2/js/pages/today.js");
const demo = R("src/s2/demo.html"), dcss = R("src/s2/css/desk.css");

console.log("1. The wiring");
A("the rail lists Awards after the Newsroom, the one pane with a hat of its own", desk.includes('["newsroom", "Newsroom"], ["awards", "Awards", "awards"], ["committees", "Committees"]];'));
A("...a pane with a hat shows only to a member who wears it, in the rail and at its address", desk.includes("function paneOpen(p) { return !p[2] || S2.has(p[2]); }") && desk.includes("PANES.filter(paneOpen).map(function (p) {") && count(desk, "paneOpen(p)") >= 2);
A("the hat: a commissioner, or the Statistics committee's manager (core.js S2.has)", core.includes('if (hat === "manager" || hat === "draftbid" || hat === "awards") {') && core.includes('hat === "awards" ? "statistics" : "draft"'));
A("the database's gate is read with the desk's other gates (awards_desk_may) and decides may(\"awards\")", desk.includes('maybe(rpcRd("awards_desk_may"), "awards_desk_may()")') && desk.includes('case "awards": return G.aw === true;'));
A("desk.js forwards the pane, its lede and its mount to js/pages/deskawards.js", desk.includes("function paneAwards() { return S2._deskawards.pane.apply(this, arguments); }") && desk.includes("awards: function () { return S2._deskawards.lede(); },")
  && desk.includes('if (st.view === "awards") S2._deskawards.mount();') && /awards: paneAwards[,\s}]/.test(desk));
A("deskawards.js exports exactly those three, and its pane is closed to anyone else in the database's own terms", aw.includes("S2._deskawards = { pane: pane, mount: mount, lede: lede };") && aw.includes('if (!DESK.may("awards")) return stateBox("lock", "For the commissioners and the Statistics manager"'));
const scripts = (demo.match(/<template id="s2-scripts">[\s\S]*?<\/template>/) || [demo])[0].match(/src="[^"]+"/g) || [];
A("the script loads once, right after the Availability pane's, both after the desk's", count(demo, 'src="js/pages/deskawards.js"') === 1 && scripts.indexOf('src="js/pages/deskawards.js"') === scripts.indexOf('src="js/pages/deskav.js"') + 1
  && scripts.indexOf('src="js/pages/deskav.js"') > scripts.indexOf('src="js/pages/desk.js"'), scripts.join(" "));
/* v6.15: the search's page rows are the menus' own (js/core.js S2.navIndex), so the Awards row is the Staff Desk's view with its hat, read
   through navTabs as the Workspaces menu reads it. It was a row typed in js/model.js behind has("awards") */
A("the search finds the Awards desk only for those who may open it", core.includes("S2.navIndex = function (extra) {") && core.includes("return v.slice(1).filter(function (x) { return !x[2] || S2.has(x[2]); })")
  && core.includes("colLinks(g, c).forEach(function (l) {") && model.includes("const out = S2.searchPages ? S2.searchPages() : [];") && !model.includes('label: "Awards desk"'));
A("one read and three writes, the doors the database guards: awards_desk, award_pick, award_unpick, award_publish", aw.includes('c.rpc("awards_desk", { p_season: null })') && count(aw, 'S2.write("award_pick"') >= 2 && count(aw, 'S2.write("award_unpick"') === 2
  && aw.includes('S2.write("award_publish", args(o), { sections: ["news", "honors"] })') && !/\.from\("award_picks"\)|\.from\("awards"\)/.test(aw));
A("a refusal is the database's own words in a toast, never a console error (the desk's house way); a failed read is loud", /no console error/.test(aw) && count(aw, "console.error(") === 2 && aw.includes('console.error("Staff Desk awards: the desk could not be read", e);'));
A("open pages re-read when an award is published (the news domain), and the desk's styles are a v5.88 block of its own", aw.includes('S2.live.on("news", function () {') && /v5\.88/.test(dcss) && dcss.includes(".dk-aw-row") && dcss.includes(".dk-aw-story"));
A("the page keeps the house rules: no dashes in its words", !DASHES.test(aw) && !DASHES.test(dcss));

console.log("\n2. The database record");
const SQLF = "sql/2026-12-17-awards-desk-v583.sql", sql = R(SQLF), reh = R("sql/2026-12-17-awards-desk-v583.rehearsal.sql");
/* the number the record was built and applied with. Should a parallel session ship this number first, the site ships the
   next one, and the applied record keeps its words (its header says so): the record's pins read BUILT, not the version */
const BUILT = "5.83", BUILT_RE = BUILT.replace(".", "\\.");
/* code only: the comments quote the commissioner's words, which name what the posts must not say */
const code = (b) => b.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*/g, "");
/* a function's newest definition, to its own closing dollar quote ($function$ or $$, as its header opens it) */
const fn = (name) => { const i = sql.lastIndexOf("create or replace function public." + name + "("); if (i < 0) return "";
  const m = /\bas (\$[a-z_]*\$)/.exec(sql.slice(i)); if (!m) return ""; const open = i + m.index + m[0].length, close = sql.indexOf(m[1], open);
  return close < 0 ? "" : sql.slice(i, close + m[1].length); };
A("the picks table is born private: RLS on, every grant revoked, then SELECT on the published columns only (who picked and when stay on the desk)",
  sql.includes("alter table public.award_picks enable row level security;") && sql.includes("revoke all on table public.award_picks from public, anon, authenticated;")
  && sql.includes("grant select (id, season_id, award, period, slot, profile_id, team_id, stat_line, place, published_at) on public.award_picks to anon, authenticated;")
  && sql.includes('create policy "published award picks are public" on public.award_picks for select to anon, authenticated using (published_at is not null);'));
A("one winner per award, period and slot; a finalist once; a player in one All-CGHL place", sql.includes("create unique index award_picks_one_winner on public.award_picks (season_id, award, coalesce(period, 0), slot) where award not like 'finalist\\_%';")
  && sql.includes("create unique index award_picks_one_finalist on public.award_picks (season_id, award, profile_id) where award like 'finalist\\_%';") && sql.includes("create unique index award_picks_one_slot_each on public.award_picks (season_id, profile_id) where award = 'all_cghl';"));
A("the gate is a commissioner or the seated Statistics manager (both read the ban), granted to signed-in members only",
  fn("awards_desk_may").includes("select coalesce(public.is_commissioner(), false)\n      or coalesce(public.is_committee_manager((select auth.uid()), 'statistics'), false)")
  && sql.includes("revoke all on function public.awards_desk_may() from public, anon, authenticated;") && sql.includes("grant execute on function public.awards_desk_may() to authenticated, service_role;"));
const DOORS = { awards_desk: "uuid", award_pick: "uuid, text, integer, text, uuid", award_unpick: "uuid", award_publish: "uuid, text, integer" };
A("each of the four doors: SECURITY DEFINER with an empty search_path, the gate first, PUBLIC and anon revoked, signed-in members granted",
  Object.keys(DOORS).every((d) => { const b = fn(d); return /security definer\s+set search_path to ''/.test(b) && /if not public\.awards_desk_may\(\) then/.test(b)
    && sql.includes("revoke all on function public." + d + "(" + DOORS[d] + ") from public, anon, authenticated;") && sql.includes("grant execute on function public." + d + "(" + DOORS[d] + ") to authenticated, service_role;"); }));
A("every helper is SECURITY DEFINER or plain SQL with an empty search_path, and granted to nobody", ["awards_board", "_award_lines", "potw_board", "_awards_news", "_awards_cands", "_awards_picks", "_awards_finalists_on"].every((h) => /set search_path to ''/.test(fn(h)))
  && ["awards_board(uuid, text, integer)", "potw_board(uuid, integer)", "_awards_news(uuid, text, text[])"].every((h) => sql.includes("revoke all on function public." + h + " from public, anon, authenticated;") && !sql.includes("grant execute on function public." + h)));
A("every write leaves an audit row", ["award_pick", "award_unpick", "award_publish"].every((d) => /perform public\.log_admin_action\(/.test(fn(d))));
A("Rule 9.1: a Player of the Week is chosen from the position's five highest-ranked players, refused in the rule's words otherwise",
  fn("award_pick").includes("if p_award like 'potw\\_%' and b.place > 5 then") && fn("award_pick").includes("is not among the five highest-ranked players at that position this week (Rule 9.1)."));
A("...and any pick must be on the award's board (eligible, enough games, the position played)", fn("award_pick").includes("from public.awards_board(p_season, p_award, p_period) x") && fn("award_pick").includes("is not among the eligible candidates for this award."));
A("Rule 9.2: three to five finalists, never a sixth, and the list closes once named", fn("award_pick").includes("if v_cnt >= 5 then raise exception 'An award has at most five finalists; take one off first (Rule 9.2).'")
  && fn("award_publish").includes("if v_n < 3 or v_n > 5 then raise exception 'Name three to five finalists first (Rule 9.2); % picked.'") && fn("award_pick").includes("These finalists have been named; the list is closed."));
A("...a vote goes only to a named finalist, and only finalists' votes count, from Season 2 on", fn("guard_award_ballot").includes("is not a finalist for %; a vote goes to one of its finalists (Rule 9.2).")
  && fn("guard_award_ballot").includes("The finalists for % have not been named yet; the vote opens when they are (Rule 9.2).") && fn("_award_leaders").includes("not public._awards_finalists_on(p_season)")
  && fn("_awards_finalists_on").includes("s.number >= 2"));
A("the All-CGHL Teams publish together, all twelve places filled", fn("award_publish").includes("if v_n <> 12 then raise exception 'Fill all twelve places on the two teams first; % filled.'"));
A("the stories are the title and one line per player, nothing else (\"Just list the awarded players and their stats\")",
  fn("award_publish").includes("v_line := k.tag || coalesce(' (' || k.club || ')', '') || ', ' || k.stat_line || '.';") && fn("award_publish").includes("v_title := 'Season ' || v_num || ' ' || v_label || ' finalists';")
  && fn("award_publish").includes("v_title := 'All-CGHL First Team: Season ' || v_num;") && fn("award_publish").includes("v_title := v_tag || ' named ' || v_label;")
  && !/hardware|chosen by|decided by the/i.test(code(fn("award_publish") + fn("_awards_news") + fn("_finalize_season_award"))));
A("a story goes out only through the league's door (notify_discord, discord_http_post), never a direct post", /public\.notify_discord|insert into public\.news/.test(fn("_awards_news")) && !/net\.http_post/.test(sql));
A("Players of the Week: Monday names the desk's pick, else the first place", new RegExp("v" + BUILT_RE + ' \\(commissioner, 2026-12-17: "Your pick, else automatic"\\)').test(fn("compute_potw")) && fn("compute_potw").includes("public.potw_board("));
A("the time Monday names the week is a marked limit (15:00 UTC is 11 AM ET once daylight time starts)", sql.includes("shortcut: the run is at 15:00 UTC, 11 AM ET once daylight time starts (the second Sunday of March), when a regular\n     season first runs past that Sunday"));
A("every stat line counts every game at every position played, by game_stats.is_goalie (no position lock)", fn("_award_lines").includes("is_goalie") && !/roster_spots[^;]*position[^;]*_award_lines/.test(fn("_award_lines")));
A("the honors list carries the named finalists, published picks only", sql.includes("where f.award like ''finalist\\\\_%'' and f.published_at is not null))\\n'"));
A("the migration checks itself and catches nothing (do $chk$ raises; no exception handler anywhere)", count(sql, "raise exception 'v" + BUILT + " check:") >= 10 && !/exception\s+when/i.test(sql));
/* v5.88 INCIDENT (2026-12-17, 20:09:59 to 20:11:09 UTC, rehearsal-lock-blocks-site): the first order took its locks at the top
   (the picks table's foreign keys on seasons, profiles and teams; the awards check swap) and the rehearsal's minute of probes
   held them, so the public site could not read the league for about 70 seconds. The order since: nothing before the last
   statement locks a table the site uses, and the last statement takes the locks under a 2 s lock_timeout of its own */
const LOCKS = sql.indexOf("\ndo $locks$"), lastStmt = LOCKS < 0 ? "" : sql.slice(LOCKS);
const picksTable = (/create table public\.award_picks \(([\s\S]*?)\n\);/.exec(sql) || [])[1] || "";
/* the top level before the last statement (comments and every dollar-quoted body taken out): the only table it names is the
   new one, so no statement before the last can lock a table the site uses, however it is written (alter, index, trigger,
   policy, lock, comment, grant) */
const topBefore = LOCKS < 0 ? "" : code(sql.slice(0, LOCKS)).replace(/(\$[a-z_]*\$)[\s\S]*?\1/g, " ");
const topTables = [...new Set([...topBefore.matchAll(/public\.([a-z_0-9]+)\b(?!\s*\()/g)].map((m) => m[1]))];
A("the lock order: the picks table is born without its foreign keys, and before the last statement the only table named is the new one",
  LOCKS > 0 && picksTable.includes("season_id uuid not null,") && !/references/i.test(code(picksTable)) && same(topTables, ["award_picks"])
  && LOCKS > sql.lastIndexOf("create or replace function public.") && LOCKS > sql.lastIndexOf("end $check$;") && LOCKS > sql.lastIndexOf("end $patch$;"), topTables);
A("the first statement limits every lock wait in the migration to half a second",
  /^set local lock_timeout = '500ms';$/m.test(sql) && code(sql).replace(/^\s+/, "").startsWith("set local lock_timeout = '500ms';"));
A("the last statement sets the half second again, then adds the four foreign keys as the columns had them and swaps the check",
  /end \$locks\$;\s*$/.test(sql) && lastStmt.indexOf("perform set_config('lock_timeout', '500ms', true);") > 0
  && lastStmt.indexOf("perform set_config('lock_timeout', '500ms', true);") < lastStmt.indexOf("alter table")
  && lastStmt.indexOf("alter table public.award_picks") < lastStmt.indexOf("alter table public.awards ")
  && lastStmt.includes("add constraint award_picks_season_id_fkey foreign key (season_id) references public.seasons(id) on delete cascade,")
  && lastStmt.includes("add constraint award_picks_profile_id_fkey foreign key (profile_id) references public.profiles(id),")
  && lastStmt.includes("add constraint award_picks_team_id_fkey foreign key (team_id) references public.teams(id) on delete set null,")
  && lastStmt.includes("add constraint award_picks_picked_by_fkey foreign key (picked_by) references public.profiles(id);")
  && lastStmt.includes("alter table public.awards drop constraint awards_category_check,\n    add constraint awards_category_check check (category = any (array[")
  && lastStmt.includes("'all_cghl_2_g']));"));
/* fail loud: a missing constraint reads as a failure (coalesce), and the keys are checked one by one, name, column, table, action */
A("the last statement checks what it built exactly: the category list, and each key's name, column, table and delete action",
  lastStmt.includes("if coalesce(position('all_cghl_2_g' in pg_get_constraintdef(") && lastStmt.includes("), 0) = 0 then")
  && lastStmt.includes("<> 'award_picks_picked_by_fkey:picked_by:profiles:a,award_picks_profile_id_fkey:profile_id:profiles:a,'\n        || 'award_picks_season_id_fkey:season_id:seasons:c,award_picks_team_id_fkey:team_id:teams:n' then")
  && lastStmt.includes("raise exception 'v" + BUILT + " check: award_picks does not have its four foreign keys as the columns had them';"));
/* v5.88: the first dry run on production (2026-12-17) stopped on a "char" joined to text by || without a cast */
A("the key check casts the delete action to text, which a \"char\" needs before || joins it",
  lastStmt.includes("|| ':' || c.confdeltype::text, ',' order by c.conname)") && !/confdeltype(?!::text)/.test(code(lastStmt)));
A("the record keeps the incident: when, what it locked, what the site saw", /INCIDENT, 2026-12-17, 20:09:58 to 20:11:09 UTC \(rehearsal-lock-blocks-site\)/.test(sql)
  && sql.includes("two anonymous reads\n-- hit the 3 s statement timeout, two signed-in reads the 8 s one, and one waited 5.8 s")
  && sql.includes("The runs as v5.80 (19:02 to 19:05)"));
/* the inner begin ... exception blocks record each refusal and roll back to their own savepoint; the rule is the last line:
   the closing raise is the DO body's own last statement, so nothing catches it and everything rolls back */
A("the rehearsal is kept as run: its last statement an uncaught raise, so everything rolled back", /raise exception 'REHEARSAL v5\.82 \(rolled back\):%', out;\s*end\s*\$reh\$;\s*$/.test(reh));
A("the apply is recorded: the migration's name and a grant audit of zero rows", new RegExp("Applied as migration v" + BUILT.replace(".", "") + "_awards_desk").test(sql) && /grant audit[^\n]*zero rows/i.test(sql));
A("the record keeps the house rules: no dashes, no Discord snowflakes", !DASHES.test(sql) && !DASHES.test(reh) && !/\b\d{17,19}\b/.test(sql + reh));

console.log("\n3. One definition on the public side");
A("the model: M.officePicks (Season 2 on, as public._awards_finalists_on), M.finalists and M.officeAwards, one holder lookup for every awards reader",
  model.includes("M.officePicks = (n) => n >= 2;") && model.includes("M.finalists = (n) => {") && model.includes("M.officeAwards = (n) =>") && count(model, "holderOf(") === 3 && model.includes("const holderOf = (a, what) => {")
  && model.includes('const h = holderOf(a, "M.votedAwards: Season " + n + "\'s " + a.category);'));
A("...office awards in the season's order (December before January), the teams in rink order", model.includes('at: [0, (+m[1] + 4) % 12]') && model.includes('const TEAM_SLOT = { lw: "LW", c: "C", rw: "RW", d1: "D", d2: "D", g: "G" };') && model.includes('label: "Player of the Month for " + MONTH[+m[1] - 1]'));
A("the ballot offers an award's finalists from Season 2 on, none before they are named, and says a vote for anyone else counts for nobody",
  league.includes("function ballotFinalists(cat) { return M.officePicks(VIEW.season) ? M.finalists(VIEW.season)[cat[0]] || [] : null; }") && league.includes('"Finalists to be named. The vote opens when they are"')
  && league.includes('"Your vote for " + pick.tag + " counts for nobody: pick a finalist"'));
A("the commissioner's own ballot in the Control Center reads the same finalists", control.includes("var fin = M().officePicks(n) ? M().finalists(n) : null;") && control.includes("pl = fin ? fin[a[0]] || [] : pool;"));
A("the Awards page lists the league office's awards after the ballot, each holder and line (Rule 9.4), and the profile carries them",
  league.includes("ballotSec() + officeSec() +") && league.includes("var list = M.officeAwards(VIEW.season); if (!list.length) return \"\";") && league.includes('rule("9.4")')
  && model.includes('give(h.id, { kind: "award", category: h.category, name: h.label, short: h.label, club: h.club, line: h.line })') && profile.includes('x.kind === "award" ? x.line + "." : awardLine(x)'));
A("Players of the Week are said the new way from Season 2 on, the old way for Season 1's weeks (Awards page, its lede, Today)",
  count(league, "the league office's pick from the top five, else the first place") === 2 && count(league, "M.officePicks(AW)") === 1 && count(league, "M.officePicks(VIEW.season) ? \"Players of the Week are named every Monday at 10 AM ET") === 1
  && today.includes("p: M.officePicks(M.view.season) ? \"Named every Monday at 10 AM ET:"));

console.log("\n4. The rulebook, the audit and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const secs = ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections);
const secOf = (sid) => secs.find((x) => x.id === sid) || { paragraphs: [] }, txt = (sid) => secOf(sid).paragraphs.join(" ");
const R91 = "Once the week's last game is final, a commissioner or the manager of the Statistics and imports committee may choose one of the five (5) highest-ranked players at each position, and may change or withdraw that choice until the Players of the Week are named. The player chosen is named; at a position where no player has been chosen, the highest-ranked player is named.";
const R92 = "Once the regular season's last game is final, a commissioner or the manager of the Statistics and imports committee names three (3) to five (5) finalists for each individual award, chosen from the eligible players the official record ranks for that award, and the finalists are published on the league website and in the league Discord's news channel. The vote on an award opens when its finalists are named, and a vote for any other player is not counted.";
const R94 = "An award is published on the league website and in the league Discord's news channel, naming each player awarded with the player's statistics, and is final once published.";
const RS28 = "Third, the manager of Statistics and imports, like a commissioner, may choose among the candidates for the Players of the Week, name and publish the finalists for the individual awards, and choose and publish the awards of the league office (Rules 9.1, 9.2 and 9.4).";
A("Rule 9.1 (rendered, basic format): named at 10:00 AM ET on Monday, the office's pick from the top five, else the first place; no longer chosen automatically",
  count(txt("9.1"), R91) === 1 && txt("9.1").includes("named at 10:00 AM ET on the Monday after the week") && !txt("9.1").includes("chosen automatically") && txt("9.1").includes("The league office also confers the awards of Rule 9.4."));
A("Rule 9.2: three to five finalists once the regular season ends, the vote opening when they are named, for a finalist on another club", count(txt("9.2"), R92) === 1 && txt("9.2").includes("for a finalist on another club and never for themselves, and may change it until the vote closes."));
A("Rule 9.4 (new): the league office's awards, who chooses them, when each may be published, and the published words", secOf("9.4").title === "Awards of the league office" && count(txt("9.4"), R94) === 1
  && ["a Player of the Month for each calendar month of the regular season", "the All-CGHL First Team and Second Team", "the Playoff MVP", "the General Manager of the Year and the Owner of the Year", "the Most Improved Player", "once all twelve (12) places are filled"].every((x) => txt("9.4").includes(x)));
A("Rule S2.8: three exceptions, the third the Statistics manager's awards", txt("S2.8").includes("with three exceptions.") && count(txt("S2.8"), RS28) === 1 && !txt("S2.8").includes("with two exceptions"));
A("the changed sections keep the house rules: no dashes, neutral pronouns", ["9.1", "9.2", "9.4", "S2.8"].every((x) => !DASHES.test(txt(x)) && !/\b(he|his|him|she|her)\b/.test(txt(x))));
const S2RB = R("src/s2/js/rulebook.js");
A("the Season 2 site's copy of the book carries all four (src/s2/js/rulebook.js)", [R91, R92, R94, RS28].every((x) => count(S2RB, x) === 1));
const audit = R("tools/sql/grant-audit.sql");
A("the grant audit: the five new client RPCs in check 4b, and who picked kept private on purpose in check 12", ["award_pick", "award_publish", "award_unpick", "awards_desk", "awards_desk_may"].every((x) => audit.includes("'" + x + "'"))
  && /award_picks\.picked_at/.test(audit) && /award_picks\.picked_by/.test(audit));
const log = (rb.changelog || []).find((x) => x.version === "5.88"), logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
A("the changelog has a 5.88 entry dated 2026-12-17, its keys in the order the build reads", !!log && log.dateIso === "2026-12-17" && same(Object.keys(log), ["version", "dateIso", "summary", "items"]), JSON.stringify(log && Object.keys(log)));
A("...it says what changed: the Awards desk, Players of the Week, the finalists, the league office's awards, the rules", /Awards desk/.test(logT) && /Players of the Week/.test(logT) && /finalists/.test(logT) && /All-CGHL/.test(logT) && /Rule 9\.4/.test(logT) && /Rule S2\.8/.test(logT), logT);
A("...and keeps the house rules: no dashes, no spaced hyphens, no gendered pronouns", !!log && !DASHES.test(logT) && !/ - /.test(logT) && !/\b(he|his|him|she|her)\b/i.test(logT));

console.log("\n" + pass + "/" + (pass + fail) + " checks passed" + (fail ? "\n" + fail + " FAILED" : ""));
process.exit(fail ? 1 : 0);
