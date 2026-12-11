const S2_BASE = process.env.S2_BASE || (() => { throw new Error("S2_BASE unset: run through tools/ui/run.cjs") })();
/* v5.28 (commissioner, 2026-12-11: "allow commissioners to change those details", "keep those features locked for the
   players"): the Console details group on the Staff Desk member record. node tools/ui/run.cjs memberdetails.
   A commissioner edits in place (the read rows become fields, a reason opens, Save waits for a change and a reason, Escape
   leaves the edit and not the record) through office_set_member_details; staff read the group with no Edit; the saved
   values replace the read rows and the changed ones glow. Every page is the real site on the harness's live mode
   (tools/ui/desklive.cjs); nothing here writes to the league. */
const mock = require(process.env.S2_MOCK);
const { chromium } = require(mock.PW);
const live = require("./desklive.cjs");
let fails = 0;
const A = (name, cond, more) => { console.log((cond ? "PASS " : "FAIL ") + name + (cond || more == null ? "" : "  (" + (typeof more === "string" ? more : JSON.stringify(more)).slice(0, 600) + ")")); if (!cond) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await chromium.launch();
  const T = (p, sel) => p.$eval(sel, (e) => e.textContent.replace(/\s+/g, " ").trim()).catch(() => "");
  const openRecord = async (L) => {
    await L.p.evaluate((i) => { location.hash = "#/desk/person/" + i; }, L.subject);
    await L.p.waitForSelector(".sheet #dkPsTabs");
    await L.p.waitForFunction(() => { const s = document.querySelector(".sheet .dk-det"); return s && !s.querySelector(".dk-det-wait"); }, null, { timeout: 8000 });
  };
  const lastCall = async (L, rpc) => (await L.calls()).filter((c) => c.rpc === rpc).pop() || null;
  const errs = [];

  console.log("## a staffer reads the details and cannot edit them");
  let L = await live.open(b, S2_BASE, { persona: "staff", subject: "rostered", hash: "#/desk?tab=people" });
  await openRecord(L);
  let txt = await T(L.p, ".sheet .dk-det");
  A("staff: the group shows the EA ID, the console and the console name", /PlaceholderEA/.test(txt) && /Xbox/.test(txt) && /Placeholder Tag/.test(txt) && /No preference|Not given/.test(txt), txt);
  A("staff: no Edit, no fields", !(await L.p.$('.sheet [data-det="edit"]')) && !(await L.p.$(".sheet .dk-det-in")));
  A("staff: the footnote says a commissioner corrects them", /A commissioner corrects these/.test(txt), txt);
  errs.push.apply(errs, L.errors); await L.close();

  console.log("## a commissioner edits in place");
  L = await live.open(b, S2_BASE, { persona: "commissioner", subject: "rostered", hash: "#/desk?tab=people" });
  const p = L.p;
  await openRecord(L);
  A("commissioner: Edit is offered, the fields sit hidden and disabled", !!(await p.$('.sheet [data-det="edit"]')) && (await p.$$eval(".sheet .dk-det-in", (l) => l.every((x) => x.disabled))));
  await p.click('.sheet [data-det="edit"]');
  /* the reason opens by a transition: read it once it has settled, not at a fixed time on a busy machine */
  await p.waitForFunction(() => getComputedStyle(document.querySelector(".sheet .dk-det-why > div")).opacity === "1", null, { timeout: 4000 }).catch(() => {});
  let st = await p.evaluate(() => {
    const s = document.querySelector(".sheet .dk-det"), ea = s.querySelector("#dkDetEa");
    return { editing: s.hasAttribute("data-editing"), focus: document.activeElement === ea, ea: ea.value, enabled: [...s.querySelectorAll(".dk-det-in")].every((x) => !x.disabled),
      save: s.querySelector('[data-det="save"]').disabled, why: getComputedStyle(s.querySelector(".dk-det-why > div")).opacity, say: s.querySelector("#dkDetSay").textContent,
      vOpacity: getComputedStyle(s.querySelector(".dk-det-v")).opacity };
  });
  A("Edit: the rows become fields with the values, focus on the EA ID, the reason opens", st.editing && st.focus && st.ea === "PlaceholderEA" && st.enabled && st.why === "1" && st.vOpacity === "0", st);
  A("Edit: Save waits for a change", st.save && /Change a detail/.test(st.say), st);
  await p.fill(".sheet #dkDetEa", "CorrectedEA");
  A("a change without a reason: Save still waits, and says why", (await p.$eval('.sheet [data-det="save"]', (x) => x.disabled)) && /reason of at least five/.test(await T(p, ".sheet #dkDetSay")));
  await p.selectOption(".sheet #dkDetPf", "PS5");
  A("the console name's label follows the console", (await T(p, '.sheet label[for="dkDetTag"]')) === "PSN name");
  /* Escape leaves the edit, never the record, and drops the draft */
  await p.keyboard.press("Escape"); await wait(320);
  st = await p.evaluate(() => ({ sheet: !!document.querySelector(".sheet #dkPsTabs"), editing: !!document.querySelector(".sheet .dk-det[data-editing]"), txt: document.querySelector(".sheet .dk-det").textContent }));
  A("Escape: the record stays open, the edit closes, the old values are back", st.sheet && !st.editing && /PlaceholderEA/.test(st.txt) && !/CorrectedEA/.test(st.txt), st);
  A("Escape: nothing was written", !(await lastCall(L, "office_set_member_details")));

  await p.click('.sheet [data-det="edit"]'); await wait(260);
  await p.fill(".sheet #dkDetEa", "CorrectedEA"); await p.selectOption(".sheet #dkDetPf", "PS5"); await p.fill(".sheet #dkDetTag", "Placeholder PSN");
  await p.fill(".sheet #dkDetWhy", "Misspelled at sign-up.");
  A("a change and a reason: Save is ready", !(await p.$eval('.sheet [data-det="save"]', (x) => x.disabled)));
  await p.click('.sheet [data-det="save"]');
  await p.waitForFunction(() => { const s = document.querySelector(".sheet .dk-det"); return s && !s.hasAttribute("data-editing") && /CorrectedEA/.test(s.textContent); }, null, { timeout: 8000 });
  const c = await lastCall(L, "office_set_member_details");
  A("Save: office_set_member_details with the member, the four details and the reason", c && c.args.p_profile === L.subject && c.args.p_ea_id === "CorrectedEA" && c.args.p_platform === "PS5" &&
    c.args.p_platform_gamertag === "Placeholder PSN" && c.args.p_preferred_server === null && c.args.p_reason === "Misspelled at sign-up.", c);
  st = await p.evaluate(() => { const s = document.querySelector(".sheet .dk-det"); return { txt: s.textContent, flash: s.querySelectorAll(".dk-det-flash").length, focus: document.activeElement && document.activeElement.dataset.det }; });
  A("Save: the read rows show the saved values, the three changed rows glow, focus returns to Edit", /CorrectedEA/.test(st.txt) && /PlayStation/.test(st.txt) && /Placeholder PSN/.test(st.txt) && st.flash === 3 && st.focus === "edit", st);
  A("Save: the sheet is still the member record (no reset)", !!(await p.$(".sheet #dkPsTabs")));

  /* a refusal is said under the reason, the draft kept */
  await p.click('.sheet [data-det="edit"]'); await wait(260);
  await L.refuse("office_set_member_details", "23505", "That EA ID is on another member's profile. Clear it there first (Rule 1.1).");
  await p.fill(".sheet #dkDetEa", "TakenEA"); await p.fill(".sheet #dkDetWhy", "Trying a taken one.");
  await p.click('.sheet [data-det="save"]'); await wait(500);
  st = await p.evaluate(() => { const s = document.querySelector(".sheet .dk-det"); return { editing: s.hasAttribute("data-editing"), say: s.querySelector("#dkDetSay").textContent, ea: s.querySelector("#dkDetEa").value }; });
  A("a refusal: the edit stays open with the draft, and the database's words are shown", st.editing && /another member's profile/.test(st.say) && st.ea === "TakenEA", st);

  A("phone 375: no sideways scroll on the record", await (async () => {
    const L2 = await live.open(b, S2_BASE, { persona: "commissioner", subject: "rostered", hash: "#/desk?tab=people", w: 375 });
    await openRecord(L2); await L2.p.click('.sheet [data-det="edit"]'); await wait(260);
    const okw = await L2.p.evaluate(() => { const s = document.querySelector(".sheet .sheet-b") || document.querySelector(".sheet"); return s.scrollWidth <= s.clientWidth + 1; });
    errs.push.apply(errs, L2.errors); await L2.close(); return okw;
  })());
  errs.push.apply(errs, L.errors); await L.close();
  A("no console errors", errs.length === 0, errs.slice(0, 5));
  await b.close();
  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
