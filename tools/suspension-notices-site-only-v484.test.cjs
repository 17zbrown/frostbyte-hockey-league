/* v4.84 (2026-12-01): no Discord DM about a suspension; the member is told on the league's website only. Commissioner: "do
   not send DMs about suspensions. It should be a notification via the site." Pins the SQL record and its rolled-back
   rehearsal (the DM block removed from notify_suspension, the notice pointing at the member's cases, link_appeal's route,
   flip_season_status serving through mark_served_suspensions, the withdrawn-warning wording), Rules 7.2 and 1.3 in the
   rendered book (basic and full) and the Season 2 copy, the classic copy, the catch-up notice record, and the changelog
   entry, found by version.
   Run: node tools/suspension-notices-site-only-v484.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

console.log("\n1. The SQL record and its rehearsal");
const rec = R("sql/2026-12-01-suspension-notices-site-only-v484.sql"), reh = R("sql/2026-12-01-suspension-notices-site-only-v484.rehearsal.sql");
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");
A("the record quotes the ruling", flat(rec).includes('"do not send DMs about suspensions. It should be a notification via the site."'));
A("the discord_dms block of notify_suspension is the anchor removed, matched once",
  rec.includes("    insert into public.discord_dms (profile_id, discord_id, kind, content)\n      select p.id, p.discord_id, 'suspension',") && rec.includes("if n <> 1 then raise exception 'v4.84: anchor % in % matched % times'"));
A("the notice opens the member's cases and says where to appeal",
  rec.includes("perform public.create_notification(new.profile_id, 'flag', 'You have been suspended', v_body, 'actions', null);")
  && rec.includes("must state your grounds: use File a case in your inbox on the league''s website (Rule 7.6).'"));
A("an appeal's route is the league office's", rec.includes("  if new.type <> 'appeal' then return new; end if;\n  /* v4.84:") && rec.includes("  new.route := 'commissioner';$n$"));
A("flip_season_status serves through mark_served_suspensions, the one door that tells member and club",
  rec.includes("  perform public.mark_served_suspensions();$n$") && rec.includes("  update public.suspensions su set status='served', served_at=now()"));
A("a withdrawn warning says so", rec.includes("case when s.mode = 'warning' then 'Your warning has been withdrawn' else 'Your suspension has been lifted' end"));
A("self-checks: no discord_dms left, the notice and the staff post stay, every patch in place",
  ["notify_suspension still writes discord_dms", "the site notice or the staff post is gone", "link_appeal does not set the route",
   "flip_season_status still serves suspensions itself", "lift_suspension has no warning wording"].every((t) => rec.includes(t)));
A("out of scope stays out: no ban, unban, venue correction or Rule 7.8 function is touched",
  !/ban_player|unban_player|correct_suspension_venue\(|_abandonment_send_checkin|notify_action_request\(\)/.test(rec.slice(rec.indexOf("do $patch$"))));
const body = rec.slice(rec.indexOf("do $patch$"));
const between = reh.slice(reh.indexOf("-- >>> record\n") + "-- >>> record\n".length, reh.indexOf("-- <<< record\n"));
A("the rehearsal carries the record byte for byte", between === body, between.length + " vs " + body.length);
A("it seats an Owner inside the transaction, so 'no DM' proves something", reh.includes("update public.teams set owner_profile_id = l where id = t;"));
A("the rehearsal ends in an uncaught raise and never commits",
  reh.trimEnd().split("\n").pop() === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("both files record the result: the DM and the appeal DM before, neither after, the trade-request DM kept",
  [rec, reh].every((s) => /-- REHEARSAL \(2026-12-01, main session, one execute_sql transaction, rolled back\): raised "REHEARSAL OK \(rolled back\): R0/.test(s)
    && flat(s).includes("suspension DMs 1; appeal DMs to the Owner 1") && flat(s).includes("trade request DMed the Owner 1") && !/filled in after the run/.test(s)));

console.log("\n2. The catch-up notice record (site only)");
const cu = R("sql/2026-12-01-catch-up-notice-discord-conduct.sql");
A("it quotes the ruling and writes one notification, refusing a second", flat(cu).includes('"do not send DMs about suspensions. It should be a notification via the site."')
  && cu.includes("perform public.create_notification(v_pid, 'flag', v_title, v_body, 'rulebook', null);") && cu.includes("raise exception 'catch-up notice: already sent';"));
A("...and checks no DM was queued (it writes none)", cu.includes("raise exception 'catch-up notice: a DM was queued'") && !/insert into public\.discord_dms/.test(cu));
A("...with the exact approved text", cu.includes("'Your suspension is recorded as one for conduct in the league Discord (Rule 7.7). While it runs you are also in a timeout in the league Discord, renewed until it is served or lifted, and you may not sign up for a season or apply for any position. Nothing else about your suspension changes.'"));

console.log("\n3. The rulebook");
const ctx = { window: {} }; ctx.CG = {}; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
for (const fmt of ["basic", "full"]) {
  const book = ctx.CG.rulebookForFormat(rb, fmt);
  const sec = (id) => (book.chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((s) => s.id === id) || { paragraphs: [] }).paragraphs;
  const p72 = sec("7.2");
  A(fmt + ": Rule 7.2 keeps paragraph 6 in its place (nine paragraphs since v5.14), and it tells the member on the website, no direct message",
    p72.length === 11 /* v5.20: paragraphs 10 and 11 added */ && /^A member is notified of a sanction at the moment it is imposed, by a notification on the league's website;/.test(p72[5]) && !/direct message/.test(p72.join(" ")));
  A(fmt + ": Rule 1.3 delivers disciplinary notices on the website", sec("1.3").join(" ").includes("disciplinary notices are delivered by notification on the league's website")
    && !sec("1.3").join(" ").includes("disciplinary notices, and game codes are delivered through Discord"));
  /* v4.89 (review of v4.84, item A3): a reworded promise of discipline by DM passed the line above; paragraph 1 of Rule
     1.3 names no direct message at all (paragraph 5's "A direct message may be changed" is about the site's messages) */
  A(fmt + ": ...and Rule 1.3 paragraph 1 promises no direct message", !/direct message|\bDMs?\b/i.test(sec("1.3")[0]) && /A direct message may be changed/.test(sec("1.3")[4]), sec("1.3")[0]);
}
/* v4.89 (review of v4.84, item A3): the classic hub caption v4.84 changed, pinned (its version now in a comment) */
const hub = R("src/live/part6_hub.js");
A("the classic hub caption says discipline updates are in-app only, with no DM and no version in the copy",
  hub.includes("discipline updates are in-app only. Preferences here") && !/and by Discord DM, discipline updates included/.test(hub) && !/in-app only \(v4\.84\)/.test(hub)
  && hub.includes('/* v4.84 (commissioner, 2026-12-01: "do not send DMs about suspensions. It should be a notification via the site."); v4.89'));
