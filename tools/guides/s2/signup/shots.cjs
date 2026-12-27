/* v4.94: the captures for the "Sign up for Season 2" guide (#player-faq). The clock is Tue Dec 29, 6:00 PM ET: the draft is
   done, Season 2 still takes sign-ups (Rule 0.3) and each joins the training camp pool (Rule S2.5).
   Signed out (anon) for the join page, signed in and out of the server for Settings' Discord account, signed in with no
   sign-up (member, its sign-up taken out of the body) for the strip, the Season menu and the form, and the member's
   pending sign-up, on no club, for Your season.
   2026-12-27 (commissioner: "Replace all three"): the clock was Tue Dec 8, before the draft. The world is the one the draft
   left (schedule), and the member is taken off every roster, so the pages say what a late sign-up reads. */
const EA = "IronHawk55";   /* a made-up member typing the form; never a real gamertag */
module.exports = {
  clock: "2026-12-29T23:00:00Z",
  async shots(kit) {
    const ME = kit.mock.liveSessionOf("member").profileId;
    const inPool = (b) => { b.rosters.spots = b.rosters.spots.filter((x) => x.profile_id !== ME); return b; };
    const noSignup = (b) => { inPool(b).signups = b.signups.filter((x) => x.profile_id !== ME); return b; };
    const rect = (p, sel) => p.evaluate((q) => { const e = document.querySelector(q); if (!e) throw new Error("no " + q); const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, b: r.bottom, r: r.right }; }, sel);
    /* review 2026-12-01: a centered box's rounded corners let the dark backdrop show in a tight capture; square them so the
       slide frame's own rounding forms the corners (capture only, the site is untouched) */
    const squareSheet = (p) => p.addStyleTag({ content: ".sheet{border-radius:0 !important}" });

    /* 1. signed out: the join page's hero. The page is 1300 px wide so the box can start 88 px left of the Join with
       Discord button: puck 1 sits outside the button's left edge, inside the picture (review 2026-12-01: at 1180 px it
       hung over the picture's edge). The box ends at the header's right edge, so the capture stays 1.35x.
       Pass 2 (2026-12-01): the builder now fails a capture that overlaps the words, and header plus hero (459 px tall) ran
       into Step 1's three lines; the box starts at the hero's kicker, so the header and the empty band under it are left
       out (the button the step names is the hero's, puck 1) */
    let { p } = await kit.open({ persona: "anon", world: "schedule", hash: "#/you", width: 1300, height: 760 });
    const btn = await rect(p, '.hqx-jcta [data-act="join"]'), kick = await rect(p, ".hqx-jhero .kicker"), navIn = await rect(p, ".nav-in");
    const hx = Math.round(btn.x - 88), hy = Math.round(kick.y - 24);
    if (hx < 0) throw new Error("join-hero: the button sits " + btn.x + " px from the page edge, under the 88 px the puck needs");
    await kit.snap(p, "join-hero", { box: { x: hx, y: hy, width: Math.round(navIn.r - hx), height: Math.round(btn.b + 14 - hy) }, marks: { "1": '.hqx-jcta [data-act="join"]' } });
    /* 2. signed in, not in the server yet: You, Settings, Discord account. Review 2026-12-01: Continue with Discord closes
       the Join with Discord box (pages/you.js joinSheet), so its invite is gone for every member who followed Step 1; the
       door a signed-in member has is this sheet (Join the server with this account, then I have joined, re-check). The
       profile and my_discord_accounts both say "not in the server", as production would for this member */
    /* a made-up Discord id, built at run time: tools/s2-privacy.test.cjs refuses any 17 to 19 digit run in an added line */
    const DCID = "1" + "0".repeat(15) + "55";
    const outOfServer = kit.fictional(kit.body("schedule", "member")).people.map((x) => ({ id: x.id, gamertag: x.gamertag, display_name: x.display_name, avatar_url: x.avatar_url,
      role: x.role, banned: !!x.banned, ban_reason: null, discord_id: null, discord_username: null, in_guild: x.id !== ME }));
    ({ p } = await kit.open({ persona: "member", world: "schedule", edit: noSignup, hash: "#/you?tab=settings", width: 1180, height: 760, tables: { profiles: outOfServer },
      rpcs: { my_discord_accounts: kit.mock.ok({ current: DCID, accounts: [{ discord_id: DCID, username: kit.fakeName(ME) }], in_guild: false }) } }));
    await squareSheet(p);
    /* the two buttons' row hugs them (it stretches across the callout's grid otherwise; the buttons sit where they were), so
       mark 2's ring holds both and its puck sits in the callout's empty right side (capture only) */
    await p.addStyleTag({ content: ".hqx-dc .hqx-callout .hqx-actions{justify-self:start}" });
    await p.click('[data-act="discord"]'); await kit.wait(700);
    /* the sheet down to the callout's two buttons (the link-another-account door and its fine print left out) */
    const dsh = await rect(p, ".sheet"), call = await rect(p, ".hqx-dc .hqx-callout");
    await kit.snap(p, "discord-account", { box: { x: dsh.x, y: dsh.y, width: dsh.w, height: Math.round(call.b + 12 - dsh.y) }, marks: { "2": ".hqx-dc .hqx-callout .hqx-actions" } });

    /* 3. signed in, not signed up yet: the strip's Sign up and the Season menu's Register */
    let ctx;
    ({ p, ctx } = await kit.open({ persona: "member", world: "schedule", edit: noSignup, hash: "#/today", width: 1180, height: 760 }));
    const strip = await kit.text(p, ".topstrip");
    kit.check("season-menu: the strip offers a late sign-up (Rule 0.3)", /Late sign-ups join the training camp pool/.test(strip) && /Sign up/.test(strip), strip);
    await p.evaluate(() => S2.nav.open("season", "key")); await kit.wait(500);
    /* recheck 2026-12-02: the box ends 20 px under the menu's lowest link, not at the panel's bottom padding, so Step 3
       has room for its survey sentence (the full panel ran the capture into the words) */
    const menuEnd = await p.evaluate(() => { const ls = [...document.querySelectorAll("#navP-season a")]; if (!ls.length) throw new Error("no links in #navP-season");
      return Math.max.apply(null, ls.map((a) => a.getBoundingClientRect().bottom)); });
    await kit.snap(p, "season-menu", { box: { x: 0, y: 0, width: 1180, height: Math.ceil(menuEnd) + 20 }, marks: { "3": '#navP-season a[data-flow="register"]' } });
    await p.evaluate(() => S2.nav.close(true)); await kit.wait(300);

    /* 4 and 5. the form: details, then position. It reads the member's details on file first (flows.js PROFILE_COLS):
       a new member has none */
    await kit.mock.respond(ctx, "table:profiles", () => [{ id: ME, ea_id: null, platform: null, platform_gamertag: null, preferred_server: null, jersey_number: null }]);
    await squareSheet(p);
    await p.evaluate(() => S2.flow("register")); await kit.wait(900);
    kit.check("form-details: the form opens first, no Season 1 survey before it", !/Skip to sign-up/.test(await kit.text(p, "body")) && await p.isVisible("#flea"), "the survey or no form");
    await p.fill("#flea", EA); await p.selectOption("#flconsole", "XSX"); await kit.wait(200); await p.fill("#fltag", EA); await kit.wait(200);
    await p.evaluate(() => document.activeElement && document.activeElement.blur()); await kit.wait(150);
    /* the card down to the gamertag's help line (Continue and Cancel left out, so the fields show larger) */
    const sh = await rect(p, ".sheet"), tag = await rect(p, "#fltag");
    await kit.snap(p, "form-details", { box: { x: sh.x, y: sh.y, width: sh.w, height: Math.round(Math.min(sh.h, tag.b - sh.y + 46)) }, marks: { "4": "#flea" } });
    await p.click('.sheet .fl-form button[type="submit"]'); await kit.wait(500);
    /* Left Defense, the position Step 6's checklist shows (review 2026-12-01: Step 5 picked Left Wing, Step 6 read LD).
       Puck 5 marks the chosen pill itself, not the row of pills that runs the box's width */
    await p.click('.sheet input[name="flpos"][value="LD"]', { force: true }); await kit.wait(200);
    await kit.snap(p, "form-position", { clip: ".sheet", pad: 0, marks: { "5": '.sheet .fl-pill input[value="LD"] + span' } });

    /* 6. signed up: the member's sign-up as Step 5 made it (Left Defense, a minute before the clock), then Your season's
       checklist (review 2026-12-01: the recorded row read Tue, Nov 3 on a walkthrough staged on Tue, Dec 8). v4.96 retake:
       the section now ends with Withdraw my sign-up (a pending sign-up, no roster spot, registration open), and the clip
       keeps it because Step 6 names it.
       2026-12-27: the box runs from the checklist to that button. The section's heading line still gives the draft's cutoff
       and date (you.js s2RegInner), both past, and Step 6's words do not need it */
    const justSigned = (b) => { const r = inPool(b).signups.find((x) => x.profile_id === ME); if (!r) throw new Error("signed-up: the member has no sign-up row");
      r.position = "LD"; r.created_at = "2026-12-29T22:58:00.000Z"; return b; };
    ({ p } = await kit.open({ persona: "member", world: "schedule", edit: justSigned, hash: "#/you?tab=season" }));
    const page = (await kit.text(p, ".topstrip")) + " " + (await kit.text(p, "#page"));
    kit.check("signed-up: the strip and Your season say what Step 6 says", /You are signed up/.test(page) && /You are in the training camp pool/.test(page) && /Withdraw my sign-up/.test(page), page.slice(0, 700));
    await p.evaluate(() => { const e = document.querySelector('[data-w="s2reg"] .hqx-checklist'); window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 160); }); await kit.wait(300);
    const list = await rect(p, '[data-w="s2reg"] .hqx-checklist'), wd = await p.evaluate(() => { const e = [...document.querySelectorAll('[data-w="s2reg"] button')].find((x) => /Withdraw my sign-up/.test(x.textContent)); if (!e) throw new Error("no Withdraw my sign-up"); return e.getBoundingClientRect().bottom; });
    await kit.snap(p, "signed-up", { box: { x: Math.round(list.x - 12), y: Math.round(list.y - 12), width: Math.round(list.w + 24), height: Math.round(wd + 12 - list.y + 12) }, marks: { "6": '[data-w="s2reg"] .hqx-checklist' } });

    /* help: the Action Center's File a case, as a member on no club sees it */
    await p.evaluate(() => window.scrollTo(0, 0)); await kit.wait(300);
    await p.evaluate(() => S2.nav.open("action", "key")); await kit.wait(500);
    /* the whole header row (the strip above it left out), so the menu shows where it sits: a wide slide */
    const ac = await rect(p, "#navP-action"), inner = await rect(p, ".nav-in"), nav = await rect(p, "#navbar");
    const x0 = Math.round(inner.x - 24), y0 = Math.round(nav.y);
    await kit.snap(p, "action-center", { box: { x: x0, y: y0, width: Math.round(inner.w + 48), height: Math.round(ac.b + 4 - y0) }, marks: { "1": "#navT-action" } });
  }
};
