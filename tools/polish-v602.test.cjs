/* v6.02 (2026-12-22): the polish package from the full audit (areas 1b and 2), stylesheets only. The commissioner:
   "Make any changes you need without asking unless it is a large scale change, addition, or reduction."
   What it pins, each one a hole the audit found open:
   - Reduce Motion took every press away (each is the scale property) and about 30 controls had nothing in its place. The
     kit dims every control now, and a page press that sets its own opacity dims by name.
   - Links with no class, and 14 named links, gave a finger nothing on touch-down (the kit turns the tap flash off).
   - The phone breakpoint was 429 in eight rules and 430 in four. Labels stood at 10px, under the 11px floor.
   - The red line under a form, the checkbox and the Clinched flag were each declared several times.
   No rule of the league changed, and no script: this reads src/s2/css only (and core.js for the sheet's close timer).
   Run: node tools/polish-v602.test.cjs */
const fs = require("fs"), path = require("path");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 400))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const DIR = "src/s2/css";
const FILES = fs.readdirSync(path.join(ROOT, DIR)).filter((f) => /\.css$/.test(f)).sort();
const CSS = {}; FILES.forEach((f) => { CSS[f] = R(DIR + "/" + f); });
const bare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");

/* every style rule of a sheet with the at-rules around it: [{ sel, body, at: ["@media (...)"] }]. Keyframes are skipped */
function rules(src) {
  const s = bare(src), out = [], at = [];
  let i = 0, start = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "{") {
      const head = s.slice(start, i).trim();
      if (head[0] === "@") {
        if (/^@(-webkit-)?keyframes/.test(head)) { let d = 1; i++; while (i < s.length && d) { if (s[i] === "{") d++; else if (s[i] === "}") d--; i++; } start = i; continue; }
        at.push(head); i++; start = i; continue;
      }
      const end = s.indexOf("}", i);
      out.push({ sel: head, body: s.slice(i + 1, end).trim(), at: at.slice() });
      i = end + 1; start = i; continue;
    }
    if (c === "}") { at.pop(); i++; start = i; continue; }
    i++;
  }
  return out;
}
const ALL = []; FILES.forEach((f) => rules(CSS[f]).forEach((r) => { r.file = f; ALL.push(r); }));
const parts = (sel) => sel.split(",").map((x) => x.trim()).filter(Boolean);
const reduced = (r) => r.at.some((a) => /prefers-reduced-motion:\s*reduce/.test(a));
const find = (file, sel) => ALL.filter((r) => r.file === file && r.sel === sel);
const decl = (r, prop) => { const m = r && new RegExp("(?:^|;)\\s*" + prop + "\\s*:\\s*([^;]+)").exec(r.body); return m ? m[1].trim() : ""; };

console.log("# the sheets are read whole");
/* at least: a sheet added by a later change must not fail this file. The count only proves the folder was read */
A("the twenty stylesheets or more, each with balanced braces", FILES.length >= 20 && FILES.every((f) => (bare(CSS[f]).match(/\{/g) || []).length === (bare(CSS[f]).match(/\}/g) || []).length), FILES.length);
A("the reader finds the kit's rules and its reduce blocks", ALL.length > 3000 && ALL.filter(reduced).length > 40, [ALL.length, ALL.filter(reduced).length]);

