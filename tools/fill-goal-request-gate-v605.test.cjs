/* v5.84 (2026-12-17): code items 1 and 2 of the position rulings the commissioner approved that day ("Approve all (a)").
   Ruling 1 (commissioner, 2026-12-17): "even if both team goalies do no have availability to play, someone else on the
   roster can still play goalie". Edit 17 to Rule S2.5: a pool player "may be requested only for a game in which, when the
   request is made, fewer than six (6) of the club's eligible rostered players have said they are available".
   1. Lineup Fill (js/pages/lineups.js fill), run on its own source: a goaltender in goal when one said Available, else
      whoever is left, goal included; a suspended player, a no and no answer are never placed. Fill's words.
   2. The count (js/pages/hq.js canIce) leaves out a player suspended now, and the model marks them (js/model.js).
   3. The two request doors: the lineup sheet's only below six and before the night's lock; the training camp page's per
      game, and its press, which reads the count again (js/pages/camp.js iceFor, askable), run on their own source.
   The browser suites drive both pages: tools/ui/lineups.test.cjs and tools/ui/camp.test.cjs (their v5.84 checks). */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const flat = (s) => s.replace(/\s*\n\s*/g, " ");
const grab = (s, re) => (s.match(re) || [""])[0];
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const lu = R("src/s2/js/pages/lineups.js"), hq = R("src/s2/js/pages/hq.js"), camp = R("src/s2/js/pages/camp.js"), model = R("src/s2/js/model.js");

