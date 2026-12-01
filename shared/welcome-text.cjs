/* v4.78 (2026-12-01): the #welcome greeting, one definition for the two lanes that post it: the gateway bot's instant
   greeting (bot/handlers.mjs) and the backstop sweep (jobs/discord-welcome.js). They were two copies marked KEEP IN SYNC.

   Commissioner, 2026-12-01: "reduce the text in the welcome channel now that we are adding the community onboarding
   which shows you everything that is mentioned in the welcome notice for each player." The short greeting points a new
   member to the Server Guide. Bots can read the Server Guide but never write it, so the commissioner pastes it in the
   desktop app; the short greeting is used only while app_config.discord_welcome_guide is "on", which is set once the
   guide is live and onboarding is on. Until then, and if onboarding is ever turned off again, the longer greeting stays,
   because it is then the only guide a new member gets. */
exports.WELCOME_GUIDE_KEY = "discord_welcome_guide";
/* the switch's value read strictly: only "on" turns the short greeting on; anything else (unset, "off", a typo) keeps
   the longer one, which never leaves a member without directions */
exports.guideOn = (v) => String(v == null ? "" : v).trim().toLowerCase() === "on";

const chanRef = (id, fallback) => (id ? `<#${id}>` : fallback);
/* ch: { rules, general } channel ids for the longer greeting's links (a missing id falls back to the plain name) */
exports.welcomeText = function welcomeText(userId, ch, guide) {
  if (guide) return `🏒 Welcome to the **CGHL**, <@${userId}>! Everything you need to get started is in the Server Guide, at the top of the channel list.`;
  return `🏒 Welcome to the **CGHL**, <@${userId}>! Glad to have you on the ice.\n\n` +
    `• New here? Skim ${chanRef(ch && ch.rules, "**#rules**")} to get the lay of the land.\n` +
    `• Ready to play? Register at https://chelgamingleague.com/#/register. Sign-ups happen on the site.\n` +
    `• Say hey in ${chanRef(ch && ch.general, "**#general-chat**")} and tell us your team and platform.\n\n` +
    `The full league hub lives at https://chelgamingleague.com. Lace 'em up. 🥅`;
};
