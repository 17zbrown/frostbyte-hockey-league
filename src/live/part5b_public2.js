/* ================================================================
   PUBLIC PAGES II — awards, rankings, news, rulebook, matchup, misc
   ================================================================ */

/* ---------- AWARDS ---------- */
CG.ROUTES.awards = function(param, qs){
  var lg = CG.lg, C = CG.CONTENT;
  var tab = qs.tab||"stars";
  /* v4.31: no month here; Season 1's final moved to November and Season 2's falls in February */
  var head = CG.pageHead("Hardware","Awards & honors","Three Stars every game night, Players of the Week every Monday, season hardware after the final.");
  if (CG.isPreseason && CG.isPreseason()){
    return head + '<div class="shell" style="padding-bottom:48px"><div class="card"><div class="empty" style="padding:70px 20px">'+
      '<div class="e-art">'+CG.ic("trophy",22)+'</div><b>Awards begin when the season does</b>'+
      '<p>Three Stars are named after every game night, Players of the Week every Monday, and season hardware in the finale. The first honors go out in Week 1.</p>'+
      '<a class="btn btn-chrome" style="margin-top:18px" href="#/schedule">Opening schedule</a></div></div></div>';
  }
  var tabs = '<div class="shell"><div class="tabs" role="tablist">'+
    [["stars","Three Stars"],["board","Stars board"],["potw","Players of the Week"],["season","Season awards"]].map(function(x){
      return '<button role="tab" aria-selected="'+(tab===x[0])+'" class="'+(tab===x[0]?"on":"")+'" data-tab="'+x[0]+'">'+x[1]+'</button>'; }).join("")+'</div></div>';
  var body = '<div class="shell" style="padding-top:22px;padding-bottom:40px">';
  if (tab==="stars"){
    /* v4.13: a star wears the crest of the club he played that game for (st.team), and a star who has since left the
       league still shows (CG.statPlayerById) */
    var nights = lg.lastNight.filter(function(r){ return (r.stars||[]).every(function(st){ return CG.statPlayerById(lg, st.pid); }); });
    body += nights.length ? nights.map(function(r){
      return '<div class="card" style="margin-bottom:18px"><div class="card-h">'+
        '<h3>'+esc(CG.TEAM[r.home].name)+' '+r.score[r.home]+'–'+r.score[r.away]+' '+esc(CG.TEAM[r.away].name)+(r.ot?" (OT)":"")+'</h3>'+
        '<a class="sec-link" href="#/matchup/'+r.id+'">Box score</a></div>'+
        '<div class="card-b"><div class="starsrow">'+r.stars.map(function(st,i){
          var p = CG.statPlayerById(lg, st.pid); var b = r.box[st.team][st.pid]||{};
          return '<div class="starcard" data-go="'+CG.playerRoute(p)+'" role="link" tabindex="0"><span class="st-k">'+["1st star","2nd star","3rd star"][i]+'</span>'+
            '<div style="display:flex;gap:10px;align-items:center;margin-top:6px">'+CG.crest(st.team,30)+
            '<div><b style="font-family:var(--f-disp)">'+esc(p.tag)+'</b>'+
            '<span class="caption" style="display:block">'+CG.boxStarText(b)+'</span></div></div></div>';
        }).join("")+'</div><p class="caption" style="margin-top:14px">Picked automatically from the night’s box scores.</p></div></div>';
    }).join("") : '<div class="card"><div class="empty" style="padding:60px 20px"><div class="e-art">'+CG.ic("trophy",22)+'</div><b>No Three Stars yet</b><p>Stars are named automatically after every completed game night.</p></div></div>';
  }
  if (tab==="board"){
    /* Three stars are picked after every game and then never seen again. This is the season
       ledger: 3 points for a first star, 2 for a second, 1 for a third — the same weighting
       broadcast leagues use, so the order reads the way people expect. */
    var tally = {};
    (lg.results||[]).forEach(function(r){
      (r.stars||[]).forEach(function(st, i){
        /* v4.13: every star counts, a player who has since left included, and the board names each club he earned them for */
        var pl = CG.statPlayerById(lg, st.pid); if (!pl) return;
        var t = tally[st.pid] || (tally[st.pid] = { p:pl, first:0, second:0, third:0, pts:0, clubs:[] });
        if (t.clubs.indexOf(st.team) < 0) t.clubs.push(st.team);
        if (i===0){ t.first++; t.pts += 3; } else if (i===1){ t.second++; t.pts += 2; } else { t.third++; t.pts += 1; }
      });
    });
    var board = Object.keys(tally).map(function(k){ return tally[k]; })
      .sort(function(a,b){ return b.pts-a.pts || b.first-a.first || a.p.tag.localeCompare(b.p.tag); });
    body += board.length
      ? '<div class="card"><div class="card-h"><h3>Stars board</h3><span class="chip">'+board.length+' named</span></div>'+
        '<div class="tblwrap"><table class="tbl keepcols"><caption>Three-star points, all season</caption><thead><tr>'+
        '<th>#</th><th class="tleft">Player</th><th class="tleft">Club</th><th>1st</th><th>2nd</th><th>3rd</th><th>Pts</th>'+
        '</tr></thead><tbody>'+board.map(function(t, i){
          return '<tr class="rowlink" data-go="'+CG.playerRoute(t.p)+'">'+
            '<td class="tnum">'+(i+1)+'</td>'+
            '<td class="tleft"><span class="playercell"><span class="nm">'+esc(t.p.tag)+'</span></span></td>'+
            '<td class="tleft" data-sort="'+esc(t.clubs.join(","))+'"><span class="teamcell">'+t.clubs.map(function(c){ return CG.crest(c,18); }).join("")+'<span class="mono" style="font-size:11px">'+esc(t.clubs.join(", "))+'</span></span></td>'+
            '<td class="tnum">'+t.first+'</td><td class="tnum">'+t.second+'</td><td class="tnum">'+t.third+'</td>'+
            '<td class="tnum"><b>'+t.pts+'</b></td></tr>';
        }).join("")+'</tbody></table></div>'+
        '<div class="card-b"><p class="caption">A first star is worth 3, a second 2, a third 1. Picked automatically from each night\u2019s box scores.</p></div></div>'
      : '<div class="card"><div class="empty" style="padding:60px 20px"><div class="e-art">'+CG.ic("trophy",22)+'</div><b>No stars named yet</b><p>The board fills in as game nights are played.</p></div></div>';
  }
  if (tab==="potw"){
    /* v3.87: a forward, a defenseman and a goaltender each week (Weeks 1 and 2: a skater and a goaltender) */
    var weeks = lg.potw.slice().reverse().filter(function(w){ return CG.potwPicks(lg, w).length; });
    var latestWeek = weeks.length ? weeks[0].week : null;
    body += weeks.length ? '<div class="stack">'+weeks.map(function(w){
      var picks = CG.potwPicks(lg, w);
      return '<div class="card"><div class="card-h"><h3>Week '+w.week+'</h3><span class="chip">'+(w.week===latestWeek?"Latest":"")+'</span></div>'+
        '<div class="grid '+(picks.length>2?"g3":"g2")+'" style="gap:0">'+
        picks.map(function(pk){
          return '<div class="card-b" style="display:flex;gap:14px;align-items:flex-start;border-top:1px solid var(--line-soft)">'+CG.crest(pk.team,38)+
            '<div style="min-width:0"><span class="chip chip-chrome">'+pk.role+' of the Week</span>'+
            '<b style="display:block;font-family:var(--f-disp);font-size:17px;margin-top:7px;cursor:pointer" data-go="'+CG.playerRoute(pk.p)+'">'+esc(pk.p.tag)+'</b>'+
            '<span class="caption">'+esc(CG.TEAM[pk.team].name)+'</span>'+
            '<p class="small" style="color:var(--steel);margin-top:8px">'+esc(pk.blurb)+'</p></div></div>';
        }).join("")+'</div></div>';
    }).join("")+'</div>'+
      '<p class="caption" style="margin-top:14px">A forward, a defenseman and a goaltender are named every Monday from the imported box scores. To be named, a player must play at least three games that week, all at that position.</p>'
    : '<div class="card"><div class="empty" style="padding:60px 20px"><div class="e-art">'+CG.ic("trophy",22)+'</div><b>No weekly honors yet</b><p>The first Players of the Week are computed automatically the Monday after Week 1, straight from the imported box scores.</p></div></div>';
  }
  if (tab==="season"){
    /* v4.08: ballots stay with rostered players, by registered position for the position awards (commissioner ruling,
       2026-10-15); MVP is anyone rostered, by the points he scored skating */
    var mvps = CG.skaterLeaders(lg,"p",1,{ current:true }).slice(0,3);
    /* finalized hardware first — champion + any staff-balloted awards already decided */
    var AWARD_LABELS = { mvp:"Most Valuable Player", best_goalie:"Best Goaltender", best_defenseman:"Best Defenseman", rookie_of_year:"Rookie of the Year",
      /* v3.60: the statistical titles, filed from the record at the end of the regular season */
      points_title:"Scoring Title", goals_title:"Goal-scoring Title", assists_title:"Playmaking Title", goaltending_title:"Goaltending Title" };
    var decided = (lg.seasonAwards||[]).filter(function(a){ return a.profile_id && CG.statPlayerById(lg, a.profile_id); });
    if (lg.champion || decided.length){
      body += '<div class="grid g3" style="margin-bottom:18px">'+
        (lg.champion && lg.champion.team_id && (lg._idToCode||{})[lg.champion.team_id]
          ? (function(){ var code = lg._idToCode[lg.champion.team_id];
              return '<div class="card raise" data-go="#/team/'+code+'" role="link" tabindex="0"><div class="card-b" style="display:flex;gap:14px;align-items:center">'+CG.crest(code,44)+
                '<div><span class="chip chip-chrome">League Champions</span><b style="display:block;font-family:var(--f-disp);font-size:17px;margin-top:7px">'+esc(CG.TEAM[code].name)+'</b>'+
                '<span class="caption">'+esc(lg.champion.stat_line||"")+'</span></div></div></div>'; })()
          : "")+
        decided.map(function(a){ var p = CG.statPlayerById(lg, a.profile_id);   /* v4.08: a title can go to a player no longer rostered */
          /* v4.13: the club the award is filed to (a statistical title: the club of the winner's last game), else his club */
          var ac = (a.team_id && (lg._idToCode||{})[a.team_id] && CG.TEAM[(lg._idToCode||{})[a.team_id]]) ? lg._idToCode[a.team_id] : p.team;
          return '<div class="card raise" data-go="'+CG.playerRoute(p)+'" role="link" tabindex="0"><div class="card-b" style="display:flex;gap:14px;align-items:center">'+CG.crest(ac,44)+
            '<div><span class="chip chip-chrome">'+esc(AWARD_LABELS[a.category]||a.category)+'</span><b style="display:block;font-family:var(--f-disp);font-size:17px;margin-top:7px">'+esc(p.tag)+'</b>'+
            '<span class="caption">'+esc(CG.TEAM[ac].name)+' · '+(a.decided_by==="record" ? esc(a.stat_line||"from the record") : "by vote")+'</span></div></div></div>';
        }).join("")+'</div>';
    }
    /* v3.60 (commissioner, 2026-09-28, Q37): "allow all players to put 1 vote in per award. Statistical
       awards should be awarded by you based on per game averages for the awards. A player must be playoff
       eligible to be eligible to receive the award." */
    var floor = CG.playoffMinGp ? CG.playoffMinGp() : 0;
    body += '<div class="note chr" style="margin-bottom:18px"><b style="font-family:var(--f-disp)">Voted awards are decided by the league\u2019s players.</b> '+
      'Every rostered player and every member of league staff casts one vote per award, for a player on another club, and can change it until the vote closes, when owner applications for the following season close and the winners are announced. '+
      'The statistical titles are not voted on: they go to the best per-game average in the official record. '+
      'Only a playoff-eligible player can win either kind'+(floor ? ' ('+floor+' regular-season games, prorated for a player placed after opening night)' : '')+' (Rules 9.2 and 9.3).</div>'+
      /* v4.54 (review): a completed season on screen is final and read-only, so it carries no ballot */
      (CG.viewingPast() ? "" : CG.awardBallotCard(lg))+
      '<div class="grid g3">'+
      [["Most Valuable Player", mvps, false],
       ["Best Goaltender", CG.goalieLeaders(lg, 3, { current:true }).filter(function(p){ return p.pos==="G"; }).slice(0,3), true],
       ["Rookie of the Year", lg.players.filter(function(p){return p.rookie && p.pos!=="G";}).sort(function(a,b){ return lg.pstats[b.id].p-lg.pstats[a.id].p; }).slice(0,3), false]
      ].map(function(pair){
        /* v4.08: the figure follows the award, not the player's registered position (a goalie on the MVP list shows points) */
        return '<div class="card"><div class="card-h"><h3>'+pair[0]+'</h3><span class="chip">Front-runners</span></div>'+
          pair[1].map(function(p,i){ var st = lg.pstats[p.id];
            return '<div class="leaderrow'+(i===0?" top":"")+'" data-go="'+CG.playerRoute(p)+'"><span class="rk num">'+(i+1)+'</span>'+CG.crest(p.team,28)+
              '<span style="min-width:0"><b style="font-size:14px">'+esc(p.tag)+'</b><small class="caption" style="display:block">'+esc(CG.TEAM[p.team].name)+'</small></span>'+
              '<span class="val"><b class="num">'+(pair[2]?(st.sv/Math.max(1,st.sa)).toFixed(3).replace(/^0/,""):st.p)+'</b><span>'+(pair[2]?"SV%":"PTS")+'</span></span></div>';
          }).join("")+'</div>';
      }).join("")+'</div>'+
      /* the four statistical titles, as they stand. v4.08: read from public.statistical_title_board, the same definition
         statistical_titles files the titles from, so the page cannot disagree with the filing (filled in AFTER.awards) */
      '<h3 class="h-sec" style="font-size:18px;margin:26px 0 10px">Statistical titles <span class="caption" style="font-size:12px">per game, from the record'+(floor?' · '+floor+' games at the position to qualify':'')+'</span></h3>'+
      '<div id="titleBoard">'+CG.titleBoardHtml(lg)+'</div>';
  }
  return head + tabs + body + '</div>';
};
/* v4.08: the statistical-title leaders, as public.statistical_title_board ranks them: the ONE definition of Rule 9.2,
   the same one public.statistical_titles files the titles from (eligibility, the floor at the position, every line,
   the tie order). The page never ranks the titles itself. Cached per season so a repaint never blanks the cards. */
