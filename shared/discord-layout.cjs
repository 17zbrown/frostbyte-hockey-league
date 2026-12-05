/* v4.78 (2026-12-01): the Discord server's layout, declared once. The commissioner reviewed it as a mockup (eleven
   versions, 2026-11-28 to 2026-12-01) and then said: "push this new layout to the real discord server including the
   onboarding layout." The sweep (jobs/discord-sync.js ensureLayout) renames and moves what is declared here into place
   and keeps it there; the pickup bot (netlify/functions/discord-interactions.js) and the lobby clock (jobs/lfg-timers.js)
   read the drop-in channel's name from here, because the bot finds that room BY NAME and a second copy of the name
   would let the two drift apart (the trap the rename of #pickup-games to #drop-ins would otherwise have sprung).

   What the commissioner ruled along the way, quoted:
   - categories, top to bottom (2026-12-01): "move Commissioner and staff categories to be below the League category
     then the front office category goes below staff and above general", Drop In Games next ("add the custom lobbies into
     the bottom of the drop in games category"), "then the individual club rooms".
   - "remove #lfg so people are guided to #pickup-games to use the dedicated feature and change it to #Drop-Ins"
     (2026-11-30), and "add a game voice 3 to pickup games".
   - "I would like to keep the website channel" (2026-12-01).
   - #league-forums opens to every member and joins onboarding, #software-updates moves to Staff, #member-departures moves
     to League, and one name for drop-ins everywhere ("Add 2, 3, 4, and 5"; "yes rename everything", 2026-12-01).

   Rooms the layout drops are NOT deleted from here: removals go through app_config.discord_reap with explicit ids the
   commissioner approved, as every removal always has. Nothing in this file deletes anything. */

/* The drop-in room: /join and /leave work only here. A lobby room is named DROP_IN_ROOM_PREFIX + a short id, which can
   never equal the channel's own name. */
exports.DROP_IN_CHANNEL = "drop-ins";
exports.DROP_IN_ROOM_PREFIX = "drop-in-";

/* The categories, in the order the server shows them. `old` names are adopted and renamed in place, so a category keeps
   its id, its permissions and its rooms. */
exports.CATEGORY_LAYOUT = [
  { key: "information", name: "Information" },
  { key: "league", name: "League", old: ["Games"] },
  { key: "commissioners", name: "Commissioners" },
  { key: "staff", name: "Staff" },
  { key: "front-office", name: "Front Office", old: ["Team Management"] },
  { key: "general", name: "General" },
  { key: "drop-in", name: "Drop In Games", old: ["Pickup Lobbies"] },
  { key: "clubs", name: "Clubs", old: ["Team Rooms"] },
];
/* A category the layout empties. It is only a place to look for a room on its way out; it is never created, and it is
   removed through discord_reap once it is empty. */
exports.RETIRED_CATEGORIES = [{ key: "player-transactions", name: "Player Transactions" }];
/* The categories whose rooms are private by construction (by key). */
exports.PRIVATE_CATEGORY_KEYS = ["commissioners", "staff", "front-office", "clubs"];

/* Each category's rooms in the order they are shown. type: 0 text (the default), 2 voice, 15 forum. `old`: names
   adopted and renamed in place (history, pins, webhooks and links kept). `from`: other categories (by key) the room may
   still sit in, so it is found there and moved; a room is looked for ONLY in its own category and these, never by name
   across the whole server (the Season 1 staff #draft-room shares a name with the public one). `create`: the sweep makes
   it when it is missing; every other room is made by the code that owns it, so a declared room that cannot be found is
   reported as an error. `open`: every member may read and post. `feed`: a private read-only feed (readers read,
   posters post). Lobby rooms and club rooms are not listed: the pickup bot and the club reconcile make those. */