const s2 = R("src/s2/js/rulebook.js");
A("the Season 2 site's copy is rebuilt", s2.includes("by a notification on the league's website; the notice states") && s2.includes("disciplinary notices are delivered by notification on the league's website"));
A("the classic desk caption no longer promises a direct message", !/by direct message/.test(R("src/live/part9_staffdesks.js")) && /by a notification on the site/.test(R("src/live/part9_staffdesks.js")));
const log = rb.changelog.find((e) => e.version === "4.84");
A("the changelog has v4.84 (found by version), plain words, no dashes", log && log.dateIso === "2026-12-01" && log.items.some((i) => /Rules 1\.3 and 7\.2/.test(i))
  && [log.summary].concat(log.items).every((t) => !/—|–| - /.test(t)));
/* v4.89 (review of v4.84, item A3): this only checked that the two entries exist; it now pins the words that record the
   DM history, which no later ruling rewrites */
const e338 = rb.changelog.find((e) => e.version === "3.38"), e475 = rb.changelog.find((e) => e.version === "4.75");
A("...and the older entries keep their history (v3.38 and v4.75 as written)", !!e338 && !!e475
  && /^The suspended member is now told\. Before today a suspension issued from a case notified them/.test(e338.items[3])
  && e475.items[3].includes("is now told, in the suspension notice and the DM, that they are timed out in the Discord"), [e338 && e338.items[3], e475 && e475.items[3]]);

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
