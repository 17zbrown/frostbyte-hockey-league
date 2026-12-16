/* v5.37 (2026-12-12): the draft player card links a pool player's EASHL stats on ChelHead, for club management and staff.
   Commissioner, 2026-12-12: "are you able to add a link to each player's draft pool box that managers can click on to see
   their stats from https://chelhead.com/home ? ... The site uses console gamertags to search players." Asked "Do you rule
   that every club's management and league staff may see a pool player's console name through a ChelHead link, so I can
   build it before tonight's draft?", the commissioner answered "Yes, build it".
   Pins the SQL record and its recorded rehearsal (the one door, who may read, the pool, the grants), the draft room (asked
   once through that door, never a direct read of the console name, the link built from it, kept to pool players, an
   unread answer said), the house icon and styles, the UI mock's default answer, Rule 1.1 in the RENDERED book and the
   Season 2 site's copy, the captions that say who sees a console name, and the changelog entry, found by version.
   v5.37b (same day, found checking v5.37 live): the pool is the pick door's, no roster spot this season, so a player taken
   off a roster for a suspension or whose pick is reversed keeps the link (sql/2026-12-12-draft-chelhead-pool-v537b.sql).
   Browser checks: tools/ui/draftroom.test.cjs ("the ChelHead link (v5.37)").
   Run: node tools/draft-chelhead-v537.test.cjs
   When a check fails, fix the code or the text, never the check. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const noDash = (t) => !DASHES.test(t) && !/ - /.test(t);
/* SQL with its comments taken out, so a check on what the code does is not met by a comment about it */
const sqlCode = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*/g, "");

/* ------------------------------------------------------------------ the SQL record */
console.log("## the SQL record");
const sql = R("sql/2026-12-12-draft-chelhead-v537.sql"), code = sqlCode(sql);
const head = sql.split("\n").filter((l) => l.startsWith("--")).map((l) => l.replace(/^--\s?/, "")).join(" ").replace(/\s+/g, " ");
const fn = code.slice(code.indexOf("create or replace function public.draft_pool_console_names"), code.indexOf("$fn$;"));
A("it quotes the request and the ruling",
  head.includes("are you able to add a link to each player's draft pool box that managers can click on to see their stats from https://chelhead.com/home ?")
  && head.includes("Do you rule that every club's management and league staff may see a pool player's console name through a ChelHead link") && head.includes('"Yes, build it"'));
A("one door: draft_pool_console_names(p_season integer), a STABLE SECURITY DEFINER read with an empty search_path",
  /create or replace function public\.draft_pool_console_names\(p_season integer\)\s+returns table \(profile_id uuid, console_name text\)\s+language plpgsql\s+stable\s+security definer\s+set search_path to ''/.test(code));
A("who: a commissioner, staff, or an Owner, GM or AGM of a club of that season who is neither banned nor barred from management",
  fn.includes("if v_me is null or not (") && fn.includes("public.is_commissioner() or public.is_staff()")
  && /from public\.team_seasons ts join public\.teams t on t\.id = ts\.team_id\s+where ts\.season_id = v_season\s+and v_me in \(t\.owner_profile_id, t\.gm_profile_id, t\.agm_profile_id\)/.test(fn)
  && fn.includes("and not public.is_banned(v_me) and not public.is_management_banned(v_me)"));
A("anyone else is refused 42501 with the rule's words; an unknown season number is refused P0002",
  fn.includes("raise exception 'Console names are for club management and league staff (Rule 1.1).' using errcode = '42501';")
  && /select s\.id into v_season from public\.seasons s where s\.number = p_season;\s+if v_season is null then\s+raise exception 'No Season %\.', p_season using errcode = 'P0002';/.test(fn));
A("what (v5.37 as applied): not declined, draft-eligible, not banned, the sign-up's console name, trimmed, never blank",
  fn.includes("select sr.profile_id, btrim(sr.platform_gamertag)") && fn.includes("sr.season_id = v_season and sr.status <> 'declined'")
  && fn.includes("btrim(coalesce(sr.platform_gamertag, '')) <> ''")
  && fn.includes("public.is_draft_eligible(sr.profile_id, v_season)") && fn.includes("not public.is_banned(sr.profile_id)"));
A("a read only: the function inserts, updates and deletes nothing", fn.length > 200 && !/\b(insert\s+into|update\s+public\.|delete\s+from)\b/i.test(fn));
A("grants: revoked from public, anon and authenticated; EXECUTE to authenticated alone",
  code.includes("revoke all on function public.draft_pool_console_names(integer) from public, anon, authenticated;")
  && code.includes("grant execute on function public.draft_pool_console_names(integer) to authenticated;")
  && (code.match(/grant execute on function public\.draft_pool_console_names/g) || []).length === 1);
