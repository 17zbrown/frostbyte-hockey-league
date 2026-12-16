// v5.64: club stickers, one for each club of the season in play, made from its logo on the site.
// Run: node tools/club-stickers-v564.test.mjs
//
// Commissioner, 2026-12-16: "update the discord server's sticker lineup of all the teams using the teams' logos from the
// website. Remove all the currently un used teams from the sticker options." The sweep (jobs/discord-sync.js
// syncClubStickers) makes a sticker for every club of the season in play that has none and keeps its words in step with
// the club; it never deletes one. Removals go through discord_reap's sticker list (reapStickers) with ids the commissioner
// approves, read from diag=guild. This file drives those functions against a stubbed Discord and Supabase, and checks the
// PNG padding that turns a wide or tall logo into an exact 320 x 320 sticker. Discord ids are built at run time: the repo is
// public and tools/s2-privacy.test.cjs keeps every 17 to 19 digit run out of the lines a checkout adds.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

process.env.SUPABASE_URL ||= "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "k";
process.env.DISCORD_BOT_TOKEN ||= "t";
process.env.DISCORD_GUILD_ID ||= "guild1";
const G = process.env.DISCORD_GUILD_ID;

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${p || x === undefined ? "" : "  : " + (typeof x === "string" ? x : JSON.stringify(x))}`); };

/* ---- a PNG writer and reader of this file's own (the PNG spec's filters, Paeth in its textbook form) ---- */
const SIG = Buffer.from("89504e470d0a1a0a", "hex");
const CRC = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => (zlib.crc32 ? zlib.crc32(b) : (() => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; })());
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "latin1"), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function pixels(w, h, seed = 7) {   /* varied colors and alpha, so every filter predicts something */
  const px = Buffer.alloc(w * h * 4); let s = seed;
  for (let i = 0; i < px.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; px[i] = (s >> 16) & 255; }
  return px;
}
function encodePng(w, h, px, { filterOf = (y) => y % 5, ctype = 6, idatParts = 1, extra = [] } = {}) {
  const bpp = 4, stride = w * bpp, raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const f = filterOf(y); raw[y * (stride + 1)] = f;
    for (let x = 0; x < stride; x++) {
      const o = px[y * stride + x], a = x >= bpp ? px[y * stride + x - bpp] : 0, b = y ? px[(y - 1) * stride + x] : 0, c = y && x >= bpp ? px[(y - 1) * stride + x - bpp] : 0;
      let pred = 0;
      if (f === 1) pred = a; else if (f === 2) pred = b; else if (f === 3) pred = (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      raw[y * (stride + 1) + 1 + x] = (o - pred) & 255;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = ctype;
  const z = zlib.deflateSync(raw), step = Math.ceil(z.length / idatParts), idats = [];
  for (let i = 0; i < z.length; i += step) idats.push(chunk("IDAT", z.subarray(i, i + step)));
  return Buffer.concat([SIG, chunk("IHDR", ihdr), ...extra, ...idats, chunk("IEND", Buffer.alloc(0))]);
}
function decodePng(buf) {
  const out = { types: [], crcOk: true, filters: new Set() };
  let idat = [];
  for (let p = 8; p < buf.length; ) {
    const len = buf.readUInt32BE(p), type = buf.toString("latin1", p + 4, p + 8);
    if (crc32(buf.subarray(p + 4, p + 8 + len)) !== buf.readUInt32BE(p + 8 + len)) out.crcOk = false;
    out.types.push(type);
    if (type === "IHDR") { out.w = buf.readUInt32BE(p + 8); out.h = buf.readUInt32BE(p + 12); out.depth = buf[p + 16]; out.ctype = buf[p + 17]; }
    if (type === "IDAT") idat.push(buf.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = out.w * 4;
  out.px = Buffer.alloc(stride * out.h);
  for (let y = 0; y < out.h; y++) { out.filters.add(raw[y * (stride + 1)]); raw.copy(out.px, y * stride, y * (stride + 1) + 1, (y + 1) * (stride + 1)); }
  return out;
}
/* is `src` (w x h) centered in the 320 square, with every other pixel transparent and zero? */
function centered(d, src, w, h) {
  const ox = Math.floor((320 - w) / 2), oy = Math.floor((320 - h) / 2);
  for (let y = 0; y < 320; y++) for (let x = 0; x < 320; x++) {
    const i = (y * 320 + x) * 4, inside = x >= ox && x < ox + w && y >= oy && y < oy + h;
    for (let k = 0; k < 4; k++) {
      const want = inside ? src[((y - oy) * w + (x - ox)) * 4 + k] : 0;
      if (d.px[i + k] !== want) return `pixel ${x},${y} byte ${k}: ${d.px[i + k]} not ${want}`;
    }
  }
  return true;
}

const mod = await import(new URL("../jobs/discord-sync.js", import.meta.url).pathname);
const I = mod._internals;
const src = R("jobs/discord-sync.js");

console.log("# the padding: a logo set in the middle of a transparent 320 x 320 square, never stretched or cut");
{
  A("the sizes come from Discord's rules: 320 px, 512 KiB, slots 5/15/30/60 by Boost level, two uploads a sweep",
    I.STICKER_PX === 320 && I.STICKER_MAX_BYTES === 512 * 1024 && JSON.stringify(I.STICKER_SLOTS) === "[5,15,30,60]" && I.STICKERS_PER_RUN === 2);
  for (const [label, w, h, opts] of [
    ["a wide logo (7 x 5), rows in all five filters", 7, 5, {}],
    ["a tall logo (5 x 9), its data in three IDAT chunks and a text chunk ahead of it", 5, 9, { idatParts: 3, extra: [chunk("tEXt", Buffer.from("Software\0test", "latin1"))] }],
    ["a logo as wide as the square (320 x 300), every row Paeth", 320, 300, { filterOf: () => 4 }],
    ["an odd margin (8 x 7 leaves 156 and 156.5 px)", 8, 7, { filterOf: (y) => (y * 3) % 5 }],
  ]) {
    const px = pixels(w, h, w * 31 + h);
    const out = await I.padPngSquare(encodePng(w, h, px, opts));
    const d = decodePng(out);
    A(label + ": a 320 x 320 8-bit RGBA PNG, every chunk's check sum right", d.w === 320 && d.h === 320 && d.depth === 8 && d.ctype === 6 && d.crcOk, d);
    A("...written unfiltered, the logo centered, every other pixel transparent", d.filters.size === 1 && d.filters.has(0) && centered(d, px, w, h) === true, centered(d, px, w, h));
    A("...and nothing but the image is kept (IHDR, IDAT, IEND)", d.types.join() === "IHDR,IDAT,IEND", d.types.join());
  }
  const square = encodePng(320, 320, pixels(320, 320));
  A("a logo already 320 x 320 goes up exactly as the transformer sent it", (await I.padPngSquare(square)) === square);
  const refuse = async (buf) => { try { await I.padPngSquare(buf); return null; } catch (e) { return String(e.message); } };
  A("a logo larger than the square is refused, naming its size", /321x10, not inside 320x320/.test(await refuse(encodePng(321, 10, pixels(321, 10)))), await refuse(encodePng(321, 10, pixels(321, 10))));
  A("a PNG that is not 8-bit RGBA is refused by name, never uploaded wrong", /color type 2/.test(await refuse(encodePng(4, 4, pixels(4, 4), { ctype: 2 }))));
  A("a file that is not a PNG is refused", /not a PNG/.test(await refuse(Buffer.from("ffd8ffe000104a464946", "hex"))));
  const broken = encodePng(9, 9, pixels(9, 9));
  A("damaged pixel data is refused, not padded", (await refuse(Buffer.concat([broken.subarray(0, broken.length - 30), broken.subarray(broken.length - 12)]))) !== null);
}

/* ---- a stubbed Discord, Supabase and image transformer ---- */
let seq = 0;
const sf = (ms = Date.parse("2026-08-04T12:00:00Z")) => String(((BigInt(ms) - 1420070400000n) << 22n) + BigInt(++seq));
const ID = { bruins: sf(), s1: sf(), stars: sf(), mammoth: sf() };
const LOGO = { BOS: [24, 24], NYI: [30, 29], SEA: [25, 31], CHI: [32, 28], UTA: [32, 24] };
const logoPng = {};
for (const [code, [w, h]] of Object.entries(LOGO)) logoPng[code] = { w, h, px: pixels(w, h, w + h), png: encodePng(w, h, pixels(w, h, w + h)) };
const team = (code, name, city) => ({ id: "t-" + code.toLowerCase(), code, name, city, logo_url: `https://sb.invalid/storage/v1/object/public/team-logos/${code.toLowerCase()}-1.webp` });
const TEAMS = () => [team("BOS", "Bruins", "Boston"), team("NYI", "Islanders", "New York"), team("SEA", "Kraken", "Seattle"), team("CHI", "Blackhawks", "Chicago"), team("UTA", "Mammoth", "Utah")];
let W;
function world(over = {}) {
  W = { tier: 2, cfg: {}, calls: [], logoType: "image/png", uploadAnswer: 200, deleteAnswer: 204, stickers: [
    { id: ID.bruins, name: "bruins", description: "Chel Gaming Bruins", tags: "hockey,bruins,BOS,boston", available: true },
    { id: ID.s1, name: "S1 Champions", description: "Boston Bruins, CGHL Season 1 champions", tags: "trophy", available: true },
    { id: ID.stars, name: "stars", description: "Chel Gaming Stars", tags: "hockey,stars,DAL,dallas", available: true },
    { id: ID.mammoth, name: "mammoth", description: "Chel Gaming Mammoth", tags: "hockey,mammoth,UTA,utah", available: true },
  ], ...over };
}
const J = (b, s = 200) => new Response(b === null ? null : JSON.stringify(b), { status: s, headers: { "content-type": "application/json", "retry-after": "0" } });
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url), m = (opts.method || "GET").toUpperCase(), call = { m, u, headers: opts.headers || {}, body: opts.body };
  W.calls.push(call);
  if (u.startsWith("https://sb.invalid/storage/v1/render/image/public/team-logos/")) {
    const code = u.split("/team-logos/")[1].split("-")[0].toUpperCase();
    return new Response(logoPng[code].png, { status: 200, headers: { "content-type": W.logoType } });
  }
  if (u.startsWith("https://sb.invalid/rest/v1/app_config")) {
    if (m === "POST") { const b = JSON.parse(opts.body); W.cfg[b.key] = b.value; call.saved = b; return new Response(null, { status: 201 }); }
    const k = decodeURIComponent((u.match(/key=eq\.([^&]+)/) || [])[1] || "");
    return J(k in W.cfg ? [{ value: W.cfg[k] }] : []);
  }
  const p = u.replace("https://discord.com/api/v10", "");
  if (p === `/guilds/${G}` && m === "GET") return J({ id: G, premium_tier: W.tier, stickers: W.stickers.map((s) => ({ ...s })) });
  if (p === `/guilds/${G}/roles` && m === "GET") return J([{ id: G, name: "@everyone", position: 0, permissions: "0" }]);
  if (p === `/guilds/${G}/channels` && m === "GET") return J([]);
  if (p === `/guilds/${G}/stickers` && m === "POST") {
    const f = opts.body, file = f.get("file");
    call.form = { name: f.get("name"), description: f.get("description"), tags: f.get("tags"), type: file.type, fileName: file.name, png: Buffer.from(await file.arrayBuffer()) };
    const made = { id: sf(Date.parse("2026-12-16T22:00:00Z")), name: call.form.name, description: call.form.description, tags: call.form.tags, available: true };
    W.stickers.push(made);   /* Discord keeps it even when the answer is lost on the way back */
    return W.uploadAnswer === 200 ? J(made) : J({ message: "upstream" }, W.uploadAnswer);
  }
  let mm;
  if ((mm = p.match(new RegExp(`^/guilds/${G}/stickers/(\\d+)$`)))) {
    const s = W.stickers.find((x) => x.id === mm[1]);
    if (m === "PATCH") { const b = JSON.parse(opts.body); call.json = b; Object.assign(s, b); return J({ ...s }); }
    if (m === "DELETE") {
      if (W.deleteAnswer === 403) return J({ message: "Missing Permissions", code: 50013 }, 403);
      if (!s) return J({ message: "Unknown Sticker", code: 10060 }, 404);
      W.stickers = W.stickers.filter((x) => x !== s); return J(null, 204);
    }
  }
  throw new Error("unexpected fetch " + m + " " + u);
};
const discordWrites = () => W.calls.filter((c) => c.u.startsWith("https://discord.com") && c.m !== "GET");
const uploads = () => W.calls.filter((c) => c.m === "POST" && c.u.endsWith(`/guilds/${G}/stickers`));
const patches = () => W.calls.filter((c) => c.m === "PATCH");
const state = () => JSON.parse(W.cfg[I.CLUB_STICKERS_KEY] || "{}");
const run = async (teams = TEAMS()) => { W.calls = []; const sum = { errors: [] }; await I.syncClubStickers(teams, sum); return sum; };

