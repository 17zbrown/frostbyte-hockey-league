/* v4.93 (2026-12-01): the older case and appeal holes a read-only review of v4.87 and v4.89 found (P3 to P10).
   Commissioner: "Yes, send fixes". Pins the SQL record and its rolled-back rehearsal (appeals linked only to the ruling
   they name, one per suspension by index, the flood guard's lock and caps, the route and club from the kind of case, the
   office doors, the trade request deadline, the reply notices, the ban's grounds and the banned filer), the Season 2
   form, the case-link resolver and the ban screen's appeal, Rules 2.3 and 7.2 in the rendered book, and the changelog
   entry, found by version. db/s2-deadline's sweep is held for the commissioner and must not ship here.
   Run: node tools/case-filing-rules-v493.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");

console.log("\n1. The SQL record");
const rec = R("sql/2026-12-01-case-filing-rules-v493.sql"), reh = R("sql/2026-12-01-case-filing-rules-v493.rehearsal.sql");
const body = rec.slice(rec.indexOf("do $patch$"));
A("the record quotes the go-ahead and names what is held", flat(rec).includes('"Yes, send fixes"') && /Held, and not touched here: Rule 7\.1/.test(flat(rec)));
A("eight anchors, each matched exactly once", (body.match(/\$o\$/g) || []).length === 16 && body.includes("if n <> 1 then raise exception 'v4.93: anchor % in % matched % times'"));
A("P3: link_appeal no longer links an appeal that names no suspension (the v4.86 ruling comment is kept)",
  body.includes("    null;\n  else$n$") && body.includes("v4.86 (commissioner, 2026-12-01): discipline may be appealed at any time, so no 48-hour window here */\n    null;"));
A("P3: one appeal per suspension is a unique index, and the flood guard locks per member",
  body.includes("create unique index if not exists action_requests_one_appeal_per_suspension on public.action_requests (suspension_id)\n  where type = 'appeal' and suspension_id is not null;")
  && body.includes("perform pg_advisory_xact_lock(hashtext('action_requests:' || new.profile_id::text));"));
A("P4: the cap counts league office cases only, and lets past a forfeit appeal and an appeal of a named, unappealed suspension",
  body.includes("and coalesce(route, '') <> 'manager';") && body.includes("if v_open >= 5 and not (new.type = 'forfeit_appeal'")
  && body.includes("new.type = 'appeal' and new.suspension_id is not null and exists ("));
A("P5: the route follows the kind for every API filer, and a trade request names the filer's own club this season",
  body.includes("if new.type = 'trade_request' then\n    new.route := 'manager';") && body.includes("    new.route := 'commissioner';")
  && body.includes("where rs.profile_id = new.profile_id and rs.season_id = v_season and rs.team_id = new.team_id"));
A("P5: assign_case and discipline_from_case refuse a club's case to anyone but a commissioner",
  (body.match(/if not public\.is_commissioner\(\) and exists \(select 1 from public\.action_requests a where a\.id = p_request and a\.route = 'manager'\) then/g) || []).length === 2);
A("P5: the trade request deadline guard is part 1 of db/s2-deadline only (no sweep)",
  body.includes("create trigger trg_trade_request_deadline before insert on public.action_requests") && body.includes("hint = 'trade_requests_closed'")
  && !/_deadline_sweep/.test(body.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*/g, "")));
A("P7: a reply on a trade request rings the three seats but the author, and the commissioners only with no front office",
  body.includes("unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) x(seat)") && body.includes("and coalesce(t.owner_profile_id, t.gm_profile_id, t.agm_profile_id) is not null) then"));
A("P8: a case with no season named is filed under the current one", body.includes("new.season_id := coalesce(new.season_id, public.current_season_id());"));
A("P9: a ban states its grounds, and a banned filer may file only an appeal",
  body.includes("raise exception 'Write the grounds for the ban: the member is shown them when they sign in (Rule 7.2).';")
  && body.includes("p.banned) and new.type is distinct from 'appeal' then"));
A("the guards are executable by no API role; nothing posts at apply time",
  body.includes("revoke all on function public.guard_case_insert() from public, anon, authenticated;") && body.includes("revoke all on function public.guard_trade_request_deadline() from public, anon, authenticated;")
  && !/discord_http_post|insert into public\.discord_dms/.test(body));