CG.TITLE_CARDS = [["points_title","Scoring Title","PTS/GP",false],["goals_title","Goal-scoring Title","G/GP",false],
                  ["assists_title","Playmaking Title","A/GP",false],["goaltending_title","Goaltending Title","GA/GP",true]];
CG._titleBoard = CG._titleBoard || {};
CG.titleBoardHtml = function(lg){
  var sid = CG.SEASON && CG.SEASON.id, board = CG._titleBoard[sid];
  var floor = CG.playoffMinGp ? CG.playoffMinGp() : 0;
  return '<div class="grid g4" style="grid-template-columns:repeat(auto-fill,minmax(230px,1fr))">'+
    CG.TITLE_CARDS.map(function(t){
      var won = (lg.seasonAwards||[]).some(function(a){ return a.category === t[0]; });
      var rows = board ? board.filter(function(r){ return r.category === t[0]; }).sort(function(a,b){ return a.place - b.place; }) : [];
      return '<div class="card"><div class="card-h"><h3>'+t[1]+'</h3><span class="chip'+(won?" chip-win":"")+'">'+(won?"Decided":"Leaders")+'</span></div>'+
        (!board ? '<div class="card-b"><p class="caption">'+(CG.sb ? 'Reading the official record\u2026' : 'The leaders are read from the official record.')+'</p></div>'
        : rows.length ? rows.map(function(r, i){
            var p = CG.statPlayerById(lg, r.profile_id);
            var tag = p ? p.tag : (r.gamertag || "Player");
            return '<div class="leaderrow'+(i===0?" top":"")+'"'+(p ? ' data-go="'+CG.playerRoute(p)+'"' : '')+'><span class="rk num">'+r.place+'</span>'+(p ? CG.crest(p.team,28) : '')+
              '<span style="min-width:0"><b style="font-size:14px">'+esc(tag)+'</b><small class="caption" style="display:block">'+r.gp+' GP'+(t[3]?' in goal':' skating')+(p && p.former?' · no longer rostered':'')+'</small></span>'+
              '<span class="val"><b class="num">'+Number(r.per_game).toFixed(2)+'</b><span>'+t[2]+'</span></span></div>';
          }).join("")
        : '<div class="card-b"><p class="caption">Nobody has reached '+Math.max(1,floor)+' games at the position yet.</p></div>')+'</div>';
    }).join("")+'</div>';
};
CG.loadTitleBoard = function(){
  var sid = CG.SEASON && CG.SEASON.id;
  if (!sid || !CG.sb) return;
  CG.sb.rpc("statistical_title_board", { p_season: sid, p_top: 3 }).then(function(r){
    if (r.error){ console.warn("title board:", r.error.message); return; }
    var was = JSON.stringify(CG._titleBoard[sid] || null);
    CG._titleBoard[sid] = r.data || [];
    var el = document.getElementById("titleBoard");
    if (el && JSON.stringify(CG._titleBoard[sid]) !== was) el.innerHTML = CG.titleBoardHtml(CG.lg);
  }, function(){});
};
/* v3.60: the ballot, for every rostered player and league staff (the database decides who may vote,
   public.can_vote_awards; this only decides whether to show the card). One vote per award, for a player on
   another club; the player sees his own votes, not the tally. */
CG.AWARD_BALLOT = [["mvp","Most Valuable Player",null],["best_goalie","Best Goaltender","G"],["best_defenseman","Best Defenseman","D"],["rookie_of_year","Rookie of the Year",null]];
CG.awardBallotCard = function(lg){
  var uid = CG.auth && CG.auth.user && CG.auth.user.id;
  if (!uid || !CG.LIVE_MODE) return "";
  var me = CG.playerById(lg, uid);
  var role = CG.role ? CG.role() : "guest";
  if (!me && role !== "staff" && role !== "commish") return "";
  var mine = {};
  (CG.TEAMS||[]).forEach(function(t){ if (t.owner===uid || t.gm===uid || t.agm===uid) mine[t.code] = true; });
  if (me) mine[me.team] = true;
  var decided = {}; (lg.seasonAwards||[]).forEach(function(a){ decided[a.category] = true; });
  return '<div class="card" style="margin-bottom:18px"><div class="card-h"><h3>Your ballot</h3><span class="chip">one vote per award</span></div>'+
    CG.AWARD_BALLOT.map(function(cat){
      var pool = (lg.players||[]).filter(function(p){
        if (p.id === uid || mine[p.team]) return false;
        if (cat[2]==="G") return p.pos==="G";
        if (cat[2]==="D") return ["LD","RD","D"].indexOf(p.pos)>=0;
        if (cat[0]==="rookie_of_year") return p.rookie !== false;
        return true;
      }).sort(function(a,b){ return a.tag.localeCompare(b.tag); });
      return '<div class="card-b" style="border-top:1px solid var(--line-soft);display:flex;gap:12px;align-items:center;flex-wrap:wrap">'+
        '<b style="font-family:var(--f-disp);min-width:190px">'+cat[1]+'</b>'+
        (decided[cat[0]] ? '<span class="chip chip-win">Decided</span>'
          : '<select data-aw-cat="'+cat[0]+'" style="padding:6px;max-width:240px" aria-label="Your vote for '+cat[1]+'"><option value="">Pick a player</option>'+
              pool.map(function(p){ return '<option value="'+p.id+'">'+esc(p.tag)+' · '+esc(p.team)+'</option>'; }).join("")+'</select>'+
            '<button class="btn btn-ghost btn-sm" data-aw-save="'+cat[0]+'">Save vote</button>')+
        '</div>';
    }).join("")+
    '<div class="card-b" style="border-top:1px solid var(--line)"><span class="caption">You can change a vote until the vote closes, when owner applications for the following season close. You cannot vote for yourself or for a player on your own club (Rule 9.2).</span></div></div>';
};
CG.AFTER.awards = function(param){
  var sid = CG.SEASON && CG.SEASON.id, uid = CG.auth && CG.auth.user && CG.auth.user.id;
  if (document.getElementById("titleBoard")) CG.loadTitleBoard();
  if (sid && uid && CG.sb && document.querySelector("[data-aw-cat]")){
    CG.sb.from("award_ballots").select("category,profile_id").eq("season_id", sid).eq("voter_id", uid).then(function(r){
      ((r && r.data) || []).forEach(function(row){
        var sel = document.querySelector('[data-aw-cat="'+row.category+'"]'); if (sel) sel.value = row.profile_id;
      });
    });
  }
  $$("[data-aw-save]").forEach(function(b){ b.addEventListener("click", function(){
    var cat = this.getAttribute("data-aw-save"), btn = this;
    var sel = document.querySelector('[data-aw-cat="'+cat+'"]');
    if (!sel || !sel.value){ CG.toast("Pick a player first","err"); return; }
    btn.disabled = true;
    CG.sb.from("award_ballots").upsert({ season_id:sid, category:cat, voter_id:uid, profile_id:sel.value, updated_at:new Date().toISOString() },
      { onConflict:"season_id,category,voter_id" }).select("id").then(function(r){
        btn.disabled = false;
        if (r.error){ CG.toast("Couldn’t save: "+r.error.message,"err"); return; }
        if (!r.data || !r.data.length){ CG.toast("Couldn’t save: nothing was written. Sign out and back in, then retry.","err"); return; }
        CG.toast("Vote saved. You can change it until the vote closes","ok");
      });
  }); });
  $$("[data-tab]").forEach(function(b){ b.addEventListener("click", function(){ location.hash="#/awards?tab="+this.getAttribute("data-tab"); }); });
};

