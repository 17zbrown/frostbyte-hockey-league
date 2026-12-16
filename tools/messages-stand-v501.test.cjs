/* v5.01 (2026-12-02): ruling R8 (commissioner: "Yes, send all"): v4.56's message edit and delete doors on the Season 2
   site, and a filing's messages stay the record once it is first decided (review of v4.93, audit-thread-privacy 0 and 8).
   Pins the SQL record and its rolled-back rehearsal (decided_at stamped and kept through a reopen; edit_message and
   delete_message read it), the shared menu (js/inbox.js S2.msgAttrs and its four ways in), the four threads that use it
   (the inbox's cases and conversations, Team HQ's trade requests, the Staff Desk's cases and applications), the reads that
   carry decided_at and edited_at, Rule 1.3 in the rendered book and the Season 2 copy, and the changelog entry, found by
   version. tools/ui/hq-market.test.cjs drives the menu.
   Run: node tools/messages-stand-v501.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

console.log("\n1. The SQL record");
const rec = R("sql/2026-12-02-messages-stand-v501.sql"), reh = R("sql/2026-12-02-messages-stand-v501.rehearsal.sql");
const body = rec.slice(rec.indexOf("alter table public.action_requests add column if not exists decided_at"));
A("the record quotes the go-ahead", flat(rec).includes('"Yes, send all"'));
A("decided_at is stamped when a filing is decided and kept through a reopen; a filing is born undecided",
  body.includes("if tg_op = 'INSERT' then\n    new.decided_at := null;") && body.includes("elsif new.status in ('resolved', 'denied') and old.status is distinct from new.status then\n    new.decided_at := now();")
  && body.includes("    new.decided_at := old.decided_at;") && body.includes("create trigger trg_stamp_case_decided before insert or update on public.action_requests"));
A("the backfill runs before the trigger exists", body.indexOf("update public.action_requests set decided_at = updated_at") < body.indexOf("create trigger trg_stamp_case_decided"));
A("edit_message and delete_message lock a message from before the last decision",
  (body.match(/r\.status not in \('resolved', 'denied'\) and \(r\.decided_at is null or m\.created_at > r\.decided_at\)/g) || []).length === 2
  && body.includes("if n <> 1 then raise exception 'v5.01: anchor % in % matched % times'"));
A("the stamp is executable by no API role; nothing posts at apply time", body.includes("revoke all on function public.stamp_case_decided() from public, anon, authenticated;")
  && !/discord_http_post|insert into public\.discord_dms/.test(body));
A("no dashes", !DASHES.test(rec) && !DASHES.test(reh));

console.log("\n2. The rehearsal");
const between = reh.slice(reh.indexOf("-- >>> record\n") + "-- >>> record\n".length, reh.indexOf("-- <<< record\n"));
A("the rehearsal carries the record byte for byte", between === body, between.length + " vs " + body.length);
A("R0 shows the hole open first", reh.includes("if got <> 'the filing reopened true, the filer edited a message from before the decision true' then"));
A("the probes call the doors as the member and the commissioner, not only as postgres", reh.includes("j := public.edit_message('action', m1,") && /set local role authenticated/.test(reh));
A("the rehearsal ends in an uncaught raise and never commits",
  reh.trimEnd().split("\n").pop() === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("both files record the result", [rec, reh].every((s) => flat(s).includes("the filer editing a message from before the decision refused LOCKED, deleting it refused LOCKED, editing the reply after it true")
  && !/filled in after the run/.test(s)));

console.log("\n3. The site");
const inbox = R("src/s2/js/inbox.js"), live = R("src/s2/js/live.js"), hq = R("src/s2/js/pages/hq.js"), desk = R("src/s2/js/pages/desk.js"), css = R("src/s2/css/ui.css");
/* v5.57 (ninth review of v5.57): each names the member its row was drawn for (opts.as); (tenth review) an Inbox thread passes
   the member it is drawn for (who), a page's row leaves it to the page's (S2.drawnFor) */
A("one menu: S2.msgAttrs, S2.msgEdited, S2.msgOpen, and edit_message and delete_message as its only writes",
  inbox.includes("S2.msgAttrs = function (src, m, can, who)") && inbox.includes("S2.msgEdited = function (m)") && inbox.includes("S2.msgOpen = function (rec, m)")
  && inbox.includes('S2.write("edit_message", { p_source: x.src, p_id: id, p_body: t }, { as: x.who })') && inbox.includes('S2.write("delete_message", { p_source: x.src, p_id: id }, { as: x.who })'));
A("four ways in: right-click, a 450 ms hold, the Menu key and Shift+F10", inbox.includes('document.addEventListener("contextmenu"') && inbox.includes("}, 450) };")
  && inbox.includes('e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)') && css.includes("[data-msg] { -webkit-touch-callout: none; }"));
A("the reads carry decided_at and edited_at", live.includes('"id,type,route,status,subject,details,response,created_at,updated_at,decided_at"') && live.includes('"id,request_id,author_id,body,created_at,deleted_at,edited_at"')
  && live.includes("read_at,deleted_at,edited_at") && hq.includes("updated_at,decided_at,filer:") && hq.includes("deleted_at,edited_at,author:") && desk.includes("updated_at,decided_at,current_position")
  && desk.includes("internal,created_at,deleted_at,edited_at,author:") && desk.includes("body,created_at,deleted_at,edited_at,sender:"));
A("the inbox's cases and conversations use it", inbox.includes('S2.msgAttrs(i.kind === "cases" ? "action" : "direct", m, can, me)'));
A("Team HQ's trade request replies use it", hq.includes('S2.msgAttrs("action", m, can)') && hq.includes('document.addEventListener("s2:msgchanged"'));
A("the Staff Desk's cases and applications use it", desk.includes('S2.msgAttrs("action", m, { edit: mine, del: mine || mod })') && desk.includes('S2.msgAttrs("application", { id: m.id, body: m.t }, { edit: own, del: own || mod })')
  && desk.includes('document.addEventListener("s2:msgchanged"'));

console.log("\n4. The rulebook and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const T = "A reply that reopens a decided filing does not reopen the messages written before its decision.";
for (const fmt of ["basic", "full"]) {
  const s13 = (ctx.CG.rulebookForFormat(rb, fmt).chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((s) => s.id === "1.3") || { paragraphs: [] }).paragraphs.join(" ");
  A(fmt + ": Rule 1.3 says a reopened filing's earlier messages stay the record", s13.includes(T));
}
A("the Season 2 site's copy is rebuilt", R("src/s2/js/rulebook.js").includes(T));
const log = rb.changelog.find((e) => e.version === "5.01");
A("v5.01 (found by version), plain words, no dashes, Rule 1.3", log && log.dateIso === "2026-12-02" && [log.summary].concat(log.items).every((t) => !DASHES.test(t) && !/ - /.test(t))
  && log.items.some((i) => i === "Rule 1.3."));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
