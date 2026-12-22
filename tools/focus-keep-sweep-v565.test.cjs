/* v5.65 (2026-12-16): the sweep of the Season 2 site's in-place repaints. v5.63 kept the reader's keyboard place through the
   soft route (S2.route(true)) and gave a page S2.keepFocus(draw) for its own repaint in place; about fifty widgets still swapped
   their markup with outerHTML or innerHTML, and when a click, a read or a live update redrew the part the reader was on, focus
   fell to BODY and a keyboard or screen reader user started again from the top. The standing rule (commissioner, 2026-08-10):
   "Add a seamless feel to the editor so you dont lose your spot on the page. This goes for everywhere across the website."
   1. Runs js/core.js's helpers as written (v5.63's focus helpers, v5.65's openNote and openLand, and S2.keepFocus, sliced) on
      a stand-in DOM that knows the browser's rules, details included: open reflects the attribute, and the inside of a
      closed details is no tab stop. A details the reader opened is opened again after a repaint, never one closed, named by
      its id, else its summary's words with any count read as #, then by order; focus inside one lands.
   2. S2.keepFocus with a root outside #page (the footer's Discord door), and the sheet's return to an opener drawn again.
   3. Pins the wiring: the router, S2.keepFocus, S2.paintChrome, S2.sheet, every widget the sweep wrapped (by file), and why
      two need nothing (the Game Center's lobby section has no control; the Staff Desk's Camp list lands focus its own way).
   4. Pins the changelog entry, found by its version. The browser suites in tools/ui drive the real pages (control, you,
      staffing, today, pickups, gamedesk, tradepage, draftroom, camp, clubs, awards: each has a v5.65 check). */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more == null ? "" : "  (" + (typeof more === "string" ? more : JSON.stringify(more)) + ")")); } };
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const slice = (src, from, to) => { const i = src.indexOf(from), j = src.indexOf(to, i + 1); if (i < 0 || j < 0 || src.indexOf(from, i + 1) >= 0) throw new Error("slice anchors not found once: " + from + " / " + to); return src.slice(i, j); };
const core = R("src/s2/js/core.js");

/* ---------- a stand-in DOM, as in tools/quiet-repaint-focus-v563.test.cjs, with details and text ----------
   Compound selectors only (a tag, then [name] or [name="value"] parts); focus as a browser gives it, never under [hidden],
   never inside a closed details but its own summary, never off the page; a removed focused element leaves focus on BODY */
