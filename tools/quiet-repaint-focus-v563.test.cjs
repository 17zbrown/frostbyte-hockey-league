/* v5.63 (2026-12-16): a live-data repaint keeps keyboard focus where the reader was. The Season 2 site's soft route (S2.route(true),
   which S2.quietRepaint runs for the pulse) replaced #page's markup and so took the focused element with it: focus fell to BODY,
   and a keyboard or screen reader user started again from the top of the page. The reviews of v5.60 found it on the Staff Desk's
   Camp list, where 10 to 27 seconds after an assignment the pulse took focus off the Assign it had just been given back to; it
   held on every page that repaints from live data. The standing rule (commissioner, 2026-08-10): "Add a seamless feel to the
   editor so you dont lose your spot on the page. This goes for everywhere across the website."
   1. Runs js/core.js's focus helpers as written (focusSel, focusKey, focusTake, focusLand, sliced) on a stand-in DOM that knows
      the browser's focus rules: the same element drawn again, the same kind of control in the row now in its place, the row,
      the innermost container still on the page, #page; never a move of focus outside #page, never over focus the page placed,
      never a scroll, a scroll box's tab stop kept, a hidden or disabled control passed over.
   2. Pins S2.route's wiring: noted before page.innerHTML, put back after the scroll, on a soft route only, and never able to
      stop the repaint; js/live.js's quiet repaint, still the soft route behind the busy guard; and S2.keepFocus, the same
      keeping for a page's own repaint in place, which the Staff Desk's swapTo uses: its reads, started by the desk's mount on
      any route more than a minute after the last, landed a moment after the pulse's repaint and dropped focus again.
   3. Pins the changelog entry, found by its version. The browser suite tools/ui/deskcamp.test.cjs drives the real page. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + more + ")" : "")); } };
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const slice = (src, from, to) => { const i = src.indexOf(from), j = src.indexOf(to, i + 1); if (i < 0 || j < 0 || src.indexOf(from, i + 1) >= 0) throw new Error("slice anchors not found once: " + from + " / " + to); return src.slice(i, j); };
const core = R("src/s2/js/core.js"), live = R("src/s2/js/live.js"), desk = R("src/s2/js/pages/desk.js");

/* ---------- a stand-in DOM: what the helpers use, by the browser's rules ----------
   Elements with attributes and children; compound selectors only (a tag, then [name] or [name="value"] parts, the value as
   CSS.escape writes it, which is all the helpers build); closest, contains, matches; focus as a browser gives it (a link with an
   href, a button not disabled, a field, a summary, or anything with a tabindex; never under [hidden], never off the page), and a
   removed focused element leaves focus on BODY, as page.innerHTML does */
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
let doc, focusCalls = [], helperCalls = [];
class El {
  constructor(tag, attrs, kids) {
    this.tagName = tag.toUpperCase(); this.attributes = []; this.children = []; this.parentElement = null;
    Object.keys(attrs || {}).forEach((k) => this.setAttribute(k, attrs[k])); (kids || []).filter(Boolean).forEach((c) => this.append(c));
  }
  get id() { return this.getAttribute("id") || ""; }
  getAttribute(n) { const a = this.attributes.find((x) => x.name === n); return a ? a.value : null; }
  hasAttribute(n) { return this.attributes.some((x) => x.name === n); }
  setAttribute(n, v) { const a = this.attributes.find((x) => x.name === n); if (a) a.value = String(v); else this.attributes.push({ name: n, value: String(v) }); }
  removeAttribute(n) { this.attributes = this.attributes.filter((x) => x.name !== n); }
  append(c) { c.parentElement = this; this.children.push(c); return c; }
  contains(o) { for (let p = o; p; p = p.parentElement) if (p === this) return true; return false; }
  get isConnected() { return doc.documentElement.contains(this); }
  all() { const out = [], walk = (e) => e.children.forEach((c) => { out.push(c); walk(c); }); walk(this); return out; }
  querySelectorAll(s) { const m = parse(s); return this.all().filter((e) => match(e, m)); }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  matches(s) { return match(this, parse(s)); }
  closest(s) { const m = parse(s); for (let p = this; p; p = p.parentElement) if (match(p, m)) return p; return null; }
  focus(o) { focusCalls.push(o); if (focusable(this)) doc.activeElement = this; }
}
const hiddenUp = (e) => { for (let p = e; p; p = p.parentElement) if (p.hasAttribute("hidden")) return true; return false; };
const focusable = (e) => e.isConnected && !hiddenUp(e) && !e.hasAttribute("disabled") &&
  (e.hasAttribute("tabindex") || /^(BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(e.tagName) || (e.tagName === "A" && e.hasAttribute("href")));
const h = (tag, attrs, ...kids) => new El(tag, attrs, kids);

/* the helpers as written, in a context whose document is the stand-in */
const ctx = { CSS: { escape: cssEscape }, Array, Math, Object, String, console: { error: (...a) => { throw new Error("console.error: " + a.join(" ")); } },
  S2: { $: (s) => (s === "#page" ? doc.getElementById("page") : null) } };
vm.createContext(ctx);
vm.runInContext(slice(core, "  function focusSel(el, full) {", "  /* soft: repaint in place and keep the scroll;"), ctx, { filename: "core.js (focus helpers)" });
/* a page: the header (outside #page) and #page holding the content */
function setup(content) {
  const body = new El("body"), html = new El("html", {}, [body]);
  doc = { documentElement: html, body, activeElement: body, getElementById: (id) => html.all().find((e) => e.id === id) || null };
  ctx.document = doc; focusCalls = [];
  const bar = body.append(h("header", { id: "navbar" }, h("button", { id: "menuBtn" }), h("span", { id: "dup" })));
  const page = body.append(h("main", { class: "page", id: "page", tabindex: "-1" }, content));
  return { page, bar };
}
/* the soft route's order: note, replace the markup (focus falls to BODY), the page's after(), put back */
function soft(page, content, after) {
  focusCalls = [];
  const k = ctx.focusKey(page);
  page.children.forEach((c) => { c.parentElement = null; }); page.children = []; [].concat(content).forEach((c) => page.append(c));
  if (!doc.documentElement.contains(doc.activeElement)) doc.activeElement = doc.body;
  if (after) after();
  if (k) { focusCalls = []; ctx.focusLand(page, k); helperCalls.push(...focusCalls); }
  return k;
}
/* the Camp list as desk.js draws it: rows keyed by data-row, a name link, and the commissioner's Assign; the ids are made up */
const P = ["00000000-0000-4000-8000-000000000501", "00000000-0000-4000-8000-000000000502", "00000000-0000-4000-8000-000000000503"];
const campRow = (pid, cm) => h("div", { class: "dk-prow dk-camprow", "data-pid": pid, "data-row": pid },
  h("a", { class: "title", href: "#/desk/person/" + pid, "data-person": pid, "data-kbd-item": "" }),
  cm === false ? null : h("button", { type: "button", class: "btn sm secondary", "data-act": "camp-assign", "data-pid": pid }));
const camp = (pids, o) => { o = o || {};
  return h("div", { class: "dk", id: "dk" }, h("section", { class: "card pad-0", id: "dkPList" },
    pids.length ? h("div", Object.assign({ class: "sbox", "data-sbox": "dkPeople-camp-", role: "region" }, o.boxTab ? { tabindex: o.boxTab } : {}),
      h("div", { class: "dk-prows", id: "dkPeopleRows", "data-kbd-list": "" }, ...pids.map((p) => (o.row ? o.row(p) : campRow(p, o.cm)))))
      : h("div", { class: "empty-state none" }, h("p", { class: "t-head" })))); };
const assign = (root, pid) => root.all().find((e) => e.getAttribute("data-act") === "camp-assign" && e.getAttribute("data-pid") === pid);
const rowOf = (root, pid) => root.all().find((e) => e.getAttribute("data-row") === pid);
const name = (e) => (e ? e.tagName + (e.id ? "#" + e.id : "") + (e.getAttribute("data-pid") ? "[" + e.getAttribute("data-pid").slice(-3) + "]" : "") : String(e));

console.log("1. The focus helpers, as written, on a stand-in page");
let W = setup(camp(P)), old = assign(W.page, P[1]);
old.focus();
soft(W.page, camp(P));
A("a pulse repaint puts focus back on the very control drawn again: the same player's Assign", doc.activeElement === assign(W.page, P[1]) && doc.activeElement !== old && !old.isConnected, name(doc.activeElement));
A("...with the same selector for the player at any position: the key is the row's data-row and the button's own data-*", (() => {
  W = setup(camp(P)); assign(W.page, P[1]).focus(); soft(W.page, camp([P[1], P[2], P[0]])); return doc.activeElement === assign(W.page, P[1]); })(), name(doc.activeElement));

W = setup(camp(P)); assign(W.page, P[1]).focus(); soft(W.page, camp([P[0], P[2]]));
A("the player left the list: focus goes to the Assign of the row now in its place (as campLand does)", doc.activeElement === assign(W.page, P[2]), name(doc.activeElement));
W = setup(camp(P)); assign(W.page, P[2]).focus(); soft(W.page, camp([P[0], P[1]]));
A("the last row left: focus goes to the Assign of the row now last", doc.activeElement === assign(W.page, P[1]), name(doc.activeElement));
W = setup(camp(P)); rowOf(W.page, P[1]).children[0].focus(); soft(W.page, camp(P));
A("the name link of a row stays focused through a repaint (its href and data-person name it)", doc.activeElement === rowOf(W.page, P[1]).children[0] && doc.activeElement.getAttribute("data-person") === P[1], name(doc.activeElement));

W = setup(camp(P)); assign(W.page, P[1]).focus(); soft(W.page, camp(P, { cm: false }));
A("the row is drawn again with no Assign (a staffer's list): focus goes to that row, made focusable, never to another kind of control",
  doc.activeElement === rowOf(W.page, P[1]) && doc.activeElement.getAttribute("tabindex") === "-1", name(doc.activeElement));
W = setup(camp(P)); assign(W.page, P[1]).focus(); soft(W.page, camp([]));
A("the list emptied: focus goes to the innermost container still on the page (the Camp section), never to BODY",
  doc.activeElement && doc.activeElement.id === "dkPList" && doc.activeElement.getAttribute("tabindex") === "-1", name(doc.activeElement));
W = setup(camp(P)); assign(W.page, P[1]).focus(); soft(W.page, h("section", { class: "page-head" }, h("p", {})));
A("nothing of the widget is left: focus goes to #page, where a visit puts it", doc.activeElement === W.page, name(doc.activeElement));

W = setup(camp(P));
const people = (pids) => camp(pids, { row: (p) => h("a", { class: "dk-prow", href: "#/desk/person/" + p, "data-person": p, "data-row": p, "data-kbd-item": "" }) });
W = setup(people(P)); rowOf(W.page, P[1]).focus(); soft(W.page, people([P[0], P[2]]));
A("a row that is itself the control (the People list's links): the row now in its place takes focus", doc.activeElement === rowOf(W.page, P[2]), name(doc.activeElement));
W = setup(people(P)); rowOf(W.page, P[1]).focus(); soft(W.page, people(P));
A("...and the same row, drawn again, keeps it", doc.activeElement === rowOf(W.page, P[1]) && doc.activeElement.tagName === "A", name(doc.activeElement));

W = setup(camp(P)); W.bar.children[0].focus();
let k = soft(W.page, camp(P));
A("focus outside #page (the header) is never noted and never moved", k === null && doc.activeElement === W.bar.children[0], name(doc.activeElement));
W = setup(camp(P)); W.page.focus(); k = soft(W.page, camp(P));
A("focus on #page itself is left alone: the repaint keeps that element", k === null && doc.activeElement === W.page, name(doc.activeElement));
W = setup(camp(P)); assign(W.page, P[1]).focus();
soft(W.page, camp(P), () => rowOf(W.page, P[0]).children[0].focus());
A("focus the page's after() placed itself stands", doc.activeElement === rowOf(W.page, P[0]).children[0], name(doc.activeElement));

const tabs = (on) => h("div", { class: "tabs", id: "tabs" }, h("button", { id: "tabA", class: on === "a" ? "on" : "" }), h("button", { id: "tabB", class: on === "b" ? "on" : "" }));
W = setup(tabs("b")); W.page.all().find((e) => e.id === "tabB").focus(); soft(W.page, tabs("a"));
A("an element with an id is found by it, whatever its classes say now", doc.activeElement && doc.activeElement.id === "tabB", name(doc.activeElement));
const strip = (on) => h("div", { id: "strip" }, h("button", { "data-tab": "x", class: on === "x" ? "on" : "" }), h("button", { "data-tab": "y", class: on === "y" ? "on" : "" }));
W = setup(strip("y")); W.page.all().find((e) => e.getAttribute("data-tab") === "y").focus(); soft(W.page, strip("x"));
A("classes carry state and are never part of the key: the data-tab names the button", doc.activeElement && doc.activeElement.getAttribute("data-tab") === "y", name(doc.activeElement));
const acts = () => h("div", { id: "acts" }, h("button", {}), h("button", {}), h("button", {}));
W = setup(acts()); W.page.all()[2].focus(); soft(W.page, acts());
A("a control nothing names keeps its place among its kind in its container", doc.activeElement === W.page.all()[2], name(doc.activeElement));
const dupe = () => h("div", { id: "wrap" }, h("button", { "data-act": "x" }));
W = setup(h("div", {}, h("span", { id: "dup" }, h("button", { "data-act": "go" })), dupe()));
W.page.all().find((e) => e.getAttribute("data-act") === "go").focus(); soft(W.page, dupe());
A("a container id the header also uses is never a landing outside #page", W.page.contains(doc.activeElement), name(doc.activeElement));

W = setup(camp(P, { boxTab: "0" })); W.page.all().find((e) => e.hasAttribute("data-sbox")).focus(); soft(W.page, camp(P));
const box = W.page.all().find((e) => e.hasAttribute("data-sbox"));
A("a scroll box focused to scroll with the keys: the new box takes focus and stays a tab stop (tabindex 0, which sbEdges keeps; -1 it would never undo)",
  doc.activeElement === box && box.getAttribute("tabindex") === "0", name(doc.activeElement) + " tabindex " + box.getAttribute("tabindex"));
W = setup(camp(P)); rowOf(W.page, P[1]).setAttribute("tabindex", "-1"); rowOf(W.page, P[1]).focus(); soft(W.page, camp(P));
A("a row the desk made focusable (landOn) is focusable again, as it was", doc.activeElement === rowOf(W.page, P[1]) && rowOf(W.page, P[1]).getAttribute("tabindex") === "-1", name(doc.activeElement));
W = setup(camp(P)); assign(W.page, P[1]).focus();
const dis = camp(P); assign(dis, P[1]).setAttribute("disabled", ""); soft(W.page, dis);
A("the control drawn again disabled: passed over for its row, and left with no stray tabindex", doc.activeElement === rowOf(W.page, P[1]) && !assign(W.page, P[1]).hasAttribute("tabindex"), name(doc.activeElement));
W = setup(camp(P)); assign(W.page, P[1]).focus();
const hid = camp(P); rowOf(hid, P[1]).setAttribute("hidden", ""); soft(W.page, hid);
A("its row drawn hidden: focus goes on to the innermost container left, never to BODY", doc.activeElement && doc.activeElement.id === "dkPeopleRows", name(doc.activeElement));
W = setup(camp(P)); assign(W.page, P[1]).focus();
k = ctx.focusKey(W.page);
A("the key names the row, the control's own data-* (no class) and the containers above the row, innermost first",
  k.row === P[1] && k.sel === 'button[data-act="camp-assign"][data-pid="' + cssEscape(P[1]) + '"]' && k.kind === 'button[data-act="camp-assign"]' && k.ids.join(",") === "dkPeopleRows,dkPList,dk" && k.ri === 1,
  JSON.stringify(k));
W = setup(camp(P)); assign(W.page, P[1]).focus();
let drew = 0;
ctx.S2.keepFocus(() => { drew++; const dk = W.page.children[0]; dk.parentElement = null; W.page.children = [camp([P[0], P[1], P[2]])]; W.page.children[0].parentElement = W.page;
  if (!doc.documentElement.contains(doc.activeElement)) doc.activeElement = doc.body; });
A("S2.keepFocus (a page's own repaint in place, the desk's swapTo) runs the draw once and keeps focus the same way", drew === 1 && doc.activeElement === assign(W.page, P[1]), name(doc.activeElement));
W = setup(camp(P)); W.bar.children[0].focus(); drew = 0;
ctx.S2.keepFocus(() => { drew++; });
A("...and never moves focus that was outside #page", drew === 1 && doc.activeElement === W.bar.children[0], name(doc.activeElement));
A("every focus the helpers gave, in every case above, passed preventScroll (the router has already kept the scroll)", helperCalls.length >= 20 && helperCalls.every((o) => o && o.preventScroll === true), JSON.stringify(helperCalls.slice(0, 5)));
A("a row or a box (a div) has no kind: no other div is ever a landing", ctx.focusSel(h("div", { "data-sbox": "k", tabindex: "0" }), false) === null && ctx.focusSel(h("div", { "data-act": "open" }), false) === 'div[data-act="open"]', null);

console.log("2. The router's wiring and the quiet repaint");
const route = slice(core, "  S2.route = function (soft, restore, moved) {", "  /* large title collapses into the bar as it scrolls under (iOS) */");
const iNote = route.indexOf("if (soft) { try { fk = focusKey(page); } catch (e) { console.error("), iDraw = route.indexOf("    page.innerHTML = html;\n"),
  iScroll = route.indexOf("    window.scrollTo(0, y);\n"), iHard = route.indexOf("    if (!soft) page.focus({ preventScroll: true });\n"),
  iLand = route.indexOf("    else if (fk) { try { focusLand(page, fk); } catch (e) { console.error(");
A("S2.route notes focus on a soft route only, just before page.innerHTML replaces the markup", iNote > 0 && iDraw > iNote && route.split("focusKey(").length === 2, [iNote, iDraw].join(" "));
A("...and puts it back after the page's after(), the charts and the scroll, as the soft route's alternative to the visit's #page focus",
  iLand > iHard && iHard > iScroll && iScroll > route.indexOf("def.after(page, r)") && iHard + "    if (!soft) page.focus({ preventScroll: true });\n".length === iLand && route.split("focusLand(").length === 2, [iScroll, iHard, iLand].join(" "));
A("a throw in either is said in the console and never stops the repaint (no silent catch)", /catch \(e\) \{ console\.error\("S2\.route: the focused element could not be noted before the repaint", e\); \}/.test(route) &&
  /catch \(e\) \{ console\.error\("S2\.route: focus could not be put back after the repaint", e\); \}/.test(route), null);
const helpers = slice(core, "  function focusSel(el, full) {", "  /* soft: repaint in place and keep the scroll;");
A("the helpers focus with preventScroll only, and never scroll (no scrollIntoView, no scrollTo)", (helpers.match(/\.focus\(/g) || []).length === 2 && (helpers.match(/\.focus\(\{ preventScroll: true \}\)/g) || []).length === 2 && !/scrollIntoView|scrollTo/.test(helpers), null);
A("plain ES5 in the shared bundle: no let, const, arrow function or class in the helpers", !/\b(let|const|class)\s|=>/.test(helpers), null);
/* v5.65 moved this anchor only: S2.keepFocus gained root (a part of the shell outside #page, the footer's door); what it asserts is unchanged */
const keep = slice(core, "  S2.keepFocus = function (draw, root) {", "  /* soft: repaint in place and keep the scroll;");
A("S2.keepFocus notes with focusKey before the draw and lands with focusLand after it, each throw logged, the draw never skipped",
  /k = focusKey\(page\); \} catch \(e\) \{ console\.error\(/.test(keep) && keep.indexOf("    draw();\n") > keep.indexOf("focusKey(page)") && keep.indexOf("focusLand(page, k)") > keep.indexOf("    draw();\n") &&
  /focusLand\(page, k\); \} catch \(e\) \{ console\.error\(/.test(keep), keep.slice(0, 200));
const swap = slice(desk, "  function swapTo(hash, push, to) {", "  function onClick(e) {");
A("the Staff Desk's swapTo keeps focus on a repaint in place (its reads landing, a layout width, a filter); a new section is a visit that focuses its name",
  /if \(push\) draw\(\); else S2\.keepFocus\(draw\);/.test(swap) && swap.indexOf("dk.outerHTML = paint(r);") > swap.indexOf("var draw = function () {") && swap.indexOf("dk.outerHTML = paint(r);") < swap.indexOf("if (push) draw(); else S2.keepFocus(draw);") &&
  /if \(push\) \{ window\.scrollTo\(0, 0\); var ph = \$\("#dkPaneH"\); if \(ph\) ph\.focus\(\{ preventScroll: true \}\);/.test(swap), null);
A("...and its reads still land through that repaint: lvRepaint calls swapTo in place, and mount starts the reads after a minute",
  slice(desk, "  function lvRepaint() {", "  function lvGate(inner) {").indexOf("    swapTo(location.hash, false);\n") > 0 && /Date\.now\(\) - LV\.at > 60000\)+ loadAll\(\)\.then\(lvRepaint\);/.test(desk), null);
const qr = slice(live, "  S2.quietRepaint = function () {", "  function armRepaint() {"), busy = slice(live, "  S2.busy = function () {", "  S2.quietRepaint = function () {");
A("the pulse's quiet repaint is the soft route, so it keeps focus too", /S2\.route\(true\);/.test(qr) && /if \(S2\.busy\(\)\) \{ owedRepaint = true; armRepaint\(\); return; \}/.test(qr), null);
A("...and still waits while a field has focus, a sheet or the palette is open, or the phone menu is open", /tn === "INPUT" \|\| tn === "TEXTAREA" \|\| tn === "SELECT"/.test(busy) && /S2\.layer\.top\(\)/.test(busy) && /menu-open/.test(busy), null);
A("the comments carry the version and quote the commissioner's standing rule", /v5\.63: a soft route keeps the reader's place for the keyboard/.test(core) && core.indexOf("This goes for\n     everywhere across the website.") > 0, null);
A("no em or en dash in the new code or this test", !DASHES.test(helpers) && !DASHES.test(fs.readFileSync(__filename, "utf8")), null);

console.log("3. The changelog");
const CG = {}; new Function("CG", R("src/live/part3_content.js"))(CG);
const rb = CG.CONTENT.rulebook, e = rb.changelog.find((c) => c.version === "5.63");
A("the changelog has a 5.63 entry, dated 2026-12-16", !!e && e.dateIso === "2026-12-16", e && e.dateIso);
const words = e ? e.summary + " " + e.items.join(" ") : "";
A("it says, for members, that a page updating by itself keeps the keyboard's place", /keyboard/i.test(words) && /screen reader/i.test(words) && /updat/i.test(words), words.slice(0, 300));
A("in the house style: no dashes, no code names", !DASHES.test(words) && !/S2\.|focusKey|focusLand|innerHTML|quietRepaint|#page/.test(words), words.slice(0, 300));

console.log(pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
