// v4.89 (2026-12-01): the rest of the fixes a read-only review of v4.84 confirmed. Commissioner: "Yes, send all fixes".
// Pins the SQL record and its rolled-back rehearsal (season-long served wording, lift_suspension's self and staff checks
// and wording, the appeal and case field locks, the insert guard, the case-thread gate, the flood guard's appeal pass),
// drives the casework nudge to show its post pings only the people it names, and pins the site edits (the Season 2
// notice route, the desk's withdrawn label and own-record Lift), Rule 7.2 in the rendered book and the changelog entry,
// found by version. Supabase and Discord are stubbed; nothing is sent.
// Run: node tools/staff-desk-guards-v489.test.mjs
process.env.SUPABASE_URL ||= "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "k";
process.env.DISCORD_BOT_TOKEN ||= "t";
process.env.DISCORD_GUILD_ID ||= "guild1";

import fs from "node:fs";
import vm from "node:vm";

let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");

console.log("\n1. The SQL record");
const rec = R("sql/2026-12-01-staff-desk-guards-v489.sql"), reh = R("sql/2026-12-01-staff-desk-guards-v489.rehearsal.sql");
const body = rec.slice(rec.indexOf("do $patch$"));
A("the record quotes the go-ahead", flat(rec).includes('"Yes, send all fixes"'));
A("seven anchors, each matched exactly once, and the three lists must be the same length",
  (body.match(/\$o\$/g) || []).length === 14 && body.includes("if n <> 1 then raise exception 'v4.89: anchor % in % matched % times'")
  && body.includes("raise exception 'v4.89: % functions, % anchors, % replacements'"));
A("A3: a season-long suspension is served with its season's words",
  body.includes("then 'It ended with Season '||r.until_season||' and stays on your record as served."));
A("B7: no one but a commissioner lifts their own suspension or one on staff or a commissioner; a warning's giver still withdraws it",
  body.includes("if not public.is_commissioner() and not (s.mode = 'warning' and s.created_by = auth.uid()) then")
  && body.includes("if s.profile_id = auth.uid() then raise exception 'You can''t rule on yourself. A commissioner has to.'; end if;")
  && body.includes("in ('staff', 'commissioner') then"));
A("A3: a lift says it leaves the public record and names what it gives back; no spaced hyphen in the refusal; a withdrawn warning is logged as one",
  body.includes("||' It no longer appears on the public record (Rule 7.2).' end, 'rulebook', null);")
  && body.includes("' Your timeout in the league Discord is cleared within minutes, and you may sign up and apply again.'")
  && body.includes("'Nothing was withdrawn: that warning is no longer on the record. Reload the page.'")
  && body.includes("case when s.mode = 'warning' then 'warning_withdrawn' else 'suspension_lifted' end"));
A("A3: notify_suspension's v4.75 comment is kept, with a note that the DM is gone", body.includes("$n$, and the notice and the DM say so; v4.89: v4.84 removed the DM, so the notice alone says it */$n$"));
A("B6: the case-thread gate lets staff in as ar_read does",
  body.includes("or (coalesce(r.route, '') <> 'manager' and public.is_staff() and not public.is_media_only_staff((select auth.uid())))"));
A("B8: an appeal of a suspension not yet appealed passes the open-request cap; the rate check is untouched",
  body.includes("if v_open >= 5 and not (new.type = 'appeal' and exists (") && !/v_recent/.test(body));
