/* v5.36 (2026-12-11): a commissioner deletes a member's account from the Staff Desk (Rule 1.1).
   Commissioner, 2026-12-11: "Add the ability to search delete players from the site database and history even if they are
   no longer in the server but only show commissioners that button." Rulings the same day, on the question cards: "Keep
   record, erase name" (the record stays under "Former member", with no link), "Yes, keep the ban" (a banned member stays
   banned) and "Staff Desk record" (search everyone on file from People, delete from the member's record).
   Pins the SQL record (the three doors, their grants and refusals, the tombstone, the 30-day undo and its purge job, parts b,
   c and d, the applied notes) and its rehearsal results, grant audit check 4b and the scanner that fills it, the site (the
   model's deleted set, the one unlink rule, the Former member page, the Players directory, the Staff Desk's commissioner-only
   tools), Rule 1.1 in the RENDERED book and the Season 2 site's copy, the Privacy and Your data copies on both sites, the UI
   suite and its harness doors, and the changelog entry, found by version. The review of 2026-12-11 (part d and the site
   fixes) is pinned under its own heading. The v5.32 rule stands: no text here names the one-account network check outside
   the Privacy page.
   Run: node tools/member-delete-v536.test.cjs
   When a check fails, fix the code or the text, never the check. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const noDash = (t) => !DASHES.test(t) && !/ - /.test(t);
/* SQL with its comments taken out, so a check on what the code does is not met by a comment about it */
const sqlCode = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*/g, "");
const CHECK = /network|coded value|secret key|one-account check/i;

/* ------------------------------------------------------------------ the SQL record */
console.log("## the SQL record");
const sql = R("sql/2026-12-11-member-delete-v536.sql"), code = sqlCode(sql);
const head = sql.split("\n").filter((l) => l.startsWith("--")).map((l) => l.replace(/^--\s?/, "")).join(" ").replace(/\s+/g, " ");
A("the header quotes the request and the three rulings", head.includes("Add the ability to search delete players from the site database and history even if they are no longer in the server but only show commissioners that button.")
  && head.includes("\"Keep record, erase name\"") && head.includes("\"Yes, keep the ban\"") && head.includes("\"Staff Desk record\""));
A("the header says it was built and applied as v5.33 and ships as v5.36, its bodies as applied", head.includes("written and applied as v5.33")
  && head.includes("so this ships as v5.36") && head.includes("still say v5.33"));
const fnBody = (name) => { const i = code.indexOf("create or replace function public." + name + "("); return i < 0 ? "" : code.slice(i, code.indexOf("\n$fn$;", i) + 6); };
const del = fnBody("office_delete_member"), rest = fnBody("office_restore_member"), find = fnBody("office_member_search"), purge = fnBody("member_deletions_purge");
A("three doors and the purge: SECURITY DEFINER with an empty search path", [del, rest, find, purge].every((b) => b && /security definer/.test(b) && b.includes("set search_path to ''")), [del, rest, find, purge].map((b) => b.length));
A("the doors are revoked from everyone and granted to signed-in members only; the purge and the text helper to no one",
  ["office_delete_member(uuid, text, text)", "office_restore_member(uuid, text)", "office_member_search(text)"].every((f) => code.includes("revoke all on function public." + f + " from public, anon, authenticated;") && code.includes("grant execute on function public." + f + " to authenticated;"))
  && code.includes("revoke all on function public.member_deletions_purge() from public, anon, authenticated;") && code.includes("revoke all on function public._former_member_text(text, text[], text[]) from public, anon, authenticated;")
  && !/grant execute on function public\.(member_deletions_purge|_former_member_text)/.test(code));
A("the restore table is born closed: RLS on, every role revoked", code.includes("alter table public.member_deletions enable row level security;") && code.includes("revoke all on public.member_deletions from public, anon, authenticated;"));
A("the delete door: a commissioner only, a reason of five characters, never their own account or a deleted one, the gamertag typed exactly",
  del.includes("if not public.is_commissioner() then") && del.includes("Only a commissioner deletes a member''s account (Rule 1.1).") && /length\(v_why\) < 5/.test(del)
  && del.includes("if pr.deleted_at is not null then raise exception") && del.includes("if pr.id = (select auth.uid()) then")
  && del.includes("btrim(coalesce(p_confirm, '')) is distinct from btrim(coalesce(pr.gamertag, ''))"));