A("self-checks raise on anon EXECUTE, a lost authenticated EXECUTE, a non-definer, a volatile function or a search_path",
  ["v5.37: anon may execute", "v5.37: authenticated lost EXECUTE", "v5.37: not SECURITY DEFINER", "v5.37: not STABLE", "v5.37: search_path is not empty"].every((t) => code.includes(t)));
A("no dashes in the record's prose", noDash(head), head.match(/.{40} - .{40}/));
const reh = R("sql/2026-12-12-draft-chelhead-v537.rehearsal.sql");
A("the rehearsal is recorded: the refusals, the same 115 rows for a seat, staff and the commissioner, exactly the pool, three refused seats, the grants",
  /signed-out:refused\(42501\)/.test(reh) && /member:refused\(42501/.test(reh) && /season99:refused\(P0002\)/.test(reh)
  && /seat rows=115 distinct=115 staff rows=115/.test(reh) && /commissioner rows=115 outside-pool=0 pool-missing=0/.test(reh)
  && /mgmt-banned:refused\(42501\)/.test(reh) && /club-not-in-season:refused\(42501\)/.test(reh) && /banned:refused\(42501\)/.test(reh)
  && /anon=false public=false authenticated=true/.test(reh));
A("the rehearsal ends on an UNCAUGHT raise, so it kept nothing", /raise exception 'REHEARSAL v5\.37 \(rolled back\):%', out;\s*end\s*\$reh\$;\s*$/.test(reh));
A("the rehearsal ran the record's own function body", reh.includes(sql.slice(sql.indexOf("create or replace function"), sql.indexOf("$fn$;") + 5)));
A("the record names the rehearsal and its result", sql.includes("Rehearsed 2026-12-12 (sql/2026-12-12-draft-chelhead-v537.rehearsal.sql), rolled back:"));

/* v5.37b (2026-12-12, the live check of v5.37): the pool is the pick door's. v5.37 borrowed _undrafted_left's "has held no
   roster spot this season" (roster_tenures), which left out a player taken off a roster for a suspension and would have left
   out a player whose pick is reversed (the spot is deleted, the ended tenure stays); draft_make_pick refuses only a player
   with a roster spot this season. The newest record is the live definition, so the pool is pinned there. */
console.log("\n## the pool follows the pick door (v5.37b)");
const sqlb = R("sql/2026-12-12-draft-chelhead-pool-v537b.sql"), codeb = sqlCode(sqlb);
const fnb = codeb.slice(codeb.indexOf("create or replace function public.draft_pool_console_names"), codeb.indexOf("$fn$;"));
const defs = fs.readdirSync(path.join(__dirname, "..", "sql")).filter((f) => /\.sql$/.test(f) && !/\.(rehearsal|reverse)\.sql$/.test(f)
  && R("sql/" + f).includes("create or replace function public.draft_pool_console_names")).sort();
A("two records define the door, and the follow-up is the later one", JSON.stringify(defs) === JSON.stringify(["2026-12-12-draft-chelhead-pool-v537b.sql", "2026-12-12-draft-chelhead-v537.sql"])
  && sqlb.startsWith("-- v5.37b (2026-12-12): the ChelHead link's pool is the pick door's pool."), defs.join(", "));
A("what: no roster spot this season (roster_spots, as draft_make_pick), never a past tenure; still not declined, draft-eligible, not banned, a trimmed console name",
  fnb.includes("not exists (select 1 from public.roster_spots rs where rs.season_id = v_season and rs.profile_id = sr.profile_id)") && !/roster_tenures/.test(fnb)
  && fnb.includes("select sr.profile_id, btrim(sr.platform_gamertag)") && fnb.includes("sr.season_id = v_season and sr.status <> 'declined'")
  && fnb.includes("btrim(coalesce(sr.platform_gamertag, '')) <> ''") && fnb.includes("public.is_draft_eligible(sr.profile_id, v_season)") && fnb.includes("not public.is_banned(sr.profile_id)"));
A("who is unchanged in the follow-up", fnb.includes("public.is_commissioner() or public.is_staff()") && fnb.includes("and not public.is_banned(v_me) and not public.is_management_banned(v_me)")
  && fnb.includes("raise exception 'Console names are for club management and league staff (Rule 1.1).' using errcode = '42501';")
  && /create or replace function public\.draft_pool_console_names\(p_season integer\)\s+returns table \(profile_id uuid, console_name text\)\s+language plpgsql\s+stable\s+security definer\s+set search_path to ''/.test(codeb));
A("its self-checks raise on any EXECUTE beyond authenticated, a non-definer, a volatile function, a search_path, or a pool that reads tenures",
  ["v5.37b: anon may execute", "v5.37b: PUBLIC may execute", "v5.37b: authenticated lost EXECUTE", "v5.37b: not SECURITY DEFINER", "v5.37b: not STABLE",
    "v5.37b: search_path is not empty", "v5.37b: the pool does not read this season''s roster spots"].every((t) => codeb.includes(t)));
const rehb = R("sql/2026-12-12-draft-chelhead-pool-v537b.rehearsal.sql");
A("the follow-up's rehearsal ran its body, ended on an UNCAUGHT raise, and is recorded: 116 rows, exactly the pick door's pool, a staged reversed pick back in",
  rehb.includes(sqlb.slice(sqlb.indexOf("create or replace function"), sqlb.indexOf("$fn$;") + 5))
  && /raise exception 'REHEARSAL v5\.37b \(rolled back\):%', out;\s*end\s*\$reh\$;\s*$/.test(rehb)
  && /seat rows=116 distinct=116 staff rows=116 commissioner rows=116 outside-pick-door=0 pick-door-missing=0/.test(rehb)
  && /given-a-spot:left spot-deleted:back \(tenure kept=true\)/.test(rehb) && /anon=false public=false authenticated=true/.test(rehb));
A("the follow-up record says it was applied, with the grant audit", sqlb.includes("Applied 2026-12-12 at 12:36 PM ET as migration v537b_draft_chelhead_pool")
  && sqlb.includes("tools/sql/grant-audit.sql returned zero rows"));
A("no dashes in the follow-up's prose", [sqlb, rehb].every((t) => noDash(t.split("\n").filter((l) => l.startsWith("--")).join(" "))));

/* ------------------------------------------------------------------ the draft room */
console.log("\n## the draft room");
const dr = R("src/s2/js/pages/draft.js"), core = R("src/s2/js/core.js"), css = R("src/s2/css/league.css");
A("asks the one door with the season number, through the room's client", dr.includes('sb.rpc("draft_pool_console_names", { p_season: drSeasonNo() })'));
A("never reads the console name itself", !/platform_gamertag/.test(dr));
A("asked for a signed-in front office, staffer or commissioner only, once per member and season",
  dr.includes("function drConKey() { var s = drSess(), n = drSeasonNo(); return s.user && (s.seat || s.isStaff || s.isCommissioner) && n ?")
  && dr.includes("if (!k || (CON.key === k && (CON.asking || CON.map || CON.err))) return;"));
A("asked at the room's door and when a card opens", /drDeptAsk\(\);\n\s+drConAsk\(\);/.test(dr) && /function drPeek\(pid\) \{\n\s+var p = M\.player\(pid\);\n\s+drConAsk\(\);/.test(dr));
A("the link: ChelHead's player page by the console name, encoded then escaped, in a new tab with no opener or referrer",
  dr.includes('var DR_CHELHEAD = "https://chelhead.com/view-player/common-gen5/";') && dr.includes("esc(DR_CHELHEAD + encodeURIComponent(CON.map[pid]))")
  && dr.includes('target="_blank" rel="noopener noreferrer"') && dr.includes("EASHL stats on ChelHead") && dr.includes('<i class="sr"> (opens in a new tab)</i>'));
A("only for a player still in the pool, and only from this member's own answer",
  dr.includes("if (k && CON.key === k && drPoolLive().some(function (x) { return x.id === pid; })) {"));
A("an unread answer is said on the card and logged, never read as no console name",
  dr.includes('"The ChelHead link could not be loaded (" + CON.err + "). Reload the page to try again."')
  && dr.includes('console.error("draft room: draft_pool_console_names could not be read", e)') && dr.includes("CON.map = null; CON.err = drErr(e);"));
/* v5.65 moved this pin only: the same in-place swap of the links row, now inside S2.keepFocus scoped to the card's sheet */
A("the answer lands in the open card in place (the links row only), focus kept within the card",
  dr.includes("if (box) S2.keepFocus(function () { box.outerHTML = drPkLinks(DR_PK_OPEN.pid); }, DR_PK_OPEN.el);") && dr.includes(".then(function () { CON.asking = false; drPkRelink(); });"));
A("the Full player page link stays, and only a #/ link closes the card (the ChelHead link leaves it open)",
  dr.includes('<a class="arrow lg-pk-go" href="\' + esc(p ? p.href : "#/player/" + pid) + \'"><span>Full player page</span>\'') && dr.includes("if (e.target.closest('a[href^=\"#/\"]')) sh.close();"));
A("the outbound arrow joins the house icons; the links row and the arrow's hover are styled, hover on a pointer only",
  core.includes("out: '<path d=\"M7 17L17 7\"/><path d=\"M9 7h8v8\"/>',") && css.includes(".lg-pk-links { display: flex; flex-wrap: wrap;")
  && css.includes("@media (hover: hover) and (pointer: fine) { .arrow.lg-pk-out:hover svg { transform: translate(3px, -3px); } }"));
/* v5.37 (found by tools/ui/draftroom.test.cjs before the push): a second top-level `var DR_PK` for the open card silently
   replaced the card's tile table, so no card opened at all. A Season 2 script is one IIFE whose top level sits two spaces
   in, so a name declared twice there is always that bug. cg-engine.js is left out: it is not laid out that way, and its
   two-space lines are function bodies. */
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : /\.js$/.test(e.name) ? [path.join(d, e.name)] : []);
const twice = [];
for (const f of walk(path.join(__dirname, "..", "src/s2/js"))) {
  if (/cg-engine\.js$/.test(f)) continue;
  const seen = {};
  for (const m of fs.readFileSync(f, "utf8").matchAll(/^  (?:var|function) ([A-Za-z_$][\w$]*)/gm)) { if (seen[m[1]]) twice.push(path.basename(f) + ":" + m[1]); seen[m[1]] = 1; }
}
A("no Season 2 script declares a top-level name twice (the later one silently replaces the first)", twice.length === 0, twice.join(", "));
const mock = R("tools/ui/mock/index.cjs");
A("the UI mock answers the door as production does: the pool to a seat, staff or a commissioner; 42501 to a member; 401 signed out",
  mock.includes("draft_pool_console_names: s.isCommissioner || s.isStaff || s.seat ? ok([])")
  && mock.includes('fail("42501", "Console names are for club management and league staff (Rule 1.1).")')
  && mock.includes('fail("42501", "permission denied for function draft_pool_console_names"), { status: 401 })'));

/* ------------------------------------------------------------------ Rule 1.1, rendered */
console.log("\n## Rule 1.1");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const book = (fmt) => ctx.CG.rulebookForFormat(rb, fmt).chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections);
const text = (fmt, id) => ((book(fmt).find((s) => s.id === id) || { paragraphs: [] }).paragraphs || []).join(" ");
const POOL = "While a player remains in a season's draft pool, the management of every club of that season may also see the player's console name, through the draft room's link to the player's EASHL statistics on ChelHead, an independent statistics site.";
const MATCH = "EA reports each player's box-score line under the player's console name, and the league matches each line to a member by the in-game names on the member's profile.";
const r11 = text("basic", "1.1");
A("basic format: Rule 1.1 grants the draft pool exception", r11.includes(POOL), r11.slice(0, 300));
A("...keeps the console name from the public otherwise", r11.includes("it is shown to the management of the player's club and to league staff rather than publicly."));
A("...says how box scores are matched, and no longer that the EA ID is the name they are matched on",
  r11.includes(MATCH) && !/the name the league's box scores are matched on/.test(r11));
A("...and still says the EA ID is public so members can find the player", r11.includes("The EA ID is shown on the player's public profile and in the player directory so that any member can find the player in-game."));
A("the new rule text has no dashes", noDash(POOL) && noDash(MATCH));
const s2book = R("src/s2/js/rulebook.js");
A("the Season 2 site's rulebook copy carries the same text, without the old sentence",
  s2book.includes(POOL) && s2book.includes(MATCH) && !s2book.includes("The EA ID is the name the league's box scores are matched on"));

/* ------------------------------------------------------------------ the captions */
console.log("\n## who sees a console name, everywhere the site says it");
const flows = R("src/s2/js/flows.js"), you = R("src/s2/js/pages/you.js"), office = R("src/s2/js/pages/office.js");
const SIGNUP = "Shown to your club's management and to league staff, never publicly. While you are in the draft pool, every club's management may also see it, to look up your EASHL stats (Rule 1.1).";
const YOU = "Your console name is seen only by your club's management and league staff, and, while you are in the draft pool, by every club's management.";
const PRIV = "Your console name is visible only to your club's management and league staff, with one exception: while you are in a season's draft pool, the management of every club in that season can see it through the draft room's link to your EASHL statistics on ChelHead, an independent statistics site. Following that link sends your console name to ChelHead.";
A("the sign-up form's help line under the console name", flows.includes(SIGNUP));
A("the You page's footer under the details", you.includes(YOU));
A("the Privacy page: the console name is stored, who sees it, and that the link sends it to ChelHead", office.includes("<b>From you:</b> your EA ID, platform and console name,") && office.includes(PRIV));
A("the captions have no dashes", [SIGNUP, YOU, PRIV].every(noDash));

/* ------------------------------------------------------------------ the changelog */
console.log("\n## the changelog");
const log = rb.changelog.find((e) => e.version === "5.37");
A("v5.37 (found by version): dated, plain words, no dashes, the ChelHead link and Rule 1.1 named",
  !!log && log.dateIso === "2026-12-12" && [log.summary].concat(log.items).every(noDash) && /ChelHead/.test(log.summary) && log.items.some((i) => /Rule 1\.1/.test(i)), log && JSON.stringify(log));

console.log("\n" + n + " checks, " + fail + " failed");
process.exit(fail ? 1 : 0);
