/* v5.00 (2026-12-02): the commissioner's rulings on the review of v4.91 to v4.93 (commissioner: "Yes, send all", each
   recommendation a ruling). Pins the SQL record and its rolled-back rehearsal (R2 expulsion appeals, R3 extensions
   appealed on their own, R4 departure lifts, R5 one open trade request, R6 a seat reads this season's requests), the
   Staff Desk (R2, R4, the Lift the ban caption), Team HQ (R6, R7: requests on the Overview), the #/case resolver, Rules
   2.3, 7.1 (R1), 7.2, 7.6 and S2.8 in the rendered book and the Season 2 copy, and the changelog entry, found by version.
   Run: node tools/rulings-r1-r7-v500.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

console.log("\n1. The SQL record");
const rec = R("sql/2026-12-02-rulings-r1-r7-v500.sql"), reh = R("sql/2026-12-02-rulings-r1-r7-v500.rehearsal.sql");
const body = rec.slice(rec.indexOf("alter table public.suspensions add column"));
A("the record says it shipped as v5.00 though applied as v498_rulings_r1_r7", /Shipped as v5\.00: a parallel session pushed v4\.98 and v4\.99/.test(rec) && /Applied as migration v498_rulings_r1_r7/.test(rec));
A("the record quotes the go-ahead and names what is held", flat(rec).includes('"Yes, send all"') && /Held, and not touched here: the rest of db\/s2-deadline/.test(flat(rec)));
A("twelve anchors, each matched exactly once, and the three lists must be the same length",
  (body.match(/\$o\$/g) || []).length === 24 && body.includes("if n <> 1 then raise exception 'v4.98: anchor % in % matched % times'")
  && body.includes("raise exception 'v4.98: % functions, % anchors, % replacements'"));
A("R2: an appeal naming no suspension from a banned member is a commissioner's to decide",
  body.includes("if new.suspension_id is null and exists (select 1 from public.profiles p where p.id = new.profile_id and p.banned) then")
  && body.includes("An appeal of an expulsion is decided only by a commissioner; for a ban entered on or after November 30, 2026"));   /* the database's own sentence (a dated sql record), which keeps its text. The Staff Desk's copy, below, was reworded */
A("R3: extended_at stamped by both extensions, appeal_of set under the lock, one appeal per decision, the notice and the cap read it",
  body.includes("add column if not exists extended_at timestamptz") && body.includes("add column if not exists appeal_of timestamptz")
  && body.includes("set games_total = games_total + p_games, extended_at = now(),") && body.includes("set ends_at = v_new, extended_at = now(),")
  && body.includes("new.appeal_of := coalesce(s.extended_at, s.created_at);") && body.includes("perform pg_advisory_xact_lock(hashtext('action_requests:' || new.profile_id::text));\n    new.appeal_of")
  && body.includes("drop index if exists public.action_requests_one_appeal_per_suspension;")
  && body.includes("create unique index if not exists action_requests_one_appeal_per_decision on public.action_requests (suspension_id, appeal_of) nulls not distinct")
  && body.includes("' An extension is a new decision: you may appeal it on its own, once, at any time (Rule 7.6).'")
  && body.includes("a.appeal_of is not distinct from coalesce(x.extended_at, x.created_at)"));
/* v5.00b INCIDENT: that line made every league read fail (s2_league runs as the caller, who cannot read suspensions); the
   hotfix record takes it out again, and the record says so */
A("R3: the league read's extended_at line was applied, and the v5.00b hotfix took it out (the incident is recorded)",
  body.includes("'extended_at', (select s.extended_at from public.suspensions s where s.id = x.id)") && /INCIDENT: the s2_league part of R3/.test(rec)
  && R("sql/2026-12-02-league-read-hotfix-v500b.sql").includes("v_new text := $n$)$n$;") && /must be probed as that role/.test(R("sql/2026-12-02-league-read-hotfix-v500b.sql")));
A("R4: a departure suspension is lifted by a non-commissioner only after a granted appeal",
  body.includes("if not public.is_commissioner() and coalesce(s.grounds, '') = 'departure'")
  && body.includes("a.suspension_id = p_id and a.status = 'resolved'"));