A("the delete door refuses what a deletion must not cut short, in the database's words", ["is in the league office", "holds a front-office seat", "manages a league committee", "is on a roster", "is signed up for",
  "is in this season''s market", "has an application waiting for a decision", "has an open case in the Action Center", "is serving a suspension or a management ban", "is in a Drop-In lobby that has not finished"].every((t) => del.includes(t)));
A("the tombstone: the profile is renamed Former member and stamped, never deleted", del.includes("set gamertag = 'Former member', display_name = null") && del.includes("deleted_at = now()") && !/delete from public\.profiles\b/.test(del));
A("box score lines keep their credit and lose the name", del.includes("update public.game_stats set skater_name = 'Former member', ea_player_id = null where profile_id = pr.id;"));
A("the coded values of the one-account check go with the account (the Privacy page's promise)", del.includes("delete from public.network_marks where profile_id = pr.id;"));
A("part b: the link scan leaves the profile's own columns out, and the door names no ban-grounds column", del.includes("and kc.conrelid <> 'public.profiles'::regclass") && !/ban_reason|banned_by/.test(del));
/* part c itself names Rule 2.6, the text it replaces on a database that ran parts 1 and b */
const beforeC = code.slice(0, code.indexOf("do $c$"));
A("part c: every message and note before it cites Rule 1.1, none Rule 2.6", code.indexOf("do $c$") > 0 && !/Rule 2\.6/.test(beforeC) && (del.match(/Rule 1\.1/g) || []).length >= 11 && sql.includes("do $chkc$"));
A("the restore door: a commissioner only, 30 days, a reason; the search: a commissioner only", rest.includes("if not public.is_commissioner() then") && rest.includes("The 30 days to restore this account have passed (Rule 1.1).")
  && find.includes("Only a commissioner searches every member on file (Rule 1.1)."));
A("the purge runs every day, once", (code.match(/cron\.schedule\('member-deletions-purge', '41 8 \* \* \*', 'select public\.member_deletions_purge\(\)'\)/g) || []).length === 1);
A("the record says each migration was applied and the audit returned zero rows", ["as migration v533_member_delete", "as migration v533b_member_delete_fk_scope", "as migration v533c_member_delete_rule_cite",
  "as migration v533d_member_delete_review"].every((t) => sql.includes(t)) && (sql.match(/tools\/sql\/grant-audit\.sql returned zero rows/g) || []).length >= 3);
const reh = R("sql/2026-12-11-member-delete-v536.rehearsal.sql");
A("the rehearsal file records each run, rolled back by its closing raise", (reh.match(/rolled back by the closing raise/g) || []).length >= 3 && reh.includes("PART B (run 3") && reh.includes("PART C (run 4")
  && reh.includes("PART D (run 5)") && !reh.includes("(filled in after the run)")
  && reh.includes("no function cites Rule 2.6") && !/exception when others then\s+null/.test(sqlCode(reh)));
A("no member's id in the record or the rehearsal", ![sql, reh].some((t) => /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/.test(t.replace(/00000000-0000-4000-8000-[0-9a-f]{12}/g, "")) || /\b\d{17,20}\b/.test(t)));
A("the record's prose keeps the house rules (no dashes)", noDash(head));

/* ------------------------------------------------------------------ the grant audit */
console.log("\n## the grant audit");
const ga = R("tools/sql/grant-audit.sql"), cr = R("tools/sql/client-rpcs.cjs");
const b4 = (ga.match(/-- 4b\)[^\n]*\n[^\n]*\n[^\n]*\nfrom unnest\(array\[([^\]]*)\]\)/) || [])[1] || "";
A("check 4b lists the three doors", ["office_delete_member", "office_member_search", "office_restore_member"].every((x) => b4.includes("'" + x + "'")), b4.slice(0, 120));
A("the scanner reads the Staff Desk's read door, rpcRd(\"x\")", cr.includes("/rpcRd\\(\\s*[\"']([a-z_0-9]+)[\"']/g") && cr.includes("v5.36: also the Staff Desk's read door"));

/* ------------------------------------------------------------------ the site */
console.log("\n## the site");
const model = R("src/s2/js/model.js"), core = R("src/s2/js/core.js"), prof = R("src/s2/js/pages/profile.js"), lg = R("src/s2/js/pages/league.js"), desk = R("src/s2/js/pages/desk.js"), css = R("src/s2/css/desk.css");
A("the model: one deleted set from the league read, isGone and anyGone, the flag on each record",
  model.includes("arr(D.people).forEach((x) => { if (x && x.id && x.deleted) GONE[x.id] = true; });") && model.includes("M.isGone = (pid) => !!(pid && GONE[pid]);")
  && model.includes("M.anyGone = Object.keys(GONE).length > 0;") && model.includes("deleted: !!GONE[id]") && model.includes("deleted: !!p.deleted }))"));
