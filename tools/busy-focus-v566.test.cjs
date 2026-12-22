/* v5.66 (2026-12-17): a control a write disables while it runs (busy) keeps the keyboard's place on the Season 2 site.
   Chromium moves focus off a focused control the frame after it is disabled (its focus fixup: blur and focusout fire, focus
   is on BODY), and enabling it again does not bring focus back (probed in Chromium 155 through Playwright, 2026-12-16 and
   again 2026-12-17). So the Staff Desk's Claim and Mark in review, a ballot's select, the Control Center's Save vote and
   the survey's Try again, the game desk's Clear and the drop-in line editor's Save left a keyboard or screen reader user at
   the top of the page when the league answered. S2.keepFocus (v5.63, v5.65) never saw it: by the repaint, focus was on BODY
   already. The standing rule (commissioner, 2026-08-10): "Add a seamless feel to the editor so you dont lose your spot on
   the page. This goes for everywhere across the website."
   1. Runs js/core.js's focus helpers as written (v5.63's focusKey and focusLand, v5.65's details helpers and S2.keepFocus,
      v5.66's busyNote and busyLook, sliced) and v5.66's wiring (the observer and its two listeners, sliced from the end of
      the file) on a stand-in DOM that knows the browser's rules, Chromium's fixup included: a focused control that is
      disabled keeps focus until the next frame (frame() here), then focus is on BODY; the observer's turn comes after each
      task (task() here), as a MutationObserver's does.
   2. Pins the wiring, the one rule added to focusLand, and that no busy control was changed where it is drawn: the native
      disabled stays, which still refuses a second press.
   3. Pins the changelog entry, found by its version. The browser suites in tools/ui drive the real pages: awards (the
      ballot's select), control (Save vote, Try again), staffing (Claim, Mark in review), gamedesk (Clear) and pickups
      (a line's Save) each have a v5.66 check. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more == null ? "" : "  (" + (typeof more === "string" ? more : JSON.stringify(more)) + ")")); } };
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const slice = (src, from, to) => { const i = src.indexOf(from), j = src.indexOf(to, i + 1); if (i < 0 || j < 0 || src.indexOf(from, i + 1) >= 0) throw new Error("slice anchors not found once: " + from + " / " + to); return src.slice(i, j); };
const core = R("src/s2/js/core.js");

/* ---------- a stand-in DOM, as in tools/focus-keep-sweep-v565.test.cjs, with disabled controls, events and the fixup ----------
   Compound selectors (a tag, then [name] or [name="value"] parts) and :disabled; focus as a browser gives it, never to a
   disabled control, never under [hidden], never off the page; a removed focused element leaves focus on BODY. focus()
   fires focusin when focus moves, as the browser's does */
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
const LIS = {};   /* document listeners: the wiring registers once, every stand-in page shares them */
const fire = (type, target) => (LIS[type] || []).forEach((l) => l.f({ type, target }));
let doc, focusCalls = [], allCalls = [];
class El {
  constructor(tag, attrs, kids) {
    this.tagName = tag.toUpperCase(); this.attributes = []; this.children = []; this.parentElement = null; this.text = "";
    Object.keys(attrs || {}).forEach((k) => this.setAttribute(k, attrs[k]));
    (kids || []).filter((c) => c != null && c !== false).forEach((c) => { if (typeof c === "string") this.text += c; else this.append(c); });
  }
  get id() { return this.getAttribute("id") || ""; }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(""); }
  getAttribute(n) { const a = this.attributes.find((x) => x.name === n); return a ? a.value : null; }
  hasAttribute(n) { return this.attributes.some((x) => x.name === n); }
  setAttribute(n, v) { const a = this.attributes.find((x) => x.name === n); if (a) a.value = String(v); else this.attributes.push({ name: n, value: String(v) }); }
  removeAttribute(n) { this.attributes = this.attributes.filter((x) => x.name !== n); }
  append(c) { c.parentElement = this; this.children.push(c); return c; }
  /* el.innerHTML = ... and el.outerHTML = ..., as the pages write them: the old nodes leave, and focus on one falls to BODY */
  setKids(kids) { this.children.forEach((c) => { c.parentElement = null; }); this.children = []; [].concat(kids).filter(Boolean).forEach((c) => this.append(c)); dropped(); }
  swapFor(n) { const p = this.parentElement; p.children[p.children.indexOf(this)] = n; n.parentElement = p; this.parentElement = null; dropped(); return n; }
  remove() { const p = this.parentElement; if (p) { p.children.splice(p.children.indexOf(this), 1); this.parentElement = null; } dropped(); }
  contains(o) { for (let p = o; p; p = p.parentElement) if (p === this) return true; return false; }
  get isConnected() { return doc.documentElement.contains(this); }
  all() { const out = [], walk = (e) => e.children.forEach((c) => { out.push(c); walk(c); }); walk(this); return out; }
  querySelectorAll(s) { const m = parse(s); return this.all().filter((e) => match(e, m)); }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  matches(s) { return s === ":disabled" ? this.hasAttribute("disabled") && /^(BUTTON|INPUT|SELECT|TEXTAREA|FIELDSET)$/.test(this.tagName) : match(this, parse(s)); }
  closest(s) { const m = parse(s); for (let p = this; p; p = p.parentElement) if (match(p, m)) return p; return null; }
  focus(o) { focusCalls.push(o); if (focusable(this) && doc.activeElement !== this) { doc.activeElement = this; fire("focusin", this); } }
}
const dropped = () => { if (!doc.documentElement.contains(doc.activeElement)) doc.activeElement = doc.body; };
const hiddenUp = (e) => { for (let p = e; p; p = p.parentElement) if (p.hasAttribute("hidden")) return true; return false; };
const focusable = (e) => e.isConnected && !hiddenUp(e) && !e.hasAttribute("disabled") &&
  (e.hasAttribute("tabindex") || /^(BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(e.tagName) || (e.tagName === "A" && e.hasAttribute("href")));
const h = (tag, attrs, ...kids) => new El(tag, attrs, kids);

/* the observer as the browser runs it: core.js's callback, given its turn after each task (turn) */
let MO_CB = null, MO_ON = null, MO_OPTS = null, TOP = null;
class MO { constructor(cb) { MO_CB = cb; } observe(t, o) { MO_ON = t; MO_OPTS = o; } }
const turn = () => { if (MO_CB) MO_CB([], null); };
const task = (fn) => { fn(); turn(); };
/* Chromium's fixup at the next frame: a focused control that is disabled loses focus, which goes to BODY (no focusin) */
const frame = () => { const a = doc.activeElement; if (a !== doc.body && a.matches(":disabled")) doc.activeElement = doc.body; };
/* the reader moves focus (a Tab, a click on a control): focusin, never one of the helpers' focus calls */
const reader = (el) => { if (!focusable(el)) throw new Error("the reader cannot focus " + el.tagName); doc.activeElement = el; fire("focusin", el); };

/* the helpers and the wiring as written, in a context whose document is the stand-in; a console.error is a failure */
const ctx = { CSS: { escape: cssEscape }, Array, Math, Object, String, MutationObserver: MO, window: { MutationObserver: MO }, location: { hash: "" },
  console: { error: (...a) => { throw new Error("console.error: " + a.join(" ")); } },
  S2: { $: (s) => (s === "#page" ? doc.getElementById("page") : null), layer: { top: () => TOP } } };
vm.createContext(ctx);
const helpers = slice(core, "  function focusSel(el, full) {", "  /* soft: repaint in place and keep the scroll;");
const wiring = slice(core, "  /* v5.66: the busy hold (busyLook, beside focusLand) looks again", "  /* a sheet belongs to the page it opened on");
vm.runInContext('"use strict";\n' + helpers, ctx, { filename: "core.js (focus helpers)" });
/* a page: the header (outside #page) and #page holding the content */
function setup(content) {
  const body = new El("body"), html = new El("html", {}, [body]);
  doc = { documentElement: html, body, activeElement: body, getElementById: (id) => html.all().find((e) => e.id === id) || null,
    addEventListener: (t, f, c) => { (LIS[t] = LIS[t] || []).push({ f, c }); } };
  ctx.document = doc; allCalls = allCalls.concat(focusCalls); focusCalls = [];
  TOP = null; ctx.location.hash = "#/desk?tab=cases"; ctx.held = null;
  const bar = body.append(h("header", { id: "navbar" }, h("button", { id: "menuBtn" })));
  const page = body.append(h("main", { class: "page", id: "page", tabindex: "-1" }, ...[].concat(content)));
  return { page, bar, body };
}
setup([]);
vm.runInContext('"use strict";\n' + wiring, ctx, { filename: "core.js (the busy hold's wiring)" });
const name = (e) => (e ? (e === doc.body ? "BODY" : e.tagName + (e.id ? "#" + e.id : "") + (e.getAttribute("data-act") ? "[" + e.getAttribute("data-act") + "]" : "")) : String(e));
const find = (root, f) => root.all().find(f) || null;
const by = (root, attr, v) => find(root, (e) => (v === undefined ? e.hasAttribute(attr) : e.getAttribute(attr) === v));
/* the Staff Desk's busyBtn (pages/desk.js), as it writes the button: data-idle, disabled, aria-busy, the busy words */
const busyOn = (b, label) => { b.setAttribute("data-idle", b.text); b.setAttribute("disabled", ""); b.setAttribute("aria-busy", "true"); b.text = label || "Saving…"; };
const busyOff = (b) => { b.removeAttribute("disabled"); b.removeAttribute("aria-busy"); b.text = b.getAttribute("data-idle"); b.removeAttribute("data-idle"); };

console.log("1. Wired once: the observer and the two listeners");
A("one observer on the document's root: childList and subtree (any markup drawn, a sheet on the body too) and the disabled attribute only",
  MO_ON === doc.documentElement && !!MO_OPTS && MO_OPTS.childList === true && MO_OPTS.subtree === true && MO_OPTS.attributes === true && JSON.stringify(MO_OPTS.attributeFilter) === '["disabled"]', MO_OPTS);
A("focusin and pointerdown listened for on the document, in the capture phase (a handler that stops the event cannot hide it)",
  (LIS.focusin || []).length === 1 && LIS.focusin[0].c === true && (LIS.pointerdown || []).length === 1 && LIS.pointerdown[0].c === true, Object.keys(LIS));

console.log("2. The Staff Desk's Claim and Mark in review (busyBtn), the detail drawn again inside S2.keepFocus");
const toolbar = (claimWords, review) => h("div", { class: "dk-toolbar", role: "toolbar" },
  h("button", { class: "btn sm", "data-act": "claim" }, claimWords), review ? h("button", { class: "btn sm secondary", "data-act": "lv-review" }, "Mark in review") : null,
  h("button", { class: "btn sm", "data-act": "assign" }, "Assign"));
const detailKids = (claimWords, review) => [h("h2", {}, "Case #12"), toolbar(claimWords, review)];
const detail = (claimWords, review) => h("section", { class: "dk-detail", id: "dkCaseDetail" }, ...detailKids(claimWords, review));
/* repaintCases as pages/desk.js writes it: the detail's markup replaced inside S2.keepFocus */
const redrawDetail = (W, claimWords, review) => ctx.S2.keepFocus(() => { by(W.page, "id", "dkCaseDetail").setKids(detailKids(claimWords, review)); });
let W = setup(detail("Claim", true));
const claim = () => by(W.page, "data-act", "claim");
reader(claim());
task(() => busyOn(claim()));
A("Claim pressed: the observer notes it while it still holds focus (its turn comes before the next frame)", !!ctx.held && ctx.held.el === claim() && ctx.held.root === W.page && doc.activeElement === claim(), name(doc.activeElement));
frame();
A("...and the next frame's fixup puts focus on BODY (the case this version answers)", doc.activeElement === doc.body, name(doc.activeElement));
task(() => busyOff(claim()));
A("the league refuses: Claim is enabled where it was, and focus is back on it, the note gone", doc.activeElement === claim() && ctx.held === null, name(doc.activeElement));

W = setup(detail("Claim", true));
reader(claim()); task(() => busyOn(claim())); frame();
task(() => redrawDetail(W, "Release", true));
A("the claim lands and the case is drawn again: focus goes to Release, Claim's own button drawn again", doc.activeElement === claim() && /Release/.test(doc.activeElement.textContent) && doc.activeElement.isConnected, name(doc.activeElement));
W = setup(detail("Claim", true));
reader(claim()); task(() => busyOn(claim())); frame();
ctx.held = null;
task(() => redrawDetail(W, "Release", true));
A("...where S2.keepFocus alone left focus on BODY: by the repaint there was nothing focused to note (why the note is taken at the disable)", doc.activeElement === doc.body, name(doc.activeElement));

W = setup(detail("Release", true));
const review = () => by(W.page, "data-act", "lv-review");
reader(review()); task(() => busyOn(review())); frame();
task(() => redrawDetail(W, "Release", false));
A("Mark in review lands and the button is gone with the open status: focus goes to the case's detail, never BODY",
  doc.activeElement === by(W.page, "id", "dkCaseDetail") && doc.activeElement.getAttribute("tabindex") === "-1", name(doc.activeElement));

console.log("3. A ballot's select (pages/league.js), its row drawn again with no keeping");
const balRow = (k, vote) => h("div", { class: "row lg-bal-r", "data-bal-row": k }, h("span", { class: "grow" }, k),
  h("select", { class: "input", "data-bal": k }, h("option", { value: "" }, "Pick"), h("option", { value: "p1" }, "P1")), h("span", { "data-bal-say": k }, vote ? "Your vote: " + vote : "No vote yet"));
W = setup(h("section", { class: "lg-sec" }, h("div", { id: "lgBallot" }, balRow("mvp"), balRow("norris"))));
const sel = (k) => by(W.page, "data-bal", k);
reader(sel("norris")); task(() => sel("norris").setAttribute("disabled", "")); frame();
task(() => by(W.page, "data-bal-row", "norris").swapFor(balRow("norris", "P1")));
A("the vote is saved and the row is drawn again (outerHTML, no keeping): focus goes to the new select of the same award", doc.activeElement === sel("norris") && sel("norris").isConnected, name(doc.activeElement));
reader(sel("mvp")); task(() => sel("mvp").setAttribute("disabled", "")); frame();
task(() => sel("mvp").removeAttribute("disabled"));
A("a refusal enables the select again: focus is back on it", doc.activeElement === sel("mvp"), name(doc.activeElement));

console.log("4. Drawn again still busy, or disabled for good");
const liveBox = (busy) => h("div", { id: "ccLive" }, h("p", {}, "Edge jobs"),
  h("button", Object.assign({ class: "btn secondary sm", "data-cc-relive": "" }, busy ? { disabled: "", "aria-busy": "true" } : {}), "Read again"));
W = setup(liveBox(false));
const rl = () => by(W.page, "data-cc-relive");
reader(rl()); task(() => { rl().setAttribute("disabled", ""); rl().setAttribute("aria-busy", "true"); }); frame();
task(() => by(W.page, "id", "ccLive").swapFor(liveBox(true)));
A("drawn again while its read is still out (disabled with aria-busy, the Control Center's Read again): focus waits for it, never sent to its section",
  doc.activeElement === doc.body && !!ctx.held && ctx.held.el === rl(), name(doc.activeElement));
task(() => by(W.page, "id", "ccLive").swapFor(liveBox(false)));
A("...and once the answer draws it ready, focus is on Read again", doc.activeElement === rl() && ctx.held === null, name(doc.activeElement));
W = setup(liveBox(false));
reader(rl());
task(() => ctx.S2.keepFocus(() => { by(W.page, "id", "ccLive").swapFor(liveBox(true)); }));
A("a repaint inside S2.keepFocus that draws the focused control busy waits for it too (before, focus went to its section)", doc.activeElement === doc.body && !!ctx.held && ctx.held.el === rl(), name(doc.activeElement));
task(() => ctx.S2.keepFocus(() => { by(W.page, "id", "ccLive").swapFor(liveBox(false)); }));
A("...then lands on it once drawn ready", doc.activeElement === rl(), name(doc.activeElement));
const pool = (off) => h("div", { id: "cpList" }, ...["p1", "p2"].map((id) => h("div", { class: "row", "data-row": id }, h("span", {}, id),
  h("button", Object.assign({ "data-act": "assign", "data-pid": id }, off && id === "p1" ? { disabled: "" } : {}), "Assign"))));
W = setup(pool(false));
reader(by(W.page, "data-pid", "p1")); task(() => by(W.page, "data-pid", "p1").setAttribute("disabled", "")); frame();
task(() => by(W.page, "id", "cpList").swapFor(pool(true)));
A("drawn again disabled for good (no aria-busy): passed over for its row, as v5.63 does, and the note ends", doc.activeElement === by(W.page, "data-row", "p1") && ctx.held === null, name(doc.activeElement));

console.log("5. The reader's move stands");
W = setup(detail("Claim", true));
const assign = () => by(W.page, "data-act", "assign");
reader(claim()); task(() => busyOn(claim())); frame();
reader(assign());
A("a Tab to another control while the write runs (focusin) forgets the note", ctx.held === null);
assign().remove();
task(() => busyOff(claim()));
A("...so when that control goes too and the answer lands, nothing pulls focus back to Claim", doc.activeElement === doc.body, name(doc.activeElement));
W = setup(detail("Claim", true));
reader(claim()); task(() => busyOn(claim())); frame();
fire("pointerdown", claim());
A("a press on the busy control itself keeps the note", !!ctx.held && ctx.held.el === claim());
fire("pointerdown", find(W.page, (e) => e.tagName === "H2"));
A("a press anywhere else (the case's heading) forgets it", ctx.held === null);
task(() => busyOff(claim()));
A("...and the answer leaves focus where the press left it", doc.activeElement === doc.body, name(doc.activeElement));
W = setup(detail("Claim", true));
reader(claim()); task(() => busyOn(claim())); frame();
const leftClaim = claim();
task(() => { ctx.location.hash = "#/today"; W.page.setKids([h("h1", {}, "Today")]); W.page.focus({ preventScroll: true }); });   /* S2.route's visit: the page drawn, focus on #page */
A("a visit while the write runs: S2.route puts focus on #page, and that forgets the note", ctx.held === null && doc.activeElement === W.page, name(doc.activeElement));
task(() => busyOff(leftClaim));
A("...so the answer, landing on the page left, moves nothing", doc.activeElement === W.page, name(doc.activeElement));
W = setup(detail("Claim", true));
reader(claim()); task(() => busyOn(claim())); frame();
ctx.location.hash = "#/desk?tab=cases&case=12";   /* the page rewrites its own address (replaceState) as the answer lands */
task(() => redrawDetail(W, "Release", true));
A("a page that rewrites its own address as the write lands (replaceState, no visit) keeps the note: focus goes to Release", doc.activeElement === claim() && /Release/.test(claim().textContent), name(doc.activeElement));
W = setup(detail("Claim", true));
reader(claim()); task(() => busyOn(claim()));
reader(by(W.page, "data-act", "assign"));
task(() => busyOff(claim()));
A("focus a page places itself (here before the fixup) stands: the answer moves nothing", doc.activeElement === assign(), name(doc.activeElement));

console.log("6. In a sheet, and only #page or the top sheet");
const sheetOf = (W) => W.body.append(h("section", { class: "sheet", role: "dialog" }, h("h2", {}, "Resolve this case"),
  h("div", { class: "cf" }, h("button", { "data-cf": "ok" }, "Resolve"), h("button", { "data-cf": "no" }, "Cancel"))));
W = setup(detail("Claim", true));
let sh = sheetOf(W); TOP = { el: sh };
const okb = () => by(sh, "data-cf", "ok");
reader(okb()); task(() => busyOn(okb(), "Resolving…")); frame();
A("the sheet's busy OK (writeSheet) is noted with the sheet as its root", !!ctx.held && ctx.held.root === sh && doc.activeElement === doc.body);
task(() => busyOff(okb()));
A("refused, it is enabled again and focus is back on it, inside the sheet", doc.activeElement === okb(), name(doc.activeElement));
W = setup(detail("Claim", true));
sh = sheetOf(W); TOP = { el: sh };
reader(okb()); task(() => busyOn(okb())); frame();
TOP = null;   /* S2.layer.pop: the sheet closes as its write lands */
task(() => busyOff(okb()));
A("the sheet closes as its write lands (no longer the top layer): the note goes and focus is never put in the closing sheet", ctx.held === null && doc.activeElement === doc.body, name(doc.activeElement));
W = setup(detail("Claim", true));
reader(claim()); task(() => busyOn(claim())); frame();
sh = sheetOf(W); TOP = { el: sh };
task(() => busyOff(claim()));
A("a sheet opened over the page while the write runs (the page behind it is inert): the note goes, nothing lands behind the sheet", ctx.held === null && doc.activeElement === doc.body, name(doc.activeElement));
/* S2.keepFocus(draw, root) with a root of its own (v5.65): a sheet's own row, the footer's door */
W = setup(detail("Claim", true));
sh = W.body.append(h("section", { class: "sheet", role: "dialog" }, h("h2", {}, "Send a reply"), h("div", { class: "row", id: "shRow" }, h("button", { "data-act": "send" }, "Send"))));
TOP = { el: sh };
const shRow = () => by(sh, "id", "shRow"), send = () => by(sh, "data-act", "send");
reader(send());
task(() => ctx.S2.keepFocus(() => { shRow().setKids([h("button", { "data-act": "send", disabled: "", "aria-busy": "true" }, "Sending…")]); }, shRow()));
A("S2.keepFocus on a sheet's own row drawing the focused control busy: the wait is kept, with that row as its root", !!ctx.held && ctx.held.root === shRow() && doc.activeElement === doc.body, name(doc.activeElement));
task(() => ctx.S2.keepFocus(() => { shRow().setKids([h("button", { "data-act": "send" }, "Send")]); }, shRow()));
A("...and once the row is drawn ready, focus is on its control, inside the sheet", doc.activeElement === send() && sh.contains(doc.activeElement), name(doc.activeElement));
W = setup(detail("Claim", true));
const foot = W.body.append(h("footer", { id: "siteFoot" }, h("div", { class: "row", "data-row": "door" }, h("button", { "data-act": "door" }, "Join the Discord"))));
reader(by(foot, "data-act", "door"));
task(() => ctx.S2.keepFocus(() => { by(foot, "data-row", "door").swapFor(h("div", { class: "row", "data-row": "door" }, h("button", { "data-act": "door", disabled: "", "aria-busy": "true" }, "Opening…"))); }, foot));
A("S2.keepFocus on a part outside #page and the top sheet (the footer) drawing it busy: no wait is kept there, focus goes to its row as before",
  ctx.held === null && doc.activeElement === by(foot, "data-row", "door"), name(doc.activeElement));
W = setup(detail("Claim", true));
const menu = by(W.bar, "id", "menuBtn");
reader(menu); task(() => menu.setAttribute("disabled", ""));
A("a control outside #page and the top sheet (the header) is never noted", ctx.held === null);
W = setup(detail("Claim", true));
sh = sheetOf(W);
reader(claim()); TOP = { el: sh };
task(() => claim().setAttribute("disabled", ""));
A("while a sheet is on top, a control of the page behind it is never noted", ctx.held === null);
W = setup(detail("Claim", true));
reader(assign()); task(() => claim().setAttribute("disabled", ""));
A("a control disabled while focus is elsewhere is never noted, and focus stays where it is", ctx.held === null && doc.activeElement === assign(), name(doc.activeElement));
const given = allCalls.concat(focusCalls);
A("every focus the helpers gave, in every case above, passed preventScroll (a landing never scrolls the reader)", given.length >= 10 && given.every((o) => o && o.preventScroll === true), given.length + " " + JSON.stringify(given.slice(0, 4)));
W = setup(detail("Claim", true));
const errs = [], keepErr = ctx.console.error, keepLayer = ctx.S2.layer;
ctx.console.error = (...a) => errs.push(a.map(String).join(" ")); ctx.S2.layer = { top: () => { throw new Error("stand-in: no layers"); } };
let threw = false; try { turn(); } catch (e) { threw = true; }
ctx.console.error = keepErr; ctx.S2.layer = keepLayer;
A("a throw in the hold is said in the console and never thrown into the page (focus bookkeeping never stops the page)", !threw && errs.length === 1 && /focus could not be kept on a control busy with a write/.test(errs[0]), errs);

console.log("7. The code: one rule in focusLand, the wiring outside the helpers, no busy control changed where it is drawn");
const land = slice(core, "  function focusLand(page, k) {", "  /* v5.65: a details the reader opened");
A("focusLand waits for a candidate drawn busy (aria-busy, then :disabled, then a root where a wait is kept) before it tries to focus it, and only then",
  land.indexOf('if (c[i].getAttribute("aria-busy") === "true" && c[i].matches(":disabled") && (hr = busyRoot()) && hr.contains(page)) { busyNote(page, k, c[i]); return; }') > 0 &&
  land.indexOf("busyNote(page, k, c[i])") < land.indexOf("if (focusTake(c[i], c[i].matches(k.sel) ? k.ti : null)) return;"), land.slice(-700));
A("the observer and the listeners sit with the site's other listeners at the end of the file, never in the helpers the vm stand-ins run",
  !/MutationObserver|addEventListener/.test(helpers) && core.indexOf(wiring) > core.indexOf('  window.addEventListener("scroll", S2.onScroll, { passive: true });') &&
  core.indexOf(wiring) < core.indexOf('  window.addEventListener("hashchange", function () {'), null);
A("plain ES5 in the shared bundle: no let, const, arrow function or class in the helpers or the wiring, and no new focus call (the hold lands through focusLand)",
  !/\b(let|const|class)\s|=>/.test(helpers + wiring) && (helpers.match(/\.focus\(/g) || []).length === 2 && !/\.focus\(/.test(wiring), null);
const busyBlock = slice(core, "  /* v5.66: a control a write disables while it runs (busy) keeps the reader's place", "  /* v5.63: the same keeping for a page's own in-place repaint");
A("the comment carries the version, the case, the commissioner's standing rule word for word, and why the native disabled stays (not aria-disabled)",
  /focus fixup/.test(busyBlock) && busyBlock.indexOf('"Add a seamless feel to the editor so you dont lose your spot on the page. This goes for\n     everywhere across the website."') > 0 &&
  /Why not aria-disabled/.test(busyBlock) && /one guard missed\n?\s*sends a write twice/.test(busyBlock), null);
/* the busy controls this answers, as each page writes them: the native disabled, untouched (each would have needed its own
   guard under aria-disabled) */
const SITES = {
  /* v6.15: the desk's busyBtn is the kit's S2.busyBtn now (core.js), the same line */
  "core.js": ['if (on) { b.dataset.idle = b.innerHTML; b.disabled = true; b.setAttribute("aria-busy", "true"); b.textContent = label || "Saving…"; }'],
  "pages/desk.js": ["var busyBtn = S2.busyBtn;",
    "var b = $('#dkCaseDetail [data-act=\"' + (act === \"claim\" ? \"claim\" : \"assign\") + '\"]'); busyBtn(b, true, act === \"claim\" ? \"Saving…\" : \"Assigning…\");",
    "var rb = $('#dkCaseDetail [data-act=\"lv-review\"]'); busyBtn(rb, true);"],
  "pages/control.js": ["sv.disabled = true; err.hidden = true;", 'if (b.hasAttribute("data-cc-svretry")) { b.disabled = true; b.setAttribute("aria-busy", "true"); loadSurvey(root, true); return; }'],
  "pages/league.js": ['sel.disabled = true; if (say) say.textContent = "Saving your vote.";'],
  "pages/gamedesk.js": ['if (btn) { btn.disabled = true; btn.textContent = "Clearing…"; }'],
  "pages/pickups.js": ['btn.disabled = true; btn.setAttribute("aria-busy", "true"); btn.textContent = "Saving…"; BUSY++;']
};
Object.keys(SITES).forEach((f) => {
  const src = R("src/s2/js/" + f), miss = SITES[f].filter((s) => src.indexOf(s) < 0);
  A(f + ": its busy controls still take the native disabled, unchanged (" + SITES[f].length + ")", !miss.length, miss.map((s) => s.slice(0, 90)));
});

console.log("8. The changelog");
const CG = {}; new Function("CG", R("src/live/part3_content.js"))(CG);
const e = CG.CONTENT.rulebook.changelog.find((c) => c.version === "5.66");
A("the changelog has a 5.66 entry, dated 2026-12-17", !!e && e.dateIso === "2026-12-17", e && e.dateIso);
const words = e ? e.summary + " " + e.items.join(" ") : "";
A("it tells members a button or choice that waits on the league keeps the keyboard's place, and names where",
  /keyboard/i.test(words) && /place/i.test(words) && /Claim/.test(words) && /ballot/i.test(words) && /Save vote/.test(words) && /Clear/.test(words), words.slice(0, 300));
A("in the house style: no dashes, no code names", !DASHES.test(words) && !/S2\.|keepFocus|focusKey|focusLand|busyNote|busyLook|aria-|disabled|BODY|#page|Chromium/.test(words), words.slice(0, 300));
A("no em or en dash in the new core code or this test", !DASHES.test(busyBlock) && !DASHES.test(wiring) && !DASHES.test(land) && !DASHES.test(fs.readFileSync(__filename, "utf8")), null);

console.log(pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
