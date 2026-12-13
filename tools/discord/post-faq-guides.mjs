#!/usr/bin/env node
/* Post the FAQ guides into the Discord forums, one thread per guide: its 16:9 slides inline and the same guide as one PDF.
   v4.94 (2026-12-01), for the Season 2 guides (tools/guides/s2; commissioner: "rewrite all the FAQs to match the new site
   design and rules", then "Make sure they are all in 16x9 ratio"). The September version posted the Season 1 posters.
     node tools/discord/post-faq-guides.mjs <out-dir> [--only a,b] [--forum player|management] [--dry | --post] [--no-tags]
     node tools/discord/post-faq-guides.mjs --list-old
     node tools/discord/post-faq-guides.mjs --retire <threadId,threadId,...>
   <out-dir> holds build-deck.cjs's output: <topic>/<topic>-01.png ... and <topic>/<topic>.pdf.
   --dry (the default) reads the forums and prints the plan (forum, title, tag, every file with its size and dimensions)
   and posts NOTHING. --post posts it. --forum keeps the plan to one forum: v5.04 moved the management guides to
   #front-office-faq, and "--only loadout" alone would have posted the banned list in #player-faq a second time. --list-old lists every thread in the FAQ forums (read only), so the old Season 1
   guides can be found; there can be two or more under one title (some were reissued). --retire archives and locks the
   named threads (reversible: their replies stay readable); this script never deletes anything.
   Env: DISCORD_BOT_TOKEN, DISCORD_PLAYER_FAQ (app_config.discord_player_faq_channel_id), DISCORD_FRONT_OFFICE_FAQ
   (app_config.discord_management_faq_channel_id, #front-office-faq), and for --list-old DISCORD_GUILD_ID and, optionally,
   DISCORD_FRONT_OFFICE_HELP (app_config.discord_mgmt_room_management_help_id, read only: v5.02 posted the management
   guides there). v5.04 (commissioner, 2026-12-02: "put the management faq posts into its own front office faq forum in
   the front office category"): the management guides post to #front-office-faq, never #front-office-help (where clubs ask
   the office) and never the deleted #mgnt-faq. The token lives on the bot VM (/etc/chel-bot.env); load it into the
   process environment, never echo it.
   Fails loud, before anything is posted: a guide with no PDF or no slides, more than nine slides (ten files a message),
   a slide that is not exactly 16:9, a file over 8 MB, a forum that is not a forum, or a tag the forum does not have
   (unless --no-tags, the commissioner's call). The September version silently dropped files past ten and silently
   posted untagged. */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { noLinkPreviews } from "../../shared/discord-links.cjs";
import { GUIDES, FORUMS, MAX_SLIDES, readMeta } from "../guides/s2/guides.cjs";