console.log("1. Fill puts goal from the club's own players");
const fitSrc = grab(lu, /\n  function fit\(p, s\) \{[^\n]*\n/), fillSrc = grab(lu, /\n  function fill\(code, g, slots\) \{[\s\S]*?\n  \}\n/);
const P = (id, pos, ovr, x) => Object.assign({ id: id, pos: pos, ovr: { ovr: ovr || 80 } }, x || {});
const ros = [P("c1", "C", 90), P("lw1", "LW", 88), P("rw1", "RW", 87), P("ld1", "LD", 86), P("rd1", "RD", 85), P("d2", "LD", 80), P("g1", "G", 92), P("g2", "G", 80), P("f9", "C", 70)];
let said = {};
const box = { M: { OVR_FLOOR: 75, GROUP: { C: "C", LW: "W", RW: "W", W: "W", LD: "D", RD: "D", D: "D", G: "G" }, UNIT: { C: "F", LW: "F", RW: "F", LD: "D", RD: "D", D: "D", G: "G" },
  roster: () => ({ active: ros, all: ros }) }, SLOTS: ["LW", "C", "RW", "LD", "RD", "G"], avail: (p) => said[p.id] || null };
vm.createContext(box);
let fill = null;
try { vm.runInContext(fitSrc + fillSrc + "\nthis.fill = fill;", box); fill = box.fill; } catch (e) { fill = null; }
const run = (yes, no, slots) => { said = {}; yes.forEach((id) => { said[id] = "yes"; }); (no || []).forEach((id) => { said[id] = "no"; }); return fill("BOS", { id: "g", stage: "regular" }, slots || {}); };
const placed = (o) => Object.keys(o).map((k) => o[k]);
A("fill is one function, its source found once", !!fitSrc && !!fillSrc && count(lu, "function fill(code, g, slots) {") === 1 && typeof fill === "function");
if (fill) {
  let o = run(["c1", "lw1", "rw1", "ld1", "rd1", "d2", "g1"]);
  A("a goaltender who said Available is in goal, the skaters at the skater spots, best fit first", JSON.stringify(o) === JSON.stringify({ G: "g1", C: "c1", LD: "ld1", RD: "rd1", LW: "lw1", RW: "rw1" }), JSON.stringify(o));
  o = run(["c1", "lw1", "rw1", "ld1", "rd1", "d2"], ["g1", "g2"]);
  A("both goaltenders out and six skaters in: all six spots filled, the skater left after the skater spots in goal", placed(o).length === 6 && o.G === "d2", JSON.stringify(o));
  o = run(["c1", "lw1", "rw1", "ld1", "rd1"]);
  A("five who said Available: five placed and goal left open, no one invented", placed(o).length === 5 && !o.G, JSON.stringify(o));
  o = run(["c1", "lw1", "ld1", "rd1", "g1", "g2"]);
  A("two goaltenders and four skaters: the better goaltender in goal, the other at the skater spot left", placed(o).length === 6 && o.G === "g1" && o.RW === "g2", JSON.stringify(o));
  ros[0].suspended = true; o = run(["c1", "lw1", "rw1", "ld1", "rd1", "d2", "f9"]); delete ros[0].suspended;
  A("a suspended player is never placed, even when they said Available", placed(o).indexOf("c1") < 0 && placed(o).length === 6, JSON.stringify(o));
  o = run(["c1", "lw1", "rw1", "ld1", "rd1"], ["d2", "g1"]);
  A("a no and no answer are never placed", ["d2", "g1", "g2", "f9"].every((id) => placed(o).indexOf(id) < 0), JSON.stringify(o));
  o = run(["c1", "lw1", "rw1", "ld1", "rd1", "d2"], null, { G: "f9" });
  A("a spot already filled stays as it is", o.G === "f9" && placed(o).length === 6, JSON.stringify(o));
}
A("the comment quotes the ruling, by version", flat(lu).includes('v5.84 (commissioner, 2026-12-17: "even if both team goalies do no have availability to play, someone else on the roster can still play goalie"'));
A("Fill's words when it can place no one more: never that no one is available, the camp request only below six and before the night's lock",
  lu.includes("Everyone on the roster who said they are available for this game, and is not suspended, is already in this lineup, so the empty spots stay open.")
  && lu.includes("var ask = g.stage !== \"playoff\" && now() < lockOf(g).due && !canIce(code, g).ok;") && lu.includes("return err(fillShort(o.code, o.g));")
  && !lu.includes("No one else on the roster has said they are available") && !lu.includes("Nothing to fill: no one else has said they are available"));
A("Fill empty spots for a night says when a skater went in goal, and why nothing was filled",
  lu.includes("so a skater is in goal there: any player may play goal (Rule 5.2).") && lu.includes("\"Nothing to fill: every open lineup tonight already has six.\"") && lu.includes("\"Nothing to fill: tonight's lineups are locked.\"")
  && lu.includes("\"Nothing to fill: each open lineup tonight with an empty spot already has everyone on the roster who said they are available for that game, and is not suspended.\""));

console.log("\n2. The count leaves out a suspended player");
const iceSrc = grab(hq, /\n  function canIce\(code, g, av, list\) \{[\s\S]*?\n  \}\n/);
const ib = { M: null, availOf: null, SLOTS: ["LW", "C", "RW", "LD", "RD", "G"] }; vm.createContext(ib);
let canIce = null; try { vm.runInContext(iceSrc + "\nthis.canIce = canIce;", ib); canIce = ib.canIce; } catch (e) { canIce = null; }
A("canIce is one function, its source found once", !!iceSrc && typeof canIce === "function");
if (canIce) {
  const six = [P("a", "C"), P("b", "LW"), P("c", "RW"), P("d", "LD"), P("e", "RD"), P("f", "G", 80, { suspended: true }), P("h", "C")];
  ib.M = { roster: () => ({ active: six }) }; ib.availOf = (p) => (p.id === "h" ? null : "yes");
  const a = canIce("BOS", { id: "g" });
  A("with no list: six said Available but one is suspended, so five may play and the club is short (a camp request is allowed)", a.n === 5 && a.ok === false, JSON.stringify(a));
  const b = canIce("BOS", { id: "g" }, null, six);
  A("...with a list, the caller's list decides (the Staff Desk's own)", b.n === 6 && b.ok === true, JSON.stringify(b));
}
/* v5.84 (adversarial review, 2026-12-17): the grid names its list once (able) and draws a suspended player apart */
A("Team HQ's grid dresses the same players", hq.includes("var able = rv.pro.filter(function (p) { return !p.suspended; }),") && hq.includes("dress: function () { return able; } });"));
const mline = 'M.suspensions.forEach((x) => { if (x.running && (x.scope === "play" || x.scope === "both") && P[x.profile_id]) P[x.profile_id].suspended = true; });';
A("the model marks a player under a suspension that runs now and covers play, once, right after it reads the suspensions, with its shortcut marker",
  count(model, mline) === 1 && model.indexOf(mline) > model.indexOf("M.suspensions = arr(D.suspensions);") && /shortcut: running is as of the league read/.test(model));
const mb = { P: { p1: {}, p2: {}, p3: {}, p4: {} }, M: { suspensions: [{ profile_id: "p1", running: true, scope: "play" }, { profile_id: "p2", running: false, scope: "both" },
  { profile_id: "p3", running: true, scope: "discord" }, { profile_id: "p4", running: true, scope: "both" }, { profile_id: "nobody", running: true, scope: "play" }] } };
vm.createContext(mb); try { vm.runInContext(mline, mb); } catch (e) { mb.err = e.message; }
A("...as public.is_suspended reads it: running, scope play or both; a member the league read lacks is skipped",
  !mb.err && mb.P.p1.suspended === true && !mb.P.p2.suspended && !mb.P.p3.suspended && mb.P.p4.suspended === true, JSON.stringify(mb));

console.log("\n3. The request doors");
A("the lineup sheet reads Team HQ's count and offers a camp request only below six and before the night's lock (k.due), else says why",
  lu.includes("availWord = HQ.availWord, byNight = HQ.byNight, canIce = HQ.canIce,") && lu.includes("var ice = po ? null : canIce(code, g);")
  && lu.includes("(past ? \"\" : ice.ok ? '<p class=\"t-foot\">' + ice.n + \" of your eligible rostered players said they are available for this game, enough for a lineup of six, so your club may not request a camp player for it: each of them plays before any camp player, whatever their positions (Rule S2.5).</p>\" : '<a class=\"btn secondary sm\" href=\"#/camp\">Request a camp player</a>')")
  && !lu.includes("(st === \"open\" ? '<a class=\"btn secondary sm\" href=\"#/camp\">Request a camp player</a>' : \"\")"));
const iceForSrc = grab(camp, /\n  function iceFor\(c, gid\) \{[\s\S]*?\n  \}\n/), askSrc = grab(camp, /\n  function askable\(c, k\) \{[\s\S]*?\n  \}\n/);
let ST = { code: "PIT", state: "ready" }, ICE = { n: 7, ok: true }, LOAD = () => Promise.resolve(true);
const NUMW = ["no", "one", "two", "three", "four", "five", "six", "seven"];
const cb = { S2: { lineups: { state: () => ST, load: () => LOAD(), loadLanded: () => LOAD() }, _lineups: { gameById: (id) => ({ id: id }) }, _hq: { weekGames: () => [{ id: "g1" }, { id: "g2" }], canIce: () => ICE } },
  K: { tonight: () => ({ key: "2026-12-18" }), clubGames: () => [{ k: 1, id: "g1" }, { k: 2, id: "g2" }, { k: 3, id: "g3" }] },
  cap: (s) => s.charAt(0).toUpperCase() + s.slice(1), word: (n) => NUMW[n] || String(n), city: () => "Pittsburgh" };
vm.createContext(cb);
let ok3 = false; try { vm.runInContext(iceForSrc + askSrc + "\nthis.iceFor = iceFor; this.askable = askable;", cb); ok3 = typeof cb.askable === "function"; } catch (e) { ok3 = false; }
A("the camp page's count and press check are one function each, found once", ok3 && count(camp, "function iceFor(c, gid) {") === 1 && count(camp, "function askable(c, k) {") === 1);
A("the request sheet: no Request door for a game read at six or more, Withdraw and Release kept, the declined branch as v4.95 pinned it",
  camp.includes("var n = /^(pending|accepted|lapsed|declined)$/.test(st) ? null : iceFor(c, g.id), full = !!(n && n.ok);")
  && camp.includes("          full ? \"\" :\n          st === \"lapsed\" || st === \"declined\" ? \"\" : '<button type=\"button\" class=\"btn sm\" data-cg=\"request\"")
  && camp.includes("var line = full ? \"Not open: \" + n.n + \" of \" + city(c) + \"'s eligible rostered players said Available\" :"));
/* v5.84 (adversarial review, 2026-12-17): the open-time read and the press take a read that landed (loadLanded), and the
   open-time redraw steps aside once a door is pressed, so it never wipes the answer the press painted */
A("the sheet reads the club's week as it opens (a landed read) and draws itself again in place (S2.keepFocus), never while a door waits or after one was pressed; the press asks askable first",
  camp.includes("if (c0) S2.lineups.loadLanded(c0).then(redraw, redraw);") && camp.includes("    var pressed = false;\n")
  && camp.includes("if (!pressed && host.isConnected && !S2.$(\"[aria-busy]\", host))") && camp.includes("      if (b.disabled) return;\n      pressed = true;\n")
  && camp.includes("    return S2.lineups.loadLanded(c).then(function () {\n") && !camp.includes("S2.lineups.load(") && camp.includes("S2.keepFocus(function () { host.innerHTML = gamesBody(pid); }, sh.el)") && camp.includes("!S2.$(\"[aria-busy]\", host)")
  && camp.includes("askable(c, k).then(function (no) { return no ? { ok: false, said: no } : K.request(pid, { club: c, game: k }); })") && camp.includes("paint(r.said || texts(r).join(\" \"));"));
A("the changed code and this test carry no em or en dash", !DASHES.test(fillSrc + iceSrc + iceForSrc + askSrc) && !DASHES.test(fs.readFileSync(__filename, "utf8")));
(async () => {
  if (ok3) {
    let r = await cb.askable("PIT", 1);
    A("the press reads the count again and, seven available, sends nothing and says why (Rule S2.5)", r === "Seven of Pittsburgh's eligible rostered players said they are available for game 1, enough for a lineup of six, so a camp player may not be requested for it: each of them plays before any camp player, whatever their positions (Rule S2.5).", r);
    ICE = { n: 5, ok: false }; r = await cb.askable("PIT", 1);
    A("...five available: the request may go", r === null, r);
    r = await cb.askable("PIT", 3);
    A("...a game outside the week the lineup layer read: nothing sent, and it says to reload", r === "Your club's availability for game 3 could not be read, so the request was not sent. Reload the page and try again.", r);
    LOAD = () => Promise.reject(new Error("permission denied for table team_lines")); r = await cb.askable("PIT", 1);
    A("...a read that fails: nothing sent, said in the read's own words (fail loud)", r === "Your club's availability could not be read, so the request was not sent: permission denied for table team_lines", r);
    ST = { code: "BOS", state: "ready" };
    A("the count is null while the lineup layer holds another club's week", cb.iceFor("PIT", "g1") === null);
  }
  {
    /* v5.84 (adversarial review, 2026-12-17): lineups.js loadLanded, run on its own source over a stand-in load and LV */
    const llSrc = grab(lu, /\n  function loadLanded\(code\) \{[\s\S]*?\n  \}\n/);
    const lc = { LV: { code: "PIT", p: null }, LOADS: [] };
    lc.load = (code) => lc.LOADS.shift()(code);
    vm.createContext(lc);
    let okLL = false; try { vm.runInContext(llSrc + "\nthis.loadLanded = loadLanded;", lc); okLL = typeof lc.loadLanded === "function"; } catch (e) { okLL = false; }
    A("lineups.js has one loadLanded, and S2.lineups gives it out", okLL && count(lu, "function loadLanded(code) {") === 1 && lu.includes("S2.lineups = { load: function (code) { return load(code); }, loadLanded: loadLanded, availOf: avail,"));
    if (okLL) {
      lc.LOADS = [() => Promise.resolve(true)];
      A("a read that lands answers at once", (await lc.loadLanded("PIT")) === true);
      lc.LOADS = [() => { lc.LV.p = Promise.resolve(true); return Promise.resolve(false); }];
      A("a read a newer one replaced waits for the newer read of the same club", (await lc.loadLanded("PIT")) === true);
      lc.LOADS = [() => { const p2 = Promise.resolve(true); lc.LV.p = Promise.resolve(false).then((x) => { lc.LV.p = p2; return x; }); return Promise.resolve(false); }];
      A("...and follows a second replacement too", (await lc.loadLanded("PIT")) === true);
      lc.LOADS = [() => { lc.LV.code = "BOS"; lc.LV.p = Promise.resolve(true); return Promise.resolve(false); }];
      let why = ""; try { await lc.loadLanded("PIT"); } catch (e) { why = e.message; }
      A("a newer read of another club rejects, so no count is taken on that club's answers", why === "The lineups were read for another club in the meantime.", why);
      lc.LV.code = "PIT"; lc.LOADS = [() => { lc.LV.p = Promise.reject(new Error("timeout")); return Promise.resolve(false); }];
      why = ""; try { await lc.loadLanded("PIT"); } catch (e) { why = e.message; }
      A("a newer read that fails rejects with its own words (fail loud)", why === "timeout", why);
    }
  }
  console.log(pass + " passed, " + fail + " failed");
  if (fail) process.exit(1);
})();
