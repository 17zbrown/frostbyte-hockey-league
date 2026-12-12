#!/usr/bin/env node
/* v4.94: builds the Season 2 FAQ guides as 16:9 slides (commissioner, 2026-12-01: "rewrite all the FAQs to match the new
   site design and rules", then "Make sure they are all in 16x9 ratio").
     node tools/guides/s2/build-deck.cjs [topic ...]        every topic in GUIDES when none is named
       --shots <dir>   captures from tools/ui/guides/shots.test.cjs (default ~/Developer/cghl-private/guides/s2/shots)
       --out <dir>     where the slides go (default ~/Developer/cghl-private/guides/s2/out); never into git
   A topic is tools/guides/s2/<topic>/: meta.json (forum, title, headline, sub, tag, body) and deck.html (the content
   slides: <section class="slide step|wide|facts">, with <figure class="shot" data-shot="name"> for a capture and
   <i class="mark" data-mark="1" data-pos="left" data-ring></i> inside it for a numbered puck on that capture's mark 1).
   <img data-art="xf/name.png"> shows a picture from tools/guides/art (loadout guide, 2026-12-12, after v5.43: EA's X-Factor
   icons, redrawn at three times their slide size before the PDF is made, because Chromium embeds a picture at full size
   and twenty 1024 px icons made a 17 MB PDF, past the poster's 8 MB cap).
   The builder adds the title slide (the forum card's thumbnail; none when meta.json sets "cover": false, and the first
   content slide is the card) and every footer, then FAILS, naming the slide, on: a
   slide not exactly 1920x1080, text that runs out of its box or under the footer, body text under 36 px, more than 60
   words on a slide, an em dash, en dash or spaced hyphen, a capture or mark the manifest lacks, a picture that did not
   load, the Archivo face missing, or more than nine slides (Discord carries ten files a post: nine slides and the PDF).
   It writes <topic>-01.png ... (3840x2160 each, read back from the PNG header) and <topic>.pdf (1440x810 pt pages). */
const fs = require("fs"), os = require("os"), path = require("path");
const REPO = path.resolve(__dirname, "../../..");
const PRIV = path.join(os.homedir(), "Developer/cghl-private");
const PW = require(path.join(REPO, "tools/ui/mock/index.cjs")).PW;
process.env.PLAYWRIGHT = process.env.PLAYWRIGHT || PW;
require(path.join(REPO, "tools/ui/fonts-fence.cjs"));   /* Google Fonts from the local cache, so a render never stalls offline */
const { chromium } = require(PW);

const { GUIDES, MAX_SLIDES, readMeta: metaOf } = require("./guides.cjs");

function args(argv) {
  const o = { topics: [], shots: path.join(PRIV, "guides/s2/shots"), out: path.join(PRIV, "guides/s2/out") };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--shots") o.shots = argv[++i];
    else if (argv[i] === "--out") o.out = argv[++i];
    else if (argv[i].startsWith("--")) throw new Error("unknown flag " + argv[i]);
    else o.topics.push(argv[i]);
  }
  if (!o.topics.length) o.topics = GUIDES.slice();
  return o;
}
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fileUrl = (f) => "file://" + f.split(path.sep).map(encodeURIComponent).join("/");
const ART = path.join(__dirname, "../art");
/* the CGHL power-mark, as src/s2/js/core.js S2.mark draws it */
const MARK = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="var(--ink)"/><path d="M22.5 10.2A8.4 8.4 0 1016 24.4a8.4 8.4 0 006.5-3.1" fill="none" stroke="var(--canvas)" stroke-width="3.2" stroke-linecap="round"/><path d="M15.5 16.2h8" stroke="var(--accent-2)" stroke-width="3.2" stroke-linecap="round"/></svg>';

function readMeta(topic) {
  const { dir, meta } = metaOf(topic);
  return { dir, meta, deck: fs.readFileSync(path.join(dir, "deck.html"), "utf8") };
}

