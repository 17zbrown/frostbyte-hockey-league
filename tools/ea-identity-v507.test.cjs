/* v5.07 (2026-12-03): ruling R10, the EA identity (commissioner: "Yes, send all"; review of v4.97 to v5.03, ea-identity 0
   to 2). Pins the SQL record and its rolled-back rehearsal (the member lock on the EA ID and the EA account link, the sign-up
   freeze, the EA ID change request and its decision door, the audit rows), the importer's club check, the site (the request
   card, the read-only EA ID in the sign-up, profile and Settings forms, the Staff Desk's decision), Rule 1.1 rendered and the
   changelog entry, found by version.
   Run: node tools/ea-identity-v507.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

console.log("\n1. The SQL record");
const rec = R("sql/2026-12-03-ea-identity-v507.sql"), reh = R("sql/2026-12-03-ea-identity-v507.rehearsal.sql");
const body = rec.slice(rec.indexOf("alter table public.action_requests drop constraint action_requests_type_check"));
A("the record quotes the go-ahead and the ruling, and checks the live data first", flat(rec).includes('"Yes, send all"') && flat(rec).includes("one EA ID is shared by two profiles"));
A("a member no longer changes their own EA account link or, once signed up, their EA ID; a copy of another's is refused",
  body.includes("if new.ea_player_id is distinct from old.ea_player_id and pg_trigger_depth() = 1 then")
  && body.includes("and exists (select 1 from public.season_registrations sr where sr.profile_id = new.id) then")
  && body.includes("lower(btrim(coalesce(x.ea_id, ''))) = lower(btrim(new.ea_id))) then") && (body.match(/hint = 'ea_by_request'/g) || []).length >= 4);
A("the lock sits after the trusted and commissioner return, so the importer, the relink and the office still write",
  body.indexOf("$n$if public.trusted_writer() or public.is_commissioner() then return new; end if;") < body.indexOf("pg_trigger_depth() = 1 then"));
A("a sign-up keeps the EA ID it was made with", body.includes("'A sign-up keeps the EA ID it was made with. To change your EA ID, file an EA ID change request in the Action Center (Rule 1.1).'"));
A("the request: its type, its column, one open at a time, a value that differs", body.includes("'forfeit_appeal'::text, 'ea_id_change'::text]));")
  && body.includes("add column if not exists requested_ea_id text;") && body.includes("'You already have an EA ID change request open.") && body.includes("'That is already the EA ID on your profile.'"));
A("the decision: league staff or a commissioner, never one's own, never onto another's EA ID, through the trusted door",
  body.includes("create or replace function public.decide_ea_id_change(p_request uuid, p_approve boolean, p_note text)")
  && body.includes("'This is your own request, so another official or a commissioner decides it (Rule 7.1).'")
  && body.includes("'That EA ID is on another member''s profile. A commissioner clears it there first (Rule 1.1).'")
  && body.includes("update public.season_registrations set ea_id = req.requested_ea_id") && body.includes("grant execute on function public.decide_ea_id_change(uuid, boolean, text) to authenticated;"));
A("every change writes an audit row, on profiles and sign-ups", body.includes("create trigger profiles_audit_ea_identity after update of ea_id, ea_player_id on public.profiles")
  && body.includes("create trigger registrations_audit_ea_identity after update of ea_id on public.season_registrations") && body.includes("'ea_account_link_changed'"));
A("uniqueness on ea_player_id is checked", body.includes("indexname = 'profiles_ea_player_id_key' and indexdef ~* 'unique'"));
A("every anchor is matched exactly once", body.includes("if n <> 1 then raise exception 'v5.07: anchor % in % matched % times'"));
A("nothing posts at apply time", !/discord_http_post|insert into public\.discord_dms/.test(body));
A("no dashes in the record or the rehearsal", !DASHES.test(rec) && !DASHES.test(reh));

console.log("\n2. The rehearsal");
const between = reh.slice(reh.indexOf("-- >>> record\n") + "-- >>> record\n".length, reh.indexOf("-- <<< record\n"));
A("the rehearsal carries the record byte for byte", between === body, between.length + " vs " + body.length);
A("the rehearsal ends in an uncaught raise and never commits",
  reh.trimEnd().split("\n").pop() === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("both files record the result, every hole closed and the opposite cases working", [rec, reh].every((s) => flat(s).includes("R2 EA1 a signed-up member rewrites their EA ID refused 42501")
  && flat(s).includes("EA5 a member files an EA ID change went in, staff approve it went in") && flat(s).includes("the importer links an EA account went in") && !/filled in after the run/.test(s)));

console.log("\n3. The importer");
const ing = R("netlify/functions/ingest-stats.js");
A("a line is credited only with club evidence, before the one-credit pass and the persona learning",
  ing.includes('sbRpc("_club_evidence", { p_profile: r.profile_id, p_team: r.team_id, p_game: game.id })')
  && /await clubCheck\(game, rows\);[^\n]*\n  await oneCreditPerGame\(rows\);\n  await applyCreditWithdrawals\(game\.id, rows\);\n  await learnPersonas\(rows\);/.test(ing));
A("a mismatch is left unlinked and flagged, and a failed check fails the build loudly", ing.includes("r.profile_id = null; }") && ing.includes('p_title: "A box-score line matched a member on another club"')
  && ing.includes("could not run, so the game was not filed"));

console.log("\n4. The site");
const flows = R("src/s2/js/flows.js"), you = R("src/s2/js/pages/you.js"), desk = R("src/s2/js/pages/desk.js"), inbox = R("src/s2/js/inbox.js");
/* v5.29 (commissioner, 2026-12-11: "Lock them too"): the same request now also asks for a console or console name, so the
   card, its EA ID field (no longer required alone) and its row read the widened form; the EA ID half is pinned as before */
