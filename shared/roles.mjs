// The ONE definition of "which Discord roles should this member have".
//
// Two processes enforce it: the Netlify sweep (netlify/functions/discord-sync.js, every 2 minutes,
// walks every member and converges the whole server) and the Oracle gateway bot
// (bot/role-sync.mjs, reacts to a single member's database change within seconds). If they each
// carried their own copy of these rules they would drift within a month, and the disagreement
// would express itself as roles flapping on and off every two minutes as the two processes fought.
// So the rules live here and both import them; the sweep and the instant path can only ever
// disagree about WHEN, never about WHAT.
//
// Pure module: no I/O, no env, nothing async — callers assemble the context, this decides.

/* `key` mirrors the site's CG.STAFF_DEPARTMENTS and profiles.departments, so picking a department
   on the site grants the matching Discord role, which opens that department's room. `channel`,
   `topic` and `alt` belong to the sweep's room provisioning; they ride along so there is exactly
   one list of departments in the backend. */
export const STAFF_DEPARTMENTS = [
  { key: "applications", role: "Review Board", channel: "review-board", topic: "Review Board: the deciding vote on owner, GM, AGM, and staff applications." },
  { key: "officiating",  role: "Officials",    channel: "officials",    topic: "Officials: game-night disputes, forfeits, and rule calls." },
  { key: "operations",   role: "Operations",   channel: "operations",   topic: "Operations: scheduling, reschedules, game codes, and no-show follow-up." },
  { key: "draft",        role: "Draft Room",   channel: "draft-room",   topic: "Draft Room: draft night." },
  { key: "transactions", role: "Transactions", channel: "transactions-desk", alt: ["transactions"], topic: "Transactions: trades, waivers, and cap & contract compliance." },
  { key: "community",    role: "Community",     channel: "community",    topic: "Community: Discord moderation, welcome, and onboarding." },
  { key: "statistics",   role: "Statistics",   channel: "statistics",   topic: "Statistics: EA import accuracy and the record book." },
  { key: "media",        role: "Media",         channel: "media",        topic: "Media: news, recaps, broadcast, and socials." },
];

export const POS_LABEL = { C: "Center", LW: "Left Wing", RW: "Right Wing", LD: "Left Defense", RD: "Right Defense", G: "Goalie" };
export const POSITION_ROLES = ["Center", "Left Wing", "Right Wing", "Left Defense", "Right Defense", "Goalie"];

/* Every role the league manages — reconciled to `desired` on each pass, so holding one of these is
   never grandfathered: lose the reason, lose the role. Club and department roles are added by
   managedRoleIds() because their ids are data, not names. */
export const MANAGED_STATIC = ["Player", "Owner", "General Manager", "Assistant General Manager",
  "CGHL Management", "Commissioner", "Staff", "Free Agent", "Restricted Free Agent", "Rookie",
  "Not Signed Up", "Not Signed In", "Training Camp", ...POSITION_ROLES];

/* v463 (FLIP; commissioner, 2026-10-19 and 2026-11-23): Season 2 has no staff departments. "Every staffer wears the plain
   Staff role (Media and the department roles go); only committee managers also wear their committee manager role." The
   switch is ONE app_config key, staff_model, read by every lane (the sweep, the bot's role sync, the bot's staff alerts):
   absent or "departments" is Season 1's model, exactly as before; "committees" is Season 2's. It is set by
   sql/2026-11-24-s2-discord-staff-model-v463.sql right after the staff powers record applies, and removed by that record's
   reverse, so the code ships ahead and changes nothing until the database flips. Any other value is an error: callers
   leave roles and alerts as they are rather than guess. */
export const STAFF_MODEL_KEY = "staff_model";
export function committeesLive(value) {
  const v = value == null ? "" : String(value).trim();
  if (v === "" || v === "departments") return false;
  if (v === "committees") return true;
  throw new Error(`app_config.${STAFF_MODEL_KEY} is "${v}": expected "departments" or "committees"`);
}
/* a committee manager's Discord role, named for the committee row (public.committees.name): "Officiating Manager",
   "Draft and Bidding Manager". shortcut: found by name like the department roles, so renaming a committee in the
   database builds a new role and strands the old one on nobody; adopt by stored id if committees are ever renamed. */
