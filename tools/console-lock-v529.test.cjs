/* v5.29 (2026-12-11): players can no longer change their own console or console name once they have signed up
   (commissioner, 2026-12-11: "Lock them too"). Pins the database locks and the widened change request
   (sql/2026-12-11-console-lock-v529.sql), the forms that show the values instead of editing them, the Staff Desk's view of
   the request, Rule 1.1 in the RENDERED book, and the changelog entry, found by version.
   Run: node tools/console-lock-v529.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

const sql = R("sql/2026-12-11-console-lock-v529.sql");
A("db: the request gains the console columns, the console checked", sql.includes("add column if not exists requested_platform text;") && sql.includes("add column if not exists requested_platform_gamertag text;")
  && sql.includes("check (requested_platform is null or requested_platform in ('XSX', 'PS5'))"));
A("db: the member's own profile refuses a console or console name change once signed up, a first entry free",
  sql.includes("new.platform is distinct from old.platform and nullif(btrim(coalesce(old.platform, \\'\\')), \\'\\') is not null") &&
  sql.includes("and exists (select 1 from public.season_registrations sr where sr.profile_id = new.id) then") && sql.includes("hint = \\'console_by_request\\'"));
A("db: the patches anchor on one exact string each and raise otherwise", (sql.match(/anchor found % times/g) || []).length === 2);
A("db: a sign-up keeps its console details for all but a commissioner or a trusted door",
  sql.includes("(new.platform is distinct from old.platform or new.platform_gamertag is distinct from old.platform_gamertag)\\n     and not (public.trusted_writer() or public.is_commissioner())"));
A("db: the request needs at least one value that differs, one open at a time", sql.includes("Write the EA ID, console or console name you want on your profile, different from what is there now (Rule 1.1).")
  && sql.includes("You already have a change request for your EA ID or console open."));
A("db: an approval applies each value to the profile and this season's sign-up, and records a console change",
  sql.includes("platform = coalesce(req.requested_platform, platform)") && sql.includes("where profile_id = req.profile_id and season_id = public.current_season_id();") && sql.includes("'console_details_changed'"));
A("db: the server stays the member's (no lock on preferred_server)", !/preferred_server is distinct from old\.preferred_server/.test(sql));
A("the rehearsal results are in the record", sql.includes("self-console:refused(42501) self-tag:refused(42501) self-server:allowed self-signup-tag:refused(42501)") && sql.includes("never-signed-up:allowed"));

const flows = R("src/s2/js/flows.js"), you = R("src/s2/js/pages/you.js"), desk = R("src/s2/js/pages/desk.js");
A("forms: a console and console name on file are shown, not edited", flows.includes("d.pfKept = !!p.platform; d.tagKept = trim(p.platform_gamertag) !== \"\";") && (flows.match(/show: function \(d\) \{ return !d\.pfKept; \}/g) || []).length === 2
  && (flows.match(/html: consoleKeptHtml/g) || []).length === 2);
A("forms: the request asks for any of the three, at least one", flows.includes('["ea_id_change", "EA ID or console change",') && flows.includes('Fill in at least one: a new EA ID, console or console name.')
  && flows.includes("row.requested_platform = d.newPf || null; row.requested_platform_gamertag = orNull(trim(d.newTag));"));
A("You: the console is disabled and the console name read-only once on file, with the request link", you.includes("(plat ? ' disabled aria-describedby=\"yxTagFine\"' : \"\")") && you.includes('(r.platform_gamertag ? " readonly" : "")')
  && you.includes('File a change request</button>'));
A("desk: the request shows what it asks for and approves all of it", desk.includes("function eaAsks(a)") && desk.includes('"<dt>Asks for</dt><dd>" + esc(eaAsks(a))') && desk.includes("requested_platform,requested_platform_gamertag,"));

const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const p11 = (ctx.CG.rulebookForFormat(rb, "basic").chapters.flatMap((ch) => ch.sections).find((s) => s.id === "1.1") || { paragraphs: [""] }).paragraphs[0];
const SENT = "The EA ID, the console and the console name are fixed once the player has signed up for a season: they change only by a change request, which league staff decide as they decide a position change, or by a commissioner's correction.";
A("Rule 1.1: all three fixed once signed up, by request or a commissioner's correction", p11.includes(SENT), p11);
A("Rule 1.1: the old 'corrected there at any time' is gone", !p11.includes("may be corrected there at any time"));
A("Rule 1.1: no dashes", !DASHES.test(p11));
A("the Season 2 site's copy is rebuilt", R("src/s2/js/rulebook.js").includes(SENT));
const log = rb.changelog.find((e) => e.version === "5.29");
A("v5.29 (found by version), plain words, no dashes, Rule 1.1 named", log && log.dateIso === "2026-12-11" && [log.summary].concat(log.items).every((t) => !DASHES.test(t) && !/ - /.test(t)) && log.items.some((i) => /Rule 1\.1/.test(i)), log && JSON.stringify(log));
console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