const MAX_BYTES = 8 * 1024 * 1024;
export const pngSize = (buf) => (buf.length > 24 && buf.toString("ascii", 1, 4) === "PNG" ? [buf.readUInt32BE(16), buf.readUInt32BE(20)] : null);
/* one guide's files, checked: the slides in order, then the PDF; throws with the reason instead of trimming anything */
export function guideFiles(dir, topic) {
  const at = path.join(dir, topic);
  const slides = fs.existsSync(at) ? fs.readdirSync(at).filter((f) => new RegExp("^" + topic + "-\\d+\\.png$").test(f)).sort() : [];
  const pdf = path.join(at, topic + ".pdf");
  if (!slides.length) throw new Error(topic + ": no slides in " + at + " (run tools/guides/s2/build-deck.cjs " + topic + ")");
  if (!fs.existsSync(pdf)) throw new Error(topic + ": no " + topic + ".pdf in " + at);
  if (slides.length > MAX_SLIDES) throw new Error(topic + ": " + slides.length + " slides; a post carries at most " + MAX_SLIDES + " and the PDF (split the guide)");
  slides.forEach((f, i) => { if (f !== topic + "-" + String(i + 1).padStart(2, "0") + ".png") throw new Error(topic + ": slide files are not numbered 01 to " + slides.length + " (" + f + ")"); });
  const out = slides.map((f) => path.join(at, f)).concat([pdf]).map((file) => {
    const buf = fs.readFileSync(file), wh = file.endsWith(".png") ? pngSize(buf) : null;
    if (file.endsWith(".png") && (!wh || wh[0] * 9 !== wh[1] * 16)) throw new Error(path.basename(file) + " is " + (wh ? wh.join("x") : "not a PNG") + ", not 16:9");
    if (buf.length > MAX_BYTES) throw new Error(path.basename(file) + " is " + (buf.length / 1048576).toFixed(1) + " MB; the limit here is 8 MB");
    if (file.endsWith(".pdf") && buf.toString("ascii", 0, 5) !== "%PDF-") throw new Error(path.basename(file) + " is not a PDF");
    return { file, name: path.basename(file), bytes: buf.length, wh, type: file.endsWith(".pdf") ? "application/pdf" : "image/png" };
  });
  return out;
}
/* the whole plan: one entry per (guide, forum); the management forum is #front-office-faq (v5.04) */
export function buildPlan(dir, only, forum = null) {
  /* a --forum with no value or a wrong one is refused, never read as "every forum" */
  if (forum !== null && ["player", "management"].indexOf(forum) < 0) throw new Error("--forum is player or management, not " + (forum || "nothing"));
  const plan = [];
  for (const topic of GUIDES) {
    if (only && only.length && only.indexOf(topic) < 0) continue;
    const { meta } = readMeta(topic);
    const files = guideFiles(dir, topic);
    const content = meta.body + "\n\nThe slides are below, and the PDF is the same guide in one file.";
    if (content.length > 2000) throw new Error(topic + ": the opening text is over 2000 characters");
    for (const f of FORUMS[meta.forum]) if (!forum || f === forum) plan.push({ topic, forum: f, title: meta.title, tag: meta.tag, content, files });
  }
  if (only && only.length) for (const t of only) if (GUIDES.indexOf(t) < 0) throw new Error("no guide " + t + " (known: " + GUIDES.join(", ") + ")");
  return plan;
}
/* the thread create body: no link previews, no pings */
export function threadBody(item, tagId) {
  return noLinkPreviews({ name: item.title, applied_tags: tagId ? [tagId] : [],
    message: { content: item.content, allowed_mentions: { parse: [] }, attachments: item.files.map((f, i) => ({ id: i, filename: f.name })) } });
}