A("the EA ID change card, its field and its row", flows.includes('["ea_id_change", "EA ID or console change",') && flows.includes('{ k: "newEa", label: "New EA ID (if it changes)"')
  && flows.includes('row.requested_ea_id = orNull(trim(d.newEa));') && inbox.includes('ea_id_change: "EA ID or console change"'));
A("the EA ID on file shows read-only in the sign-up and profile forms, and in Settings with a request link",
  (flows.match(/\{ k: "eaKept", type: "html", show: function \(d\) \{ return !!d\.eaKept; \}, html: eaKeptHtml \}/g) || []).length === 2
  && you.includes("(r.ea_id ? ' readonly aria-describedby=\"yxEaFine\"' : \"\")") && you.includes('data-flow="case" data-type="ea_id_change"'));
A("the Staff Desk decides it like a position change", desk.includes('case "ea": return office && (G.commish || (x.profile_id !== myId() && x.target_profile_id !== myId()));')
  && desk.includes('S2.write("decide_ea_id_change", { p_request: a.id, p_approve: ok, p_note: t }') && desk.includes("appeal_of,requested_ea_id,"));
A("the grant audit lists the decision door", R("tools/sql/grant-audit.sql").includes("'decide_ea_id_change'"));

console.log("\n5. The rulebook and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const s11 = (ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections).find((x) => x.id === "1.1") || { paragraphs: [] }).paragraphs.join(" ");
A("Rule 1.1: the EA ID is fixed once signed up, changed by request, every change recorded, the club check", s11.includes("The EA ID, the console and the console name are fixed once the player has signed up for a season")   /* v5.29 */
  && s11.includes("is recorded") && s11.includes("credits a box-score line to a member only when that member was on the line's club for that game") && !s11.includes("may be corrected there at any time; a correction"));
A("the Season 2 site's copy is rebuilt", R("src/s2/js/rulebook.js").includes("The EA ID, the console and the console name are fixed once the player has signed up for a season"));   /* v5.29 */
const log = rb.changelog.find((e) => e.version === "5.07");
A("v5.07 (found by version), plain words, no dashes, Rule 1.1", log && log.dateIso === "2026-12-03" && [log.summary].concat(log.items).every((t) => !DASHES.test(t) && !/ - /.test(t))
  && log.items.some((i) => i === "Rule 1.1."));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