/* ---------- POWER RANKINGS ---------- */
CG.ROUTES.rankings = function(){
  var lg = CG.lg, C = CG.CONTENT;
  if (CG.isPreseason && CG.isPreseason()){
    var pHead = CG.pageHead("Preseason projections","CGHL Power Rankings","Weekly power rankings begin once games are played. Until then this is the pre-season seeding order — the same order the home page and the clubs grid show.");
    /* Order by the SHARED lg.powerRankings seed rather than re-sorting by roster overall.
       Pre-season every club's ovr is the same default, so that sort was a no-op and the list
       silently fell back to registry order — publishing a ranking that contradicted the home
       widget and the teams grid, which both read lg.powerRankings. One source, one order. */
    var prRank = {}; (lg.powerRankings||[]).forEach(function(p){ prRank[p.team] = p.rank; });
    var order = CG.TEAMS.slice().sort(function(a,b){
      var ra = prRank[a.code], rb = prRank[b.code];
      if (ra != null && rb != null) return ra - rb;
      if (ra != null) return -1;
      if (rb != null) return 1;
      return a.code.localeCompare(b.code);
    });
    var pRows = order.map(function(t, i){
      var r = lg.byTeam[t.code]||[];
      return '<div class="card raise" style="--tc:'+t.color+'" data-go="#/team/'+t.code+'" role="link" tabindex="0"><div class="card-b pr-card" style="display:grid;grid-template-columns:64px auto 1fr;gap:18px;align-items:center">'+
        '<div style="text-align:center"><b style="font-family:var(--f-disp);font-weight:900;font-size:34px;letter-spacing:-.02em">'+(i+1)+'</b></div>'+
        CG.crest(t.code,52)+
        '<div class="pr-body" style="min-width:0"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">'+
          '<b style="font-family:var(--f-disp);font-size:19px">'+esc(t.name)+'</b>'+
          '<span class="chip">'+esc(t.div)+' Division</span>'+
          '<span class="ovrbox '+CG.ovrClass(lg.teamRatings[t.code].ovr)+'" style="min-width:36px;height:24px;font-size:13px">'+lg.teamRatings[t.code].ovr+'</span></div>'+
          '<p class="caption" style="margin-top:8px">'+r.length+' player'+(r.length===1?"":"s")+' signed · roster building</p></div></div></div>';
    }).join("");
    return pHead + '<div class="shell" style="padding-bottom:40px"><div class="stack">'+pRows+'</div>'+
      '<div class="note" style="margin-top:20px">Projections from roster overall only — no games have been played yet. Weekly rankings with commentary start in Week 1.</div></div>';
  }
  var rkWeek = lg.results.reduce(function(m,r){ return Math.max(m, r.week||1); }, 1);
  var head = CG.pageHead("Week "+rkWeek+" · recomputed after every final","CGHL Power Rankings",
    "Every club, ranked by record, goal share, and recent form — straight math, updated the moment a game goes final.");
  var rows = lg.powerRankings.map(function(pr){
    var t = CG.TEAM[pr.team], s = lg.teams[pr.team];
    /* commentary is computed from real results — the club's record and current form */
    var line = t.name+" sit "+(pr.rank===1?"top of the league":pr.rank<=3?"inside the top three":"at #"+pr.rank)+
      " at "+s.w+"-"+s.l+"-"+s.otl+(s.gf!=null&&s.ga!=null?", "+(s.gf>s.ga?"outscoring opponents "+s.gf+"–"+s.ga:s.gf<s.ga?"outscored "+s.ga+"–"+s.gf:"even on goals at "+s.gf)+" so far":"")+".";
    /* v4.13: the club's key player is its top scorer FOR THIS CLUB (points scored for another club stay with that club) */
    var clubP = function(p){ var c = CG.clubLine(lg.pstats[p.id], pr.team); return c ? c.p : 0; };
    var top = (lg.byTeam[pr.team]||[]).slice().sort(function(a,b){ return clubP(b)-clubP(a); })[0];
    return '<div class="card raise" style="--tc:'+t.color+'" data-go="#/team/'+pr.team+'" role="link" tabindex="0"><div class="card-b pr-card" style="display:grid;grid-template-columns:64px auto 1fr;gap:18px;align-items:start">'+
      '<div style="text-align:center"><b style="font-family:var(--f-disp);font-weight:900;font-size:34px;letter-spacing:-.02em">'+pr.rank+'</b>'+
        '<span style="display:block;margin-top:2px">'+CG.moveArrow(pr.move)+'</span></div>'+
      CG.crest(pr.team,52)+
      '<div class="pr-body" style="min-width:0"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">'+
        '<b style="font-family:var(--f-disp);font-size:19px">'+esc(t.name)+'</b>'+
        '<span class="chip">'+s.w+"-"+s.l+"-"+s.otl+'</span><span class="ovrbox '+CG.ovrClass(lg.teamRatings[pr.team].ovr)+'" style="min-width:36px;height:24px;font-size:13px">'+lg.teamRatings[pr.team].ovr+'</span>'+CG.form5(s.last5)+'</div>'+
        '<p class="small" style="color:var(--steel);margin-top:8px;max-width:72ch">'+esc(line)+'</p>'+
        (top && clubP(top)>0?'<p class="caption" style="margin-top:7px"><b style="color:var(--ink)">Key player:</b> '+esc(top.tag)+', '+clubP(top)+' pts for the '+esc(t.name)+'</p>':"")+
      '</div></div></div>';
  }).join("");
  return head + '<div class="shell" style="padding-bottom:40px"><div class="stack">'+rows+'</div>'+
    '<div class="note" style="margin-top:20px"><b style="font-family:var(--f-disp)">How these differ from standings:</b> the standings count points; the rankings weigh record, goal difference, and the last five games together — a hot club can outrank a higher-seeded one.</div></div>';
};

