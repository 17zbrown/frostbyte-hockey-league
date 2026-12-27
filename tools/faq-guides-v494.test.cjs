/* v4.94: the Season 2 FAQ guides as 16:9 slide decks (commissioner, 2026-12-01: "rewrite all the FAQs to match the new site
   design and rules", then "Make sure they are all in 16x9 ratio").
   Pins, with no browser and no Discord: the nine guides and where each posts (#player-faq, #front-office-help until v5.04
   and #front-office-faq since; never the old #mgnt-faq), every guide's words against the house rules and the Season 1 numbers that must not come back, every
   capture a deck names being one its shots file takes, the builder's 16:9 and legibility gates, the capture suite's
   fictional-names guard, and the poster's refusals (more than ten files, a slide not 16:9, a missing PDF or tag) in place
   of the September script's silent trimming. node tools/faq-guides-v494.test.cjs */
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
let fails = 0, n = 0;
const A = (name, cond, more) => { n++; if (cond) console.log("ok   " + name); else { fails++; console.log("FAIL " + name + (more == null ? "" : "  got: " + (typeof more === "string" ? more : JSON.stringify(more)))); } };

(async () => {
  console.log("\u2014 the guide list");
  const G = require(path.join(ROOT, "tools/guides/s2/guides.cjs"));
  A("nine guides, in posting order", JSON.stringify(G.GUIDES) === JSON.stringify(["signup", "week", "pool", "loadout", "office", "draft", "gamenight", "moves", "bidding"]), G.GUIDES);
  const WHERE = { signup: "player", week: "player", pool: "player", loadout: "both", office: "management", draft: "management", gamenight: "management", moves: "management", bidding: "management" };
  const metas = {};
  for (const t of G.GUIDES) {
    let m = null;
    try { m = G.readMeta(t).meta; } catch (e) { A(t + ": meta.json reads", false, e.message); continue; }
    metas[t] = m;
    A(t + ": posts to the " + WHERE[t] + " forum", m.forum === WHERE[t], m.forum);
  }
  A("a guide carries at most nine slides (Discord's ten files with the PDF)", G.MAX_SLIDES === 9);

  console.log("\u2014 the words, every guide");
  const strip = (h) => h.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
  /* Season 1 numbers and mechanics a Season 2 guide must never state (rulebook S2.3, S2.4, S2.5, S2.7; v4.85 2.3) */
  const STALE = [[/\$50(,000,000|M)\b/, "the Season 1 cap"], [/\bnine rounds\b|\b9 rounds\b|\btwelve rounds\b|\b12 rounds\b/i, "a Season 1 or retired draft length"],
    [/\bfree agen/i, "free agency (Season 2 has none)"], [/\bSeptember\b/, "a Season 1 date"],
    [/\bweekly (game )?limit of\b|\bsix games a week\b/i, "the Season 1 weekly limit"], [/trade block is public|public trade block/i, "a public trade block (private since v4.85)"],
    [/\bwithdraw (your|a) sign-?up\b/i, "a withdraw button the Season 2 site does not have"],
    /* 2026-12-12 (commissioner: "Rebuild any FAQ files that hold old data or rules"): Season 2's own numbers before the
       rulings of 2026-12-11 (v5.34) and 2026-12-12 (v5.43), which the guides still carried: a fifteen-player roster since
       (so "fifteen" is no longer the Season 1 roster this list banned), thirteen rounds paying $3.75M down to $750K, a $32M
       cap, minimums of six forwards, four defensemen and one goaltender, a twelve-game playoff floor, three games before a
       pool player can be bid on, and waivers offered one club at a time. Also every lineup of a night due at the night's
       lock (v5.30) and no game-night post in the club room (v5.44). */
    [/\bten[- ]rounds?\b|\b10 rounds\b|\btenth-round\b/i, "Season 2's old ten-round draft"], [/\$30(,000,000|M)\b/, "Season 2's old $30M cap"],
    [/\$3M every first-round/i, "the old first-round pay"], [/\b(roster is|rosters hold|hold) twelve\b|\b12 roster spots\b|\btwelve players\b|\b12 less your\b|\bfill your twelve\b/i, "Season 2's old twelve-player roster"],
    [/\bthree forwards, two defensemen\b|\b3 \/ 2 \/ 1\b|\bThree, two, one\b/i, "the old 3/2/1 minimums"],
    [/\bsix or more games\b|\bRoad to six\b|\bAt six\b|\bsix games (played )?make\b|\bsix-game playoff floor\b/i, "six games (bidding takes three and the floor is twelve since 2026-12-11)"],
    [/\bunclaimed for 24 hours\b|\b24 hours of claims\b/i, "first-come waiver claims (one club at a time since v5.34)"],
    [/\blocks 30 minutes before its (game|puck drop)\b|\bat its lock, 30 minutes before its game\b/i, "a lineup deadline per game (the night's lock since v5.30)"],
    [/club room on Discord gets it|and in your club room/i, "the club room game-night post (off since v5.44)"]];
  for (const t of G.GUIDES) {
    const f = "tools/guides/s2/" + t + "/deck.html";
    if (!fs.existsSync(path.join(ROOT, f))) { A(t + ": deck.html exists", false); continue; }
    const deck = R(f), text = strip(deck) + " " + (metas[t] ? metas[t].title + " " + metas[t].sub + " " + metas[t].body + " " + metas[t].headline : "");
    const slides = (deck.match(/<section class="slide[ "]/g) || []).length;
    A(t + ": 1 to 8 content slides (the title slide makes it 9 at most)", slides >= 1 && slides <= G.MAX_SLIDES - 1, slides);
    A(t + ": no em dash, en dash or spaced hyphen", !/[\u2014\u2013]|\s-\s/.test(text), (text.match(/.{0,25}([\u2014\u2013]|\s-\s).{0,25}/) || [""])[0]);
    const stale = STALE.filter((s) => s[0].test(text)).map((s) => s[1]);
    A(t + ": no Season 1 number or retired mechanic", !stale.length, stale.join(", "));
    A(t + ": no British spelling the house bans", !/\b(colour|centre|defence|cancelled|grey|licence|organis)/i.test(text));
    A(t + ": no gendered pronoun for a member", !/\b(he|him|his|she|her|hers)\b/i.test(text), (text.match(/.{0,25}\b(he|him|his|she|her)\b.{0,25}/i) || [""])[0]);
    A(t + ": cites the rulebook", /Rule (S2\.\d|\d+\.\d+)/.test(text));
    const shots = fs.existsSync(path.join(ROOT, "tools/guides/s2", t, "shots.cjs")) ? R("tools/guides/s2/" + t + "/shots.cjs") : "";
    const named = [...deck.matchAll(/data-shot="([^"]+)"/g)].map((m) => m[1]);
    const missing = named.filter((s) => !new RegExp("snap\\(\\s*[a-zA-Z_$.]+\\s*,\\s*[\"'`]" + s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[\"'`]").test(shots));
    A(t + ": every capture the deck shows is one its shots file takes", !missing.length, missing.join(", "));
  }
  /* v5.04 (commissioner, 2026-12-02: "put the management faq posts into its own front office faq forum in the front office
     category"): the management guides moved from #front-office-help to #front-office-faq, which keeps the September
     forum's stored-id key; tools/front-office-faq-v504.test.mjs pins the forum itself */
  A("the management guides point at #front-office-faq's key, never #front-office-help or the old forum",
    /management: process\.env\.DISCORD_FRONT_OFFICE_FAQ \}/.test(R("tools/discord/post-faq-guides.mjs")) &&
    /discord_management_faq_channel_id, #front-office-faq/.test(R("tools/discord/post-faq-guides.mjs")) &&
    !/forumIds\s*=\s*\{[^}]*(DISCORD_MANAGEMENT_FAQ|DISCORD_FRONT_OFFICE_HELP)/.test(R("tools/discord/post-faq-guides.mjs")));

  console.log("\u2014 the slide builder");
  const bd = R("tools/guides/s2/build-deck.cjs"), css = R("tools/guides/s2/slides.css");
  A("a slide is exactly 1920x1080, checked", /\.slide \{ width: 1920px; height: 1080px;/.test(css) && /not 1920x1080/.test(bd));
  A("the PNGs are read back at 3840x2160 and the PDF pages at 1440x810 pt", /w !== 3840 \|\| h !== 2160/.test(bd) && /MediaBox\\s\*\\\[\\s\*0 0 1440 810/.test(bd));
  A("the legibility floors fail the build: body 36 px, 60 words, captures at 1.1x", /px < 36/.test(bd) && /words > 60/.test(bd) && /x < 1\.1/.test(bd));
  A("the builder refuses the house's banned dashes", /\[\\u2014\\u2013\]\|\\s-\\s/.test(bd));
  A("the slides use the Season 2 site's own tokens", /src\/s2\/css\/tokens\.css/.test(bd));
  A("no purple, gradient or glass in the slide styles", !/gradient|backdrop-filter|#5865f2|var\(--discord\)/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")));

  console.log("\u2014 the capture suite");
  const sh = R("tools/ui/guides/shots.test.cjs");
  A("captures come from the real site through the mock (live mode), never production", /live: true/.test(sh) && /S2_MOCK/.test(sh));
  A("every member is renamed and every capture is checked against the private denylist", /function fictional\(/.test(sh) && /nameMatcher\(loadDenylist/.test(sh) && /no real member name on the page/.test(sh));
  A("a hit deletes the capture", /fs\.rmSync\(file, \{ force: true \}\); return null;/.test(sh));
  A("captures are written outside the repo", /cghl-private/.test(sh) && /cghl-private/.test(bd));
  A("the bodies are the b-current recording, not the harness's older default", /s2_league-anon-2026-11-24b-current\.json/.test(sh));
  /* 2026-12-12 (commissioner: "Rebuild any FAQ files that hold old data or rules"): the recording's Season 2 row predates
     the rulings of 2026-12-11 (v5.34) and 2026-12-12 (v5.43), and the market world answers against twelve, $30M, three,
     two and one, and six games (tools/ui/market-world.cjs, shared with the site suites), so the kit lays production's
     rules over both, and the one league the market decks stage is Pittsburgh's fourteen on the thirteen-round scale */
  A("the kit lays Season 2's rules over the recording: fifteen, $32M, thirteen rounds, a twelve-game floor, three games, 6/4/1",
    /const S2_NOW = \{ roster_max: 15, salary_cap: 32000000, draft_rounds: 13, playoff_min_gp: 12 \};/.test(sh) && /bid_gp: 3 \}/.test(sh) &&
    /const QUOTA_NOW = \{ F: 6, D: 4, G: 1 \};/.test(sh) && /Object\.assign\(CUR\.seasons\.find\(\(x\) => x\.number === CUR\.season\), S2_NOW\)/.test(sh));
  A("every market world carries them: the Season 2 row, the market rules, each club's state and each pool row's games owed",
    /w\.s2 = Object\.assign\(\{ quota_min: Object\.assign\(\{\}, QUOTA_NOW\) \}, S2_NOW\); w\.rules = clone\(MK_NOW\)/.test(sh) && /x\.needs = Math\.max\(0, bidGp - x\.gp\); x\.eligible = x\.gp >= bidGp/.test(sh) &&
    /limit = s2\.roster_max \|\| 12, cap = s2\.salary_cap \|\| 30000000, mins = s2\.quota_min \|\|/.test(R("tools/ui/market-world.cjs")) && /" of " \+ c\.limit \+ " active/.test(R("tools/ui/market-world.cjs")));
  const hd = R("tools/guides/s2/bidding/handles.cjs"), H = require(path.join(ROOT, "tools/guides/s2/bidding/handles.cjs"));
  const pay = (r) => (r === 1 ? 3750000 : 3750000 - 250000 * (r - 1));
  const rounds = (hd.match(/\["\w+", "\w+", \d+, (\d+)\],?\s*\/\* round (\d+) \*\//g) || []).map((x) => x.match(/, (\d+)\],?\s*\/\* round (\d+)/)).map((m) => [+m[1], +m[2]]);
  A("Pittsburgh's picks are paid the thirteen-round scale (Rule S2.3), the AGM $2,000,000 and the Owner and GM $0",
    rounds.length === 8 && rounds.every(([s, r]) => s === pay(r)) && H.PIT.find((x) => x[0] === "HighDeke69")[3] === 2000000 && H.PIT.slice(0, 2).every((x) => x[3] === 0), rounds);
  A("rounds eleven to thirteen and ColdDeke77's round-five waiver complete it", H.EXTRA.map((x) => x[2]).join() === [pay(11), pay(12), pay(13)].join() && H.WAIVED === pay(5));
  const grp = (pos) => (pos === "G" ? "G" : /D$/.test(pos) ? "D" : "F"), roster = H.PIT.map((x) => x[1]).concat(H.EXTRA.map((x) => x[0]));
  const by = roster.reduce((o, pos) => (o[grp(pos)]++, o), { F: 0, D: 0, G: 0 }), total = H.PIT.concat(H.EXTRA.map((x) => [0, 0, 0, x[2]])).reduce((t, x) => t + x[3], 0);
  A("Pittsburgh carries fourteen of fifteen at the minimums or above (8 F, 4 D, 2 G) on $25M, $7M under the $32M cap",
    roster.length === 14 && by.F === 8 && by.D === 4 && by.G === 2 && total === 25000000, { by, total });
  A("the moves and bidding captures check those figures on the page", /14 of 15 active \\\(8 F, 4 D, 2 G\\\) · \\\$7M cap room/.test(R("tools/guides/s2/moves/shots.cjs")) &&
    /14 of 15 active, 1 held by a bid you lead/.test(R("tools/guides/s2/bidding/shots.cjs")) && /0 spots and \\\$5\\\.75M/.test(R("tools/guides/s2/bidding/shots.cjs")));

  console.log("\u2014 the poster");
  const P = await import(path.join(ROOT, "tools/discord/post-faq-guides.mjs"));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "faq-v494-"));
  const png = (w, h) => { const b = Buffer.alloc(33); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0); b.write("IHDR", 12, "ascii"); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
  const guide = (topic, count, w, h, pdf) => { const d = path.join(tmp, topic); fs.mkdirSync(d, { recursive: true });
    for (let i = 1; i <= count; i++) fs.writeFileSync(path.join(d, topic + "-" + String(i).padStart(2, "0") + ".png"), png(w, h));
    if (pdf) fs.writeFileSync(path.join(d, topic + ".pdf"), "%PDF-1.4\n"); };
  const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re.test(e.message); } };
  guide("signup", 9, 3840, 2160, true);
  const ok = P.guideFiles(tmp, "signup");
  A("nine 16:9 slides and the PDF make ten files, the PDF last", ok.length === 10 && ok[9].name === "signup.pdf" && ok[0].name === "signup-01.png");
  guide("week", 10, 3840, 2160, true);
  A("a tenth slide is refused, never trimmed", throws(() => P.guideFiles(tmp, "week"), /at most 9/));
  guide("pool", 3, 2400, 4800, true);
  A("a slide that is not 16:9 is refused", throws(() => P.guideFiles(tmp, "pool"), /not 16:9/));
  guide("loadout", 3, 3840, 2160, false);
  A("a guide with no PDF is refused", throws(() => P.guideFiles(tmp, "loadout"), /no loadout\.pdf/));
  A("a guide with no slides is refused", throws(() => P.guideFiles(tmp, "office"), /no slides/));
  fs.rmSync(tmp, { recursive: true, force: true });
  const body = P.threadBody({ title: "T", content: "C https://chelgamingleague.com", files: ok }, "123");
  A("the thread's message has no link previews and pings nobody", (body.message.flags & 4) === 4 && JSON.stringify(body.message.allowed_mentions) === JSON.stringify({ parse: [] }));
  A("the thread carries its tag and names every file", JSON.stringify(body.applied_tags) === '["123"]' && body.message.attachments.length === 10);
  const post = R("tools/discord/post-faq-guides.mjs");
  /* the September defect was [...pages, pdf].slice(0, 10): an eleventh file dropped without a word */
  A("no silent cut at ten files", !/\]\.slice\(0, ?10\)/.test(post));
  A("a missing forum tag stops the run unless --no-tags", /tags not on the forum/.test(post) && /--no-tags/.test(post));
  A("dry run is the default and nothing is ever deleted", /const post = flag\("--post"\)/.test(post) && !/"DELETE"/.test(post));
  A("old threads are retired by archive and lock, which is reversible", /archived: true, locked: true/.test(post));

  console.log("— the loadout guide: banned X-Factors by color and banned builds, then the rules (2026-12-12)");
  /* commissioner, 2026-12-12: "edit the loadout bans FAQ pdf to be 1 or 2 pages. The first pages should show every single
     banned trait separated by color and use the specific colors so people do not get confused", then "also list the
     banned player builds in the first page as well. Page 2 can be used to state the main rules regarding loadouts."
     Both pages are checked against Rule 4.5's own text, so a change to the rule fails here until the guide follows it. */
  const rbx = { window: {}, CG: {} }; require("vm").createContext(rbx); require("vm").runInContext(R("src/live/part3_content.js"), rbx);
  const r45 = rbx.CG.CONTENT.rulebook.chapters.flatMap((c) => c.sections).find((x) => x.id === "4.5").paragraphs.join(" ");
  const every = ((r45.match(/banned at every tier the game offers them: ([^.]+)\./) || [])[1] || "").split(/, | and /).filter(Boolean);
  const redOnly = ((r45.match(/banned at the Red tier only: (.+?), each of which may be equipped below that tier/) || [])[1] || "").split(/, | and /).filter(Boolean);
  /* v5.46 (commissioner, 2026-12-12: "can you also ban Red No Contest?"): three at the Red tier only */
  A("Rule 4.5 names six abilities banned at every tier and three at the Red tier only", every.length === 6 && redOnly.length === 3, every.concat(redOnly));
  const ld = R("tools/guides/s2/loadout/deck.html");
  const slides = ld.split(/<section class="slide[ "]/).slice(1);
  A("one or two pages: two content slides and no title slide", slides.length === 2 && metas.loadout && metas.loadout.cover === false);
  /* page 1, the X-Factor chart: one row per ability, one column per tier color, EA's icon in that color where the
     ability is banned and Allowed where it is not */
  const ICON = { "Truculence": "truculence", "Spark Plug": "spark_plug", "Hipster": "hipster", "Pressure+": "pressure_plus", "Unstoppable Force": "unstoppable", "Big Rig": "big_rig", "Stick ’Em Up": "stick_em_up", "Big Tipper": "big_tipper", "No Contest": "no_contest" };
  const COLORS = ["gold", "blue", "red"];
  const cells = (li) => [...li.matchAll(/<span class="c">([\s\S]*?)<\/span>/g)].map((c) => c[1]);
  const icon = (n, c) => '<img data-art="xf/' + ICON[n] + "_" + c + '.png" alt="">';
  const lis = [...(((slides[0] || "").match(/<ul class="xf">([\s\S]*?)<\/ul>/) || [])[1] || "").matchAll(/<li( class="head")?>([\s\S]*?)<\/li>/g)];
  const head = lis.filter((m) => m[1]);
  const rows = lis.filter((m) => !m[1]).map((m) => ({ name: (m[2].match(/^<span>([^<]+)<\/span>/) || [])[1], cells: cells(m[2]) }));
  A("page 1: the chart's columns are Gold, Blue and Red, in that order", head.length === 1 && JSON.stringify(cells(head[0][2])) === '["Gold","Blue","Red"]');
  A("page 1: a row per banned ability in the rule's order, each once, none the rule does not name", rows.length === every.length + redOnly.length && JSON.stringify(rows.map((r) => r.name)) === JSON.stringify(every.concat(redOnly)), rows.map((r) => r.name));
  A("page 1: each ability banned at every tier shows EA's gold, blue and red icon for it", every.length === 6 &&
    every.every((n) => { const r = rows.find((x) => x.name === n); return !!r && JSON.stringify(r.cells) === JSON.stringify(COLORS.map((c) => icon(n, c))); }));
  A("page 1: the three Red-tier-only abilities read Allowed in gold and blue and show the red icon", redOnly.length === 3 &&
    redOnly.every((n) => { const r = rows.find((x) => x.name === n); return !!r && JSON.stringify(r.cells) === JSON.stringify(["<em>Allowed</em>", "<em>Allowed</em>", icon(n, "red")]); }));
  const HEX = { gold: "#cca65f", blue: "#5785cd", red: "#f94d19" };
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(", ");
  A("each color's band is the color the game shows (sampled from the icons' frames), over its own column and its tint",
    /\.xf \{ --gold: #cca65f; --blue: #5785cd; --red: #f94d19; \}/.test(css) && COLORS.every((c, i) =>
      new RegExp("\\.xf \\.head > \\.c:nth-child\\(" + (i + 2) + "\\) \\{ background: var\\(--" + c + "\\); \\}").test(css) &&
      new RegExp("\\.xf li > \\.c:nth-child\\(" + (i + 2) + "\\) \\{ background: rgba\\(" + rgb(HEX[c]) + ", ").test(css)));
  /* page 1, the builds card: Rule 4.5 bans at forward the Enforcer and every defenseman build, on defense the Enforcer
     Defenseman and every forward build. The card names the two enforcers once (banned at both positions), then the rest
     by position; "Defensive, Offensive, Two-Way and Puck-Moving Defenseman" shares its last word. */
  const names = (x) => x.replace(/\s*\([^)]*\)/g, "").split(/,\s*(?:or\s+)?/).map((y) => y.trim()).filter(Boolean);
  const fm = r45.match(/A forward may not use the (.+?) build, nor any defenseman build: ([^.]+)\./);
  const dm = r45.match(/A defenseman may not use the (.+?) build, nor any forward build: ([^.]+)\./);
  const banF = fm ? names(fm[1]).concat(names(fm[2])) : [], banD = dm ? names(dm[1]).concat(names(dm[2])) : [];
  const both = banF.filter((x) => banD.includes(x));
  const same = (x, y) => JSON.stringify(x.slice().sort()) === JSON.stringify(y.slice().sort());
  A("Rule 4.5 bans six builds at forward and eight on defense, the two enforcers at both", banF.length === 6 && banD.length === 8 && same(both, ["Enforcer", "Enforcer Defenseman"]), { banF, banD });
  const card = ((slides[0] || "").match(/<div class="builds">([\s\S]*?)<\/ul>/) || [])[1] || "";
  const line = (label) => ((card.match(new RegExp("<li><b>" + label + "</b>(.*?)</li>")) || [])[1] || "").replace(/<[^>]+>/g, "");
  const items = (x) => x.split(/,\s*|\s+and\s+/).map((y) => y.trim()).filter(Boolean);
  const fwd = items(line("At forward"));
  const fwdFull = fwd.length && / Defenseman$/.test(fwd[fwd.length - 1]) ? fwd.map((x) => x.replace(/ Defenseman$/, "") + " Defenseman") : fwd;
  A("page 1: the builds banned at every position are the two enforcers", same(items(line("Every position")), both), line("Every position"));
  A("page 1: at forward, every other build the rule bans there (the defenseman builds)", same(fwdFull, banF.filter((x) => !both.includes(x))), fwdFull);
  A("page 1: on defense, every other build the rule bans there (the forward builds)", same(items(line("On defense")), banD.filter((x) => !both.includes(x))), line("On defense"));
  /* page 2, the main loadout rules: the special-character classes are the rule's own names, and each line is pinned to
     the Rule 4.5 sentence it shortens */
  const classes = ((r45.match(/pre-built classes such as ([^)]+)\)/) || [])[1] || "").split(/,\s*(?:and\s+)?/).filter(Boolean);
  const p2 = (slides[1] || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  A("Rule 4.5 names seven special-character classes", classes.length === 7, classes);
  A("page 2: hand-built created players only; pre-built loadouts, every class the rule names, mascots and their cosmetics are out",
    /Hand-built created players only: no pre-built loadouts, special characters \(/.test(p2) && classes.every((c) => p2.includes(c)) && /mascots or their cosmetics/.test(p2) &&
    /standard created players only, built by hand/.test(r45) && /Every pre-built loadout the game offers is banned/.test(r45) && /every special or mascot character/.test(r45));
  /* v5.84 (commissioner, 2026-12-17, approving the position-ruling list: "Approve all (a)"), edit 6: Rule 4.5 now says "the position they play", as the deck already did, so a registered defenseman
     playing forward is not read as bound to a defense build */
  A("page 2: a legal build for the position played", /Use a legal build for the position you play\./.test(p2) && /a legal build for the position they play/.test(r45));
  A("page 2: anything banned restarts the game with its stats wiped and costs the player a minor; refusing forfeits (Rule 3.2)",
    /Anything banned: the game restarts with its stats wiped and the player serves a minor\. Refusing to restart forfeits \(Rule 3\.2\)\./.test(p2) &&
    /the statistics of the stopped sitting are removed/.test(r45) && /serves one \(1\) minor penalty/.test(r45) && /declines to restart forfeits the game under Rule 3\.2/.test(r45));
  A("page 2: managers check builds before lineups lock", /Managers check builds before lineups lock\./.test(p2) && /before lineups lock under Rule 5\.3/.test(r45));
  A("every picture a deck names is in tools/guides/art", G.GUIDES.every((t) => [...R("tools/guides/s2/" + t + "/deck.html").matchAll(/data-art="([^"]+)"/g)].every((m) => fs.existsSync(path.join(ROOT, "tools/guides/art", m[1])))));
  A("a guide may drop its title slide (\"cover\" true or false only), and every other slide keeps its footer",
    /meta\.cover === false \? "" : title/.test(bd) && /if \(!s\.classList\.contains\("title"\)\) s\.insertAdjacentHTML/.test(bd) && /typeof meta\.cover !== "boolean"/.test(R("tools/guides/s2/guides.cjs")));
  A("art is checked, redrawn at three times its slide size before the PDF, and a PDF over 8 MB fails the build",
    /no picture tools\/guides\/art\//.test(bd) && /querySelectorAll\("img\[data-art\]"\)/.test(bd) && /r\.width \* 3/.test(bd) && /toDataURL\("image\/png"\)/.test(bd) &&
    /--allow-file-access-from-files/.test(bd) && /\.pdf is over 8 MB/.test(bd));
  console.log("— the seven guides replaced on 2026-12-27 (v6.19's rules)");
  /* commissioner, 2026-12-27: "Replace the guides". Four posted guides still gave the steps from before v6.19: a club asks
     for a pool player only on the day of the game, and only when fewer than six of its own said Available (Rule S2.5), and
     a nominee accepts before anyone votes (Rule 2.6). They also still gave the first bid night, Dec 19, and 8:30 PM ET as
     every night's lock, which Wed, Jan 6 is not (its first game moved to 8:35 PM ET, so that night locks at 8:05). Each
     line is checked beside the sentence of the Season 2 rulebook it shortens, so a change to the rule fails here until the
     guide follows it. Only these four: the other guides are reposted when the commissioner says so.
     The same day, asked about three more: "Replace all three". Game night and your game week gave 8:30 PM ET as every
     night's deadline, and sign up still told a member to register by Dec 11 for a draft held on Dec 12. The two left as
     posted are loadout and moves. */
  const s2x = { window: { S2: {} } }; require("vm").createContext(s2x); require("vm").runInContext(R("src/s2/js/rulebook.js"), s2x);
  const s2rule = (id) => strip(s2x.window.S2.RB.chapters.flatMap((c) => c.sections).find((x) => x.id === id).paragraphs.join(" "));
  const four = {}, open4 = {};
  for (const t of ["pool", "bidding", "office", "draft", "gamenight", "week", "signup"]) { four[t] = strip(R("tools/guides/s2/" + t + "/deck.html")).replace(/ ([.,:?)])/g, "$1").replace(/\( /g, "("); open4[t] = metas[t].sub + " " + metas[t].body; }
  for (const t in four) {
    const all = four[t] + " " + open4[t];
    A(t + ": no semicolon (commissioner, 2026-12-22)", !all.includes(";"), (all.match(/.{0,30};.{0,30}/) || [""])[0]);
    A(t + ": 8:30 PM ET is never given as every night's lock", !/8:30/.test(all.replace(/8:30 PM ET most nights/g, "")), (all.replace(/8:30 PM ET most nights/g, "").match(/.{0,30}8:30.{0,30}/) || [""])[0]);
    A(t + ": the first bid night is over", !/Dec 19/.test(all));
  }
  for (const t of ["pool", "bidding", "office", "gamenight", "week"]) A(t + ": Wed, Jan 6 locks at 8:05 PM ET", /8:05 PM ET on Wed, Jan 6/.test(four[t]));
  for (const t of ["pool", "bidding", "signup"]) A(t + ": the bid nights left are Jan 9 and Jan 16", /Jan 9 and Jan 16/.test(four[t]));
  A("a pool player is asked for only on the day of the game, in both guides and both openers (Rule S2.5)",
    /only on the day its game is played/.test(s2rule("S2.5")) && [four.pool, four.bidding, open4.pool, open4.bidding].every((x) => /on the day of the game/i.test(x)));
  A("...and only when fewer than six of the club's own said Available",
    /in which, when the request is made, fewer than six \(6\) of the club's eligible rostered players have said they are available/.test(s2rule("S2.5")) &&
    /Only for a game in which fewer than six of your eligible players said Available\. Each of them plays before any pool player, at any position\./.test(four.bidding) &&
    /Under 6 of a club's own players Available: only then may it ask you for that game/.test(four.pool) && /only when fewer than six of your own said Available for it/.test(open4.bidding));
  A("a nominee accepts before the vote, in the office guide, its opener and the draft guide (Rule 2.6)",
    /It goes to the vote only if the nominee accepts it/.test(s2rule("2.6")) && /They accept first The nomination waits at the top of their Inbox/.test(four.office) &&
    /Accept: league staff and the commissioners vote\. Decline: it closes, and the Owner may nominate someone else\./.test(four.office) &&
    /accepts or declines in their Inbox first, then league staff and the commissioners vote/.test(open4.office) && /They accept first, then the league office votes\./.test(four.draft) && /A GM nominee accepts before the vote/.test(open4.draft));
  A("the office guide shows the nomination and the nominee's own card", /data-shot="nominate"/.test(R("tools/guides/s2/office/deck.html")) && /data-shot="answer"/.test(R("tools/guides/s2/office/deck.html")) && !/Dec 12|Before the draft/.test(four.office));
  A("a drafted player's bidding opens at their last salary, if higher (Rule S2.6)",
    /The opening bid on a player selected in the Season 2 draft is instead the salary the player carried/.test(s2rule("S2.6")) && /A drafted player opens at their last salary, if higher\./.test(four.bidding));
  A("the draft board is the front office's and the commissioners' (Rule 2.8)",
    /visible only to that club.s management and the commissioners/.test(s2rule("2.8")) && /Only your front office and the commissioners see it \(Rule 2\.8\)/.test(four.draft));
  /* the captures: requests open only on a game's own day (camp.js), so both request pages are staged on one */
  const ps = R("tools/guides/s2/pool/shots.cjs"), bs = R("tools/guides/s2/bidding/shots.cjs"), etDay = (iso) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  A("the pool guide's pictures are taken on a game's own day", etDay((ps.match(/clock: "([^"]+)"/) || [])[1]) === (ps.match(/game_nights: \[\{ night: "([^"]+)"/) || [])[1]);
  A("the bidding guide's requests are taken on a game's own day and its bids on Sat, Jan 9, with one game the club may not ask for",
    etDay((bs.match(/GAME_DAY = "([^"]+)"/) || [])[1]) === (bs.match(/night: gameDay \? "([^"]+)"/) || [])[1] && etDay((bs.match(/BID_NIGHT = "([^"]+)"/) || [])[1]) === "2027-01-09" &&
    /Not open: 7 of Pittsburgh's eligible rostered players said Available\|false/.test(bs));
  A("a night's lineups are all due at its lock, in the game night and game week guides (Rule 5.3)",
    /The lineup deadline for every game of a night is the night's lineup lock, thirty \(30\) minutes before the night's first scheduled puck drop: a club that has not set a full lineup of six \(6\) for a game by then forfeits/.test(s2rule("5.3")) &&
    /Due 30 minutes before the night's first game: 8:30 PM ET most nights, 8:05 PM ET on Wed, Jan 6\./.test(four.gamenight) && /No full six filed by then forfeits the game\./.test(four.gamenight) &&
    /Lineups are due 30 minutes before the night's first game\./.test(four.week));
  A("a sheet waiting on the Owner past the deadline does not count (Rule 2.6)",
    /A move that can no longer be made by then \(a lineup past its lock, /.test(s2rule("2.6")) && /A GM's or AGM's sheet counts only if approved before the deadline\./.test(four.gamenight));
  A("a club's own Available players come before any pool player, at any position, in both guides (Rule S2.5)",
    /every one of its eligible rostered players who has said they are available for that game \(Rule 5\.1\) is dressed in it, whatever their positions/.test(s2rule("S2.5")) &&
    /Your eligible players who said Available all dress before any pool player, at any position\./.test(four.gamenight) && /Said Available\? You play before any pool player, at any position\./.test(four.week));
  A("pool requests: fewer than six, on game day, before the night's lock, three a night (Rule S2.5)",
    /A club may use at most three \(3\) different training camp pool players across a night/.test(s2rule("S2.5")) && /Requests and answers close at the night's lineup lock/.test(s2rule("S2.5")) &&
    /Fewer than six\? Request pool players on game day, before the night's lock: three a night at most\./.test(four.gamenight));
  A("codes come 30 minutes before the night's first puck drop (Rule 4.2)",
    /released together, thirty \(30\) minutes before the night's first scheduled puck drop/.test(s2rule("4.2")) &&
    /Codes reach both clubs' players 30 minutes before the night's first puck drop: 8:30 PM ET most nights, 8:05 PM ET on Wed, Jan 6\./.test(four.week));
  A("two weeks with no answer: a warning or removal, as Rule 5.1 says",
    /The review may result in a warning or in the player's removal from the club's roster/.test(s2rule("5.1")) && /No answer two weeks running\? Staff may warn or remove you\./.test(four.week));
  A("rosters freeze at the end of Jan 22, and the playoffs need a roster spot then (Rules 2.4 and 8.3)",
    /After the deadline, rosters are frozen/.test(s2rule("2.4")) && /were on the club's roster at the movement deadline/.test(s2rule("8.3")) &&
    /Rosters freeze at the end of Fri, Jan 22\./.test(four.gamenight) && /Fri, Jan 22 playoffs need a roster spot at its end/.test(four.signup));
  A("a sign-up now joins the training camp pool, never the draft (Rule 0.3)",
    /A player who registers after the cutoff, at any point in the season, remains eligible to play and joins the training camp pool rather than being drafted/.test(s2rule("0.3")) &&
    /It says you are in the training camp pool/.test(four.signup) && /You join the training camp pool/.test(open4.signup) && !/Dec 1[126]|to be in the draft|draft you|survey/i.test(four.signup + open4.signup));
  A("...until the end of Jan 22, and after it a sign-up is for the next draft",
    /A player who registers after the movement deadline enters the following season's draft pool/.test(s2rule("0.3")) && /Season 2 takes sign-ups until the end of Fri, Jan 22\./.test(four.signup) &&
    /Sign-ups after Fri, Jan 22 are for next season's draft\./.test(four.signup) && /Season 2 takes sign-ups until the end of Fri, Jan 22\./.test(open4.signup));
  A("the console name is for league staff and the player's own club, and all three details lock at sign-up (Rule 1.1)",
    /it is shown to the management of the player's club and to league staff rather than publicly/.test(s2rule("1.1")) && /are fixed once the player has signed up for a season/.test(s2rule("1.1")) &&
    /league staff and your club's management see it, never the public\./.test(four.signup) && /they lock once you sign up\./.test(four.signup));
  A("a late sign-up is never given the full twelve-game floor (Rule 8.3 prorates it)",
    /A player first placed on a club's roster after the season's first regular-season game needs the same share of that figure/.test(s2rule("8.3")) && !/12-game|twelve/i.test(four.signup));
  /* the kit's night is Wed, Dec 16, moved on by whole days, so each guide's pictures sit on the night its clock names */
  const kitNight = (R("tools/ui/guides/shots.test.cjs").match(/const NIGHT = \["([^"]+)"/) || [])[1];
  for (const [t, day] of [["gamenight", "2027-01-07"], ["week", "2027-01-13"]]) {
    const src = R("tools/guides/s2/" + t + "/shots.cjs"), days = +(src.match(/(\d+) \* 864e5/) || [])[1];
    A(t + ": its pictures are taken on a night that starts at 9:00 PM ET, " + day, etDay((src.match(/clock: "([^"]+)"/) || [])[1]) === day && etDay(Date.parse(kitNight) + days * 864e5) === day);
  }
  const ss = R("tools/guides/s2/signup/shots.cjs"), sd = etDay((ss.match(/clock: "([^"]+)"/) || [])[1]);
  A("the sign-up guide's pictures are taken after the draft, while sign-ups are open", sd > "2026-12-12" && sd <= "2027-01-22" && /world: "schedule"/.test(ss) && !/world: "signup"/.test(ss), sd);
  A("column headings count toward the 60 words", /querySelectorAll\("h1, h2, h3, p, li, \.note, \.fact, \.kicker"\)/.test(bd));

  console.log("— the release (v5.02: the guides went up on Discord)");
  /* v5.02 (2026-12-02, commissioner: "Post them for me"): the nine guides were posted from the bot server; the changelog
     entry is found by version, never by changelog[0] */
  const vm = require("vm"), cx = { window: {}, CG: {} }; vm.createContext(cx); vm.runInContext(R("src/live/part3_content.js"), cx);
  const e = (cx.CG.CONTENT.rulebook.changelog || []).find((c) => c.version === "5.02");
  A("the 5.02 changelog entry records the guides", !!e && /FAQ guides/.test(e.summary) && e.items.some((x) => /#player-faq/.test(x)) && e.items.some((x) => /#front-office-help/.test(x)));
  A("the entry keeps the house rules (no em or en dashes, no spaced hyphens)", !!e && !/[\u2014\u2013]|\s-\s/.test(e.summary + " " + e.items.join(" ")));
  A("the Season 2 site carries the same entry", /The Discord FAQ guides are rewritten for Season 2/.test(R("src/s2/js/rulebook.js")));
  console.log("\n" + (fails ? fails + " of " + n + " FAILED" : "all " + n + " passed"));
  process.exit(fails ? 1 : 0);
})();