console.log("\n2. The rehearsal");
const between = reh.slice(reh.indexOf("-- >>> record\n") + "-- >>> record\n".length, reh.indexOf("-- <<< record\n"));
A("the rehearsal carries the record byte for byte", between === body, between.length + " vs " + body.length);
A("R0 shows every hole open first", reh.includes("if got <> 'a trade reversal appeal was linked to the suspension true; a complaint went to the club true,"));
A("the rehearsal ends in an uncaught raise and never commits",
  reh.trimEnd().split("\n").pop() === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("both files record the result", [rec, reh].every((s) => flat(s).includes("deadline: a trade request after Season 2's movement locks refused, hint trade_requests_closed")
  && flat(s).includes("P7 a reply on a seated club's request rings the Owner 1 and the commissioner 0") && !/filled in after the run/.test(s)));

console.log("\n3. The site");
const flows = R("src/s2/js/flows.js"), core = R("src/s2/js/core.js"), live = R("src/s2/js/live.js"), classic = R("src/live/part_live.js");
A("P3: an appeal of discipline names its ruling, from the member's own rows, and sends it as suspension_id",
  /* v5.03 (review of v4.93, ban-grounds 7, approved "Yes, send all"): "Season ban" became Rule 7.2's words */
  /* v6.13 (two-way rules check, mirror-discipline-v3): the four as Rule 7.2 names them, a suspension to a date included */
  flows.includes('var DISCIPLINE_WHAT = ["Formal warning", "Suspension counted in games", "Suspension to a date", "Suspension for the rest of a season"];')
  && flows.includes('{ k: "ruling", label: "Which one?", type: "select", req: true, opts: function () { return myRulings(); },')
  && flows.includes("if (d.ruling && DISCIPLINE_WHAT.indexOf(d.what) >= 0) row.suspension_id = d.ruling;"));
const what = (flows.match(/var APPEAL_WHAT = \[([^\]]*)\]/) || [])[1] || "";
A("P10: no forfeit ruling under 'at any time', on either site", what.length > 0 && !/Forfeit ruling/.test(what) && !/ban or penalty at any time/.test(flows) && !/ban or penalty at any time/.test(classic));
A("P8: the form names no season; the database files the case under the current one", !/season_id: view && view\.id \|\| null/.test(flows));
A("P6: a link to one case goes through #/case, which reads the case and opens it where its reader sees it",
  core.includes('var caseById = function (r) { var id = r && r.q && r.q.id; return id ? "#/case?id=" + encodeURIComponent(id) : null; };')
  && core.includes('S2.page("case", {') && /* v5.00 (ruling R7): the requests moved to the Overview */ core.includes('to = "#/hq?tab=overview";') && core.includes('if (row.profile_id === me) to = "#/you?tab=inbox&show=cases";'));
/* v5.57 (tenth review of v5.57): the appeal names the expelled member the screen was drawn for (pid), in the row and as the
   member the write is made for (opts.as) */
A("P9: the ban screen files the expelled member's appeal and never redraws over one being typed",
  live.includes("    var pid = A.profile.id;\n")
  && live.includes('S2.write("action_requests.insert", { row: { profile_id: pid, type: "appeal", route: "commissioner", subject: "Appeal of my expulsion", details: why } }, { as: pid })')
  && live.includes("if (el.dataset.drawn === key) return;"));

console.log("\n4. The rulebook and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
/* v6.14 (audit of 2026-12-22, rulesA-11): the limit is a standing rule (guard_trade_request_deadline refuses a request
   once the season's moves are locked, in every market season), so "and from Season 2 a request may not be filed" now
   reads "and a request may not be filed". Each check below that held the old sentence now holds the new one and also
   holds that the "from Season 2" words (T23old) are GONE from the same text. */
const T23 = "A player files a request only with the front office of the club they are rostered on in the current season, and a request may not be filed once that season's movement is locked (Rule 2.4).";
const T23old = "from Season 2 a request may not be filed";
const T72 = "An expelled member may file the appeal from that screen.";
for (const fmt of ["basic", "full"]) {
  const book = ctx.CG.rulebookForFormat(rb, fmt);
  const sec = (id) => (book.chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((s) => s.id === id) || { paragraphs: [] }).paragraphs.join(" ");
  /* trade requests are a basic-format paragraph of Rule 2.3; the shelved full format has none */
  if (fmt === "basic") A(fmt + ": Rule 2.3 limits a trade request to the player's own club and the movement deadline", sec("2.3").includes(T23) && !sec("2.3").includes(T23old));
  /* v5.03 (review of v4.93, site-book-tests 6): the full format carries the basic text in its appendix, A.2.3 paragraph 4 */
  if (fmt === "full") {
    const a23 = (book.chapters.flatMap((c) => c.sections).find((s) => s.id === "A.2.3") || { paragraphs: [] }).paragraphs[3] || "";
    A("full: Appendix A.2.3 paragraph 4 carries the same trade request limits", a23.includes(T23) && !a23.includes(T23old), a23.slice(0, 120));
  }
  A(fmt + ": Rule 7.2 says the expelled member appeals from the ban screen", sec("7.2").includes(T72));
}
/* E3 (commissioner, 2026-12-01: "Reword the rule"): Rule 7.1 says what the tools refuse, and the refusals citing it read true */
const T71 = "Where the league's tools can tell that an official is involved, because the official filed the matter, the matter was filed against them or names them, or it concerns their own suspension or record, the tools refuse that official's ruling, and the matter goes to another official or to a commissioner.";
const T71b = "discipline of a commissioner or a member of league staff is imposed, extended or lifted only by a commissioner, or by vote where Rule 7.2 requires one.";
for (const fmt of ["basic", "full"]) {
  const p2 = (ctx.CG.rulebookForFormat(rb, fmt).chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((s) => s.id === "7.1") || { paragraphs: [] }).paragraphs.join(" ");
  A(fmt + ": Rule 7.1 says the tools refuse an involved official's ruling where they can tell, and staff discipline is extended or lifted only by a commissioner",
    p2.includes(T71) && p2.includes(T71b) && !/do not stop an official mechanically/.test(p2));
}
A("the Season 2 site's copy is rebuilt", R("src/s2/js/rulebook.js").includes(T23) && !R("src/s2/js/rulebook.js").includes(T23old) && R("src/s2/js/rulebook.js").includes(T72) && R("src/s2/js/rulebook.js").includes(T71)
  && !/do not stop an official mechanically/.test(R("src/s2/js/rulebook.js")));
const log = rb.changelog.find((e) => e.version === "4.93");
A("v4.93 (found by version), plain words, no dashes, Rules 2.3, 7.1 and 7.2", log && log.dateIso === "2026-12-01" && [log.summary].concat(log.items).every((t) => !/—|–| - /.test(t))
  && log.items.some((i) => i === "Rules 2.3, 7.1 and 7.2."));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
