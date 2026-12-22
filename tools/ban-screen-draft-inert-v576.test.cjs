/* v5.76 (2026-12-17): the Season 2 ban screen (js/live.js banScreen, #banScreen on the body) after v5.71, which kept the
   keyboard's place through its redraws and left two faults. The standing rule (commissioner, 2026-08-10): "Add a seamless
   feel to the editor so you dont lose your spot on the page. This goes for everywhere across the website."
   1. A redraw wiped an appeal being typed: the grounds edited, or a read of them that failed, while the member wrote drew
      the screen again, and the form came back closed and empty. banScreen, run as written with js/core.js's S2.keepFocus,
      now keeps the words for the member they are for: the form drawn again open with them, the caret where it was and focus
      back in it; kept through a draw with no form; never shown to another member; dropped once filed or when the screen
      goes. Counterfactual: v5.71's banScreen, rebuilt from this one, loses them.
   2. Tab walked out of the screen into the site behind it: only an open sheet made #app inert. js/core.js syncLayers, run
      as written, now puts #app, every layer and the toasts to sleep while the screen is up, and decides it again when the
      screen goes (a sheet still open keeps #app inert). Counterfactual: v5.71's banScreen with v5.73's syncLayers.
   3. Pins the wiring, the stand-ins the v5.57 harness needed, and the changelog entry, found by its version. The browser
      suite tools/ui/live.test.cjs drives the real screen (its v5.76 checks). */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more == null ? "" : "  (" + (typeof more === "string" ? more : JSON.stringify(more)) + ")")); } };
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const STRICT = "\"use strict\";\n";
const slice = (src, from, to) => { const i = src.indexOf(from), j = src.indexOf(to, i + 1); if (i < 0 || j < 0 || src.indexOf(from, i + 1) >= 0) throw new Error("slice anchors not found once: " + from + " / " + to); return src.slice(i, j); };
const once = (src, s) => src.split(s).length === 2;
const swap = (src, from, to) => { if (!once(src, from)) throw new Error("not found once, so the counterfactual is not the old code: " + from.slice(0, 90)); return src.split(from).join(to); };
const core = R("src/s2/js/core.js"), live = R("src/s2/js/live.js");