export const committeeRoleName = (name) => `${String(name || "").trim()} Manager`;

/* v5.11 (commissioner, 2026-12-05: "Our 7 teams for season 2 will be the following: Ottawa Senators, Boston Bruins, Florida
   Panthers, New York Islanders, Columbus Blue Jackets, Chicago Blackhawks, Colorado Avalanche, Carolina Hurricanes", all
   eight; "Keep S1 history intact"): public.teams keeps every club that ever played, so it is no longer the list of clubs.
   The clubs of the season in play are public.season_club_ids() (public.team_seasons), the database's one definition, and
   every lane that manages club roles, rooms or seats (the sweep, the bot's instant sync, the EA poller's forced run) keeps
   only those rows. `ids` is that RPC's answer, read by the caller (this module does no I/O). An empty or malformed answer
   THROWS: read as "no clubs" it would take every club role off every member and leave the new clubs roomless. */
export function seasonClubs(teams, ids) {
  /* PostgREST answers a setof uuid as bare values; an object row ({season_club_ids: id}) is read the same way */
  const keep = new Set((Array.isArray(ids) ? ids : []).map((x) => (x && typeof x === "object" ? x.season_club_ids : x)).filter(Boolean).map(String));
  if (!keep.size) throw new Error("public.season_club_ids() returned no clubs for the season in play");
  return (teams || []).filter((t) => t && keep.has(String(t.id)));
}

/* `committees` (public.committees rows) makes their manager roles managed in every staff model, so a rollback to
   departments takes them off again instead of leaving them on whoever wore them. */
export function managedRoleIds(roleId, teams, committees) {
  const ids = new Set();
  for (const n of MANAGED_STATIC) if (roleId[n.toLowerCase()]) ids.add(roleId[n.toLowerCase()]);
  for (const t of teams || []) if (t.discord_role_id) ids.add(t.discord_role_id);
  // department roles are managed too, so they're added/removed as officials change their picks
  // (and after the Season 2 flip, removed from everyone: unassigned, never deleted)
  for (const d of STAFF_DEPARTMENTS) { const rid = roleId[d.role.toLowerCase()]; if (rid) ids.add(rid); }
  for (const c of committees || []) { const rid = roleId[committeeRoleName(c.name).toLowerCase()]; if (rid) ids.add(rid); }
  return ids;
}

/* v4.38 (commissioner, 2026-10-31): "I would like the not signed up role to be specific to the season that is eligible
   to be signed up for ... keep 1 role and rename it depending on what season the signups are attached to." The role is
   named for the season taking sign-ups ("S2 Not Signed Up"), so nothing may find it by name any more. It is the role
   whose id the sweep keeps in app_config.discord_not_signed_up_role_id, filed under the logical key "not signed up" in
   every role map, so desiredRolesFor, managedRoleIds, the posting policy and the reminders read it unchanged.
   THE TRAP (2026-10-25): the role was renamed by hand to "S2 Not Signed Up". Every lookup was by name, so the sweep
   found no "Not Signed Up", built a second one, and left the first frozen on every member who wore it that day. */
export const NOT_SIGNED_UP = "not signed up";
/* v4.73 (commissioner, 2026-11-30: "do we have a discord role for people who have not signed into the website yet?", then "Yes add that role."):
   "Not Signed In" is worn by every human in the Discord with no site link, and by no one else. It sits BESIDE the season's
   Not Signed Up, which those members also wear while sign-ups are open (so the sign-up reminder, which tags that role,
   still reaches them), and unlike it does not depend on the sign-up window. Only the sweep's pass over unlinked members
   (jobs/discord-sync.js syncUnlinkedMembers) grants it. desiredRolesFor below never does, and the role is managed, so a
   member who signs in loses it on the next sweep, and the bot's instant sync strips it from any linked member it syncs.
   It is a label: it grants no permission (jobs/discord-sync.js LABEL_ROLES), and the sweep gives it to no one still inside
   the server's ten-minute join wait (UNLINKED_ROLE_HOLD_MS).
   shortcut: found by its plain name, like Training Camp and the other fixed-name managed roles, so a hand rename leaves
   the old copy on whoever wore it and the sweep builds a new one; store its id the way Not Signed Up does if it is ever
   meant to be renamed. */