A("B4: a new BEFORE UPDATE guard, not a patch to link_appeal, locks an appeal and a case's type and filer",
  body.includes("create trigger ab_guard_case_fields before update on public.action_requests")
  && body.includes("new.route is distinct from old.route or new.suspension_id is distinct from old.suspension_id) then")
  && !/link_appeal\(\)'/.test(body));
A("B5: a new BEFORE INSERT guard files a member's case unclaimed and dated now",
  body.includes("create trigger ab_guard_case_insert before insert on public.action_requests")
  && body.includes("new.assigned_to := null;\n  new.assigned_at := null;\n  new.created_at := now();"));
A("both guards: commissioners, the service role and jobs with no API caller pass; no API role may execute them",
  (body.match(/if public\.is_commissioner\(\) or public\.trusted_writer\(\) or \(select auth\.uid\(\)\) is null/g) || []).length === 2
  && body.includes("revoke all on function public.guard_case_fields() from public, anon, authenticated;")
  && body.includes("revoke all on function public.guard_case_insert() from public, anon, authenticated;"));
A("the four functions v4.85/v4.86 held are untouched except notify_suspension's comment",
  !/extend_suspension\(|_issue_suspension\(|'public\.link_appeal\(\)'/.test(body));
A("nothing here posts or DMs", !/discord_http_post|discord_dms|net\.http_post|notify_staff_ch\(/.test(body));

console.log("\n2. The rehearsal");
const between = reh.slice(reh.indexOf("-- >>> record\n") + "-- >>> record\n".length, reh.indexOf("-- <<< record\n"));
A("the rehearsal carries the record byte for byte", between === body, between.length + " vs " + body.length);
A("R0 shows every hole open before the record", reh.includes("if got <> 'staffer reads a trade request thread true; the seated Owner turned it into an appeal 1; a member filed it assigned true and backdated true; the committee manager lifted their own suspension lifted;"));
A("it seats a club Owner inside the transaction, so the club's side proves something", reh.includes("update public.teams set owner_profile_id = g where id = t;"));
A("the rehearsal ends in an uncaught raise and never commits",
  reh.trimEnd().split("\n").pop() === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("both files record the result", [rec, reh].every((s) => flat(s).includes("B4 forging an appeal refused 42501, rewriting the filer refused 42501, re-routing the appeal refused 42501, assign_case on it still works true")
  && flat(s).includes("a general appeal refused by the cap (true)") && !/filled in after the run/.test(s)));

console.log("\n3. The casework nudge pings only the people it names (B5)");
{
  const prev = globalThis.fetch, posts = [];
  const ASSIGNEE_DID = "1".repeat(18), ROLE = "2".repeat(18);
  const past = new Date(Date.now() - 864e5).toISOString();
  globalThis.fetch = async (url, opts = {}) => {
    const u = decodeURIComponent(String(url)), m = opts.method || "GET";
    if (u.includes("hook.invalid")) { posts.push(JSON.parse(opts.body)); return J({ id: "1" }); }
    if (u.includes("/rest/v1/discord_post_log") && m === "POST") return new Response("", { status: 201 });
    if (u.includes("/rest/v1/rpc/is_app_reviewer")) return J(false);
    if (u.includes("/rest/v1/seasons?select=id,number&status=eq.active")) return J([]);
    if (u.includes("/rest/v1/seasons?select=id,number&status=neq.complete")) return J([{ id: "S2", number: 2 }]);
    if (u.includes("/rest/v1/seasons?select=id,owner_app_deadline")) return J([{ id: "S2", owner_app_deadline: past }]);
    if (u.includes("/rest/v1/app_config?select=key,value")) return J([{ key: "discord_staff_casework_webhook", value: "https://hook.invalid/x" }, { key: "lineup_reminder_enabled", value: "off" }, { key: "availability_reminder_enabled", value: "off" }]);
    if (u.includes("/rest/v1/profiles?select=id,role,gamertag")) return J([{ id: "p-s", role: "staff", gamertag: "Official" }, { id: "p-m", role: "member", gamertag: "Filer" }]);
    if (u.includes("/rest/v1/discord_links")) return J([{ profile_id: "p-s", discord_id: ASSIGNEE_DID }]);
    if (u.includes("/rest/v1/action_requests")) return J([{ id: "c1", subject: `Help <@&${ROLE}> @everyone`, type: "complaint", assigned_to: "p-s" }]);
    return J([]);
  };
  const sched = await import(new URL("../jobs/discord-scheduler.js", import.meta.url).pathname);
  const res = await (await sched.default(new Request("https://x/.netlify/functions/discord-scheduler?run=casework"))).json();
  globalThis.fetch = prev;
  const post = posts[0] || {};
  A("the nudge posted once, naming the claimed case and its assignee", posts.length === 1 && /Claimed cases awaiting a ruling/.test(post.content || "") && (post.content || "").includes(`<@${ASSIGNEE_DID}>`), JSON.stringify(res.casework));
  A("its allowed_mentions lists only that member: the role and @everyone in the subject cannot ping",
    JSON.stringify(post.allowed_mentions) === JSON.stringify({ parse: [], users: [ASSIGNEE_DID] }), JSON.stringify(post.allowed_mentions));
}

console.log("\n4. The site");
const core = R("src/s2/js/core.js"), desk = R("src/s2/js/pages/desk.js");
A("A2: an 'actions' notice with no case id opens the reader's own cases (hub/actions), for every role",
  core.includes('actions: caseUrl || "#/hub/actions"') && core.includes('"hub/actions": "#/you?tab=inbox&show=cases"'));
A("A3: the desk labels a withdrawn warning Withdrawn and names both log keys in Recent activity",
  desk.includes('r.status === "lifted" ? (r.mode === "warning" ? "Withdrawn" : "Lifted")') && desk.includes('warning_withdrawn: "Warning withdrawn"') && desk.includes('suspension_lifted: "Suspension lifted"'));
/* v4.92 (review of v4.89, L2, approved "Yes, send fixes"): the same own-record test, now beside the staff-record one; the
   behavior is driven in tools/ui/discipline.test.cjs */
A("B7: Lift is not offered on the reader's own record unless they are a commissioner", desk.includes("var lift = live0 && (cm || (p.id !== myId() && (!office || mine(r)))) && (canSusp ||"));

console.log("\n5. The rulebook and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook, SENT = "An expulsion is the exception: the expelled member is shown the expulsion and its grounds on the league's website upon next signing in.";
for (const fmt of ["basic", "full"]) {
  const book = ctx.CG.rulebookForFormat(rb, fmt);
  const p72 = (book.chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((s) => s.id === "7.2") || { paragraphs: [] }).paragraphs;
  A(fmt + ": Rule 7.2 paragraph 6 says an expulsion is shown at the next sign-in", p72.length === 11 /* v5.14: paragraphs 8 and 9 added; v5.20: 10 (ban from club management) and 11 (buy-outs) */ && p72[5].includes(SENT) && /^A member is notified of a sanction at the moment it is imposed, by a notification on the league's website;/.test(p72[5]));
}
A("the Season 2 site's copy is rebuilt", R("src/s2/js/rulebook.js").includes(SENT));
const log = rb.changelog.find((e) => e.version === "4.89");
A("the changelog has v4.89 (found by version), plain words, no dashes", log && log.dateIso === "2026-12-01" && log.items.length >= 8
  && [log.summary].concat(log.items).every((t) => !/—|–| - /.test(t)) && log.items.some((i) => /^Rule 7\.2: an expulsion is shown/.test(i)));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