console.log("\n# the first sweep: the August stickers of clubs still playing are adopted and renamed, two new ones made");
{
  world();
  const sum = await run();
  const byId = (id) => patches().find((c) => c.u.endsWith("/stickers/" + id));
  A("the Bruins' August sticker is adopted and given the club's name, full name and search words",
    JSON.stringify(byId(ID.bruins) && byId(ID.bruins).json) === JSON.stringify({ name: "Bruins", description: "Boston Bruins", tags: "hockey,bruins,BOS,boston" }), byId(ID.bruins));
  A("...and the Mammoth's", JSON.stringify(byId(ID.mammoth) && byId(ID.mammoth).json) === JSON.stringify({ name: "Mammoth", description: "Utah Mammoth", tags: "hockey,mammoth,UTA,utah" }));
  const up = uploads();
  A("two uploads this sweep, the first two clubs with no sticker, in the clubs' order", up.length === 2 && up[0].form.name === "Islanders" && up[1].form.name === "Kraken", up.map((c) => c.form && c.form.name));
  A("...each named for the club, with its full name and search words",
    up[0].form.description === "New York Islanders" && up[0].form.tags === "hockey,islanders,NYI,newyork" && up[1].form.tags === "hockey,kraken,SEA,seattle", up[0].form);
  A("...sent as a multipart form (no JSON content type; fetch writes the boundary)", up.every((c) => c.body instanceof FormData && !("Content-Type" in c.headers)), up.map((c) => c.headers));
  const d = decodePng(up[1].form.png);
  A("...the file a PNG, image/png, exactly 320 x 320, under 512 KiB", up.every((c) => c.form.type === "image/png" && c.form.png.length <= 512 * 1024) && d.w === 320 && d.h === 320 && d.crcOk, { w: d.w, h: d.h });
  A("...made from the club's own logo, centered and padded (the Kraken's 25 x 31)", centered(d, logoPng.SEA.px, 25, 31) === true, centered(d, logoPng.SEA.px, 25, 31));
  A("the logo is asked of the transformer at sticker size, as the role icon's path does it",
    W.calls.some((c) => c.u.includes("/render/image/public/team-logos/nyi-1.webp?width=320&height=320&resize=contain")));
  A("the third club waits for the next sweep", state().clubs && state().clubs.CHI === "next-run", state().clubs);
  A("nothing is deleted, and the champions sticker and the Stars' sticker are never touched",
    !discordWrites().some((c) => c.m === "DELETE") && !W.calls.some((c) => c.u.includes(ID.s1) || c.u.includes(ID.stars)));
  A("the run counts what it did and reports no error", sum.clubStickersMade === 2 && sum.clubStickersRenamed === 2 && sum.errors.length === 0, sum);
  const st = state();
  A("each club's sticker id, the logo it shows and the words written are kept",
    st.applied["t-bos"].id === ID.bruins && st.applied["t-nyi"].src.endsWith("/nyi-1.webp") && !!st.applied["t-nyi"].fields
    && st.applied["t-sea"].id === W.stickers.find((s) => s.name === "Kraken").id, st.applied);
}

