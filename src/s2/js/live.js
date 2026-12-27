/* CGHL Season 2: the live client (v5.00 swap, stream f, 2026-11-24). Sign-in with Discord through Supabase Auth, the ONE
   write door behind S2.write (S2._writeImpl), the bell, the league pulse and the new-version check. Each part is a port of
   the current site's own door in src/live/part_live.js, and keeps the rules its incidents taught:
     sign-in        CG.ensureSb, CG.signIn, CG.signOut, CG.initAuth, CG.applySession, CG.discordIdentityPatch (memories
                    auth-event-thrash, discord-account-switching)
     writes         CG.mgmtQueue (Owner approval) and the house trap: an update or delete that RLS filters returns 0 rows
                    and no error, so every table write asks for its ids back and an empty answer is a failure
     the bell       CG.loadNotifs, CG.openBell
     the pulse      CG.LIVE_DOMAINS, CG.pulseApply, CG._pulseFlush, CG.pulseCatchUp, CG.subscribeLeague, CG.quietRepaint
                    (memory live-pulse-v405; nothing here ever asks Netlify for anything: netlify-usage-efficiency)
     new versions   CG._checkBuild, CG._applyUpdate, CG.armLiveWatch
   Live mode only (S2.LIVE, js/core.js). In the demo and the fixture suites nothing here touches the network, and S2.write
   still rejects with no S2._writeImpl, so no page can pass against a stub that pretends to save. Contract:
   ~/Developer/cghl-private/contracts/client-api.md. */