export const NOT_SIGNED_IN = "not signed in";
/* v5.05 (commissioner, 2026-12-02: "Only allow members to send invites after they have completed the server's onboarding
   process."): the Verified role carries Create Invite and nothing else, and @everyone keeps that bit stripped. Only the
   sweep's own pass (jobs/discord-sync.js syncOnboarded) gives or takes it, by Discord's member flag COMPLETED_ONBOARDING,
   one role at a time; it is NOT in MANAGED_STATIC, so the linked and unlinked passes and the bot's instant sync, which
   reconcile managed roles only, leave it alone. A member inside the server's ten-minute join wait does not get it yet. */
export const ONBOARDED = "verified";   /* the role's name, lowercased (commissioner, 2026-12-02: "The role name should be \"Verified\"") */
export const COMPLETED_ONBOARDING = 1 << 1;
export const notSignedUpName = (seasonNumber) => (seasonNumber ? `S${seasonNumber} Not Signed Up` : "Not Signed Up");
const NSU_LIKE = /^(s\d+ )?not signed up$/i;
/* v5.68 (commissioner, 2026-12-17: "I have added a 'Disabled Tagging' role to the discord but I dont think I set it up
   correctly. Players we assign that role to should not be able to tag any players or roles in any channel throughout the
   league server."), named Tagging Disabled since v6.22 (commissioner, 2026-12-29: "I would like you to name the no tagging
   role to "Tagging Disabled""): the league office gives it by hand in Discord and only the office takes it off (the sweep
   only gives it back to a wearer who left the server and came back, v6.22, jobs/discord-sync.js keepHandRoles). It is
   the role whose id the sweep keeps in app_config.discord_disabled_tagging_role_id, filed under this logical key in the
   sweep's role map (storedRoleId below), so a hand rename never makes the sweep build a second one. With no stored id it
   is the ONE role named Tagging Disabled; two of that name and no stored id is never guessed between.
   Discord has no permission that stops a member mentioning a member or a mentionable role (Mention Everyone covers only
   @everyone, @here and roles nobody may mention), and AutoMod can only EXEMPT roles from a rule, never aim a rule at one.
   So the block is an AutoMod rule that exempts Can Tag, a label every other member wears: jobs/discord-sync.js
   syncTagging gives Can Tag to each member without Tagging Disabled (after the ten-minute join wait) and takes it from
   each member with it, one role at a time. Like Verified, Can Tag is NOT in MANAGED_STATIC, so the linked and unlinked
   passes and the bot's instant sync leave it alone. */
export const TAGGING_DISABLED = "tagging disabled";
export const CAN_TAG = "can tag";   /* the role's name, lowercased */
/* v5.98: an office role (Tagging Disabled, Messaging Disabled, Discord Suspension) found by the id kept on file while that
   role exists, else by its ONE name (lowercased), else null: two of that name and nothing on file is never guessed between */