console.log("\n# the next sweeps finish the set and then go quiet");
{
  let sum = await run();
  A("the second sweep makes the last one and renames nothing", uploads().length === 1 && uploads()[0].form.name === "Blackhawks" && patches().length === 0, discordWrites().map((c) => c.m + " " + c.u));
  sum = await run();
  A("the third sweep writes nothing to Discord", discordWrites().length === 0 && sum.errors.length === 0, sum);
  A("...every club is ok", Object.values(state().clubs).every((v) => v === "ok") && Object.keys(state().clubs).length === 5, state().clubs);
  await run();
  A("a sweep with nothing new writes nothing at all (no state write either)", discordWrites().length === 0 && !W.calls.some((c) => c.m === "POST"));
  A("one sticker per club now, by name", ["Bruins", "Islanders", "Kraken", "Blackhawks", "Mammoth"].every((n) => W.stickers.filter((s) => s.name === n).length === 1), W.stickers.map((s) => s.name));
}

console.log("\n# changes on the site follow; changes on Discord are left alone");
{
  const teams = TEAMS(); teams[4].name = "Yetis"; teams[4].city = "Salt Lake";
  await run(teams);
  const p = patches();
  A("a club renamed on the site renames its sticker, found by its id", p.length === 1 && p[0].u.endsWith("/stickers/" + ID.mammoth) && p[0].json.name === "Yetis" && p[0].json.description === "Salt Lake Yetis", p.map((c) => c.json));
  A("...and no new sticker is made for the new name", uploads().length === 0);
  W.stickers.find((s) => s.id === ID.bruins).name = "B's";
  await run(teams);
  A("a sticker renamed by hand on Discord is left as it is", patches().length === 0 && discordWrites().length === 0);
  const moved = TEAMS(); moved[1].logo_url = moved[1].logo_url.replace("nyi-1", "nyi-2"); moved[4] = teams[4];
  await run(moved);
  A("a club whose logo changed is reported stale-logo, and nothing is replaced or deleted here", state().clubs.NYI === "stale-logo" && discordWrites().length === 0, state().clubs);
  const old = state().applied["t-nyi"].id;
  W.stickers = W.stickers.filter((s) => s.id !== old);   /* the office reaped the old one */
  await run(moved);
  A("...once the old sticker is reaped, the next sweep makes the new one from the new logo",
    uploads().length === 1 && uploads()[0].form.name === "Islanders" && W.calls.some((c) => c.u.includes("/nyi-2.webp?width=320")) && state().applied["t-nyi"].src.endsWith("/nyi-2.webp"));
}