A("the model: a deleted record is never a member in the pickers or search", model.includes("M.members = arr(D.people).filter((x) => x && !GONE[x.id])") && model.includes("M.players.filter((p) => !p.deleted).forEach("));
A("one unlink rule: an observer turns a link to a deleted record into plain text, and does nothing while none is deleted",
  core.includes("S2.unlinkGone = function (root)") && core.includes("if (!M0 || !M0.anyGone || !M0.isGone || !root || root.nodeType !== 1) return;")
  && core.includes('["href", "target", "rel", "tabindex"].forEach(function (k) { a.removeAttribute(k); });') && core.includes('a.setAttribute("data-gone", "");') && !core.includes("replaceWith")
  && R("src/s2/css/ui.css").includes("a[data-gone] { color: inherit !important; text-decoration: none !important; pointer-events: none; cursor: auto; }")
  && core.includes("if (!S2.M || !S2.M.anyGone) return;") && core.includes(".observe(document.documentElement, { childList: true, subtree: true });"));
A("the old profile address shows the Former member page and nothing of the person", prof.includes("if (p && p.deleted) { CUR = null; return '<div class=\"pf\" id=\"pfRoot\">' + goneP() + \"</div>\"; }")
  && prof.includes("This member's account was deleted. Their games, seasons and awards still count in the league's records, under Former member, with no page of their own (Rule 1.1)."));
A("the Players directory leaves deleted records out of its rows and counts", lg.includes("function dirAll() { return M.players.filter(function (p) { return !p.deleted; }); }") && (lg.match(/dirAll\(\)\.length/g) || []).length >= 3);
A("People: Deleted is the commissioner's filter, and anyone else on its address lands on Everyone", desk.includes('["deleted", "Deleted"]];') && desk.includes('if (f === "deleted" && !cm) f = "all";')
  && desk.includes('PF.filter(function (x) { return x[0] !== "deleted" || cm; })'));
A("People: a deleted record is in none of the lists", desk.includes("return !p.deleted && (f === \"active\""));
A("the search of everyone on file: the commissioner's, two letters, a pause, the stale answer dropped", desk.includes("if (!me().commish || st.pfilter !== \"all\") return;") && desk.includes("if (q.length < 2)")
  && desk.includes('rpcRd("office_member_search", { p_q: q })') && desk.includes("}, 250);") && desk.includes("if (!LV.file || LV.file.q !== q) return;   /* a newer search is on its way */"));
A("the delete door on the record: a commissioner's, never their own, never a deleted record", desk.includes("if (!me().commish || !p || p.id === myId() || p.deleted) return \"\";")
  && desk.includes("Commissioners only. A deleted account can be restored for 30 days from People, Deleted (Rule 1.1)."));
A("the delete sheet: a reason of five characters and the name typed exactly, then the door with both", desk.includes("if (w.length < 5) { err(\"Write why the account is deleted, in at least five characters.\"); fieldBad(el, \"dkMdWhy\"); return null; }")
  && desk.includes("if (t !== name.trim()) { err(\"Type the member's name exactly as shown to confirm.\"); fieldBad(el, \"dkMdName\"); return null; }")
  && desk.includes('S2.write("office_delete_member", { p_profile: p.id, p_reason: x.why, p_confirm: x.name }, { sections: ["people"] })'));
A("a deletion is reported only when the league confirms it, then People opens on Deleted", desk.includes("if (!r || r.id !== p.id || !r.restore_until) { S2.toast(\"The league did not confirm the deletion.")
  && desk.includes('swapTo("#/desk?tab=people&filter=deleted", false);'));
A("the restore: a reason, the door, confirmed by the league", desk.includes('S2.write("office_restore_member", { p_profile: d.id, p_reason: x.why }, { sections: ["people"] })') && desk.includes("if (!r || r.id !== d.id) { S2.toast(\"The league did not confirm the restore."));
A("a deleted record's desk address opens nothing", desk.includes("if (M.isGone && M.isGone(id)) { S2.toast(\"This account was deleted."));
A("the styles: the file rows keep one shape at every width, the delete row wears the loss ink", css.includes(".dk-prow.dk-filerow { grid-template-columns: 36px minmax(0, 1fr) auto; }") && css.includes(".dk-mdel-go .title { color: var(--loss-ink); }"));
A("the v5.36 site text cites Rule 1.1 for deletion, never Rule 2.6", ![desk, model, core, prof, lg, css].some((t) => /(deleted|delete|Former member)[^\n]{0,160}Rule 2\.6/.test(t)));
A("no new site text names the one-account network check", ![desk, model, core, prof, lg].some((t) => /coded network|records each network|second[- ]account check/i.test(t)));