exports.CHANNEL_LAYOUT = {
  information: [
    { name: "welcome" }, { name: "rules" }, { name: "website" }, { name: "announcements" },
    { name: "season", old: ["season-signups"] },
  ],
  league: [
    { name: "games", old: ["game-scores"] },
    { name: "league-moves", old: ["transactions"], from: ["player-transactions"] },
    { name: "member-departures", from: ["information"] },
    { name: "news", from: ["information"] },
    { name: "draft-room", old: ["draft-hub"] },
    { name: "training-camp", old: ["free-agency"], from: ["player-transactions"] },
  ],
  commissioners: [{ name: "commissioner-chat" }, { name: "bot-logs" }],
  staff: [
    { name: "staff-chat", old: ["staff-general"] },
    { name: "staff-notifications", old: ["staff-casework"] },
    { name: "software-updates", from: ["commissioners"], feed: { readers: ["staff"], posters: ["commissioner"] } },
    { name: "Staff Voice", type: 2, old: ["staff-room"] },
  ],
  "front-office": [
    { name: "management-announcements" }, { name: "owners-chat" }, { name: "management-chat" },
    { name: "trade-block", from: ["player-transactions"] },
    /* v5.04 (2026-12-02): the front office's guides in a forum of their own, just above the one where clubs ask the office
       (as #player-faq sits above #league-forums). Commissioner: "put the management faq posts into its own front office
       faq forum in the front office category". jobs/discord-sync.js ensureFaqForums keeps it (stored id, permissions,
       topic, tags); the old names are the forum's September name, which the sweep gave its replacement that day, and the
       name the September forum carried by hand */
    { name: "front-office-faq", type: 15, old: ["management-faq", "mgnt-faq"] },
    { name: "front-office-help", type: 15, old: ["management-forums", "management-help"] },
    /* v5.10 (commissioner, 2026-12-04): #club-ids removed, no longer kept */
    { name: "Management Voice", type: 2 },
  ],
  general: [
    { name: "general-chat" }, { name: "trash-talk" }, { name: "highlight-reel" },
    { name: "player-faq", type: 15 }, { name: "league-forums", type: 15, open: true }, { name: "General Voice", type: 2 },
  ],
  "drop-in": [
    { name: exports.DROP_IN_CHANNEL, old: ["pickup-games"], from: ["general"] },
    { name: "Game Voice 1", type: 2, from: ["league"], create: true },
    { name: "Game Voice 2", type: 2, from: ["league"], create: true },
    { name: "Game Voice 3", type: 2, create: true },
  ],
};

/* Discord's Community settings (server settings that are not a channel), kept by the sweep. Channels by name within
   their category. systemFlags are the bits of system_channel_flags this layout owns: 1 hides Discord's own join message
   (the welcome bot greets each member, one greeting not two), 4 the server setup tips, 8 the sticker replies to a join;
   bit 2 (boost thank yous) stays off, so boosts are thanked. */
exports.COMMUNITY_SETTINGS = {
  rules: { category: "information", name: "rules" },
  updates: { category: "commissioners", name: "bot-logs" },
  safety: { category: "commissioners", name: "bot-logs" },
  system: { category: "information", name: "welcome" },
  systemFlagsOwned: 1 | 2 | 4 | 8,
  systemFlags: 1 | 4 | 8,
  defaultNotifications: 1,   /* ONLY_MENTIONS: a new member's busy feeds show an unread dot, not a buzz */
  contentFilter: 2,          /* ALL_MEMBERS: Discord requires the media filter on a Community server */
};

/* the webhooks that post into a room other than their own today: each is moved (same URL, same name) into the room its
   feed now posts in. The schedule and standings join #games; the front-office seat changes join #management-announcements. A webhook on file that is gone is an
   error the sync reports, never replaced by a guess. */
exports.HOOK_MOVES = [
  { cfgKey: "discord_schedule_webhook", category: "league", name: "games" },
  { cfgKey: "discord_standings_webhook", category: "league", name: "games" },
  { cfgKey: "discord_mgmt_moves_webhook", category: "front-office", name: "management-announcements" },
];
