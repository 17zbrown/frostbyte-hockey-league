/* v5.71 (2026-12-17): the rest of the Season 2 site's in-place repaints. v5.65 swept the writes its search matched (an
   outerHTML, or an innerHTML of a paint, render or draw) and left about 115 others unread, with one known drop besides: the
   announcement strip that goes while it holds focus. Each of the rest was read for whether keyboard focus can be inside the
   part it replaces when it runs (a press inside it, or a read or a live update landing under the reader). Those that can
   now repaint inside S2.keepFocus, or land focus themselves; the hand-over note lists every write and why. The standing rule
   (commissioner, 2026-08-10): "Add a seamless feel to the editor so you dont lose your spot on the page. This goes for
   everywhere across the website."
   1. The strip: S2.paintChrome as written (sliced from js/core.js). Gone under focus, focus goes to the header's brand link,
      the next stop; changed under focus, to the new strip; focus elsewhere is never moved.
   2. The page drawn again for a changed viewer: js/live.js drawViewer and repaint as written. #app is rebuilt, header and
      page, and focus lands on the same control drawn again, also when the page's own draw throws.
   3. The widgets, through js/core.js's S2.keepFocus as written: the flow sheet's Try again, the bid room's keyed fill and
      swap and the chart kit's redraw (both run as written), a Control Center chart, the Staff Desk's conversation, and the
      training camp hero's countdown tick (run as written).
   4. The busy writes v5.66's hold (js/core.js busyRoot, busyLook and focusLand, run as written) now lands where the
      reader was: a seat's Remove in the Control Center's club editor (on its row, never the next seat's Remove), the ban
      screen's Send the appeal and Try again (the hold keeps a wait on the screen, and the note and the grounds have their
      places), and the lineup sheet's foot drawn again busy (lineups.js busy, run as written, inside S2.keepFocus).
   5. Pins the wiring file by file, why the writes left alone need nothing, and the changelog entry, found by its version.
      The browser suites in tools/ui drive the real pages (each file touched here has a v5.71 check there). */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more == null ? "" : "  (" + (typeof more === "string" ? more : JSON.stringify(more)) + ")")); } };
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const slice = (src, from, to) => { const i = src.indexOf(from), j = src.indexOf(to, i + 1); if (i < 0 || j < 0 || src.indexOf(from, i + 1) >= 0) throw new Error("slice anchors not found once: " + from + " / " + to); return src.slice(i, j); };
const core = R("src/s2/js/core.js"), live = R("src/s2/js/live.js");