/* ------------------------------------------------------------------ Rule 1.1, rendered */
console.log("\n## Rule 1.1");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const book = (fmt) => ctx.CG.rulebookForFormat(rb, fmt).chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections);
const r11 = ((book("basic").find((s) => s.id === "1.1") || { paragraphs: [] }).paragraphs || []);
const last = r11[r11.length - 1] || "";
const RULE = ["A commissioner may delete a member's account and shall record the reason;", "No deletion is announced, and a commissioner may not delete their own account.",
  "replaces the member's name, as recorded, with “Former member” in the league's box scores", "in the news, notices and transactions on the league's website;",
  "the direct messages the member sent and the member's other private records.", "Deletion does not change posts already made on the league Discord server.",
  "remain in the league's records under that name, so that every season's record remains complete, as do the cases the member filed or was named in and the messages the member wrote in cases and in other members' applications;",
  "that record has no page of its own on the league's website and is not listed among the members.",
  "and returns the member's name to the league's text wherever that text has not changed since the deletion;",
  "a suspension or a management ban does not prevent the deletion of an expelled member's account.", "A member who has been expelled remains expelled after a deletion",
  "A commissioner may restore a deleted account within thirty (30) calendar days of its deletion and shall record the reason.",
  /* staffing and discipline suites: the book never says "thirty (30) days" (the retired staff limit), so the window is in calendar days */
  "may be returned by the league office within the same period."];
A("basic format: Rule 1.1 ends with the deletion paragraph, in the formal register", RULE.every((t) => last.includes(t)), last.slice(0, 200));
A("the paragraph keeps the house rules and names no check", noDash(last) && !CHECK.test(last) && !last.includes("the messages the member sent and") && !last.includes("that record has no page of its own and"));
/* review 2026-12-11: account deletion is no format rule, so the full format's 1.1 (Appendix A) carries the same paragraph */
const f11 = ((book("full").find((s) => s.id === "1.1") || { paragraphs: [] }).paragraphs || []);
A("full format: Rule 1.1 ends with the same deletion paragraph", f11.length > 0 && f11[f11.length - 1] === last, f11.length);
A("the rule's earlier paragraphs are untouched (six before it)", r11.length === 7 && r11[1].includes("Second-tagging and account misrepresentation are disciplined under paragraph 9 of Rule 7.2."));
A("the Season 2 site's rulebook copy carries the paragraph", R("src/s2/js/rulebook.js").includes("A commissioner may delete a member\\'s account and shall record the reason;") || R("src/s2/js/rulebook.js").includes("A commissioner may delete a member's account and shall record the reason;"));

/* ------------------------------------------------------------------ the pages members read */
console.log("\n## Privacy and Your data");
const office = R("src/s2/js/pages/office.js"), you = R("src/s2/js/pages/you.js"), live = R("src/live/part_live.js");
const PRIV = ["to see what the league keeps about you or to delete your account.", "applications, messages, and coded network values.",
  "The permanent game record (box scores, results, seasons, awards and discipline) stays under the name Former member, the same way any league's record book works.",
  /* review 2026-12-11: cases and case messages stay, and so do the office's logs, so the page says both */
  /* v6.06: the Season 2 page's sentences no longer join with a semicolon. The classic page keeps its text, so a pair
     here is [the Season 2 page, the classic page] and each site is held to its own */
  ["The messages removed are the direct messages you sent. Your cases, and what you wrote in other members' cases and applications, stay with those records.",
    "The messages removed are the direct messages you sent; your cases, and what you wrote in other members' cases and applications, stay with those records."],
  ["unless another member goes by the same name, the news, notices and transactions on the website. What other members wrote, and what was already posted in the league Discord, stay as they are.",
    "unless another member goes by the same name, the news, notices and transactions on the website; what other members wrote, and what was already posted in the league Discord, stay as they are."],
  ["A commissioner can restore a deleted account for 30 days. After that the league keeps the record of the deletion (who made it, when and why) and the league office's internal logs, which only league staff can read and which keep the names and account details they recorded at the time.",
    "A commissioner can restore a deleted account for 30 days. After that the league keeps the record of the deletion (who made it, when and why) and the league office's internal logs, which only league staff can read and which keep the names and account details they recorded at the time;"],
  "the 30 days to restore, then the 30 days the nightly backups are kept", "If you were expelled, the league keeps privately only what it needs to enforce the expulsion (Rule 1.1)."];