async function main(argv) {
  const flag = (n) => argv.indexOf(n) > -1, val = (n) => (argv.indexOf(n) > -1 ? argv[argv.indexOf(n) + 1] : null);
  const BOT = process.env.DISCORD_BOT_TOKEN;
  if (!BOT) throw new Error("DISCORD_BOT_TOKEN is unset");
  async function api(method, p, body, headers) {
    for (let i = 0; i < 5; i++) {
      const r = await fetch("https://discord.com/api/v10" + p, { method, headers: { Authorization: "Bot " + BOT, ...(headers || {}) }, body });
      if (r.status === 429) { const j = await r.json().catch(() => ({})); await new Promise((res) => setTimeout(res, Math.ceil((j.retry_after || 1.5) * 1000))); continue; }
      const t = await r.text();
      if (!r.ok) throw new Error(method + " " + p + " -> " + r.status + " " + t.slice(0, 200));
      return t ? JSON.parse(t) : null;
    }
    throw new Error("rate limited five times: " + method + " " + p);
  }
  const forumIds = { player: process.env.DISCORD_PLAYER_FAQ, management: process.env.DISCORD_FRONT_OFFICE_FAQ };

  if (flag("--retire")) {
    const ids = (val("--retire") || "").split(",").filter((x) => /^\d{17,20}$/.test(x));
    if (!ids.length) throw new Error("--retire needs thread ids, comma separated");
    for (const id of ids) {
      const th = await api("PATCH", "/channels/" + id, JSON.stringify({ archived: true, locked: true }),
        /* v5.46: the audit-log reason names no season; a reissued Season 2 guide is retired the same way (the loadout guide,
           2026-12-12, commissioner: "archive and lock the two old loadout threads" after the new ones post) */
        { "Content-Type": "application/json", "X-Audit-Log-Reason": encodeURIComponent("Guide retired; a newer copy of this guide replaces it") });
      console.log("retired " + id + " \"" + th.name + "\" (archived " + th.thread_metadata.archived + ", locked " + th.thread_metadata.locked + ")");
    }
    return;
  }
  if (flag("--list-old")) {
    const guild = process.env.DISCORD_GUILD_ID;
    if (!guild) throw new Error("--list-old needs DISCORD_GUILD_ID");
    const parents = Object.assign({}, forumIds, process.env.DISCORD_FRONT_OFFICE_HELP ? { "front-office-help": process.env.DISCORD_FRONT_OFFICE_HELP } : {});
    const nameOf = Object.fromEntries(Object.entries(parents).filter((e) => e[1]).map(([k, v]) => [v, k]));
    const rows = (await api("GET", "/guilds/" + guild + "/threads/active")).threads.filter((t) => nameOf[t.parent_id]);
    for (const id of Object.keys(nameOf)) {
      let before = null;
      for (;;) {
        const pg = await api("GET", "/channels/" + id + "/threads/archived/public?limit=100" + (before ? "&before=" + encodeURIComponent(before) : ""));
        rows.push(...pg.threads);
        if (!pg.has_more || !pg.threads.length) break;
        before = pg.threads[pg.threads.length - 1].thread_metadata.archive_timestamp;
      }
    }
    const made = (id) => new Date(Number((BigInt(id) >> 22n) + 1420070400000n)).toISOString().slice(0, 10);
    for (const t of rows.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1)))
      console.log([t.id, nameOf[t.parent_id], made(t.id), t.thread_metadata.archived ? "archived" : "open", t.thread_metadata.locked ? "locked" : "", (t.message_count || 0) + " msgs", "owner " + t.owner_id, JSON.stringify(t.name)].join("\t"));
    return;
  }

  const dir = argv.find((a) => !a.startsWith("--") && a !== val("--only") && a !== val("--forum"));
  if (!dir) throw new Error("usage: post-faq-guides.mjs <out-dir> [--only a,b] [--forum player|management] [--dry | --post] [--no-tags]");
  const plan = buildPlan(dir, (val("--only") || "").split(",").filter(Boolean), flag("--forum") ? val("--forum") || "" : null);
  const post = flag("--post"), noTags = flag("--no-tags");
  const forums = {};
  for (const f of new Set(plan.map((x) => x.forum))) {
    if (!forumIds[f]) throw new Error((f === "player" ? "DISCORD_PLAYER_FAQ" : "DISCORD_FRONT_OFFICE_FAQ") + " is unset");
    forums[f] = await api("GET", "/channels/" + forumIds[f]);
    if (forums[f].type !== 15) throw new Error("#" + forums[f].name + " is type " + forums[f].type + ", not a forum (15)");
  }
  const tagOf = (item) => { const t = (forums[item.forum].available_tags || []).find((x) => x.name === item.tag); return t ? t.id : null; };
  const missing = plan.filter((x) => !tagOf(x));
  if (missing.length && !noTags) throw new Error("tags not on the forum: " + [...new Set(missing.map((x) => "#" + forums[x.forum].name + " \"" + x.tag + "\""))].join(", ") + " (add them, or pass --no-tags)");
  for (const item of plan) {
    console.log((post ? "POST " : "PLAN ") + "#" + forums[item.forum].name + " \"" + item.title + "\" tag " + (noTags ? "(none)" : item.tag) + ", " + item.files.length + " files: " +
      item.files.map((f) => f.name + (f.wh ? " " + f.wh.join("x") : "") + " " + Math.round(f.bytes / 1024) + " KB").join(", "));
    if (!post) continue;
    const fd = new FormData();
    fd.append("payload_json", JSON.stringify(threadBody(item, noTags ? null : tagOf(item))));
    item.files.forEach((f, i) => fd.append("files[" + i + "]", new Blob([fs.readFileSync(f.file)], { type: f.type }), f.name));
    const th = await api("POST", "/channels/" + forumIds[item.forum] + "/threads", fd);
    console.log("  thread " + th.id + " https://discord.com/channels/" + th.guild_id + "/" + th.id);
  }
  if (!post) console.log("dry run: nothing posted (" + plan.length + " threads planned); --post posts them");
}
/* run only as a command; a test imports the checks above without touching Discord */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).catch((e) => { console.error("post-faq-guides: " + (e && e.message || e)); process.exit(1); });