/* ---------- NEWS ---------- */
CG.ROUTES.news = function(param, qs){
  var C = CG.CONTENT;
  var cat = qs.cat||"";
  var cats = []; C.articles.forEach(function(a){ if (cats.indexOf(a.category)<0) cats.push(a.category); });
  var arts = C.articles.slice().sort(function(a,b){ return b.dateIso.localeCompare(a.dateIso); })
    .filter(function(a){ return !cat || a.category===cat; });
  var head = CG.pageHead("The newsroom","League news","Recaps, rulings, rankings, and roster moves — written by the league, for the league.");
  var filter = '<div class="shell" style="margin-bottom:20px"><div class="filters"><div class="seg" style="flex-wrap:wrap">'+
    '<button data-cat="" class="'+(cat===""?"on":"")+'">All</button>'+
    cats.map(function(c){ return '<button data-cat="'+esc(c)+'" class="'+(cat===c?"on":"")+'">'+esc(c)+'</button>'; }).join("")+'</div></div></div>';
  var body;
  if (!arts.length){
    body = '<div class="empty"><div class="e-art">'+CG.ic("doc",22)+'</div><b>Nothing in this category yet</b><p>Stories land here as the newsroom publishes them.</p></div>';
  } else if (!cat){
    /* Lead story runs full-width as a feature band so a young newsroom (one or two stories) reads
       as a front page rather than a lone card stranded in a three-up grid. */
    var lead = arts[0], rest = arts.slice(1);
    body = CG.newsCard(lead, true, true)+
      (rest.length ? '<div class="grid g3" style="margin-top:18px;grid-template-columns:repeat(auto-fill,minmax(300px,1fr))">'+rest.map(function(a){ return CG.newsCard(a); }).join("")+'</div>' : "");
  } else {
    body = '<div class="grid g3" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr))">'+arts.map(function(a){ return CG.newsCard(a); }).join("")+'</div>';
  }
  return head + filter + '<div class="shell" style="padding-bottom:40px">'+body+'</div>';
};
CG.AFTER.news = function(){
  $$("[data-cat]").forEach(function(b){ b.addEventListener("click", function(){ location.hash="#/news?cat="+encodeURIComponent(this.getAttribute("data-cat")); }); });
};
CG.ROUTES.article = function(slug){
  var a = CG.CONTENT.articles.find(function(x){ return x.slug===slug; });
  if (!a) return CG.ROUTES._404();
  var related = CG.CONTENT.articles.filter(function(x){ return x.slug!==slug && (x.category===a.category || x.relatedTeams.some(function(t){ return a.relatedTeams.indexOf(t)>=0; })); }).slice(0,3);
  var teams = a.relatedTeams.map(function(nm){ return CG.TEAMS.find(function(t){ return t.name===nm; }); }).filter(Boolean);
  return '<section class="sec-tight"><div class="shell" style="max-width:860px">'+
    '<a href="#/news" class="sec-link">'+CG.ic("back",14)+'Back to the newsroom</a>'+
    '<div style="margin-top:26px"><span class="eyebrow chr">'+esc(a.category)+'</span>'+
    '<h1 class="h-page" style="margin-top:12px;font-size:clamp(28px,4vw,44px)">'+esc(a.title)+'</h1>'+
    '<p class="lede" style="margin-top:14px">'+esc(a.excerpt)+'</p>'+
    '<div style="display:flex;gap:14px;align-items:center;margin:18px 0 26px;padding-bottom:18px;border-bottom:1.5px solid var(--ink);flex-wrap:wrap">'+
      '<span class="caption">'+esc(a.author)+' · '+CG.fmtDate(a.dateIso)+'</span>'+
      teams.map(function(t){ return '<a class="chip" href="#/team/'+t.code+'">'+esc(t.name)+'</a>'; }).join("")+'</div>'+
    '<div style="font-size:16.5px;line-height:1.75;max-width:68ch">'+
      a.body.map(function(p){ return '<p style="margin-bottom:18px">'+esc(p)+'</p>'; }).join("")+'</div>'+
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">'+a.tags.map(function(t){ return '<span class="chip">'+esc(t)+'</span>'; }).join("")+'</div>'+
    (related.length?'<div style="margin-top:40px"><span class="eyebrow chr">Related coverage</span><div class="grid g3" style="margin-top:16px">'+
      related.map(function(r){ return CG.newsCard(r); }).join("")+'</div></div>':"")+
  '</div></section>';
};

/* ---------- RULEBOOK ---------- */
/* Rule 3.1 states the season's shape in words, and that shape is now a per-season setting a
   commissioner can change. Reconcile the published sentence against the live season at render time:
   a rulebook that contradicts the schedule the league is actually playing is worse than one that
   never gave numbers at all. Idempotent — it rewrites the same sentence, it does not append. */
CG.rulebookShapeSync = function(rb){
  if (!rb || typeof CG.seasonShape !== "function") return rb;
  var sh = CG.seasonShape(CG.SEASON);
  if (!sh || !sh.perClub || !sh.weeks) return rb;
  var w = ["zero","one","two","three","four","five","six","seven","eight","nine","ten","eleven","twelve"];
  var word = function(n){ return w[n] || String(n); };
  var nights = typeof CG.NIGHT_NAMES === "function" ? CG.NIGHT_NAMES(sh.nights) : "Wednesday, Thursday and Friday";
  /* v4.15: the sentence is written without dashes, matching the rewritten Rule 3.1 (commissioner, 2026-10-16: "get rid of
     all the AI looking hash marks"). */
  var line = "The CGHL regular season runs " + word(sh.weeks) + " (" + sh.weeks + ") game-weeks of " +
    /* v4.80: nights and games a night carry the house numeral form too, as the stored Rule 3.1 does ("three (3) nights") */
    word(sh.nights) + " (" + sh.nights + ")" + (sh.nights === 1 ? " night each (" : " nights each (") + nights + "), with " +
    word(sh.perNight) + " (" + sh.perNight + ")" + (sh.perNight === 1 ? " game a night, for " : " games a night, for ") + sh.perClub + " games per club.";
  /* The clause is delimited by TWO em-dashes and the replacement contains both, so the pattern has
     to consume through the second one. A lazy match to the first dash left the original middle
     clause in place and re-inserted a fresh copy on every render — and because this mutates the
     shared CG.CONTENT.rulebook, the sentence grew a duplicate each time the page was opened. */
  /* v4.15: with the dashes gone the clause is the paragraph's FIRST SENTENCE, which ends at "games per club." and holds
     no other period (its numbers are whole), so [^.] cannot run past it into the binding sentences that follow. The same
     two traps hold: stop at the right boundary, and stay idempotent (tools/rulebook-shape.test.mjs). */
  var RE = /^The CGHL regular season runs [^.]*? games per club\./;
  (rb.chapters || []).forEach(function(ch){
    (ch.sections || []).forEach(function(sec){
      (sec.paragraphs || []).forEach(function(t, i){
        if (typeof t !== "string" || t.indexOf("The CGHL regular season runs") !== 0) return;
        if (!RE.test(t)) return;                       /* unrecognised shape — leave it alone */
        var next = t.replace(RE, line);
        if (next !== t) sec.paragraphs[i] = next;      /* no-op when already correct */
      });
    });
  });
  return rb;
};

/* ---- the two formats, one book (v2.48) ----
   Each format-dependent section carries its BASIC text in `paragraphs` (the league standard) and,
   where the two differ, its FULL text in `full`. The book renders the format in force for the
   current season as binding law and appends the other as "Appendix A", so nothing is lost and a
   switch back is a decision, not a rewrite. PURE: returns a new rulebook, never mutates CONTENT
   (the shape sync below writes into whatever it is handed, and CONTENT is shared). */