function page(topic, meta, deck, manifest) {
  const logos = path.join(PRIV, "assets/logos");
  const crests = fs.existsSync(logos) ? fs.readdirSync(logos).filter((f) => /\.(webp|png)$/.test(f)).sort() : [];
  const kicker = meta.forum === "player" ? "Player guide" : meta.forum === "management" ? "Front office guide" : "Player and front office guide";
  const title = '<section class="slide title"><div class="brand">' + MARK + '<span>CGHL</span></div><div class="kicker">' + esc(kicker) + " · Season 2</div><h1>" + esc(meta.headline) +
    "</h1><p>" + esc(meta.sub) + '</p><div class="crests">' + crests.map((f) => '<img alt="" src="' + fileUrl(path.join(logos, f)) + '">').join("") +
    "<span>chelgamingleague.com</span></div></section>";
  return '<!doctype html><html data-theme="light" data-mode="site"><head><meta charset="utf-8">' +
    '<link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&family=Inter:opsz,wght@14..32,400..700&display=swap" rel="stylesheet">' +
    '<link rel="stylesheet" href="' + fileUrl(path.join(REPO, "src/s2/css/tokens.css")) + '"><link rel="stylesheet" href="' + fileUrl(path.join(__dirname, "slides.css")) + '">' +
    "<script>window.__GUIDE = " + JSON.stringify({ topic, title: meta.title, kicker, manifest }) + "</script></head><body>" + (meta.cover === false ? "" : title) +
    deck.replace(/<img data-art="([^"]+)"/g, (m, n) => {
      if (!fs.existsSync(path.join(ART, n))) throw new Error(topic + ": no picture tools/guides/art/" + n);
      return '<img data-art="' + n + '" src="' + fileUrl(path.join(ART, n)) + '"';
    }) + "</body></html>";
}

