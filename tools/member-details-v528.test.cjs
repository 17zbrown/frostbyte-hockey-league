/* v5.28 (2026-12-11): a commissioner edits a member's console details from the Staff Desk member record (commissioner,
   2026-12-11: "allow commissioners to change those details", "keep those features locked for the players"). Pins the one
   database door (sql/2026-12-11-member-details-v528.sql), the site's use of it, the players' locks left as they were,
   Rule 1.1 in the RENDERED book, and the changelog entry, found by version. The browser half is tools/ui/memberdetails.
   Run: node tools/member-details-v528.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

const sql = R("sql/2026-12-11-member-details-v528.sql");
const fn = sql.slice(sql.indexOf("create or replace function public.office_set_member_details"), sql.indexOf("$fn$;"));
A("door: SECURITY DEFINER with an empty search_path", /security definer\s+set search_path to ''/.test(fn));
A("door: a commissioner only, first", /if not public\.is_commissioner\(\) then\s+raise exception 'Only a commissioner edits a member''s details/.test(fn));
A("door: a reason is required (a non-space character, five at least)", fn.includes("v_why !~ '\\S' or length(v_why) < 5"));
A("door: an EA ID another profile carries is refused, in any case", /lower\(btrim\(coalesce\(x\.ea_id, ''\)\)\) = lower\(v_ea\)/.test(fn) && fn.includes("x.id <> pr.id"));
A("door: the console is Xbox or PlayStation", fn.includes("v_pf not in ('XSX', 'PS5')"));
A("door: an unchanged form writes nothing", fn.includes("Nothing changed: these are already the member''s details."));
A("door: the current season's sign-up follows the profile", /update public\.season_registrations\s+set ea_id = v_ea, platform = v_pf, platform_gamertag = v_tag\s+where profile_id = pr\.id and season_id = public\.current_season_id\(\)/.test(fn));
A("door: the EA ID audit says a commissioner and why", fn.includes("set_config('app.ea_change', 'commissioner: ' || left(v_why, 200), true)"));
A("door: one audit row with every change and the reason", fn.includes("'member_details_changed'") && fn.includes("jsonb_build_object('changed', v_changed, 'reason', v_why)"));
A("door: one site notice, never a Discord DM", fn.includes("public.create_notification(pr.id, 'profile', 'The league office updated your details'") && !/discord_dms/.test(fn));
A("door: EXECUTE for signed-in members only (the door itself refuses all but commissioners), never anon",
  sql.includes("revoke all on function public.office_set_member_details(uuid, text, text, text, text, text) from public, anon, authenticated;") &&
  sql.includes("grant execute on function public.office_set_member_details(uuid, text, text, text, text, text) to authenticated;"));
A("the rehearsal record carries its results", /staff:refused\(42501\) self-ea:refused\(42501\) member-rpc:refused\(42501\)/.test(R("sql/2026-12-11-member-details-v528.rehearsal.sql")));

const desk = R("src/s2/js/pages/desk.js");
A("site: the member record writes through the one door", desk.includes('S2.write("office_set_member_details", { p_profile: pid, p_ea_id:'));
A("site: Edit only for a commissioner", /cm && r && r !== "err"\s*\? '<span class="dk-det-acts">/.test(desk) && desk.includes("var r = LV.det[p.id], ed = LV.detEdit && LV.detEdit.pid === p.id ? LV.detEdit : null, cm = me().commish;"));
A("site: Escape leaves the edit, not the record", desk.includes('if (e.key === "Escape" && !e.isComposing) { e.preventDefault(); e.stopPropagation(); detClose(ps.p.id); return; }'));
A("site: the draft lives outside the DOM, so a repaint never drops what was typed", desk.includes("LV.detEdit = { pid: pid, from: detVals(r), v: detVals(r)"));
A("site: the notice opens the member's own page", R("src/s2/js/core.js").includes('you: "#/you"') && /"teams", "you"\]/.test(R("src/s2/js/core.js")));
A("site: reduced motion keeps no movement", /@media \(prefers-reduced-motion: reduce\) \{\s*\.dk-det-in, \.dk-det-v/.test(R("src/s2/css/desk.css")));

/* the players' locks are untouched: the EA ID fixed once signed up (v5.07, R10); the You page keeps its request door */
A("players: the You page still keeps the EA ID read-only once set, with the request door", R("src/s2/js/pages/you.js").includes("Your EA ID changes only by request, decided by the league office (Rule 1.1)."));

const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const p11 = (ctx.CG.rulebookForFormat(rb, "basic").chapters.flatMap((ch) => ch.sections).find((s) => s.id === "1.1") || { paragraphs: [""] }).paragraphs[0];
const SENT = "A commissioner may correct a member's EA ID, console, console name or suggested server on the member's record; the correction states its reason, and the member is notified of it on the league's website.";
/* v5.29 (commissioner, 2026-12-11: "Lock them too"): the console and console name joined the EA ID, so the sentence names all three */
A("Rule 1.1: the details change by request or by a commissioner's correction", p11.includes("they change only by a change request, which league staff decide as they decide a position change, or by a commissioner's correction."), p11);
A("Rule 1.1: what a commissioner may correct, with a reason and a notice", p11.includes(SENT), p11);
A("Rule 1.1: every change is still recorded", p11.includes("Every change of a member's EA ID or of the EA account linked to their profile is recorded."));
/* v5.29: the member no longer corrects them alone once signed up (the commissioner's "Lock them too") */
A("Rule 1.1: the console and console name are fixed once signed up, like the EA ID", p11.includes("The EA ID, the console and the console name are fixed once the player has signed up for a season") && !p11.includes("may be corrected there at any time"));
A("no dashes in Rule 1.1", !DASHES.test(p11));
A("the Season 2 site's copy is rebuilt", R("src/s2/js/rulebook.js").includes(SENT));
const log = rb.changelog.find((e) => e.version === "5.28");
A("v5.28 (found by version), plain words, no dashes, Rule 1.1 named", log && log.dateIso === "2026-12-11" && [log.summary].concat(log.items).every((t) => !DASHES.test(t) && !/ - /.test(t)) && log.items.some((i) => /Rule 1\.1/.test(i)), log && JSON.stringify(log));
console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
