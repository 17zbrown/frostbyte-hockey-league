/* v4.94: the Season 2 FAQ guides, one definition for the slide builder (build-deck.cjs) and the poster
   (tools/discord/post-faq-guides.mjs). Posting order is this order. forum "player" posts to #player-faq, "management" to
   #front-office-faq (v5.04; v5.02 posted them in #front-office-help, and the old #mgnt-faq is not a destination: its
   Season 1 guides retire with it), "both" to each. */
const fs = require("fs"), path = require("path");
exports.GUIDES = ["signup", "week", "pool", "loadout", "office", "draft", "gamenight", "moves", "bidding"];
exports.FORUMS = { player: ["player"], management: ["management"], both: ["player", "management"] };
/* Discord carries ten files on a message: nine slides (the title slide first, which is the forum card's picture) and the PDF.
   Loadout guide, 2026-12-12 (after v5.43; commissioner: "edit the loadout bans FAQ pdf to be 1 or 2 pages"): "cover": false
   in meta.json drops the title slide, and the first content slide is the card. */
exports.MAX_SLIDES = 9;
exports.readMeta = function readMeta(topic) {
  if (exports.GUIDES.indexOf(topic) < 0) throw new Error("no guide " + topic + " (known: " + exports.GUIDES.join(", ") + ")");
  const dir = path.join(__dirname, topic);
  const meta = JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8"));
  for (const k of ["forum", "title", "headline", "sub", "tag", "body"]) if (!meta[k]) throw new Error(topic + "/meta.json: " + k + " is missing");
  if (!exports.FORUMS[meta.forum]) throw new Error(topic + "/meta.json: forum must be player, management or both");
  if (meta.title.length > 100) throw new Error(topic + "/meta.json: a thread title is at most 100 characters");
  if (meta.body.length > 280) throw new Error(topic + "/meta.json: body is at most 280 characters");
  if ("cover" in meta && typeof meta.cover !== "boolean") throw new Error(topic + "/meta.json: cover is true or false, not " + JSON.stringify(meta.cover));
  return { dir, meta };
};