export function storedRoleId(guildRoles, storedId, lowerName) {
  const stored = storedId ? String(storedId) : "";
  if (stored && (guildRoles || []).some((r) => r.id === stored)) return stored;
  const named = (guildRoles || []).filter((r) => String(r.name || "").toLowerCase() === lowerName);
  return named.length === 1 ? named[0].id : null;
}
/* v5.98 (commissioner, 2026-12-20: "create a "Discord Suspension" role for players suspended for discord related issues like
   slurs or vulgar language that does not allow them to send messages in any league discord channel."): a member serving
   a Discord-conduct suspension (suspensions.venue 'discord', Rule 7.7) wears Discord Suspension while it runs, and the
   league office may give it by hand to anyone else. Whoever wears it is held in a Discord timeout (jobs/discord-sync.js
   syncSuspensionRole and syncTimeouts), which stops them sending messages, reacting and speaking in every channel.
   The role itself is a label (LABEL_ROLES): a role cannot do this, because in a channel where any other role of the
   member is allowed to post (a club room, a management room), Discord lets that allow beat a role's deny. The timeout
   beats every channel's permissions. The role is filed under this logical key in the sweep's role map by its stored id
   (app_config.discord_suspension_role_id), so a hand rename never makes the sweep build a second one. It is NOT in
   MANAGED_STATIC: the linked and unlinked passes and the bot's instant sync leave it alone. */
export const DISCORD_SUSPENSION = "discord suspension";
/* v6.22 (commissioner, 2026-12-29: "build a role for the discord that disallows the user from sending any messages in the
   server whatsoever. It is the next step after the no tagging role. ... make the new role named "Messaging Disabled"."):
   the league office gives it by hand and only the office takes it off; no suspension is behind it. Whoever wears it is held
   in the Discord timeout with no end, exactly as a Discord Suspension given by hand is and for the same reason (a role's own
   deny loses to another role's allow, above), so reactions, voice and slash commands stop with the messages. A label, filed
   by its stored id (app_config.discord_messaging_disabled_role_id), NOT in MANAGED_STATIC. */
export const MESSAGING_DISABLED = "messaging disabled";

/* guild role name (lowercased) -> id, with "not signed up" pointing at the stored role. With no stored id (a fresh
   server, or the role was deleted) it falls back to a role named exactly "Not Signed Up", then to the ONE role that
   looks like the sign-up role; two look-alikes and no stored id is never guessed between. */
export function roleIdMap(guildRoles, storedNsuId) {
  const roleId = {};
  for (const r of guildRoles || []) roleId[String(r.name || "").toLowerCase()] = r.id;
  const stored = storedNsuId ? String(storedNsuId) : "";
  const like = (guildRoles || []).filter((r) => NSU_LIKE.test(String(r.name || "")));
  const exact = like.find((r) => String(r.name || "").toLowerCase() === NOT_SIGNED_UP);
  const pick = (stored && (guildRoles || []).some((r) => r.id === stored)) ? stored
    : exact ? exact.id : (like.length === 1 ? like[0].id : null);
  if (pick) roleId[NOT_SIGNED_UP] = pick; else delete roleId[NOT_SIGNED_UP];
  return roleId;
}

/* every OTHER role that looks like the sign-up role (a hand-made copy, or one orphaned by a rename). The sweep reports
   them and never deletes one on its own; the office reaps one by explicit id (app_config.discord_reap). */
export function notSignedUpStrays(guildRoles, roleId) {
  return (guildRoles || []).filter((r) => NSU_LIKE.test(String(r.name || "")) && r.id !== roleId[NOT_SIGNED_UP])
    .map((r) => ({ id: r.id, name: r.name }));
}