A("R5: one open trade request per player, for every filer, before the staff return; the league office cap skips one",
  body.includes("  if new.route = 'manager' then\n    perform pg_advisory_xact_lock") && body.includes("You already have an open trade request.")
  && body.includes("  if v_open >= 5 and coalesce(new.route, '') <> 'manager' and not (new.type = 'forfeit_appeal'"));
A("R6: the seats' clause in ar_read, ar_update and can_see_request reads the current season",
  (body.match(/route = 'manager' and public\.is_gm_of\(team_id\) and season_id = \(select public\.current_season_id\(\)\)/g) || []).length === 2
  && body.includes("or (r.route = 'manager' and public.is_gm_of(r.team_id) and r.season_id = (select public.current_season_id()))"));
A("self-checks, and nothing posts at apply time", body.includes("raise exception 'v4.98 check: the one-appeal index'") && !/discord_http_post|insert into public\.discord_dms/.test(body)
  && !/abandonment/.test(body.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*/g, "").replace(/'app\.abandonment_case'/g, "")));
A("no dashes in the record or the rehearsal", !DASHES.test(rec) && !DASHES.test(reh));

console.log("\n2. The rehearsal");
const between = reh.slice(reh.indexOf("-- >>> record\n") + "-- >>> record\n".length, reh.indexOf("-- <<< record\n"));
A("the rehearsal carries the record byte for byte", between === body, between.length + " vs " + body.length);
A("R0 shows every hole open first", reh.includes("if got <> 'R2 a committee manager denied an expulsion appeal 1; R3 an appeal of the extension after one of the suspension refused;"));
A("R2 checks the opposite cases too", reh.includes("a commissioner ' || n") && reh.includes("a commissioner with no appeal ") && reh.includes("one after the first is answered ")
  && reh.includes("this season''s: reads 1, opens true, answers 1"));