function cssEscape(value) {   /* the CSSOM spec's algorithm, as the browser's CSS.escape runs it */
  const s = String(value); let r = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0) r += "�";
    else if ((c >= 1 && c <= 31) || c === 127 || (i === 0 && c >= 48 && c <= 57) || (i === 1 && c >= 48 && c <= 57 && s.charCodeAt(0) === 45)) r += "\\" + c.toString(16) + " ";
    else if (i === 0 && s.length === 1 && c === 45) r += "\\" + s[i];
    else if (c >= 128 || c === 45 || c === 95 || (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) r += s[i];
    else r += "\\" + s[i];
  }
  return r;
}
const unesc = (s) => s.replace(/\\([0-9a-fA-F]{1,6}) ?|\\([\s\S])/g, (m, hex, ch) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : ch));
function parse(sel) {
  const m = /^([a-z][a-z0-9]*)?((?:\[(?:[^\]"\\=]|\\[\s\S])+(?:="(?:[^"\\]|\\[\s\S])*")?\])*)$/.exec(sel);
  if (!m) throw new Error("stand-in DOM: selector not supported: " + sel);
  const attrs = [], re = /\[((?:[^\]"\\=]|\\[\s\S])+)(?:="((?:[^"\\]|\\[\s\S])*)")?\]/g; let x;
  while ((x = re.exec(m[2]))) attrs.push([unesc(x[1]), x[2] == null ? null : unesc(x[2])]);
  return { tag: m[1] || null, attrs };
}
const match = (e, m) => (!m.tag || e.tagName.toLowerCase() === m.tag) && m.attrs.every(([n, v]) => e.hasAttribute(n) && (v === null || e.getAttribute(n) === v));
let doc, focusCalls = [], allCalls = [];
class El {
  constructor(tag, attrs, kids) {
    this.tagName = tag.toUpperCase(); this.attributes = []; this.children = []; this.parentElement = null; this.text = "";
    Object.keys(attrs || {}).forEach((k) => this.setAttribute(k, attrs[k]));
    (kids || []).filter((c) => c != null && c !== false).forEach((c) => { if (typeof c === "string") this.text += c; else this.append(c); });
  }
  get id() { return this.getAttribute("id") || ""; }
  get open() { return this.hasAttribute("open"); }   /* details.open reflects the attribute, as in the browser */
  set open(v) { if (v) this.setAttribute("open", ""); else this.removeAttribute("open"); }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(""); }
  getAttribute(n) { const a = this.attributes.find((x) => x.name === n); return a ? a.value : null; }
  hasAttribute(n) { return this.attributes.some((x) => x.name === n); }
  setAttribute(n, v) { const a = this.attributes.find((x) => x.name === n); if (a) a.value = String(v); else this.attributes.push({ name: n, value: String(v) }); }
  removeAttribute(n) { this.attributes = this.attributes.filter((x) => x.name !== n); }
  append(c) { c.parentElement = this; this.children.push(c); return c; }
  /* el.innerHTML = ... and el.outerHTML = ..., as the widgets write them: the old nodes leave, and focus on one falls to BODY */
  setKids(kids) { this.children.forEach((c) => { c.parentElement = null; }); this.children = []; [].concat(kids).filter(Boolean).forEach((c) => this.append(c)); dropped(); }
  swapFor(n) { const p = this.parentElement; p.children[p.children.indexOf(this)] = n; n.parentElement = p; this.parentElement = null; dropped(); return n; }
  remove() { const p = this.parentElement; if (p) { p.children.splice(p.children.indexOf(this), 1); this.parentElement = null; } dropped(); }
  contains(o) { for (let p = o; p; p = p.parentElement) if (p === this) return true; return false; }
  get isConnected() { return doc.documentElement.contains(this); }
  all() { const out = [], walk = (e) => e.children.forEach((c) => { out.push(c); walk(c); }); walk(this); return out; }
  querySelectorAll(s) { const m = parse(s); return this.all().filter((e) => match(e, m)); }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  matches(s) { return match(this, parse(s)); }
  closest(s) { const m = parse(s); for (let p = this; p; p = p.parentElement) if (match(p, m)) return p; return null; }
  focus(o) { focusCalls.push(o); if (focusable(this)) doc.activeElement = this; }
}
const dropped = () => { if (!doc.documentElement.contains(doc.activeElement)) doc.activeElement = doc.body; };
const hiddenUp = (e) => { for (let p = e; p; p = p.parentElement) if (p.hasAttribute("hidden")) return true; return false; };
/* the inside of a closed details is not rendered: no tab stop there but the details' own summary */
const shutUp = (e) => { for (let c = e, p = e.parentElement; p; c = p, p = p.parentElement) if (p.tagName === "DETAILS" && !p.hasAttribute("open") && c.tagName !== "SUMMARY") return true; return false; };
const focusable = (e) => e.isConnected && !hiddenUp(e) && !shutUp(e) && !e.hasAttribute("disabled") &&
  (e.hasAttribute("tabindex") || /^(BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(e.tagName) || (e.tagName === "A" && e.hasAttribute("href")));
const h = (tag, attrs, ...kids) => new El(tag, attrs, kids);
/* the test puts focus itself without the record of the helpers' focus calls (those are the ones checked for preventScroll) */
const put = (el) => { if (!focusable(el)) throw new Error("the test focused what cannot take focus: " + el.tagName); doc.activeElement = el; };

/* the helpers as written, in a context whose document is the stand-in; a console.error is a failure, never a pass */
const ctx = { CSS: { escape: cssEscape }, Array, Math, Object, String, console: { error: (...a) => { throw new Error("console.error: " + a.join(" ")); } },
  S2: { $: (s) => (s === "#page" ? doc.getElementById("page") : null) } };
vm.createContext(ctx);
const helpers = slice(core, "  function focusSel(el, full) {", "  /* soft: repaint in place and keep the scroll;");
vm.runInContext(helpers, ctx, { filename: "core.js (focus helpers)" });
/* a page: the header and the footer (outside #page) and #page holding the content */
function setup(content, footKids) {
  const body = new El("body"), html = new El("html", {}, [body]);
  doc = { documentElement: html, body, activeElement: body, getElementById: (id) => html.all().find((e) => e.id === id) || null };
  ctx.document = doc; allCalls = allCalls.concat(focusCalls); focusCalls = [];
  const bar = body.append(h("header", { id: "navbar" }, h("button", { id: "menuBtn" })));
  const page = body.append(h("main", { class: "page", id: "page", tabindex: "-1" }, ...[].concat(content)));
  const foot = body.append(h("footer", { class: "site-foot" }, ...[].concat(footKids || [])));
  return { page, bar, foot };
}
const name = (e) => (e ? e.tagName + (e.id ? "#" + e.id : "") + (e.getAttribute("href") ? "[" + e.getAttribute("href") + "]" : "") + (e.getAttribute("data-act") ? "[" + e.getAttribute("data-act") + "]" : "") : String(e));
const find = (root, f) => root.all().find(f) || null;
const dets = (root) => root.all().filter((e) => e.tagName === "DETAILS");

console.log("1. Open sections (details) and focus inside them, through S2.keepFocus");
/* an About this data with a link in it, and a Show all whose rows hold a control, drawn as the pages draw them */
const about = (open, words) => h("details", Object.assign({ class: "lg-about", id: "lgAbout" }, open ? { open: "" } : {}), h("summary", {}, words || "About this data"),
  h("p", {}, "How the table is read."), h("a", { href: "#/rulebook?rule=6.2" }, "Rule 6.2"));
const more = (open, n) => h("details", Object.assign({ class: "more" }, open ? { open: "" } : {}), h("summary", {}, "Show all ", h("span", { class: "num" }, String(n)), " players"),
  h("div", { id: "moreRows" }, h("button", { type: "button", "data-act": "pick", "data-pid": "p7" }, "Pick")));
const sec = (...kids) => h("section", { class: "lg-sec", id: "lgSec" }, ...kids);
/* the widget's repaint as the pages write it, inside S2.keepFocus */
const redraw = (W, content) => ctx.S2.keepFocus(() => { find(W.page, (e) => e.id === "lgSec").swapFor(content); });

let W = setup(sec(about(false), more(true, 12)));
redraw(W, sec(about(false), more(false, 13)));
A("a Show all the reader opened is open again after the repaint, though its count moved (Show all 12, now 13)", dets(W.page)[1].open && !dets(W.page)[0].open, dets(W.page).map((d) => d.open));
W = setup(sec(about(true)));
redraw(W, sec(about(false, "About these numbers")));
A("a details with an id is found by it, whatever its summary says now", dets(W.page)[0].open, null);
const twin = (o1, o2) => sec(h("details", o1 ? { open: "" } : {}, h("summary", {}, "About this data")), h("details", o2 ? { open: "" } : {}, h("summary", {}, "About this data")));
W = setup(twin(false, true));
redraw(W, twin(false, false));
A("two of the same words: the one the reader opened, by its order, and only that one", !dets(W.page)[0].open && dets(W.page)[1].open, dets(W.page).map((d) => d.open));
const rules = (open) => h("details", open ? { open: "" } : {}, h("summary", {}, "Lobby settings"));
W = setup(sec(about(false), more(true, 3), rules(false)));
redraw(W, sec(about(true), more(false, 3), rules(false)));
A("never closed, never opened unasked: one the page draws open stays open, the reader's is opened again, one left closed stays closed",
  JSON.stringify(dets(W.page).map((d) => d.open)) === "[true,true,false]", dets(W.page).map((d) => d.open));

W = setup(sec(more(true, 12)));
put(find(W.page, (e) => e.getAttribute("data-act") === "pick"));
redraw(W, sec(more(false, 12)));
const pick = find(W.page, (e) => e.getAttribute("data-act") === "pick");
A("focus inside an open details: opened again first, then focus lands on the very control drawn again", dets(W.page)[0].open && doc.activeElement === pick, name(doc.activeElement));
W = setup(sec(more(true, 12)));
put(find(W.page, (e) => e.getAttribute("data-act") === "pick"));
let k = ctx.focusKey(W.page);
find(W.page, (e) => e.id === "lgSec").swapFor(sec(more(false, 12)));
ctx.focusLand(W.page, k);
A("...where, left closed, the control could not take focus and the landing went past it to #page (why the open state is kept)", doc.activeElement === W.page, name(doc.activeElement));
W = setup(sec(about(true)));
put(find(W.page, (e) => e.tagName === "SUMMARY"));
redraw(W, sec(about(false)));
A("focus on a summary stays on that summary, and its details is open again", doc.activeElement === find(W.page, (e) => e.tagName === "SUMMARY") && dets(W.page)[0].open, name(doc.activeElement));
W = setup(sec(about(true)), [h("details", { open: "" }, h("summary", {}, "About this data"))]);
redraw(W, sec(about(false)));
A("only the part under the keeping is read: a details elsewhere on the screen is neither a name nor a landing", dets(W.page)[0].open && dets(W.foot)[0].open, null);

console.log("2. A root outside #page: the footer's Discord door, and the sheet's return");
/* the footer as core.js draws it: the brand (S2.mark is an svg) with the door, the link columns, the small print */
const doorLink = (who) => (who === "guest" ? h("a", { class: "btn site discord", href: "#/you" }, "Join with Discord")
  : who === "out" ? h("a", { class: "btn site discord", href: "#/you?tab=settings" }, "Join the Discord") : null);
const footer = (who) => [h("div", { class: "foot-in" },
  h("div", { class: "foot-brand" }, h("svg", {}), h("p", { class: "d-2" }, "Chel Gaming Hockey League"), h("span", { "data-foot-door": "" }, doorLink(who))),
  h("div", { class: "foot-cols" }, h("div", { class: "foot-col" }, h("a", { href: "#/today" }, "Today"), h("a", { href: "#/games" }, "Games")))),
  h("div", { class: "foot-small" }, h("span", { class: "foot-legal" }, h("a", { href: "#/terms" }, "Terms"), h("a", { href: "#/privacy" }, "Privacy")))];
const doorOf = (W) => find(W.foot, (e) => e.hasAttribute("data-foot-door"));
/* S2.paintChrome's door repaint as core.js writes it: the door's markup replaced inside S2.keepFocus, rooted at the footer */
const paintDoor = (W, who) => { const d = doorOf(W); ctx.S2.keepFocus(() => { d.setKids(doorLink(who)); }, W.foot); };
const pageBtn = () => sec(h("button", { type: "button", "data-act": "save" }, "Save"));

W = setup(pageBtn(), footer("guest"));
put(doorOf(W).children[0]);
paintDoor(W, "out");
A("the door changes under focus (a guest signs in and is read outside the server): focus goes to the new door", doc.activeElement === doorOf(W).children[0] && doc.activeElement.getAttribute("href") === "#/you?tab=settings", name(doc.activeElement));
paintDoor(W, "member");
A("the door goes (the member is read back into the server): focus goes to the footer's first link, the next stop, never BODY", doc.activeElement === find(W.foot, (e) => e.getAttribute("href") === "#/today"), name(doc.activeElement));
W = setup(pageBtn(), footer("guest"));
put(find(W.page, (e) => e.getAttribute("data-act") === "save"));
const was = doc.activeElement;
paintDoor(W, "out");
A("focus on the page while the door changes is never noted and never moved", doc.activeElement === was && doorOf(W).children[0].getAttribute("href") === "#/you?tab=settings", name(doc.activeElement));
W = setup(pageBtn(), footer("guest"));
put(doorOf(W).children[0]);
const d0 = doorOf(W); ctx.S2.keepFocus(() => { d0.setKids(doorLink("out")); });
A("...and without the root (S2.keepFocus as v5.63 had it, #page only) the door's focus was never noted and fell to BODY", doc.activeElement === doc.body, name(doc.activeElement));

/* S2.sheet: the opener is noted with focusKey as the sheet opens; the page redraws it while the sheet is open (its write
   landed); the sheet leaves with focus inside it, so focus falls to BODY; done() lands by the key, after the page's onClose */
const stepper = (n) => h("div", { id: "ccStepper" }, h("ol", {}, ...[1, 2, 3].map((i) => h("li", {}, h("button", { type: "button", "data-act": "step", "data-step": String(i) }, i <= n ? "Done" : "Open")))));
const sheetOpen = (W) => { const sh = W.page.parentElement.append(h("div", { class: "sheet" }, h("button", { type: "button", "data-act": "close" }, "Close"))); put(sh.children[0]); return sh; };
W = setup(stepper(1));
put(find(W.page, (e) => e.getAttribute("data-step") === "2"));
k = ctx.focusKey(W.page);
let sh = sheetOpen(W);
find(W.page, (e) => e.id === "ccStepper").swapFor(stepper(2));
sh.remove();
const fell = doc.activeElement === doc.body;
ctx.focusLand(W.page, k);
A("a sheet whose write redrew its opener: at the close focus fell to BODY, and goes back to the same step's button drawn again",
  fell && doc.activeElement === find(W.page, (e) => e.getAttribute("data-step") === "2") && doc.activeElement.isConnected, name(doc.activeElement));
W = setup(stepper(1));
put(find(W.page, (e) => e.getAttribute("data-step") === "2"));
k = ctx.focusKey(W.page); sh = sheetOpen(W); sh.remove();
put(find(W.page, (e) => e.getAttribute("data-step") === "3"));   /* the page's onClose placed it */
ctx.focusLand(W.page, k);
A("...and focus the page's onClose placed stands", doc.activeElement === find(W.page, (e) => e.getAttribute("data-step") === "3"), name(doc.activeElement));
const given = allCalls.concat(focusCalls);
A("every focus the helpers gave, in every case above, passed preventScroll (a repaint never scrolls the reader)", given.length >= 8 && given.every((o) => o && o.preventScroll === true), given.length + " " + JSON.stringify(given.slice(0, 4)));

console.log("3. The wiring");
A("plain ES5 in the shared bundle: no let, const, arrow function or class in the helpers, and still exactly two focus calls",
  !/\b(let|const|class)\s|=>/.test(helpers) && (helpers.match(/\.focus\(/g) || []).length === 2, null);
const keep = slice(core, "  S2.keepFocus = function (draw, root) {", "  /* soft: repaint in place and keep the scroll;");
A("S2.keepFocus reads its root, else #page, and notes the open sections before the draw, opening them again before focus lands",
  /var page = root \|\| S2\.\$\("#page"\)/.test(keep) && keep.indexOf("o = openNote(page)") < keep.indexOf("    draw();\n") &&
  keep.indexOf("openLand(page, o)") > keep.indexOf("    draw();\n") && keep.indexOf("openLand(page, o)") < keep.indexOf("focusLand(page, k)"), keep.slice(0, 300));
A("...each step logged when it throws, the draw never skipped (no silent catch)", (keep.match(/\} catch \(e\) \{ console\.error\("S2\.keepFocus: /g) || []).length === 4, null);
const route = slice(core, "  S2.route = function (soft, restore, moved) {", "  /* large title collapses into the bar as it scrolls under (iOS) */");
const iOpen = route.indexOf("if (soft) { try { fo = openNote(page); } catch (e) { console.error("), iDraw = route.indexOf("    page.innerHTML = html;\n"),
  iBack = route.indexOf("    if (fo) { try { openLand(page, fo); } catch (e) { console.error("), iAfter = route.indexOf("def.after(page, r)");
A("S2.route notes the open sections on a soft route only, before page.innerHTML, and opens them again right after it, before the page's after()",
  iOpen > 0 && iDraw > iOpen && iBack === iDraw + "    page.innerHTML = html;\n".length && iAfter > iBack, [iOpen, iDraw, iBack, iAfter].join(" "));
A("the footer is .site-foot with the door in it, and S2.paintChrome repaints the door inside S2.keepFocus rooted at the footer",
  core.indexOf('<footer class="site-foot"') > 0 && core.indexOf("'<span data-foot-door>' + footDoor() + \"</span>") > 0 &&
  core.indexOf('if (door && door.innerHTML !== d) S2.keepFocus(function () { door.innerHTML = d; }, door.closest(".site-foot") || door);') > 0, null);
const sheet = slice(core, "  S2.sheet = function (opts) {", "  /* ---------- ");
const iKey = sheet.indexOf('var openPage = S2.$("#page"), openAt = location.hash, openKey = null;'), iTake = sheet.indexOf("try { openKey = focusKey(openPage); } catch (e) { console.error("),
  iClose = sheet.indexOf('if (opts.onClose) { try { opts.onClose(); } catch (e) { console.error("S2.sheet: the page\'s onClose failed", e); } }'),
  iLandS = sheet.indexOf("if (openKey && location.hash === openAt && openPage.isConnected) {"), iLandF = sheet.indexOf("try { focusLand(openPage, openKey); } catch (e) { console.error(");
A("S2.sheet notes its opener as it opens, and lands by that key at the close, after the page's onClose, on the same address only",
  iKey > 0 && iTake > iKey && iClose > iTake && iLandS > iClose && iLandF > iLandS, [iKey, iTake, iClose, iLandS, iLandF].join(" "));

/* every widget the sweep wrapped, file by file: the repaint inside S2.keepFocus as the page writes it */
const WRAPS = {
  "pages/control.js": ['var a = S2.$("#ccAttn", pane); if (a) S2.keepFocus(function () { a.outerHTML = attnHtml(); });', "S2.keepFocus(function () { el.outerHTML = svHtml(); bindSv(root); });",
    'var host = S2.$("#ccStepper", root); if (host) S2.keepFocus(function () { host.outerHTML = stepperHtml(); bindStepper(root); });',
    'var h = S2.$("#ccAwards", root); if (h) S2.keepFocus(function () { h.outerHTML = awardsHtml(); bindAwards(root); });'],
  "pages/desk.js": ["function repaintCases(kb, info) { S2.keepFocus(function () { drawCases(kb, info); }); }",
    'S2.keepFocus(function () { parts.forEach(function (p) { var el = $("#" + p); if (el) el.outerHTML = APART[p](a); }); });',
    'function repaintTrades() { var h = $("#dkTrades"); if (h) S2.keepFocus(function () { var keep = R; R = ""; h.outerHTML = tradesHtml(); R = keep; }); }',
    'var dc = $("#dkDiscCard"); if (dc) S2.keepFocus(function () { var keep = R; R = ""; dc.outerHTML = discCard(); R = keep; });'],
  "pages/today.js": ["if (b) S2.keepFocus(function () { b.outerHTML = s2Cta(); });", "S2.keepFocus(function () { h.outerHTML = leadersSection(); });",
    "var paint = function () { S2.keepFocus(function () { S2.$$('[data-lu-g=\"' + g.id + '\"]').forEach(function (el) {", "if (gc) S2.keepFocus(function () { gc.outerHTML = gameMissing(id); });",
    "S2.keepFocus(function () { sec.outerHTML = lineupsSection(g, lockOf(g), true); });"],
  "pages/profile.js": ["var sl = old.scrollLeft; S2.keepFocus(function () { old.outerHTML = html; });"],
  "pages/pickups.js": ["S2.keepFocus(function () { el.outerHTML = PARTS[id](); });"],
  "pages/gamedesk.js": ['S2.keepFocus(function () { gw.innerHTML = gameList("imports"); }); EA.paintStatus(gw);', "    S2.keepFocus(function () {\n      parts.forEach(function (p) {\n        var el = $(\"#\" + p); if (!el || !GPART[p]) return;"],
  "pages/tradebuild.js": ["init(S2.parse()); S2.keepFocus(function () { host.outerHTML = pageHtml(); });", "S2.keepFocus(function () { w.outerHTML = waiting(); }); wireWait(S2.$(\"#page\"));"],
  "pages/league.js": ['var paint = function () { var h = S2.$("#lgBallot", sec); if (h) S2.keepFocus(function () { h.outerHTML = ballotList(); }); };'],
  "pages/office.js": ["S2.keepFocus(function () { h.innerHTML = newsBody(r); });", "S2.keepFocus(function () { host.outerHTML = '<div id=\"ofNews\">' + newsBody(r) + \"</div>\"; });"],
  "pages/draft.js": ["if (box) S2.keepFocus(function () { box.outerHTML = drPkLinks(DR_PK_OPEN.pid); }, DR_PK_OPEN.el);"],
  "pages/camp.js": ['S2.keepFocus(function () { ask.outerHTML = asksCard(ask.getAttribute("data-game-id")); }); S2.poolAsks.bind(document);']
};
Object.keys(WRAPS).forEach((f) => {
  const src = R("src/s2/js/" + f), miss = WRAPS[f].filter((s) => src.split(s).length !== 2);
  A(f + ": each repaint the sweep wrapped runs inside S2.keepFocus (" + WRAPS[f].length + ")", !miss.length, miss.map((s) => s.slice(0, 90)));
  A(f + ": and every wrap carries a v5.65 comment", (src.match(/v5\.65/g) || []).length >= WRAPS[f].length, (src.match(/v5\.65/g) || []).length);
});
const today = R("src/s2/js/pages/today.js");
A("Today's ids for the keeping: the hero's next step is tdCta in each of its three forms, and the lineups section is tdLu",
  (slice(today, "  function s2Cta() {", "  /* a sign-up the database confirmed anywhere").match(/ id="tdCta" data-cta>/g) || []).length === 3 && today.indexOf('class="td-sec td-lineups reveal" id="tdLu" data-lu-g="') > 0, null);
A("Today's Try again on the leaders gives the answer back to a reader whose focus was on it: the new Try again, else the section",
  /var back = again && host\.contains\(document\.activeElement\);/.test(today) && /if \(back && document\.activeElement === document\.body\) \{\n\s+var b = S2\.\$\('\[data-tdtitles="retry"\]', n\); if \(!b\) \{ b = n; n\.setAttribute\("tabindex", "-1"\); \}\n\s+b\.focus\(\{ preventScroll: true \}\);/.test(today), null);
/* the two that need nothing, and why: if either changes, so does the answer */
const lobby = R("src/s2/js/lobby.js"), lbDraw = slice(lobby, "  function section(g) {", "  S2.lobby = {");
A("the Game Center's lobby section has no control a reader can focus (no link, button, field, summary or tabindex), so its repaint needs no keeping",
  !/<(a|button|select|input|textarea|summary|details)[\s>]/.test(lbDraw) && !/tabindex|focus:|href:|aside:/.test(lbDraw), null);
const desk = R("src/s2/js/pages/desk.js");
A("the Staff Desk's Camp list still lands focus its own way (campLand), so the sweep left it", /if \(had\) campLand\(pid, at, onBtn\);/.test(slice(desk, "  function campRepaint() {", "  function campLand(pid, at, onBtn) {")), null);

console.log("4. The changelog");
const CG = {}; new Function("CG", R("src/live/part3_content.js"))(CG);
const e = CG.CONTENT.rulebook.changelog.find((c) => c.version === "5.65");
A("the changelog has a 5.65 entry, dated 2026-12-16", !!e && e.dateIso === "2026-12-16", e && e.dateIso);
const words = e ? e.summary + " " + e.items.join(" ") : "";
A("it tells members the keyboard keeps its place when part of a page updates, and opened sections stay open",
  /keyboard/i.test(words) && /place/i.test(words) && /stay open/i.test(words) && /footer/i.test(words) && /sheet|window/i.test(words), words.slice(0, 300));
A("in the house style: no dashes, no code names", !DASHES.test(words) && !/S2\.|keepFocus|focusKey|focusLand|innerHTML|outerHTML|details|#page/.test(words), words.slice(0, 300));
A("no em or en dash in the new core code or this test", !DASHES.test(helpers) && !DASHES.test(keep) && !DASHES.test(fs.readFileSync(__filename, "utf8")), null);

console.log(pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