/* The desired managed roles for one member.
   `m` is a discord_links row (profile_id, role, team_id, season_over); `ctx` is everything true about the
   league right now:
     roleId            guild role name (lowercased) -> id
     teamRoleId        team_id -> that club's Discord role id
     registered        Set of profile_ids registered for the current-registration season
     regOpen           whether sign-ups are open (drives Not Signed Up)
     mgmtRoleByProfile profile_id -> "owner" | "gm" | "agm" (from the club seats)
     deptByProfile     profile_id -> departments[] (staff + commissioners only)
     posOf             profile_id -> position code (roster spot wins over signup)
     pool              Set of profile_ids in the season's league training camp pool (public.market_pool; Season 2 on)
     committees        true once app_config.staff_model is "committees" (committeesLive); false or absent = departments
     committeeSeats    profile_id -> committee names[] the member manages (public.committees.manager_profile_id)

   The three participation roles are mutually coherent, gated on current-season registration and
   roster status:
     Player        = registered for the season OR holding a roster spot
     Free Agent    = registered, not on a roster, and free to sign anywhere
     Restricted FA = registered, not on a roster, but his former club still holds his rights
     Not Signed Up = linked but not registered while the window is open
     Not Signed In = never from here: it is the unlinked member's role (the sweep's second pass), so a linked member's
                     desired set leaves it out and the managed-role reconcile takes it off (v4.73)

   Rights follow SERVICE, the way the NHL's do (Rule 2.2). A player who has never held a roster
   spot is unrestricted — that is everyone in Season 1, because the league has no history yet.
   Once he has played for a club, his rights stay with that club when the contract ends, until he
   has accrued enough off-seasons; after that he is unrestricted for good. `rfa` carries the set of
   profile ids currently in that middle state, computed by the sweep — this file only reads it, so
   the accrual rule lives in exactly one place. Rookie is orthogonal to all of it: it says how long
   you have been here, not who holds your rights, so a rookie can be rostered. */