/* ---------- a stand-in DOM, as in tools/focus-keep-rest-v571.test.cjs (the browser's selectors: tag, #id, .class,
   [attr], [attr="v"] and a descendant chain), with what the ban screen writes: innerHTML parsed from its markup (a tag
   parser for the well formed markup the screen draws, its entities included), a textarea's value and selection (a value
   set moves the caret to the end, as a browser's does), hidden and disabled as properties, dataset, style, inert, events,
   and the browser's focus rules (hidden, disabled, inert or detached takes no focus; detached focus falls to BODY) ---------- */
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
function parse(sel) {   /* a descendant chain, split on the spaces outside brackets and quotes */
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
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" }, deent = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m, k) => ENT[k]);
/* the markup the screen draws: elements with double quoted or bare attributes, text and the five entities S2.esc writes;
   anything else is refused, never guessed */
function parseHtml(s) {
  const top = new El("div"), stack = [top], re = /<\/([a-z][a-z0-9]*)>|<([a-z][a-z0-9]*)((?:\s+[a-z][a-z-]*(?:="[^"]*")?)*)\s*>|([^<]+)/y; let i = 0, m;
  while (i < s.length) {
    re.lastIndex = i; m = re.exec(s);
    if (!m) throw new Error("stand-in DOM: markup not understood at: " + s.slice(i, i + 60));
    i = re.lastIndex;
    const cur = stack[stack.length - 1];
    if (m[1]) { if (cur.tagName !== m[1].toUpperCase() || stack.length < 2) throw new Error("stand-in DOM: </" + m[1] + "> closes " + cur.tagName); stack.pop(); }
    else if (m[2]) { const e = new El(m[2]), ar = /([a-z][a-z-]*)(?:="([^"]*)")?/g; let a; while ((a = ar.exec(m[3]))) e.setAttribute(a[1], a[2] == null ? "" : deent(a[2])); cur.append(e); stack.push(e); }
    else cur.text += deent(m[4]);
  }
  if (stack.length !== 1) throw new Error("stand-in DOM: unclosed " + stack[stack.length - 1].tagName);
  const kids = top.children.slice(); kids.forEach((k) => { k.parentElement = null; }); top.children = [];
  if (top.text.trim()) throw new Error("stand-in DOM: text outside any element: " + top.text);
  return kids;
}
let doc, focusCalls = [];
class El {
  constructor(tag, attrs, kids) {
    this.tagName = tag.toUpperCase(); this.attributes = []; this.children = []; this.parentElement = null; this.text = "";
    this.dataset = {}; this.style = {}; this.inert = false; this.L = {}; this.val = null; this.sel = [0, 0];
    Object.keys(attrs || {}).forEach((k) => this.setAttribute(k, attrs[k]));
    (kids || []).filter((c) => c != null && c !== false).forEach((c) => { if (typeof c === "string") this.text += c; else this.append(c); });
  }
  get id() { return this.getAttribute("id") || ""; }
  set id(v) { this.setAttribute("id", v); }
  get hidden() { return this.hasAttribute("hidden"); }
  set hidden(v) { if (v) this.setAttribute("hidden", ""); else this.removeAttribute("hidden"); }
  get disabled() { return this.hasAttribute("disabled"); }
  set disabled(v) { if (v) this.setAttribute("disabled", ""); else this.removeAttribute("disabled"); }
  get value() { return this.val == null ? this.text : this.val; }
  set value(v) { this.val = String(v); this.sel = [this.val.length, this.val.length]; }   /* the caret goes to the end */
  get selectionStart() { return this.sel[0]; }
  get selectionEnd() { return this.sel[1]; }
  setSelectionRange(a, b) { const n = this.value.length; a = Math.min(a, n); this.sel = [a, Math.max(a, Math.min(b, n))]; }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(""); }
  set textContent(v) { this.setKids([]); this.text = String(v); }
  get parentNode() { return this.parentElement; }
  get firstElementChild() { return this.children[0] || null; }
  set innerHTML(s) { this.setKids(parseHtml(String(s))); }
  get classList() {
    const e = this, list = () => (e.getAttribute("class") || "").split(/\s+/).filter(Boolean);
    return { contains: (c) => list().indexOf(c) >= 0, toggle: (c, on) => { const l = list().filter((x) => x !== c); if (on) l.push(c); e.setAttribute("class", l.join(" ")); return !!on; } };
  }
  getAttribute(n) { const a = this.attributes.find((x) => x.name === n); return a ? a.value : null; }
  hasAttribute(n) { return this.attributes.some((x) => x.name === n); }
  setAttribute(n, v) { const a = this.attributes.find((x) => x.name === n); if (a) a.value = String(v); else this.attributes.push({ name: n, value: String(v) }); }
  removeAttribute(n) { this.attributes = this.attributes.filter((x) => x.name !== n); }
  append(c) { if (c.parentElement) c.parentElement.children.splice(c.parentElement.children.indexOf(c), 1); c.parentElement = this; this.children.push(c); return c; }
  appendChild(c) { return this.append(c); }
  setKids(kids) { this.children.forEach((c) => { c.parentElement = null; }); this.children = []; this.text = ""; kids.forEach((c) => this.append(c)); dropped(); }
  remove() { const p = this.parentElement; if (p) { p.children.splice(p.children.indexOf(this), 1); this.parentElement = null; } dropped(); }
  contains(o) { for (let p = o; p; p = p.parentElement) if (p === this) return true; return false; }
  get isConnected() { return doc.documentElement.contains(this); }
  all() { const out = [], walk = (e) => e.children.forEach((c) => { out.push(c); walk(c); }); walk(this); return out; }
  querySelectorAll(s) { const ch = parse(s); return this.all().filter((e) => match(e, ch)); }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  matches(s) { return s === ":disabled" ? this.hasAttribute("disabled") : match(this, parse(s)); }
  closest(s) { const ch = parse(s); for (let p = this; p; p = p.parentElement) if (match(p, ch)) return p; return null; }
  addEventListener(t, f) { (this.L[t] = this.L[t] || []).push(f); }
  fire(t) { (this.L[t] || []).slice().forEach((f) => f({ type: t, target: this })); }
  focus(o) { focusCalls.push(o); if (focusable(this)) doc.activeElement = this; }   /* the selection a field holds stays, as a browser keeps it */
}
const dropped = () => { if (!doc.documentElement.contains(doc.activeElement)) doc.activeElement = doc.body; };
const up = (e, f) => { for (let p = e; p; p = p.parentElement) if (f(p)) return true; return false; };
const focusable = (e) => e.isConnected && !up(e, (p) => p.hasAttribute("hidden") || p.inert) && !e.hasAttribute("disabled") &&
  (e.hasAttribute("tabindex") || /^(BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(e.tagName) || (e.tagName === "A" && e.hasAttribute("href")));
/* the stops Tab and Shift+Tab walk, in the page's order: focusable and no negative tabindex */
const tabStops = () => doc.documentElement.all().filter((e) => focusable(e) && !(+e.getAttribute("tabindex") < 0));
/* Chromium's focus fixup: focus on what became inert or disabled goes to BODY (by the next frame) */
const fixup = () => { const a = doc.activeElement; if (a !== doc.body && !focusable(a)) doc.activeElement = doc.body; };
const h = (tag, attrs, ...kids) => new El(tag, attrs, kids);
const put = (el) => { if (!focusable(el)) throw new Error("the test focused what cannot take focus: " + el.tagName); doc.activeElement = el; };
const name = (e) => (e ? e.tagName + (e.id ? "#" + e.id : "") + (e.getAttribute && e.getAttribute("href") ? "[" + e.getAttribute("href") + "]" : "") : String(e));
const $ = (id) => doc.getElementById(id);
const tick = () => new Promise((r) => setImmediate(r));

/* ---------- the code under test, as written ---------- */
/* js/core.js: S2.esc; the overlay stack (layers, syncLayers, S2.layer); the focus helpers and S2.keepFocus */
const ESC = slice(core, "  S2.esc = function (s) {", "\n");
const LAYERS = slice(core, "  var layers = [], leaving = [];", "\n  /* ---------- sheet: bottom sheet on phones");
const FOCUS = slice(core, "  function focusSel(el, full) {", "  /* soft: repaint in place and keep the scroll;");
/* js/live.js: the ban screen, its state included (banAppealFiled, banDraft) */
const BAN = live.slice(live.indexOf("  var banAppealFiled = false;"), live.indexOf("\n  }\n", live.indexOf("  function banScreen() {")) + 4);
A("the harness finds the screen, the overlay stack and the focus helpers where it reads them", once(live, "  var banAppealFiled = false;") && once(live, "  function banScreen() {")
  && /var banDraft = null;/.test(BAN) && /\n  function banScreen\(\) \{[\s\S]*\n  \}$/.test(BAN) && /function syncLayers\(\) \{/.test(LAYERS) && /S2\.layer = \{/.test(LAYERS) && /S2\.keepFocus = function/.test(FOCUS));

/* v5.73's syncLayers, before the ban screen was part of it */
const NEW_SYNC = ['    var app = document.getElementById("app"), on = layers.length > 0, ban = !!document.getElementById("banScreen"), toasts = S2.$(".toast-root");\n    if (app) app.inert = on || ban;\n    if (toasts) toasts.inert = ban;\n',
  "    layers.forEach(function (l, i) { l.el.inert = ban || i < layers.length - 1; });\n"];
const OLD_SYNC = ['    var app = document.getElementById("app"), on = layers.length > 0;\n    if (app) app.inert = on;\n', "    layers.forEach(function (l, i) { l.el.inert = i < layers.length - 1; });\n"];
const LAYERS_573 = swap(swap(LAYERS, NEW_SYNC[0], OLD_SYNC[0]), NEW_SYNC[1], OLD_SYNC[1]);
/* v5.71's banScreen, rebuilt from this one: each v5.76 line swapped back for the line it replaced (each found exactly once) */
const BAN_571 = [
  ["    if (!on) { banDraft = null; if (el) { el.remove(); S2.layer.sync(); } return; }", "    if (!on) { if (el) el.remove(); return; }"],
  ["document.body.appendChild(el); S2.layer.sync(); }", "document.body.appendChild(el); }"],
  ["    if (banDraft && banDraft.who !== pid) banDraft = null;\n    var draft = banDraft, was = S2.$(\"#banAppealWhy\", el);\n    if (draft && was) draft.at = [was.selectionStart, was.selectionEnd];\n", ""],
  ["style=\"text-align:left;margin:16px 0\"' + (draft ? \"\" : \" hidden\") + '><label", "style=\"text-align:left;margin:16px 0\" hidden><label"],
  ["style=\"margin-right:8px\"' + (draft ? \" hidden\" : \"\") + \">Appeal the expulsion</button>\")", "style=\"margin-right:8px\">Appeal the expulsion</button>')"],
  ["    var field = S2.$(\"#banAppealWhy\", el);\n    if (field && draft) { field.value = draft.why; if (draft.at) field.setSelectionRange(draft.at[0], draft.at[1]); }\n", ""],
  ["banDraft = { who: pid, why: \"\" }; box.hidden = false;", "box.hidden = false;"],
  ["    if (field) field.addEventListener(\"input\", function () { banDraft = { who: pid, why: field.value }; });\n", ""],
  ["banAppealFiled = pid; if (banDraft && banDraft.who === pid) banDraft = null; banScreen();", "banAppealFiled = pid; banScreen();"]
].reduce((s, x) => swap(s, x[0], x[1]), BAN);
A("...and rebuilds v5.71's screen and v5.73's overlay stack from them for the counterfactuals (each v5.76 line found once)",
  !/banDraft = \{|banDraft = null;\s*banScreen|S2\.layer\.sync\(\)|field\.|draft \?/.test(BAN_571) && !/ban \|\||toasts\.inert/.test(LAYERS_573));

function mkCtx(o) {
  o = o || {};
  const c = { CSS: { escape: cssEscape }, Array, Math, Object, String, JSON, Promise, errors: [], sent: [], answer: null, read: null,
    S2: { $: (s, r) => (r || doc.documentElement).querySelector(s), session: { profileId: "ME" }, parse: () => ({ name: "today" }), drawnFor: () => null, nav: { close() {} },
      signOut() {}, ensureSb: () => ({}) },
    A: { profile: null } };
  c.S2.write = (rpc, args, opts) => { c.sent.push([rpc, args.row.profile_id, args.row.type, args.row.details, opts && opts.as].join("|")); return c.answer; };
  c.banFacts = (sb, uid, p) => c.read(p);   /* js/live.js banFacts: the grounds and the appeal read again (Try again) */
  c.console = { error: (...a) => { c.errors.push(a.map((x) => (x && x.message) || String(x)).join(" ")); }, warn() {} };
  vm.createContext(c);
  vm.runInContext(ESC, c, { filename: "core.js (S2.esc)" });
  vm.runInContext(STRICT + (o.layers || LAYERS) + "\n" + FOCUS, c, { filename: "core.js (the overlay stack, the focus helpers, S2.keepFocus)" });
  vm.runInContext(STRICT + (o.ban || BAN), c, { filename: "live.js (banScreen)" });
  return c;
}
/* the site as S2.boot leaves it: #app (the skip link, the header, #page with a control) and the toasts, one holding an Undo */
function page(c) {
  const body = new El("body"), html = new El("html", {}, [body]);
  doc = { documentElement: html, body, activeElement: body, getElementById: (id) => html.all().find((e) => e.id === id) || null, createElement: (t) => new El(t) };
  c.document = doc;
  body.append(h("div", { id: "app", class: "shell" }, h("a", { class: "skip-link", href: "#page" }, "Skip to content"),
    h("header", { id: "navbar" }, h("a", { class: "brand", href: "#/today" }, "CGHL"), h("a", { href: "#/games" }, "Games")),
    h("main", { id: "page", tabindex: "-1" }, h("button", { type: "button", "data-act": "save" }, "Save"))));
  body.append(h("div", { class: "toast-root" }, h("div", { class: "toast-lane", role: "status" }, h("div", { class: "toast" }, h("span", {}, "Removed"), h("button", { type: "button", class: "toast-act" }, "Undo")))));
  return { app: $("app"), toasts: doc.documentElement.querySelector(".toast-root") };
}
const banned = (id, reason, more) => Object.assign({ id, banned: true, ban_reason: reason, ban_appeal: null, ban_read_failed: false }, more || {});
const GROUNDS = "Conduct (Rule 7.1).", WORDS = "The record has a factual error: I was not in that game, and the box score shows it.";
/* the member presses Appeal the expulsion, writes, and puts the caret back inside the words (from 4 to 10) */
function write(c, words) {
  $("banAppealOpen").fire("click");
  const f = $("banAppealWhy"); f.value = words || WORDS; f.fire("input"); f.setSelectionRange(4, 10);
  return f;
}
const formOpen = () => !!$("banAppeal") && !$("banAppeal").hidden && !!$("banAppealOpen") && $("banAppealOpen").hidden;
const formShut = () => !!$("banAppeal") && $("banAppeal").hidden && !!$("banAppealOpen") && !$("banAppealOpen").hidden && $("banAppealWhy").value === "";

(async () => {
  console.log("1. A typed appeal is kept through the screen drawn again (js/live.js banScreen and js/core.js S2.keepFocus, as written)");
  let c = mkCtx(); page(c);
  c.A.profile = banned("ME", GROUNDS); c.banScreen();
  A("the screen draws the appeal's door closed: Appeal the expulsion, the form hidden", formShut() && /access has been revoked/.test($("banScreen").textContent));
  let f = write(c);
  A("Appeal the expulsion opens the form and puts focus in it, and what the member writes is kept for them (banDraft)",
    formOpen() && doc.activeElement === f && c.banDraft && c.banDraft.who === "ME" && c.banDraft.why === WORDS, c.banDraft);
  /* the commissioner edits the grounds while the member writes: a re-read (js/live.js apply) draws the screen again */
  c.A.profile = banned("ME", "Conduct (Rule 7.1), as edited by the commissioner."); c.banScreen();
  let f2 = $("banAppealWhy");
  A("the grounds edited while the member writes: the screen is drawn again with the new grounds, and the form comes back open with every word, the caret where it was (4 to 10) and focus back in it",
    f2 !== f && !f.isConnected && /as edited/.test($("banGrounds").textContent) && formOpen() && f2.value === WORDS && f2.selectionStart === 4 && f2.selectionEnd === 10 && doc.activeElement === f2,
    { value: f2 && f2.value, sel: f2 && [f2.selectionStart, f2.selectionEnd], at: name(doc.activeElement), open: formOpen() });
  /* the same with v5.71's banScreen */
  let o = mkCtx({ ban: BAN_571 }); page(o);
  o.A.profile = banned("ME", GROUNDS); o.banScreen(); f = write(o);
  o.A.profile = banned("ME", "Conduct (Rule 7.1), as edited by the commissioner."); o.banScreen();
  f2 = $("banAppealWhy");
  A("...with v5.71's screen, the same redraw closed the form and came back empty, and focus could not go back into it (it landed on the screen itself)",
    formShut() && doc.activeElement === $("banScreen"), { value: f2.value, at: name(doc.activeElement) });

  /* a re-read that fails while the member writes: the screen says so, with Try again, and has no form until it works */
  c = mkCtx(); page(c); c.A.profile = banned("ME", GROUNDS); c.banScreen(); write(c);
  c.A.profile = banned("ME", null, { ban_read_failed: true }); c.banScreen();
  A("a read of the grounds that fails while the member writes draws the screen with Try again and no form, and the words wait (banDraft)",
    !$("banAppealWhy") && !!$("banRetry") && !!c.banDraft && c.banDraft.why === WORDS, { draft: c.banDraft, text: $("banScreen").textContent });
  c.read = (p) => { p.ban_reason = GROUNDS; p.ban_read_failed = false; return Promise.resolve(p); };
  $("banRetry").fire("click"); await tick();
  f2 = $("banAppealWhy");
  A("...and once Try again reads the grounds, the form is drawn open again with every word and the caret where it was",
    !!f2 && formOpen() && f2.value === WORDS && f2.selectionStart === 4 && f2.selectionEnd === 10 && /Rule 7\.1/.test($("banGrounds").textContent), { value: f2 && f2.value, sel: f2 && [f2.selectionStart, f2.selectionEnd] });

  /* another member signs in on this browser (no sign-out between), and is expelled too */
  c = mkCtx(); page(c); c.A.profile = banned("ME", GROUNDS); c.banScreen(); write(c);
  c.A.profile = banned("B", "Abuse of staff (Rule 7.1)."); c.banScreen();
  A("drawn for another member, the screen never shows the last member's words: their door is closed and their form empty, and the words are dropped",
    formShut() && c.banDraft === null && /Abuse of staff/.test($("banGrounds").textContent), c.banDraft);
  c.A.profile = banned("ME", GROUNDS); c.banScreen();
  A("...and the last member, back on this browser, starts from a closed, empty form", formShut());

  /* the screen goes: a sign-out (no profile), or the ban lifted */
  c = mkCtx(); page(c); c.A.profile = banned("ME", GROUNDS); c.banScreen(); write(c);
  c.A.profile = null; c.banScreen();
  A("a sign-out takes the screen off the page and the words with it", !$("banScreen") && c.banDraft === null, c.banDraft);
  c.A.profile = banned("ME", GROUNDS); c.banScreen();
  A("...signed in again, the form is closed and empty", formShut());
  c.A.profile = banned("ME", GROUNDS); write(c); c.A.profile = { id: "ME", banned: false }; c.banScreen();
  A("the ban lifted takes the screen and the words too", !$("banScreen") && c.banDraft === null, c.banDraft);

  /* filed: Send the appeal, answered */
  c = mkCtx(); page(c); c.A.profile = banned("ME", GROUNDS); c.banScreen(); write(c);
  c.answer = Promise.resolve({ data: [{ id: "6a1d0d6e-0000-4000-8000-0000000000aa" }] });
  $("banAppealSend").fire("click"); await tick();
  A("Send the appeal files the words as written, for the member the screen was drawn for (the row and opts.as)",
    c.sent.length === 1 && c.sent[0] === "action_requests.insert|ME|appeal|" + WORDS + "|ME", c.sent);
  A("...and once it is filed, the note takes the form's place and the words are dropped", !!$("banAppealDone") && /is filed/.test($("banAppeal").textContent) && c.banDraft === null, c.banDraft);
  /* a filing answered after another member's screen is drawn (it went out before the change of member, so the door let it
     through): it drops only its own member's words. v6.15: banAppealFiled is the id of the member who filed, so the new
     member's screen does not say an appeal is filed (it named no member, and said so to whoever was on screen) */
  c = mkCtx(); page(c); c.A.profile = banned("ME", GROUNDS); c.banScreen(); write(c);
  let answer; c.answer = new Promise((r) => { answer = r; });
  $("banAppealSend").fire("click");
  c.A.profile = banned("B", "Abuse of staff (Rule 7.1)."); c.banScreen(); write(c, "B's own grounds, in a sentence or two.");
  answer({ data: [{ id: "6a1d0d6e-0000-4000-8000-0000000000ab" }] }); await tick();
  A("a filing answered after another member's screen was drawn drops only the sender's words: the words kept are the new member's",
    !!c.banDraft && c.banDraft.who === "B" && c.banDraft.why === "B's own grounds, in a sentence or two.", c.banDraft);
  A("...and the new member is not told an appeal is filed: their form is still open with their words (v6.15)",
    !$("banAppealDone") && !!$("banAppealWhy") && $("banAppealWhy").value === "B's own grounds, in a sentence or two." && !$("banAppeal").hidden, $("banScreen").textContent);
  /* a second expelled member on the same tab, after the first one filed: the door, never the first member's note */
  c = mkCtx(); page(c); c.A.profile = banned("ME", GROUNDS); c.banScreen(); write(c);
  c.answer = Promise.resolve({ data: [{ id: "6a1d0d6e-0000-4000-8000-0000000000ac" }] });
  $("banAppealSend").fire("click"); await tick();
  c.A.profile = banned("B", "Abuse of staff (Rule 7.1)."); c.banScreen();
  A("a second expelled member on the same tab reads the appeal door, not the first member's filed note (v6.15)",
    !$("banAppealDone") && !!$("banAppealOpen") && !$("banAppealOpen").hidden, $("banScreen").textContent);
  A("none of these reported an error", !c.errors.length && !o.errors.length, c.errors.concat(o.errors));

  console.log("2. Tab stays on the screen: the site behind it is inert (js/core.js syncLayers and S2.layer, as written)");
  c = mkCtx(); let pg = page(c);
  A("before any ban the site's own controls are tab stops", tabStops().some((e) => pg.app.contains(e)) && !pg.app.inert, tabStops().map(name));
  put($("page").querySelector("button"));   /* the member is on the page when the ban lands (a re-read, js/live.js apply) */
  c.A.profile = banned("ME", GROUNDS); c.banScreen(); fixup();
  let scr = $("banScreen");
  A("with the screen up, #app and the toasts are inert, every tab stop is on the screen, and focus left behind falls off the site (to BODY, where the next Tab enters the screen)",
    pg.app.inert && pg.toasts.inert && tabStops().length >= 2 && tabStops().every((e) => scr.contains(e)) && doc.activeElement === doc.body, { stops: tabStops().map(name), at: name(doc.activeElement) });
  /* the same with v5.71's screen and v5.73's overlay stack */
  o = mkCtx({ ban: BAN_571, layers: LAYERS_573 }); pg = page(o);
  o.A.profile = banned("ME", GROUNDS); o.banScreen();
  A("...with v5.71's screen, #app stayed awake: Tab walked from the screen into the site behind it, and into the toast's Undo, none of them visible",
    !pg.app.inert && tabStops().some((e) => pg.app.contains(e)) && tabStops().some((e) => pg.toasts.contains(e)), tabStops().map(name));

  /* a sheet open when the ban lands (its window, as S2.sheet pushes it) */
  c = mkCtx(); pg = page(c);
  const sheet = (cc) => { const el = doc.body.append(h("section", { class: "sheet", role: "dialog" }, h("button", { type: "button", "data-close": "" }, "Close"))); const l = { el, close() { cc.S2.layer.pop(l); el.remove(); } }; cc.S2.layer.push(l); return l; };
  let sh = sheet(c);
  A("a sheet open: #app is inert under it and the sheet is not, as before", pg.app.inert && !sh.el.inert && !pg.toasts.inert);
  c.A.profile = banned("ME", GROUNDS); c.banScreen(); scr = $("banScreen");
  A("the ban lands with a sheet open: the sheet is inert under the screen too, and every tab stop is on the screen", sh.el.inert && pg.app.inert && pg.toasts.inert && tabStops().every((e) => scr.contains(e)), tabStops().map(name));
  sh.close();   /* Escape or a change of page closes it under the screen (S2.layer.pop runs syncLayers) */
  A("...a sheet closed under the screen leaves the site asleep: one place decides #app's inert, with the screen in view", pg.app.inert && pg.toasts.inert && tabStops().every((e) => scr.contains(e)), tabStops().map(name));
  c.A.profile = { id: "ME", banned: false }; c.banScreen();
  A("the ban lifted: the screen goes and the site wakes (#app and the toasts, its controls tab stops again)", !$("banScreen") && !pg.app.inert && !pg.toasts.inert && tabStops().some((e) => pg.app.contains(e)), tabStops().map(name));
  c = mkCtx(); pg = page(c); c.A.profile = banned("ME", GROUNDS); c.banScreen(); sh = sheet(c);
  A("a sheet opened over the site while the screen is up is inert from the start", sh.el.inert && pg.app.inert);
  c.A.profile = null; c.banScreen();
  A("the screen going while a sheet is still open (a sign-out) leaves #app inert under the sheet, and wakes the sheet and the toasts", !$("banScreen") && pg.app.inert && !sh.el.inert && !pg.toasts.inert);
  sh.close();
  A("...and the sheet closed, the site is awake", !pg.app.inert && !pg.toasts.inert);
  A("none of these reported an error", !c.errors.length && !o.errors.length, c.errors.concat(o.errors));
  A("every focus the helpers gave passed preventScroll (a redraw never scrolls the member)", focusCalls.filter((x) => x !== undefined).every((x) => x && x.preventScroll === true), focusCalls.filter((x) => !x || x.preventScroll !== true).length);

  console.log("3. The wiring");
  const CORE_PINS = [NEW_SYNC[0], NEW_SYNC[1], "    sync: function () { syncLayers(); },\n"];
  const LIVE_PINS = [
    "  var banDraft = null;\n",
    "    if (!on) { banDraft = null; if (el) { el.remove(); S2.layer.sync(); } return; }",
    "document.body.appendChild(el); S2.layer.sync(); }",
    "    if (banDraft && banDraft.who !== pid) banDraft = null;\n    var draft = banDraft, was = S2.$(\"#banAppealWhy\", el);\n    if (draft && was) draft.at = [was.selectionStart, was.selectionEnd];\n",
    "    S2.keepFocus(function () { el.innerHTML = html; }, el);\n    var field = S2.$(\"#banAppealWhy\", el);\n    if (field && draft) { field.value = draft.why; if (draft.at) field.setSelectionRange(draft.at[0], draft.at[1]); }\n",
    "    if (field) field.addEventListener(\"input\", function () { banDraft = { who: pid, why: field.value }; });\n"];
  const miss = CORE_PINS.filter((s) => !once(core, s)).concat(LIVE_PINS.filter((s) => !once(live, s)));
  A("core.js and live.js carry each v5.76 line once, and the old forms are gone", !miss.length && core.indexOf("    if (app) app.inert = on;\n") < 0 && live.indexOf("if (!on) { if (el) el.remove(); return; }") < 0
    && live.indexOf("margin:16px 0\" hidden><label") < 0, miss.map((s) => s.slice(0, 90)));
  /* #app's inert is set in one place in the whole Season 2 site: syncLayers */
  const s2 = ["src/s2/js", "src/s2/js/pages"].map((d) => fs.readdirSync(path.join(root, d)).filter((f) => /\.js$/.test(f)).map((f) => R(d + "/" + f)).join("\n")).join("\n");
  A("#app is made inert in one place in the Season 2 site (syncLayers), and the screen asks it to decide again when it comes up and when it goes",
    (s2.match(/app\.inert = /g) || []).length === 1 && (live.match(/S2\.layer\.sync\(\);/g) || []).length === 2 && (s2.match(/S2\.layer\.sync\(\)/g) || []).length === 2, (s2.match(/app\.inert = /g) || []).length);
  const v557 = R("tools/inbox-read-hide-v557.test.cjs");
  A("the v5.57 harness that runs banScreen has an S2.layer.sync stand-in, and its sheet page's getElementById answers by id (it answered #app for any id, so #banScreen read as up)",
    v557.indexOf("          layer: { sync() {} },") > 0 && v557.indexOf("getElementById: (id) => (id === \"app\" ? app : null) };") > 0 && v557.indexOf("getElementById: () => app };") < 0);
  const notes = [core, live].map((s) => (s.match(/\/\* v5\.76: [\s\S]*?\*\//g) || []).join("\n")).join("\n");
  A("each v5.76 comment says why, in the house style (no em or en dash, no spaced hyphen), and this test has no dash",
    (notes.match(/\/\* v5\.76: /g) || []).length >= 4 && notes.length > 1200 && !DASHES.test(notes) && !/ - /.test(notes) && !DASHES.test(fs.readFileSync(__filename, "utf8")), notes.length);
  const es5 = (s) => !/(^|[;{(\s])(let|const|class)\s+[A-Za-z_$]/m.test(s) && !/=>/.test(s) && !/`/.test(s);
  A("the code v5.76 wrote stays ES5 (var and function, no let, const, arrow or template)", es5(BAN) && es5(LAYERS), null);

  console.log("4. The changelog");
  const CG = {}; new Function("CG", R("src/live/part3_content.js"))(CG);
  const e = CG.CONTENT.rulebook.changelog.find((x) => x.version === "5.76");
  A("the changelog has a 5.76 entry, dated 2026-12-17", !!e && e.dateIso === "2026-12-17", e && e.dateIso);
  const words = e ? e.summary + " " + e.items.join(" ") : "";
  A("it tells members the ban screen keeps an appeal being written, and that the keyboard stays on the screen", /ban screen/i.test(words) && /appeal/i.test(words) && /keep/i.test(words) && /keyboard|Tab/.test(words), words.slice(0, 300));
  A("in the house style: no dashes, no spaced hyphen, no code names", !DASHES.test(words) && !/ - /.test(words) && !/S2\.|keepFocus|syncLayers|banDraft|banScreen|inert|#app|BODY|innerHTML/.test(words), words.slice(0, 300));

  console.log(pass + " passed, " + fail + " failed");
  if (fail) process.exit(1);
})().catch((e) => { console.log("FAIL the test threw: " + (e && e.stack)); process.exit(1); });