CG.rulebookForFormat = function(rb, fmt){
  fmt = fmt === "full" ? "full" : "basic";
  var shelved = [];
  var chapters = (rb.chapters||[]).map(function(ch){
    return Object.assign({}, ch, { sections: (ch.sections||[]).map(function(s){
      var binding = (fmt === "full" && s.full) ? s.full : s.paragraphs;
      var other = fmt === "full" ? (s.full ? s.paragraphs : null) : (s.full || null);
      var title = (fmt === "full" && s.fullTitle) ? s.fullTitle : s.title;
      /* v3.26 — shelve only what actually DIFFERS. A `full` array replaces a WHOLE section, so a
         paragraph that reads the same under both formats was reprinted into the appendix under a
         "not in force" chip: Appendix A.8.1 was telling members that the East and West divisions
         do not apply this season, and A.8.3 that the regular season's overtime rules do not. The
         binding side is untouched; this filters the SHELVED COPY only, and a section whose every
         paragraph matches is not shelved at all. */
      if (other){
        var inForce = {};
        binding.forEach(function(t){ inForce[t] = 1; });
        var differs = other.filter(function(t){ return !inForce[t]; });
        if (differs.length) shelved.push({ id:"A."+s.id, of:s.id, title:(fmt === "full" ? s.title : (s.fullTitle || s.title)), paragraphs: differs });
      }
      return Object.assign({}, s, { title:title, paragraphs: binding.slice() });
    }) });
  });
  if (shelved.length){
    /* v4.15: the rendered rulebook carries no em dashes (commissioner, 2026-10-16: "get rid of all the AI looking hash
       marks and make it look written by a professional human"); tools/rulebook-human-pass-v415.test.cjs pins it. */
    chapters.push({ num:"A", shelved:true,
      title: fmt === "full" ? "The basic format: the league standard, held in reserve this season" : "The full format, held in reserve",
      intro: fmt === "full"
        ? "This season runs the full format. The basic format, the league standard, is preserved here section by section, numbered A.x to match the chapter it replaces, so the league can return to it without rewriting anything."
        : "This season runs the basic format. The full format (the larger model with a pre-season, a free-agency week, multi-season contracts, extensions, held rights and pick trading) is preserved here section by section, numbered A.x to match the chapter it replaces, so nothing is lost when the league grows into it. Nothing in this appendix is in force this season.",
      sections: shelved });
  }
  return Object.assign({}, rb, { chapters: chapters, format: fmt });
};
CG.ROUTES.rulebook = function(param, qs){
  var fmt = CG.seasonFormat ? CG.seasonFormat() : "basic";
  var rb = CG.rulebookShapeSync(CG.rulebookForFormat(CG.CONTENT.rulebook, fmt));
  var q = (qs.q||"").toLowerCase();
  var target = qs.rule||"";
  var edits = CG.store.get("rbEdits")||{};
  var fmtName = (CG.FORMAT_NAME||{})[fmt] || "Basic format";
  var head = CG.pageHead("Official rulebook · v"+rb.changelog[0].version+" · effective "+CG.fmtDate(rb.changelog[0].dateIso)+" · "+fmtName,
    "CGHL Rulebook","Start with Chapter 0, which explains how the season works step by step. "+(fmt==="full"?"This season runs the full format; the basic format is preserved in Appendix A.":"This season runs the basic format, the league standard; the full format is preserved in Appendix A.")+" The rulebook is searchable, versioned and linkable: cite any rule by its number anywhere in the league.",
    '<div style="display:flex;gap:9px;align-self:flex-end"><button class="btn btn-ghost btn-sm" id="rbPrint">'+CG.ic("doc",14)+'Print view</button></div>');
  var toc = '<div class="card"><div class="card-h"><h3>Contents</h3></div><div style="padding:8px 0">'+
    rb.chapters.map(function(ch){
      return '<a class="pop-item" href="#/rulebook?rule='+ch.sections[0].id+'" style="font-size:13px"><b class="num" style="font-family:var(--f-mono);color:var(--steel);width:20px">'+ch.num+'</b>'+esc(ch.title)+'</a>';
    }).join("")+'</div></div>'+
    /* the changelog is a wall at any width (fifty-plus releases): the latest entry shows, the rest open on demand */
    '<details class="card rb-history" style="margin-top:16px"><summary class="card-h" style="cursor:pointer;list-style:none"><h3>Version history</h3><span class="chip">'+rb.changelog.length+' releases</span></summary>'+
    rb.changelog.map(function(c){
      return '<div class="notif" style="cursor:default"><span class="nf-ic">'+CG.ic("doc",14)+'</span><span><b>v'+esc(c.version)+'</b><p>'+esc(c.summary)+'</p></span><span class="nf-t">'+CG.fmtDate(c.dateIso)+'</span></div>';
    }).join("")+'</details>';
  var chaptersHtml = rb.chapters.map(function(ch){
    var secs = ch.sections.filter(function(s){
      if (!q) return true;
      return (s.id+" "+s.title+" "+s.paragraphs.join(" ")).toLowerCase().indexOf(q)>=0;
    });
    if (!secs.length) return "";
    return '<div class="card'+(ch.shelved?' rb-shelved':'')+'" style="margin-bottom:18px" id="ch'+ch.num+'"><div class="card-h"><h3>'+(ch.upcomingSeason ? esc(ch.title) : (ch.shelved?'Appendix '+ch.num:'Chapter '+ch.num)+': '+esc(ch.title))+'</h3>'+(ch.upcomingSeason?'<span class="chip chip-chrome">Season '+ch.upcomingSeason+'</span>':'')+(ch.shelved?'<span class="chip">not in force</span>':'')+'</div><div class="card-b">'+
      (ch.intro ? '<div class="note" style="margin-bottom:12px">'+esc(ch.intro)+'</div>' : '')+
      secs.map(function(s){
        var text = edits[s.id] ? edits[s.id] : s.paragraphs.join("\n\n");
        /* Season settings the commissioner controls are written as tokens, not
           figures, so the rulebook can never quote a stale cap. */
        if (text.indexOf("{{CAP}}") > -1)
          text = text.split("{{CAP}}").join(
            (CG.CAP != null && CG.fmtMoney) ? CG.fmtMoney(CG.CAP) : "the published cap");
        var hl = target===s.id;
        return '<div id="rule-'+s.id+'" style="padding:14px;border-radius:10px;margin-bottom:8px;'+(hl?"background:var(--chrome-tint);border:1.5px solid var(--chrome-deep)":"")+'">'+
          '<div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap"><b class="mono" style="font-size:13px;color:var(--steel)">'+s.id+'</b>'+
          '<b style="font-family:var(--f-disp);font-size:16px">'+esc(s.title)+'</b>'+
          '<button class="chip" data-copyrule="'+s.id+'" title="Copy a direct link to this rule" style="cursor:pointer">Link</button>'+
          (ch.shelved?'<span class="chip chip-warn" title="The other format’s text for Rule '+esc(s.of||s.id)+', preserved and not in force">Shelved</span>':'')+
          (edits[s.id]?'<span class="chip chip-warn">Amended v-next (draft)</span>':"")+'</div>'+
          text.split("\n\n").map(function(pp){ return '<p class="small" style="color:var(--ink-3);margin-top:9px;line-height:1.65;max-width:76ch">'+esc(pp)+'</p>'; }).join("")+
        '</div>';
      }).join("")+'</div></div>';
  }).join("");
  if (q && !chaptersHtml) chaptersHtml = '<div class="empty"><div class="e-art">'+CG.ic("search",22)+'</div><b>No rules match “'+esc(qs.q)+'”</b><p>Try a rule number (like 7.4) or a keyword like “forfeit” or “availability”.</p></div>';
  return head + '<div class="shell" style="padding-bottom:40px"><div class="grid g32 rb-page" style="align-items:start">'+
    '<div class="hub-side" style="position:static;display:block">'+toc+'</div>'+
    '<div><input type="search" id="rbQ" placeholder="Search the rulebook… (e.g. 7.4, forfeit, overtime)" value="'+esc(qs.q||"")+'" style="margin-bottom:18px" aria-label="Search rulebook">'+chaptersHtml+'</div>'+
  '</div></div>';
};
CG.AFTER.rulebook = function(param, qs){
  var tid;
  $("#rbQ").addEventListener("input", function(){ var v=this.value; clearTimeout(tid); tid=setTimeout(function(){ location.hash="#/rulebook?q="+encodeURIComponent(v); },400); });
  $("#rbPrint").addEventListener("click", function(){ window.print(); });
  $$("[data-copyrule]").forEach(function(b){
    b.addEventListener("click", function(){
      var id = this.getAttribute("data-copyrule");
      var url = location.origin+location.pathname+"#/rulebook?rule="+id;
      if (navigator.clipboard) navigator.clipboard.writeText(url);
      CG.toast("Link to Rule "+id+" copied", "ok");
    });
  });
  if (qs.rule){ var el = $("#rule-"+CSS.escape(qs.rule)); if (el) setTimeout(function(){ el.scrollIntoView({block:"center", behavior:"instant"}); }, 420); }
};

/* ---------- COUNTDOWN (shared) ---------- */
/* One countdown format for the whole site. A target months out rendered as a running clock
   reads 1585:14:41 — unusable — so anything past two days reads in days, and only inside two
   days does it become a clock worth watching.
   part5a_public.js still carries two copy-paste clones of this (the free-agency and
   registration strips); collapse them onto this. */
CG.fmtCountdown = function(ms){
  var t = Math.max(0, Math.floor(ms/1000));
  var d = Math.floor(t/86400), h = Math.floor(t%86400/3600);
  if (d >= 7) return d+" days";                                    /* hours are noise this far out */
  if (d >= 2) return d+" days"+(h?", "+h+" hr"+(h===1?"":"s"):"");
  var hh = d*24+h;
  return (hh?hh+":":"")+String(Math.floor(t%3600/60)).padStart(2,"0")+":"+String(t%60).padStart(2,"0");
};
/* Drives an element off CG.fmtCountdown until the target passes. Ticks once a minute while the
   display is in days mode — a per-second repaint there changes nothing on screen — and stops
   for good once the element is detached, so a re-render or route change can't leak a timer. */
CG.countdown = function(el, targetMs, onElapsed){
  if (!el) return;
  (function tick(){
    if (!document.body.contains(el)) return;
    var ms = targetMs - CG.now();
    if (ms <= 0){ if (onElapsed) onElapsed(el); return; }
    el.textContent = CG.fmtCountdown(ms);
    setTimeout(tick, ms > 48*3600000 ? 60000 : 1000);
  })();
};

/* ---------- MATCHUP CENTER ---------- */
/* Rule 4.2 (v2.57): the private lobby code and server pick are released 30 minutes before the
   night's FIRST game — one moment for the whole slate — to the two clubs' rosters and front
   offices. The database masks the code until then (games_public / can_see_match); these helpers
   only tell the page when to expect it. */
CG.nightFirstAt = function(g){
  var fmt = new Intl.DateTimeFormat("en-CA",{ timeZone:"America/New_York" });
  var day = fmt.format(new Date(g.at)), first = g.at;
  ((CG.lg && CG.lg.schedule) || []).forEach(function(x){
    if (!x.voided && x.at < first && fmt.format(new Date(x.at)) === day) first = x.at;
  });
  return first;
};
CG.codeReleaseAt = function(g){ return CG.nightFirstAt(g) - 30*60000; };
/* Rule 5.3 (v3.05): THE moment a sheet stops being editable. The 30-minute lock only PUBLISHES it
   to the opponent; a club may still switch a player, free, right up to puck drop. What closes the
   sheet is the game being under way, ten minutes after the scheduled start. set_game_lineup
   enforces the same instant in the database, so anything that offers an edit past it is offering a
   button that can only hand back a refusal. One definition, read by the builder and its handler.
   (The name is left alone on purpose: renaming it would touch every call site for no behavior.)
   v3.79 (Rule 2.6): the league office is never closed out. set_game_lineup lets a commissioner file or
   change a sheet for as long as the game is scheduled, so for the office no sheet is ever shut here. */