console.log("\n# limits and failures");
{
  world({ tier: 0, stickers: Array.from({ length: 5 }, (_, i) => ({ id: sf(), name: "old" + i })) });
  let sum = await run([team("NYI", "Islanders", "New York")]);
  A("no free slot (five at Boost level 0, all used): no upload, the club reported no-slot", uploads().length === 0 && state().clubs.NYI === "no-slot" && sum.errors.length === 0, state().clubs);

  world({ uploadAnswer: 500 });
  sum = await run([team("NYI", "Islanders", "New York")]);
  A("an upload whose answer is lost is sent once, never retried into a second sticker", uploads().length === 1, uploads().length);
  A("...and reported as an unknown outcome", sum.errors.some((e) => e.clubSticker === "NYI" && /delivery unknown/.test(e.error)) && state().clubs.NYI === "error", sum.errors);
  W.uploadAnswer = 200;
  sum = await run([team("NYI", "Islanders", "New York")]);
  A("...the next sweep finds the sticker that did land by its name and makes no second one",
    uploads().length === 0 && W.stickers.filter((s) => s.name === "Islanders").length === 1 && state().clubs.NYI !== "error", { clubs: state().clubs, w: discordWrites().map((c) => c.m) });

  world({ logoType: "image/webp" });
  sum = await run([team("SEA", "Kraken", "Seattle")]);
  A("a logo the transformer sends as WebP is refused by name, nothing uploaded", uploads().length === 0 && sum.errors.some((e) => e.clubSticker === "SEA" && /webp/.test(e.error)), sum.errors);

  world();
  const bare = team("SEA", "Kraken", "Seattle"); bare.logo_url = null;
  sum = await run([bare]);
  A("a club with no logo is reported no-logo, nothing uploaded", uploads().length === 0 && state().clubs.SEA === "no-logo");

  world();
  await run([]);
  A("no clubs read this run: no Discord call at all (the sweep has reported the failed read)", W.calls.length === 0);
}

