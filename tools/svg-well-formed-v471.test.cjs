/* v4.71 (2026-11-30): the browser tab icon did not draw from v4.67 through v4.70. favicon.svg's comment named a CSS
   token by its own name, which begins with two hyphens, and XML forbids two hyphens in a row inside a comment. A
   browser reads an .svg file as XML, so it refused the whole file (production's error page: "Unexpected token '--'"),
   /favicon.ico answers 404, and the tab had no icon to fall back on. The comment now says "the accent-2 token" and
   still records the v4.67 request (commissioner, 2026-11-26) word for word; the drawing is untouched (its paths and
   colors stay pinned by tools/favicon-glacier-v467.test.cjs). The tab icon link moved to ?v=3 so no browser keeps
   the faulty copy for the week netlify.toml caches it.
   This reads EVERY .svg file in the repo, not only the favicon, and proves the check on the v4.67 text first.
   Run: node tools/svg-well-formed-v471.test.cjs */
const fs = require("fs"), path = require("path");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 400))); } };
const REPO = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(REPO, p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

/* The XML rule: Comment ::= '<!--' ((Char - '-') | ('-' (Char - '-')))* '-->'. So a comment must close, must not hold
   two hyphens in a row, and must not end in a hyphen. Returns what is wrong, in words; an empty list is a pass.
   shortcut: this reads comments only and is not an XML parser (Node has none built in, and the site takes no npm
   packages), revisit with a real parser the day an .svg breaks in any other way. */
function commentFaults(xml) {
  const faults = [];
  const rest = xml.replace(/<!--([\s\S]*?)-->/g, (all, body) => {
    const at = body.indexOf("--");
    if (at >= 0) faults.push("two hyphens in a row inside a comment, at: " + body.slice(Math.max(0, at - 30), at + 20).replace(/\s+/g, " "));
    if (body.endsWith("-")) faults.push("a comment ends in a hyphen");
    return "";
  });
  if (rest.includes("<!--")) faults.push("a comment never closes");
  return faults;
}

console.log("the check catches the v4.67 fault, and its two cousins");
A("the v4.67 comment (a token's own name) is refused",
  commentFaults('<svg xmlns="http://www.w3.org/2000/svg"><!-- the Glacier crossbar (--accent-2). --><rect/></svg>').length === 1);
A("a comment that ends in a hyphen is refused", commentFaults("<svg><!-- the mark ---><rect/></svg>").length === 1);
A("a comment that never closes is refused", commentFaults("<svg><!-- the mark <rect/></svg>").length === 1);
A("single hyphens and a hyphenated word pass", commentFaults("<svg><!-- full-bleed tile, icon-192.png - fine --><rect/></svg>").length === 0);

console.log("every .svg file in the repo");
/* dot folders hold other checkouts (.claude/worktrees) and git's own files; node_modules and _site are not ours to
   check (_site is a copy the build makes of these same files) */
const svgs = [];
(function walk(dir) {
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (d.isDirectory()) { if (!d.name.startsWith(".") && d.name !== "node_modules" && d.name !== "_site") walk(path.join(dir, d.name)); }
    else if (/\.svg$/i.test(d.name)) svgs.push(path.relative(REPO, path.join(dir, d.name)));
  }
})(REPO);
A("the walk found the favicon", svgs.includes("favicon.svg"), svgs.join(" "));
for (const f of svgs.sort()) {
  const faults = commentFaults(R(f));
  A(f + ": every comment is legal XML", faults.length === 0, faults.join("; "));
}

console.log("the favicon's comment still records what v4.67 wrote");
const fav = R("favicon.svg").replace(/\s+/g, " ");
A("the version and where the mark comes from", fav.includes("v4.67: the Season 2 header mark (S2.mark in src/s2/js/core.js) in its light Glacier colors, ink tile, white C,"), fav);
A("the commissioner's request, word for word, with its date",
  fav.includes('Commissioner, 2026-11-26: "change the logo that appears in the search engine tab to be the correct glacier colors".'), fav);
A("the crossbar's token, named without its hyphens", fav.includes("the Glacier crossbar (the accent-2 token)."), fav);
A("the retired yellow and the redraw order for the three app icons",
  fav.includes("The Season 1 yellow crossbar is retired.") && fav.includes("apple-touch-icon.png, icon-192.png and icon-512.png are this mark on a full-bleed tile; redraw them whenever this file changes."), fav);
A("the v4.71 warning is written where the next editor will read it", /v4\.71: never write two hyphens in a row inside a comment in this file/.test(fav), fav);

console.log("the changelog");
{
  const CG = {}; new Function("CG", R("src/live/part3_content.js"))(CG);
  const e = CG.CONTENT.rulebook.changelog.find((c) => c.version === "4.71") || {};   /* by version: a later release takes changelog[0] */
  const text = JSON.stringify(e);
  A("the changelog has its 4.71 entry", typeof e.summary === "string" && Array.isArray(e.items) && e.items.length > 0, text);
  A("it names the tab icon", /tab icon|icon in the browser tab/i.test(text), text);
  A("...with no dashes and no gendered pronouns", !DASHES.test(text) && !/\b(he|his|him|she|her)\b/i.test(text), text);
}

console.log(fail ? "\n" + fail + " of " + n + " checks FAILED" : "\nall " + n + " checks passed");
process.exit(fail ? 1 : 0);