/* runs in the page: captures and pucks placed from the manifest, footers added; returns what is wrong */
function lay() {
  const G = window.__GUIDE, bad = [];
  const slides = [...document.querySelectorAll(".slide")];
  slides.forEach((s, i) => {
    if (!s.classList.contains("title")) s.insertAdjacentHTML("beforeend", '<div class="foot"><b>CGHL</b><span>' + G.kicker + "</span><span>·</span><span>" + G.title.replace(/</g, "&lt;") + '</span><span class="pg">' + (i + 1) + " / " + slides.length + "</span></div>");
    s.querySelectorAll("figure.shot[data-shot]").forEach((f) => {
      const key = G.topic + "/" + f.dataset.shot, m = G.manifest[key];
      if (!m) { bad.push("slide " + (i + 1) + ": no capture " + key + " in the manifest (run the shots suite)"); return; }
      const frame = document.createElement("div"); frame.className = "frame";
      const img = document.createElement("img"); img.src = m.url; img.alt = ""; frame.appendChild(img);
      f.querySelectorAll(".mark").forEach((k) => {
        const mk = m.marks[k.dataset.mark];
        if (!mk) { bad.push("slide " + (i + 1) + ": capture " + key + " has no mark " + k.dataset.mark); return; }
        /* a puck sits OUTSIDE its target (left, right, top or bottom; 60 px from the edge to the puck's center, so the 72 px
           puck clears the ring, which reaches 19 px out with its halo), or on it ("center"); "none" draws the ring alone,
           for a step with no number */
        const pos = k.dataset.pos || "left", off = "60px", L = mk.left, T = mk.top, W = mk.width, H = mk.height;
        k.style.left = pos === "left" ? "calc(" + L + "% - " + off + ")" : pos === "right" ? "calc(" + (L + W) + "% + " + off + ")" : (L + W / 2) + "%";
        k.style.top = pos === "top" ? "calc(" + T + "% - " + off + ")" : pos === "bottom" ? "calc(" + (T + H) + "% + " + off + ")" : (T + H / 2) + "%";
        k.textContent = k.dataset.mark;
        if (pos === "none") k.style.display = "none";
        if (k.hasAttribute("data-ring")) { const r = document.createElement("span"); r.className = "ring";
          Object.assign(r.style, { left: "calc(" + mk.left + "% - 10px)", top: "calc(" + mk.top + "% - 10px)", width: "calc(" + mk.width + "% + 20px)", height: "calc(" + mk.height + "% + 20px)" }); frame.appendChild(r); }
        frame.appendChild(k);
      });
      f.innerHTML = ""; f.appendChild(frame);
    });
  });
  return bad;
}
function audit(MAX) {
  const bad = [], info = [];
  const slides = [...document.querySelectorAll(".slide")];
  slides.forEach((s, i) => {
    const n = "slide " + (i + 1), r = s.getBoundingClientRect();
    if (Math.round(r.width) !== 1920 || Math.round(r.height) !== 1080) bad.push(n + ": " + r.width + "x" + r.height + ", not 1920x1080");
    const inner = s.classList.contains("title") ? null : { bottom: r.top + 1080 - 104, right: r.left + 1920 - 96 };
    if (inner) s.querySelectorAll(".copy > *, .frame, .fact, .note, .facts-grid").forEach((e) => { const b = e.getBoundingClientRect();
      if (b.bottom > inner.bottom + 1) bad.push(n + ": " + (e.className || e.tagName) + " runs under the footer (" + Math.round(b.bottom - r.top) + " px)");
      if (b.right > inner.right + 1) bad.push(n + ": " + (e.className || e.tagName) + " runs past the right margin"); });
    s.querySelectorAll(".copy").forEach((e) => { if (e.scrollHeight > e.clientHeight + 1) bad.push(n + ": the words overflow their column by " + (e.scrollHeight - e.clientHeight) + " px"); });
    /* a picture taller than its slot is centered and spills over the words (it clipped rule chips while every other
       check passed): no capture may overlap a text column */
    s.querySelectorAll(".frame").forEach((f) => { const a = f.getBoundingClientRect();
      s.querySelectorAll(".copy").forEach((c) => { const b = c.getBoundingClientRect();
        if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) bad.push(n + ": a capture overlaps the words; shorten the capture or the words"); }); });
    s.querySelectorAll("p, li, .note, .fact span:not(.rule)").forEach((e) => { if (e.closest(".foot")) return; const px = parseFloat(getComputedStyle(e).fontSize); if (px < 36) bad.push(n + ": text at " + px + " px (floor 36): " + e.textContent.slice(0, 40)); });
    const words = [...s.querySelectorAll("h1, h2, h3, p, li, .note, .fact, .kicker")].filter((e) => !e.closest(".foot") && !e.parentElement.closest("p, li, .note, .fact")).map((e) => e.innerText).join(" ").split(/\s+/).filter(Boolean).length;
    if (words > 60 && !s.classList.contains("title")) bad.push(n + ": " + words + " words (at most 60; aim for 40)");
    const text = s.innerText;
    if (/[\u2014\u2013]|\s-\s/.test(text)) bad.push(n + ": an em dash, en dash or spaced hyphen (house rule): " + (text.match(/.{0,30}([\u2014\u2013]|\s-\s).{0,30}/) || [""])[0]);
    s.querySelectorAll("img").forEach((im) => { if (!im.complete || !im.naturalWidth) bad.push(n + ": a picture did not load " + im.src.slice(-60)); });
    s.querySelectorAll(".frame img").forEach((im) => { const fig = im.closest("figure"), key = window.__GUIDE.topic + "/" + fig.dataset.shot, m = window.__GUIDE.manifest[key];
      if (!m) return;
      /* the site's 15 to 17 px text must stay legible on a phone: a capture shown under 1.1x its size fails, under 1.35x warns */
      const x = im.getBoundingClientRect().width / m.css.w;
      if (x < 1.1) bad.push(n + ": " + fig.dataset.shot + " shown at " + x.toFixed(2) + "x the site's size (floor 1.1x): crop it tighter (snap clip) or give it a wide slide");
      info.push(n + ": " + fig.dataset.shot + " shown at " + x.toFixed(2) + "x the site's size" + (x < 1.35 ? " (WARN: under 1.35x, small on a phone)" : "")); });
    info.push(n + ": " + words + " words");
  });
  if (slides.length > MAX) bad.push(slides.length + " slides: at most " + MAX + " (Discord posts ten files: nine slides and the PDF)");
  if (!document.fonts.check('800 76px "Archivo"')) bad.push("the Archivo face did not load");
  return { bad, info, count: slides.length };
}
const pngSize = (f) => { const b = fs.readFileSync(f); if (b.toString("ascii", 1, 4) !== "PNG") throw new Error(f + " is not a PNG"); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

(async () => {
  const o = args(process.argv.slice(2));
  /* loadout guide, 2026-12-12: file pages may read each other, so a canvas can redraw the deck's own art below (Chromium
     otherwise treats every file:// page as its own origin and refuses to read a picture back off the canvas) */
  const browser = await chromium.launch({ args: ["--allow-file-access-from-files"] });
  let failed = 0;
  try {
    for (const topic of o.topics) {
      const { meta, deck } = readMeta(topic);
      const mfile = path.join(o.shots, topic, "manifest.json");
      const manifest = fs.existsSync(mfile) ? JSON.parse(fs.readFileSync(mfile, "utf8")).shots : {};
      for (const k of Object.keys(manifest)) manifest[k].url = fileUrl(manifest[k].file);
      const out = path.join(o.out, topic);
      fs.rmSync(out, { recursive: true, force: true });
      fs.mkdirSync(out, { recursive: true });
      const html = path.join(out, topic + ".html");
      fs.writeFileSync(html, page(topic, meta, deck, manifest));
      const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
      const p = await ctx.newPage();
      const errs = []; p.on("pageerror", (e) => errs.push(e.message));
      await p.goto(fileUrl(html));
      const laid = await p.evaluate(lay);
      const settle = () => p.evaluate(() => Promise.all([document.fonts.ready].concat([...document.images].map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })))));
      await settle();
      /* loadout guide, 2026-12-12: each art picture redrawn at three times its slide size (crisp in the 2x PNGs and in a
         zoomed PDF); Chromium embeds a picture at full size, and twenty 1024 px icons made a 17 MB PDF */
      await p.evaluate(() => document.querySelectorAll("img[data-art]").forEach((im) => {
        if (!im.naturalWidth) return;   /* the audit names a picture that did not load */
        const r = im.getBoundingClientRect(), c = document.createElement("canvas");
        c.width = Math.round(r.width * 3); c.height = Math.round(r.height * 3);
        const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(im, 0, 0, c.width, c.height);
        im.src = c.toDataURL("image/png");
      }));
      await settle();
      await p.waitForTimeout(200);
      const a = await p.evaluate(audit, MAX_SLIDES);
      const bad = laid.concat(a.bad, errs.map((e) => "page error: " + e));
      console.log("## " + topic + ": " + a.count + " slides");
      a.info.forEach((l) => console.log("   " + l));
      if (bad.length) { failed++; bad.forEach((l) => console.log("FAIL " + topic + " " + l)); await ctx.close(); continue; }
      const slides = await p.$$(".slide");
      for (let i = 0; i < slides.length; i++) {
        const f = path.join(out, topic + "-" + String(i + 1).padStart(2, "0") + ".png");
        await slides[i].screenshot({ path: f });
        const [w, h] = pngSize(f);
        if (w !== 3840 || h !== 2160) { failed++; console.log("FAIL " + topic + " " + path.basename(f) + " is " + w + "x" + h + ", not 3840x2160"); }
        if (fs.statSync(f).size > 8 * 1024 * 1024) { failed++; console.log("FAIL " + topic + " " + path.basename(f) + " is over 8 MB"); }
      }
      const pdf = path.join(out, topic + ".pdf");
      await p.pdf({ path: pdf, width: "1920px", height: "1080px", printBackground: true, preferCSSPageSize: true });
      const boxes = (fs.readFileSync(pdf, "latin1").match(/\/MediaBox\s*\[\s*0 0 1440 810\s*\]/g) || []).length;
      if (boxes !== slides.length) { failed++; console.log("FAIL " + topic + ".pdf has " + boxes + " 1440x810 pages for " + slides.length + " slides"); }
      if (fs.statSync(pdf).size > 8 * 1024 * 1024) { failed++; console.log("FAIL " + topic + ".pdf is over 8 MB (the poster refuses it)"); }
      console.log("PASS " + topic + ": " + slides.length + " slides at 3840x2160 and a " + boxes + "-page 16:9 PDF in " + out);
      await ctx.close();
    }
  } finally { await browser.close(); }
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error("build-deck: " + (e && e.stack || e)); process.exit(1); });