console.log("\n# the reap's sticker list: explicit ids, deleted one by one, reported");
{
  world();
  const sum = { errors: [] };
  W.calls = [];
  await I.reapStickers([ID.stars, sf()], sum);   /* the second is already gone (404) */
  const dels = W.calls.filter((c) => c.m === "DELETE");
  A("each id is one DELETE on the guild's sticker", dels.length === 2 && dels[0].u.endsWith(`/guilds/${G}/stickers/${ID.stars}`), dels.map((c) => c.u));
  A("...a sticker already gone counts as done", sum.reapedStickers === 2 && sum.errors.length === 0, sum);
  A("...and the named sticker is gone while the others stay", !W.stickers.some((s) => s.id === ID.stars) && W.stickers.some((s) => s.id === ID.s1));
  const s2 = { errors: [] }; W.calls = [];
  await I.reapStickers([Number(ID.s1.slice(0, 15)), "abc"], s2);
  A("ids that are not strings of digits are refused, and nothing is called", W.calls.length === 0 && s2.errors.length === 2, s2.errors);
  const s3 = { errors: [] }; W.calls = []; W.deleteAnswer = 403;
  await I.reapStickers([ID.s1], s3);
  A("a refusal is reported and not retried", W.calls.length === 1 && s3.errors.length === 1 && /403/.test(s3.errors[0].error), s3.errors);
  const s4 = { errors: [] };
  await I.reapStickers(ID.s1, s4);
  A("a list that is not a list is an error, not a skip", s4.errors.length === 1);
  const s5 = { errors: [] }; W.calls = [];
  await I.reapStickers(undefined, s5);
  A("a reap with no sticker list does nothing", W.calls.length === 0 && s5.errors.length === 0);
}

