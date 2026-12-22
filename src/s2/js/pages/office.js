/* The league office's public pages the concept had left out, brought back (commissioner, 2026-11-23, on the cutover list's
   live features: "go ahead on all of these"): #/news and #/news/<id> (the live site's News and Article, 401 stories),
   #/terms and #/privacy (the live Terms & Privacy page, split in two), and #/pickup-import (the page the LFG bot links
   after every pickup game). Each is a website page in the kit's grammar: a statement hero, sections with headlines that
   say something, a reading measure, breadcrumbs on deep pages. Namespace .of- (css/office.css).
   Data (v5.00 swap, e7, 2026-11-24; the real path only since i3b, 2026-11-25): News is the league's own news table,
   s2_league's lazy news section read once per visit through S2.load.read: the season on screen's stories and those filed
   for no season, so the night recaps are the recap job's own posts (post_night_recap), never a second copy counted here.
   It reads again when the pulse names the news kind. A staffer's story (the Newsroom's Write a story, g1: news.insert,
   whose policies still key on the retired Media department until the staffing flip) comes back here by that same news
   kind; S2.reread cannot reach the lazy news section, so a write naming sections ["news"] re-reads nothing. The pickup
   import is the real importer (js/pages/pickups.js, g5: the bot server's EA club search and /api/pickup-import through
   S2.ea.post), with a link to the pickup games on file. Terms and Privacy are the live page's text. Gone with the demo:
   the session's sample stories, the fixture's recaps and rankings written here, and the sample search. */