(function () {
  "use strict";
  var S2 = window.S2;
  if (!S2 || !S2.session || !S2.live || !S2.route) throw new Error("js/live.js loads after js/core.js");

  /* the project and its PUBLIC anon key, exactly as the current site has them (src/live/part_live.js CG.SB_URL and
     CG.SB_KEY). The anon key is public by design; tools/ui/live.test.cjs fails if the two sites ever disagree */
  S2.SB_URL = "https://bzbuyclwdhmhdzujxeqd.supabase.co";
  S2.SB_KEY = "sb_publishable_9OVgiNJSCSKKp0NfnCwbBQ_W1rcrK3Z";
  /* the league read (js/load.js) asks s2_league for these sections and no others (sql v4.57, v_all) */
  S2.SECTIONS = ["league", "teams", "seasons", "config", "games", "box", "pct", "rosters", "ratings", "people", "career", "honors", "tenures",
    "signups", "suspensions", "draft", "news", "wire"];

  /* the client, made the first time supabase-js is actually on the page. Re-runnable, as CG.ensureSb is: the library can
     arrive late from the CDN fallback, and latching null here would make that fallback inert */
  S2.sb = null;
  S2.ensureSb = function () {
    if (S2.sb) return S2.sb;
    if (!S2.LIVE || !(window.supabase && window.supabase.createClient)) return null;
    S2.sb = window.supabase.createClient(S2.SB_URL, S2.SB_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    return S2.sb;
  };

  /* every refusal is an Error carrying the database's code and hint (client-api.md); the page shows message and keeps input */
  function fail(message, code, hint) { var e = new Error(message); e.code = code || null; e.hint = hint || null; return e; }
  /* the ONE read door (QA round 2, 2026-11-25: lobby, desk, control, gamedesk, lineups, hq and pickups each kept their own
     six-line copy). q(c) builds the request on the league's read client (S2.ensureSb). No client is an error, never an
     empty answer, so an empty list always means the league answered empty, never that nothing was asked; o.offline is
     that error's sentence for the page (default: this can't be read here). A refusal is an Error with the database's
     message (or "The league did not answer."), code and hint. The answer is r.data as the league gave it (null when
     none), or with o.list a list ([] for an empty answer). Phase B moves each copy onto it; every copy is one of these
     shapes, so the move changes no behavior */
  S2.rd = function (q, o) {
    o = o || {};
    return Promise.resolve().then(function () {
      var c = S2.ensureSb();
      if (!c) throw new Error(o.offline || "Not connected to the league, so this can't be read here. Reload the page and try again.");
      return q(c);
    }).then(function (r) {
      if (r && r.error) throw fail(r.error.message || "The league did not answer.", r.error.code, r.error.hint);
      return o.list ? (r && r.data) || [] : r ? r.data : null;
    });
  };
  /* v5.48 (Rule 1.1): a member's console name (profiles.platform_gamertag) is shown to the member, their club's management
     and league staff, not publicly, so the API roles no longer read the column (every signed-in member could read all of
     them). It is read only through public.console_name (sql/2026-12-12-private-console-name-v548.sql): a profiles read names
     every other column and this fills the name in on that row, by its id. A refusal fails the whole read through S2.rd's
     error (o.offline as there), never a blank name that a save would then write back over the real one */
  S2.withConsoleName = function (row, o) {
    if (!row || !row.id) return Promise.reject(new Error("No profile to read the console name of."));
    return S2.rd(function (c) { return c.rpc("console_name", { p_profile: row.id }); }, o).then(function (t) { row.platform_gamertag = t; return row; });
  };
  /* v5.03 (review of v4.93, appeals-cases 4): two filings sent at once can both pass the checks and meet a unique index;
     Postgres's own words name the index, so each is said in the rule's words instead */
  var UNIQUE_SAID = { action_requests_one_appeal_per_decision: "You have already appealed this decision. Each decision may be appealed once, and an extension is a new decision you may appeal on its own (Rule 7.6).",
    /* v5.77 (commissioner, 2026-12-17, "Delete them"): Rule 5.2 no longer holds the forfeit appeal; Rule 7.6 still says a decision is appealed once */
    action_requests_one_forfeit_appeal: "This forfeit has already been appealed. A forfeit is appealed once, by the forfeiting club's front office (Rule 7.6).",
    /* v5.06: one appeal per expulsion, by the mark link_appeal sets */
    action_requests_one_expulsion_appeal: "You have already appealed this expulsion. It may be appealed once (Rule 7.6). Its decision is shown on this screen." };
  function fromDb(err) {
    var said = err.code === "23505" ? Object.keys(UNIQUE_SAID).filter(function (k) { return String(err.message || "").indexOf(k) >= 0; })[0] : null;
    var e = fail(said ? UNIQUE_SAID[said] : err.message || "The league did not save that. Try again.", err.code, err.hint); if (err.details) e.details = err.details; return e;
  }
  function store(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window: the return trip is simply not remembered */ } }
  function stored(k) { try { var v = localStorage.getItem(k); if (v != null) localStorage.removeItem(k); return v == null ? null : JSON.parse(v); } catch (e) { return null; } }

  /* ================================================================ sign-in ================================================================ */
  var A = S2.auth = { user: null, profile: null };
  var authUid, applying = false, queued = null, idPatchRefused = null, notifCh = null, retryFor = null;
  /* v5.58 (ruling R11): seatUnread is true while the member's seat could not be read (apply), which is not "no seat" */
  var DEFAULTS = { user: null, profileId: null, accessToken: null, isStaff: false, isCommissioner: false, teamId: null, teamCode: null, seat: null, seatUnread: false, committees: [] };
  /* Discord sends the member back to the page they started on (Supabase allows https://chelgamingleague.com/**). The root
     keeps the current site's exact origin-only address, which the allowlist has always held */
  function back() { return location.pathname === "/" ? location.origin : location.origin + location.pathname; }
  /* where to land after the round trip, kept ten minutes at most so a stale one never hijacks a later visit */
  function stashReturn(h) { store("s2_return", { h: h, at: Date.now() }); }
  function takeReturn() { var o = stored("s2_return"); return o && typeof o.h === "string" && o.h.indexOf("#/") === 0 && Date.now() - (o.at || 0) < 600000 ? o.h : null; }

  S2.signIn = function () {
    var sb = S2.ensureSb();
    if (!sb) { S2.toast("Sign-in is not connected on this page. Reload it and try again.", "err"); return Promise.resolve(false); }
    stashReturn(/^#\/./.test(location.hash) ? location.hash : "#/today");
    /* identify only: the site never asks Discord to add anyone to the server (auto-join is retired) */
    return sb.auth.signInWithOAuth({ provider: "discord", options: { redirectTo: back(), scopes: "identify" } }).then(function (r) {
      if (r && r.error) { store("s2_return", null); S2.toast("Discord sign-in did not start: " + r.error.message, "err"); return false; }
      return true;
    });
  };
  S2.signOut = function () {
    var sb = S2.ensureSb(); if (!sb) return Promise.resolve(false);
    return sb.auth.signOut().then(function (r) {
      if (r && r.error) { S2.toast("Sign-out did not finish: " + r.error.message, "err"); return false; }
      S2.go("#/today"); return true;
    });
  };
  /* a new Discord account joins this login (memory discord-account-switching): back on Settings, the account linked after
     this moment is the one the member proved they own, and S2.takeDiscordSwitch picks it out */
  S2.linkDiscord = function () {
    var sb = S2.ensureSb();
    if (!sb || !sb.auth.linkIdentity) return Promise.reject(fail("Not connected. Reload the page and try again.", "S2_OFFLINE"));
    stashReturn("#/you?tab=settings"); store("s2_dc_switch", { at: Date.now() });
    return sb.auth.linkIdentity({ provider: "discord", options: { redirectTo: back(), scopes: "identify" } }).then(function (r) {
      /* verbatim: "manual linking disabled" means the Supabase setting Allow manual linking is off */
      if (r && r.error) { store("s2_dc_switch", null); store("s2_return", null); throw fromDb(r.error); }
      return true;
    });
  };
  /* -> the identity linked since the stash (the one to switch to), or null. The stash is consumed on read, so a refresh can
     never repeat a switch; an older linked account is never chosen because a later link was abandoned on Discord's page */
  S2.takeDiscordSwitch = function (accounts, current) {
    var o = stored("s2_dc_switch"), since = o && o.at;
    if (!since || Date.now() - since > 600000) return null;
    return (accounts || []).filter(function (a) { return String(a.discord_id) !== String(current || "") && a.linked_at && Date.parse(a.linked_at) >= since - 60000; })
      .sort(function (a, b) { return Date.parse(b.linked_at) - Date.parse(a.linked_at); })[0] || null;
  };

  /* the Discord accounts on this login, the one the league follows and whether it is in the server (my_discord_accounts) */
  S2.discordAccounts = function () {
    var sb = S2.ensureSb();
    if (!sb || !S2.session.user) return Promise.reject(fail("Sign in with Discord first.", "S2_SIGNED_OUT"));
    return sb.rpc("my_discord_accounts").then(function (r) { if (r.error) throw fromDb(r.error); return r.data || {}; });
  };
  /* What the profile's Discord NAME and AVATAR should be, or null: a port of CG.discordIdentityPatch. WHICH account the
     league follows changes only through switch_discord_account (Settings); this never proposes discord_id. A discord_id
     that belongs to none of this login's identities was pinned by the league office and is left alone.
     ONE owner per member (health fit 0, 2026-11-25: the site and discord-sync rewrote each other's values on the same
     profiles minutes apart, the site from the last sign-in, the job from Discord now): for a member in the server
     (in_guild) jobs/discord-sync.js steps 1b and 1c keep both current every 2-minute sweep, and switch_discord_account
     writes them at a switch, so the site writes nothing. For anyone else it writes the job's meaning: the @handle (the
     identity's full_name; its name is "<handle>#0"), never the display name (custom_claims.global_name), and an avatar
     compared without the job's ?size=128. Test: tools/discord-identity-owner-v466.test.cjs */
  S2.discordIdentityPatch = function (user, profile) {
    if (!user || !profile) return null;
    if (profile.in_guild) return null;
    var ids = (user.identities || []).filter(function (i) { return i.provider === "discord"; });
    if (!ids.length) return null;
    var idOf = function (i) { var dd = i.identity_data || {}; return String(dd.provider_id || dd.sub || i.id || ""); };
    var chosen = profile.discord_id ? ids.filter(function (i) { return idOf(i) === String(profile.discord_id); })[0] : null;
    if (profile.discord_id && !chosen) return null;
    var cur = chosen || ids.slice().sort(function (a, b) { return Date.parse(b.last_sign_in_at || 0) - Date.parse(a.last_sign_in_at || 0); })[0];
    var d = cur.identity_data || {}, patch = {};
    var name = d.full_name || String(d.name || "").replace(/#0$/, "") || null;
    if (name && profile.discord_username !== name) patch.discord_username = name;
    /* the avatar follows the account too, but a custom (Supabase-hosted) picture is never replaced */
    var av = d.avatar_url || null, replaceable = !profile.avatar_url || /^https:\/\/(cdn|media)\.discordapp\./.test(String(profile.avatar_url));
    if (av && replaceable && String(profile.avatar_url || "").split("?")[0] !== av.split("?")[0]) patch.avatar_url = av;
    return Object.keys(patch).length ? patch : null;
  };

  /* who the member is to the league, read once per identity (and quietly on the hourly token refresh). Each lookup but the
     profile settles to null on its own failure, so one refused read never blanks the rest; the profile is retried once and
     a profile already held is kept, because losing it would show a signed-in member as a guest */
  /* v4.91 (review of v4.89, P1): a signed-in member can no longer read profiles.ban_reason (Rule 7.2: a ban's written
     grounds are the member's and league staff's, and every member could read every ban's). The ban screen asks
     public.ban_grounds for the member's own, only when the member is banned */
  var PROFILE_COLS = "id,gamertag,display_name,avatar_url,role,banned,discord_id,discord_username,in_guild";
  /* v5.57 (sixth review of v5.57): got() also says whether the lookup was answered (ok), and one() is its answer alone. A
     refusal read as an answer of none, so a read of who the member is that met one refused lookup took their seat, their
     staff role or their committees away (Team HQ went) until the next read; apply keeps what is shown for those now */
  function got(q) { return Promise.resolve(q).then(function (r) { if (r && r.error) { console.warn("live.js: a sign-in lookup was refused:", r.error.message); return { ok: false, data: null }; } return { ok: !!r, data: r ? r.data : null }; }, function (e) { console.warn("live.js: a sign-in lookup failed:", e); return { ok: false, data: null }; }); }
  function one(q) { return got(q).then(function (a) { return a.data; }); }
  /* v5.03 (review of v4.93, ban-grounds 6 and F5): an expelled member's grounds and own expulsion appeal, read together.
     A failed read is said, with a way to try again (it showed "Contact the league office." and never retried); the appeal
     filed shows as filed or with its decision, so the screen never offers a second one (the database refuses it too) */
  function banFacts(sb, uid, p) {
    return Promise.all([Promise.resolve(sb.rpc("ban_grounds", { p_profile: uid })).then(function (r) { return r || {}; }, function (e) { return { error: e }; }),
      /* v5.06 (review of v5.03, v503-trade-appeals 0): the appeal of THIS ban, by the mark link_appeal sets when it is filed
         (appeal_of holds the ban's banned_at), the database's own one-appeal test. Any appeal naming no ruling, of any date,
         was taken for it, so an older one, or one of an earlier ban, hid the Appeal button the database would have taken */
      Promise.resolve(sb.from("profiles").select("banned_at").eq("id", uid).maybeSingle()).then(function (b) {
        if (b && b.error) return b;
        var at = b && b.data && b.data.banned_at;
        if (!at) return { error: { message: "The date of the expulsion could not be read." } };
        return sb.from("action_requests").select("id,status,response,created_at").eq("profile_id", uid).eq("type", "appeal").is("suspension_id", null)
          .eq("appeal_of", at).order("created_at", { ascending: false }).limit(1);
      }).then(function (r) { return r || {}; }, function (e) { return { error: e }; })]).then(function (x) {
      p.ban_reason = x[0].error ? null : x[0].data; p.ban_read_failed = !!(x[0].error || x[1].error);
      p.ban_appeal = !x[1].error && x[1].data && x[1].data[0] || null;
      if (p.ban_read_failed) console.warn("live.js: the ban's grounds or appeal could not be read:", (x[0].error || x[1].error).message || x[0].error || x[1].error);
      return p;
    });
  }
  function profileOf(sb, uid) {
    var q = function () { return one(sb.from("profiles").select(PROFILE_COLS).eq("id", uid).maybeSingle()); };
    return q().then(function (p) { return p || new Promise(function (r) { setTimeout(r, 400); }).then(q); }).then(function (p) {
      if (!p || !p.banned) return p;
      return banFacts(sb, uid, p);
    });
  }
  function viewerOf(sb, uid) {
    return Promise.all([profileOf(sb, uid), got(sb.rpc("is_staff")), got(sb.rpc("is_commissioner")),
      got(sb.from("teams").select("id,code,owner_profile_id,gm_profile_id,agm_profile_id").or("owner_profile_id.eq." + uid + ",gm_profile_id.eq." + uid + ",agm_profile_id.eq." + uid)),
      got(sb.rpc("current_season_id")), got(sb.from("committees").select("key").eq("manager_profile_id", uid))
    ]).then(function (x) {
      var seats = x[3].data || [], seat = null, club = seats[0] || null;
      /* Rule 2.6, one seat, one holder: two seats on one member is a data fault, said and shown as the first */
      if (seats.length > 1) console.error("live.js: this member holds " + seats.length + " club seats; showing " + club.code);
      if (club) seat = club.owner_profile_id === uid ? "owner" : club.gm_profile_id === uid ? "gm" : "agm";
      /* v5.57 (sixth review of v5.57): unread names what could not be read (got's ok), which apply keeps as shown. The club
         is the seat's club, else the one the member is rostered on this season: a season that could not be read when there
         is no seat leaves it unread, and so does a roster that could not be read (below).
         v5.57 (seventh review of v5.57): a seat that could not be read still reads the roster. apply keeps the seat's club for
         a member already shown with a seat, and takes the roster's club otherwise. The roster read was skipped, which gave a
         page load (a first sign-in, with nothing shown to keep) no club at all: a rostered member lost Request a trade and
         their club on every form until the next read */
      var v = { profile: x[0], isStaff: x[1].data === true, isCommissioner: x[2].data === true, seat: seat, team: club, committees: (x[5].data || []).map(function (c) { return c.key; }),
        unread: { isStaff: !x[1].ok, isCommissioner: !x[2].ok, seat: !x[3].ok, team: !club && !x[4].ok, committees: !x[5].ok } };
      if (club || !x[4].data) return v;   /* the seat's club; or a season answered as none (between seasons), or not read (got gives no data then): no roster read */
      /* no seat: the club the member is rostered on this season, if any */
      return got(sb.from("roster_spots").select("team_id,teams(code)").eq("profile_id", uid).eq("season_id", x[4].data).limit(1)).then(function (rs) {
        if (!rs.ok) { v.unread.team = true; return v; }
        var s = rs.data && rs.data[0]; if (s) v.team = { id: s.team_id, code: s.teams && s.teams.code || null }; return v;
      });
    });
  }
  function apply(sess, quiet) {
    var sb = S2.ensureSb(), user = sess ? sess.user : null;
    A.user = user;
    if (!user) {
      A.profile = null; Object.assign(S2.session, DEFAULTS, { committees: [] }); retryFor = null;   /* v5.58: the next sign-in may retry once */
      /* v5.57 (eighth review of v5.57): the last member's open sheets go with them (js/core.js S2.layer.closeFor).
         v5.57 (sixteenth review of v5.57): even when the bell's switch throws (a "notifs" listener: js/core.js S2.live.emit
         calls them unguarded). The throw skipped the close, and the last member's windows stayed open and took input for the
         whole league re-read. It still fails the apply, which run reports */
      try { notifsFor(null); } finally { S2.layer.closeFor(null); }
      return Promise.resolve();
    }
    return viewerOf(sb, user.id).then(function (v) {
      if (v.profile) A.profile = v.profile;
      else if (A.profile && A.profile.id === user.id) S2.toast("Your account could not be reached just now. Showing what was last loaded.", "err");
      else A.profile = null;
      /* v5.57 (sixth review of v5.57): what could not be read is kept as shown for the member already shown (viewerOf's
         unread). A first sign-in (every page load) has nothing to keep, so there a refused lookup reads as none, and a
         refused seat lookup leaves the club the roster gives (seventh review of v5.57).
         v5.57 (seventh review of v5.57): a seat kept as shown keeps its club with it, whatever the roster says */
      var s0 = S2.session, u = s0.profileId === user.id ? v.unread : {}, keepClub = (u.seat && s0.seat) || u.team;
      /* v5.57 (sixth review of v5.57): another member signed in over this one (no sign-out between): the last member's Inbox
         goes before the new member is shown, as at a sign-out. It stayed under the new member's name until the new reads
         landed, or for good when they failed, and its rows could be opened, read and removed as the new member.
         v5.57 (seventh review of v5.57): cleared as the new member is set, in the same turn, so nothing is drawn between.
         Cleared before, its repaint read the last member's cases, messages and club office under the new member's sign-in,
         to be thrown away */
      var handed = s0.profileId && s0.profileId !== user.id, first = !s0.profileId;
      Object.assign(S2.session, { user: user, profileId: user.id, accessToken: sess.access_token || null, isStaff: u.isStaff ? s0.isStaff : v.isStaff, isCommissioner: u.isCommissioner ? s0.isCommissioner : v.isCommissioner,
        teamId: keepClub ? s0.teamId : v.team ? v.team.id : null, teamCode: keepClub ? s0.teamCode : v.team ? v.team.code : null, seat: u.seat ? s0.seat : v.seat,
        /* v5.58 (commissioner, 2026-12-03, "Yes, send all", ruling R11: seat holders get no trade request card): a refused seat
           lookup with nothing shown to keep (a first sign-in, which every page load is, or another member) is not "no seat".
           It read as none, so a seat holder was shown their club from the roster without the seat and offered the card.
           seatUnread says the seat is unknown until a read answers it (js/flows.js S2.caseTypes offers no card meanwhile); a
           seat kept as shown keeps its own known or unknown state */
        seatUnread: u.seat ? !!s0.seatUnread : v.unread.seat, committees: u.committees ? s0.committees : v.committees });
      /* v5.57 (eighth review of v5.57): and the last member's open sheets close (js/core.js S2.layer.closeFor). A thread left
         open stayed over the new member's page, its Send and Remove acting as them. v5.57 (sixteenth review of v5.57): even
         when the bell's switch throws, as at a sign-out */
      if (handed) { try { notifsFor(null); } finally { S2.layer.closeFor(user.id); } }
      /* v5.57 (eleventh review of v5.57): a first sign-in names the layers opened before it landed (js/core.js S2.layer.adopt) */
      else if (first) S2.layer.adopt(user.id);
      /* v5.58 (ruling R11): a lookup the league refused is read again once, a few seconds on, for the member it was refused
         for: a retry, never a loop (retryFor holds the member until a sign-out, so the retry's own refusal arms nothing).
         Without it, a player with no seat whose seat lookup was refused had no card until the next read, the token refresh
         about an hour on. S2.refreshViewer repaints only when what the page draws changed */
      if (retryFor !== user.id && Object.keys(v.unread).some(function (k) { return v.unread[k]; })) {
        retryFor = user.id;
        setTimeout(function () {
          if (S2.session.profileId !== user.id) return;   /* signed out, or another member: their own sign-in reads them */
          S2.refreshViewer().catch(function (e) { console.error("live.js: reading the member again after a refused lookup failed", e); });
        }, 3000 + Math.floor(Math.random() * 4000));
      }
      var patch = S2.discordIdentityPatch(user, A.profile);
      /* v4.97: the database refuses every self-edit by an expelled member (guard_profile_role, Rule 7.2), so the refresh is
         not sent for one */
      if (!patch || (A.profile && A.profile.banned)) return;
      /* fail loud, and remembered: a refused patch recomputes the same way forever and would otherwise force a loud run on
         every tab refocus, the shake this handler exists to stop */
      return sb.from("profiles").update(patch).eq("id", user.id).select("id").then(function (r) {
        if (r && !r.error && r.data && r.data.length) { Object.assign(A.profile, patch); idPatchRefused = null; return; }
        idPatchRefused = JSON.stringify(patch);
        console.warn("live.js: the Discord name and avatar refresh was refused", r && r.error ? r.error.message : "(0 rows)");
      }, function (e) { idPatchRefused = JSON.stringify(patch); console.warn("live.js: the Discord name and avatar refresh failed", e); });
    }).then(function () { notifsFor(user); });
  }
  /* what the header and the pages draw from the viewer: a run that changes none of it repaints nothing (a guest's first
     load, a refocus), and one that changes any of it repaints once, in place */
  /* v5.58 (ruling R11): seatUnread is left out on purpose. All it decides is the trade request card, drawn when the Action
     Center or the case form opens (js/flows.js S2.caseTypes); a repaint for it alone would rebuild the page (S2.shell) a few
     seconds after a page load, over what the member had begun to type. A seat the retry finds changes seat, which is in */
  function viewerKey() { var s = S2.session; return [S2.state.role, s.profileId, s.teamCode, s.seat, (s.committees || []).join(","), !!(A.profile && A.profile.banned)].join("|"); }
  var painted = null, routeOwed = false;
  /* v5.57 (eighth review of v5.57): the member the page was last drawn for, which the write door checks (writeImpl). apply
     names the new member at once, and run draws the page for them only after the league is read again as them, so for
     those seconds every form on screen was the last member's while a press went out as the new one */
  var drawnFor = null;
  /* v5.57 (tenth review of v5.57): what a page's own surfaces name as their member (js/inbox.js S2.msgAttrs: a message row
     of Team HQ or the Staff Desk redrawn in place before the page is drawn for a new member is still the last member's) */
  S2.drawnFor = function () { return drawnFor; };
  function drawViewer() {
    /* a throwing page must never strand a queued session */
    try {
      /* the first session after a guessed role always routes once: an old link held for the role (S2.route) resolves now */
      var guessed = S2.roleGuessed;
      S2.applyRole(); banScreen();
      var k = viewerKey(), now = S2.session.profileId || null;
      if (k === painted && !routeOwed && !guessed) { drawnFor = now; return; }   /* the key holds the member: unchanged, it is drawn */
      /* v5.57 (eleventh review of v5.57): one member's page replaced by another's (or by a guest's) closes the windows opened
         from the last member's page meanwhile (each is named for the page's member: js/core.js layerWho). apply closes those
         open when the new member is named, but one opened from the last member's page in the seconds before this draw stayed
         open over the new member's page, and its write went out as them once this draw named them */
      if (drawnFor && drawnFor !== now) S2.layer.closeFor(now);
      painted = null; routeOwed = false;
      S2.shell();
      /* v5.57 (ninth review of v5.57): the page is named the new member's once S2.shell has rebuilt #app for them (its header
         and a new #page). drawnFor named them before the draw, so a draw that threw first left the last member's page on
         screen named the new member's (a press on it went out as them), and the next repaint, finding the key drawn, kept it
         so. v5.57 (tenth review of v5.57): a throw after this point (the page's own draw, S2.route) leaves it so: #app is the
         new member's by then. Round 10 named the last member again on any throw, so the new member's own writes on their
         own page were refused until a reload, and after a page load's throw a press on that page went out as the next
         member to sign in. A throw before it leaves the last member named and the key unpainted (painted is null), so the
         next repaint draws again; one after it keeps the key painted, as before v5.57 (a redraw on the next run would wipe
         what the member typed) */
      painted = k; drawnFor = now;
      S2.route(true);
    } catch (e) { console.error("live.js: the repaint after sign-in failed", e); }
  }
  /* v5.71: the page drawn again for a changed viewer (a trade or a seat moved them, a committee or a role changed, a
     session came or went) rebuilds #app, the header and the page, under the reader, and focus anywhere in it fell to
     BODY: the router keeps focus only inside #page (S2.route), and by the time it ran S2.shell had already taken it. So
     the keeping wraps the whole draw, rooted at #app. A repaint that draws nothing moves nothing (focus that did not fall
     is left where it is), and a draw that throws is still caught in drawViewer, so focus is put back after it too */
  function repaint() {
    S2.keepFocus(drawViewer, document.getElementById("app"));
  }
  /* Supabase fires auth events in BURSTS (INITIAL_SESSION on subscribe, SIGNED_IN plus TOKEN_REFRESHED around a login,
     SIGNED_IN again on every refocus). Two guards, from the 2026-08-27 "the page shakes on every login" fix:
     1) identity dedupe: an event for the member already applied changes nothing on screen, only the token; it counts as
        applied only once the profile actually LOADED, or a flaky first read would leave "Completing sign-in" up for good;
     2) latest-wins serializer: an identity change during a run queues ONE follow-up with the newest session.
     The hourly TOKEN_REFRESHED re-reads the member QUIETLY: fresh data, no repaint. */
  function run(sess, quiet) {
    /* v5.57 (fourth review of v5.57): a call folded into the queued follow-up settles when that follow-up has run (done). It
       settled at once, so S2.refreshViewer during a sign-in still applying answered before the member was read again, and the
       cases read after a seat change (seatChanged) went out under the seat the member had left */
    if (applying) return new Promise(function (res) { queued = { sess: sess, quiet: (queued ? queued.quiet : true) && quiet, done: (queued ? queued.done : []).concat(res) }; });
    applying = true;
    /* v5.57 (fifteenth review of v5.57): a throw from apply before it returns its promise is a failed apply, as a rejection
       is (a sign-out's part runs at once: notifsFor, S2.layer.closeFor). It left applying set, so each later sign-in was
       folded into a follow-up that never ran: the last member's page stayed up, its writes refused, until a reload */
    var applied;
    try { applied = apply(sess, quiet); } catch (e) { applied = Promise.reject(e); }
    return applied.catch(function (e) { console.error("live.js: applying the session failed", e); }).then(function () {
      /* the league body was read as someone else (a visitor before sign-in, or before an expired sign-in was renewed): read
         it again once as this member before the repaint, so their own fields are on the first page drawn (js/load.js) */
      return S2.load && S2.load.matchViewer ? S2.load.matchViewer().catch(function (e) { console.error("live.js: reading the league again as this member failed", e); }) : null;
    }).then(function () {
      applying = false;
      if (!quiet) repaint();
      var nx = queued; queued = null;
      if (nx) { var fin = function () { nx.done.forEach(function (f) { f(); }); }; return run(nx.sess, nx.quiet).then(fin, function (e) { fin(); throw e; }); }
    });
  }
  S2.refreshViewer = function () { var sb = S2.ensureSb(); if (!sb) return Promise.resolve(); return sb.auth.getSession().then(function (s) { return run(s && s.data ? s.data.session : null, false); }); };
  function onAuth(ev, sess) {
    var uid = sess && sess.user ? sess.user.id : null;
    if ((sess || ev === "SIGNED_OUT") && S2._oauthPending) { S2._oauthPending = false; routeOwed = true; }
    if (sess) S2.session.accessToken = sess.access_token || S2.session.accessToken;
    if (uid === authUid) {
      if (uid) { A.user = sess.user; S2.session.user = sess.user; }
      var incomplete = uid && !A.profile;
      var patch = uid && !incomplete ? S2.discordIdentityPatch(sess.user, A.profile) : null;
      if (patch && JSON.stringify(patch) === idPatchRefused) patch = null;
      if (!incomplete && !patch) { if (ev === "TOKEN_REFRESHED" && uid && !applying) run(sess, true); return; }
    }
    authUid = uid; idPatchRefused = null;
    run(sess, false);
  }
  S2.initAuth = function () {
    var sb = S2.ensureSb(); if (!sb) return Promise.resolve(false);
    return sb.auth.getSession().then(function (s) {
      var boot = s && s.data ? s.data.session : null;
      if (s && s.error) console.error("live.js: the stored sign-in could not be read:", s.error.message);
      authUid = boot && boot.user ? boot.user.id : null;
      /* "Completing sign-in" is on screen: the landing session routes once even when the viewer did not change (a link) */
      if (boot && S2._oauthPending) { S2._oauthPending = false; routeOwed = true; }
      return run(boot, false).then(function () {
        /* a page that ran initAuth twice (a retry) must not hold two subscriptions: each would run every event again */
        if (A.sub) { try { A.sub.data.subscription.unsubscribe(); } catch (e) { console.warn(e); } }
        A.sub = sb.auth.onAuthStateChange(onAuth);
        return true;
      });
    });
  };
  /* "Discord sign-in did not complete", in Supabase's words; a new account that shares the old one's email gets the fix */
  S2.showAuthError = function (o) {
    var d = String(o && o.desc || ""), clash = /already (registered|linked|exists)|identity.*another user|email.*(exists|registered|in use)/i.test(d);
    S2.sheet({ title: "Discord sign-in did not complete", html: '<div class="cf"><p class="lk-why">' + S2.esc(d) + "</p>" +
      (clash ? '<p class="lk-why">Switched Discord accounts? Your league account is attached to the old one. Sign in with the old account once, open Settings and use Link a new Discord account: your history, roster spot and stats all stay with you.</p>' : "") +
      '<p class="fl-note">Discord keeps choosing the wrong account? This browser is signed into it at discord.com: use "Not you?" on Discord\'s page, or log out at discord.com first.</p></div>' });
  };
  /* a banned member keeps their session but not the league (the current site's CG.enforceBan).
     v4.93 (review of v4.89, P9): Rule 7.2 tells the expelled member they may appeal at any time (Rule 7.6), and this screen
     is the whole site for them, so the appeal is filed here. The database takes only an appeal from a banned member
     (guard_case_insert) and routes it to the league office. Drawn once per member and grounds, so a repaint never wipes
     an appeal being typed */
  /* v6.15 (the open item of v5.76, "banAppealFiled names no member"): false, or the id of the member whose appeal was
     filed from this tab. It was one yes or no for the tab, so a second expelled member who signed in on the same browser
     read "Your appeal is filed" without filing, and a filing answered after the change of member said so to the member
     who had not sent it. The screen reads it against the member it is drawn for */
  var banAppealFiled = false;
  /* v5.76: the appeal being written, kept for the member it is for ({ who, why }: from the press of Appeal, then each word
     typed). The key below holds off a repaint that changes nothing, but the grounds edited, or a read of them that failed,
     while the member wrote drew the screen again, and the form came back closed and empty: the appeal was gone (v5.71
     brought focus back, not the words). The standing rule (commissioner, 2026-08-10): "Add a seamless feel to the editor so
     you dont lose your spot on the page. This goes for everywhere across the website." So the form is drawn open again
     with the words, the caret where it was (at, read off the field the draw replaces) and focus back in it
     (S2.keepFocus). It is kept through a draw with no form (a failed read, until Try again reads the grounds), and dropped
     once the appeal is filed here, when the screen goes (a sign-out, the ban lifted) and when the screen is drawn for
     another member, who never sees it */
  var banDraft = null;
  function banScreen() {
    var on = !!(A.profile && A.profile.banned), el = document.getElementById("banScreen");
    /* v5.76: the site behind the screen is inert while it is up and wakes when it goes (S2.layer.sync, js/core.js syncLayers) */
    if (!on) { banDraft = null; if (el) { el.remove(); S2.layer.sync(); } return; }
    if (!el) { el = document.createElement("div"); el.id = "banScreen"; el.setAttribute("role", "alertdialog"); el.setAttribute("aria-modal", "true"); document.body.appendChild(el); S2.layer.sync(); }
    var ap = A.profile.ban_appeal, decided = ap && (ap.status === "resolved" || ap.status === "denied");
    /* v5.57 (tenth review of v5.57): the member this screen is drawn for, whom its appeal names (opts.as), as the Inbox's
       writes do: the screen is drawn before the page (repaint), so by the page alone a draw that threw left the appeal
       refused until a reload */
    var pid = A.profile.id;
    var key = A.profile.id + "|" + (A.profile.ban_reason || "") + "|" + banAppealFiled + "|" + (ap ? ap.id + ap.status : "") + "|" + !!A.profile.ban_read_failed;
    if (el.dataset.drawn === key) return;
    el.dataset.drawn = key;
    if (banDraft && banDraft.who !== pid) banDraft = null;
    var draft = banDraft, was = S2.$("#banAppealWhy", el);
    if (draft && was) draft.at = [was.selectionStart, was.selectionEnd];
    /* v6.15: the screen scrolls, and its padding clears the notch and the home bar. With long grounds and the appeal
       form open it was taller than a phone (724px of it on a 375 by 667 screen), nothing scrolled, and Send the appeal and
       Sign out could not be reached. The grid's one row grows with what it holds, so the heading stays reachable at the top */
    el.style.cssText = "position:fixed;inset:0;z-index:9999;display:grid;place-items:center;overflow:auto;overscroll-behavior:contain;" +
      "padding:max(24px,env(safe-area-inset-top)) max(24px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left));background:var(--canvas);color:var(--ink)";
    var html = '<div style="max-width:440px;text-align:center"><h2 class="t-title2">Your access has been revoked</h2><p class="t-sub" id="banGrounds">' +
      (A.profile.ban_read_failed ? "The grounds and your appeal could not be read just now. " + '<button type="button" class="btn secondary sm" id="banRetry">Try again</button>'
        : S2.esc(A.profile.ban_reason || "Contact the league office.")) + "</p>" +
      /* v5.03 (F5): the expulsion is appealed once (Rule 7.6): an appeal on file shows its state or its decision instead of the door */
      /* v5.71: the note that the appeal is filed, or decided, is drawn in the appeal's place (#banAppeal, the form's id),
         so the member who sent it lands on the note (the busy hold and S2.keepFocus land in the id'd container still
         there); with no such place, focus went to the screen's first button, Sign out */
      (decided ? '<div id="banAppeal"><p class="t-sub" id="banAppealDone" role="status">' + S2.esc("Your appeal was " + (ap.status === "resolved" ? "granted" : "denied") + ". " + (ap.response || "")) + "</p></div>"
        : banAppealFiled === pid || ap ? '<div id="banAppeal"><p class="t-sub" id="banAppealDone" role="status">Your appeal is filed with the league office, and a commissioner decides it (Rule 7.6).</p></div>'
        : A.profile.ban_read_failed ? ""
        : '<div id="banAppeal" style="text-align:left;margin:16px 0"' + (draft ? "" : " hidden") + '><label class="t-foot" for="banAppealWhy">Your grounds for the appeal</label>' +
          /* v6.15: the house field (.input: full width, 16px, the site's face). It was the one text field on the site with no
             class, so it drew in the browser's 13px monospace and an iPhone zoomed the page when it took focus */
          '<textarea class="input" id="banAppealWhy" rows="5" style="margin-top:6px" placeholder="Why the expulsion should be reversed: a factual error, a rule misapplied, or a sanction out of proportion."></textarea>' +
          '<p class="t-foot" id="banAppealErr" role="alert"></p><button type="button" class="btn" id="banAppealSend">Send the appeal</button></div>' +
          '<button type="button" class="btn secondary" id="banAppealOpen" style="margin-right:8px"' + (draft ? " hidden" : "") + ">Appeal the expulsion</button>") +
      '<button type="button" class="btn secondary" id="banOut">Sign out</button></div>';
    /* v5.71: drawn again while the member's focus is on it (their appeal decided, or the grounds edited, as they read the
       screen), focus fell to BODY behind the screen; it goes back to the same control drawn again (Sign out), else to
       the place it was in (the grounds, #banGrounds; the appeal, #banAppeal), rooted at the screen, which lives outside
       #app */
    S2.keepFocus(function () { el.innerHTML = html; }, el);
    var field = S2.$("#banAppealWhy", el);
    if (field && draft) { field.value = draft.why; if (draft.at) field.setSelectionRange(draft.at[0], draft.at[1]); }
    S2.$("#banOut", el).addEventListener("click", S2.signOut);
    var retry = S2.$("#banRetry", el);
    if (retry) retry.addEventListener("click", function () {
      retry.disabled = true;
      var sb = S2.ensureSb(); if (!sb || !A.profile) return;
      /* v5.71: a read that fails again draws nothing new (the same grounds key), so Try again stayed disabled for good and
         the member could not try once more without a reload; it comes back, and focus with it (the busy hold). A read
         that works draws the grounds, and focus lands on them (#banGrounds) */
      banFacts(sb, A.profile.id, A.profile).then(function () { retry.disabled = false; banScreen(); });
    });
    var open = S2.$("#banAppealOpen", el), box = S2.$("#banAppeal", el), send = S2.$("#banAppealSend", el);
    if (open) open.addEventListener("click", function () { banDraft = { who: pid, why: "" }; box.hidden = false; open.hidden = true; S2.$("#banAppealWhy", el).focus(); });
    if (field) field.addEventListener("input", function () { banDraft = { who: pid, why: field.value }; });
    if (send) send.addEventListener("click", function () {
      var why = String(S2.$("#banAppealWhy", el).value || "").trim(), err = S2.$("#banAppealErr", el);
      if (why.length < 10) { err.textContent = "State your grounds in a sentence or two (Rule 7.6)."; return; }
      send.disabled = true; err.textContent = "";
      S2.write("action_requests.insert", { row: { profile_id: pid, type: "appeal", route: "commissioner", subject: "Appeal of my expulsion", details: why } }, { as: pid })
        .then(function () { banAppealFiled = pid; if (banDraft && banDraft.who === pid) banDraft = null; banScreen(); }, function (e) { send.disabled = false; err.textContent = e && e.message ? e.message : "The appeal was not filed. Try again."; });
    });
  }

  /* ================================================================ writes ================================================================ */
  var DOOR = /^[a-z_][a-z0-9_]*$/, TABLE = /^([a-z_][a-z0-9_]*)\.(insert|update|upsert|delete)$/;
  /* The real S2.write. rpc is an RPC name, or "<table>.<insert|update|upsert|delete>" for the live site's table doors
     (args: row, onConflict, set, match, select). Resolves only after a confirmed write: an RPC that answered without an
     error, or a table write whose rows came back. The opts are checked before anything is sent. Installed in live mode
     only, and never over one already there (j1's test mock is injected before any page code runs): in the demo S2.write keeps
     rejecting, as the contract promises */
  function writeImpl(rpc, args, opts) {
    var t = TABLE.exec(rpc), bad = !t && !DOOR.test(rpc) ? "S2.write: " + rpc + " is not a door" :
      opts.approval != null && opts.approval !== "owner" ? "S2.write: approval is \"owner\" or null" :
      opts.approval === "owner" && t && !opts.action ? "S2.write: a table write under Owner approval names its move in opts.action (trade_propose, roster_block, trade_decline, trade_cancel, schedule_pick)" :
      (opts.sections || []).filter(function (x) { return S2.SECTIONS.indexOf(x) < 0; }).map(function (x) { return "S2.write: no league section named " + x; })[0] || null;
    if (bad) return Promise.reject(fail(bad, "S2_BAD_CALL"));
    var sb = S2.ensureSb();
    if (!sb) return Promise.reject(fail("Not connected to the league. Reload the page and try again.", "S2_OFFLINE"));
    if (!S2.session.user) return Promise.reject(fail("Sign in with Discord first.", "S2_SIGNED_OUT"));
    /* v5.57 (seventh review of v5.57): a write goes out only as the member the page shows. supabase-js reads the stored
       sign-in for every request, and a sign-in in another tab replaces it at once: a press on the last member's page went
       out as the new member, against the last member's rows (Mark all read marked the new member's own alerts and messages
       read, unseen).
       v5.57 (eighth review of v5.57): the member is the one the write was made for: the caller's (opts.as, for a write
       queued behind another on the same item and built when that one lands, js/inbox.js), else the member the page was
       drawn for (drawnFor), read when the write is asked for. It was the member apply names, a whole league read before the
       page is drawn for them (run): for those seconds a press on the last member's page went out as the new member, and so
       did a write queued on the last member's press, and the Owner queue's second write (viaOwner) */
    var as = opts.as || drawnFor || S2.session.profileId;
    var signedAs = function (go) {
      return sb.auth.getSession().then(function (s) {
        var u = s && s.data && s.data.session && s.data.session.user;
        if (!u && s && s.error) throw fail("Your sign-in could not be read just now. Try again.", "S2_OFFLINE");
        if (!u) throw fail("You are signed out now. Sign in again to go on.", "S2_SIGNED_OUT");
        if (u.id !== as) throw fail("Another member signed in on this browser. Reload the page to go on.", "S2_CHANGED_HANDS");
        return go();
      });
    };
    var direct = function () {
      return signedAs(function () { return t ? tableWrite(sb, t[1], t[2], args) : sb.rpc(rpc, args).then(function (r) { if (r.error) throw fromDb(r.error); return { data: r.data }; }); });
    };
    /* v5.59: a write sent later than its press names the club the member had at the press as well (opts.team, beside
       opts.as; null when they held none, so nothing goes to an Owner): read here, the Owner's request for a queued or
       debounced move went to the club of whoever held the page when it went out */
    var p = opts.approval === "owner" ? viaOwner(sb, rpc, args, opts, direct, signedAs, opts.team !== undefined ? opts.team : S2.session.teamCode) : Promise.resolve().then(direct);
    return p.then(function (res) { return settle(res, opts); });
  }
  if (S2.LIVE && !S2._writeImpl) S2._writeImpl = writeImpl;
  /* v4.77 (ruling 5, commissioner 2026-12-01: "everything else can go with your recommendations"): before an office door
     seats a member (the Control Center seat picker and staff role, committee appointment, a Team HQ appointment), a
     commissioner is warned when that member is banned, serving a Discord-conduct suspension, or shares an EA ID with an
     account that is: public.filing_warnings, the same test the database holds everyone else to (_filing_bar), so every
     door gives the same answer. Resolves { <profile id>: warning }; a failed read rejects, so no door goes ahead on silence */
  S2.officeWarnings = function (pids) {
    var ids = (pids || []).filter(function (x, i, a) { return x && a.indexOf(x) === i; }), sb = S2.ensureSb && S2.ensureSb();
    if (!ids.length || !sb) return Promise.resolve({});
    return sb.rpc("filing_warnings", { p_profiles: ids }).then(function (r) {
      if (r.error) throw fromDb(r.error);
      var out = {}; (r.data || []).forEach(function (x) { out[x.profile_id] = x.warning; }); return out;
    });
  };
  function tableWrite(sb, table, op, a) {
    var q = sb.from(table), name = table + "." + op;
    if (op === "insert" || op === "upsert") {
      if (!a.row || typeof a.row !== "object") throw fail("S2.write " + name + " needs args.row", "S2_BAD_CALL");
      q = op === "insert" ? q.insert(a.row) : q.upsert(a.row, a.onConflict ? { onConflict: a.onConflict } : undefined);
    } else {
      /* never an unqualified update or delete (pg_safeupdate refuses them for the API roles anyway) */
      var m = a.match;
      if (!m || typeof m !== "object" || !Object.keys(m).length) throw fail("S2.write " + name + " needs args.match naming the rows", "S2_BAD_CALL");
      if (op === "update" && (!a.set || typeof a.set !== "object" || !Object.keys(a.set).length)) throw fail("S2.write " + name + " needs args.set", "S2_BAD_CALL");
      q = op === "update" ? q.update(a.set) : q.delete();
      Object.keys(m).forEach(function (k) { var v = m[k]; q = v === null ? q.is(k, null) : Array.isArray(v) ? q.in(k, v) : q.eq(k, v); });
    }
    var want = op !== "update" && op !== "delete" && Array.isArray(a.row) ? a.row.length : 1;
    return q.select(a.select || "id").then(function (r) {
      if (r.error) throw fromDb(r.error);
      /* the trap this door exists for: RLS filters an update or delete silently, 0 rows and no error */
      if (!r.data || r.data.length < want) throw fail("Nothing was saved. The league's rules did not let this change through, or the record has changed. Reload the page and try again.", "S2_NO_ROWS",
        "0 of " + want + " rows came back from " + name);
      return { data: r.data };
    });
  }
  /* Owner approval (Rule 2.6). The DATABASE decides who waits for the Owner: every front-office door calls mgmt_gate,
     which refuses a GM or AGM whose page the Owner approves with MGMT_APPROVAL_REQUIRED (42501), inside the same statement,
     so nothing was written. Only then is the move sent to the Owner (mgmt_request_move builds the Owner's summary itself
     and refuses a move that needs no approval). So the client keeps no copy of the club's policy that could go stale, and
     the league office and an Owner are never queued, because the gate never refuses them. */
  function viaOwner(sb, rpc, args, opts, direct, signedAs, team) {
    return Promise.resolve().then(direct).catch(function (e) {
      if (!/^MGMT_APPROVAL_REQUIRED:/.test(e && e.message || "")) throw e;
      /* v5.57 (eighth review of v5.57): the request goes out under the same check as the write it stands for (signedAs), for
         the club the member had when they pressed (team). It went out a round trip later with neither: as whoever was signed
         in by then, for their club */
      if (!team) throw e;
      return signedAs(function () {
        return sb.rpc("mgmt_request_move", { p_team_code: team, p_action: opts.action || rpc, p_args: opts.queueArgs || args, p_summary: opts.summary || null });
      }).then(function (r) {
        if (r.error) throw fromDb(r.error);
        if (!r.data) throw fail("The request to the Owner was not recorded. Try again.", "S2_NO_ROWS");
        return { data: r.data, queued: true };
      });
    });
  }
  /* the writer's own tab reads what it changed at once (the pulse reaches every other tab within seconds), then the page
     repaints its widget in place. A write that landed is never reported as failed because the re-read or repaint did not */
  function settle(res, opts) {
    var after = res.queued ? Promise.resolve(true) : S2.reread(opts.sections || [], { gameIds: opts.gameIds || null });
    return after.then(function (ok) {
      res.reread = ok;
      if (!ok) S2.toast("Saved. The page could not refresh itself. Reload it to see the change.", "err");
      if (opts.repaint) { try { opts.repaint(res); } catch (e) { console.error("S2.write: the repaint after " + (res.queued ? "the request" : "the save") + " failed", e); S2.toast("Saved. Part of this page could not redraw. Reload it to see the change.", "err"); } }
      return res;
    });
  }
  /* -> true when the named sections were read again (or none were named, or none is held). The ONE re-read: the league
     read itself (js/load.js S2.load.read, which carries the member's token) for the season on screen, only the sections
     this page's body holds (news and wire are lazy), merged into the body the model was built from (S2.data.body), then
     S2.buildModel refills S2.M in place, so pages that hold S2.M see the change. Named games go to s2_league as p_game_ids,
     which narrows "games" and "box" to those games, so those two replace only the named games' rows and lines. Re-reads
     run one at a time, so two never build from the same stale body.
     The merged body takes the read's own moment (generated, which s2_league always returns) when it is later than the
     body's, so M.generated and M.now follow the newest read (QA round 2, 2026-11-25: the merge copied back only the
     named sections, so M.generated kept the first read's moment for the life of the page; everything keyed on it never
     read again: the model's title race (M.readTitles) and the Stats page's own, Control Center's confirmed rows, and the
     model's clock (Today's tonight, the sign-up strip). The clock never moves back, and a read with no moment is refused
     like a read missing a section) */
  var saidNoLoader = false, rereading = Promise.resolve(true);
  S2.reread = function (sections, o) {
    if (!sections || !sections.length || !S2.LIVE) return Promise.resolve(true);
    var D = S2.data;
    if (!(S2.load && S2.load.read && S2.buildModel && D && D.body)) {
      if (!saidNoLoader) { saidNoLoader = true; console.error("live.js: there is no league read to repeat (js/load.js S2.load.read, S2.data.body, S2.buildModel), so league data is not read again after a change"); }
      return Promise.resolve(false);
    }
    var ids = o && o.gameIds || null;
    rereading = rereading.then(function () {
      var held = S2.data.body.sections || [], want = sections.filter(function (k) { return held.indexOf(k) >= 0; });
      if (!want.length) return true;
      return S2.load.read(S2.data.body.season, want, ids).then(function (part) {
        var b = Object.assign({}, S2.data.body);
        if (!part.generated || isNaN(Date.parse(part.generated))) throw new Error("s2_league did not return generated, the moment it was read");
        if (!(Date.parse(b.generated) >= Date.parse(part.generated))) b.generated = part.generated;
        want.forEach(function (k) {
          if (part[k] == null) throw new Error("s2_league did not return " + k);
          if (!ids || (k !== "box" && k !== "games")) { b[k] = part[k]; return; }
          if (k === "games") { b.games = (b.games || []).filter(function (g) { return ids.indexOf(g.id) < 0; }).concat(part.games); return; }
          var by = Object.assign({}, (b.box || {}).byGame);
          ids.forEach(function (g) { delete by[g]; });   /* a game whose lines were all removed comes back with none */
          b.box = { cols: part.box.cols, byGame: Object.assign(by, part.box.byGame || {}) };
        });
        S2.buildModel(b, S2.data.archive);
        S2.data.body = b;
        return true;
      });
    }).catch(function (e) { console.error("live.js: reading " + sections.join(", ") + " again failed", e); return false; });
    return rereading;
  };

  /* ================================================================ the bell ================================================================ */
  var N = S2.notifs = { list: null, gen: 0, pending: 0 };
  /* v5.57: ts is the alert's own time as the league sent it, so a mark sent back names it exactly (to the microsecond), us that
     time in microseconds (S2.us), and param the record it is about: a case's alerts carry the case's id, so opening the
     case reads them with it */
  function mapNotif(n) {
    var ts = n.created_at || new Date().toISOString(), us = S2.us(ts);
    return { id: n.id, at: Math.floor(us / 1000), ts: ts, us: us, type: n.type, title: n.title || "League update", body: n.body || "", read: !!n.read,
      silent: !!n.silent, param: n.link_param == null ? null : String(n.link_param), route: S2.notifRoute(n.link_view, n.link_param) };
  }
  /* newest first: by time, then by id, as the league orders them (a game's recaps or a ruling's notices land in one
     transaction and share their time) */
  function newestFirst(a, b) { return b.us - a.us || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0); }
  /* the unread count is the database's (QA worst-case 2026-11-25: only the newest fifty were read, so a member with 267
     unread saw 33 and could not reach the rest). N.unreadTotal is an exact count of the member's unread rows (RLS keeps it
     to their own); until it is read, or if it fails, the count is the rows on hand, said as "33+" while older rows wait.
     N.unread() -> a number; N.unreadLabel() -> the words a count is shown in. v5.57: an alert removed from view is not
     counted, and the Inbox's one count of everything unread is S2.inboxUnread (js/inbox.js), which the bell shows */
  N.unreadTotal = null; N.more = false;
  /* v5.57 (review of v5.57): the database's words when the newest alerts could not be read (the Inbox says so, with Try
     again, as it does for N.mineErr). A failed first read was drawn as an empty Inbox, "No alerts right now" */
  N.alertsErr = null;
  N.unread = function () { var on = (N.list || []).filter(function (n) { return !n.read; }).length; return N.unreadTotal == null ? on : Math.max(N.unreadTotal, on); };
  N.unreadLabel = function () { var n = N.unread(); return N.unreadTotal == null && N.more ? n + "+" : String(n); };
  var PAGE = 50, COLS = "id,type,title,body,link_view,link_param,read,created_at,silent";
  /* v5.57: the Inbox's own changes (a read, a removal, its Undo, Mark all read; js/inbox.js send) are counted here while
     they are out (N.pending), and N.gen moves when each is sent and when it lands. A read of the league that crossed one, or
     that lands while one is out, is set aside and sent again once they are all done (N.settled), so it never puts back what
     the member just changed; and a count answers only if no later count was asked meanwhile */
  var settleQ = [];
  N.settled = function () { return N.pending ? new Promise(function (res) { settleQ.push(res); }) : Promise.resolve(); };
  N.flushSettled = function () { var q = settleQ; settleQ = []; q.forEach(function (f) { f(); }); };
  function crossed(gen) { return gen !== N.gen || N.pending > 0; }
  /* v5.57 (review of v5.57): alertGen moves when Realtime brings a new alert. A read of the newest alerts or of the count that
     was sent before it is sent again when it lands: it answered without that alert and dropped it from the list and the
     count until the next read */
  var countSeq = 0, alertGen = 0;
  function countUnread(sb) {
    var mine = ++countSeq, who = S2.session.profileId, gen = N.gen, ag = alertGen;
    /* v5.57 (third review of v5.57): a read timed before a sign-out (alertsSoon, countSoon) is never sent for no one: it was
       answered for no member and put a zero in the bell the sign-out had cleared */
    if (!who) return Promise.resolve();
    return sb.from("notifications").select("id", { count: "exact", head: true }).eq("read", false).is("hidden_at", null).then(function (r) {
      /* v5.57 (review of v5.57): asked for a member who has since signed out, it is never shown (see N.mine) */
      if (mine !== countSeq || S2.session.profileId !== who) return;
      if (crossed(gen) || ag !== alertGen) return N.settled().then(function () { return countUnread(sb); });
      if (r.error || typeof r.count !== "number") { if (r.error) console.error("live.js: the unread count could not be read:", r.error.message); N.unreadTotal = null; }
      else N.unreadTotal = r.count;
      syncBell(); S2.live.emit("notifs", N.list);
    });
  }
  N.recount = function () { var sb = S2.ensureSb(); return sb && S2.session.profileId ? countUnread(sb) : Promise.resolve(); };
  /* the newest page and the count, read again (js/inbox.js, after the league refused one of the member's changes).
     v5.57 (fourth review of v5.57): it settles when both have landed, so the alerts' Try again knows how its read went (it
     settled with the count alone) */
  N.reload = function () { var sb = S2.ensureSb(); if (!sb || !S2.session.profileId) return Promise.resolve(); return Promise.all([readFirst(sb), countUnread(sb)]); };
  function syncBell() {
    var b = S2.$("#openBell"); if (!b || !S2.LIVE) return;
    /* v5.57: the Inbox's one count (alerts, conversations and answered cases), so the bell and the Inbox never disagree; the
       alerts alone until js/inbox.js is there */
    var u = S2.inboxUnread ? S2.inboxUnread() : { n: N.unread(), plus: N.unreadTotal == null && N.more };
    b.classList.toggle("has-dot", u.n > 0);
    b.setAttribute("aria-label", u.n ? "Inbox, " + S2.fmt(u.n) + (u.plus ? "+" : "") + " unread" : "Inbox");   /* v6.15: the Inbox tab's own name (js/core.js S2.shell) */
  }
  N.sync = syncBell;
  /* the oldest alert the page holds (the list is newest first, but a Realtime alert or an Undo may sit out of place) */
  function oldest() { var o = null; (N.list || []).forEach(function (n) { if (!o || newestFirst(n, o) > 0) o = n; }); return o; }
  function idOf(n) { return n ? n.id : null; }
  /* v5.57 (fourth review of v5.57): firstFor is the member whose alerts the list holds from a read that landed. A list held
     (!!N.list) counted one a failed first read left empty, or the last member's after a change of hands, so the next read
     took every seat alert on its page for new and read who the member is again */
  /* v5.57 (fifth review of v5.57): firstFail is the member whose first read failed. The first read that lands after it is
     no first read: a seat change may have landed since the sign-in read who the member is, so a seat alert on its page,
     or a full page, reads who the member is once more. With firstFor alone it was taken for the sign-in's own first read,
     which comes with that read already, and a promotion made while the alerts could not be read was never seen (Team HQ
     stayed hidden until a reload). It cannot tell a seat alert from before the sign-in, so that one is read once for
     nothing: one read, not a missed seat.
     shortcut: a seat change landing between the sign-in's read of who the member is and its first alerts read is still
     read by neither (the first read cannot tell it from an older one); time the two reads if a member ever reports Team
     HQ missing after a promotion until a reload */
  var firstFor = null, firstFail = null;
  /* the newest page of alerts, and the list put in its place; what is gone (removed from view, or deleted) drops out.
     v5.57 (review of v5.57): read again with more than a page held (Show older, or alerts Realtime added), it reads every
     alert from the oldest held on, by its time and then its id. It read the newest page alone and kept the older pages as
     first read, so a read or a removal made on another device never reached them, and after more than a page of missed
     alerts it kept them below a gap that Show older (which pages after the oldest alert held) never filled. A read that
     crossed Show older (the oldest alert moved) is sent again.
     shortcut: at most 1000 alerts in that read (the API's row limit): past it the list is the newest 1000 and Show older
     goes on from there, so nothing is skipped; page the read if a member ever holds that many.
     v5.57 (second review of v5.57): with nothing older left to read (N.more false) it reads from the newest down, with no
     lower bound. From the oldest held, an alert removed and put back elsewhere while it was the oldest (Remove, then Undo,
     on the member's phone) dropped out on the first event and was never read again, and Show older, which only N.more
     offers, never came back to reach it. And only the newest read decides (readSeq, as countSeq does for the count): an
     older one that landed last put back an alert read meanwhile as unread */
  var readSeq = 0;
  function readFirst(sb) {
    var mine = ++readSeq, who = S2.session.profileId, gen = N.gen, ag = alertGen, low = oldest(), big = !!N.list && N.list.length > PAGE,
      edge = big && N.more ? low : null, lim = big ? 1000 : PAGE;
    if (!who) return Promise.resolve();   /* v5.57 (third review of v5.57): as countUnread, never for no one */
    var q = sb.from("notifications").select(COLS).is("hidden_at", null), at = edge ? '"' + edge.ts + '"' : "";
    if (edge) q = q.or("created_at.gt." + at + ",and(created_at.eq." + at + ",id.gte." + edge.id + ")");
    return q.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(lim).then(function (r) {
      if (mine !== readSeq || S2.session.profileId !== who) return;   /* a newer read is out, or the member signed out */
      if (crossed(gen) || ag !== alertGen || idOf(oldest()) !== idOf(low)) return N.settled().then(function () { return readFirst(sb); });
      if (r.error) {
        console.error("live.js: notifications could not be read:", r.error.message); N.alertsErr = r.error.message; N.list = N.list || [];
        if (firstFor !== who) firstFail = who;
        S2.live.emit("notifs", N.list); return;
      }
      var fresh = (r.data || []).map(mapNotif), had = {}, held = firstFor === who, afterFail = !held && firstFail === who;
      (N.list || []).forEach(function (n) { had[n.id] = 1; });
      N.list = fresh; N.alertsErr = null; N.more = fresh.length === lim || (!!edge && N.more); firstFor = who; firstFail = null;
      syncBell(); S2.live.emit("notifs", N.list);
      /* v5.57 (fourth review of v5.57): a full read that holds none of the alerts held before passed over the ones between
         (more than a page landed while the channel was down), so a seat change among them was never seen: who the member is
         is read again once (missed), then the cases, and the seat alerts on this page count as read for it */
      if (held && fresh.length === lim && !fresh.some(function (n) { return had[n.id]; })) seatChanged(fresh, true);
      /* v5.57 (third review of v5.57): a seat change or a case decision this read finds first (the channel was down when it
         landed, or had not joined yet) re-reads who the member is, then the cases, as its event does. Team HQ waited for a
         reload. Only with a list held before: the first read after a sign-in comes with both reads already */
      if (held) seatChanged(fresh.filter(function (n) { return !had[n.id]; }));
      if (afterFail) seatChanged(fresh, fresh.length === lim);   /* fifth review of v5.57: see firstFail */
    });
  }
  /* v5.57 (third review of v5.57): who the member is, read again after a seat change or a case decision, then their cases,
     once for each such alert, whichever finds it first: its Realtime event (notifsFor) or a read (readFirst). Both read it
     again when a read had brought the alert in before its event. v5.57 (fourth review of v5.57): and once with no alert
     to name (missed), when a read may have passed one over (readFirst) */
  var viewerFor = {};
  function seatChanged(list, missed) {
    var due = list.filter(function (n) { return (n.type === "role" || n.type === "request") && !viewerFor[n.id]; });
    if (!due.length && !missed) return;
    due.forEach(function (n) { viewerFor[n.id] = 1; });
    Promise.resolve(S2.refreshViewer()).then(function () { N.mine(true); }, function () { N.mine(true); });
  }
  /* the next page of older alerts, appended in place (the Inbox's Show older). Resolves the rows added. v5.57: the page
     after the oldest row held, by its time and then its id. It asked for rows before that time cut to the millisecond,
     which skipped every row sharing the last one's time (a game's recaps, a ruling's notices) and any row inside that
     millisecond */
  N.older = function () {
    var sb = S2.ensureSb(), last = oldest();
    if (!sb || !last) return Promise.resolve(0);
    var gen = N.gen, who = S2.session.profileId, at = '"' + last.ts + '"';
    return sb.from("notifications").select(COLS).is("hidden_at", null).or("created_at.lt." + at + ",and(created_at.eq." + at + ",id.lt." + last.id + ")")
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(PAGE).then(function (r) {
        if (S2.session.profileId !== who || !N.list) return 0;   /* v5.57 (review of v5.57): the member signed out meanwhile */
        if (r.error) throw new Error("Older alerts could not be read: " + r.error.message);
        /* v5.57 (review of v5.57): read before the member's own change landed (Mark all read), or after the list was read
           again in its place, it is read again from the list as it stands */
        if (crossed(gen) || idOf(oldest()) !== last.id) return N.settled().then(N.older);
        var have = {}; N.list.forEach(function (n) { have[n.id] = 1; });
        var rows = (r.data || []).map(mapNotif).filter(function (n) { return !have[n.id]; });
        N.list = N.list.concat(rows); N.more = (r.data || []).length === PAGE;
        S2.live.emit("notifs", N.list); return rows.length;
      });
  };
  /* v5.57 (fourth review of v5.57): the member's oldest unread alert about a record (link_param) newer than a time, or null,
     read as inbox_hide reads it for a removal's floor (js/inbox.js hideMsg). The page's floor read the alerts on hand, so
     with older pages left unread (or none read) it passed an unread alert the league stops before, and the item it said
     was removed came back. Rejects when it cannot be read: the removal then waits, fail loud */
  N.firstUnreadAbout = function (param, after) {
    var sb = S2.ensureSb(), who = S2.session.profileId;
    if (!sb || !who) return Promise.reject(new Error("Sign in with Discord first."));
    return sb.from("notifications").select(COLS).eq("profile_id", who).eq("link_param", String(param)).eq("read", false).gt("created_at", after)
      .order("created_at", { ascending: true }).order("id", { ascending: true }).limit(1).then(function (r) {
        if (S2.session.profileId !== who) throw new Error("You signed out.");
        if (r.error) throw new Error("Your alerts about it could not be read: " + r.error.message);
        return r.data && r.data[0] ? mapNotif(r.data[0]) : null;
      });
  };
  document.addEventListener("s2:shell", syncBell);
  /* changes from the member's other devices and tabs come in bursts (Mark all read changes every alert), so the Inbox reads
     once they stop */
  var soonT = 0, mineT = 0, rejoinT = 0, countT = 0;
  function alertsSoon(sb) { clearTimeout(soonT); soonT = setTimeout(function () { readFirst(sb); countUnread(sb); }, 400); }
  function mineSoon() { clearTimeout(mineT); mineT = setTimeout(function () { N.mine(true); }, 300); }
  /* v5.57 (third review of v5.57): the count read again after new alerts, once they stop. A game's recaps or a ruling's
     notices land as a burst, and each alert sent its own count read */
  function countSoon(sb) { clearTimeout(countT); countT = setTimeout(function () { countUnread(sb); }, 400); }
  function notifsFor(user) {
    var sb = S2.ensureSb();
    /* v5.57 (third review of v5.57): every timer goes with the member (a read timed for them ran after the sign-out).
       v5.57 (seventh review of v5.57): and the clear's own repaint reads no cases (mineAt): the next member's sign-in forces
       its own read (below), and the repaint's unforced one sent a second */
    if (!user) { mineAt = Date.now(); N.list = null; N.cases = null; N.dms = null; N.marks = null; N.noms = null; N.unreadTotal = null; N.alertsErr = null; N.mineErr = null; N.more = false; firstFor = null; firstFail = null; clearTimeout(rejoinT); clearTimeout(soonT); clearTimeout(mineT); clearTimeout(countT); if (notifCh) { try { sb.removeChannel(notifCh); } catch (e) { console.warn(e); } notifCh = null; } syncBell(); S2.live.emit("notifs", null); return; }
    if (notifCh && notifCh.uid === user.id) return;
    /* v5.57 (sixth review of v5.57): a change of hands (another member signed in over this one, with no sign-out) clears the
       last member's Inbox as a sign-out does. Only the channel went, so a first read that failed left the last member's
       alerts, cases and conversations on the page under the new member's name */
    if (notifCh) notifsFor(null);
    readFirst(sb); countUnread(sb); N.mine(true);
    var who = user.id, joined = false, down = false;
    /* new alerts light the bell without a reload; a seat that changed hands re-reads who the member is, so Team HQ
       appears or goes on its own. v5.57 (third review of v5.57): each handler answers only for the member it was bound for:
       an event already on its way when the channel was removed at a sign-out ran after it */
    notifCh = sb.channel("notifs-" + user.id).on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: "profile_id=eq." + user.id }, function (p) {
      if (S2.session.profileId !== who) return;
      var n = mapNotif(p && p["new"] || {});
      alertGen++;   /* v5.57: a read sent before this alert is sent again (above) */
      /* a catch-up read may hold it already. v5.57 (second review of v5.57): then only the list and the local count skip it.
         It returned here, so a seat change that a read brought in first never read who the member is (Team HQ waited for a
         reload) and a case decision never read the case again */
      if (!(N.list || []).some(function (x) { return x.id === n.id; })) {
        if (!n.read && N.unreadTotal != null) N.unreadTotal++;
        (N.list = N.list || []).unshift(n); syncBell(); S2.live.emit("notifs", N.list);
      }
      /* and the count is read again (it answers after the alert landed, so it counts it once): a count sent just after the
         alert landed and answered before this event counted it, and the step above counted it a second time */
      countSoon(sb);
      /* an alert may be a case answer: the Inbox reads the cases again. v5.57: a seat change is read first, so that read
         finds the new seat's club filings (seatChanged, once per alert: a read may have done it already) */
      if (n.type === "role" || n.type === "request") seatChanged([n]);
      else N.mine(true);
    })
    /* v5.57: an alert read or removed on another device or tab (inbox_read, inbox_hide, inbox_read_all) changes here too: at
       once on the alert held, then the newest page and the count are read again */
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications", filter: "profile_id=eq." + user.id }, function (p) {
      if (S2.session.profileId !== who) return;
      var row = p && p["new"] || {}, had = (N.list || []).filter(function (x) { return x.id === row.id; })[0];
      /* while the member's own change is out, the page already shows it: an older event (the Remove an Undo followed) must
         not take it back, so only the reads below, which wait for it, decide */
      if (had && !N.pending) {
        /* a recap corrected in place (ingest-stats) brings its new words; a column the event leaves out keeps what is held */
        var f = mapNotif(row); had.read = f.read; if ("title" in row) had.title = f.title; if ("body" in row) had.body = f.body;
        if (row.hidden_at) N.list = N.list.filter(function (x) { return x !== had; });
        S2.live.emit("notifs", N.list);
      }
      alertsSoon(sb);
    })
    /* v5.57: a direct message reaches the Inbox the moment it is sent (it has no alert of its own, so it waited for the next
       read), and one edited, deleted or read on another device changes here */
    .on("postgres_changes", { event: "*", schema: "public", table: "direct_messages", filter: "recipient_id=eq." + user.id }, function () { if (S2.session.profileId === who) mineSoon(); })
    /* v5.57 (review of v5.57): a case read, or an item removed or put back, on another device or tab (public.inbox_marks). A
       tab read the marks only on its own reads, so it kept such an item unread or shown, counted in the bell, until a reload.
       A mark's deletion (the member-delete door) never arrives here: Realtime cannot filter one on profile_id */
    .on("postgres_changes", { event: "*", schema: "public", table: "inbox_marks", filter: "profile_id=eq." + user.id }, function () { if (S2.session.profileId === who) mineSoon(); })
    /* v5.57 (second review of v5.57): the channel hears nothing that lands before it joins or while it is down (a Realtime
       restart, a dropped socket, with the tab still shown and online, so catchUp never runs). So on its first join the
       newest alerts and the count are read again (two small reads), and on a rejoin the cases and conversations too, spread
       over 2 to 30 seconds so a crowd that reconnects together reads apart, as the league pulse does (P.subscribe) */
    /* v5.57 (third review of v5.57): a first join that comes only after the channel failed (TIMED_OUT, CHANNEL_ERROR or CLOSED
       first: Realtime down when the page opened) is a rejoin: what landed while it was down includes cases and conversations,
       which the first join's two reads left out */
    .subscribe(function (status) {
      if (S2.session.profileId !== who) return;
      if (status !== "SUBSCRIBED") { down = true; return; }
      if (!joined && !down) { joined = true; readFirst(sb); countUnread(sb); return; }
      joined = true;
      clearTimeout(rejoinT);
      rejoinT = setTimeout(function () { if (S2.session.profileId === who) { readFirst(sb); countUnread(sb); N.mine(true); } }, 2000 + Math.floor(Math.random() * 28000));
    });
    notifCh.uid = user.id;
    bindCatchUp();
  }
  /* v5.57: N.seen is gone. It was the bell's door (v5.00 (f)): every unread alert marked read in one PATCH the moment the
     bell was pressed (zero rows back meant another tab had marked them, never a refusal), and Mark all read borrowed it,
     so the Inbox the bell opened never showed what was new and Mark all read reached alerts alone. Mark all read is
     inbox_read_all now, and the bell only opens the Inbox (js/core.js) */
  /* v5.57: Realtime does not replay what a hidden or offline tab missed, so when the tab is shown again or back online the
     newest alerts, the count, the cases and the conversations are read again, at most every 30 seconds */
  var caughtAt = 0, caughtBound = false;
  function catchUp() {
    var sb = S2.ensureSb && S2.ensureSb();
    if (document.visibilityState !== "visible" || !sb || !S2.session.profileId || !N.list || Date.now() - caughtAt < 30000) return;
    caughtAt = Date.now();
    readFirst(sb); countUnread(sb); N.mine(true);
  }
  /* bound once, when a member first signs in (notifsFor): a visitor has no Inbox to catch up, and a sign-in that changes
     hands never binds a second pair (the nav suite counts listeners) */
  function bindCatchUp() {
    if (caughtBound) return;
    caughtBound = true;
    document.addEventListener("visibilitychange", catchUp);
    window.addEventListener("online", catchUp);
  }
  /* ---- the member's own cases and conversations (QA functional 2026-11-25: the Inbox held alerts only, so a member could
     not see a filed case, read an official's answer or reply to it, or read a direct message anywhere on the site, though
     the case and message receipts sent them to the Inbox). RLS keeps every read to the member's own rows: their cases
     (ar_read; filtered to profile_id here, because a GM also reads their club's), the case thread without a staff-only
     note (am_read), and the conversations they are in (dm_select). N.cases and N.dms are null until read; N.mineErr is
     the database's words when a read failed (the Inbox says so, never "nothing here").
     v5.57: and their own Inbox marks (public.inbox_marks, owner-read): N.marks.case[id] and N.marks.dm[other member] hold
     read (a case read through that time) and hidden (removed from view through that time), each as { ts, us }.
     shortcut: the newest 100 cases and 400 direct messages; page further when a member nears either */
  N.cases = null; N.dms = null; N.marks = null; N.mineErr = null; N.names = {}; N.gone = {};
  /* v6.19 (Rule 2.6): the front office nominations waiting for this member's answer, null until read. The Inbox asks them
     above its items (js/inbox.js nomsInner) */
  N.noms = null;
  var mineAt = 0, mineBusy = null, mineNext = null;
  /* v5.01 (R8): decided_at (a message from before a filing's last decision stays the record) and edited_at (marked) */
  /* v5.03 (appeals-cases 3): suspension_id and appeal_of, so the appeal form leaves out a decision already appealed; kept
     as their own literal so each version's columns read apart. v5.06 (messages-v501 4): profile_id, so a club filing another
     seat made is drawn under its filer's name, not "You" */
  var CASE_COLS = "id,type,route,status,subject,details,response,created_at,updated_at,decided_at" + ",suspension_id,appeal_of" + ",profile_id", THREAD_COLS = "id,request_id,author_id,body,created_at,deleted_at,edited_at";
  /* v5.57 (fourth review of v5.57): decided_by, who made the decision (sql/2026-12-13-inbox-own-decisions-v557.sql), so a
     decision the member or the filer made (a withdrawal) is never drawn as an answer (js/inbox.js answers) */
  CASE_COLS += ",decided_by";
  function markOf(t) { return t ? { ts: t, us: S2.us(t) } : null; }
  N.mine = function (force) {
    var sb = S2.ensureSb(), uid = S2.session.profileId;
    if (!sb || !uid) { N.cases = null; N.dms = null; N.marks = null; N.noms = null; return Promise.resolve(); }
    /* v5.57: a forced read asked while one is out (a reply just sent, a message that just arrived) runs again once that one
       lands; it was answered with the read already out, which was sent before the change */
    /* v5.57 (third review of v5.57): a follow-up let go when its read crossed the member's change (below) runs nothing when
       that read lands: the retry, sent after the change settled, was its read. It ran one more full read anyway, and cleared
       the follow-up chained on the retry, so the next forced read chained another */
    if (mineBusy) {
      if (!force) return mineBusy;
      if (!mineNext) { var f = mineNext = mineBusy.then(function () { if (mineNext !== f) return; mineNext = null; return N.mine(true); }); }
      return mineNext;
    }
    if (!force && Date.now() - mineAt < 30000) return Promise.resolve();
    var rd = function (q, what) { return q.then(function (r) { if (r.error) throw new Error(what + " could not be read: " + r.error.message); return r.data || []; }); };
    var gen = N.gen, stale = false;
    mineBusy = Promise.all([
      /* v5.03 (review of v4.93, F6): a club seat's inbox also holds the club's statistics corrections and forfeit appeals
         (ar_read lets the seats read them), so a link to one, which #/case sends to the inbox, finds it there */
      Promise.all([rd(sb.from("action_requests").select(CASE_COLS).eq("profile_id", uid).order("created_at", { ascending: false }).limit(100), "Your cases"),
        S2.session.seat && S2.session.teamId ? rd(sb.from("action_requests").select(CASE_COLS).eq("team_id", S2.session.teamId).in("type", ["stats_correction", "forfeit_appeal"])
          .order("created_at", { ascending: false }).limit(50), "Your club's filings") : Promise.resolve([])]).then(function (two) {
        var seen0 = {}; return two[0].concat(two[1]).filter(function (c) { if (seen0[c.id]) return false; seen0[c.id] = true; return true; })
          .sort(function (a, b) { return S2.us(b.created_at) - S2.us(a.created_at); });
      }),
      rd(sb.from("direct_messages").select("id,sender_id,recipient_id,body,created_at,read_at,deleted_at,edited_at").or("sender_id.eq." + uid + ",recipient_id.eq." + uid).order("created_at", { ascending: false }).limit(400), "Your messages"),
      rd(sb.from("inbox_marks").select("kind,ref,read_through,hidden_through"), "Your Inbox marks"),
      rd(sb.from("management_applications").select("id,team_id,role,submitted_by,created_at").eq("nominee_id", uid).eq("status", "asked").order("created_at", { ascending: false }), "Your nominations")
    ]).then(function (x) {
      var ids = x[0].map(function (c) { return c.id; });
      return (ids.length ? rd(sb.from("action_messages").select(THREAD_COLS).in("request_id", ids).eq("internal", false).order("created_at", { ascending: true }), "Your case threads") : Promise.resolve([])).then(function (msgs) {
        var by = {}; msgs.forEach(function (m) { if (!m.deleted_at) (by[m.request_id] = by[m.request_id] || []).push(m); });
        x[0].forEach(function (c) { c.thread = by[c.id] || []; });
        /* the names in the threads: the league read holds most; the rest (a commissioner who never played) are read once */
        var who = {}; msgs.forEach(function (m) { who[m.author_id] = 1; }); x[0].forEach(function (c) { if (c.profile_id) who[c.profile_id] = 1; });   /* v5.06: a club filing's filer */ x[1].forEach(function (m) { who[m.sender_id] = 1; who[m.recipient_id] = 1; });
        x[3].forEach(function (a) { who[a.submitted_by] = 1; });   /* v6.19: the Owner who nominated them */
        var need = Object.keys(who).filter(function (id) { return id !== uid && !N.names[id] && !(S2.M && S2.M.player(id)); });
        return (need.length ? rd(sb.from("profiles").select("id,gamertag,display_name,deleted_at").in("id", need), "Names") : Promise.resolve([])).then(function (ps) {
          ps.forEach(function (p) { N.names[p.id] = p.gamertag || p.display_name || "A member"; if (p.deleted_at) N.gone[p.id] = true; });
          /* v5.57 (second review of v5.57): read for a member who has since signed out, it is never shown or read again. It
             put their cases, messages and marks back in memory after the sign-out cleared them, for the next member to see */
          if (S2.session.profileId !== uid) return;
          if (crossed(gen)) { stale = true; return; }   /* v5.57: crossed the member's own change: read again below */
          var marks = { "case": {}, dm: {} };
          x[2].forEach(function (k) { if (marks[k.kind]) marks[k.kind][k.ref] = { read: markOf(k.read_through), hidden: markOf(k.hidden_through) }; });
          N.cases = x[0]; N.dms = x[1].filter(function (m) { return !m.deleted_at; }); N.marks = marks; N.noms = x[3]; N.mineErr = null; mineAt = Date.now();
        });
      });
    /* a failure waits the same 30 seconds (or Try again) before the next read, so a repaint never loops on it */
    }).catch(function (e) { console.error("live.js:", e.message); if (S2.session.profileId !== uid) return; N.mineErr = e.message; mineAt = Date.now(); }).then(function () {
      mineBusy = null;
      /* v5.57 (review of v5.57): the follow-up chained on this read is let go before the retry. Otherwise, with a new read out
         by then, N.mine(true) handed back that follow-up, which waits on this read: neither ever settled, and every later
         forced read made while one was out (a reply's Send, Withdraw) waited on it for the life of the page.
         v5.57 (second review of v5.57): let go here, when this read lands (the only moment one can still be chained on it),
         not in each retry: a retry that let it go dropped the follow-up the retry before it had chained, so k reads set
         aside while the member's writes were out ran k full reads one after another, not one */
      if (stale) { mineNext = null; return N.settled().then(function () { return N.mine(true); }); }
      syncBell(); S2.live.emit("notifs", N.list);
    });
    return mineBusy;
  };
  /* a member's name for the Inbox: the league read's tag, else the one read above */
  N.name = function (id) { var p = S2.M && S2.M.player(id); return p ? p.tag : N.names[id] || "A member"; };
  /* v5.36: a deleted account (Rule 1.1), from the league read or, for a partner it does not hold, the names read above */
  N.isGone = function (id) { return !!((S2.M && S2.M.isGone(id)) || N.gone[id]); };
  /* a notification opens the record it is about; the server invite opens in a new tab */
  N.open = function (n) {
    if (/^https?:\/\//.test(n.route)) { window.open(n.route, "_blank", "noopener"); return; }
    S2.go(n.route);
  };

  /* ================================================================ the pulse ================================================================ */
  /* The database marks every real change to the league's public tables and, at most every 10 seconds, makes ONE update to
     public.live_pulse naming the kinds that changed (sql/2026-10-14-live-pulse-v405.sql). Each kind maps to the league
     read's sections and spreads a crowd of tabs over its jitter, the current site's numbers. codes and market name no
     section: codes is re-read by the lobby page itself (signed in only, Rule 4.2), market by the bid room (v4.59) */
  S2.LIVE_DOMAINS = {
    scores: { sections: ["games", "ratings"], jitter: 8000 },
    stats: { sections: ["box", "career"], jitter: 8000 },
    codes: { sections: [], jitter: 2500, signedIn: true },
    rosters: { sections: ["rosters", "tenures"], jitter: 13000 },
    wire: { sections: ["wire"], jitter: 17000 },
    news: { sections: ["news", "honors"], jitter: 25000 },
    league: { sections: ["league", "teams", "seasons", "config"], jitter: 25000 },
    signups: { sections: ["signups"], jitter: 17000 },
    discipline: { sections: ["suspensions"], jitter: 25000 },
    picks: { sections: ["draft"], jitter: 17000 },
    people: { sections: ["people"], jitter: 25000 },
    market: { sections: [], jitter: 3000 }
  };
  /* pages that read no league data: what changes while they are open is owed to the next page that does */
  S2.LIVE_QUIET_ROUTES = { rulebook: 1, terms: 1, privacy: 1 };
  var P = S2.pulse = { seen: null, owed: {}, owedStats: null, owedStatsAll: false, timer: 0, joined: false, caughtAt: 0, ch: null };
  /* what this page already holds. js/load.js passes the pulse that came in the SAME s2_league body as the league data, so
     nothing between the two is missed; without it the first row seen is the baseline, as on the current site */
  P.baseline = function (row) {
    P.seen = {};
    var d = (row && row.d) || {};
    Object.keys(d).forEach(function (k) { P.seen[k] = +((d[k] || {}).v) || 0; });
    if (row && row.site_build) U.check(row.site_build);
  };
  P.apply = function (row) {
    if (!row) return;
    U.check(row.site_build);
    if (!P.seen) { P.baseline(row); return; }
    var d = row.d || {}, fresh = [];
    Object.keys(d).forEach(function (k) { if ((+((d[k] || {}).v) || 0) > (P.seen[k] || 0)) fresh.push(k); });
    if (!fresh.length) return;
    if (fresh.indexOf("stats") >= 0) {
      /* the box scores that changed, by game; a gap in the log (a long-hidden tab) re-reads the season's box scores */
      var sv = P.seen.stats || 0, log = (d.stats && d.stats.log) || [];
      var newer = log.filter(function (e) { return e && +e[0] > sv; });
      var gap = !newer.length || (log.length >= 24 && +log[log.length - 1][0] > sv) || newer.some(function (e) { return !Array.isArray(e[1]); });
      if (gap) P.owedStatsAll = true;
      else newer.forEach(function (e) { e[1].forEach(function (id) { (P.owedStats = P.owedStats || {})[id] = 1; }); });
    }
    fresh.forEach(function (k) { P.seen[k] = +d[k].v; P.owed[k] = true; });
    P.flush();
  };
  function draftLive() { var D = S2.M && S2.M.draft, st = D && D.state; return !!(st && (st.status === "live" || st.status === "paused")); }
  P.flush = function () {
    if (document.visibilityState === "hidden") return;            /* a hidden tab owes it */
    if (S2.LIVE_QUIET_ROUTES[S2.parse().name]) return;
    var owed = Object.keys(P.owed); if (!owed.length) return;
    var sections = {}, domains = [], jitter = 1000, live = draftLive() && (S2.M.draft.state.status === "live"), signedIn = !!S2.session.user;
    owed.forEach(function (k) {
      var m = S2.LIVE_DOMAINS[k]; if (!m) { console.warn("live.js: the pulse names a kind this page does not know: " + k); return; }
      if (m.signedIn && !signedIn) return;
      /* draft night: the draft room keeps its own pace; elsewhere the picks' roster changes spread over a minute */
      if (live && (k === "rosters" || k === "picks")) { if (S2.parse().name === "draft") return; jitter = Math.max(jitter, 60000); }
      m.sections.forEach(function (s) { sections[s] = 1; });
      domains.push(k); jitter = Math.max(jitter, m.jitter);
    });
    var statsAll = P.owedStatsAll, ids = P.owedStats ? Object.keys(P.owedStats) : null;
    P.owed = {}; P.owedStats = null; P.owedStatsAll = false;
    if (!domains.length) return;
    var list = Object.keys(sections), gameIds = sections.box && !statsAll && ids && ids.length ? ids : null;
    setTimeout(function () {
      S2.reread(list, { gameIds: gameIds }).then(function () {
        domains.forEach(function (k) { S2.live.emit(k, { sections: list, gameIds: gameIds }); });
        var def = S2.pages[S2.parse().name];
        if (!(def && def.repaintsItself)) S2.quietRepaint();
      });
    }, Math.floor(Math.random() * jitter));
  };
  /* catch up after a gap the channel cannot cover (joining, waking a hidden tab, coming back online) with one read of the
     one row, spread so a crowd that reconnects together does not read together */
  P.catchUp = function (delay) {
    clearTimeout(P.timer);
    P.timer = setTimeout(function () {
      var sb = S2.ensureSb(); if (!sb) return;
      P.caughtAt = Date.now();
      sb.from("live_pulse").select("v,d,site_build,at").eq("id", 1).maybeSingle().then(function (r) {
        if (r && r.error) { console.warn("live.js: the league pulse could not be read:", r.error.message); return; }
        if (r && r.data) P.apply(r.data);
      });
    }, Math.max(0, delay || 0));
  };
  /* one public channel for the session, guests included */
  P.subscribe = function () {
    var sb = S2.ensureSb(); if (!sb || P.ch) return;
    P.ch = sb.channel("league-live").on("postgres_changes", { event: "UPDATE", schema: "public", table: "live_pulse" }, function (p) { P.apply(p && p["new"]); })
      .subscribe(function (status) {
        if (status !== "SUBSCRIBED") return;
        P.catchUp(P.joined ? 2000 + Math.floor(Math.random() * 28000) : Math.floor(Math.random() * 1000));
        P.joined = true;
      });
  };

  /* ---- the one door for automatic repaints: a hidden tab, or a page someone is using, OWES the repaint and gets it the
     moment they are done (the standing rule: an update never resets the page under the reader) ---- */
  var owedRepaint = false, owedSince = 0, owedTimer = 0, repaintToast = null;
  /* anything typed or changed on the page that differs from how it was drawn (CG._pageDirty, with its select trap: a
     single select with no selected attribute shows its first enabled option, and that is clean) */
  S2.pageDirty = function () {
    var els = S2.$$("#page input, #page textarea, #page select");
    for (var i = 0; i < els.length; i++) {
      var e = els[i], t = (e.type || "").toLowerCase();
      if (t === "hidden" || t === "button" || t === "submit" || t === "reset" || t === "file") continue;
      if (t === "checkbox" || t === "radio") { if (e.checked !== e.defaultChecked) return true; continue; }
      if (e.tagName === "SELECT") {
        if (e.multiple) { for (var j = 0; j < e.options.length; j++) if (e.options[j].selected !== e.options[j].defaultSelected) return true; continue; }
        var def = -1, k;
        for (k = 0; k < e.options.length; k++) if (e.options[k].defaultSelected) { def = k; break; }
        if (def < 0) for (k = 0; k < e.options.length; k++) if (!e.options[k].disabled) { def = k; break; }
        if (e.options.length && e.selectedIndex !== (def < 0 ? 0 : def)) return true;
        continue;
      }
      if (e.value !== e.defaultValue) return true;
    }
    return false;
  };
  /* pages hold a reload or a repaint with work kept only in memory (a trade being built, a board waiting to save):
     S2.holds.push(fn), fn returns true while it holds */
  S2.holds = S2.holds || [];
  function held() { return S2.holds.some(function (f) { try { return !!f(); } catch (e) { console.error("live.js: a hold check failed", e); return true; } }); }
  S2.busy = function () {
    var a = document.activeElement, tn = a && a.tagName;
    if (tn === "INPUT" || tn === "TEXTAREA" || tn === "SELECT" || (a && a.isContentEditable)) return true;
    if (S2.layer.top()) return true;                                  /* a sheet or the palette is open */
    if (document.documentElement.classList.contains("menu-open")) return true;
    return S2.pageDirty() || held();
  };
  S2.quietRepaint = function () {
    if (document.visibilityState === "hidden") { owedRepaint = true; return; }
    if (S2.busy()) { owedRepaint = true; armRepaint(); return; }
    owedRepaint = false; owedSince = 0;
    if (repaintToast) { repaintToast.close(); repaintToast = null; }
    S2.route(true);
  };
  function armRepaint() {
    if (owedTimer) return;
    owedSince = owedSince || Date.now();
    owedTimer = setInterval(function () {
      if (!owedRepaint) { clearInterval(owedTimer); owedTimer = 0; owedSince = 0; return; }
      if (document.visibilityState === "hidden") return;
      if (S2.busy()) {
        /* a minute later, offer it: a field changed and saved in place can look unsaved for good */
        if (Date.now() - owedSince > 60000 && !repaintToast) repaintToast = S2.toast("New updates", "", { sticky: true, group: "repaint",
          action: { label: "Show them", run: function () { repaintToast = null; owedRepaint = false; owedSince = 0; S2.route(true); } } });
        return;
      }
      clearInterval(owedTimer); owedTimer = 0;
      S2.quietRepaint();
    }, 1500);
  }

  /* ================================================================ new versions ================================================================ */
  /* The site build stamps a content id into the page (meta cg-build) and /version.json; the database reads version.json
     every 10 minutes and copies the id into live_pulse.site_build, so no page ever polls Netlify. A page on an older build
     takes the new one at the next click, when it is looked at again after half an hour away, or after 15 idle minutes
     (plus up to 10 more, so idle tabs never reload in the same minute), and never while it is hidden, while something is
     open or half typed, while a page holds unsaved work, or during a live or paused draft */
  var U = S2.updates = { ready: null, seen: undefined, toast: null };
  U.build = function () { var m = document.querySelector('meta[name="cg-build"]'), b = m && m.getAttribute("content"); return /^[0-9a-f]{12}$/.test(b || "") ? b : null; };
  U.liveHost = function () { return /(^|\.)chelgamingleague\.com$/.test(location.hostname || ""); };
  function state() { try { return JSON.parse(sessionStorage.getItem("s2_update") || "null"); } catch (e) { return null; } }
  U.check = function (site) {
    var mine = U.build();
    if (!site || !/^[0-9a-f]{12}$/.test(site) || !mine) return;
    /* the id the league had when this page loaded is only a baseline: the database reads the live site every 10 minutes,
       so for a while after a deploy it still names the OLD build to a page already running the new one. Only a CHANGE
       seen after loading means a new version was published */
    if (U.seen === undefined) { U.seen = site; return; }
    if (site === U.seen) return;
    U.seen = site;
    if (site === mine) { U.ready = null; if (U.toast) { U.toast.close(); U.toast = null; } return; }
    if (!U.liveHost()) return;                                        /* a local or preview copy never reloads itself */
    var st = state();
    if (st && st.target === site && st.tries >= 2 && Date.now() - st.at < 600000) return;   /* the edge has not caught up */
    if (U.ready === site) return;
    U.ready = site;
    clearTimeout(U.offerT);
    U.offerT = setTimeout(function () {
      if (U.ready && !U.toast) U.toast = S2.toast("The site was updated", "", { sticky: true, group: "update", action: { label: "Refresh", run: function () { U.toast = null; U.apply("offer"); } } });
    }, 30000);
  };
  U.navBusy = function () { return !!S2._oauthPending || draftLive() || held() || !!S2.layer.top(); };
  U.apply = function (why) {
    if (!U.ready) return false;
    if (why !== "offer" && (U.navBusy() || (why !== "nav" && S2.busy()))) return false;
    var st = state(), target = U.ready, tries = st && st.target === target ? (st.tries || 0) + 1 : 1;
    try {
      sessionStorage.setItem("s2_update", JSON.stringify({ target: target, tries: tries, at: Date.now() }));
      sessionStorage.setItem("s2_scroll", JSON.stringify({ h: location.hash, y: window.pageYOffset, at: Date.now() }));
    } catch (e) { /* storage blocked: the loop breaker cannot count, so this try is the only one this minute */ }
    location.reload();
    return true;
  };
  var lastInput = Date.now(), hiddenAt = 0;
  function arm() {
    /* after a version reload: the try landed (or counts), and the reader is put back where they were */
    var st = state(), mine = U.build();
    if (st && st.target === mine) { try { sessionStorage.removeItem("s2_update"); } catch (e) { console.warn(e); } }
    try {
      var sc = JSON.parse(sessionStorage.getItem("s2_scroll") || "null"); sessionStorage.removeItem("s2_scroll");
      if (sc && sc.h === location.hash && Date.now() - sc.at < 60000) setTimeout(function () { window.scrollTo(0, sc.y || 0); }, 60);
    } catch (e) { console.warn(e); }
    ["pointerdown", "keydown", "wheel", "touchstart"].forEach(function (ev) { window.addEventListener(ev, function () { lastInput = Date.now(); }, { passive: true, capture: true }); });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
      var away = hiddenAt ? Date.now() - hiddenAt : 0; hiddenAt = 0;
      if (U.ready && away >= 30 * 60000 && U.apply("return")) return;
      P.flush();
      if (owedRepaint) S2.quietRepaint();
      if (Date.now() - P.caughtAt > 30000) P.catchUp(300 + Math.floor(Math.random() * 1700));
    });
    window.addEventListener("online", function () { P.catchUp(2000 + Math.floor(Math.random() * 18000)); });
    window.addEventListener("hashchange", function () {
      if (U.ready && U.apply("nav")) return;
      setTimeout(P.flush, 200 + Math.floor(Math.random() * 1300));   /* what a quiet page owed */
    });
    var idleAfter = 15 * 60000 + Math.floor(Math.random() * 10 * 60000);
    setInterval(function () { if (U.ready && document.visibilityState !== "hidden" && Date.now() - lastInput >= idleAfter) U.apply("idle"); }, 60000);
  }

  /* ================================================================ start ================================================================ */
  if (!S2.LIVE) return;
  /* back from Discord with a session: where to land once supabase-js has read and cleared the fragment (S2.route) */
  var frag = S2.authFragment(location.hash);
  if (frag) {
    var ret = takeReturn();
    if (frag.pending) {
      S2._authReturn = ret || "#/today";
      S2._oauthPending = true;
      /* an abandoned round trip falls back to the page after 15 seconds instead of "Completing sign-in" for good */
      setTimeout(function () {
        if (!S2._oauthPending || A.profile) return;
        S2._oauthPending = false;
        if (S2.authFragment(location.hash) || !/^#\/./.test(location.hash)) { history.replaceState(history.state, "", S2._authReturn || "#/you"); S2._authReturn = null; }
        S2.route();
      }, 15000);
    }
  }
  if (!S2.ensureSb()) {
    /* the sign-in library did not arrive: say so on the page, and come back by itself when the CDN fallback lands */
    console.error("live.js: supabase-js is not on the page, so sign-in, saving and live updates are off");
    document.addEventListener("s2:boot", function () { S2.toast("The league connection did not load. Reload the page to sign in and save.", "err"); });
    return;
  }
  /* the first paint guesses from the stored sign-in (supabase-js keeps it under sb-<project>-auth-token), so a member's
     header does not flash as a guest's before the session lands. Only once the client exists (i3f): a guess is settled by
     the session it brings, and with no client there is none to wait for */
  try { if (localStorage.getItem("sb-" + S2.SB_URL.split("//")[1].split(".")[0] + "-auth-token")) S2.applyRole("player"); } catch (e) { /* storage blocked: a guest's first paint */ }
  /* the client exists from here (it reads a sign-in fragment as early as it can); the session, the pulse and the watchers
     start once S2.boot has drawn the first page, because a stored session can resolve before the page scripts have even
     loaded, and a repaint then has no page to draw */
  document.addEventListener("s2:boot", function () {
    painted = viewerKey();   /* what S2.boot drew */
    /* the pulse that came in the same s2_league body as the league data is the exact baseline (nothing between the read
       and the channel join is missed) */
    if (S2.data && S2.data.body && S2.data.body.pulse) P.baseline(S2.data.body.pulse);
    arm();
    P.subscribe();
    S2.initAuth().catch(function (e) { console.error("live.js: sign-in could not start", e); S2.toast("Sign-in could not start. Reload the page.", "err"); repaint(); });
  }, { once: true });
})();
