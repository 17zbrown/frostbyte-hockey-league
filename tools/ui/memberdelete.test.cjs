const S2_BASE = process.env.S2_BASE || (() => { throw new Error("S2_BASE unset: run through tools/ui/run.cjs") })();
/* v5.36 (commissioner, 2026-12-11: "Add the ability to search delete players from the site database and history even if
   they are no longer in the server but only show commissioners that button"; rulings the same day: "Keep record, erase
   name", "Yes, keep the ban", "Staff Desk record"). node tools/ui/run.cjs memberdelete.
   On the Staff Desk People tab a commissioner looks through everyone on file under Everyone, opens a record and deletes the
   account there (a reason and the member's name typed exactly), then finds it under Deleted with Restore for 30 days. A
   staffer sees none of it and never reads the search. After a deletion the record is "Former member": out of every list,
   its old address shows the Former member page and no page links to it. Every page is the real site on the harness's
   live mode (tools/ui/desklive.cjs); nothing here writes to the league. */
const mock = require(process.env.S2_MOCK);
const { chromium } = require(mock.PW);
const live = require("./desklive.cjs");
let fails = 0;
const A = (name, cond, more) => { console.log((cond ? "PASS " : "FAIL ") + name + (cond || more == null ? "" : "  (" + (typeof more === "string" ? more : JSON.stringify(more)).slice(0, 600) + ")")); if (!cond) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await chromium.launch();
  const T = (p, sel) => p.$eval(sel, (e) => e.textContent.replace(/\s+/g, " ").trim()).catch(() => "");
  const openRecord = async (L, id) => {
    await L.p.evaluate((i) => { location.hash = "#/desk/person/" + i; }, id);
    await L.p.waitForSelector(".sheet #dkPsTabs", { timeout: 8000 });
  };
  const calls = async (L, rpc) => (await L.calls()).filter((c) => c.rpc === rpc);
  /* the sheet on top: a closed sheet fades for 220 ms before it leaves the page, holding fields of the same ids meanwhile,
     so every sheet field and button here is the topmost open sheet's (the page's own reads are scoped the same way) */
  const top = (p) => p.locator("section.sheet.open").last();
  /* a sheet puts focus on its first field 30 ms after it opens (js/core.js S2.sheet, data-autofocus). Typing sooner than any
     reader could races that timer: a fill under way when it fires lands in the field it focuses, so a typed name went into
     the reason and the name was refused (1 run in about 8). Every sheet step waits for the focus first, as a reader does */
  const settled = (p, id) => p.waitForFunction((i) => { const s = [...document.querySelectorAll("section.sheet.open")].pop(), a = document.activeElement;
    return !!s && !!a && s.contains(a) && a.id === i; }, id, { timeout: 4000 }).then(() => true, () => false);
  const errs = [];

  console.log("## a staffer sees no delete tool and never reads the search");
  let L = await live.open(b, S2_BASE, { persona: "staff", subject: "rostered", hash: "#/desk?tab=people" });
  let st = await L.p.evaluate(() => ({ chip: !!document.querySelector('[data-pf="deleted"]'), file: !!document.getElementById("dkPFile"), ph: (document.getElementById("dkPSearch") || {}).placeholder }));
  A("staff: no Deleted filter, no search of everyone on file, the plain search box", !st.chip && !st.file && st.ph === "Search by gamertag or club", st);
  await L.p.fill("#dkPSearch", "placeholder"); await wait(500);
  A("staff: typing a search reads nothing on file", !L.reads().includes("rpc:office_member_search") && !(L.db.searches || []).length, L.reads().filter((x) => /member_search/.test(x)));
  await L.p.fill("#dkPSearch", ""); await wait(100);
  await openRecord(L, L.subject);
  A("staff: the member record offers no Delete account", !(await L.p.$(".sheet [data-mdel]")) && !/Delete account/.test(await T(L.p, ".sheet")));
  await L.p.keyboard.press("Escape"); await wait(320);
  await L.p.evaluate(() => { location.hash = "#/desk?tab=people&filter=deleted"; }); await wait(600);
  st = await L.p.evaluate(() => ({ all: (document.querySelector('[data-pf="all"]') || {}).getAttribute && document.querySelector('[data-pf="all"]').getAttribute("aria-pressed"), del: !!document.querySelector("[data-mrest]") }));
  A("staff: the Deleted address falls back to Everyone", st.all === "true" && !st.del, st);
  errs.push.apply(errs, L.errors); await L.close();

  console.log("## a commissioner looks through everyone on file");
  L = await live.open(b, S2_BASE, { persona: "commissioner", subject: "rostered", hash: "#/desk?tab=people" });
  const p = L.p;
  st = await p.evaluate(() => ({ chip: !!document.querySelector('[data-pf="deleted"]'), ph: document.getElementById("dkPSearch").placeholder, hint: (document.getElementById("dkPFile") || {}).textContent || "" }));
  A("commissioner: the Deleted filter, the wider search box, and the file section's hint", st.chip && st.ph === "Search by gamertag, club, Discord or EA ID" && /Type two or more letters/.test(st.hint), st);
  /* typed one key at a time: one search, for the whole word, after the pause */
  await p.click("#dkPSearch"); await p.keyboard.type("placeholder", { delay: 25 });
  await p.waitForFunction(() => document.querySelectorAll("#dkPFile .dk-filerow").length === 2, null, { timeout: 6000 }).catch(() => {});
  /* the empty search is the Deleted filter's count, read once when People opens */
  A("the search waits for the pause: one read, for the whole word", JSON.stringify((L.db.searches || []).filter((q) => q)) === JSON.stringify(["placeholder"]), L.db.searches);
  const rows = await p.$$eval("#dkPFile .dk-filerow", (l) => l.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
  A("Everyone else on file: the member who left and the expelled one, each with what the office needs", rows.length === 2 && /Placeholder Departed/.test(rows[0]) && /Left the server/.test(rows[0]) && /12 games/.test(rows[0])
    && /Placeholder Expelled/.test(rows[1]) && /Banned/.test(rows[1]) && /1 game\b/.test(rows[1]), rows);
  /* review 2026-12-11: one live region, born empty outside the parts that repaint, says each answer */
  st = await p.evaluate(() => { const el = document.getElementById("dkPSay"); return { role: el && el.getAttribute("role"), text: el && el.textContent, outside: !!el && !el.closest("#dkPWrap") }; });
  A("the live region says the answer: two more members on file", st.role === "status" && st.outside && st.text === "2 more members on file match.", st);
  /* a member already in the season's list for the same search is not listed twice */
  const dup = await p.evaluate(() => { const x = S2.M.players.filter((m) => m.id && !m.deleted && m.tag && m.tag.length > 3)[0]; return { id: x.id, tag: x.tag }; });
  L.db.file.push({ id: dup.id, name: dup.tag, discord: null, ea_id: null, platform: null, in_guild: true, banned: false, role: "member", joined: null, seat: null, games: 3, seasons: [2] });
  await p.fill("#dkPSearch", dup.tag);
  await p.waitForFunction((q) => (window.S2._desk.LV.file || {}).q === q && (window.S2._desk.LV.file || {}).rows, dup.tag, { timeout: 6000 }).catch(() => {});
  await wait(100);
  st = await p.evaluate((id) => ({ inList: !!document.querySelector('#dkPList [data-person="' + id + '"]'), inFile: !!document.querySelector('#dkPFile [data-person="' + id + '"]') }), dup.id);
  A("a member the season's list already shows for the search is not repeated on file", st.inList && !st.inFile, st);
  L.db.file.pop();

  console.log("## a file member's record, and the delete sheet's checks");
  await p.fill("#dkPSearch", "departed");
  await p.waitForSelector('#dkPFile [data-person="u-file1"]', { timeout: 6000 });
  await p.click('#dkPFile [data-person="u-file1"]');
  await p.waitForSelector(".sheet #dkPsTabs", { timeout: 8000 });
  let txt = await T(p, ".sheet");
  A("the record of a member on file: their facts from the search, and Delete account last", /Placeholder Departed/.test(txt) && /Left the server/.test(txt) && /PlaceholderDeparted/.test(txt) && /PlayStation/.test(txt)
    && /Season 1/.test(txt) && !!(await p.$(".sheet .dk-mdel [data-mdel]")) && /Commissioners only/.test(txt), txt.slice(0, 400));
  await p.click(".sheet [data-mdel]");
  await top(p).locator("#dkMdWhy").waitFor({ timeout: 4000 });
  await settled(p, "dkMdWhy");
  st = await p.evaluate(() => ({ focus: document.activeElement && document.activeElement.id, title: [...document.querySelectorAll("section.sheet.open")].pop().textContent }));
  A("Delete account opens its sheet over the record: the title names the member, the reason has focus", st.focus === "dkMdWhy" && /Delete Placeholder Departed's account\?/.test(st.title) && /restored for 30 days/.test(st.title), st);
  const ok = () => top(p).locator('[data-cf="ok"]').click();
  const field = (id, v) => top(p).locator("#" + id).fill(v);
  const sheetErr = () => top(p).locator("[data-lv-err]").textContent().catch(() => "");
  st = await p.evaluate(() => { const l = [...document.querySelectorAll('section.sheet.open label[for="dkMdName"]')].pop(); return { kids: l ? l.children.length : -1, text: l ? l.textContent : "" }; });
  A("the confirm label is one run of text (one child), so it never spreads across the sheet", st.kids === 1 && st.text === "Type Placeholder Departed to confirm", st);
  await field("dkMdWhy", "abc"); await field("dkMdName", "Placeholder Departed");
  await ok(); await wait(250);
  A("a reason under five characters: refused on the page, nothing written", /at least five characters/.test(await sheetErr()) && !(await calls(L, "office_delete_member")).length, await sheetErr());
  st = await p.evaluate(() => ({ focus: document.activeElement && document.activeElement.id, inv: ([...document.querySelectorAll("section.sheet.open #dkMdWhy")].pop() || {}).getAttribute("aria-invalid") }));
  A("the reason field takes focus and is marked invalid", st.focus === "dkMdWhy" && st.inv === "true", st);
  await field("dkMdWhy", "The member asked for their data to be deleted."); await field("dkMdName", "placeholder departed");
  await ok(); await wait(250);
  A("the name typed in other letters: refused on the page, nothing written", /exactly as shown/.test(await sheetErr()) && !(await calls(L, "office_delete_member")).length, await sheetErr());
  st = await p.evaluate(() => { const top0 = [...document.querySelectorAll("section.sheet.open")].pop(); return { focus: document.activeElement && document.activeElement.id,
    name: top0.querySelector("#dkMdName").getAttribute("aria-invalid"), why: top0.querySelector("#dkMdWhy").getAttribute("aria-invalid") }; });
  A("the name field takes focus and is marked invalid; the edited reason is no longer marked", st.focus === "dkMdName" && st.name === "true" && st.why === null, st);
  /* a refusal from the database is shown in its own words, and the account stays */
  L.refuse("office_delete_member", "55000", "Placeholder Departed has an open case in the Action Center. Decide it first (Rule 1.1).");
  await field("dkMdName", "Placeholder Departed");
  await ok(); await wait(500);
  A("a refusal: the database's words under the fields, the sheet still open", /open case in the Action Center/.test(await sheetErr()) && !!(await p.$("#dkMdWhy")) && !L.db.gone["u-file1"], await sheetErr());
  L.unrefuse("office_delete_member");
  L.delay(600);
  await ok(); await wait(150);
  st = await p.evaluate(() => { const b0 = [...document.querySelectorAll('section.sheet.open [data-cf="ok"]')].pop(); return { busy: b0 && b0.getAttribute("aria-busy"), label: b0 && b0.textContent }; });
  A("nothing shows as done before the database answers", st.busy === "true" && /Deleting/.test(st.label), st);
  await p.waitForFunction(() => /filter=deleted/.test(location.hash) && document.querySelector("[data-mrest]") && !document.querySelector(".sheet"), null, { timeout: 8000 }).catch(() => {});
  L.delay(120);
  const dc = (await calls(L, "office_delete_member")).pop();
  A("office_delete_member with the member, the reason and the name as typed", dc && dc.args.p_profile === "u-file1" && dc.args.p_reason === "The member asked for their data to be deleted." && dc.args.p_confirm === "Placeholder Departed", dc);
  st = await p.evaluate(() => ({ sheets: document.querySelectorAll(".sheet #dkPsTabs").length, hash: location.hash, toast: [...new Set([...document.querySelectorAll(".toast, [role='status']")].map((x) => x.textContent))].join(" | "),
    row: (document.querySelector("#dkPList .dk-mdel-r") || {}).textContent || "", chip: (document.querySelector('[data-pf="deleted"]') || {}).textContent || "",
    focus: document.activeElement === document.body ? "BODY" : (document.activeElement.getAttribute("data-pf") || document.activeElement.tagName) }));
  A("after: focus is on the Deleted filter, never the page body", st.focus === "deleted", st.focus);
  A("after: the record closes, People opens on Deleted with the account, its reason, the date to restore by and Restore", st.sheets === 0 && /tab=people&filter=deleted/.test(st.hash) && /Placeholder Departed/.test(st.row)
    && /The member asked for their data to be deleted\./.test(st.row) && /Until /.test(st.row) && /Commissioner One/.test(st.row) && /Deleted\s*1/.test(st.chip), st);
  A("after: the toast says it is deleted and until when it can be restored", /account is deleted\. It can be restored from People, Deleted, until/.test(st.toast), st.toast);

  console.log("## the restore");
  await p.click('[data-mrest="u-file1"]');
  await top(p).locator("#dkMdWhy").waitFor({ timeout: 4000 }); await settled(p, "dkMdWhy");
  txt = await top(p).textContent();
  A("Restore opens its sheet: what comes back, and what waits in the deletion record", /Restore Placeholder Departed's account\?/.test(txt) && /not put back on their own/.test(txt), txt.slice(0, 300));
  await field("dkMdWhy", "Deleted by mistake.");
  await ok();
  await p.waitForFunction(() => !document.querySelector('[data-mrest="u-file1"]') && document.querySelector("#dkPList"), null, { timeout: 8000 }).catch(() => {});
  const rc = (await calls(L, "office_restore_member")).pop();
  A("office_restore_member with the account and the reason; the list empties", rc && rc.args.p_profile === "u-file1" && rc.args.p_reason === "Deleted by mistake." && !(await p.$("[data-mrest]")) && /No account to restore/.test(await T(p, "#dkPList")), rc);
  st = await p.evaluate(() => document.activeElement === document.body ? "BODY" : (document.activeElement.getAttribute("data-pf") || document.activeElement.tagName));
  A("after a restore that empties the list: focus is on the Deleted filter, never the page body", st === "deleted", st);

  console.log("## a deleted record: out of the lists, its page, and no links to it");
  const name = await p.evaluate((id) => (S2.M.players.filter((x) => x.id === id)[0] || {}).tag, L.subject);
  await openRecord(L, L.subject);
  await p.click(".sheet [data-mdel]"); await top(p).locator("#dkMdWhy").waitFor({ timeout: 4000 }); await settled(p, "dkMdWhy");
  await field("dkMdWhy", "Placeholder reason for the record."); await field("dkMdName", name);
  await ok();
  await p.waitForFunction(() => /filter=deleted/.test(location.hash) && !document.querySelector(".sheet"), null, { timeout: 8000 }).catch(() => {});
  A("the deletion is sent for the record, with the name typed as shown", (await calls(L, "office_delete_member")).filter((c) => c.args.p_profile === L.subject && c.args.p_confirm === name).length === 1,
    await p.evaluate(() => ([...document.querySelectorAll("section.sheet.open [data-lv-err]")].pop() || {}).textContent || "no sheet open"));   /* read at once: after the delete no sheet is open, and sheetErr() would wait out Playwright's 30 s */
  /* the harness's write mock answers without the re-read the real write door makes before it resolves (js/live.js settle,
     sections ["people"]); the real S2.reread is run here, as that door runs it */
  await p.evaluate(() => S2.reread(["people"]));
  await p.waitForFunction((id) => S2.M.isGone(id), L.subject, { timeout: 8000 }).catch(() => {});
  st = await p.evaluate((id) => { const x = S2.M.players.filter((m) => m.id === id)[0] || {}; return { gone: S2.M.isGone(id), any: S2.M.anyGone, deleted: !!x.deleted, inMembers: S2.M.members.some((m) => m.id === id) }; }, L.subject);
  A("the model marks the record deleted and leaves it out of the member pickers", st.gone && st.any && st.deleted && !st.inMembers, st);
  await p.evaluate(() => { location.hash = "#/desk?tab=people&filter=all"; }); await wait(500);
  A("People, Everyone: the record is not listed", !(await p.$('#dkPList [data-person="' + L.subject + '"]')));
  await p.evaluate((id) => { location.hash = "#/desk/person/" + id; }, L.subject); await wait(500);
  A("its desk address opens no record", !(await p.$(".sheet #dkPsTabs")));
  await p.evaluate((id) => { location.hash = "#/player/" + id; }, L.subject);
  await p.waitForFunction(() => /Former member/.test((document.querySelector("#pfRoot h1") || {}).textContent || ""), null, { timeout: 6000 }).catch(() => {});
  txt = await T(p, "#pfRoot");
  A("its old profile address: the Former member page, no name", /This member's account was deleted/.test(txt) && !(name && txt.indexOf(name) >= 0), txt.slice(0, 300));
  const club = await p.evaluate((id) => (S2.M.players.filter((x) => x.id === id)[0] || {}).club, L.subject);
  await p.evaluate((c) => { location.hash = "#/club/" + c; }, club); await wait(900);
  st = await p.evaluate((id) => {
    const g = Array.prototype.slice.call(document.querySelectorAll("a[data-gone]"));
    /* the kept element: no address, no hover or press, takes no focus, and keeps the layout its page wrote for it */
    const inert = g.every((a) => { a.focus(); return !a.hasAttribute("href") && getComputedStyle(a).pointerEvents === "none" && document.activeElement !== a; });
    return { links: document.querySelectorAll('a[href^="#/player/' + id + '"]').length, others: document.querySelectorAll('a[href^="#/player/"]').length,
             gone: g.length, inert: inert, classed: g.every((a) => !!a.className), text: g.map((a) => a.textContent.replace(/\s+/g, " ").trim()).join(" | ") };
  }, L.subject);
  A("its club's page links every other member and never the deleted record, whose name keeps its element as plain text", st.links === 0 && st.others > 0 && st.gone > 0 && st.inert && st.classed && /Former member/.test(st.text), st);
  await p.evaluate(() => { location.hash = "#/players"; }); await wait(700);
  /* rows counted, not links looked for: the unlink rule would hide a link to the record even if the directory listed it */
  st = await p.evaluate(() => {
    const t = document.body.textContent.replace(/\s+/g, " "), m = /records for [^(]*\((\d+)\)/.exec(t);
    return { unlinked: document.querySelectorAll(".lg-dir-row[data-gone], .lg-dir-row:not([href])").length, said: m ? +m[1] : null,
             live: S2.M.players.filter((x) => !x.deleted).length, all: S2.M.players.length };
  });
  A("the Players directory leaves it out: no unlinked row, and its count is everyone but the deleted record", st.unlinked === 0 && st.said === st.live && st.all === st.live + 1, st);

  A("phone 430: no sideways scroll on People with the file section and on Deleted", await (async () => {
    const L2 = await live.open(b, S2_BASE, { persona: "commissioner", hash: "#/desk?tab=people", w: 430 });
    await L2.p.fill("#dkPSearch", "placeholder");
    await L2.p.waitForFunction(() => document.querySelectorAll("#dkPFile .dk-filerow").length === 2, null, { timeout: 6000 }).catch(() => {});
    const w1 = await L2.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    L2.db.deletedList.push({ id: "u-x", name: "Placeholder With A Very Long Gamertag Indeed", deleted_at: new Date().toISOString(), reason: "A long reason ".repeat(12).trim(), banned: true, restore_until: new Date(Date.now() + 864e5 * 20).toISOString(), by: "Commissioner One" });
    await L2.p.evaluate(() => { S2._desk.LV.mdel = null; location.hash = "#/desk?tab=people&filter=deleted"; });
    await L2.p.waitForSelector("[data-mrest]", { timeout: 6000 }).catch(() => {});
    const w2 = await L2.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && !!document.querySelector("[data-mrest]"));
    errs.push.apply(errs, L2.errors); await L2.close(); return w1 && w2;
  })());
  errs.push.apply(errs, L.errors); await L.close();
  A("no console errors", errs.length === 0, errs.slice(0, 5));
  await b.close();
  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
