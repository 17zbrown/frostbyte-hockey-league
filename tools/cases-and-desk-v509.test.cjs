/* v5.09 (2026-12-03): the rest of the review of v4.97 to v5.03, its database part (commissioner: "Yes, send all"). Pins the
   SQL record and its rolled-back rehearsal (decided cases, assignment, internal notes on trade requests, two Rule 7.1 gaps,
   the R4 lift after a reply, the last em dashes), the Staff Desk's follow-through, Rule 1.4 rendered and the changelog entry.
   Run: node tools/cases-and-desk-v509.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

console.log("\n1. The SQL record and its rehearsal");
const rec = R("sql/2026-12-03-cases-and-desk-v509.sql"), reh = R("sql/2026-12-03-cases-and-desk-v509.rehearsal.sql");
const body = rec.slice(rec.indexOf("alter table public.action_requests add column if not exists last_decision"));
A("a decided case changes only by a commissioner, but for the filer's reopen", body.includes("and coalesce(current_setting('app.case_reopen', true), '') <> 'on' then")
  && body.includes("perform set_config('app.case_reopen', 'on', true);") && body.includes("Only a commissioner changes a decision or its statement (Rule 1.4)"));
A("an assignment names staff or a commissioner not expelled, dated now, and never an involved official", body.includes("new.assigned_at := case when new.assigned_to is null then null else now() end;")
  && body.includes("p_assignee in (v_target, v_filer) and not public._is_commissioner_profile(p_assignee)"));
A("an internal note on a club's trade request only from a commissioner", body.includes("alter policy am_insert on public.action_messages with check (") && body.includes("r.route = 'manager'"));
A("an official with a part in the suspension does not decide the request to extend it", body.includes("if v_req.extends_id is not null and public._official_involved_in_suspension(v_req.extends_id, v_uid) then"));
A("R4 keys on the grant: last_decision, stamped with decided_at and kept through a reopen", body.includes("new.last_decision := new.status;")
  && body.includes("new.last_decision := old.last_decision;") && body.includes("and (a.status = 'resolved' or a.last_decision = 'resolved')) then"));
A("the last em dash leaves decide_position_change, written by code point in the anchor", body.includes("$o$ || chr(8212) || $o$ nothing to change.'$o$") && body.includes("so there is nothing to change.'"));
A("every anchor is matched exactly once", body.includes("if n <> 1 then raise exception 'v5.09: anchor % in % matched % times'"));
A("the rehearsal carries the record byte for byte and never commits", reh.slice(reh.indexOf("-- >>> record\n") + 14, reh.indexOf("-- <<< record\n")) === body
  && reh.trimEnd().split("\n").pop() === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("both files record the result: every hole closed, the filer's reopen and a staffer's decision working", [rec, reh].every((s) => flat(s).includes("R2 CF1 a staffer rewrites a decided statement refused 42501, reopens it by hand refused 42501, the filer's reply reopens it true")
  && flat(s).includes("R4 after the grant and a reply, the manager lifts went in; DASH decide_position_change has an em dash false") && !/filled in after the run/.test(s)));
A("no dashes in the record or the rehearsal", !DASHES.test(rec) && !DASHES.test(reh));

console.log("\n2. The Staff Desk");
const desk = R("src/s2/js/pages/desk.js");
A("the assignee list leaves out the case's filer and the member it names, unless a commissioner", desk.includes('s.role === "commissioner" || !c.raw || (s.id !== c.raw.profile_id && s.id !== c.raw.target_profile_id)'));
A("Lift on a departure suspension reads the grant through a reopen", desk.includes('"id,suspension_id,status" + ",last_decision"') && desk.includes('q.last_decision === "resolved"'));

console.log("\n3. The rulebook and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const s14 = (ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections).find((x) => x.id === "1.4") || { paragraphs: [] }).paragraphs.join(" ");
A("Rule 1.4: only a commissioner changes a decided filing, but for the filer's reopen", s14.includes("Once a filing is decided, only a commissioner may change its decision or its statement, except that a reply from the member who filed it reopens it to be decided again."));
A("the Season 2 site's copy is rebuilt", R("src/s2/js/rulebook.js").includes("Once a filing is decided, only a commissioner may change its decision or its statement"));
const log = rb.changelog.find((e) => e.version === "5.09");
A("v5.09 (found by version), plain words, no dashes, Rule 1.4", log && log.dateIso === "2026-12-03" && [log.summary].concat(log.items).every((t) => !DASHES.test(t) && !/ - /.test(t))
  && log.items.some((i) => i === "Rule 1.4."));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
