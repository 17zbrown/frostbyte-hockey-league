/* v4.94: the one capture for the "Banned X-Factors, builds, loadouts and cosmetics" guide (both forums): the rulebook
   page at Rule 4.5 (#/rulebook?rule=4.5), as a signed-out visitor reads it: the heading and its first two paragraphs.
   The rest of the guide is the rule's own lists, typed on the slides. */
module.exports = {
  clock: "2026-12-16T22:00:00Z",
  async shots(kit) {
    const { p } = await kit.open({ persona: "anon", world: "signup", hash: "#/rulebook?rule=4.5", height: 1000 });
    await kit.wait(800);
    /* trap: a common word in Rule 6.2 is on the private denylist. The kit's name check now reads only the captured area,
       so the old workaround (removing Rule 6.2 from the page) is gone; never widen this crop down to Rule 6.2. */
    /* the section put under the header, then a box from its heading to the end of paragraph 2 */
    await p.evaluate(() => { document.getElementById("rb-4.5").scrollIntoView({ block: "start" }); window.scrollBy(0, -100); });
    await kit.wait(1200);   /* the rulebook's jump to ?rule= scrolls on a timer: let it land, then measure */
    await p.evaluate(() => { document.getElementById("rb-4.5").scrollIntoView({ block: "start" }); window.scrollBy(0, -100); });
    await kit.wait(400);
    const r = await p.evaluate(() => { const s = document.getElementById("rb-4.5"), a = s.getBoundingClientRect(), p2 = s.querySelectorAll(".lg-rb-p")[1].getBoundingClientRect();
      return { x: a.left, y: a.top, b: p2.bottom }; });
    await kit.snap(p, "rule-45", { box: { x: Math.round(r.x - 28), y: Math.round(r.y - 24), width: 664, height: Math.round(r.b - r.y + 44) } });
  }
};