for (const [site, src, k] of [["Season 2", office, 0], ["classic", live, 1]]) A(site + " Privacy: what a deletion removes, what stays under Former member, the 30 days, the backups, the expelled",
  PRIV.every((t) => src.includes(Array.isArray(t) ? t[k] : t)) && !src.includes("is retained with your gamertag") && !src.includes("after that only the record of the deletion remains"), site);
A("Your data, both sites: the record stays under Former member, and the Privacy page says what else is kept",
  you.includes("Deletion erases your name and private data. The league\\'s permanent game record stays under the name Former member, and the Privacy page says what else is kept.") && !you.includes("box scores keep your gamertag")
  && live.includes("Deletion erases your name and private data; the league’s permanent game record stays under the name Former member, and the Terms &amp; Privacy page says what else is kept.")
  && !live.includes("(box scores keep your gamertag)") && ![you, live].some((t) => t.includes("Deletion covers everything except")));

/* ------------------------------------------------------------------ the review of 2026-12-11 */
console.log("\n## the review: part d and the site fixes");
const dPart = code.slice(code.indexOf("do $d$"));
A("d1: the welcome ledger row goes only for a member gone from the server (else the sweep would greet them again)",
  (del.match(/and not exists \(select 1 from public\.guild_members g where g\.discord_id = v_discord and g\.present\)/g) || []).length === 2);
A("d2: a running suspension by suspension_running_at, so a warning does not block", del.includes("public.suspension_running_at(x, now())") && !del.includes("x.status = 'active'"));
A("d3 and d4: a declined sign-up is no sign-up; a pending suspension request blocks", del.includes("and sr.status <> 'declined'") && del.includes("has a suspension request waiting for a decision. Decide it or have it withdrawn first (Rule 1.1)."));
A("d5: each deletion is stamped by the clock, and a restore goes newest first where two deletions changed the same text",
  del.includes("values (pr.id, clock_timestamp(), (select auth.uid()), v_why, v_banned,") && rest.includes("Restore % first. That account was deleted after this one") && rest.includes("order by o.deleted_at desc limit 1;"));
A("d6: no direct message to or from a deleted account (dm_insert)", dPart.includes("alter policy dm_insert on public.direct_messages")
  && dPart.includes("(profiles.banned or profiles.deleted_at is not null)") && dPart.includes("and profiles.deleted_at is null)"));
A("d7: no discipline for a deleted account (_issue_suspension)", dPart.includes("That account was deleted (Rule 1.1), so it cannot be disciplined.") && dPart.includes("$d7$"));
A("part d checks itself: the door's and the restore's bodies by md5, dm_insert and _issue_suspension", sql.includes("do $chkd$") && dPart.includes("b1751be7109269f5c61dcdce85429efa") && dPart.includes("a8f7e0f1a016e1ad507e7eefe1b488dd"));
const ing = R("netlify/functions/ingest-stats.js"), pim = R("netlify/functions/pickup-import.js");
A("both importers' loose name match never lands on a deleted record", ing.includes("gamertag.ilike.${q})&deleted_at=is.null&select=id&limit=2") && /deleted_at=is\.null/.test(pim.slice(pim.indexOf("fuzzyProfile"))));
const inbox = R("src/s2/js/inbox.js"), live2 = R("src/s2/js/live.js");
A("the inbox: a thread with a deleted account says replies cannot be sent, by the league read or the names read",
  inbox.includes('if (i.kind === "messages" && S2.notifs.isGone(i.other)) return') && inbox.includes("This account was deleted, so replies cannot be sent (Rule 1.1).")
  && live2.includes('select("id,gamertag,display_name,deleted_at")') && live2.includes("N.isGone = function (id) { return !!((S2.M && S2.M.isGone(id)) || N.gone[id]); };"));
const ctl = R("src/s2/js/pages/control.js"), pku = R("src/s2/js/pages/pickups.js");
A("the staff pickers offer no deleted account: discipline, Member roles, the awards ballot, the Drop-In box score",
  desk.includes("return p.id && !p.deleted; })") && ctl.includes('.is("deleted_at", null).order("gamertag").limit(20)') && ctl.includes("return (p.rostered || p.club) && !p.deleted;")
  && pku.includes('select("id,gamertag,display_name,ea_id").is("deleted_at", null)'));
