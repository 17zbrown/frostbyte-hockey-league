/* v5.50 (2026-12-13): the name the Drop-In cards show beside a member's Discord mention, defined once for the two
   places that post them: the pickup bot (netlify/functions/discord-interactions.js) and the lobby clock
   (jobs/lfg-timers.js, bundled into the lfg-timers Edge job, so edge/jobs.json lists this file).

   The EA ID comes first, so players can find each other in NHL. A member with no EA ID on file is shown by their site
   name (gamertag, else display_name), marked "(site name)" so nobody searches NHL for it. NEVER the console name
   (profiles.platform_gamertag): Rule 1.1 shows it only to the member, their club's management and league staff, and
   these cards post in public channels (the queue card in #drop-ins). Until v5.50 both readers fell back to it, and
   v5.48's column revoke could not reach them because they read with the service role.

   Every name sits in inline code, where Discord shows a member's own text literally: no markdown, links or mentions
   (many site names carry an underscore, which Discord would read as italics). Only a backtick could end the code early,
   so it becomes a plain quote. */
const code = (s) => "`" + s.replace(/`/g, "'") + "`";
const first = (...xs) => xs.map((x) => String(x == null ? "" : x).trim()).find(Boolean) || "";

/* v6.03: the same inline code for any other member text the Drop-In bot prints (a server nickname in a kick line). */
exports.inCode = (s) => code(String(s == null ? "" : s));

/* The only profile columns the Drop-In readers select. */
exports.DROP_IN_NAME_COLUMNS = "discord_id,ea_id,gamertag,display_name";

/* A profile row to what follows the member's mention on a card ("" when there is nothing to show). */
exports.dropInTag = (p) => {
  const r = p || {};
  const ea = first(r.ea_id);
  if (ea) return code(ea);
  const site = first(r.gamertag, r.display_name);
  return site ? code(site) + " (site name)" : "";
};

/* The footer of every card that carries these names, kept beside the rule that makes it true. Discord shows a footer
   as plain text, so the backticks print as they are. */
exports.DROP_IN_NAMES_FOOTER = "Names in `code` are EA IDs: search those in NHL, not the Discord names. " +
  "(site name) marks a player with no EA ID on file, shown by their league site name.";