(function () {
  "use strict";
  var S2 = window.S2, M = S2.M, esc = S2.esc;
  function fail(where) { return '<section class="hero reveal"><h1 class="d-1">' + esc(where) + " could not be drawn.</h1><p class=\"lede-l\">The league data did not load. Reload the page.</p></section>"; }
  function hero(k, title, lede) {
    return '<header class="hero of-hero reveal"><span class="kicker">' + esc(k) + '</span><h1 class="d-hero">' + esc(title) + "</h1>" + (lede ? '<p class="lede-l">' + lede + "</p>" : "") + "</header>";
  }

  /* =================================== NEWS =================================== */
  /* the news rows, read on the first visit and again after the pulse says the news changed; a failed read is said
     with a way to try again, never shown as no news */
  var NEWS = { rows: null, err: null, wait: null, stale: false };
  function readNews() {
    if ((NEWS.rows && !NEWS.stale) || NEWS.wait) return NEWS.wait || Promise.resolve();
    NEWS.err = null;
    NEWS.wait = Promise.resolve().then(function () {
      if (!(S2.load && S2.load.read)) throw new Error("the league read (js/load.js S2.load.read) is not on the page");
      return S2.load.read(M.view.season, ["news"]);
    }).then(function (b) {
      if (!b || !Array.isArray(b.news)) throw new Error("s2_league returned no news section");
      NEWS.rows = b.news; NEWS.stale = false;
    }).catch(function (e) { console.error(NEWS.rows ? "News: the stories could not be read again; the list on screen is the earlier read:" : "News:", e); NEWS.err = e; })
      .then(function () { NEWS.wait = null; });
    return NEWS.wait;
  }
  /* the pulse's news kind (a story published, edited or taken down; live.js S2.LIVE_DOMAINS). s2_league's news section is
     lazy, so S2.reread holds none of it and the rows here would stay as first read for the whole visit (v5.00 swap, e7,
     2026-11-24). They are marked stale: the quiet repaint live.js runs right after this event draws News with the rows on
     hand, and after() reads the stories again and repaints in place, so the list never blanks to "Loading" */
  if (S2.live) S2.live.on("news", function () { NEWS.stale = true; });
  function liveStories() {
    return NEWS.rows.map(function (n) { var body = String(n.body || ""), cat = n.category || "League news";
      return { id: "n-" + n.id, kind: cat, kicker: cat, title: n.title || "Untitled story", at: n.published_at, date: M.etLong(n.published_at) || "", line: body.split(/\n\s*\n/)[0], body: body }; });
  }
  function stories() { return liveStories(); }
  /* a story's address is "n-" + its news id; an address without the prefix (#/news/<id>) is the same story (health links 2,
     2026-11-25: the classic site's #/article/<id> landed on #/news/<id>, which matched no story) */
  function storyKey(id) { id = String(id == null ? "" : id); return /^n-/.test(id) ? id : "n-" + id; }
  function storyById(id) { var k = storyKey(id); return stories().filter(function (s) { return s.id === k; })[0] || null; }
  /* a story of another season: the league read holds the season on screen's stories only, and every classic story link
     is a Season 1 story, so a link opened on Season 2 said "Story not found". The page asks which season holds the story
     (news is publicly readable; S2.seasonOf, the Game Center's lookup) and opens it there (?season=<n>, a fresh league
     read); only an id no season holds is not found, and a failed lookup is said with Try again. One lookup per id per
     visit, as the Game Center's findGame */
  var SFIND = {};
  function findStory(r, paint) {
    var raw = storyKey(r.arg).slice(2);
    if (SFIND[raw] || !S2.isUuid(raw)) return;
    SFIND[raw] = { state: "looking" };
    var done = function () { var at = S2.parse(); if (at.name === "news" && at.arg === r.arg) paint(); };   /* the reader may have moved on */
    Promise.resolve().then(function () {
      if (!S2.seasonOf) throw new Error("the season lookup (js/pages/today.js S2.seasonOf) is not on the page");
      return S2.seasonOf("news", raw);
    }).then(function (n) {
      if (n == null || n === M.view.season) { SFIND[raw] = { state: "none" }; done(); return; }
      location.replace(S2.seasonHref(n, "#/news/n-" + raw));
    }).catch(function (e) { console.error("News: the season of story " + raw + " could not be looked up:", e); SFIND[raw] = { state: "err", err: e }; done(); });
  }
  function storyMissing(id) {
    var raw = storyKey(id).slice(2), f = SFIND[raw] || { state: S2.isUuid(raw) ? "looking" : "none" };
    if (f.state === "looking") return '<section class="hero reveal" role="status"><span class="kicker">News</span><h1 class="d-1">Opening the story</h1><p class="lede-l">Finding the season this story belongs to.</p></section>';
    if (f.state === "err") return '<section class="hero reveal"><span class="kicker">News</span><h1 class="d-1">The story could not be opened</h1><p class="lede-l">' + readFailed(f.err, "the story could not be found") + "</p>" +
      /* the Game Center's row of website buttons (today.css .td-btns), as its own missing-game state draws it */
      '<div class="td-btns"><button type="button" class="btn site" data-news="find">Try again</button><a class="btn site outline" href="#/news">All news</a></div></section>';
    return '<section class="hero reveal"><span class="kicker">News</span><h1 class="d-1">Story not found</h1><p class="lede-l">That address does not match a story. It may have been taken down.</p><p><a class="btn site" href="#/news">All news</a></p></section>';
  }
  function newsList() {
    var all = stories(); if (!all.length) return S2.empty("none", "No stories yet", "Night recaps appear here after each game night's last final, and the staff's stories when they publish them.");
    var lead = all[0], rest = all.slice(1);
    var item = function (s) { return '<li><a class="of-n-row" href="#/news/' + esc(s.id) + '"><span class="kicker">' + esc(s.kicker) + '</span><span class="d-3 of-n-t">' + esc(s.title) + '</span><span class="t-sub of-n-l">' + esc(s.line) + '</span><span class="t-foot">' + esc(s.date) + "</span></a></li>"; };
    return '<section class="of-lead reveal" aria-labelledby="ofLeadH"><a class="of-lead-a" href="#/news/' + esc(lead.id) + '"><span class="kicker">' + esc(lead.kicker) + "</span>" +
        '<h2 class="d-1 of-lead-t" id="ofLeadH">' + esc(lead.title) + '</h2><p class="lede-l">' + esc(lead.line) + '</p><span class="t-foot">' + esc(lead.date) + '</span><span class="arrow"><span>Read it</span>' + S2.ic("chev") + "</span></a></section>" +
      /* QA worst 15 (2026-11-25): one story is the lead alone, never a "0 more stories" heading over an empty list */
      (rest.length ? '<section class="of-sec reveal" aria-labelledby="ofMoreH">' + S2.secHead({ kicker: "More from the season", id: "ofMoreH", h: rest.length + " more " + (rest.length === 1 ? "story" : "stories"), p: "Newest first. A recap posts after the last final of each game night." }) +
      '<ol class="of-n-list">' + rest.map(item).join("") + "</ol></section>" : "");
  }
  function article(s) {
    var body = s.body.split(/\n\s*\n/).map(function (p) { return '<p class="of-p">' + esc(p).replace(/\n/g, "<br>") + "</p>"; }).join("");
    return S2.crumbs([["#/news", "News"], ["", s.title]]) +
      '<article class="of-art reveal"><header class="of-art-h"><span class="kicker">' + esc(s.kicker) + '</span><h1 class="d-1">' + esc(s.title) + '</h1><p class="t-foot">' + esc(s.date) + "</p></header>" +
      '<div class="of-art-b">' + body + "</div></article>" +
      '<p class="of-back"><a class="arrow" href="#/news"><span>All news</span>' + S2.ic("chev") + "</a></p>";
  }
  function newsPage(r) {
    if (r.arg) {
      var s = storyById(r.arg);
      return s ? article(s) : storyMissing(r.arg);
    }
    return hero("News", "League news", "Every game night gets a recap the moment its last final is in, and the staff write the rest.") + newsList() +
      S2.about(["These are the league's own stories for " + esc(M.view.name) + ", newest first, with any filed for no season. Each also posts to the Discord news channel."]);
  }
  /* QA visual 16 and nits 23 (2026-11-25): ONE body for #ofNews, drawn by the render, the in-place repaint and Try again
     alike. Before the first read lands (loading, or failed) the list page keeps its hero, so a failure never leaves the
     page without its heading; the reason stays on screen (fail loud). When a re-read fails while the earlier stories are
     on screen, a status line says they may be out of date, with its own Try again, instead of the console alone */
  var RETRY = '<button type="button" class="btn site outline" data-news="retry">Try again</button>';
  /* QA round 2 (2026-11-25, QA function 22): a failed read is said in plain words first, and the league's own words are
     kept after them, marked as its own (a member can repeat them to staff; the console has the whole error). It printed
     the raw message as the sentence ("The league's data service did not answer. canceling statement due to ...").
     QA round 2 review: "reported a problem", since its words follow (it said "did not answer" and then quoted it) */
  function readFailed(e, what) {
    return "The league's data service reported a problem, so " + (what || "the stories could not be shown") + ". Try again in a moment." +
      (e && e.message ? '<span class="of-why">The league said: “' + esc(e.message) + "”</span>" : "");
  }
  function newsBody(r) {
    if (!NEWS.rows) return (r.arg ? "" : hero("News", "League news", "")) + (NEWS.err
      ? S2.empty("err", "The news did not load", readFailed(NEWS.err), { t: "Try again", data: { news: "retry" } })
      : S2.empty("none", "Loading the news", ""));
    var note = NEWS.wait ? "Reading the news again." : NEWS.err ? "The news could not be refreshed. These stories are from the earlier read." : "";
    return (note ? '<p class="of-stale" role="status">' + S2.ic("alert") + "<span>" + note + "</span>" + (NEWS.wait ? "" : RETRY) + "</p>" : "") + newsPage(r);
  }
  S2.page("news", {
    /* a story is its own page in the News section ("<story> · News · CGHL", S2.setTitle's order) */
    title: function (r) { var s = r.arg && M && NEWS.rows && storyById(r.arg); return s ? s.title + " · News" : "News"; },
    render: function (r) {
      if (!M) return fail("News");
      return '<div id="ofNews">' + newsBody(r) + "</div>";
    },
    /* the first visit (or the first draw after the pulse marked the news stale) reads the news, then repaints this page's
       own host in place (the router is never re-run) */
    after: function (root, r) {
      if (!M) return;
      var bind = function () {
        var again = S2.$('[data-news="retry"]', root);
        if (again) again.addEventListener("click", function () {
          NEWS.err = null; var read = readNews(), h = S2.$("#ofNews", root);
          if (h) { S2.keepFocus(function () { h.innerHTML = newsBody(r); }); S2.reveal(root); }   /* v5.65: Try again goes; never BODY */
          read.then(paint);
        });
        var find = S2.$('[data-news="find"]', root);
        if (find) find.addEventListener("click", function () { delete SFIND[storyKey(r.arg).slice(2)]; paint(); });
      };
      var paint = function () {
        var host = S2.$("#ofNews", root); if (!host || S2.parse().name !== "news") return;   /* the reader has moved on */
        S2.keepFocus(function () { host.outerHTML = '<div id="ofNews">' + newsBody(r) + "</div>"; });   /* v5.65: the read lands under the reader */
        /* the router titled the page before the read landed ("News"), so a story's own title is set here, as desk.js does
           for its in-place repaints (review 2026-11-24: an article read live kept the tab title "News"), through core's one
           S2.setTitle (QA round 2: this wrote document.title and the bar by hand, a third copy of the suffix) */
        S2.setTitle(S2.pages.news.title(r));
        S2.reveal(root);
        bind(); look();
      };
      /* a story the season on screen does not hold: ask which season does (findStory), then repaint in place */
      var look = function () { if (r.arg && NEWS.rows && !storyById(r.arg)) findStory(r, paint); };
      if (NEWS.err) { bind(); if (!NEWS.rows) return; }   /* the render drew the failure; its Try again reads again */
      if (NEWS.rows && !NEWS.stale) { look(); return; }
      readNews().then(paint);
    }
  });

  /* =================================== TERMS AND PRIVACY =================================== */
  /* the live page (src/live/part_live.js CG.ROUTES.legal, last updated July 16, 2026), word for word but for its two em
     dashes (house style), split into the two pages a footer links to.
     v5.32 (commissioner, 2026-12-10: "Can we build into our standard privacy policy so we do not have to have people
     manually click an agree button?"): both pages gain "From your visits", the data's country and the right to see it,
     and the sign-up form's line beside its button accepts the rulebook and the Privacy page (js/flows.js, def.fine).
     Commissioner, 2026-12-11: the Privacy page is the only page that says what the league records from visits */
  /* v6.06: each page carries its own "Last updated" date beside its text (upd), so an edit and its date sit together.
     Move a page's date whenever its substance changes. One date was printed under both pages, and it stayed December 11
     while Privacy changed three times (v5.36 what a deletion keeps, v5.37 the console name on ChelHead, v5.70 the Twitch
     channel on December 17) */
  var LEGAL = {
    terms: { k: "League office", t: "Terms of play", upd: "December 11, 2026", lede: "What you agree to by playing in the league.", secs: [
      ["Terms of play", ["Chel Gaming Hockey League is a free, community-run competitive EA Sports NHL league. Registering commits you to the rulebook, availability, conduct and game-night procedures included. League staff and the commissioners may suspend or remove accounts that break it (Chapter 7).",
        "League decisions (rulings, forfeits, suspensions, roster moves) follow the <a href=\"#/rulebook\">rulebook</a> and are made by league staff and commissioners. The complaint and appeal process is in Chapter 7.",
        "The league is not affiliated with EA Sports, the NHL, Discord, or Twitch. Club names and marks belong to their owners."]]] },
    privacy: { k: "League office", t: "Privacy", upd: "December 17, 2026", lede: "Exactly what the league stores about you, where it lives, and how to have it deleted.", secs: [
      ["What we store", ["<b>From Discord, when you sign in:</b> your Discord id, username, display name, and avatar. Discord also passes your email to our sign-in provider, but the league never uses or displays it. If you are not in the league Discord yet, you get a notice on the site with the invite.",
        "<b>From you:</b> your EA ID, platform and console name, your Twitch channel if you add one, season registrations, weekly availability, applications, and anything you write on the site (messages, complaints, trade notes).",   /* v5.70: the Twitch channel (You page) */
        "<b>From play:</b> scores and full box-score statistics import automatically from the EA NHL match record after every league game. These form the league's permanent competitive record.",
        "<b>From your visits:</b> to enforce the one-account rule (Rule 1.1), the league records each network you use the site from while signed in, including the one you sign up from. Our sign-in provider records the network address of each sign-in, as sign-in services do, and the league's nightly encrypted backups keep a copy of those records for 30 days. For the one-account check, the league keeps only a coded value made from that address with a secret key, never the address itself. If a member signing up for their first season shares a network with another member, league staff may see the two names, never an address. When either of the two is on league staff or is a commissioner, only the commissioners who are not one of the two see them. A shared network is a lead for staff to check, not proof. Each coded value is deleted one year after the last visit it records. Reports already made are kept with the league's records.",
        "Availability is visible only to your club's management and league staff. Complaint evidence is private to the league office.",
        /* v5.37 (commissioner, 2026-12-12: "Yes, build it"): the draft pool exception to Rule 1.1 */
        "Your console name is visible only to your club's management and league staff, with one exception: while you are in a season's draft pool, the management of every club in that season can see it through the draft room's link to your EASHL statistics on ChelHead, an independent statistics site. Following that link sends your console name to ChelHead."]],
      ["Where it lives", ["The site runs on Netlify, data lives in Supabase (Postgres) in the United States, game-night automation posts to the league's Discord server, and stream status is checked against Twitch. Each processor sees only what it needs to run its part.",
        "Backups of the league database are taken nightly and kept encrypted for 30 days."]],
      ["Deleting your data", ["Message any commissioner from <a href=\"#/you?tab=inbox\">your inbox</a> (or on Discord) to see what the league keeps about you or to delete your account. Deletion removes your profile, registrations, availability, applications, messages, and coded network values. The messages removed are the direct messages you sent. Your cases, and what you wrote in other members' cases and applications, stay with those records. Your name, Discord, EA ID and console are erased from your record, and your name, as it was recorded, is taken out of the league's box scores and, unless another member goes by the same name, the news, notices and transactions on the website. What other members wrote, and what was already posted in the league Discord, stay as they are. The permanent game record (box scores, results, seasons, awards and discipline) stays under the name Former member, the same way any league's record book works. A commissioner can restore a deleted account for 30 days. After that the league keeps the record of the deletion (who made it, when and why) and the league office's internal logs, which only league staff can read and which keep the names and account details they recorded at the time. Every other copy is gone within about two months (the 30 days to restore, then the 30 days the nightly backups are kept). If you were expelled, the league keeps privately only what it needs to enforce the expulsion (Rule 1.1).",
        "Questions about any of this go to the league office: reach the commissioners in the league Discord."]]] }
  };
  function legal(key) {
    var L = LEGAL[key], other = key === "terms" ? ["#/privacy", "Privacy"] : ["#/terms", "Terms of play"];
    return hero(L.k, L.t, esc(L.lede)) + '<div class="of-legal reveal">' + L.secs.map(function (s, i) {
        return '<section class="of-l-sec" aria-labelledby="ofL' + i + '"><h2 class="d-3" id="ofL' + i + '">' + esc(s[0]) + "</h2>" + s[1].map(function (p) { return '<p class="of-p">' + p + "</p>"; }).join("") + "</section>";
      }).join("") +
      '<p class="t-foot of-upd">Last updated ' + esc(L.upd) + ". Applies to chelgamingleague.com and the league Discord.</p>" +
      '<p class="of-back"><a class="arrow" href="' + other[0] + '"><span>' + other[1] + "</span>" + S2.ic("chev") + "</a></p></div>";
  }
  S2.page("terms", { title: "Terms of play", render: function () { return legal("terms"); } });
  S2.page("privacy", { title: "Privacy", render: function () { return legal("privacy"); } });

  /* =================================== PICKUP IMPORT =================================== */
  /* the live page (CG.ROUTES["pickup-import"], the page the LFG bot links after every pickup game): search an EASHL club,
     pick the game (or several sittings of one that lagged out) from EA's recent matches, and its box score attaches to
     each player's profile as pickup stats, kept apart from league play: never eligibility, standings or rating. The
     importer is g5's port (S2.pickups.importHtml and bindImport, js/pages/pickups.js), the one the statistics staff use
     on #/pickups; a confirmed import lists the game among the pickup games on file */
  S2.page("pickup-import", {
    title: "Import a drop-in game",
    render: function () {
      var member = S2.has("member");
      return hero("Drop-in stats", "Import a drop-in game", "Played a drop-in game between two EASHL clubs? Find your club, pick the game from EA's recent matches, and its box score goes onto each player's profile as drop-in stats.") +
        '<section class="of-sec of-pu reveal" aria-labelledby="ofPuH">' + S2.secHead({ kicker: "Kept apart from league play", id: "ofPuH", h: "Drop-in lines never touch the league record",
          p: "They show on profiles under Drop-in and never count toward eligibility, standings, ratings or awards." }) +
        (member ? '<div id="ofPu">' + S2.pickups.importHtml() + "</div>"
          : S2.empty("lock", "Join to import a game", "Importing is tied to your account, so it opens once you join with Discord.", '<a class="btn site discord" href="#/you">Join with Discord</a>')) +
        '<p class="of-back"><a class="arrow" href="' + esc(S2.pickups.href()) + '"><span>Drop-in games on file</span>' + S2.ic("chev") + "</a></p></section>" +
        S2.about(["EA keeps only each club's last few private matches, so import soon after playing. A game that lagged out comes back as several short sittings: tick them together and they import as one game."]);
    },
    after: function (root) { var host = S2.$("#ofPu", root); if (host) S2.pickups.bindImport(host); }
  });
  /* v4.78: the same page at its drop-in address, which the Discord bot now posts (one name, drop-in, commissioner
     2026-12-01); #/pickup-import keeps answering for the links already posted in lobby rooms */
  S2.page("drop-in-import", S2.pages["pickup-import"]);
})();