CG.gameUnderWay = function(g){ return CG.now() >= (g.at || Date.parse(g.scheduled_at)) + 10*60000; };   /* v3.79: the instant itself, for everyone */
CG.emergencyClosed = function(g){ return CG.role()!=="commish" && CG.gameUnderWay(g); };
CG.gameCode = function(id){
  /* the real code is the one the commissioner sets on the game (EA lobby codes are 6-digit) */
  var g = CG.lg && CG.lg.schedule && CG.lg.schedule.find(function(x){ return x.id===id; });
  if (g && g.code) return String(g.code);
  /* Live: there is no code until the commissioner sets one. Return null so every surface shows
     "pending" — a fabricated hash code disagreed with the commissioner's master list and the
     Discord reminders, sending players to the wrong lobby. The hash only stands in for the
     prototype's offline demo. */
  if (CG.LIVE_MODE) return null;
  var h = 2166136261, s = String(id);
  for (var i=0;i<s.length;i++){ h ^= s.charCodeAt(i); h = (h*16777619) >>> 0; }
  return String(100000 + (h % 900000));
};
CG.plannedLineup = function(g, code){
  var saved = (CG.store.get("lineups")||{})[g.id+":"+code];
  if (saved && saved.status!=="draft") return saved.slots;
  var slots = {};
  ["LW","C","RW","LD","RD","G"].forEach(function(pos){
    var pick = (CG.lg.byTeam[code]||[]).filter(function(p){ return p.pos===pos; }).sort(function(a,b){ return a.depth-b.depth; })[0];
    slots[pos] = pick ? pick.id : null;   /* a thin roster must not crash the page */
  });
  return slots;
};
CG.ROUTES.matchup = function(id){
  var lg = CG.lg;
  var g = lg.schedule.find(function(x){ return x.id===id; });
  if (!g) return CG.ROUTES._404();
  var res = (lg.allResults||lg.results).find(function(r){ return r.id===id; });
  var now = CG.now();
  var prPos = {}; (lg.powerRankings||[]).forEach(function(p){ prPos[p.team]=p.rank; });
  /* power rankings don't exist until a game has gone final — before that the club line is
     record + overall, not "#undefined PR" */
  function mxRec(code){
    var s = lg.teams[code];
    return s.w+"-"+s.l+"-"+s.otl+(prPos[code]?" · #"+prPos[code]+" PR":"")+" · OVR "+lg.teamRatings[code].ovr;
  }
  /* head-to-head from results */
  var h2h = { home:0, away:0 };
  lg.results.forEach(function(r){
    if ((r.home===g.home&&r.away===g.away)||(r.home===g.away&&r.away===g.home)){
      var w = r.score[g.home]!==undefined && r.score[g.home]>r.score[g.away] ? "home":"away";
      if (r.score[g.home]===undefined) return;
      h2h[ r.score[g.home]>r.score[g.away] ? "home":"away" ]++;
    }
  });
  var status = res ? (res.ot?"Final / OT":"Final")
    : (g.at - now < 4*3600000 && g.at - now > -3*3600000 ? "Tonight" : "Scheduled");
  var hero = '<section class="sec-tight"><div class="shell">'+
    '<a href="#/schedule" class="sec-link">'+CG.ic("back",14)+'Schedule</a>'+
    '<div class="mx-hero" style="margin-top:18px"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:20px">'+
      '<span class="chip '+(status==="Tonight"?"chip-live":"chip-ink")+'" style="border-color:#39434B">'+(status==="Tonight"?'<span class="live-dot"></span>':"")+status+' · '+(g.stage==="preseason"?"Pre-season week ":g.stage==="playoff"?"Playoff week ":"Week ")+g.week+'</span>'+
      '<span class="chip chip-ink" style="border-color:#39434B">'+CG.fmtFull(g.at)+' · '+esc(CG.TEAM[g.home].arena)+'</span></div>'+
    '<div class="mx-teams">'+
      '<div class="mx-side">'+CG.crest(g.away,64)+'<div><div class="mx-nm">'+esc(CG.TEAM[g.away].name)+'</div>'+
        '<div class="mx-rec">'+mxRec(g.away)+'</div></div></div>'+
      '<div class="mx-mid">'+(res
        ? '<div class="mx-score num">'+res.score[g.away]+' — '+res.score[g.home]+'</div><div class="mx-t">'+(res.ot?"Overtime final":"Final")+'</div>'
        : '<div class="mx-score num" id="mxCount">—</div><div class="mx-t">to puck drop</div>')+'</div>'+
      '<div class="mx-side away">'+CG.crest(g.home,64)+'<div><div class="mx-nm">'+esc(CG.TEAM[g.home].name)+'</div>'+
        '<div class="mx-rec">'+mxRec(g.home)+'</div></div></div>'+
    '</div>'+
    '<div style="display:flex;gap:16px;margin-top:22px;justify-content:center;font-family:var(--f-mono);font-size:11px;color:var(--on-ink-dim);flex-wrap:wrap">'+
      (h2h.home+h2h.away
        ? '<span>Season series: '+esc(CG.TEAM[g.away].code)+' '+h2h.away+' — '+h2h.home+' '+esc(CG.TEAM[g.home].code)+'</span>'
        : '<span>First meeting of the season</span>')+
      (g.feature?'<span style="color:var(--chrome)">MARQUEE GAME</span>':"")+'</div>'+
    '</div></div></section>';
  var body = '<div class="shell" style="padding-top:6px;padding-bottom:40px">';
  if (res){
    /* FINAL: box score + stars */
    var starsBlurb = (CG.CONTENT.awards.threeStars.find(function(t){ return t.gameId===id; })||{}).blurb;
    body += '<div class="grid g23" style="align-items:start"><div>';
    /* a box line can outlive its roster spot (players released after the pre-season,
       unlinked EA accounts) — fall back to the name the EA record carried */
    function boxPlayer(pid, code, b){
      /* v4.08: a player no longer rostered keeps his league name (lg.formerPlayers) rather than his EA name, and wears
         the crest of the club he played THIS game for (his entry carries only the last club he played for) */
      var fp = (lg.formerPlayers||[]).find(function(x){ return x.id === pid; });
      return CG.playerById(lg, pid) || (fp && Object.assign({}, fp, { team: code }))
        || { id:null, tag:(b&&b.name)||"Former roster player", pos:(b&&b.pos)||"", team:code };
    }
    /* Rule 8.3: no more than four appearances per player in one series — flag a 5th */
    var seriesKey = [g.home,g.away].sort().join("~");
    var seriesGames = g.stage==="playoff" ? lg.schedule.filter(function(x){
      return x.stage==="playoff" && (x.week||1)===(g.week||1)
        && [x.home,x.away].sort().join("~")===seriesKey && x.at<=g.at; }) : [];
    function capFlag(pid, isGoalie){
      if (g.stage!=="playoff") return "";
      var cap = CG.seriesCap({ pos: isGoalie ? "G" : "C" });   /* Rule 8.3. v4.47: the series cap itself (basic's weekly cap of 6 here hid a fifth game) */
      var n=0; seriesGames.forEach(function(x){
        var r2=(lg.allResults||[]).find(function(q){ return q.id===x.id; });
        if (r2 && ((r2.box[x.home]&&r2.box[x.home][pid])||(r2.box[x.away]&&r2.box[x.away][pid]))) n++;
      });
      return n>cap ? ' <span class="chip chip-loss" style="font-size:9px" title="Played in '+n+' games of this series: over the '+cap+'-game '+(isGoalie?"goaltender":"skater")+' cap (Rule 8.3), an ineligible-player forfeit under Rule 5.2">OVER CAP</span>' : "";
    }
    /* v2.93: a final with no lines is a real state, not an empty grid. A forfeit carries no
       individual statistics by rule; anything else final and empty simply has not imported yet,
       and saying which is which is the difference between "the league knows" and "the site is
       broken". */
    var emptyNote = res.forfeit
      ? 'No individual statistics are applied to a forfeited game (Rule 3.2). The result stands as recorded; the players\u2019 records carry nothing from it.'
      : 'The box score has not been imported yet. It lands automatically within a few minutes of the final, from the club private lobby it was played in (Rule 6.2); if it never arrives, the statistics staff can attach it by hand.';
    [g.away, g.home].forEach(function(code){
      var box = res.box[code];
      /* v4.11: every line of every entry. A player who skated in one sitting of a restarted game and played goal in another
         is in both lists, and a game with more than one goaltender (a drop, a restart) lists each of them. */
      var sk = [], gls = [];
      Object.keys(box).forEach(function(pid){
        CG.boxLines(box[pid]).forEach(function(b){ (b.goalie ? gls : sk).push({ p: boxPlayer(pid, code, b), b: b, pid: pid }); });
      });
      sk.sort(function(a,b){ return (b.b.g+b.b.a)-(a.b.g+a.b.a); });
      body += '<div class="card" style="margin-bottom:18px"><div class="card-h"><h3><span style="display:inline-flex;align-items:center;gap:9px">'+CG.crest(code,22)+esc(CG.TEAM[code].name)+' — '+res.score[code]+'</span></h3></div>'+
        '<div class="tblwrap"><table class="tbl keepcols"><thead><tr><th class="tleft">Skater</th><th>G</th><th>A</th><th>P</th><th>S</th><th>HIT</th><th>BLK</th><th>TK</th><th>GV</th><th>PIM</th><th>+/-</th><th>TOI</th></tr></thead><tbody>'+
        sk.map(function(row){ var b=row.b;
          return '<tr'+(row.p.id?' class="rowlink" data-go="'+CG.playerRoute(row.p)+'"':'')+'><td class="tleft"><span class="playercell"><span class="nm">'+esc(row.p.tag)+'</span><small>'+esc((row.p.pos === "G" && row.b.pos) ? row.b.pos : (row.p.pos||""))+'</small>'+capFlag(row.pid, false)+'</span></td>'+
          '<td class="'+(b.g?"":"z")+'">'+b.g+'</td><td class="'+(b.a?"":"z")+'">'+b.a+'</td><td class="pts">'+(b.g+b.a)+'</td><td>'+b.shots+'</td>'+
          '<td class="'+(b.hits?"":"z")+'">'+b.hits+'</td><td class="'+(b.blk?"":"z")+'">'+b.blk+'</td><td class="'+(b.tk?"":"z")+'">'+(b.tk||0)+'</td><td class="'+(b.gv?"":"z")+'">'+(b.gv||0)+'</td>'+
          '<td class="'+(b.pim?"":"z")+'">'+b.pim+'</td><td>'+(b.pm>0?"+":"")+b.pm+'</td><td class="mono" style="font-size:11px">'+(b.toi?CG.fmtToi(b.toi):"—")+'</td></tr>';
        }).join("")+
        gls.map(function(gl){ return '<tr><td class="tleft" style="font-family:var(--f-mono);font-size:11px;color:var(--steel)">G: '+esc(gl.p.tag)+capFlag(gl.pid, true)+'</td><td colspan="11" class="tleft" style="font-family:var(--f-mono);font-size:11px;color:var(--steel)">'+gl.b.sv+'/'+gl.b.sa+' saves'+(gl.b.sa?" ("+(gl.b.sv/gl.b.sa).toFixed(3).replace(/^0/,"")+")":"")+' · '+gl.b.ga+' GA'+(gl.b.so?" · SHUTOUT":"")+((gl.b.brkShots||gl.b.pokes)?' · '+(gl.b.brkSv||0)+'/'+(gl.b.brkShots||0)+' brk · '+(gl.b.pokes||0)+' poke':"")+(gl.b.toi?' · '+CG.fmtToi(gl.b.toi):"")+'</td></tr>'; }).join("")+
        '</tbody></table></div>'+
        (!sk.length && !gls.length ? '<div class="card-b" style="border-top:1px solid var(--line-soft)"><span class="caption">'+emptyNote+'</span></div>' : "")+
        '</div>';
    });
    body += '</div><div class="stack">'+
      (res.stars.length
      ? '<div class="card"><div class="card-h"><h3>Three Stars</h3><span class="chip chip-chrome">Official</span></div><div class="card-b"><div class="stack" style="gap:10px">'+
      res.stars.map(function(st,i){
        var b = res.box[st.team][st.pid];
        var p = boxPlayer(st.pid, st.team, b);
        return '<div class="starcard"'+(p.id?' data-go="'+CG.playerRoute(p)+'" role="link" tabindex="0"':'')+'><span class="st-k">'+["1st star","2nd star","3rd star"][i]+'</span>'+
          '<div style="display:flex;gap:10px;align-items:center;margin-top:4px">'+CG.crest(st.team,28)+'<div><b style="font-family:var(--f-disp)">'+esc(p.tag)+'</b>'+
          '<span class="caption" style="display:block">'+CG.boxStarText(b)+'</span></div></div></div>';
      }).join("")+'</div>'+(starsBlurb?'<p class="caption" style="margin-top:12px">'+esc(starsBlurb)+'</p>':"")+'</div></div>'
      : '<div class="card"><div class="card-h"><h3>Three Stars</h3></div><div class="card-b"><span class="caption">'+emptyNote+'</span></div></div>')+
    '</div></div>';
  } else {
    /* PREVIEW: server, code, lineups. The code releases with the night's first game (Rule 4.2);
       the lineups release with THIS game's lock (Rule 5.3). */
    /* v3.79: the league office reads a code as soon as it is set (can_see_match has always answered it) */
    var released = now >= CG.codeReleaseAt(g) || CG.role()==="commish";
    /* Reveal lineups at the SAME moment they lock (T-30), not 60 minutes out. Revealing at T-60
       while the builder stayed editable until T-30 let a manager read the opponent's confirmed
       sheet and then change his own for 30 minutes. Now both sheets appear only once neither can
       be changed. */
    var lineupsOut = now >= g.at - 30*60000;
    /* A club's management with no roster spot still runs a club in this game and needs the code —
       CG.me() only exists for rostered players, so match on the managed club too (the schedule
       desk already shows them the code, so the matchup page must agree). */
    var myMgmt = CG.myManagedTeam && CG.myManagedTeam();
    var canCode = CG.can("codes.view") && (CG.role()==="staff"||CG.role()==="commish"
      || (CG.me() && (CG.me().team===g.home||CG.me().team===g.away))
      || (myMgmt && (myMgmt.code===g.home||myMgmt.code===g.away)));
    var codeBox;
    if (CG.role()==="guest"){
      codeBox = '<div class="codebox locked"><span class="lock">'+CG.ic("lock",14)+'Private game code</span><div class="cb-code">Sign in to view</div>'+
        '<a class="btn btn-chrome btn-sm" href="#/signin" style="margin-top:10px">Sign in</a></div>';
    } else if (!canCode){
      codeBox = '<div class="codebox locked"><span class="lock">'+CG.ic("lock",14)+'Private game code</span><div class="cb-code">Restricted to the two clubs</div>'+
        '<p class="caption" style="margin-top:8px;color:var(--on-ink-dim)">Codes are visible only to rostered players, management, staff, and the commissioner (Rule 4.2).</p></div>';
    } else if (!released){
      codeBox = '<div class="codebox locked"><span class="lock">'+CG.ic("clock",14)+'Code releases at '+CG.fmtTime(CG.codeReleaseAt(g))+'</span><div class="cb-code">'+CG.fmtTime(CG.codeReleaseAt(g))+'</div>'+
        '<p class="caption" style="margin-top:8px;color:var(--on-ink-dim)">Automatic release 30 minutes before the night’s first game, to the two clubs only. Never share codes publicly (Rule 4.2).</p></div>';
    } else {
      /* v3.79: the office reads it before the release; say that the clubs do not have it yet */
      var early = now < CG.codeReleaseAt(g);
      codeBox = '<div class="codebox"><span class="lock" style="color:var(--chrome)">'+CG.ic("code",14)+'Private game code'+(early?'':' · live')+'</span><div class="cb-code">'+(CG.gameCode(g.id)||'<span style="opacity:.6;letter-spacing:0;font-size:.7em">code pending</span>')+'</div>'+
        '<p class="caption" style="margin-top:8px;color:var(--on-ink-dim)">'+(early
          ? 'Releases to the two clubs at '+CG.fmtTime(CG.codeReleaseAt(g))+'. You see it now as the league office.'
          : 'Released '+CG.fmtTime(CG.codeReleaseAt(g))+' · visible to the two clubs and the league office only.')+'</p></div>';
    }
    body += '<div class="grid g23" style="align-items:start"><div class="stack">';
    /* lineups */
    body += '<div class="card"><div class="card-h"><h3>Confirmed lineups</h3>'+
      '<span class="chip">'+(lineupsOut?"Released "+CG.fmtTime(g.at-30*60000):"Release at "+CG.fmtTime(g.at-30*60000))+'</span></div>';
    if (lineupsOut){
      body += '<div class="grid g2" style="gap:0" id="muLineups">'+[g.away,g.home].map(function(code){
        var slots = CG.plannedLineup(g, code);
        var anyone = ["LW","C","RW","LD","RD","G"].some(function(pos){ return slots[pos] && CG.playerById(lg, slots[pos]); });
        /* Rule 5.3 (v2.57): a lineup changed after the lock is marked for BOTH clubs to see, with
           the penalties it owes — the opponent coordinates the infractions from here. */
        var lrow = CG._pubLineups ? CG._pubLineups[code+":"+g.id] : null;
        var postLock = (lrow && lrow.post_lock)
          ? '<span class="chip chip-warn" style="margin-left:8px" title="Changed after the 30-minute lock (Rule 5.3)">Changed after lock · serves '+(lrow.penalties_owed||0)+' penalt'+((lrow.penalties_owed||0)===1?'y':'ies')+'</span>' : "";
        return '<div class="card-b" style="border-top:1px solid var(--line-soft)"><span class="teamcell" style="margin-bottom:12px">'+CG.crest(code,26)+'<span class="nm">'+esc(CG.TEAM[code].name)+'</span>'+postLock+'</span>'+
          (anyone ? ["LW","C","RW","LD","RD","G"].map(function(pos){
            var p = slots[pos] && CG.playerById(lg, slots[pos]);
            return '<div style="display:flex;gap:10px;align-items:center;padding:7px 0;border-top:1px solid var(--line-soft)">'+
              '<span class="mono" style="font-size:10px;color:var(--steel);width:26px">'+pos+'</span>'+
              (p ? '<b style="font-size:13.5px;cursor:pointer" data-go="'+CG.playerRoute(p)+'">'+esc(p.tag)+'</b>'+
                   '<span class="ovrbox mid" style="min-width:30px;height:20px;font-size:11px;margin-left:auto">'+lg.ratings[p.id].ovr+'</span>'
                 : '<span class="caption">TBD</span>')+'</div>';
          }).join("") : '<p class="caption" style="padding:12px 0">Lineup not submitted yet.</p>')+'</div>';
      }).join("")+'</div>';
    } else {
      body += '<div class="empty"><div class="e-art">'+CG.ic("lock",20)+'</div><b>Lineups are sealed</b><p>Both lineups release together when they lock, 30 minutes before puck drop (Rule 5.3) — neither club sees the other’s sheet while it can still be changed.</p></div>';
    }
    body += '</div>';
    /* team leaders comparison */
    /* nobody has a point before Week 1 — rank on rating rather than print six zeroes */
    var pre = CG.isPreseason && CG.isPreseason();
    function mxOvr(p){ return (lg.ratings[p.id]||{}).ovr||0; }
    /* v4.13: a club's panel counts the games played FOR THAT CLUB; a player who also played for another club says so */
    function mxLine(p, code){ return CG.clubLine(lg.pstats[p.id], code) || CG.blankStatLine(); }
    function mxPts(p, code){ return mxLine(p, code).p||0; }
    body += '<div class="card"><div class="card-h"><h3>'+(pre?"Top-rated skaters":"Players to watch")+'</h3>'+
      (pre?'<span class="chip">Ratings only · no games played</span>':"")+'</div><div class="grid g2" style="gap:0">'+
      [g.away,g.home].map(function(code){
        /* v4.08: the club's skaters, plus a goalie who has skated (his skating points count). A club that has not played
           yet still lists its skaters: "pre" only means no game anywhere is final. */
        var top = (lg.byTeam[code]||[]).filter(function(p){ return p.pos!=="G" || (!pre && (mxLine(p, code).sgp||0) > 0); })
          .sort(function(a,b){ return pre ? mxOvr(b)-mxOvr(a) : mxPts(b, code)-mxPts(a, code); }).slice(0,3);
        if (!top.length) return '<div class="card-b" style="border-top:1px solid var(--line-soft)"><p class="caption">No skaters signed yet.</p></div>';
        return '<div style="border-top:1px solid var(--line-soft)">'+top.map(function(p,i){
          var s = mxLine(p, code), moved = CG.clubsPlayed(lg.pstats[p.id]).some(function(c){ return c !== code; });
          return '<div class="leaderrow'+(i===0?" top":"")+'" data-go="'+CG.playerRoute(p)+'"><span class="rk num">'+(i+1)+'</span>'+CG.crest(code,26)+
            '<span style="min-width:0"><b style="font-size:13.5px">'+esc(p.tag)+'</b>'+(CG.isCamp(p)?' '+CG.campChip("xs"):'')+
              (!pre && moved ? '<small class="caption" style="display:block">for '+esc(code)+' this season</small>' : '')+'</span>'+
            '<span class="val"><b class="num">'+(pre?mxOvr(p):mxPts(p, code))+'</b><span>'+(pre?"OVR":s.g+"G "+s.a+"A")+'</span></span></div>';
        }).join("")+'</div>';
      }).join("")+'</div></div>';
    if (g.feature){
      var mh = CG.lg.teams[g.home], ma = CG.lg.teams[g.away];
      body += '<div class="card"><div class="card-h"><h3>Matchup preview</h3><span class="chip chip-chrome">Marquee</span></div><div class="card-b"><p class="small" style="color:var(--steel);line-height:1.7">'+
        esc(CG.TEAM[g.away].name)+' ('+ma.w+'-'+ma.l+'-'+ma.otl+') visit '+esc(CG.TEAM[g.home].name)+' ('+mh.w+'-'+mh.l+'-'+mh.otl+') in tonight’s marquee matchup. Lineups release an hour before puck drop; the private lobby code goes live for rostered players 30 minutes out.</p></div></div>';
    }
    body += '</div><div class="stack">'+codeBox+
      '<div class="card"><div class="card-h"><h3>Lobby settings</h3><span class="chip">League standard</span></div><div class="card-b" style="padding-top:10px">'+
        [["Server", g.server ? esc(g.server) : "Set at T-30 from the clubs’ picks"],
         ["Mode","EASHL 6v6 · Club Private"],
         ["Grudge Match","Off"],
         ["Allow Replay Skips","On"],
         ["Periods","3 × 4:00"],
         ["Overtime","Continuous 4:00 periods — no shootout"],
         ["Sides","Match the site: the club listed Home selects Home, Away selects Away"],
         ["Streaming", g.stage==="playoff" ? "Recommended, not required" : "Optional, recommended as evidence"]].map(function(kv){
          return '<div style="display:flex;justify-content:space-between;gap:10px;padding:7px 0;border-bottom:1px solid var(--line-soft);font-size:13px"><span style="color:var(--steel)">'+kv[0]+'</span><b style="text-align:right">'+kv[1]+'</b></div>';
        }).join("")+
        '<p class="caption" style="margin-top:10px">The server resolves from both clubs’ private picks 30 minutes before the night’s first puck drop — home names two choices, away holds a veto. Streaming is not required, in the playoffs or out of them, but a stream is the best evidence if anything illegal needs catching (Rule 6.2, commissioner, 2026-09-28).'+
        (g.stage==="playoff" ? ' Playoff rosters: no player may play in more than '+(CG.seriesCap ? CG.seriesCap({}) : 4)+' games of this series, counted from the box scores (Rule 8.3).' : '')+
        ' <a href="#/rulebook?rule=4.1" style="border-bottom:2px solid var(--chrome);font-weight:600">Rule 4 →</a></p></div></div>'+
      '<div class="card"><div class="card-h"><h3>Broadcast</h3>'+(g.feature?'<span class="chip chip-live"><span class="live-dot"></span>Twitch flag armed</span>':"")+'</div>'+
      '<div class="card-b"><p class="small" style="color:var(--steel)">'+(g.feature?"Tonight’s marquee stream goes live 15 minutes before puck drop on the league channel. Twitch sync flags this card LIVE automatically the moment a rostered player starts streaming.":"No league stream scheduled — if a rostered player goes live on Twitch, this card flags LIVE automatically (5-minute sync).")+'</p>'+
      (g.feature?'<button class="btn btn-ghost btn-sm" style="margin-top:12px" data-toast="Stream links activate at puck drop">'+CG.ic("play",14)+'Watch page</button>':"")+'</div></div>'+
    '</div></div>';
  }
  return hero + body + '</div>';
};
CG.AFTER.matchup = function(id){
  var g = CG.lg.schedule.find(function(x){ return x.id===id; });
  var el = $("#mxCount");
  if (el && g) CG.countdown(el, g.at, function(node){ node.textContent = "LIVE"; });
};