export function desiredRolesFor(m, ctx) {
  const { roleId, teamRoleId, registered, regOpen, mgmtRoleByProfile, deptByProfile, posOf } = ctx;
  const rfa = ctx.rfa || new Set();
  const camp = ctx.camp || new Set();   /* profiles whose roster spot this season is in training camp (v2.72) */
  /* v463 (Season 2 rulings, 2026-11-23: no club camps, one league-wide training camp pool; "Pool players get the TC
     Discord role but no club room"): the pool is the database's one list, public.market_pool(season), read by both lanes.
     It is empty in a season the market does not run (Season 1) and until that season's draft is complete. */
  const pool = ctx.pool || new Set();
  const rookies = ctx.rookies || new Set();
  const desired = new Set();
  /* v3.98 (commissioner, 2026-10-13): a player registered for the season IN PLAY keeps Player and Free Agent until that
     season ends, even after the next season's sign-ups open at the movement deadline: a waived player can still be signed
     as a replacement (Rule 2.4). `playing` is empty whenever the season in play is the one taking sign-ups. Not Signed Up
     below still reads `registered` alone, so it follows the season taking sign-ups. */
  const playing = ctx.playing || new Set();
  const isRegistered = registered.has(m.profile_id) || playing.has(m.profile_id);
  const onRoster = !!(m.team_id && teamRoleId[m.team_id]);
  /* A club seat holder is MANAGEMENT, not a free agent, even while registered and unrostered
     pre-draft — matching the site's own taxonomy (CG.poolState returns "Management", never a
     free-agent class, for a seat holder). Their Owner/GM/AGM role below is their standing. */
  const holdsSeat = !!mgmtRoleByProfile[m.profile_id];
  /* v4.55 (commissioner, 2026-11-20: a club whose season is over loses its team roles 24 hours later, Rule 2.6): a member
     whose roster spot in a season still being played is on a closed club (discord_links.season_over) has no club role, and
     is no free agent either: they are under contract for that season */
  const seasonOver = !!m.season_over;
  if ((isRegistered || onRoster) && roleId["player"]) desired.add(roleId["player"]);
  if (onRoster) desired.add(teamRoleId[m.team_id]);
  else if (seasonOver) { /* neither a club role nor a free-agent class */ }
  else if (isRegistered && !holdsSeat && rfa.has(m.profile_id) && roleId["restricted free agent"]) desired.add(roleId["restricted free agent"]);
  else if (isRegistered && !holdsSeat && roleId["free agent"]) desired.add(roleId["free agent"]);
  /* Training Camp rides with the club role: a camp player is the club's player (Rule 2.1) and
     wears the badge only while his spot is in camp; a call-up drops it on the next pass. */
  if (onRoster && camp.has(m.profile_id) && roleId["training camp"]) desired.add(roleId["training camp"]);
  /* v463: a Season 2 pool player wears it with no club role: the pool has no roster spot by definition */
  if (pool.has(m.profile_id) && roleId["training camp"]) desired.add(roleId["training camp"]);
  /* Rookie rides alongside the rest: it is a length-of-service badge, not a rights class, so it
     sits happily on a rostered player and on a free agent alike. */
  if ((isRegistered || onRoster) && rookies.has(m.profile_id) && roleId["rookie"]) desired.add(roleId["rookie"]);
  const teamRole = mgmtRoleByProfile[m.profile_id];
  if (teamRole === "owner" && roleId["owner"]) desired.add(roleId["owner"]);
  if (teamRole === "gm" && roleId["general manager"]) desired.add(roleId["general manager"]);
  if (teamRole === "agm" && roleId["assistant general manager"]) desired.add(roleId["assistant general manager"]);
  /* One handle for a club's whole front office, so the league office can reach every Owner, GM and
     AGM in a single ping instead of three. It rides on the SAME seat check as the three roles
     above, so it is granted and revoked with the seat and can never drift out of step with them. */
  if ((teamRole === "owner" || teamRole === "gm" || teamRole === "agm") && roleId["cghl management"])
    desired.add(roleId["cghl management"]);
  if (m.role === "commissioner" && roleId["commissioner"]) desired.add(roleId["commissioner"]);
  // league officials: staff wear Staff; the commissioner is staff too.
  // EXCEPTION (2026-08-05): media-only staff wear just their Media department role — no Staff
  // role, so none of the staff rooms, pings, or oversight surfaces come with it.
  /* v463 (FLIP, commissioner 2026-11-23): with committees live there are no departments, so neither the Media exception
     (it reads departments: a Season 1 Media-only staffer would still be denied Staff) nor any department role applies:
     every staffer and commissioner wears Staff, and a seated committee manager also wears that committee's role. */
  const committeesOn = ctx.committees === true;
  const office = m.role === "staff" || m.role === "commissioner";
  const memberDepts = (deptByProfile[m.profile_id] || []);
  const normDepts = memberDepts.map((k) => String(k || "").trim().toLowerCase()).filter((k) => k.length);
  const mediaOnly = !committeesOn && m.role === "staff" && normDepts.length > 0 && normDepts.every((k) => k === "media");
  if (office && !mediaOnly && roleId["staff"]) desired.add(roleId["staff"]);
  // department roles the official signed up for on the site — these open the department rooms
  if (office && !committeesOn) {
    for (const key of memberDepts) {
      const d = STAFF_DEPARTMENTS.find((x) => x.key === key);
      const rid = d && roleId[d.role.toLowerCase()];
      if (rid) desired.add(rid);
    }
  }
  if (office && committeesOn) {
    for (const name of ((ctx.committeeSeats || {})[m.profile_id] || [])) {
      const rid = roleId[committeeRoleName(name).toLowerCase()];
      if (rid) desired.add(rid);
    }
  }
  // "Not Signed Up" — a linked member who hasn't registered for the open season. Applies
  // regardless of profile role, because staff and commissioners are allowed to play too
  // (role-conflict rules) and should get the nudge.
  if (regOpen && !registered.has(m.profile_id) && roleId["not signed up"]) desired.add(roleId["not signed up"]);
  // position role (Center / Left Wing / … / Goalie) from their current-season position
  const posName = POS_LABEL[posOf[m.profile_id]];
  if (posName && roleId[posName.toLowerCase()]) desired.add(roleId[posName.toLowerCase()]);
  return desired;
}

/* Keep every NON-managed role exactly as found (boosters, integrations, custom colors), set the
   managed set to `desired`. Returns the full new roles array and whether a write is needed. */
export function applyManagedRoles(currentRoles, desired, managedIds) {
  const current = new Set(currentRoles || []);
  const next = [...current].filter((id) => !managedIds.has(id));
  for (const id of desired) next.push(id);
  const nextSet = new Set(next);
  const changed = nextSet.size !== current.size || [...nextSet].some((id) => !current.has(id));
  return { next: [...nextSet], changed };
}