A("the rehearsal ends in an uncaught raise and never commits",
  reh.trimEnd().split("\n").pop() === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("the rehearsal names no member", !/'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'/.test(reh));
A("both files record the result", [rec, reh].every((s) => flat(s).includes("R3 a second appeal of the suspension refused, an appeal of the extension went in, a second appeal of the extension refused")
  && flat(s).includes("R6 a seat reads a Season 1 request 0, opens its thread false, answers it 0") && !/filled in after the run/.test(s)));

console.log("\n3. The site");
const desk = R("src/s2/js/pages/desk.js"), hq = R("src/s2/js/pages/hq.js"), core = R("src/s2/js/core.js");
A("R2: the desk offers an expulsion appeal's decision to a commissioner only, and says why",
  /* v5.06 (review of v5.03, v503-trade-appeals 0, "Yes, send all"): the expulsion appeal is read by the mark link_appeal sets
     (appeal_of), not by the filer's ban today, which mislabeled an older appeal and freed one decided after an unban */
  desk.includes('function expulsionAppeal(a) { return !!a && a.type === "appeal" && !a.suspension_id && !!a.appeal_of; }')
  && desk.includes("(G.commish || (!expulsionAppeal(x) && (LV.flip ? G.cm && !staffRole(x.filer)") && desk.includes("filer:profiles!action_requests_profile_id_fkey(gamertag,role,banned)")
  && desk.includes("An appeal of an expulsion is decided only by a commissioner. For a ban entered on or after November 30, 2026"));
A("R2: Lift the ban says whether a new vote or a commissioner decides, by the ban's date",
  desk.includes('var votedBan = !!R0.bannedAt && Date.parse(R0.bannedAt) >= Date.parse("2026-11-30T05:00:00Z");') && desk.includes("This ban predates the vote (November 30, 2026), so a commissioner decides its appeal (Rule 7.6)."));
A("R4: Lift on a departure suspension waits for a granted appeal, for anyone but a commissioner",
  /* v5.09 (review of v5.03, rulings-v500 3): the grant is read through a reopen (last_decision), not the status a reply reopens */
  desk.includes('var granted = r.grounds !== "departure" || (R0.appeals || []).some(function (q) { return q.suspension_id === r.id && (q.status === "resolved" || q.last_decision === "resolved"); });')
  && desk.includes(") && (cm || granted) ? '<button") && desk.includes('.eq("type", "appeal").not("suspension_id", "is", null)'));
A("R6: Team HQ reads the season's requests only", hq.includes('.eq("route", "manager").eq("team_id", tid).eq("season_id", sid)'));
const ov = hq.slice(hq.indexOf("function paneOverview(code)"), hq.indexOf("function nextInner(code)"));
const tr = hq.slice(hq.indexOf("function paneTrades(code)"), hq.indexOf("function paneTrades(code)") + 900);
A("R7: the requests are drawn on the Overview, outside the page settings, and no longer in Trades",
  ov.includes('<section class="hqx-block" data-w="treqs">\' + reqsLive(code)') && !/data-w="treqs"/.test(tr) && !/overview:/.test(hq.slice(hq.indexOf("var TAB_PAGE = {"), hq.indexOf("var TAB_PAGE = {") + 200)));
A("R7: a link to a trade request opens the Overview", core.includes('to = "#/hq?tab=overview";'));

console.log("\n4. The rulebook and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const T = {
  /* v6.14 (audit of 2026-12-22, rulesB-19): wording only, no ruling changed. Rule 7.1 is split at its semicolon and
     "shall nonetheless hand it" reads "shall still hand it". Rule 7.6 says "also" for "likewise". Rule 7.2 opens
     "A commissioner may, however, lift it" for "Notwithstanding the preceding sentence, a commissioner may lift it". */
  "7.1": "The league's tools do not refuse a commissioner's ruling, as a commissioner may act on any matter. A commissioner who is involved in a matter shall still hand it to another commissioner, as a duty under this rule.",
  "7.6": "An appeal of an expulsion is also decided only by a commissioner, who, for an expulsion decided by vote, enters the result of the new vote.",
  "7.6b": "The extension of a suspension is a new decision, which may itself be appealed once.",
  "7.2": "A commissioner may, however, lift it at any time.",
  "S2.8": "A committee manager lifts a suspension under paragraph 7 of Rule 7.2 only once the member's appeal of it is granted, and does not decide the appeal of an expulsion, which only a commissioner decides (Rule 7.6).",
  "2.3": "each may read and answer the request whatever access the Owner has set for that seat (Rule 2.6)",
  /* v5.06 (commissioner, 2026-12-03, "Yes, send all"; review of v5.03, rulings-v500 0): R5 counts the open request with the
     club the player is on, this season, and the filer may withdraw one */
  "2.3b": "A player may have one (1) open trade request at a time with the club they are rostered on in the current season, and may file another once the front office has resolved or denied it or the player has withdrawn it. The player who filed a request may withdraw it at any time before it is decided. A request filed in an earlier season, or with a club the player has since left, does not count against this limit. A club's front office reads only the requests filed in the current season."
};
for (const fmt of ["basic", "full"]) {
  const book = ctx.CG.rulebookForFormat(rb, fmt);
  const sec = (id) => (book.chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((s) => s.id === id) || { paragraphs: [] }).paragraphs.join(" ");
  A(fmt + ": Rules 7.1 (R1), 7.2 (R4) and 7.6 (R2, R3) carry the rulings", sec("7.1").includes(T["7.1"]) && sec("7.2").includes(T["7.2"]) && sec("7.6").includes(T["7.6"]) && sec("7.6").includes(T["7.6b"]));
  if (fmt === "basic") A("basic: Rules S2.8 (R2, R4) and 2.3 (R5, R6, R7) carry the rulings", sec("S2.8").includes(T["S2.8"]) && sec("2.3").includes(T["2.3"]) && sec("2.3").includes(T["2.3b"]));
}
const s2 = R("src/s2/js/rulebook.js");
A("the Season 2 site's copy is rebuilt", Object.keys(T).every((k) => s2.includes(T[k])));
const log = rb.changelog.find((e) => e.version === "5.00");
A("v5.00 (found by version), plain words, no dashes, the rules named", log && log.dateIso === "2026-12-02" && [log.summary].concat(log.items).every((t) => !DASHES.test(t) && !/ - /.test(t))
  && log.items.some((i) => i === "Rules 2.3, 7.1, 7.2, 7.6 and S2.8."));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