console.log("# motion-1: under Reduce Motion every control dims, since every scale press is taken away");
const DIP = ':where(a, button, summary, [role="button"], [role="tab"]):active';
const dip = find("ui.css", DIP), noScale = ALL.filter((r) => r.file === "ui.css" && reduced(r) && /scale:\s*none\s*!important/.test(r.body));
A("the kit removes every scale press under Reduce Motion", noScale.length === 1 && parts(noScale[0].sel).indexOf("*") >= 0, noScale.map((r) => r.sel));
A("the kit's dip is one rule in ui.css, inside a reduce block, at .7", dip.length === 1 && reduced(dip[0]) && decl(dip[0], "opacity") === ".7", dip);
A("...and the dip comes after the scale rule, in the same sheet", bare(CSS["ui.css"]).indexOf(DIP) > bare(CSS["ui.css"]).indexOf("scale: none !important"));
A("...and no rule gives the dip a class or !important (a page rule that names a class must still win)", dip.length === 1 && !/!important/.test(dip[0].body) && !/[.#]/.test(dip[0].sel));
/* a press that sets its own opacity outranks the kit's dip: each one that is a scale press too needs a dip by name */
const own = ALL.filter((r) => !reduced(r) && /:active/.test(r.sel) && /(^|;)\s*scale\s*:\s*\./.test(r.body) && /(^|;)\s*opacity\s*:\s*1\b/.test(r.body));
const named = (r) => ALL.some((d) => d.file === r.file && reduced(d) && decl(d, "opacity") && parts(d.sel).some((p) => parts(r.sel).indexOf(p) >= 0));
A("a scale press that sets its own opacity dims by name under Reduce Motion (desk.css: the filter pill)", own.length >= 1 && own.every(named) && own.some((r) => /\.dk-views:not\(\.dk-pstabs\) \.dk-chip:active/.test(r.sel)), own.filter((r) => !named(r)).map((r) => r.file + " " + r.sel));
A("a press is the scale property, never transform: scale (camp.css and bidding.css had the last two)", ALL.filter((r) => /:active/.test(r.sel) && /transform\s*:\s*scale\(/.test(r.body)).length === 0, ALL.filter((r) => /:active/.test(r.sel) && /transform\s*:\s*scale\(/.test(r.body)).map((r) => r.file + " " + r.sel));
A("the saved row's glow and the camp row's fade keep their length under Reduce Motion (color and opacity only)",
  ALL.some((r) => r.file === "desk.css" && reduced(r) && r.sel === ".dk-det-flash" && /animation-duration:\s*1100ms\s*!important/.test(r.body)) &&
  ALL.some((r) => r.file === "camp.css" && reduced(r) && r.sel === ".cp-just" && /animation-duration:\s*280ms\s*!important/.test(r.body)));
A("the compare bars stop sliding under Reduce Motion (transition: none, not the transform the inline style outranks)",
  ALL.some((r) => r.file === "profile.css" && reduced(r) && r.sel === ".pf-bf-a i, .pf-bf-b i" && decl(r, "transition") === "none" && !decl(r, "transform")));
A("the pin's tip, the bar's title, the switch knob and the builder's chevron hold still under Reduce Motion",
  ALL.some((r) => r.file === "today.css" && reduced(r) && r.sel === ".td-pin-tip" && decl(r, "transform") === "translate(-50%, 0)") &&
  ALL.some((r) => r.file === "ui.css" && reduced(r) && r.sel === ".navbar .inline-title" && decl(r, "transform") === "none") &&
  ALL.some((r) => r.file === "ui.css" && reduced(r) && r.sel === ".switch::after" && decl(r, "transition") === "none") &&
  ALL.some((r) => r.file === "tradebuild.css" && reduced(r) && parts(r.sel).indexOf(".tp-name .chev") >= 0 && decl(r, "transition") === "none"));

console.log("# motion-2 and its twin: links answer on touch-down");
const linkBase = find("ui.css", ":where(a:not([class]))"), linkDown = find("ui.css", ":where(a:not([class]):active)");
A("a link with no class eases its opacity back in 160ms", linkBase.length === 1 && !reduced(linkBase[0]) && decl(linkBase[0], "transition") === "opacity 160ms ease", linkBase);
A("...and dims at once on touch-down, unless its container turns the dim off", linkDown.length === 1 && !reduced(linkDown[0]) && decl(linkDown[0], "opacity") === "var(--link-dip, .55)" && decl(linkDown[0], "transition-duration") === "0ms", linkDown);
/* a bare link that already answers a press another way (a scale, a highlight, an underline) must not dim as well: its
   container sets --link-dip: 1. A bare-link press that sets opacity itself wins by its own weight and needs nothing */
const BARE = /(^|[\s>+~])a(:not\([^)]*\))?:active|:has\(a:active\)/;
const off = []; ALL.filter((r) => /--link-dip\s*:\s*1\b/.test(r.body)).forEach((r) => parts(r.sel).forEach((p) => off.push(p)));
const dims = []; ALL.filter((r) => !reduced(r) && decl(r, "opacity")).forEach((r) => parts(r.sel).forEach((p) => { if (BARE.test(p)) dims.push(p.replace(/:active/g, "")); }));
const loose = [];
ALL.filter((r) => !reduced(r) && !decl(r, "opacity")).forEach((r) => parts(r.sel).forEach((p) => {
  if (!BARE.test(p)) return;
  const base = p.replace(/:active/g, ""), first = (/\.[a-z0-9-]+/i.exec(p) || [""])[0];
  if (off.indexOf(first) < 0 && !dims.some((d) => base === d || base.endsWith(" " + d))) loose.push(r.file + " " + p);
}));
A("every bare link with its own press turns the kit's dim off beside it (eleven containers today)", off.length >= 11 && loose.length === 0, loose.length ? loose : off);
const PRESS = { "league.css": [".lg-club", ".lg-pl", ".lg-race-club", ".lg-tt-name", ".lg-bars-n", ".lg-stars-n"], "profile.css": [".pf-cw-n"], "ui.css": [".toast-act"],
  "desk.css": [".dk-back", ".dk-clubtab", ".dk-lu-g"], "camp.css": ["a.cp-tag", ".cp-onb"], "tradebuild.css": ["a.tp-slot-n"] };
const unpressed = [];
Object.keys(PRESS).forEach((f) => PRESS[f].forEach((c) => {
  const ok = ALL.some((r) => r.file === f && !reduced(r) && parts(r.sel).indexOf(c + ":active") >= 0 && decl(r, "opacity") === ".55" && decl(r, "transition-duration") === "0ms") &&
    ALL.some((r) => r.file === f && !reduced(r) && parts(r.sel).indexOf(c) >= 0 && /opacity 160ms ease/.test(decl(r, "transition")));
  if (!ok) unpressed.push(f + " " + c);
}));
A("the fourteen named links dim at once and let go in 160ms, each in its own page's sheet", unpressed.length === 0, unpressed);

console.log("# motion-3, 6, 11: no dead transition, a faster way out, highlights at once");
A("no sheet transitions width (the meter's 420ms never played, and width is layout)", ALL.filter((r) => /transition[^;]*\bwidth\b/.test(r.body)).length === 0, ALL.filter((r) => /transition[^;]*\bwidth\b/.test(r.body)).map((r) => r.file + " " + r.sel));
const ms = (v) => (v.match(/(\d+)ms/g) || []).map((x) => parseInt(x, 10));
const scrim = find("ui.css", ".scrim")[0], scrimOn = find("ui.css", ".scrim.on")[0];
const card = ALL.filter((r) => r.file === "ui.css" && r.sel === ".sheet" && r.at.some((a) => /min-width:\s*900px/.test(a)))[0];
const cardOpen = ALL.filter((r) => r.file === "ui.css" && r.sel === ".sheet.open" && r.at.some((a) => /min-width:\s*900px/.test(a)))[0];
const wait = +((/timer = setTimeout\(done, (\d+)\)/.exec(R("src/s2/js/core.js")) || [])[1] || 0);
const outMs = ms(decl(scrim, "transition")).concat(ms(decl(card, "transition"))), inMs = ms(decl(scrimOn, "transition-duration")).concat(ms(decl(cardOpen, "transition")));
A("S2.sheet waits a known time before it removes the desktop card and its dim", wait >= 150 && wait <= 400, wait);
A("the dim and the card are gone before that wait ends", outMs.length === 3 && outMs.every((v) => v <= wait), [outMs, wait]);
A("...and the way out is faster than the way in", inMs.length === 3 && Math.max.apply(null, outMs) < Math.min.apply(null, inMs.filter((v, i) => i !== 2)) && outMs[0] < inMs[0], [outMs, inMs]);
const ROWS = [["ui.css", "button.row:active, a.row:active"], ["league.css", ".lg-slot:active"], ["league.css", ".lg-pw-btn:active"], ["league.css", ".lg-ny-a:active"], ["league.css", ".lg-dir-row:active"],
  ["league.css", ".lg-toc-a:active"], ["today.css", ".td-lead-more a:active"], ["today.css", ".td-mx:active"], ["today.css", ".td-meet a:active, .td-pw-r:active"], ["today.css", ".td-st tbody tr:has(a:active)"],
  ["desk.css", ".dk-prow:active"], ["hq.css", ".hqx-nav-row:active"], ["survey.css", ".sv-xf:active"]];
const slow = ROWS.filter((x) => { const r = find(x[0], x[1]).filter((q) => !reduced(q))[0]; return !r || decl(r, "transition-duration") !== "0ms" || !decl(r, "background"); });
A("a row's highlight answers on touch-down (thirteen rules)", slow.length === 0, slow);

console.log("# the phone layer");
A("no rule is left at max-width: 429px (eight were, four were 430)", FILES.every((f) => !/max-width:\s*429px/.test(CSS[f])), FILES.filter((f) => /max-width:\s*429px/.test(CSS[f])));
/* at least twelve: the rule is "never 429" (the check above). A new phone rule at 430 is welcome and must not fail here */
A("...and the twelve phone rules read 430 (a later one may join them)", FILES.reduce((k, f) => k + (bare(CSS[f]).match(/max-width:\s*430px/g) || []).length, 0) >= 12);
const st = find("league.css", ".lg-st").filter((r) => !r.at.length)[0];
A("the standings' club column is 192px on a phone, with a tighter gap and a 24px crest under 700px", decl(st, "--c1") === "192px" &&
  ALL.some((r) => r.file === "league.css" && r.sel === ".lg-st .lg-club" && r.at.some((a) => /max-width:\s*699px/.test(a)) && decl(r, "gap") === "6px") &&
  ALL.some((r) => r.file === "league.css" && r.sel === ".lg-st .lg-club .crest" && r.at.some((a) => /max-width:\s*699px/.test(a)) && decl(r, "width") === "24px"));
const tag = find("league.css", ".lg-bars-t")[0];
A("a leaderboard name wraps to two lines, never an ellipsis", decl(tag, "-webkit-line-clamp") === "2" && decl(tag, "white-space") === "normal" && decl(tag, "overflow") === "hidden" && !decl(tag, "text-overflow"), tag);
A("...and under 400px its bar is a fixed 36px", ALL.some((r) => r.file === "league.css" && r.sel === ".lg-bars li" && r.at.some((a) => /max-width:\s*399px/.test(a)) && decl(r, "grid-template-columns") === "26px auto minmax(0, 1fr) 36px 44px"));
A("a Players of the Week row cannot grow past the screen for a long unbroken gamertag", decl(find("league.css", ".lg-weeks li").filter((r) => !r.at.length)[0], "grid-template-columns") === "minmax(0, 1fr)" &&
  decl(find("league.css", ".lg-wk-p a")[0], "max-width") === "100%" && decl(find("league.css", ".lg-wk-p a > span:last-child")[0], "overflow-wrap") === "anywhere");
A("...and the two-column rule at 700px still follows it in the sheet", bare(CSS["league.css"]).indexOf(".lg-weeks li { grid-template-columns: 120px") > bare(CSS["league.css"]).indexOf(".lg-weeks li { display: grid; grid-template-columns: minmax(0, 1fr)"));
A("under 360px the trade builder's position switch gives up side padding and the roster tile's line may wrap",
  ALL.some((r) => r.file === "tradebuild.css" && r.sel === ".tp-tools .seg button" && r.at.some((a) => /max-width:\s*359px/.test(a)) && decl(r, "padding-left") === "6px" && decl(r, "padding-right") === "6px") &&
  ALL.some((r) => r.file === "hq.css" && r.sel === ".hqx-min-l > span" && r.at.some((a) => /max-width:\s*359px/.test(a)) && decl(r, "white-space") === "normal"));

console.log("# shared pieces");
/* the floor is the type scale's .t-cap, 11px. em sizes are relative to their own text and are not read here */
const small = [];
ALL.forEach((r) => { const re = /(?:font-size\s*:\s*|font\s*:\s*(?:italic\s+)?(?:\d{3}|normal|bold)\s+)(\.?\d[\d.]*)(rem|px)\b/g; let m; while ((m = re.exec(r.body))) { const px = parseFloat(m[1]) * (m[2] === "rem" ? 16 : 1); if (px < 11) small.push(r.file + " " + r.sel + " " + m[1] + m[2]); } });
A("the type scale's floor is .t-cap at 11px", /\.6875rem/.test(decl(find("ui.css", ".t-cap")[0], "font")));
A("no text is set under .6875rem (11px) in any sheet", small.length === 0, small);
const ERR = ".fl-err, .dk-err, .mk-err, .bd-err", err = find("ui.css", ERR);
A("the red line under a form is one rule, and it lives in ui.css", err.length === 1 && !err[0].at.length && decl(err[0], "font") === "500 .8125rem/1.4 var(--font)" && decl(err[0], "color") === "var(--loss-ink)" && decl(err[0], "margin") === "0", err);
const copies = ALL.filter((r) => r.file !== "ui.css" && parts(r.sel).some((p) => /^\.(fl|dk|mk|bd)-err(:empty)?$/.test(p)));
A("...with no copy left in flows.css, desk.css, market.css or bidding.css", copies.length === 0, copies.map((r) => r.file + " " + r.sel));
A("...after the type scale, so the line's own size wins on a .t-head (the Game Desk)", bare(CSS["ui.css"]).indexOf(ERR) > bare(CSS["ui.css"]).indexOf(".t-head {"));
A("the bare .err stays a state (a toast, an empty state): no rule gives it a font of its own", ALL.filter((r) => parts(r.sel).indexOf(".err") >= 0).length === 0);
A("two declarations that never applied are gone, not revived (the editors' 14px margin, the send box's 14px type)",
  ALL.filter((r) => parts(r.sel).indexOf(".cc-ed-err") >= 0).length === 0 && !decl(find("flows.css", ".fl-senderr")[0], "font-size") && !!decl(find("flows.css", ".fl-senderr")[0], "padding"));
const box = find("ui.css", 'input[type="checkbox"], input[type="radio"]');
A("one box for every checkbox and radio: 20px, in the accent", box.length === 1 && decl(box[0], "width") === "20px" && decl(box[0], "height") === "20px" && decl(box[0], "accent-color") === "var(--accent)" && !decl(box[0], "margin"), box);
A("...and no page sheet sizes or tints its own", ALL.filter((r) => r !== box[0] && /accent-color/.test(r.body)).length === 0 &&
  ALL.filter((r) => r.file !== "ui.css" && /(^|\s)input(\[type="(checkbox|radio)"\])?$/.test(r.sel.split(",")[0]) && /\b(18|20|22)px\b/.test(decl(r, "width"))).length === 0,
  ALL.filter((r) => r !== box[0] && /accent-color/.test(r.body)).map((r) => r.file + " " + r.sel));
A("...and a flow's hidden box keeps its own size", /width:\s*auto;\s*height:\s*auto/.test((find("flows.css", ".fl-pill input, .fl-card input")[0] || {}).body || ""));
const flag = ALL.filter((r) => parts(r.sel).indexOf(".lg-ct-flag") >= 0 || parts(r.sel).indexOf(".pfx-flag") >= 0);
A("the Clinched flag and the hero flag are one rule", flag.length === 1 && flag[0].sel === ".pfx-flag, .lg-ct-flag" && flag[0].file === "profile.css", flag.map((r) => r.file + " " + r.sel));
A("the chosen desk tab keeps the strip's weight (at 800 its label grew and its neighbors shifted)",
  decl(find("desk.css", '.dk-views .dk-chip[aria-pressed="true"]')[0], "font-weight") === "700" && /^700 /.test(decl(find("desk.css", ".dk-views .dk-chip")[0], "font")));
/* the scale: --r-xs 8, --r-sm 12, --r-lg 22. A capsule (a radius of half its height) is not a card corner and stays a number */
const tok = /--r-xs:\s*8px;\s*--r-sm:\s*12px;\s*--r-md:\s*16px;\s*--r-lg:\s*22px/.test(CSS["tokens.css"]);
const CAPS = { "ui.css .sm-g .nav-count": "12px", "hq.css .hqx-badge": "12px", "desk.css textarea.dk-chat-in": "22px" };
const raw = ALL.filter((r) => /(^|;)\s*border-radius\s*:\s*(8|12|22)px\s*(;|$)/.test(r.body) && r.file !== "tokens.css").map((r) => r.file + " " + r.sel);
A("the radius scale is 8, 12, 16, 22", tok);
A("an exact 8, 12 or 22px corner is its token; only the three capsules keep a number", raw.length === 3 && raw.every((k) => CAPS[k]), raw);
const GONE = ["dk-about", "dk-cands", "dk-dd-sub", "dk-flat", "dk-more", "dk-override", "dk-radio-lk", "dk-roll-wait", "dk-rul-why", "dk-sheet-tag", "dk-sitlen", "dk-sitn", "dk-sitrow-h", "dk-switch-lk", "dk-tap",
  "fused", "pre-cand", "pre-held", "at-floor", "fl-demo", "fl-money", "hqx-more-go", "dk-trow-rd", "hqx-off-more", "hqx-off-rd", "tr-sheet-foot", "td-lu-ph", "card-h", "eyebrow", "kicker-d", "cc-sh-p", "cc-sv-sw",
  "hqx-num-s", "lg-awards"];
const back = GONE.filter((c) => ALL.some((r) => new RegExp("\\." + c + "(?![a-z0-9-])", "i").test(r.sel)));
A("the thirty-four classes no script names stay out of the sheets", back.length === 0, back);
const SRC = []; (function walk(d) { fs.readdirSync(path.join(ROOT, d)).forEach((f) => { const p = d + "/" + f; if (fs.statSync(path.join(ROOT, p)).isDirectory()) walk(p); else if (/\.(js|html)$/.test(f) && f !== "rulebook.js") SRC.push(R(p)); }); })("src/s2");
const named2 = GONE.filter((c) => SRC.some((s) => new RegExp("(^|[^A-Za-z0-9_-])" + c + "(?![A-Za-z0-9_-])").test(s)));
A("...and no script has started to name one (it would draw with no style)", named2.length === 0, named2);
A("the map's tiers stay: today.js builds t0 to t3 by number, so no word search finds t2 or t3", /class="td-dots t' \+ i \+ '"/.test(R("src/s2/js/pages/today.js")) && find("today.css", ".td-dots.t2").length === 1 && find("today.css", ".td-dots.t3").length === 1);
A("the dead keyframes are gone", !/@keyframes lgFade/.test(CSS["league.css"]));

console.log("# house rules on the lines this change wrote");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const notes = []; FILES.forEach((f) => { const re = /\/\*([\s\S]*?)\*\//g; let m; while ((m = re.exec(CSS[f]))) if (/v6.02/.test(m[1])) notes.push(m[1]); });
A("every note of this change carries its tag", notes.length >= 40, notes.length);
A("...with no dash, no spaced hyphen and no semicolon in its prose", notes.every((t) => !DASHES.test(t) && !/ - /.test(t) && !/;/.test(t)), notes.filter((t) => DASHES.test(t) || / - /.test(t) || /;/.test(t)).map((t) => t.slice(0, 80)));

console.log(fail ? `\n${fail} of ${n} FAILED` : `\nall ${n} passed`);
process.exit(fail ? 1 : 0);