/* ---------- a stand-in DOM, as in tools/focus-keep-sweep-v565.test.cjs, with three more of the browser's selectors (an
   #id, a .class and a descendant chain: S2.paintChrome asks for "#navbar .brand") and innerHTML as the pages write it: a
   string this test registered (mk) becomes its nodes, and reads back as it was written, as round-trip markup does ---------- */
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
function parseOne(sel) {
  const m = /^([a-z][a-z0-9]*)?((?:#[A-Za-z][\w-]*|\.[A-Za-z][\w-]*|\[(?:[^\]"\\=]|\\[\s\S])+(?:="(?:[^"\\]|\\[\s\S])*")?\])*)$/.exec(sel);
  if (!sel || !m) throw new Error("stand-in DOM: selector not supported: " + sel);
  const o = { tag: m[1] || null, ids: [], cls: [], attrs: [] }, re = /#([A-Za-z][\w-]*)|\.([A-Za-z][\w-]*)|\[((?:[^\]"\\=]|\\[\s\S])+)(?:="((?:[^"\\]|\\[\s\S])*)")?\]/g; let x;
  while ((x = re.exec(m[2]))) { if (x[1]) o.ids.push(x[1]); else if (x[2]) o.cls.push(x[2]); else o.attrs.push([unesc(x[3]), x[4] == null ? null : unesc(x[4])]); }
  return o;
}
/* a descendant chain, split on the spaces outside brackets and quotes */
function parse(sel) {
  const parts = []; let cur = "", q = false, b = 0;
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (c === "\\") { cur += c + sel[++i]; continue; }
    if (c === '"') q = !q;
    if (!q && c === "[") b++; if (!q && c === "]") b--;
    if (!q && !b && /\s/.test(c)) { if (cur) parts.push(cur); cur = ""; continue; }
    cur += c;
  }
  if (cur) parts.push(cur);
  return parts.map(parseOne);
}
const one = (e, m) => (!m.tag || e.tagName.toLowerCase() === m.tag) && m.ids.every((i) => e.id === i) &&
  m.cls.every((c) => (" " + (e.getAttribute("class") || "") + " ").indexOf(" " + c + " ") >= 0) && m.attrs.every(([n, v]) => e.hasAttribute(n) && (v === null || e.getAttribute(n) === v));
const match = (e, ch) => { if (!one(e, ch[ch.length - 1])) return false; let i = ch.length - 2; for (let p = e.parentElement; p && i >= 0; p = p.parentElement) if (one(p, ch[i])) i--; return i < 0; };
let doc, focusCalls = [];
const MARKUP = {}, mk = (html, build) => { MARKUP[html] = build; return html; };
class El {
  constructor(tag, attrs, kids) {
    this.tagName = tag.toUpperCase(); this.attributes = []; this.children = []; this.parentElement = null; this.text = ""; this.html = null;
    Object.keys(attrs || {}).forEach((k) => this.setAttribute(k, attrs[k]));
    (kids || []).filter((c) => c != null && c !== false).forEach((c) => { if (typeof c === "string") this.text += c; else this.append(c); });
  }
  get id() { return this.getAttribute("id") || ""; }
  get open() { return this.hasAttribute("open"); }
  set open(v) { if (v) this.setAttribute("open", ""); else this.removeAttribute("open"); }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(""); }
  get parentNode() { return this.parentElement; }
  get firstElementChild() { return this.children[0] || null; }
  get content() { return this; }   /* a template's content, for the chart kit's redraw */
  get innerHTML() { return this.html == null ? "" : this.html; }
  set innerHTML(s) {
    s = String(s); const f = MARKUP[s];
    if (s !== "" && !f) throw new Error("stand-in DOM: no markup registered for " + s.slice(0, 80));
    this.setKids(s === "" ? [] : f()); this.html = s;
  }
  getAttribute(n) { const a = this.attributes.find((x) => x.name === n); return a ? a.value : null; }
  hasAttribute(n) { return this.attributes.some((x) => x.name === n); }
  setAttribute(n, v) { const a = this.attributes.find((x) => x.name === n); if (a) a.value = String(v); else this.attributes.push({ name: n, value: String(v) }); }
  removeAttribute(n) { this.attributes = this.attributes.filter((x) => x.name !== n); }
  append(c) { if (c.parentElement) c.parentElement.children.splice(c.parentElement.children.indexOf(c), 1); c.parentElement = this; this.children.push(c); return c; }
  /* el.innerHTML = ... and el.outerHTML = ..., as the widgets write them: the old nodes leave, and focus on one falls to BODY */
  setKids(kids) { this.children.forEach((c) => { c.parentElement = null; }); this.children = []; this.html = null; [].concat(kids).filter(Boolean).forEach((c) => this.append(c)); dropped(); }
  swapFor(n) {
    if (n.parentElement) n.parentElement.children.splice(n.parentElement.children.indexOf(n), 1);
    const p = this.parentElement; p.children[p.children.indexOf(this)] = n; n.parentElement = p; this.parentElement = null; dropped(); return n;
  }
  replaceWith(n) { if (this.parentElement) this.swapFor(n); }
  replaceChild(n, o) { o.swapFor(n); return o; }
  remove() { const p = this.parentElement; if (p) { p.children.splice(p.children.indexOf(this), 1); this.parentElement = null; } dropped(); }
  contains(o) { for (let p = o; p; p = p.parentElement) if (p === this) return true; return false; }
  get isConnected() { return doc.documentElement.contains(this); }
  all() { const out = [], walk = (e) => e.children.forEach((c) => { out.push(c); walk(c); }); walk(this); return out; }
  querySelectorAll(s) { const ch = parse(s); return this.all().filter((e) => match(e, ch)); }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  matches(s) { return s === ":disabled" ? this.hasAttribute("disabled") : match(this, parse(s)); }   /* the busy hold (v5.66) asks for :disabled */
  closest(s) { const ch = parse(s); for (let p = this; p; p = p.parentElement) if (match(p, ch)) return p; return null; }
  focus(o) { focusCalls.push(o); if (focusable(this)) doc.activeElement = this; }
}
const dropped = () => { if (!doc.documentElement.contains(doc.activeElement)) doc.activeElement = doc.body; };
const hiddenUp = (e) => { for (let p = e; p; p = p.parentElement) if (p.hasAttribute("hidden")) return true; return false; };
const shutUp = (e) => { for (let c = e, p = e.parentElement; p; c = p, p = p.parentElement) if (p.tagName === "DETAILS" && !p.hasAttribute("open") && c.tagName !== "SUMMARY") return true; return false; };
const focusable = (e) => e.isConnected && !hiddenUp(e) && !shutUp(e) && !e.hasAttribute("disabled") &&
  (e.hasAttribute("tabindex") || /^(BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(e.tagName) || (e.tagName === "A" && e.hasAttribute("href")));
const h = (tag, attrs, ...kids) => new El(tag, attrs, kids);
const put = (el) => { if (!focusable(el)) throw new Error("the test focused what cannot take focus: " + el.tagName); doc.activeElement = el; };
const name = (e) => (e ? e.tagName + (e.id ? "#" + e.id : "") + (e.getAttribute("href") ? "[" + e.getAttribute("href") + "]" : "") + (e.getAttribute("data-act") ? "[" + e.getAttribute("data-act") + "]" : "") : String(e));
const find = (r, f) => r.all().find(f) || null;
const by = (attr, v) => (e) => e.getAttribute(attr) === v;
const strays = (r) => r.all().filter((e) => e.getAttribute("tabindex") === "-1" && !e.hasAttribute("data-drawn-ti")).map(name);

/* js/core.js's focus helpers and S2.keepFocus as written, in a context whose document is the stand-in. A report the
   helpers make (console.error) is collected and checked: none is expected but where a case says so */
const helpers = slice(core, "  function focusSel(el, full) {", "  /* soft: repaint in place and keep the scroll;");
function mkCtx(extra, src) {   /* src: the helpers as another version wrote them, to show what this one changed */
  const c = Object.assign({ CSS: { escape: cssEscape }, Array, Math, Object, String, JSON, errors: [], S2: { $: (s, r) => (r || doc.documentElement).querySelector(s) } }, extra || {});
  c.console = { error: (...a) => { c.errors.push(a.map((x) => (x && x.message) || String(x)).join(" ")); } };
  vm.createContext(c);
  vm.runInContext(src || helpers, c, { filename: "core.js (focus helpers, S2.keepFocus)" });
  return c;
}
/* the shell as S2.shell draws it, in order: the skip link, the strip's host, the header (the brand link first), #page and
   the footer. A page's own markup goes in #page */
function shellKids(content) {
  return [h("button", { type: "button", class: "skip-link", id: "skipLink" }, "Skip to content"), h("div", { id: "stripHost" }),
    h("header", { class: "navbar", id: "navbar" }, h("div", { class: "nav-in" }, h("a", { class: "brand", href: "#/today", "aria-label": "CGHL home" }, "CGHL"),
      h("nav", { class: "nav-links" }, h("a", { href: "#/games" }, "Games"), h("a", { href: "#/standings" }, "Standings")))),
    h("main", { class: "page", id: "page", tabindex: "-1", "data-drawn-ti": "" }, ...[].concat(content || [])), h("footer", { class: "site-foot" }, h("a", { href: "#/today" }, "Today"))];
}
function setup(ctx, content) {
  const body = new El("body"), html = new El("html", {}, [body]);
  doc = { documentElement: html, body, activeElement: body, getElementById: (id) => html.all().find((e) => e.id === id) || null, createElement: (t) => new El(t) };
  ctx.document = doc;
  const app = body.append(h("div", { id: "app" }, ...shellKids(content)));
  return { app, page: doc.getElementById("page"), strip: doc.getElementById("stripHost"), brand: () => find(doc.getElementById("navbar"), (e) => e.getAttribute("class") === "brand") };
}
const pageBtn = () => h("section", { class: "lg-sec", id: "lgSec" }, h("button", { type: "button", "data-act": "save" }, "Save"));

console.log("1. The announcement strip (S2.paintChrome as written)");
const chrome = slice(core, "  S2.paintChrome = function () {", '  document.addEventListener("s2:filed"');
const STRIP = { html: "" };
const SIGNUP = mk('<a class="topstrip" href="#/register"><span class="ts-k">Season 3</span> Sign-ups close Jan 30. <b>Sign up</b></a>', () => [h("a", { class: "topstrip", href: "#/register" }, "Season 3 Sign-ups close Jan 30. Sign up")]);
const SIGNED = mk('<a class="topstrip" href="#/you?tab=season"><span class="ts-k">Season 3</span> You are signed up <b>Your sign-up</b></a>', () => [h("a", { class: "topstrip", href: "#/you?tab=season" }, "Season 3 You are signed up Your sign-up")]);
const mkChrome = (src) => { const c = mkCtx({ call: (f) => f(), footDoor: () => "" }); c.S2.stripHtml = () => STRIP.html; vm.runInContext(src, c, { filename: "core.js (S2.paintChrome)" }); return c; };
const sc = mkChrome(chrome);
let W = setup(sc, pageBtn());
W.strip.innerHTML = SIGNUP; put(W.strip.children[0]);
STRIP.html = ""; focusCalls = []; sc.S2.paintChrome();
A("the strip goes while it holds focus: focus goes to the header's brand link, the next stop, never BODY", doc.activeElement === W.brand() && !W.strip.children.length, name(doc.activeElement));
A("...given with preventScroll (the page under the reader never jumps)", focusCalls.length === 1 && !!focusCalls[0] && focusCalls[0].preventScroll === true, JSON.stringify(focusCalls));
W = setup(sc, pageBtn());
W.strip.innerHTML = SIGNUP; put(W.strip.children[0]);
STRIP.html = SIGNED; sc.S2.paintChrome();
A("the strip changes while it holds focus (the reader's own sign-up filed): focus goes to the new strip", doc.activeElement === W.strip.children[0] && doc.activeElement.getAttribute("href") === "#/you?tab=season", name(doc.activeElement));
W = setup(sc, pageBtn());
W.strip.innerHTML = SIGNUP; const save = find(W.page, by("data-act", "save")); put(save);
STRIP.html = ""; sc.S2.paintChrome();
A("focus on the page while the strip goes is never noted and never moved", doc.activeElement === save && !W.strip.children.length, name(doc.activeElement));
W = setup(sc, pageBtn());
W.strip.innerHTML = SIGNUP; const s0 = W.strip.children[0]; put(s0);
STRIP.html = SIGNUP; sc.S2.paintChrome();
A("a strip that did not change is not drawn again: the very link keeps focus", doc.activeElement === s0 && s0.isConnected, name(doc.activeElement));
const FALLBACK = ' || S2.$("#navbar .brand")';
A("(the landing the next check takes out is in S2.paintChrome once)", chrome.split(FALLBACK).length === 2, null);
const before = mkChrome(chrome.replace(FALLBACK, ""));
W = setup(before, pageBtn());
W.strip.innerHTML = SIGNUP; put(W.strip.children[0]);
STRIP.html = ""; before.S2.paintChrome();
A("...without it (the strip as v5.65 left it) focus fell to BODY, and the next Tab began at the top of the document", doc.activeElement === doc.body, name(doc.activeElement));
A("nothing reported along the way", sc.errors.length === 0 && before.errors.length === 0, sc.errors.concat(before.errors));

console.log("2. The page drawn again for a changed viewer (js/live.js drawViewer and repaint, as written)");
const lv = slice(live, "  function drawViewer() {", "  /* Supabase fires auth events in BURSTS");
const KEY = { v: "member|ME|SEA||" };
const pageKids = () => [h("section", { class: "lg-sec", id: "stSec" }, h("h2", {}, "Standings"), h("a", { href: "#/standings?view=league" }, "League table"), h("button", { type: "button", "data-act": "pin" }, "Pin"))];
const lc = mkCtx({ viewerKey: () => KEY.v, banScreen: () => {} });
let shells = 0;
Object.assign(lc.S2, { roleGuessed: false, applyRole: () => {}, session: { profileId: "ME" }, layer: { closeFor: () => {} } });
lc.S2.shell = () => { shells++; doc.getElementById("app").setKids(shellKids()); };
/* S2.route(true) as the router keeps focus on a soft route (v5.63): noted inside #page before the page's markup goes and
   landed after it. Here #page is the new, empty one S2.shell drew, and focus fell with the old one before the route ran */
const route = (soft) => { const page = doc.getElementById("page"), k = soft ? lc.focusKey(page) : null; page.setKids(pageKids()); if (k) lc.focusLand(page, k); };
lc.S2.route = route;
vm.runInContext("var painted = null, routeOwed = false, drawnFor = null;\n" + lv, lc, { filename: "live.js (drawViewer, repaint)" });
W = setup(lc, pageKids());
lc.repaint();   /* the first draw for this viewer */
const pageLink = () => find(doc.getElementById("page"), by("href", "#/standings?view=league"));
let was = pageLink(); put(was);
KEY.v = "member|ME|BOS||"; lc.repaint();   /* a trade moved the reader to another club */
A("the viewer changed under the reader (a trade moved them): #app is rebuilt and focus lands on the same link drawn again in the new page",
  shells === 2 && doc.activeElement === pageLink() && !was.isConnected, name(doc.activeElement));
was = W.brand(); put(was);
KEY.v = "member|ME|BOS|GM|"; lc.repaint();   /* the commissioner seated them */
A("...and focus in the header (its brand link) lands on the header drawn again", shells === 3 && doc.activeElement === W.brand() && !was.isConnected, name(doc.activeElement));
was = pageLink(); put(was);
lc.repaint();
A("a repaint with nothing new draws nothing and moves nothing (focus stays on the very link, no stray tabindex)", shells === 3 && doc.activeElement === was && !strays(doc.documentElement).length, strays(doc.documentElement));
was = pageLink(); put(was);
KEY.v = "member|ME|BOS|GM|awards"; lc.drawViewer();
A("...where the draw alone (drawViewer, as v5.65 had the repaint) left focus on BODY: the router's own keeping looked inside the new #page after focus had fallen",
  shells === 4 && doc.activeElement === doc.body, name(doc.activeElement));
lc.S2.route = () => { throw new Error("the page threw"); };
was = W.brand(); put(was);
KEY.v = "member|ME|BOS|GM|awards,discipline"; lc.repaint();
A("a page that throws in its own draw is reported once (drawViewer's catch), and focus is still put back on the header drawn again",
  shells === 5 && lc.errors.length === 1 && /^live\.js: the repaint after sign-in failed/.test(lc.errors[0]) && doc.activeElement === W.brand() && !was.isConnected, { errors: lc.errors, at: name(doc.activeElement) });
lc.S2.route = route;

console.log("3. The widgets, through S2.keepFocus");
const wc = mkCtx();
/* the flow sheet (js/flows.js paint with noFocus): a failed read says so with Try again; the press reads again, and the
   paints of the read and of its answer give no focus of their own. The sheet is outside #page, so the root is its el */
const sheetEl = () => h("div", { class: "sheet", role: "dialog" }, h("div", { class: "grabber" }),
  h("header", { class: "sheet-h" }, h("h2", {}, "Season sign-up"), h("button", { class: "icon-btn", "data-close": "", "aria-label": "Close" }, "Close")),
  h("div", { class: "sheet-b" }, h("div", { class: "fl" })));
const failedRead = () => [h("p", { class: "fl-err", role: "alert" }, "Your sign-up on file could not be read."), h("div", { class: "fl-actions" },
  h("button", { type: "button", class: "btn", "data-retry": "", "data-autofocus": "" }, "Try again"), h("button", { type: "button", class: "btn secondary", "data-cancel": "" }, "Close"))];
const reading = () => [h("p", { class: "fl-note", role: "status" }, "Reading what you have on file")];
const firstStep = () => [h("form", { class: "fl-form" }, h("label", {}, "EA ID"), h("input", { name: "ea" }), h("div", { class: "fl-actions" }, h("button", { type: "submit", class: "btn" }, "Continue")))];
W = setup(wc, pageBtn());
const sh = doc.body.append(sheetEl()), fl = find(sh, by("class", "fl")), sheetClose = find(sh, (e) => e.hasAttribute("data-close"));
const flPaint = (kids, noFocus) => { if (noFocus) wc.S2.keepFocus(() => { fl.setKids(kids); }, sh); else fl.setKids(kids); };
fl.setKids(failedRead()); put(find(fl, (e) => e.hasAttribute("data-retry")));
flPaint(reading(), true);
A("the flow sheet's Try again goes with the paint that reads again: focus lands on the sheet's Close, where its first paint puts it, never BODY behind the sheet",
  doc.activeElement === sheetClose, name(doc.activeElement));
flPaint(firstStep(), true);
A("...and the answer's paint leaves it there (a first step gives no focus of its own, so a phone keyboard never opens)", doc.activeElement === sheetClose, name(doc.activeElement));
fl.setKids(failedRead()); put(find(fl, (e) => e.hasAttribute("data-retry")));
wc.S2.keepFocus(() => { fl.setKids(reading()); });
A("...where kept inside #page only (no root), the sheet's focus was never noted and fell to BODY", doc.activeElement === doc.body, name(doc.activeElement));

/* the bid room's keyed fill and swap (js/pages/bidding.js), run as written */
const bid = R("src/s2/js/pages/bidding.js");
vm.runInContext(slice(bid, "  /* v5.71: the data-key landing runs inside S2.keepFocus", "  /* the motion a lot earns when it changes"), wc, { filename: "bidding.js (swap, fill)" });
const bidBtn = (k) => h("button", { type: "button", class: "btn sm", "data-key": "bid-" + k, "data-act": "bid" }, "Bid");
const RAIL = (ks) => mk('<div class="bd-rail-in">' + ks.map((k) => '<button type="button" class="btn sm" data-key="bid-' + k + '" data-act="bid">Bid</button>').join("") + "</div>", () => ks.map(bidBtn));
W = setup(wc, [h("div", { id: "bdRail" }, ...[1, 2, 3].map(bidBtn))]);
const rail = doc.getElementById("bdRail");
put(find(rail, by("data-key", "bid-2")));
wc.fill(rail, RAIL([1, 2, 3]));
A("the bid room's fill: a keyed control lands on its key drawn again, by the page's own landing", doc.activeElement === find(rail, by("data-key", "bid-2")), name(doc.activeElement));
put(find(rail, by("data-key", "bid-2")));
wc.fill(rail, RAIL([1, 3]));
A("...and one whose key is gone (the lot sold) lands on its nearest equal, the next Bid, never BODY", doc.activeElement === find(rail, by("data-key", "bid-3")), name(doc.activeElement));
const NOW = mk('<div id="bdNow" class="bd-now"><a href="#/bidding?lot=7">Lot 7</a><p>Open until 10:00 PM ET</p></div>', () => [h("div", { id: "bdNow", class: "bd-now" }, h("a", { href: "#/bidding?lot=7" }, "Lot 7"), h("p", {}, "Open until 10:00 PM ET"))]);
W = setup(wc, [h("div", { id: "bdWrap" }, h("div", { id: "bdNow", class: "bd-now" }, h("a", { href: "#/bidding?lot=7" }, "Lot 7"), h("p", {}, "Open until 9:59 PM ET")))]);
was = find(W.page, by("href", "#/bidding?lot=7")); put(was);
const nu = wc.swap(doc.getElementById("bdNow"), NOW);
A("the bid room's swap: a control with no key, in a part that takes no focus itself, lands on the same control drawn again (its own n.focus() could not take it)",
  !!nu && nu.isConnected && doc.activeElement === find(nu, by("href", "#/bidding?lot=7")) && !was.isConnected && !strays(doc.documentElement).length, name(doc.activeElement));

/* the chart kit's redraw at a new width (js/charts.js redrawAt), run as written: every draw is a new svg with a new id */
const charts = R("src/s2/js/charts.js");
vm.runInContext(slice(charts, "  function redrawAt(svg, w) {", "  var pending = [], ptimer = 0;"), wc, { filename: "charts.js (redrawAt)" });
wc.sizes = { unobserve: () => {} }; wc.bind = () => {};
const dots = (ids) => ids.map((p) => h("a", { href: "#/player/" + p, "aria-label": p }, h("circle", { class: "c-dot" })));
const scatter = (k) => h("svg", { id: "c" + k, "data-chart": "c" + k, role: "img", tabindex: "0" }, ...dots(["p1", "p2", "p3"]));
const REDRAWN = mk('<svg data-chart="c9" id="c9">(redrawn at 700)</svg>', () => [scatter(9)]);
W = setup(wc, [h("figure", { class: "chart", id: "chFig" }, scatter(1))]);
let svg = find(W.page, by("data-chart", "c1")); svg._redraw = () => REDRAWN;
put(find(svg, by("href", "#/player/p2")));
wc.redrawAt(svg, 700);
A("a chart drawn again at a new width: a point (a player's link inside the svg) that held focus lands on the same point drawn again",
  doc.activeElement === find(W.page, by("href", "#/player/p2")) && !svg.isConnected && !!find(W.page, by("data-chart", "c9")) && !strays(doc.documentElement).length, name(doc.activeElement));
svg = find(W.page, by("data-chart", "c9")); svg._redraw = () => REDRAWN; put(svg);
wc.redrawAt(svg, 640);
A("...and the chart itself, a tab stop of its own, is the new chart, with no tabindex left on its box (the keeping only runs for focus inside it)",
  doc.activeElement === find(W.page, by("data-chart", "c9")) && doc.activeElement !== svg && !doc.getElementById("chFig").hasAttribute("tabindex"), name(doc.activeElement));

/* a Control Center chart (js/pages/control.js draw on a resize): its svg is the tab stop, with no id or data of its own */
const ccFig = () => h("figure", { class: "cc-fig" }, h("svg", { class: "cc-svg", role: "img", tabindex: "0", "aria-label": "Members by week" }), h("p", { class: "cc-read" }, "12 weeks"));
W = setup(wc, [h("div", { class: "cc-chart", "data-cc-draw": "members" }, ccFig())]);
const ccHost = find(W.page, (e) => e.hasAttribute("data-cc-draw"));
was = find(ccHost, (e) => e.tagName === "SVG"); put(was);
wc.S2.keepFocus(() => { ccHost.setKids([ccFig()]); }, ccHost);
A("a Control Center chart drawn again on a resize keeps the reader on the chart: the new svg, still a tab stop of its own (tabindex 0), its host given none",
  doc.activeElement === find(ccHost, (e) => e.tagName === "SVG") && doc.activeElement !== was && doc.activeElement.getAttribute("tabindex") === "0" && !ccHost.hasAttribute("tabindex"), name(doc.activeElement));

/* the Staff Desk's conversation (js/pages/desk.js lvPaintThread), rooted at #dkLvConv */
const thread = (ids) => ids.map((m) => h("div", { class: "msg" }, h("p", {}, "Message " + m), h("button", { type: "button", "data-act": "msg-menu", "data-msg-id": m }, "More")));
W = setup(wc, [h("section", { id: "dkCaseDetail" }, h("div", { "data-lv-case": "c1" }, h("h4", {}, "Conversation"),
  h("div", { id: "dkLvConv" }, h("div", { class: "state err" }, h("p", {}, "The conversation did not load"), h("button", { type: "button", class: "btn sm secondary", "data-act": "lv-msgs" }, "Try again")))))]);
const conv = doc.getElementById("dkLvConv");
put(find(conv, by("data-act", "lv-msgs")));
wc.S2.keepFocus(() => { conv.setKids(thread(["m1", "m2"])); }, conv);
A("the Staff Desk conversation drawn once Try again's read lands: focus lands on the conversation itself, never BODY", doc.activeElement === conv, name(doc.activeElement));
put(find(conv, by("data-msg-id", "m2")));
wc.S2.keepFocus(() => { conv.setKids(thread(["m1", "m2", "m3"])); }, conv);
A("...a message's menu button the reader was on (its edit's sheet handed focus back) is the same button drawn again", doc.activeElement === find(conv, by("data-msg-id", "m2")), name(doc.activeElement));
put(find(conv, by("data-msg-id", "m2")));
wc.S2.keepFocus(() => { conv.setKids(thread(["m1", "m3"])); }, conv);
A("...and when that message was deleted from its menu, the next message's button", doc.activeElement === find(conv, by("data-msg-id", "m3")), name(doc.activeElement));

/* the training camp hero's tick (js/pages/camp.js tick, its two lines run as written), once a second */
const camp = R("src/s2/js/pages/camp.js");
vm.runInContext("function heroTick(hs) {\n" + slice(camp, "    var side = hs && heroSide();", "    if (tl) tl.innerHTML = tnLeft(K.tonight());") + "}", wc, { filename: "camp.js (tick, the hero's side)" });
const HERO = { html: "" };
wc.heroSide = () => HERO.html;
const ROOM = mk('<a class="cp-cd" href="#/bidding"><span class="d-num cp-live">Live</span><span class="cp-cd-l">Saturday bidding is open until 10:00 PM ET. Open the bid room</span></a>',
  () => [h("a", { class: "cp-cd", href: "#/bidding" }, "Live Saturday bidding is open until 10:00 PM ET. Open the bid room")]);
const COUNT = mk('<div class="cp-cd"><span class="cp-big"><span class="d-num">6</span> <span class="cp-u">days</span></span> <span class="cp-cd-l">until Saturday bidding opens, Sat, Jan 9, 9:00 PM ET</span></div>',
  () => [h("div", { class: "cp-cd" }, "6 days until Saturday bidding opens, Sat, Jan 9, 9:00 PM ET")]);
W = setup(wc, [h("div", { id: "cpRoot" }, h("div", { class: "cp-hero-side", id: "cpHeroSide" }))]);
const hs = doc.getElementById("cpHeroSide");
hs.innerHTML = ROOM; HERO.html = ROOM; was = hs.children[0]; put(was);
wc.heroTick(hs); wc.heroTick(hs); wc.heroTick(hs);
A("the camp hero's Open the bid room link, while the room is live: three ticks later it is the very link, still focused (it is drawn only when it changed)",
  doc.activeElement === was && was.isConnected, name(doc.activeElement));
hs.innerHTML = HERO.html;
A("...where drawn again every second, as the tick did before, it was gone to BODY within the second", doc.activeElement === doc.body, name(doc.activeElement));
hs.innerHTML = ROOM; put(hs.children[0]);
HERO.html = COUNT; wc.heroTick(hs);
A("...and when the room closes under the reader (the side becomes text), focus lands on the hero's side, never BODY", doc.activeElement === hs, name(doc.activeElement));
A("nothing reported along the way", wc.errors.length === 0, wc.errors);
A("every focus the helpers and the widgets gave in sections 1 to 3 passed preventScroll (a repaint never scrolls the reader)",
  focusCalls.length >= 10 && focusCalls.every((o) => o && o.preventScroll === true), focusCalls.length + " " + JSON.stringify(focusCalls.filter((o) => !o || o.preventScroll !== true).slice(0, 3)));

console.log("4. The busy writes v5.66's hold lands (js/core.js busyRoot, busyLook and focusLand, and the lineup sheet's busy, as written)");
/* v5.66 notes a focused control the moment a write disables it (busyNote, by focusKey) and lands focus when it can take
   it again, enabled where it was or drawn again (busyLook, by focusLand). Here the observer's turn is a call to busyLook,
   and Chromium's fixup (focus off a disabled control, to BODY, the frame after) is fixup(). Each widget below lost its
   place to that landing: the next seat's Remove, the ban screen's Sign out, or BODY */
let TOP = null;
const NEW_ROOT = '  function busyRoot() { var ban = document.getElementById("banScreen"), top; if (ban) return ban; top = S2.layer.top(); return top ? top.el : S2.$("#page"); }';
const OLD_ROOT = '  function busyRoot() { var top = S2.layer.top(); return top ? top.el : S2.$("#page"); }';
const bc = mkCtx(), oc = mkCtx({}, helpers.replace(NEW_ROOT, OLD_ROOT));
[bc, oc].forEach((c) => { c.S2.layer = { top: () => TOP }; });
const fixup = () => { const a = doc.activeElement; if (a !== doc.body && a.hasAttribute("disabled")) doc.activeElement = doc.body; };
const busyOn = (c, b, mark) => { b.setAttribute("disabled", ""); if (mark) b.setAttribute("aria-busy", "true"); c.busyLook(); fixup(); };

/* the Control Center's club editor (js/pages/control.js openClub, seatField), with all three seats held */
const seatField = (k, held, ids) => h("div", { class: "field", "data-cc-seat-field": k }, h("label", { for: "ccEdSeat" + k }, k),
  h("div", Object.assign({ class: "cc-seat-row" }, ids ? { id: "ccEdSeatRow" + k } : {}), h("select", { class: "input", id: "ccEdSeat" + k, "data-cc-seat": k }),
    held ? h("button", { type: "button", class: "btn danger", "data-cc-unseat": k }, "Remove") : null));
const editor = (ids) => h("div", { class: "sheet", role: "dialog" }, h("header", { class: "sheet-h" }, h("h2", {}, "Seattle"), h("button", { class: "icon-btn", "data-close": "" }, "Close")),
  h("div", { class: "sheet-b" }, h("div", { class: "field" }, h("label", { for: "ccEdCity" }, "City"), h("input", { id: "ccEdCity" })),
    seatField("Owner", true, ids), seatField("GM", true, ids), seatField("AGM", true, ids), h("p", { class: "cc-ed-err", role: "alert", hidden: "" }),
    h("div", { class: "cc-ed-acts" }, h("button", { type: "button", class: "btn", "data-cc-save": "" }, "Save"), h("button", { type: "button", class: "btn secondary", "data-cc-cancel": "" }, "Cancel"))));
const unseat = (ids, refused) => {
  W = setup(bc, pageBtn()); bc.held = null;
  const ed = doc.body.append(editor(ids)); TOP = { el: ed };
  const gm = find(ed, by("data-cc-unseat", "GM")); put(gm); gm.setAttribute("data-armed", "1");   /* the first press armed it */
  busyOn(bc, gm, true);   /* the second press: disabled and busy while set_team_manager runs, as the handler writes it */
  const waited = doc.activeElement === doc.body && !!bc.held && bc.held.el === gm;
  if (refused) { gm.removeAttribute("disabled"); gm.removeAttribute("aria-busy"); gm.setAttribute("data-armed", ""); }   /* enabled where it was, disarmed */
  else find(ed, by("data-cc-seat-field", "GM")).setKids([h("label", { for: "ccEdSeatGM" }, "GM"), seatField("GM", false, ids).children[1]]);   /* drawn again empty */
  bc.busyLook();
  return { waited, at: doc.activeElement, ed, gm };
};
let u = unseat(true);
A("a seat's Remove waits on the league (focus on BODY, the busy hold noting it), and once the seat is removed focus lands on that seat's row (#ccEdSeatRowGM, its picker now Empty)",
  u.waited && doc.activeElement === doc.getElementById("ccEdSeatRowGM"), name(u.at));
u = unseat(false);
A("...with no id on the row, as before v5.71, the hold took the button in its place among all of the editor's: the next seat's Remove", u.at === find(u.ed, by("data-cc-unseat", "AGM")), name(u.at));
u = unseat(true, true);
A("...and a removal the league refuses lands back on the same Remove, enabled where it was", u.waited && u.at === u.gm, name(u.at));

/* the ban screen (js/live.js banScreen): drawn on the body, outside #app and over everything */
const banOn = (kids) => doc.body.append(h("div", { id: "banScreen", role: "alertdialog", "aria-modal": "true" }, h("div", {}, ...kids)));
const banHead = () => h("h2", { class: "t-title2" }, "Your access has been revoked");
const grounds = (ids, ...k) => h("p", Object.assign({ class: "t-sub" }, ids ? { id: "banGrounds" } : {}), ...k);
const appealDoor = (open) => [h("div", Object.assign({ id: "banAppeal" }, open ? {} : { hidden: "" }), h("label", { for: "banAppealWhy" }, "Your grounds for the appeal"), h("textarea", { id: "banAppealWhy" }),
  h("p", { id: "banAppealErr", role: "alert" }), h("button", { type: "button", class: "btn", id: "banAppealSend" }, "Send the appeal")),
  h("button", Object.assign({ type: "button", class: "btn secondary", id: "banAppealOpen" }, open ? { hidden: "" } : {}), "Appeal the expulsion")];
const filedNote = (ids) => { const p = h("p", { class: "t-sub", id: "banAppealDone", role: "status" }, "Your appeal is filed with the league office, and a commissioner decides it (Rule 7.6)."); return ids ? h("div", { id: "banAppeal" }, p) : p; };
const signOut = () => h("button", { type: "button", class: "btn secondary", id: "banOut" }, "Sign out");
const appeal = (c, ids, refused) => {
  W = setup(c, pageBtn()); c.held = null; TOP = null;
  const scr = banOn([banHead(), grounds(ids, "Conduct (Rule 7.1)."), ...appealDoor(true), signOut()]);
  const send = doc.getElementById("banAppealSend"); put(send);
  busyOn(c, send, false);   /* Send the appeal: disabled while the appeal is filed, as written */
  const waited = doc.activeElement === doc.body && !!c.held && c.held.el === send;
  if (refused) send.removeAttribute("disabled");
  else scr.firstElementChild.setKids([banHead(), grounds(ids, "Conduct (Rule 7.1)."), filedNote(ids), signOut()]);   /* filed: drawn again; S2.keepFocus finds BODY and notes nothing */
  c.busyLook();
  return { waited, at: doc.activeElement, send };
};
let b = appeal(bc, true);
A("the ban screen's Send the appeal waits on the league, and once the appeal is filed focus lands on the appeal's place, saying it is filed (#banAppeal), never BODY behind the screen",
  b.waited && b.at === doc.getElementById("banAppeal") && /is filed/.test(b.at.textContent), name(b.at));
b = appeal(bc, false);
A("...with the note drawn outside the appeal's place, as before v5.71, it went to the screen's first button: Sign out", b.at === doc.getElementById("banOut"), name(b.at));
b = appeal(oc, true);
A("...and with v5.66's busyRoot (the top sheet, else #page) the screen's buttons were never noted: focus stayed on BODY", !b.waited && b.at === doc.body, name(b.at));
b = appeal(bc, true, true);
A("...an appeal the league refuses lands back on Send the appeal, enabled where it was", b.waited && b.at === b.send, name(b.at));
const retryRun = (works) => {
  W = setup(bc, pageBtn()); bc.held = null; TOP = null;
  const scr = banOn([banHead(), grounds(true, "The grounds and your appeal could not be read just now. ", h("button", { type: "button", class: "btn secondary sm", id: "banRetry" }, "Try again")), signOut()]);
  const retry = doc.getElementById("banRetry"); put(retry);
  busyOn(bc, retry, false);
  /* v5.71: Try again comes back once the read answers (the handler, below in 5); a read that works draws the screen again */
  retry.removeAttribute("disabled");
  if (works) scr.firstElementChild.setKids([banHead(), grounds(true, "Conduct (Rule 7.1)."), ...appealDoor(false), signOut()]);
  bc.busyLook();
  return { at: doc.activeElement, retry };
};
let r2 = retryRun(true);
A("the ban screen's Try again, once the grounds are read, lands on the grounds (#banGrounds)", r2.at === doc.getElementById("banGrounds") && /Rule 7\.1/.test(r2.at.textContent), name(r2.at));
r2 = retryRun(false);
A("...and a read that fails again (nothing drawn) lands back on Try again, enabled again", r2.at === r2.retry, name(r2.at));

/* the lineup sheet (js/pages/lineups.js): busy, as written, draws the foot again while a write runs */
const lu = R("src/s2/js/pages/lineups.js");
const busySrc = slice(lu, "  function busy(on) {", "\n  /* File lineup / Save changes");
const footHtml = (x, label, more) => '<p class="hqx-err" role="alert"></p><div class="hqx-actions"><button class="btn" data-x="' + x + '"' + (more || "") + ">" + label + "</button></div>";
const footKids = (x, label, busy) => () => [h("p", { class: "hqx-err", role: "alert" }), h("div", { class: "hqx-actions" }, h("button", Object.assign({ class: "btn", "data-x": x }, busy ? { disabled: "", "aria-busy": "true" } : {}), label))];
const F_FILE = mk(footHtml("file", "File lineup"), footKids("file", "File lineup"));
const F_BUSY = mk(footHtml("file", "File lineup", ' disabled aria-busy="true"'), footKids("file", "File lineup", true));
const F_SET = mk(footHtml("withdraw", "Withdraw sheet"), footKids("withdraw", "Withdraw sheet"));
const luSheet = () => h("div", { class: "sheet hqx-sheet hqx-lineup", role: "dialog", tabindex: "-1", "data-drawn-ti": "" },
  h("header", { class: "sheet-h" }, h("h2", {}, "Game 3, SEA vs DAL"), h("button", { class: "icon-btn", "data-close": "" }, "Close")),
  h("div", { class: "sheet-b" }, h("div", { class: "hqx-sh", "data-g": "g3" }, ...["LW", "C", "RW", "LD", "RD", "G"].map((s) => h("button", { type: "button", class: "hqx-slot", "data-slot": s }, s)),
    ...["p1", "p2", "p3"].map((p) => h("button", { type: "button", class: "hqx-chip", "data-pid": p }, p)))),
  h("div", { class: "hqx-sh-foot", id: "luFoot" }));
const luRun = (c, refused) => {
  W = setup(c, pageBtn()); c.held = null;
  const ls = doc.body.append(luSheet()), foot = doc.getElementById("luFoot"); TOP = { el: ls };
  foot.innerHTML = F_FILE; c.OPEN = { busy: false, sh: { el: ls }, foot };
  const file = find(foot, by("data-x", "file")); put(file);
  c.FOOT.html = F_BUSY; c.busy(true); c.busyLook();   /* File lineup pressed: the foot drawn again busy, then the observer's turn */
  const waited = doc.activeElement === doc.body && !!c.held && c.held.el === find(foot, by("data-x", "file")) && c.held.el !== file;
  if (refused) { c.FOOT.html = F_FILE; c.busy(false); }
  else foot.innerHTML = F_SET;   /* filed: paintSheet draws the foot again (HQ.keep finds BODY and keeps nothing) */
  c.busyLook();
  return { waited, at: doc.activeElement, foot };
};
const lc2 = mkCtx(); lc2.S2.layer = { top: () => TOP };
vm.runInContext("var OPEN = null, FOOT = { html: \"\" };\nfunction sheetFoot() { return FOOT.html; }\n" + busySrc, lc2, { filename: "lineups.js (busy)" });
let l = luRun(lc2);
A("the lineup sheet's File lineup: the foot drawn again busy keeps the press (focus waits, noted on the button drawn again busy), and once the lineup is filed focus lands on the foot's button in its place, Withdraw sheet",
  l.waited && l.at === find(l.foot, by("data-x", "withdraw")), name(l.at));
l = luRun(lc2, true);
A("...a lineup the league refuses lands back on File lineup, drawn again enabled", l.waited && l.at === find(l.foot, by("data-x", "file")), name(l.at));
const lc3 = mkCtx(); lc3.S2.layer = { top: () => TOP };
vm.runInContext("var OPEN = null, FOOT = { html: \"\" };\nfunction sheetFoot() { return FOOT.html; }\n" + busySrc.replace("S2.keepFocus(function () { OPEN.foot.innerHTML = sheetFoot(); }, OPEN.sh.el);", "OPEN.foot.innerHTML = sheetFoot();"), lc3, { filename: "lineups.js (busy, before v5.71)" });
l = luRun(lc3, true);
A("...drawn bare, as before v5.71, the press fell to BODY with nothing noted (the button was drawn again, never disabled in place), and stayed there after the answer", !l.waited && l.at === doc.body, name(l.at));
A("the busy hold reported nothing in any of these", !bc.errors.length && !oc.errors.length && !lc2.errors.length && !lc3.errors.length, bc.errors.concat(oc.errors, lc2.errors, lc3.errors));

console.log("5. The wiring");
/* each repaint v5.71 wrapped or landed, as its file writes it (each exactly once), and the old form gone */
const WRAPS = {
  "core.js": ['if (had) { var a = S2.$(".topstrip", host) || S2.$("#navbar .brand"); if (a) a.focus({ preventScroll: true }); }', NEW_ROOT],
  "live.js": ['  function repaint() {\n    S2.keepFocus(drawViewer, document.getElementById("app"));\n  }', "S2.keepFocus(function () { el.innerHTML = html; }, el);",
    '<h2 class="t-title2">Your access has been revoked</h2><p class="t-sub" id="banGrounds">',
    "(decided ? '<div id=\"banAppeal\"><p class=\"t-sub\" id=\"banAppealDone\" role=\"status\">' + S2.esc(",
    ": banAppealFiled === pid || ap ? '<div id=\"banAppeal\"><p class=\"t-sub\" id=\"banAppealDone\" role=\"status\">Your appeal is filed",
    "banFacts(sb, A.profile.id, A.profile).then(function () { retry.disabled = false; banScreen(); });"],
  "flows.js": ["if (noFocus) S2.keepFocus(function () { root.innerHTML = html; }, sh.el); else root.innerHTML = html;"],
  "charts.js": ["if (inside) S2.keepFocus(function () { box.replaceChild(nu, svg); }, box); else box.replaceChild(nu, svg);"],
  "pages/bidding.js": ["    S2.keepFocus(function () {\n      el.replaceWith(n);", "    }, el.parentNode);\n    return n;",
    "    S2.keepFocus(function () {\n      el.innerHTML = html;\n      if (key) { var f = el.querySelector('[data-key=\"' + key + '\"]'); if (f) f.focus({ preventScroll: true }); }\n    }, el);"],
  "pages/camp.js": ["if (hs && hs.innerHTML !== side) S2.keepFocus(function () { hs.innerHTML = side; });"],
  "pages/control.js": ["S2.keepFocus(function () { DRAW[host.dataset.ccDraw](host, w); }, host);", "S2.keepFocus(function () { pane.innerHTML = paneHtml(pane.dataset.tab, false); }, pane);",
    "'<div class=\"cc-seat-row\" id=\"ccEdSeatRow' + k + '\"><select class=\"input\" id=\"ccEdSeat' + k + '\""],
  "pages/lineups.js": ["'</div><div class=\"hqx-sh-foot\" id=\"luFoot\">' + sheetFoot() + \"</div>\"",
    "  function busy(on) { if (!OPEN) return; OPEN.busy = on; S2.keepFocus(function () { OPEN.foot.innerHTML = sheetFoot(); }, OPEN.sh.el); }"],
  "pages/desk.js": ["if (box && d) S2.keepFocus(function () { box.innerHTML = lvThread(c); }, box);", "if (b) S2.keepFocus(function () { b.innerHTML = lvDiscBody(ps.p); }, ps.sh.el);"],
  "pages/gamedesk.js": ['if (gw) S2.keepFocus(function () { gw.innerHTML = gameList("imports"); }); break;'],
  "pages/league.js": ["if (had && !a.isConnected) { var tab = S2.$('.lg-tabsbar [data-v=\"' + CSS.escape(a.dataset.view) + '\"]', root); if (tab) tab.focus({ preventScroll: true }); }",
    'if (host) { S2.keepFocus(function () { swap(host, titlesBlock(), !S2.$(".lg-tt-skel", host)); }); bindTitles(root); }',
    "if (host) S2.keepFocus(function () { host.innerHTML = titlesBlock(); }); });",
    '    S2.keepFocus(function () {\n      host.innerHTML = mapChart(MAP.unit); S2.charts.hydrate(host); bindMap(document);\n      var side = document.getElementById("mapSide"); if (side) side.innerHTML = mapSide();\n    });'],
  "pages/pickups.js": ['S2.secHead({ kicker: "Box score", id: "puBoxH", focus: true, h: "Player lines",'],
  "pages/profile.js": ['var back = S2.$("#pfCmpL", body).contains(document.activeElement);', "if (back && nm && (!fa || fa === document.body || !fa.isConnected)) nm.focus({ preventScroll: true });"],
  "pages/today.js": ["S2.keepFocus(function () { list.innerHTML = gamesList(f); }); swapIn(list); bindList();"],
  "pages/tradebuild.js": ["S2.keepFocus(function () { host.innerHTML = html; }, host);",
    "    S2.keepFocus(function () {\n      el.innerHTML = html;\n      if (key) { var n = S2.$(key, el); if (n) n.focus({ preventScroll: true }); }\n    }, el);",
    "if (row && !row.hidden) S2.keepFocus(function () { row.firstElementChild.innerHTML = moreHtml(M.player(pid)); }, row); }"]
};
const GONE = {
  "core.js": ['if (had) { var a = S2.$(".topstrip", host); if (a)', OLD_ROOT],
  "live.js": ["banFacts(sb, A.profile.id, A.profile).then(function () { banScreen(); });", "'<p class=\"t-sub\" id=\"banAppealDone\" role=\"status\">' + S2.esc(", "? '<p class=\"t-sub\" id=\"banAppealDone\""],
  "pages/control.js": ["'<div class=\"cc-seat-row\"><select"],
  "pages/lineups.js": ["OPEN.busy = on; OPEN.foot.innerHTML = sheetFoot(); }"],
  "flows.js": ["      root.innerHTML = html;\n      if (!focusSel)"],
  "pages/camp.js": ["if (hs) hs.innerHTML = heroSide();"],
  "pages/desk.js": ['if (box && d) box.innerHTML = lvThread(c);'],
  "pages/gamedesk.js": ['if (gw) gw.innerHTML = gameList("imports"); break;'],
  "pages/league.js": ["if (host) host.innerHTML = titlesBlock();", "mapMode = m; host.innerHTML = mapChart(MAP.unit);"],
  "pages/pickups.js": ['id: "puBoxH", h: "Player lines"'],
  "pages/today.js": ["        list.innerHTML = gamesList(f); swapIn(list);"],
  "pages/tradebuild.js": ["if (row && !row.hidden) row.firstElementChild.innerHTML = moreHtml(M.player(pid)); }"]
};
Object.keys(WRAPS).forEach((f) => {
  const src = R("src/s2/js/" + f), miss = WRAPS[f].filter((s) => src.split(s).length !== 2), left = (GONE[f] || []).filter((s) => src.indexOf(s) >= 0);
  const notes = (src.match(/\/\* v5\.71: /g) || []).length;
  A(f + ": each repaint v5.71 keeps runs in S2.keepFocus or lands itself, as written (" + WRAPS[f].length + "), the old form gone, and a v5.71 comment says why",
    !miss.length && !left.length && notes >= 1, { miss: miss.map((s) => s.slice(0, 90)), left, notes });
});
const desk = R("src/s2/js/pages/desk.js");
A("the Staff Desk draws the open case's conversation in one place: the first read, Try again and a message edited or deleted from its menu all go through lvPaintThread",
  desk.split(".then(function () { lvPaintThread(c); });").length === 3 && (desk.match(/innerHTML = lvThread\(/g) || []).length === 1, (desk.match(/innerHTML = lvThread\(/g) || []).length);
A("the pickups heading is drawn able to take focus (S2.secHead's focus option gives it tabindex -1), where a removed line hands it",
  core.indexOf("(o.focus ? ' tabindex=\"-1\"' : \"\")") > 0 && R("src/s2/js/pages/pickups.js").indexOf('var h = document.getElementById("puBoxH"); if (h) h.focus({ preventScroll: true });') > 0, null);

/* the writes left alone that run often, and why each needs nothing: if one changes, so does the answer */
const noControl = (s) => !/<(a|button|select|input|textarea|summary|details)[\s>]/.test(s) && !/tabindex/.test(s);
A("the camp tick's other write, the night's countdown (tnLeft), written every second, holds no control a reader can focus", noControl(slice(camp, "  function tnLeft(tn) {", "\n  }\n")), null);
const today = R("src/s2/js/pages/today.js");
A("Today's countdowns (untilBig, untilShort), written every second, hold no control", noControl(slice(today, "  function untilBig(", "\n  }\n")) && noControl(slice(today, "  function untilShort(", "\n  }\n")), null);
const hq = R("src/s2/js/pages/hq.js");
A("Team HQ's countdown (bigLeft), written every second, holds no control", noControl(slice(hq, "  function bigLeft(", "\n  }\n")), null);
A("the league tables' own repaint (T.repaint) lands a sort on the heading drawn again, and its other callers are pressed outside the table",
  R("src/s2/js/pages/league.js").indexOf("var nb = S2.$('thead button[data-k=\"' + k + '\"]', T.table); if (nb) nb.focus({ preventScroll: true });") > 0, null);

console.log("6. The changelog");
const CG = {}; new Function("CG", R("src/live/part3_content.js"))(CG);
const e = CG.CONTENT.rulebook.changelog.find((c) => c.version === "5.71");
A("the changelog has a 5.71 entry, dated 2026-12-17", !!e && e.dateIso === "2026-12-17", e && e.dateIso);
const words = e ? e.summary + " " + e.items.join(" ") : "";
A("it tells members the keyboard keeps its place in more of the site, and names the announcement strip, the charts and the Staff Desk",
  /keyboard/i.test(words) && /place/i.test(words) && /announcement/i.test(words) && /chart/i.test(words) && /Staff Desk/.test(words), words.slice(0, 300));
A("in the house style: no dashes, no spaced hyphen, no code names", !DASHES.test(words) && !/ - /.test(words) && !/S2\.|keepFocus|focusKey|focusLand|innerHTML|outerHTML|#page|BODY/.test(words), words.slice(0, 300));
const files = Object.keys(WRAPS).map((f) => "src/s2/js/" + f), notes = files.map((f) => (R(f).match(/\/\* v5\.71: [\s\S]*?\*\//g) || []).join("\n")).join("\n");
A("every v5.71 comment in the code is in the house style (no em or en dash, no spaced hyphen), and this test has no dash", notes.length > 2000 && !DASHES.test(notes) && !/ - /.test(notes) && !DASHES.test(fs.readFileSync(__filename, "utf8")), notes.length);

console.log(pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
