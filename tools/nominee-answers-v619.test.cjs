/* v6.19 (2026-12-27): a General Manager or Assistant General Manager nominee accepts or declines before the vote (Rule 2.6).
   Commissioner, 2026-12-27 (verbatim): "Add in a extra request when an owner nominates a player to become part of the team's
   management where a request is sent to the requestee to accept or deny the request before it goes to the staff desk for a
   final vote. We had some issues where owners nominated players who were not wanting to be a part of management and were
   approved. On the owner end after nominating someone, add a pop-up requesting them to notify the person they are nominating
   to check their notifications for their acceptance."
   1. Pins the database record (sql/2026-12-27-nominee-answers-v619.sql): an Owner's nomination is filed as asked whatever
      it was sent with, the nominee alone is told, and only their own answer (mgmt_nomination_answer) opens the vote.
   2. Runs the pages as written, sliced, on stubs: the Inbox card (js/inbox.js nomsInner) and Team HQ's open nominations
      (js/pages/hq.js openNom, pendingApp). Pins the read, the route of the notice, the pop-up and the desk's columns.
   3. Runs the bot's staff alert (bot/staff-alerts.mjs) with Discord stubbed: nothing while the nominee is being asked, one
      post when they accept, nothing after the vote.
   4. Pins Rule 2.6 in both formats, and the changelog entry, found by its version.
   The buttons and the pop-up are pressed in a browser by the you and hq-market suites (tools/ui).
   Run: node tools/nominee-answers-v619.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + (typeof more === "string" ? more : JSON.stringify(more)).slice(0, 500) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const once = (src, head, end) => { const i = src.indexOf(head), j = src.indexOf(end, i); if (i < 0 || j < 0 || src.indexOf(head, i + 1) >= 0) throw new Error("not found once: " + head); return src.slice(i, j + end.length); };

console.log("# 1. the database record");
const SQL = R("sql/2026-12-27-nominee-answers-v619.sql"), FLAT = SQL.replace(/\n-- /g, " ");
A("the record quotes the ruling word for word", FLAT.includes("Add in a extra request when an owner nominates a player to become part of the team's management where a request is sent to the requestee to accept or deny the request before it goes to the staff desk for a final vote."));
A("two states are added and pending keeps its meaning, the vote", SQL.includes("check (status in ('asked', 'pending', 'approved', 'denied', 'declined', 'withdrawn'));"));
A("an Owner's nomination is filed as asked, whatever status or answer the row was sent with; the league office's own stays an appointment",
  SQL.includes("new.status := case when public.is_commissioner() and new.submitted_by = auth.uid() then 'pending' else 'asked' end;\n  new.nominee_answered_at := null;"));
A("a direct update never writes the answer's time", SQL.includes("new.nominee_answered_at := old.nominee_answered_at;"));
{
  const f = once(SQL, "create or replace function public.notify_mgmt_application()", "end $function$;");
  A("the filing tells the nominee alone", count(f, "public.create_notification(") === 1 && f.includes("perform public.create_notification(new.nominee_id, 'app', 'Accept or decline your nomination',") && f.includes("'hub', 'nomination');"));
  A("an appointment by the league office still takes effect at once", f.includes("perform public.apply_application_decision('management', new.id, true);"));
}
{
  const f = once(SQL, "create or replace function public.mgmt_nomination_answer(p_id uuid, p_accept boolean)", "end $function$;");
  A("mgmt_nomination_answer: a SECURITY DEFINER with an empty search_path, open to signed-in members alone", /security definer set search_path to ''/.test(f)
    && SQL.includes("revoke all on function public.mgmt_nomination_answer(uuid, boolean) from public, anon, authenticated;\ngrant execute on function public.mgmt_nomination_answer(uuid, boolean) to authenticated;"));
  A("...the row is locked, and nobody but the nominee may answer (a row with no nominee refuses everyone)", f.includes("where id = p_id for update;") && f.includes("if a.id is null or a.nominee_id is distinct from v_uid then"));
  A("...answered once: any state but asked is refused in words", f.includes("if a.status <> 'asked' then") && ["You already accepted this nomination.", "You already declined this nomination.", "This nomination was withdrawn, so there is nothing to answer.", "The league office already decided this nomination."].every((w) => f.includes(w)));
  A("...Accept asks again what the filing asked: the Owner still owns the club, and the nominee may still take the seat", f.includes("t.owner_profile_id = a.submitted_by") && f.includes("public._mgmt_nominee_seat_block(a.team_id, a.role, v_uid)->>'why'"));
  A("...the voters are told on Accept alone, and the Owner of either answer", f.indexOf("public.is_staff_voter(p.id)") > f.lastIndexOf("if p_accept then") && f.indexOf("public.is_staff_voter(p.id)") < f.lastIndexOf("\n  else\n")
    && f.includes("' accepted your nomination'") && f.includes("' declined your nomination'"));
}
A("a ban or a suspension closes a nomination still being asked, as it does a pending one", count(SQL, "in ('asked', 'pending')") === 2);
A("each body is checked by md5 and each anchor must match exactly once", SQL.includes("is distinct from r.h then") && SQL.includes("if n <> 1 then raise exception"));
A("notices on the site only", !/discord_http_post|insert into public\.discord_dms|club_notify\(|net\.http/.test(SQL));
A("the header records the rehearsal and the day it was applied", /REHEARSED 2026-12-2\d/.test(SQL) && /APPLIED 2026-12-2\d as migration v619_nominee_answers/.test(SQL));
A("the permissions audit lists the new door", /'mgmt_nomination_answer'/.test(R("tools/sql/grant-audit.sql")));

console.log("# 2. the pages");
{
  const src = R("src/s2/js/inbox.js"), esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const ctx = vm.createContext({ esc, S2: { notifs: { noms: null, name: () => "<b>Owner</b>" } }, M: { teamById: (id) => (id === "t1" ? { code: "AAA", full: "Alpha Club" } : null), crest: (c) => "[" + c + "]", etDate: () => "Sun, Dec 27" } });
  vm.runInContext(once(src, "  var nomOut = null;", "\n") + once(src, "  function nomsInner() {", "\n  }\n"), ctx);
  const draw = (noms) => { ctx.S2.notifs.noms = noms; return vm.runInContext("nomsInner()", ctx); };
  const nom = (o) => Object.assign({ id: "n1", team_id: "t1", role: "gm", submitted_by: "o1", created_at: "2026-12-27T20:00:00Z" }, o);
  A("nothing is drawn before the read, nor with no nomination waiting", draw(null) === "" && draw([]) === "");
  A("its host is its own: noms is Front office's list, and an Inbox repaint can land after the reader moved to Team HQ", count(src, '"ibnoms"') === 3 && !/"noms"/.test(src));
  const h = draw([nom()]);
  A("the card names the seat, the club, who nominated them and when, and says the vote follows their Accept", h.includes("A nomination for you") && h.includes("General Manager of the Alpha Club") && !h.includes("Assistant") && h.includes("on Sun, Dec 27")
    && h.includes("Accept only if you want the seat. The league office votes on it after you accept (Rule 2.6)."), h);
  A("a name is escaped", h.includes("Nominated by &lt;b&gt;Owner&lt;/b&gt;") && !h.includes("<b>Owner"));
  A("Accept and Decline carry the nomination's id", h.includes('data-nom="yes" data-id="n1">Accept</button>') && h.includes('data-nom="no" data-id="n1">Decline</button>'));
  A("a club or a seat the page does not know still draws", draw([nom({ team_id: "gone", role: "agm" })]).includes(">Assistant General Manager</span>"));
  vm.runInContext("nomOut = { id: 'n1', v: 'no' };", ctx);
  const busy = draw([nom(), nom({ id: "n2" })]);
  A("an answer on its way keeps that nomination's two buttons off, and no other's, with the pressed one marked busy (what S2.keepFocus waits for)",
    count(busy, " disabled") === 2 && count(busy, "aria-busy") === 1 && busy.includes('data-nom="no" data-id="n1" disabled aria-busy="true">Decline</button>'), busy);
  A("the answer goes through the nominee's own door", src.includes('S2.write("mgmt_nomination_answer", { p_id: id, p_accept: yes }, { as: who })'));
}
{
  const src = R("src/s2/js/pages/hq.js");
  const ctx = vm.createContext({ offReady: () => true, OFF: { apps: [] } });
  vm.runInContext(once(src, "  function openNom(a) {", "}\n") + once(src, "  function pendingApp(code, role) {", "}\n"), ctx);
  const at = (status) => { ctx.OFF.apps = [{ status, role: "gm" }]; return !!vm.runInContext("pendingApp('AAA', 'gm')", ctx); };
  A("Team HQ: a seat is taken by a nomination being asked or voted on, and by no other", at("asked") && at("pending") && !at("declined") && !at("withdrawn") && !at("denied") && !at("approved"));
  A("Team HQ: the Owner's nomination opens the pop-up", src.includes("if (!office_) return tellNominee(s, tagOf(chosen));") && src.includes('title: "Tell " + tag + " to check their notifications"'));
}
{
  const live = R("src/s2/js/live.js"), core = R("src/s2/js/core.js"), desk = R("src/s2/js/pages/desk.js");
  A("the page reads the member's own nominations that wait for an answer, and no other", live.includes('rd(sb.from("management_applications").select("id,team_id,role,submitted_by,created_at").eq("nominee_id", uid).eq("status", "asked")'));
  A("signing out empties them", count(live, "N.noms = null;") === 3);
  A("the notice opens the Inbox", core.includes('if (view === "hub" && p === "nomination") return "#/you?tab=inbox";'));
  A("the Staff Desk shows when the nominee accepted", /management: \{ table: "management_applications", kind: "mgmt", cols: "[^"]*\bnominee_answered_at\b/.test(desk) && desk.includes('return a.outcome === "declined" ? "Declined" : "Accepted";') && desk.includes('" on " + M.etDateTime(r0.nominee_answered_at)'));
  A("...and says the Owner filed it, not the nominee", desk.includes('by = a.kind === "mgmt" ? nameOf(a.row.owner, "The Owner") : applicant(a)'));
}

(async () => {
  console.log("# 3. the bot's staff alert, Discord stubbed");
  const posts = [], claims = [], asked = [];
  globalThis.fetch = async (url, o = {}) => {
    const u = String(url), m = o.method || "GET", J = (b, c) => new Response(JSON.stringify(b), { status: c || 200, headers: { "content-type": "application/json" } });
    if (u.includes("app_config?key=in.")) return J([{ key: "discord_dept_channel_ids", value: '{"applications":"room"}' }, { key: "discord_dept_role_ids", value: '{"applications":"role"}' }]);
    if (u.includes("/rest/v1/discord_post_log") && m === "POST") { const ref = JSON.parse(o.body).ref; if (claims.includes(ref)) return new Response("", { status: 409 }); claims.push(ref); return new Response("", { status: 201 }); }
    if (/channels\/room\/messages/.test(u)) { posts.push(JSON.parse(o.body)); return J({ id: "m" + posts.length }); }
    if (u.includes("/rest/v1/management_applications")) asked.push(u);
    if (u.includes("/rest/v1/profiles")) return J([{ gamertag: "Nominee" }]);
    if (u.includes("/rest/v1/teams")) return J([{ id: "t1", code: "AAA" }]);
    return J([]);
  };
  const { createStaffAlerter, TABLE_KEYS } = await import(path.join(root, "bot/staff-alerts.mjs"));
  const S = createStaffAlerter({ SB_URL: "https://sb.invalid", SB_KEY: "k", BOT: "t" });
  const row = (status) => ({ id: "n1", role: "agm", team_id: "t1", nominee_id: "p1", submitted_by: "o1", status });
  const say = async (status) => { await S.announce("management_applications", row(status)); return posts.length; };
  A("nothing while the nominee is being asked, nor when they decline or the Owner withdraws", (await say("asked")) === 0 && (await say("declined")) === 0 && (await say("withdrawn")) === 0 && claims.length === 0);
  A("one post when they accept, and it says so", (await say("pending")) === 1 && /Nominee.*was nominated as Assistant GM.*and accepted\./.test(JSON.stringify(posts[0])), posts[0]);
  A("the same nomination never posts again, and its decision posts nothing here", (await say("pending")) === 1 && (await say("approved")) === 1 && (await say("denied")) === 1);
  A("the bot listens for the answer, an update of the row, and its catch-up reads by the time of the last change",
    R("bot/chel-bot.mjs").includes('const event = table === "management_applications" ? "UPDATE" : "INSERT";') && TABLE_KEYS.management_applications.ts === "updated_at");

  console.log("# 4. the rulebook and the changelog");
  {
    const ctx = vm.createContext({ CG: {} });
    vm.runInContext(R("src/live/part3_content.js"), ctx);
    vm.runInContext(R("src/live/part5b_public2.js").match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/)[0], ctx);
    const rb = ctx.CG.CONTENT.rulebook, RULE = "A nomination made by the Owner is first put to the nominee, who accepts or declines it on the league's website. It goes to the vote only if the nominee accepts it. A nomination that the nominee declines is closed, and the Owner may nominate another member.";
    const text = (fmt) => [].concat(...ctx.CG.rulebookForFormat(rb, fmt).chapters.map((c) => c.sections)).filter((s) => s.id === "2.6")[0].paragraphs.join("\n");
    A("Rule 2.6 says it once in the format in force and once in the full format", count(text("basic"), RULE) === 1 && count(text("full"), RULE) === 1);
    A("the site's own copy of the book carries it, in Rule 2.6 and in Appendix A", count(R("src/s2/js/rulebook.js"), RULE) === 2);
    const e = rb.changelog.filter((x) => x.version === "6.19")[0];
    A("the 6.19 changelog entry tells members of the answer", !!e && /accept/i.test(e.summary + " " + e.items.join(" ")) && /Rule 2\.6/.test(e.summary + " " + e.items.join(" ")), e ? e.summary : "no entry yet");
  }

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})();