A("the Drop-In picker keeps a line's link on screen when the list leaves its member out", pku.includes("return o + (hit ? \"\" : cur) + list;"));
A("focus: after a delete it lands on Deleted; a repaint puts it back on the same row, the next one, or a heading; never BODY",
  desk.includes('swapTo("#/desk?tab=people&filter=deleted", false); landOn($(\'[data-pf="deleted"]\'));')
  && desk.includes('if (had) landOn((id && $(\'#dkPFile [data-person="\' + id + \'"]\')) || $("#dkPFile [data-person]") || $("#dkPFileH"));')
  && desk.includes("now[Math.min(Math.max(at, 0), now.length - 1)] || $('[data-pf=\"deleted\"]')"));
A("one live region for People, born empty outside the repainted parts; the placeholders are not live regions",
  desk.includes('<p class="sr" role="status" id="dkPSay"></p>') && desk.includes("function pSay(t)") && !desk.includes('role="status">Looking through everyone on file.') && !desk.includes('role="status">Reading the deleted accounts.'));
A("the field a refusal names takes focus and is marked invalid until edited", desk.includes("function fieldBad(el, id)") && desk.includes('f.setAttribute("aria-invalid", "true"); f.focus();') && desk.includes('fieldBad(el, "dkMdWhy"); return null; } return { why: w }; }'));
A("the search's error says an empty list is no answer, the field holds 64 characters, the joined date has its year, the label is one run",
  desk.includes(" An empty list here would not mean no match.\")") && desk.includes('id="dkPSearch" type="search" autocomplete="off" maxlength="64"') && desk.includes('row("Joined", m.joined ? M.etFull(m.joined) : "Not known")')
  && desk.includes('<label class="dk-a-lbl" for="dkMdName"><span>Type <span class="dk-mdel-name">') && css.includes(".dk-mdel-go:hover { background: var(--fill-2); }"));
A("the restore's toast says how much league text was edited after the deletion", desk.includes("since = r.text_changed_since || 0;") && desk.includes(" edited after the deletion and still read Former member."));
A("tallies count members, not names: two deleted accounts are two scorers and two title holders",
  R("src/s2/js/pages/today.js").includes("var k = o.pid || o.tag;") && lg.includes("var k = x.id || x.tag; byWho[k] = (byWho[k] || 0) + 1; whoTag[k] = x.tag;") && lg.includes("whoTag[most] + \" takes \""));
A("the confirm sheets say the website's text changes, Discord posts stay, and the restore returns unedited text",
  desk.includes("their name leaves the website's box scores, news and notices. Posts already made in the league Discord stay as they are.") && desk.includes("and to league text not edited since the deletion."));

/* ------------------------------------------------------------------ the UI suite */
console.log("\n## the UI suite");
const ui = R("tools/ui/memberdelete.test.cjs"), dl = R("tools/ui/desklive.cjs");
A("the harness answers the two doors and the search, as the database does", dl.includes('"office_delete_member", "office_restore_member"];') && dl.includes('case "office_delete_member": {')
  && dl.includes('case "office_restore_member": {') && dl.includes('office_member_search: r("office_member_search", (a) => {'));
A("the suite covers staff, the search, the sheet's checks, a refusal, the restore and a deleted record's pages", ["staff: the member record offers no Delete account", "the search waits for the pause", "a refusal: the database's words",
  "office_restore_member with the account and the reason", "its old profile address: the Former member page", "its club's page links every other member and never the deleted record"].every((t) => ui.includes(t)));

/* ------------------------------------------------------------------ the changelog */
console.log("\n## the changelog");
const log = rb.changelog.find((e) => e.version === "5.36");
A("v5.36 (found by version): dated, plain words, no dashes, the Staff Desk, Former member, the 30 days and Rule 1.1, no check named",
  !!log && log.dateIso === "2026-12-12" && [log.summary].concat(log.items).every(noDash) && log.items.some((i) => /Staff Desk/.test(i)) && log.items.some((i) => /Former member/.test(i))
  && log.items.some((i) => /30 days/.test(i)) && log.items.some((i) => /Rule 1\.1/.test(i)) && ![log.summary].concat(log.items).some((t) => CHECK.test(t)),
  log && JSON.stringify(log).slice(0, 300));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log(fail + " FAILED"); process.exit(1); }