/* ---------- SIGN IN (Discord-first — same flow as the live site) ---------- */
CG.ROUTES.signin = function(){
  return '<section class="sec"><div class="shell" style="max-width:900px">'+
    '<div style="text-align:center;margin-bottom:30px"><span class="eyebrow chr">One account for everything</span>'+
    '<h1 class="h-page" style="margin-top:10px">Sign in with Discord</h1>'+
    '<p class="lede" style="margin:12px auto 0">Your Discord account is your league account — sign in once and you’re in. Not in the Chel Gaming server yet? We’ll send you the invite right after you sign in.</p>'+
    '<button class="btn btn-lg" id="dcSignIn" style="margin-top:22px;background:#5865F2;color:#fff">'+CG.DISCORD_GLYPH+'Sign in with Discord</button>'+
    '<p class="caption" style="margin-top:12px">Scope: identify — exactly what the live site requests. The prototype simulates the OAuth handshake.</p></div>'+
    '<div style="display:flex;align-items:center;gap:14px;margin:26px 0"><span style="flex:1;height:1px;background:var(--line)"></span>'+
    '<span class="eyebrow">or jump straight to a demo seat</span><span style="flex:1;height:1px;background:var(--line)"></span></div>'+
    '<div class="grid g2">'+
    Object.keys(CG.PERSONAS).filter(function(k){ return k!=="guest"; }).map(function(k){
      var p = CG.PERSONAS[k];
      var desc = { member:"Submit availability, see your lineup status and game codes, file complaints, track your own cases.",
        mgmt:"Everything a member gets, plus the team availability grid, the lineup builder, and club transaction tools.",
        staff:"Modular staff seat with two grants: complaints review and stats entry. Nothing else unlocks.",
        commish:"The whole league: results, codes, ratings, rankings, awards, newsroom, homepage, rulebook, audit log." }[k];
      return '<button class="card raise" data-role-pick="'+k+'" style="text-align:left;cursor:pointer"><div class="card-b" style="display:flex;gap:16px;align-items:flex-start">'+
        '<span class="avatar" style="flex-shrink:0">'+CG.avatarHtml(k)+'</span>'+
        '<span><b style="font-family:var(--f-disp);font-size:17px;display:block">'+p.label+'</b>'+
        '<span class="caption">'+esc(p.who)+'</span><p class="small" style="color:var(--steel);margin-top:8px">'+desc+'</p></span>'+
        '<span style="margin-left:auto;color:var(--chrome-deep)">'+CG.ic("arrow",18)+'</span></div></button>';
    }).join("")+'</div>'+
    '<div class="note" style="margin-top:22px;text-align:center">Or continue as a <button style="font-weight:700;border-bottom:2px solid var(--chrome);cursor:pointer" data-role-pick="guest">signed-out guest</button> to see the public league site only. You can switch seats any time from the yellow strip at the very top.</div>'+
  '</div></section>';
};
CG.AFTER.signin = function(){
  $$("[data-role-pick]").forEach(function(b){
    b.addEventListener("click", function(){
      var r = this.getAttribute("data-role-pick");
      CG.setRole(r);
      location.hash = r==="commish" ? "#/admin" : (r==="guest" ? "#/home" : "#/hub");
    });
  });
  var dc = $("#dcSignIn");
  if (dc) dc.addEventListener("click", function(){
    var wasMember = !!CG.store.get("prefs").dcMember;
    CG.modal("Discord — authorize Chel Gaming",
      '<div style="border:1.5px solid var(--line);border-radius:12px;padding:18px;background:var(--ice)">'+
        '<div style="display:flex;gap:12px;align-items:center">'+
          '<span style="width:44px;height:44px;border-radius:12px;background:#5865F2;color:#fff;display:grid;place-items:center">'+CG.DISCORD_GLYPH+'</span>'+
          '<div><b style="font-family:var(--f-disp)">Chel Gaming Hockey League</b>'+
          '<span class="caption" style="display:block">wants to access your Discord account</span></div></div>'+
        '<div style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px">'+
          '<div style="display:flex;gap:9px;padding:5px 0;font-size:13.5px">'+CG.ic("check",15)+'Access your username and avatar <span class="mono caption" style="margin-left:auto">identify</span></div>'+
        '</div></div>'+
      '<div id="dcSteps" style="margin-top:14px"></div>',
      '<button class="btn btn-ghost" data-close>Cancel</button><button class="btn" id="dcAuth" style="background:#5865F2;color:#fff">Authorize</button>');
    $("#dcAuth").addEventListener("click", function(){
      this.disabled = true; this.textContent = "Authorized ✓";
      var steps = $("#dcSteps");
      function line(html){ var d=document.createElement("div"); d.className="note"; d.style.marginTop="8px"; d.innerHTML=html; steps.appendChild(d); return d; }
      var l1 = line('<span class="lock">'+CG.ic("clock",13)+'Checking Chel Gaming server membership…</span>');
      setTimeout(function(){
        if (wasMember){
          l1.className = "note grn";
          l1.innerHTML = '<b style="font-family:var(--f-disp)">Already in the server ✓</b> — welcome back.';
        } else {
          l1.className = "note grn";
          l1.innerHTML = '<b style="font-family:var(--f-disp)">You’re not in the Chel Gaming Discord yet ✓</b>'+
            '<p class="small" style="margin-top:6px;color:var(--steel)">Same as the live site: you get an in-site notification with a one-tap invite to the server. Once you join, the welcome bot greets you in #welcome within 5 minutes.</p>';
          var prefs = CG.store.get("prefs"); prefs.dcMember = true; CG.store.set("prefs", prefs);
        }
        setTimeout(function(){
          line('<b style="font-family:var(--f-disp)">Signed in.</b> Pick which league profile this demo account maps to:'+
            '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">'+
            ["member","mgmt","staff","commish"].map(function(k){
              return '<button class="btn btn-ghost btn-sm" data-dc-seat="'+k+'">'+CG.PERSONAS[k].label+'</button>'; }).join("")+'</div>');
          $$("[data-dc-seat]").forEach(function(sb){
            sb.addEventListener("click", function(){
              var r = this.getAttribute("data-dc-seat");
              CG.closeOverlay();
              CG.setRole(r);
              if (!wasMember) CG.pushNotif("msg","Join the Chel Gaming Discord","Tap to open the server invite — it’s where game nights run.","#/hub/notifications");
              CG.renderChrome();
              location.hash = r==="commish" ? "#/admin" : "#/hub";
            });
          });
        }, 700);
      }, 900);
    });
  });
};

/* ---------- 404 ---------- */
CG.ROUTES._404 = function(){
  return '<section class="sec"><div class="shell"><div class="empty" style="padding:80px 20px">'+
    '<div class="e-art">'+CG.ic("search",22)+'</div><b>Icing — nothing at this address</b>'+
    '<p>There’s no page at this address. Try the navigation above or head back to the front page.</p>'+
    '<a class="btn btn-ink" href="#/home" style="margin-top:18px">Back to the front page</a></div></div></section>';
};

/* toast helper for demo-only buttons */
document.addEventListener("click", function(e){
  var t = e.target.closest("[data-toast]");
  if (t) CG.toast(t.getAttribute("data-toast"));
});
