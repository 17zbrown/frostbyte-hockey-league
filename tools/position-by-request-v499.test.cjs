/* v4.99 (2026-12-02): a sign-up's position changes only through a Position change request, before the draft too. FAQ
   rewrite audit item 10: re-submitting the Register form changed the position, which the database allowed, while Rules
   0.3 p4 and 2.9 p1 say a declared position changes only by request. Commissioner, 2026-12-02 (relayed by the FAQ guide
   session): "No, by request only". Pins the SQL record and its rehearsal, the Register form (read-only position, the kept
   position sent), the Your season row, the rules that already say it, the audit mark and the changelog entry.
   Run: node tools/position-by-request-v499.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

console.log("\n1. The database (guard_registration_columns)");
const sql = R("sql/2026-12-02-position-by-request-v499.sql");
A("the record quotes the ruling", sql.includes('"No, by request only"'));
A("one anchor, the guard's early return, matched exactly once", sql.includes("o text := $o$  if public.trusted_writer() or public.is_commissioner() or public.is_staff() then return new; end if;$o$;")
  && sql.includes("if n <> 1 then raise exception 'v4.99: the anchor in guard_registration_columns matched % times', n; end if;"));
A("the refusal: an UPDATE that moves the position, by a signed-in caller who is neither trusted nor a commissioner, on their own sign-up or as a non-staffer",
  sql.includes("if tg_op = 'UPDATE' and new.position is distinct from old.position and auth.uid() is not null\n     and not (public.trusted_writer() or public.is_commissioner())\n     and (new.profile_id = auth.uid() or not public.is_staff()) then"));
A("it says where a change goes, with a hint the site can read", sql.includes("'A position changes only through a Position change request in the Action Center (Rule 2.9).'\n      using errcode = '42501', hint = 'position_by_request';"));
A("it sits before the staff early return, which the self-check enforces", sql.indexOf("hint = 'position_by_request';\n  end if;\n  if public.trusted_writer()") > 0 && sql.includes("the refusal must come before the trusted, commissioner and staff early return"));
A("the rehearsal is recorded: five probes and nothing stuck", /Result: REHEARSAL OK: T1 T2 T3 T4 T5/.test(sql) && sql.includes("nothing stuck") && sql.includes("Applied as migration v499_position_by_request; tools/sql/grant-audit.sql returned zero rows."));

console.log("\n2. The Register form and Your season");
const flows = R("src/s2/js/flows.js"), you = R("src/s2/js/pages/you.js");
A("the form reads the member's own sign-up for the season taking sign-ups", flows.includes(': kind === "signup" ? sb.from("season_registrations").select("position,status").eq("profile_id", id).eq("season_id", s.id)')
  && flows.includes('return Promise.all([mine("profile"), mine("signup")]).then(function (r) {'));
A("a sign-up on file keeps its position (a declined one is none)", flows.includes('d.regPos = r[1] && r[1].status !== "declined" ? r[1].position || null : null;') && flows.includes("if (d.regPos) d.pos = d.regPos;"));
A("the pills only for a first sign-up; otherwise the position read-only with the request route", flows.includes('type: "pills", req: true, opts: POS, value: "C", show: function (d) { return !d.regPos; } },')
  && flows.includes("Your sign-up keeps this position. To change it, file a Position change request in the Action Center (Rule 2.9)."));
A("the upsert sends the position on file", flows.includes("position: d.regPos || d.pos }, onConflict: \"season_id,profile_id\""));
A("the form names itself an update, and its receipt says the position stays", /* v5.25: the season taking sign-ups by name (regName()), where Season 2 was written in */
  flows.includes('return signedUp() ? "Update your " + n + " sign-up" : "Register for " + n;')
  && flows.includes('submit: function (d) { return d.regPos ? "Save my sign-up" : "Submit registration"; },') && flows.includes("Your details are saved, and your position stays as it was."));
A("Your season's first row says update your details, not change your sign-up", you.includes('stamp(Date.parse(su.at)) + " · update your details"') && !you.includes("change your sign-up"));

console.log("\n3. The rules already say it");
global.window = global; global.CG = {};
vm.runInThisContext(R("src/live/part3_content.js"));
const rb = CG.CONTENT.rulebook, para = (id, i) => { for (const ch of rb.chapters) for (const r of (ch.sections || ch.rules || [])) if (r.id === id) return r.paragraphs[i]; return ""; };
A("Rule 0.3 p4: changed only by request", /It may be changed only by request to the league office filed before the movement deadline \(Rule 2\.9\)/.test(para("0.3", 3)));
A("Rule 2.9 p1: a member who wishes to change shall file a request", /shall file a position-change request/.test(para("2.9", 0)));

console.log("\n4. The audit and the changelog");
const audit = R("docs/audits/2026-12-01-faq-rewrite-gaps.md"), it = audit.slice(audit.indexOf("\n10. "), audit.indexOf("\n11. "));
A("item 10 is closed in v4.99 with the ruling", /Closed in v4\.99/.test(it) && it.includes('"No, by request only"'));
const e = rb.changelog.find((c) => c.version === "4.99");
A("the changelog has a 4.99 entry", !!e && !!e.summary && Array.isArray(e.items) && e.items.length >= 2);
A("the entry keeps the house rules (no em or en dashes)", !!e && !/[–—]/.test(JSON.stringify(e)));

console.log("\n" + (n - fail) + " of " + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