console.log("\n# diag=guild lists every sticker with its id, and the slots");
{
  world(); W.calls = [];
  const d = await mod.ops.diagGuild();
  A("each sticker with its id, name, words and whether it is usable", Array.isArray(d.stickers) && d.stickers.length === 4
    && d.stickers.some((s) => s.id === ID.s1 && s.name === "S1 Champions" && s.tags === "trophy" && s.available === true), d.stickers);
  A("the server's sticker slots at its Boost level (30 at level 2)", d.stickerSlots === 30, d.stickerSlots);
  A("...and it only reads", W.calls.every((c) => c.m === "GET"));
}

console.log("\n# the wiring in the sweep");
{
  const body = src.slice(src.indexOf("async function syncClubStickers"), src.indexOf("\n}\n", src.indexOf("async function syncClubStickers")));
  A("the sticker step never deletes", body.length > 500 && !/DELETE/.test(body));
  const icons = src.indexOf("await syncRoleIcons(guildRoles, teams, roleId, sum)"), stick = src.indexOf("await syncClubStickers(teams, sum)");
  A("the sweep runs it on the season's clubs, after the role icons, its failure recorded", icons > 0 && stick > icons
    && /try \{ await syncClubStickers\(teams, sum\); \} catch \(e\) \{ sum\.errors\.push\(\{ clubStickers: String\(e\.message \|\| e\) \}\); \}/.test(src));
  A("the reap removes the stickers it is given", /await reapStickers\(reap\.stickers, sum\);/.test(src));
  const start = src.indexOf('key: "rl_discord-sync_result"'), report = src.slice(start, src.indexOf("errCount: sum.errors.length", start));
  A("the run report counts stickers made, renamed and reaped",
    /clubStickersMade: sum\.clubStickersMade \|\| 0/.test(report) && /clubStickersRenamed: sum\.clubStickersRenamed \|\| 0/.test(report) && /reapedStickers: sum\.reapedStickers \|\| 0/.test(report));
  A("the sweep reads each club's city, for the full name", /teams\?select=id,code,name,city,/.test(src));
  A("a sticker upload is one shot in dApi", /isOneShotPost = \(method, path\) => method === "POST" && \(.*\\\/stickers\$/.test(src));
}

/* ---- the changelog entry, by version, in both books ---- */
const ctx = { CG: {} }; vm.createContext(ctx); vm.runInContext(R("src/live/part3_content.js"), ctx);
const e = ((ctx.CG.CONTENT && ctx.CG.CONTENT.rulebook && ctx.CG.CONTENT.rulebook.changelog) || []).find((x) => x.version === "5.64");
A("the 5.64 changelog entry exists", !!e);
if (e) {
  const all = [e.summary].concat(e.items || []).join(" ");
  A("it says each club of the season has a sticker made from its logo", /sticker/i.test(e.summary) && /logo/i.test(all), e.summary);
  A("it says no rules changed", /No rules changed/.test(all));
  A("no code names, no dashes", !/discord_reap|syncClubStickers|reapStickers|app_config|premium_tier|diag=/.test(all) && !/[–—]| - /.test(all));
}
const s2c = { window: {} }; vm.createContext(s2c); vm.runInContext(R("src/s2/js/rulebook.js"), s2c);
const s2e = ((s2c.window.S2 && s2c.window.S2.RB && s2c.window.S2.RB.changelog) || []).find((x) => x.version === "5.64");
A("the Season 2 site's rulebook carries the 5.64 entry as the live book has it", !!e && !!s2e && s2e.dateIso === e.dateIso && s2e.summary === e.summary, s2e);

console.log(ok ? "\nALL OK" : "\nSOME CHECKS FAILED");
process.exit(ok ? 0 : 1);
