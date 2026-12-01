/* ================================================================
   UI FRAMEWORK — state, permissions, router, shared components
   ================================================================ */

/* ---------- tiny DOM helpers ---------- */
var $  = function(s,r){ return (r||document).querySelector(s); };
var $$ = function(s,r){ return Array.prototype.slice.call((r||document).querySelectorAll(s)); };
function esc(s){ return (s==null?"":String(s)).replace(/[<>&"']/g,function(c){
  return {"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;","'":"&#39;"}[c]; }); }
/* Avatar URLs are UNTRUSTED: profiles.avatar_url is world-readable and self-writable by any
   member, so a crafted value reaches every viewer of a DM thread, roster row, or the masthead.
   Escaping alone is not enough — javascript:/data: would still execute — so allowlist the two
   CDNs we actually serve avatars from and escape what survives. Returns null when unsafe, and
   every caller falls back to initials. */
function safeAvatar(u){
  if (!u) return null;
  var s = String(u);
  if (!/^https:\/\/(cdn\.discordapp\.com|media\.discordapp\.net|[a-z0-9-]+\.supabase\.co)\/[^\s"'<>]*$/i.test(s)) return null;
  return esc(s);
}
CG.safeAvatar = safeAvatar;

/* ---------- persistent demo state ---------- */
CG.STORE_KEY = "cgproto:v1";
CG.store = (function(){
  var def = { role:"guest", read:{}, availability:{}, lineups:{}, myComplaints:[],
              results:[], slides:{}, modules:{}, audit:[], weights:null, media:[],
              rbEdits:{}, notifs:{}, recentSearch:[], caseNotes:{}, prefs:{},
              resched:{}, starsOverride:{}, caseDecisions:{}, userRoles:{}, rbPublished:null,
              blockToggles:{}, waived:{}, tradeOffers:[], tradeDecisions:{} };
  var data;
  try { data = Object.assign({}, def, JSON.parse(localStorage.getItem(CG.STORE_KEY)||"{}")); }
  catch(e){ data = def; }
  return {
    get:function(k){ return data[k]; },
    set:function(k,v){ data[k]=v; try{ localStorage.setItem(CG.STORE_KEY, JSON.stringify(data)); }catch(e){} },
    reset:function(){ try{ localStorage.removeItem(CG.STORE_KEY); }catch(e){} location.hash="#/home"; location.reload(); }
  };
})();

/* ---------- demo clock ---------- */
CG._loadEpoch = Date.now();
CG.now = function(){ return Date.parse(CG.DEMO_NOW_ISO) + (Date.now() - CG._loadEpoch); };
CG.fmtDay  = function(ts){ return new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",weekday:"short",month:"short",day:"numeric"}).format(ts); };
CG.fmtTime = function(ts){ return new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hour:"numeric",minute:"2-digit"}).format(ts)+" ET"; };
CG.fmtFull = function(ts){ return CG.fmtDay(ts)+" · "+CG.fmtTime(ts); };
/* A date-only string ("2026-07-19") is a calendar date, not an instant: Date.parse reads it as
   UTC midnight, which renders as the PREVIOUS day in ET. Format those verbatim; only real
   timestamps get converted to league time. */
CG.fmtDate = function(iso){
  /* Accepts a calendar string ("2026-10-07"), an ISO timestamp, a millisecond number, or a
     Date — and never throws. The last line used to Date.parse() its input unconditionally, so
     a numeric timestamp became NaN and Intl threw "Invalid time value" — which is how the
     public schedule page died for every visitor while the slate was empty. */
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso||""));
  if (m) return new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric"})
    .format(new Date(+m[1], +m[2]-1, +m[3]));
  var t = (typeof iso === "number") ? iso : (iso instanceof Date ? iso.getTime() : Date.parse(iso));
  if (!isFinite(t)) return "";
  return new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",month:"short",day:"numeric",year:"numeric"}).format(t);
};

/* ---------- league boot (sim + user-entered results overlay) ---------- */
CG.boot = function(){
  var weights = CG.store.get("weights") || undefined;
  CG.lg = CG.buildLeague({ weights: weights });
  (CG.store.get("results")||[]).forEach(function(en){ CG.applyEnteredResult(CG.lg, en); });
  if ((CG.store.get("results")||[]).length) CG.aggregate(CG.lg, { weights: weights });
  /* commissioner reschedules (future games only) */
  var rs = CG.store.get("resched")||{};
  CG.lg.schedule.forEach(function(g){
    if (rs[g.id] && !CG.lg.results.some(function(r){ return r.id===g.id; })){
      g.at = rs[g.id]; g.rescheduled = true;
    }
  });
  /* tonight's slate always excludes games that now have results (entered mid-demo),
     and the marquee flag is re-picked from what's actually left to play */
  CG.lg.tonight = CG.lg.schedule.filter(function(g){
    return !CG.lg.results.some(function(r){ return r.id===g.id; }) && Math.abs(g.at - CG.lg.demoNow) < 10*3600000;
  });
  var bestT = null;
  CG.lg.tonight.forEach(function(g){
    var v = CG.lg.teams[g.home].pts + CG.lg.teams[g.away].pts;
    if (!bestT || v > bestT.v) bestT = { g:g, v:v };
  });
  CG.lg.tonight.forEach(function(g){ g.feature = bestT && g.id===bestT.g.id; });
  /* commissioner Three-Stars overrides */
  var so = CG.store.get("starsOverride")||{};
  CG.lg.results.forEach(function(r){ if (so[r.id]) r.stars = so[r.id]; });
};
/* commissioner-entered result: synthesize a consistent box score for the given final */
CG.applyEnteredResult = function(lg, en){
  var gm = lg.schedule.find(function(g){ return g.id===en.gameId; });
  if (!gm || lg.results.some(function(r){ return r.id===en.gameId; })) return;
  var rng = CG.makeRng(987000 + parseInt(en.gameId.replace(/\D/g,""),10));
  var res = CG.simGame(gm, lg.byTeam, rng, lg.suspensions);
  /* force the entered final by re-simming until the shape matches or patching */
  var diffH = en.hs - res.score[gm.home], diffA = en.as - res.score[gm.away];
  ["home","away"].forEach(function(side){
    var code = gm[side], want = side==="home"?en.hs:en.as;
    var box = res.box[code];
    var sk = Object.keys(box).filter(function(pid){ return !box[pid].goalie; });
    var cur = sk.reduce(function(s,pid){ return s+box[pid].g; },0);
    while (cur < want){ var pid = sk[Math.floor(rng()*sk.length)]; box[pid].g++; box[pid].shots++; cur++; }
    while (cur > want){
      var withG = sk.filter(function(pid){ return box[pid].g>0; });
      var pid2 = withG[Math.floor(rng()*withG.length)]; box[pid2].g--; cur--;
    }
    /* trim assists to legality */
    var maxA = want*2, curA = sk.reduce(function(s,pid){ return s+box[pid].a; },0);
    while (curA > maxA){ var withA = sk.filter(function(pid){ return box[pid].a>0; });
      var pid3 = withA[Math.floor(rng()*withA.length)]; box[pid3].a--; curA--; }
    res.score[code] = want;
  });
  res.ot = !!en.ot;
  res.reg = {}; res.reg[gm.home] = en.ot ? Math.min(en.hs,en.as) : en.hs; res.reg[gm.away] = en.ot ? Math.min(en.hs,en.as) : en.as;
  /* fix goalie GA/SV vs new score */
  ["home","away"].forEach(function(side){
    var code = gm[side], opp = side==="home"?gm.away:gm.home;
    var box = res.box[code];
    Object.keys(box).forEach(function(pid){
      var b = box[pid]; if (!b.goalie) return;
      b.ga = res.score[opp]; b.sa = Math.max(b.sa, b.ga+4); b.sv = b.sa-b.ga;
      b.w = res.score[code]>res.score[opp]?1:0;
      b.l = (res.score[code]<res.score[opp] && !res.ot)?1:0;
      b.otl = (res.score[code]<res.score[opp] && res.ot)?1:0;
      b.so = (b.ga===0 && b.w)?1:0; b.qs = b.sa>0 && (b.sv/b.sa)>=.885?1:0;
    });
  });
  /* re-award GWG + Three Stars from the PATCHED box (the sim's picks may be stale) */
  [gm.home, gm.away].forEach(function(code){
    var box = res.box[code];
    Object.keys(box).forEach(function(pid){ if (!box[pid].goalie) box[pid].gwg = 0; });
  });
  var winCode = res.score[gm.home] > res.score[gm.away] ? gm.home : gm.away;
  var wScorers = Object.keys(res.box[winCode]).filter(function(pid){ var b=res.box[winCode][pid]; return !b.goalie && b.g>0; });
  if (wScorers.length) res.box[winCode][wScorers[Math.floor(rng()*wScorers.length)]].gwg = 1;
  var cand = [];
  [gm.home, gm.away].forEach(function(code){
    Object.keys(res.box[code]).forEach(function(pid){
      var b = res.box[code][pid];
      var sc = b.goalie ? (b.sv*.09 + b.w*1.2 + b.so*2.2) : (b.g*2.1 + b.a*1.3 + b.shots*.06);
      cand.push({ pid:pid, team:code, score:sc });
    });
  });
  cand.sort(function(a,b){ return b.score-a.score; });
  res.stars = cand.slice(0,3).map(function(c){ return { pid:c.pid, team:c.team }; });
  res.entered = true;
  lg.results.push(res);
};

/* ---------- personas & permissions ---------- */
CG.PERSONAS = {
  guest:  { key:"guest",  label:"Guest",        who:"Signed out" },
  member: { key:"member", label:"Member",       tag:"FiveHoleFinn",  who:"FiveHoleFinn · Circuit Breakers LW" },
  mgmt:   { key:"mgmt",   label:"Team Mgmt",    tag:"TapeToTapeTee", who:"TapeToTapeTee · Breakers GM & C" },
  staff:  { key:"staff",  label:"League Staff", tag:"RefCam_Official", who:"RefCam_Official · Complaints & Stats", perms:["complaints.review","stats.enter"] },
  commish:{ key:"commish",label:"Commissioner", tag:"zackbrown17",   who:"zackbrown17 · Commissioner" }
};
/* Discord avatars — the commissioner seat uses zackbrown17's real Discord avatar;
   fictional personas use Discord's stock default avatars, exactly as new accounts would. */
/* Avatars come from the signed-in Discord profile (CG.avatarHtml in part_live.js reads
   profile.avatar_url); the prototype's bundled portraits were never reachable in the live
   build and cost every visitor ~50 KB. PERSONAS keeps its labels, just not the artwork. */
CG.avatarHtml = function(key){
  var p = CG.PERSONAS[key||CG.role()];
  var src = p && safeAvatar(p.avatar);
  if (src) return '<img src="'+src+'" alt="" style="width:100%;height:100%;border-radius:50%;object-fit:cover;display:block">';
  return esc(((p&&p.tag)||"G").slice(0,2).toUpperCase());
};

CG.PERMS = {
  "availability.submit":      ["member","mgmt"],
  "availability.viewTeam":    ["mgmt","staff","commish"],
  "roster.manage":            ["mgmt","commish"],
  "trades.manage":            ["mgmt","commish"],
  "lineup.build":             ["mgmt","commish"],
  "lineup.viewOwn":           ["member","mgmt"],
  "codes.view":               ["member","mgmt","staff","commish"],
  "complaints.file":          ["member","mgmt"],
  "complaints.review":        ["staff","commish"],
  "complaints.all":           ["commish"],
  "stats.enter":              ["staff","commish"],
  "admin.core":               ["commish"],
  "news.publish":             ["commish"],
  "awards.manage":            ["staff","commish"],
  "notifications.receive":    ["member","mgmt","staff","commish"]
};
CG.role   = function(){ return CG.store.get("role") || "guest"; };
CG.persona= function(){ return CG.PERSONAS[CG.role()]; };
CG.me     = function(){ var p = CG.persona(); return p.tag ? CG.lg.players.find(function(x){ return x.tag===p.tag; }) : null; };
CG.can    = function(perm){
  var list = CG.PERMS[perm]||[]; var r = CG.role();
  if (r==="staff"){ /* staff is modular: must also be in persona perms for staff-scoped tools */
    if (["complaints.review","stats.enter","awards.manage"].indexOf(perm)>=0)
      return CG.PERSONAS.staff.perms.indexOf(perm)>=0 || perm==="awards.manage";
  }
  return list.indexOf(r)>=0;
};
CG.setRole = function(r){
  CG.store.set("role", r);
  CG.renderChrome();
  CG.router();
  CG.toast("Now viewing as "+CG.PERSONAS[r].label, "ok");
};

/* ---------- audit ---------- */
CG.audit = function(action, detail){
  var a = CG.store.get("audit")||[];
  a.unshift({ at: CG.now(), who: CG.persona().who, action: action, detail: detail||"" });
  CG.store.set("audit", a.slice(0,200));
};

/* ---------- crest ---------- */
CG.crestSeq = 0;
/* current-season naming, derived from the live season row so labels never go stale */
/* v4.16: a season row may be passed in; the registration strip names the season taking sign-ups, which is not the
   season being played once the next one opens (it read "Season 1 registration is open" over Season 2's deadline) */
CG.seasonTag = function(season){ var s=season||CG.SEASON||{}; return s.name || s.label || ("Season "+(s.number||1)); };
CG.seasonYear = function(){
  var s=CG.SEASON||{};
  if (s.starts_at) return new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric"}).format(new Date(s.starts_at));
  return String(new Date().getFullYear());
};
/* opts.decorative suppresses the accessible name — pass it wherever the club is already named in
   adjacent text, so a screen reader doesn't read the club twice per row. */
CG.crest = function(code, size, opts){
  var t = CG.TEAM[code]; if (!t) return "";
  /* crest artwork carries its own padding, so it renders at twice the nominal size to read clearly.
     Both branches share the scale: the generated fallback is what a club without an uploaded logo
     gets, and it has to sit at the same size as its neighbours. */
  var s = (size||28)*2;
  var deco = !!(opts && opts.decorative);
  if (t.logo)
    return '<img class="crest" src="'+t.logo+'" width="'+s+'" height="'+Math.round(s*1.05)+'" '+
      'loading="lazy" decoding="async" style="object-fit:contain" alt="'+(deco?"":esc(t.name)+' logo')+'">';
  var lum = (function(hex){ var c=hex.replace("#",""); return (0.299*parseInt(c.slice(0,2),16)+0.587*parseInt(c.slice(2,4),16)+0.114*parseInt(c.slice(4,6),16))/255; })(t.color);
  var fg = lum > .62 ? "#101519" : "#FFFFFF";
  var id = "cr"+(CG.crestSeq++);
  return '<svg class="crest" width="'+s+'" height="'+Math.round(s*1.1)+'" viewBox="0 0 40 44" '+
    (deco ? 'aria-hidden="true"' : 'role="img" aria-label="'+esc(t.name)+' crest"')+'>'+
    '<defs><linearGradient id="'+id+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="'+t.color+'"/><stop offset="1" stop-color="'+t.color+'" stop-opacity=".78"/></linearGradient></defs>'+
    '<path d="M3 4 Q3 1.5 5.5 1.5 H34.5 Q37 1.5 37 4 V24 Q37 35 20 42 Q3 35 3 24 Z" fill="url(#'+id+')" stroke="#101519" stroke-width="2"/>'+
    '<text x="20" y="29" text-anchor="middle" font-family="Archivo,sans-serif" font-weight="800" font-size="12.5" letter-spacing="-.3" fill="'+fg+'">'+t.code+'</text></svg>';
};
/* the league's real brand mark — same C/G power mark as chelgamingleague.com */
/* The C/G power mark. Default is the dark badge (light C + chrome crossbar on a near-black tile),
   which is what every current caller sits on — the masthead, mobile nav and footer all live on the
   constant-dark broadcast surface. Pass a variant for light surfaces:
     "light"      transparent, ink C + gold crossbar — drops onto any light background
     "light-tile" the same mark on a white tile with a hairline border — the badge form
   Chrome yellow (#FFE500) is ~1.07:1 on white, so the light variants deepen it to gold to stay
   legible while reading as the same brand yellow. */
CG.leagueMark = function(s, variant){
  var open = '<svg class="crest" width="'+s+'" height="'+s+'" viewBox="0 0 48 48" role="img" aria-label="Chel Gaming">';
  var cArc = function(stroke){ return '<path d="M35.5 17.4 A13 13 0 1 0 35.5 30.6" fill="none" stroke="'+stroke+'" stroke-width="3.4" stroke-linecap="round"/>'; };
  var cross = function(stroke){ return '<path d="M35 24 H28" fill="none" stroke="'+stroke+'" stroke-width="3.6" stroke-linecap="round"/>'; };
  if (variant==="light")
    return open + cArc("#101519") + cross("#D9A800") + '</svg>';
  if (variant==="light-tile")
    return open + '<rect x="1" y="1" width="46" height="46" rx="10.5" fill="#FFFFFF" stroke="#E3E6DF" stroke-width="1.4"/>'
      + cArc("#101519") + cross("#D9A800") + '</svg>';
  return open + '<rect width="48" height="48" rx="11" fill="#0a0a0a"/>'
    + '<path d="M35.5 17.4 A13 13 0 1 0 35.5 30.6" fill="none" stroke="#f4f4f0" stroke-width="3.4" stroke-linecap="round"/>'
    + '<path d="M35 24 H28" fill="none" stroke="#ffe500" stroke-width="3.4" stroke-linecap="round"/></svg>';
};
CG.DISCORD_GLYPH = '<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.3.5a14.6 14.6 0 0 1 4.3 2.2 13.5 13.5 0 0 0-11-.1A14.3 14.3 0 0 1 8.9 3.5L8.6 3a19.7 19.7 0 0 0-4.9 1.4A20.9 20.9 0 0 0 .1 18.6a19.9 19.9 0 0 0 6 3l.7-1.1a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l.7 1.1a19.8 19.8 0 0 0 6-3 20.8 20.8 0 0 0-3.6-14.2ZM8.3 15.3c-1.2 0-2.1-1.1-2.1-2.4S7.1 10.5 8.3 10.5s2.2 1.1 2.1 2.4-.9 2.4-2.1 2.4Zm7.4 0c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4-.9 2.4-2.1 2.4Z"/></svg>';

/* ---------- entity autocomplete (players + clubs, exact-match picker) ---------- */
/* Fold a name to plain searchable text. Members pick stylized gamertags out of Discord —
   "ₛₕₑᵢ𝒻", "𝔁𝓚𝓪𝓷𝓮𝓻8" — and a raw substring match can never find those, so the member was
   effectively invisible to every type-ahead. NFKD maps the maths/script/subscript letters back
   to ASCII; combining marks are then dropped so accents match their plain spelling too. */
CG.acNorm = function(s){
  s = String(s == null ? "" : s);
  try { s = s.normalize("NFKD"); } catch(e){}
  return s.replace(/[\u0300-\u036f]/g, "").toLowerCase();
};
CG.acIndex = function(kinds){
  var out = [];
  if (kinds.indexOf("players")>=0) CG.lg.players.forEach(function(p){
    out.push({ kind:"player", id:p.id, label:p.tag, sub:CG.TEAM[p.team].name+" · "+p.pos+" · #"+p.jersey, team:p.team });
  });
  if (kinds.indexOf("teams")>=0) CG.TEAMS.forEach(function(t){
    out.push({ kind:"team", id:t.code, label:t.name, sub:t.div+" Division · "+t.city, team:t.code });
  });
  return out;
};
CG.attachAC = function(input, opts){
  if (!input || input._acWired) return;
  input._acWired = true;
  opts = opts||{};
  var items = CG.acIndex(opts.kinds||["players","teams"]);
  var wrap = input.parentNode;
  if (getComputedStyle(wrap).position==="static") wrap.style.position="relative";
  var menu = document.createElement("div");
  menu.className = "ac-menu"; menu.hidden = true;
  menu.setAttribute("role","listbox");
  wrap.appendChild(menu);
  var sel = -1, cur = [];
  function place(){
    menu.style.left = input.offsetLeft+"px";
    menu.style.top  = (input.offsetTop + input.offsetHeight + 6)+"px";
    menu.style.width = Math.max(240, input.offsetWidth)+"px";
  }
  function close(){ menu.hidden = true; sel = -1; }
  function paint(){
    if (!cur.length){ close(); return; }
    place(); menu.hidden = false;
    var q = input.value.trim().toLowerCase();
    menu.innerHTML = cur.map(function(it,i){
      var pos = it.label.toLowerCase().indexOf(q);
      var lab = pos>=0
        ? esc(it.label.slice(0,pos))+"<mark>"+esc(it.label.slice(pos,pos+q.length))+"</mark>"+esc(it.label.slice(pos+q.length))
        : esc(it.label);
      return '<button type="button" class="ac-item'+(i===sel?" on":"")+'" role="option" aria-selected="'+(i===sel)+'" data-i="'+i+'">'+
        CG.crest(it.team,20)+'<span style="min-width:0"><b>'+lab+'</b><small>'+esc(it.sub)+'</small></span>'+
        '<span class="chip chip-xs" style="margin-left:auto;flex-shrink:0">'+(it.kind==="team"?"Club":"Player")+'</span></button>';
    }).join("");
  }
  function run(){
    var q = CG.acNorm(input.value.trim());
    delete input.dataset.acId; delete input.dataset.acKind;
    input.classList.remove("ac-ok");
    if (!q){ cur = []; close(); if (opts.onClear) opts.onClear(); return; }
    /* match on the folded form (and any aliases the index supplied), not the raw label —
       otherwise a stylized gamertag is unreachable no matter what you type */
    cur = items.filter(function(it){
      if (!it._s) it._s = CG.acNorm(it.search || it.label);
      return it._s.indexOf(q) >= 0;
    }).slice(0,8);
    sel = cur.length ? 0 : -1;
    paint();
  }
  function pick(i){
    var it = cur[i]; if (!it) return;
    input.value = it.label;
    input.dataset.acId = it.id; input.dataset.acKind = it.kind;
    input.classList.add("ac-ok");
    close();
    if (opts.onPick) opts.onPick(it);
  }
  input.setAttribute("autocomplete","off");
  input.setAttribute("aria-autocomplete","list");
  input.addEventListener("input", run);
  input.addEventListener("keydown", function(e){
    if (menu.hidden) return;
    if (e.key==="ArrowDown"){ e.preventDefault(); sel = Math.min(cur.length-1, sel+1); paint(); }
    else if (e.key==="ArrowUp"){ e.preventDefault(); sel = Math.max(0, sel-1); paint(); }
    else if (e.key==="Enter"){ e.preventDefault(); pick(sel<0?0:sel); }
    else if (e.key==="Escape"){ close(); e.stopPropagation(); }
  });
  input.addEventListener("blur", function(){ setTimeout(close, 160); });
  menu.addEventListener("mousedown", function(e){ e.preventDefault(); });
  menu.addEventListener("click", function(e){
    var b = e.target.closest(".ac-item"); if (b) pick(+b.getAttribute("data-i"));
  });
};

/* ---------- toasts / modal / drawer ---------- */
CG.toast = function(msg, kind){
  var el = document.createElement("div");
  el.className = "toast"+(kind==="err"?" err":kind==="ok"?" ok":"");
  el.innerHTML = esc(msg);
  $("#toast-root").appendChild(el);
  setTimeout(function(){ el.style.opacity="0"; el.style.transition="opacity .3s"; setTimeout(function(){ el.remove(); },320); }, 2600);
};
CG.closeOverlay = function(){
  $("#overlay-root").innerHTML=""; document.body.style.overflow="";
  if (CG._lastFocus && document.body.contains(CG._lastFocus)){ try{ CG._lastFocus.focus(); }catch(e){} }
  CG._lastFocus = null;
};
CG.modal = function(title, bodyHtml, footHtml){
  CG._lastFocus = document.activeElement;
  document.body.style.overflow="hidden";
  $("#overlay-root").innerHTML =
    '<div class="ov-bg" data-close></div>'+
    '<div class="modal" role="dialog" aria-modal="true" aria-label="'+esc(title)+'">'+
      '<div class="mo-h"><h3>'+esc(title)+'</h3><button class="icon-btn" data-close aria-label="Close">'+CG.ic("x")+'</button></div>'+
      '<div class="mo-b">'+bodyHtml+'</div>'+
      (footHtml?'<div class="mo-f">'+footHtml+'</div>':"")+
    '</div>';
  var f = $(".modal input,.modal select,.modal textarea,.modal button:not([data-close])"); if (f) f.focus();
};
CG.drawer = function(title, bodyHtml){
  CG._lastFocus = document.activeElement;
  document.body.style.overflow="hidden";
  $("#overlay-root").innerHTML =
    '<div class="ov-bg" data-close></div>'+
    '<div class="drawer" role="dialog" aria-modal="true" aria-label="'+esc(title)+'">'+
      '<div class="dr-h"><h3 class="h-card">'+esc(title)+'</h3><button class="icon-btn" data-close aria-label="Close">'+CG.ic("x")+'</button></div>'+
      '<div class="dr-b">'+bodyHtml+'</div></div>';
  var db = $(".drawer [data-close]"); if (db) db.focus();
};
CG.confirm = function(title, msg, okLabel, fn){
  var ps = Array.isArray(msg) ? msg : [msg];   /* v4.36: several facts, one escaped paragraph each (the Stats manager's confirms) */
  CG.modal(title, ps.map(function(m, i){ return '<p style="color:var(--steel)'+(i < ps.length-1 ? ';margin:0 0 10px' : '')+'">'+esc(m)+'</p>'; }).join(""),
    '<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-ink" id="cfOk">'+esc(okLabel)+'</button>');
  $("#cfOk").addEventListener("click", function(){ CG.closeOverlay(); fn(); });
};

/* ---------- icons (mono-line, 24 viewBox) ---------- */
CG.IC = {
  x:'<path d="M6 6l12 12M18 6L6 18"/>', search:'<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
  sound:'<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  mute:'<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M22 9l-6 6M16 9l6 6"/>',
  menu:'<path d="M4 7h16M4 12h16M4 17h16"/>', arrow:'<path d="M5 12h14M13 6l6 6-6 6"/>',
  back:'<path d="M19 12H5M11 18l-6-6 6-6"/>', cal:'<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>',
  chart:'<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>', shield:'<path d="M12 2 4 6v6c0 5 3.4 8.3 8 10 4.6-1.7 8-5 8-10V6l-8-4z"/>',
  users:'<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/>', doc:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 13h6M9 17h4"/>',
  trophy:'<path d="M6 9V2h12v7a6 6 0 0 1-12 0zM6 5H3v2a3 3 0 0 0 3 3M18 5h3v2a3 3 0 0 1-3 3M9 20h6M12 15v5"/>',
  gear:'<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.4 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.4-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z"/>',
  flag:'<path d="M4 22V4a2 2 0 0 1 2-2h9l1 2h4v12h-8l-1-2H6"/>', clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
  play:'<path d="M6 4l14 8-14 8z"/>', lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  code:'<path d="m8 8-5 4 5 4M16 8l5 4-5 4"/>', up:'<path d="M12 19V5M5 12l7-7 7 7"/>', down:'<path d="M12 5v14M19 12l-7 7-7-7"/>',
  check:'<path d="M4 12l5 5L20 6"/>', plus:'<path d="M12 5v14M5 12h14"/>', out:'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  film:'<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5"/>',
  db:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  home:'<path d="M3 11 12 3l9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/>', star:'<path d="m12 2 3 7 7 .6-5.2 4.8L18.5 22 12 18l-6.5 4 1.7-7.6L2 9.6 9 9z"/>',
  eye:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  msg:'<path d="M4 4h16v12H7l-3 3z"/>', gamepad:'<path d="M6 12h4M8 10v4M15 11h.01M18 13h.01M7 6h10a5 5 0 0 1 5 5v2a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5v-2a5 5 0 0 1 5-5z"/>', dl:'<path d="M12 3v12M6 11l6 6 6-6M4 21h16"/>', ul:'<path d="M12 21V9M6 13l6-6 6 6M4 3h16"/>',
  swap:'<path d="M7 16V4M3 8l4-4 4 4M17 8v12M13 16l4 4 4-4"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon:'<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
  /* v4.56: the message menu */
  copy:'<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  pen:'<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  trash:'<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'
};

/* ---------- theme (set from Settings → Appearance; "auto" follows the OS) ---------- */
CG.theme = function(){ return document.documentElement.getAttribute("data-theme")==="dark" ? "dark" : "light"; };
CG.themePref = function(){ return (CG.store.get("prefs")||{}).theme || "auto"; };
CG.applyTheme = function(pref){
  pref = ["light","dark","auto"].indexOf(pref)>=0 ? pref : "auto";
  var resolved = pref==="auto"
    ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    : pref;
  document.documentElement.setAttribute("data-theme", resolved);
  var prefs = CG.store.get("prefs"); prefs.theme = pref; CG.store.set("prefs", prefs);
};
/* live OS-follow while in auto */
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function(){
  if (CG.themePref()==="auto") CG.applyTheme("auto");
});
CG.ic = function(name, size){
  return '<svg width="'+(size||18)+'" height="'+(size||18)+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+CG.IC[name]+'</svg>';
};

/* ---------- shared render bits ---------- */
/* v4.48: 88 on the old scale is 94 on the new one (new = 99 - (99 - old) * 14 / 29), so the same players keep the top badge. */
CG.ovrClass = function(v){ return v>=94?"":"mid"; };
/* Last-five form. Shape carries the result — filled / half / hollow — because the old green-vs-red
   dots sit at ~1.26:1 for a deuteranope, which is colour-alone encoding (SC 1.4.1). A letter inside
   an 8px dot would just trade that for a 1.4.3 failure, so the dots stay wordless and the strip is
   announced once as a single image. */
CG.FORM5_CLASS = { W:"fd-w", OT:"fd-otl", L:"fd-l" };
CG.form5 = function(res){
  /* the standings exporter hands last5 around as a joined string; never let that render as dots */
  res = Array.isArray(res) ? res : [];
  if (!res.length) return '<span class="form5" aria-hidden="true"></span>';
  return '<span class="form5" role="img" aria-label="Last '+res.length+': '+esc(res.join(" "))+'">'+
    res.map(function(r){ return '<i class="'+(CG.FORM5_CLASS[r]||CG.FORM5_CLASS.L)+'"></i>'; }).join("")+'</span>';
};
CG.playerRoute = function(p){ return "#/player/"+p.id; };
CG.slugTeam = function(code){ return "#/team/"+code; };
CG.moveArrow = function(n){
  if (n>0) return '<span style="color:var(--green);font-weight:600">▲'+n+'</span>';
  if (n<0) return '<span style="color:var(--red);font-weight:600">▼'+(-n)+'</span>';
  return '<span style="color:var(--steel-2)">—</span>';
};
CG.exportCSV = function(name, rows){
  var csv = rows.map(function(r){ return r.map(function(c){
    c = String(c==null?"":c); return /[",\n]/.test(c) ? '"'+c.replace(/"/g,'""')+'"' : c; }).join(","); }).join("\n");
  var a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv],{type:"text/csv"}));
  a.download = name; a.click(); URL.revokeObjectURL(a.href);
  CG.toast("Exported "+name, "ok");
};
/* v3.12 — CG.sortTable is gone. It bound click-to-sort to th.sortable and was wired up in exactly
   ONE place (Stat Central), while nine headers on the Team HQ roster table carried class="sortable"
   and did nothing at all, because nobody ever called it for that table. Every .tbl on the site is
   now sorted by CG.tableFilters in part_live.js, which needs no per-view wiring, sorts a position
   column in rink order, keeps section separators in place and honours the same data-v override
   this function used. The class="sortable" left in the markup is harmless and now finally works. */
/* ---------- notifications ---------- */
CG.baseNotifs = function(){
  var r = CG.role(), lg = CG.lg, n = [];
  if (r==="guest") return n;
  var feat = lg.tonight.find(function(g){ return g.feature; });
  if (lg.tonight.length) n.push({ id:"n-codes", t:CG.now()-2*3600000, icon:"code",
    title:"Game night — codes at T-30", body:"Tonight's private lobby codes go live on the matchup pages 30 minutes before the night's first game, to the two clubs in each game.", route: feat ? "#/matchup/"+feat.id : "#/schedule" });
  /* nothing to submit against until a game week exists — and with no deadline there is no date to
     put in the body, so the whole notification is withheld rather than shown half-empty */
  if (CG.WEEK8.open) n.push({ id:"n-avail", t:CG.now()-24*3600000, icon:"cal",
    title:CG.WEEK8.label+" availability is open", body:"Submit before "+CG.fmtFull(CG.WEEK8.deadline)+" (Rule 5.1).", route:"#/hub/availability" });
  if (lg.results.length) n.push({ id:"n-rank", t:CG.now()-12*3600000, icon:"chart",
    title:"Power rankings updated", body:"Recomputed from the latest finals.", route:"#/rankings" });
  var me = CG.me();
  var myGame = me && lg.tonight.find(function(g){ return g.home===me.team || g.away===me.team; });
  if (r==="member" && myGame){
    var opp = myGame.home===me.team ? myGame.away : myGame.home;
    var starting = Object.values(CG.plannedLineup(myGame, me.team)).indexOf(me.id)>=0;
    n.push({ id:"n-line", t:Date.parse("2026-07-15T18:05:00-04:00"), icon:"users",
      title: starting ? "You're in tonight's lineup" : "Tonight's lineup is posted",
      body: CG.TEAM[me.team].name+" vs "+CG.TEAM[opp].name+" — "+(starting?("starting "+CG.POS_NAME[me.pos]):"you're a scratch")+". Puck drop "+CG.fmtTime(myGame.at)+".",
      route:"#/hub" });
  }
  if (r==="mgmt" && myGame) n.push({ id:"n-lu", t:Date.parse("2026-07-15T17:30:00-04:00"), icon:"flag",
    title:"Lineup lock at "+CG.fmtTime(myGame.at-30*60000), body:"Submit tonight's lineup before the 30-minute lock (Rule 5.3).", route:"#/hub/lineup" });
  if (r==="staff" || r==="commish"){
    var openCases = CG.visibleComplaints().filter(function(c){ return c.status!=="Resolved"; }).length;
    if (openCases) n.push({ id:"n-case", t:CG.now()-3600000, icon:"flag",
      title: openCases+" open case"+(openCases===1?"":"s")+" in the league office", body:"Complaints and requests waiting on review.", route: r==="commish"?"#/admin/complaints":"#/hub/complaints" });
  }
  if (r==="commish" && lg.tonight.length) n.push({ id:"n-res", t:CG.now()-3600000, icon:"gear",
    title:"Tonight's finals import automatically", body:"EA stats writes scores + box scores after each game — check the EA stats panel if one hasn't landed.", route:"#/admin/eastats" });
  var extra = (CG.store.get("notifs")[r]||[]);
  return extra.concat(n).sort(function(a,b){ return b.t-a.t; });
};
CG.pushNotif = function(icon, title, body, route){
  var all = CG.store.get("notifs"); var r = CG.role();
  (all[r] = all[r]||[]).unshift({ id:"nx"+Date.now(), t:CG.now(), icon:icon, title:title, body:body, route:route });
  CG.store.set("notifs", all);
};
CG.unreadCount = function(){
  var read = CG.store.get("read");
  return CG.baseNotifs().filter(function(n){ return !read[n.id]; }).length;
};

/* ---------- chrome: demo bar, ticker, masthead, footer ---------- */
/* top-level links stay for the everyday pages; everything else lives in two
   grouped dropdowns so the bar keeps breathing room as sections grow */
/* Forums came out of the primary nav 2026-08-19: five boards, four threads and ZERO posts in the
   site's whole life, against 255 people talking daily in Discord. A top-level slot advertising an
   empty room reads as an abandoned league. The ROUTE stays, so every existing link still resolves
   and nothing 404s — it is simply no longer one of the four things the masthead points at. */
CG.NAV = [
  ["Home","#/home"],["Schedule","#/schedule"],["Standings","#/standings"]
];
CG.NAV_GROUPS = [
  ["Clubs & Players", [
    ["Teams","#/teams","grid"],["Players","#/players","users"],
    ["Stats","#/stats","chart"],["Awards","#/awards","trophy"]
  ]],
  ["League Office", [
    ["News","#/news","msg"],["Rulebook","#/rulebook","db"],
    ["Apply — own a club","#/owner","shield"],["Apply — join the staff","#/staffapply","flag"]
  ]]
];
/* Does the signed-in user run a club (Owner / GM / AGM)? Independent of their
   league role — a commissioner or staff member can also own a club. */
CG.managesClub = function(){
  var me = CG.me();
  if (me && me.mgmt) return true;
  var uid = (CG.auth && CG.auth.user && CG.auth.user.id) || (me && me.id);
  if (!uid) return false;
  return (CG.TEAMS||[]).some(function(t){ return t.owner===uid || t.gm===uid || t.agm===uid; });
};
/* Every signed-in member always gets "My Hub" (the normal player hub). Every extra
   hat adds its own tab to the RIGHT of it — the tabs are ADDITIVE, not either/or,
   so a commissioner who also owns a club sees My Hub · Team HQ · Control Center. */
CG.hubTabs = function(){
  var r = CG.role();
  if (r==="guest") return [];
  /* v3.24: each entry carries ?dash=, which is what tells the hub sidebar WHICH dashboard to show.
     Picking one from this menu now changes the whole page, not just where it lands. The href comes
     from CG.hubDashHref so a dashboard opens its own first listed tool rather than a hardcoded
     page a seat may not have access to; the fallbacks keep this working in the prototype build,
     where part6_hub's helpers are present but a seat's permissions are not. */
  var href = function(key, fallback){
    return (CG.hubDashHref && CG.hubDashHref(key)) || fallback;
  };
  var tabs = [["My Hub", href("me","#/hub?dash=me"), "home"]];
  if (r==="mgmt" || CG.managesClub()) tabs.push(["Team HQ", href("club","#/hub/roster?dash=club"), "users"]);
  /* the commissioner is league staff too — the desk is additive, like Team HQ */
  if (r==="staff" || r==="commish") tabs.push(["Staff Desk", href("staff","#/hub/staffdesk?dash=staff"), "flag"]);
  if (r==="commish") tabs.push(["Control Center","#/admin","gear"]);
  return tabs;
};
/* back-compat: first tab (My Hub) for any older callers */
CG.hubLabel = function(){ var t = CG.hubTabs(); return t.length ? t[0] : null; };
/* The "Join the Discord" escape hatch: a signed-in member who is not in the guild (left, or never
   joined) gets a persistent way back in from the account menus. Profiles are never deleted when
   someone leaves the server — the site account stands on its own; this is the road back. */
CG.discordJoinLink = function(){
  if (!(CG.LIVE_MODE && CG.auth && CG.auth.profile && !CG.auth.profile.in_guild)) return null;
  return (CG._siteCfg && CG._siteCfg.discord_invite) || null;
};
CG.renderChrome = function(){
  /* demo bar (prototype only — the live site uses real Discord auth, no seat switcher) */
  var demobar = $("#demobar");
  if (CG.LIVE_MODE){
    if (demobar){ demobar.innerHTML = ""; demobar.style.display = "none"; }
  } else if (demobar){
    demobar.innerHTML = '<div class="shell">'+
      '<b>CHEL GAMING · PROTOTYPE</b><span class="db-lab2">Demo data · simulated Season 1 · demo clock '+CG.fmtFull(CG.now())+'</span>'+
      '<div class="db-roles" role="group" aria-label="Switch demo role">'+
        Object.keys(CG.PERSONAS).map(function(k){
          return '<button data-role="'+k+'" class="'+(CG.role()===k?"on":"")+'">'+CG.PERSONAS[k].label+'</button>';
        }).join("")+
        '<button class="db-reset" data-demo-reset title="Clear everything you changed in this demo">Reset</button>'+
      '</div></div>';
  }
  /* ticker: last night finals + tonight. Guarded: on a failed boot there is no league, and
     dereferencing it here threw — which is why the boot error card was rendering with no
     masthead or nav despite calling renderChrome first. */
  var items = [];
  if (CG.lg && CG.lg.lastNight) CG.lg.lastNight.forEach(function(r){
    var hw = r.score[r.home]>r.score[r.away];
    items.push('<a class="tk-item" href="#/matchup/'+r.id+'"><span class="tk-lab">FINAL'+(r.ot?"/OT":"")+'</span>'+
      '<b class="'+(hw?"win":"")+'">'+r.home+' '+r.score[r.home]+'</b><b class="'+(!hw?"win":"")+'">'+r.away+' '+r.score[r.away]+'</b></a>');
  });
  if (CG.lg && CG.lg.tonight) CG.lg.tonight.forEach(function(g){
    items.push('<a class="tk-item" href="#/matchup/'+g.id+'"><span class="tk-lab" style="color:var(--red)">TONIGHT</span>'+
      '<b>'+g.away+' @ '+g.home+'</b><span class="tk-lab">'+CG.fmtTime(g.at)+'</span></a>');
  });
  /* league leaders strip — every category links to the player */
  var ps = CG.lg.pstats;
  function tkLead(lab, p, val){
    return '<a class="tk-item tk-stat" href="'+CG.playerRoute(p)+'"><span class="tk-lab">'+lab+'</span>'+
      CG.crest(p.team,16)+'<b>'+esc(p.tag)+'</b><span class="tk-val num">'+val+'</span></a>';
  }
  /* v4.08: by the games played in each role (sgp skating, gs in goal), whatever the registered position */
  var skaters = CG.statPlayers(CG.lg).filter(function(p){ return ps[p.id] && ps[p.id].sgp>0; });
  var minGpG = CG.statPlayers(CG.lg).filter(function(p){ return ps[p.id] && ps[p.id].gs>=3; });
  var ptsL = CG.skaterLeaders(CG.lg,"p")[0];
  var gL   = CG.skaterLeaders(CG.lg,"g")[0];
  var aL   = CG.skaterLeaders(CG.lg,"a")[0];
  var pmL  = skaters.slice().sort(function(a,b){ return ps[b.id].pm-ps[a.id].pm; })[0];
  var svL  = CG.goalieLeaders(CG.lg)[0];
  var gaaL = minGpG.slice().sort(function(a,b){ return ps[a.id].ga/ps[a.id].gs - ps[b.id].ga/ps[b.id].gs; })[0];
  if (ptsL) items.push(tkLead("POINTS", ptsL, ps[ptsL.id].p+" PTS"));
  if (gL)   items.push(tkLead("GOALS", gL, ps[gL.id].g+" G"));
  if (aL)   items.push(tkLead("ASSISTS", aL, ps[aL.id].a+" A"));
  if (svL)  items.push(tkLead("SV%", svL, (ps[svL.id].sv/Math.max(1,ps[svL.id].sa)).toFixed(3).replace(/^0/,"")));
  if (gaaL) items.push(tkLead("GAA", gaaL, (ps[gaaL.id].ga/ps[gaaL.id].gs).toFixed(2)));
  if (pmL)  items.push(tkLead("+/-", pmL, (ps[pmL.id].pm>0?"+":"")+ps[pmL.id].pm));
  /* pre-season / empty ticker: show the opening slate instead of a blank bar */
  if (!items.length){
    CG.lg.schedule.filter(function(g){ return g.at>CG.now(); }).sort(function(a,b){ return a.at-b.at; }).slice(0,8).forEach(function(g){
      items.push('<a class="tk-item" href="#/matchup/'+g.id+'"><span class="tk-lab">'+CG.fmtDay(g.at).toUpperCase()+'</span>'+
        '<b>'+g.away+' @ '+g.home+'</b><span class="tk-lab">'+CG.fmtTime(g.at)+'</span></a>');
    });
    if (!items.length){
      /* No games or leaders yet — carry the season's real milestones so the ticker reads like a
         broadcast strip, not one sentence repeated (the track duplicates its items to scroll). */
      var sN = CG.SEASON || {};
      /* the sign-up line belongs to the season TAKING sign-ups, which during the playoffs is the next one */
      var sR = (CG.regSeason && CG.regSeason()) || sN;
      items.push('<span class="tk-item"><span class="tk-lab">'+esc(String(sN.name||"Season").toUpperCase())+'</span><b>'+(sN.number===1?"The inaugural season":"Up next")+'</b></span>');
      if (sR.registration_deadline && !CG.isRegisteredNow()) items.push('<a class="tk-item" href="#/register"><span class="tk-lab">SIGN UP BY</span><b>'+CG.fmtFull(Date.parse(sR.registration_deadline))+'</b></a>');
      if (sN.draft_at) items.push('<span class="tk-item"><span class="tk-lab">DRAFT</span><b>'+CG.fmtDate(sN.draft_at)+'</b></span>');
      if (sN.starts_at) items.push('<a class="tk-item" href="#/schedule"><span class="tk-lab">PUCK DROP</span><b>'+CG.fmtDate(sN.starts_at)+'</b></a>');
    }
  }
  var tk = items.join("");
  $("#ticker").innerHTML = '<div class="tk-track"><div style="display:flex;height:100%">'+tk+'</div><div style="display:flex;height:100%" aria-hidden="true">'+tk+'</div></div>';
  /* masthead */
  var hubTabs = CG.hubTabs();
  var me = CG.me(); var p = CG.persona();
  $("#masthead").innerHTML = '<div class="shell mh">'+
    '<a class="mh-brand" href="#/home" aria-label="Chel Gaming home">'+CG.leagueMark(36)+
      '<span class="wm"><b>CHEL GAMING</b><span>Hockey League</span></span></a>'+
    '<nav class="mh-nav" aria-label="Primary">'+
      CG.navVisible().map(function(n){ return '<a href="'+n[1]+'" data-navlink>'+n[0]+'</a>'; }).join("")+
      (CG.NAV_GROUPS||[]).map(function(g,gi){
        return '<div class="mh-dd"><a href="'+g[1][0][1]+'" data-dd="navg'+gi+'" aria-haspopup="true" aria-expanded="false">'+g[0]+CG.ic("down",11)+'</a>'+
          '<div class="pop" id="pop-navg'+gi+'" hidden>'+g[1].map(function(n){
            return '<a class="pop-item" href="'+n[1]+'">'+CG.ic(n[2]||"home",16)+n[0]+'</a>';
          }).join("")+'</div></div>';
      }).join("")+
      (hubTabs.length>1
        /* several hats: one compact "Dashboards" dropdown keeps the bar breathable */
        ? '<div class="mh-dd"><a href="'+hubTabs[0][1]+'" id="ddDash" data-dd="dash" aria-haspopup="true" aria-expanded="false">Dashboards'+CG.ic("down",11)+'</a>'+
          '<div class="pop" id="ddDashPop" hidden>'+hubTabs.map(function(h){
            return '<a class="pop-item" href="'+h[1]+'">'+CG.ic(h[2]||"home",16)+h[0]+'</a>';
          }).join("")+'</div></div>'
        : hubTabs.map(function(h){ return '<a href="'+h[1]+'" data-navlink>'+h[0]+'</a>'; }).join(""))+
    '</nav>'+
    '<div class="mh-right">'+
      '<button class="icon-btn" id="searchBtn" aria-label="Search (press /)" title="Search ( / )">'+CG.ic("search")+'</button>'+
      (CG.role()!=="guest"
        ? '<button class="icon-btn" id="bellBtn" aria-label="Notifications" style="position:relative">'+CG.ic("bell")+
            (CG.unreadCount()?'<span class="bub">'+CG.unreadCount()+'</span>':"")+'</button>'
        : "")+
      (CG.role()==="guest"
        /* for a guest this button IS the sign-up: Discord OAuth creates the account. "Sign in"
           read as members-only and hid the funnel entry from everyone who hadn't joined yet. */
        /* "with Discord" drops below 520px — at 375 the full label plus the burger overflowed the
           header and gave the whole document a horizontal scrollbar. The glyph carries the meaning
           once the words are gone, so the accessible name stays complete either way. */
        ? '<a class="btn btn-sm" href="#/signin" aria-label="Join with Discord" style="min-height:42px;background:#5865F2;color:#fff">'+CG.DISCORD_GLYPH+'Join<span class="hide-xs"> with Discord</span></a>'
        : '<button class="avatar" id="avBtn" aria-label="Account menu" title="'+esc(p.tag||"")+'">'+CG.avatarHtml()+'</button>')+
      '<button class="icon-btn mh-burger" id="burger" aria-label="Open site menu" aria-controls="mobilenav">'+CG.ic("menu")+'</button>'+
    '</div></div>';
  /* mobile nav */
  /* the mobile menu keeps the desktop's structure — the top-level links, then each nav group under
     its own name, then the dashboards — with search as its first row (v2.49: the phone masthead
     drops the search button to fit; the palette opens from here instead) */
  var mnRow = function(n){ return '<a href="'+n[1]+'">'+n[0]+' <span style="color:var(--chrome)">→</span></a>'; };
  var mnv = $("#mobilenav");
  mnv.setAttribute("role","dialog"); mnv.setAttribute("aria-label","Site menu"); mnv.setAttribute("aria-modal","true");
  mnv.innerHTML = '<div class="mn-h">'+CG.leagueMark(34)+
    '<button class="icon-btn" data-mn-close aria-label="Close menu" style="border-color:#39434B;background:transparent;color:#fff">'+CG.ic("x")+'</button></div>'+
    '<button class="mn-search" type="button" data-mn-search>'+CG.ic("search",16)+'Search the league…</button>'+
    '<div class="mn-g">League</div>'+CG.navVisible().map(mnRow).join("")+
    (CG.NAV_GROUPS||[]).map(function(g){ return '<div class="mn-g">'+esc(g[0])+'</div>'+g[1].map(mnRow).join(""); }).join("")+
    (hubTabs.length ? '<div class="mn-g">Dashboards</div>'+hubTabs.map(mnRow).join("") : "")+
    '<div class="mn-g">Account</div>'+
    (CG.role()==="guest" ? '<a href="#/signin">Sign in</a>' :
      (CG.LIVE_MODE?'<a href="#/hub/messages">Messages</a>':"")+
      (CG.discordJoinLink&&CG.discordJoinLink()?'<a href="'+esc(CG.discordJoinLink())+'" target="_blank" rel="noopener">Join the Discord <span style="color:var(--chrome)">→</span></a>':"")+
      '<a href="#/hub/notifications">Notifications</a><a href="#/hub/settings">Settings</a>'+
      (CG.LIVE_MODE ? (CG.role()==="commish"?'<a href="#/admin">Control Center</a>':"")+'<a href="#/signin">Account</a>'
                    : '<a href="#/signin">Switch role</a>'));
  /* footer */
  $("#sitefoot").innerHTML = '<div class="shell">'+
    '<div class="ft-top">'+
      '<div>'+CG.leagueMark(40)+'<p style="margin-top:14px;max-width:30ch;font-size:13.5px;color:var(--on-ink-dim)">The competitive home of 6v6 EA Sports NHL 27. Run by players, for players — since Season 1.</p>'+
      (CG.LIVE_MODE?'</div>':'<div style="margin-top:16px"><span class="protopill"><span class="live-dot"></span>Prototype — demo data, not the live site</span></div></div>')+
      '<div><h4>League</h4><a class="fl" href="#/schedule">Schedule</a><a class="fl" href="#/standings">Standings</a><a class="fl" href="#/rankings">Power Rankings</a><a class="fl" href="#/awards">Awards</a></div>'+
      '<div><h4>Clubs & Players</h4><a class="fl" href="#/teams">All Clubs</a><a class="fl" href="#/players">Player Directory</a><a class="fl" href="#/stats">Stat Central</a></div>'+
      '<div><h4>League Office</h4><a class="fl" href="#/news">News</a><a class="fl" href="#/rulebook">Rulebook</a><a class="fl" href="#/brand">Brand</a><a class="fl" href="#/hub/complaints">Complaints</a>'+
        /* the only registration entry points were both on the homepage; the footer is on every page */
        (CG.SEASON && CG.SEASON.registration_open && !CG.isRegisteredNow() ? '<a class="fl" href="#/register">Register to play</a>' : "")+
        '<a class="fl" href="#/owner">Apply — own a club</a><a class="fl" href="#/staffapply">Apply — join the staff</a>'+'</div>'+
      '<div><h4>Account</h4>'+(CG.role()==="guest"?'<a class="fl" href="#/signin">Sign in</a>':'<a class="fl" href="#/hub">Dashboard</a><a class="fl" href="#/hub/settings">Settings</a>')+(CG.LIVE_MODE?'':'<a class="fl" href="#/signin">Switch demo role</a>')+'</div>'+
    '</div>'+
    '<div class="ft-base"><span>© '+CG.seasonYear()+' Chel Gaming Hockey League · '+esc(CG.seasonTag())+'</span><span><a href="#/legal" style="color:inherit">Terms &amp; Privacy</a> · All times Eastern</span></div>'+
  '</div>';
  CG.markActiveNav();
};
CG.markActiveNav = function(){
  var h = location.hash || "#/home";
  /* v4.54 (review): the route alone, so a page whose address carries ?season=1 (or any parameter) still lights its item */
  var routeOf = function(x){ return String(x || "").replace(/^#\/?/, "").split(/[\/?]/)[0]; };
  var base = routeOf(h);
  $$("#masthead [data-navlink]").forEach(function(a){
    a.classList.toggle("on", routeOf(a.getAttribute("href"))===base);
  });
  /* every dropdown trigger lights up when one of its destinations is active */
  $$("#masthead .mh-dd").forEach(function(dd){
    var trig = dd.querySelector("[data-dd]");
    if (!trig) return;
    var active = Array.prototype.some.call(dd.querySelectorAll(".pop a"), function(a){
      return routeOf(a.getAttribute("href"))===base;
    });
    trig.classList.toggle("on", active);
  });
};
CG.closeNavPops = function(){
  $$("#masthead .mh-dd").forEach(function(dd){
    var pop = dd.querySelector(".pop"), trig = dd.querySelector("[data-dd]");
    if (pop && !pop.hidden){ pop.hidden = true; if (trig) trig.setAttribute("aria-expanded","false"); }
  });
};
CG.closeDashPop = function(){ CG.closeNavPops(); }; /* back-compat alias */

/* ---------- carousel component ---------- */
CG.carousel = function(rootSel, slides, opts){
  var root = $(rootSel); if (!root || !slides.length) return;
  var idx = 0, timer = null, reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var interval = (opts&&opts.interval)||7000;
  root.innerHTML = '<div class="caro-track">'+
      slides.map(function(s,i){ return '<div class="slide'+(i===0?" on":"")+'" role="group" aria-roledescription="slide" aria-label="Slide '+(i+1)+' of '+slides.length+'">'+s+'</div>'; }).join("")+
    '</div>'+
    '<div class="caro-ctl">'+
      '<div class="caro-dots" role="tablist" aria-label="Slides">'+slides.map(function(_,i){
        return '<button role="tab" aria-selected="'+(i===0)+'" aria-label="Go to slide '+(i+1)+'" data-dot="'+i+'" class="'+(i===0?"on":"")+'"></button>'; }).join("")+'</div>'+
      '<button class="caro-btn" data-prev aria-label="Previous slide">'+CG.ic("back",16)+'</button>'+
      '<button class="caro-btn" data-next aria-label="Next slide">'+CG.ic("arrow",16)+'</button>'+
    '</div>';
  root.setAttribute("tabindex","0");
  root.setAttribute("aria-roledescription","carousel");
  function go(n){
    idx = (n+slides.length)%slides.length;
    $$(".slide",root).forEach(function(el,i){ el.classList.toggle("on", i===idx); });
    $$("[data-dot]",root).forEach(function(d,i){ d.classList.toggle("on", i===idx); d.setAttribute("aria-selected", i===idx); });
  }
  function play(){ if (reduced) return; stop(); timer = setInterval(function(){ go(idx+1); }, interval); }
  function stop(){ if (timer){ clearInterval(timer); timer=null; } }
  root.addEventListener("click", function(e){
    if (e.target.closest("[data-prev]")){ go(idx-1); play(); }
    if (e.target.closest("[data-next]")){ go(idx+1); play(); }
    var d = e.target.closest("[data-dot]"); if (d){ go(+d.getAttribute("data-dot")); play(); }
  });
  root.addEventListener("keydown", function(e){
    if (e.key==="ArrowLeft"){ e.preventDefault(); go(idx-1); }
    if (e.key==="ArrowRight"){ e.preventDefault(); go(idx+1); }
  });
  root.addEventListener("mouseenter", stop); root.addEventListener("mouseleave", play);
  root.addEventListener("focusin", stop);   root.addEventListener("focusout", play);
  var tx = null;
  root.addEventListener("touchstart", function(e){ tx = e.touches[0].clientX; stop(); }, {passive:true});
  root.addEventListener("touchend", function(e){
    if (tx==null) return;
    var dx = e.changedTouches[0].clientX - tx;
    if (Math.abs(dx)>44) go(idx + (dx<0?1:-1));
    tx = null; play();
  }, {passive:true});
  play();
};

/* ---------- global search ---------- */
CG.searchIndex = function(){
  var lg = CG.lg, ix = [];
  ix.push({ cat:"Pages", label:"Brand & identity", sub:"Logos, color, type, and voice", route:"#/brand", key:"brand identity logo logos color colour typography font voice guidelines press kit" });
  ix.push({ cat:"Pages", label:"The draft room", sub:"Watch every pick live on draft night", route:"#/draft", key:"draft room draft night picks live board watch spectate" });
  /* v4.72: the pickup import page is not offered in search; only the LFG bot's lobby rooms link it
     (commissioner, 2026-11-30: "The only place a link to that page should be displayed is in the automated discord messages to custom Pickup Game lobby channels") */
  lg.players.forEach(function(p){
    ix.push({ cat:"Players", label:p.tag, sub:CG.TEAM[p.team].name+" · "+p.pos, route:CG.playerRoute(p), key:p.tag.toLowerCase() });
  });
  /* every other signed-in account is searchable too — a signed-up player waiting on the draft is
     exactly who people go looking for. Their pool state stands in for a club. */
  (function(){
    var rostered = {}; lg.players.forEach(function(p){ rostered[p.id]=1; });
    ((lg._profilesRaw)||[]).forEach(function(pr){
      if (rostered[pr.id] || pr.banned) return;
      var tag = pr.gamertag || pr.display_name; if (!tag) return;
      var st = CG.poolState ? CG.poolState(pr.id).label : "Signed in";
      ix.push({ cat:"Players", label:tag, sub:st, route:"#/player/"+pr.id, key:tag.toLowerCase() });
    });
  })();
  CG.TEAMS.forEach(function(t){
    ix.push({ cat:"Teams", label:t.name, sub:t.div+" Division · "+t.city, route:CG.slugTeam(t.code), key:(t.name+" "+t.code).toLowerCase() });
  });
  CG.CONTENT.articles.forEach(function(a){
    ix.push({ cat:"News", label:a.title, sub:a.category, route:"#/article/"+a.slug, key:(a.title+" "+a.tags.join(" ")).toLowerCase() });
  });
  CG.CONTENT.rulebook.chapters.forEach(function(ch){
    ch.sections.forEach(function(s){
      ix.push({ cat:"Rulebook", label:"Rule "+s.id+" — "+s.title, sub:"Chapter "+ch.num+": "+ch.title, route:"#/rulebook?rule="+s.id, key:(s.id+" "+s.title+" "+ch.title).toLowerCase() });
    });
  });
  lg.schedule.forEach(function(g){
    var done = (lg.allResults||lg.results).some(function(r){ return r.id===g.id; });
    ix.push({ cat:"Games", label:CG.TEAM[g.away].name+" @ "+CG.TEAM[g.home].name,
      sub:(g.stage==="preseason"?"Pre-season week ":g.stage==="playoff"?"Playoff week ":"Week ")+g.week+" · "+CG.fmtDay(g.at)+(done?" · Final":""), route:"#/matchup/"+g.id,
      key:(CG.TEAM[g.away].name+" "+CG.TEAM[g.home].name+" week "+g.week).toLowerCase() });
  });
  return ix;
};
CG.fuzzy = function(hay, q){
  if (hay.indexOf(q)>=0) return 2;
  /* light typo tolerance: all chars in order */
  var i=0; for (var c of q){ i = hay.indexOf(c, i); if (i<0) return 0; i++; }
  return 1;
};
CG.openPalette = function(){
  if ($("#palette")) return;
  var el = document.createElement("div");
  el.id = "palette"; el.className="open";
  el.innerHTML = '<div class="pal-bg" data-close></div><div class="pal" role="dialog" aria-modal="true" aria-label="Search">'+
    '<input id="palIn" type="search" placeholder="Search players, teams, games, news, rules…" autocomplete="off" aria-label="Search query">'+
    '<div class="pal-res" id="palRes"></div>'+
    '<div class="pal-foot"><span><kbd>↑↓</kbd> navigate</span><span><kbd>↵</kbd> open</span><span><kbd>esc</kbd> close</span></div></div>';
  document.body.appendChild(el);
  var ix = CG.searchIndex(), sel = 0, results = [];
  function paint(){
    var box = $("#palRes");
    if (!results.length){
      var recent = CG.store.get("recentSearch");
      box.innerHTML = recent.length
        ? '<div class="pal-group">Recent</div>'+recent.map(function(r,i){
            return '<button class="pal-item'+(i===sel?" on":"")+'" data-i="'+i+'" data-route="'+esc(r.route)+'">'+CG.ic("clock",14)+esc(r.label)+'</button>'; }).join("")
        : '<div class="empty" style="padding:26px"><b>Search the league</b><p>Players, clubs, games, news stories, and rulebook sections.</p></div>';
      results = recent.map(function(r){ return { route:r.route, label:r.label }; });
      return;
    }
    var byCat = {};
    results.forEach(function(r){ (byCat[r.cat]=byCat[r.cat]||[]).push(r); });
    var i = 0;
    box.innerHTML = Object.keys(byCat).map(function(cat){
      return '<div class="pal-group">'+cat+'</div>'+byCat[cat].map(function(r){
        var cur = i++;
        return '<button class="pal-item'+(cur===sel?" on":"")+'" data-i="'+cur+'" data-route="'+esc(r.route)+'" data-label="'+esc(r.label)+'">'+
          '<span>'+r.hl+'</span><span class="pi-meta">'+esc(r.sub)+'</span></button>';
      }).join("");
    }).join("");
    var on = $(".pal-item.on"); if (on) on.scrollIntoView({block:"nearest"});
  }
  function run(q){
    q = q.trim().toLowerCase(); sel = 0;
    if (!q){ results = []; paint(); return; }
    results = ix.map(function(r){ return Object.assign({score:CG.fuzzy(r.key,q)},r); })
      .filter(function(r){ return r.score>0; })
      .sort(function(a,b){ return b.score-a.score; }).slice(0,14)
      .map(function(r){
        var pos = r.label.toLowerCase().indexOf(q);
        r.hl = pos>=0
          ? esc(r.label.slice(0,pos))+"<mark>"+esc(r.label.slice(pos,pos+q.length))+"</mark>"+esc(r.label.slice(pos+q.length))
          : esc(r.label);
        return r;
      });
    /* flatten order = category walk order used in paint */
    var byCat = {}; results.forEach(function(r){ (byCat[r.cat]=byCat[r.cat]||[]).push(r); });
    results = Object.keys(byCat).reduce(function(acc,c){ return acc.concat(byCat[c]); },[]);
    paint();
  }
  function open(route, label){
    if (label){
      var rec = CG.store.get("recentSearch").filter(function(r){ return r.route!==route; });
      rec.unshift({route:route,label:label}); CG.store.set("recentSearch", rec.slice(0,5));
    }
    close(); location.hash = route;
  }
  function close(){ el.remove(); }
  el.addEventListener("click", function(e){
    if (e.target.closest("[data-close]")) close();
    var it = e.target.closest(".pal-item"); if (it) open(it.getAttribute("data-route"), it.getAttribute("data-label"));
  });
  $("#palIn").addEventListener("input", function(){ run(this.value); });
  $("#palIn").addEventListener("keydown", function(e){
    var n = $$(".pal-item").length;
    if (e.key==="ArrowDown"){ e.preventDefault(); sel=Math.min(n-1,sel+1); paint(); }
    if (e.key==="ArrowUp"){ e.preventDefault(); sel=Math.max(0,sel-1); paint(); }
    if (e.key==="Enter"){ var on=$(".pal-item.on")||$$(".pal-item")[0]; if (on) open(on.getAttribute("data-route"), on.getAttribute("data-label")); }
    if (e.key==="Escape") close();
  });
  paint(); $("#palIn").focus();
};

/* ---------- notifications panel ---------- */
CG.openBell = function(){
  var read = CG.store.get("read");
  var list = CG.baseNotifs();
  CG.drawer("Notifications",
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px">'+
      '<span class="caption">'+list.filter(function(n){return !read[n.id];}).length+' unread</span>'+
      '<span style="display:flex;gap:6px">'+
        (CG.sound ? '<button class="btn btn-ghost btn-sm" id="soundToggle" title="Play a sound for new alerts and messages" aria-pressed="'+(CG.sound.isOn()?"true":"false")+'">'+
          CG.ic(CG.sound.isOn()?"sound":"mute",15)+(CG.sound.isOn()?"Sound on":"Muted")+'</button>' : '')+
        '<button class="btn btn-ghost btn-sm" id="markAll">Mark all as read</button></span></div>'+
    '<div class="card">'+ (list.length ? list.map(function(n){
      return '<div class="notif'+(read[n.id]?"":" unread")+'" data-notif="'+n.id+'" data-route="'+esc(n.route||"")+'">'+
        '<span class="nf-ic">'+CG.ic(n.icon||"bell",16)+'</span>'+
        '<span style="min-width:0"><b>'+esc(n.title)+'</b><p>'+esc(n.body)+'</p></span>'+
        '<span class="nf-t">'+CG.fmtDay(n.t)+'</span></div>';
    }).join("") : '<div class="empty"><b>All caught up</b><p>League alerts land here — codes, lineups, rulings, and deadlines.</p></div>')+'</div>');
  $("#markAll").addEventListener("click", function(){
    var r = CG.store.get("read");
    list.forEach(function(n){ r[n.id]=true; });
    CG.store.set("read", r); CG.closeOverlay(); CG.renderChrome();
  });
  var st = $("#soundToggle");
  if (st) st.addEventListener("click", function(){
    var on = CG.sound.toggle();   /* plays a sample chime when turning on */
    this.setAttribute("aria-pressed", on?"true":"false");
    this.innerHTML = CG.ic(on?"sound":"mute",15)+(on?"Sound on":"Muted");
    CG.toast(on?"Notification sound on":"Notification sound muted","ok");
  });
};

/* ---------- router ---------- */
CG.ROUTES = {};  /* filled by page files: CG.ROUTES.home = fn(param) -> html; CG.AFTER.home = fn(param) */
CG.AFTER = {};

/* Document titles. This is a hash-routed SPA, so nothing updates the title for free — without
   this every one of the 26 routes shares the boot title, which breaks browser history, bookmarks,
   tab-switching, and the page announcement most screen readers make on navigation.
   These constants are the fallback on purpose: reading document.title to seed a default would
   pick up whatever the PREVIOUS route left behind (or a clobbered value) rather than the truth. */
CG.SITE_TITLE = "Chel Gaming Hockey League";
CG.HOME_TITLE = "Chel Gaming Hockey League — Competitive 6v6 EA NHL";
CG.ROUTE_TITLES = {
  standings:  "Standings",
  schedule:   "Schedule",
  rankings:   "Power Rankings",
  stats:      "Stat Central",
  awards:     "Awards",
  teams:      "All Clubs",
  team:       "Club",
  players:    "Player Directory",
  player:     "Player",
  matchup:    "Matchup",
  pickup:     "Drop-in game",
  "drop-in":  "Drop-in game",   /* v4.78: one name, drop-in (commissioner, 2026-12-01: "yes rename everything") */
  news:       "News",
  article:    "News",
  forums:     "Forums",
  forum:      "Forums",
  thread:     "Forum thread",
  rulebook:   "Rulebook",
  draft:      "Draft Room",
  register:   "Register to play",
  owner:      "Apply to own a club",
  staffapply: "Apply to join the staff",
  signin:     "Sign in",
  hub:        "My Dashboard",
  admin:      "Control Center",
  messages:   "Messages",
  search:     "Search",
  legal:      "Terms & Privacy",
  brand:      "Brand & identity",
  _404:       "Page not found"
};
/* A rendered <h1> names the actual subject (this club, this player, this headline), so it beats the
   generic map wherever a page has one. Home is the exception: its h1 is a visually-hidden landmark
   heading, and the marketing title is what belongs in the tab. */
CG.pageTitleFor = function(name, root){
  if (name==="home") return CG.HOME_TITLE;
  var h1 = root && root.querySelector("h1");
  var lead = h1 ? h1.textContent.replace(/\s+/g," ").trim() : "";
  /* long article headlines get cut at a word boundary — a tab strip only shows the first few words
     anyway, and a mid-word stub reads like a rendering bug */
  if (lead.length > 70) lead = lead.slice(0,70).replace(/\s+\S*$/,"")+"…";
  if (!lead) lead = CG.ROUTE_TITLES[name] || CG.ROUTE_TITLES._404;
  return lead===CG.SITE_TITLE ? lead : lead+" · "+CG.SITE_TITLE;
};
/* ================================================================
   CG.viz — the chart system.

   One visual language for every chart on the site, modelled on the reference set: a titled card,
   a value in the corner, and the plot beneath it. Bars carry their own labels inside them so the
   chart needs no legend or axis furniture; the emphasised series is solid and the rest is a
   quiet track behind it.

   The reference is violet throughout; these run on the league's ember ramp instead. Everything
   below takes real numbers only — none of these will render a placeholder, and a series with no
   data returns "" so the caller drops the card rather than showing an empty frame.
   ================================================================ */
CG.viz = (function(){
  var esc = function(s){ return String(s == null ? "" : s)
    .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); };
  var num = function(n){ return Number(n).toLocaleString(); };

  /* the shared shell: title, optional sub, optional corner value */
  function card(o){
    o = o || {};
    if (!o.body) return "";
    return '<figure class="vz' + (o.wide ? " vz-wide" : "") + '"' +
        (o.rv === false ? "" : ' data-rv="' + (o.rv || "up") + '"') + '>' +
      '<figcaption class="vz-h">' +
        '<div class="vz-t"><b>' + esc(o.title) + '</b>' +
          (o.sub ? '<span>' + esc(o.sub) + '</span>' : "") + '</div>' +
        (o.value != null ? '<span class="vz-v"' + (o.count ? ' data-to="' + o.value + '"' : "") + '>' +
            (typeof o.value === "number" ? num(o.value) : esc(o.value)) + '</span>' : "") +
      '</figcaption>' + o.body + '</figure>';
  }

  /* Vertical bars. Each column carries its label and value; the series maximum is solid ember and
     the rest sit on a track, so the shape reads without gridlines. */
  function bars(rows, o){
    o = o || {};
    rows = (rows || []).filter(function(r){ return r && isFinite(r.v); });
    if (rows.length < 2) return "";
    var max = rows.reduce(function(m,r){ return Math.max(m, r.v); }, 0) || 1;
    var pick = o.markMin
      ? rows.reduce(function(b,r){ return r.v < b.v ? r : b; }, rows[0])
      : rows.reduce(function(b,r){ return r.v > b.v ? r : b; }, rows[0]);
    /* Past ~16 columns a number on every bar is noise and fixed-width columns overflow the card:
       dense mode drops the per-bar values (each bar keeps a title), thins the tick labels to
       ~8 across the axis, and lets columns shrink. The emphasized max keeps its value — one
       selective label, not thirty. */
    var dense = rows.length > 16, step = Math.ceil(rows.length / 8);
    return '<div class="vz-bars' + (dense ? " vz-dense" : "") + '" style="--n:' + rows.length + '">' + rows.map(function(r, i){
      var on = r === pick;
      var tick = !dense || i === rows.length - 1 || (i % step === 0 && i < rows.length - 2);
      return '<div class="vz-bar' + (on ? " on" : "") + '" style="--i:' + i + '" data-tip="' + esc(r.tip || (r.k + " — " + num(r.v))) + '">' +
        ((!dense || on) ? '<span class="vz-bv">' + num(r.v) + '</span>' : '<span class="vz-bv vz-bv-off"></span>') +
        '<span class="vz-bt"><i style="height:' + Math.max(5, Math.round(100*r.v/max)) + '%"></i></span>' +
        '<span class="vz-bl">' + (tick ? esc(r.k) : "") + '</span></div>';
    }).join("") + '</div>' +
    (o.note ? '<p class="vz-note">' + esc(o.note) + '</p>' : "");
  }

  /* Horizontal bars, sorted, label riding inside the bar the way the reference does. */
  function hbars(rows, o){
    o = o || {};
    rows = (rows || []).filter(function(r){ return r && isFinite(r.v); }).slice();
    if (!rows.length) return "";
    if (o.sort !== false) rows.sort(function(a,b){ return b.v - a.v; });
    var max = rows.reduce(function(m,r){ return Math.max(m, r.v); }, 0) || 1;
    return '<div class="vz-hbars">' + rows.map(function(r, i){
      /* A row carrying its own capacity fills against IT, never the series max: 15 of 30 is half a
         bar, and zero is an empty track (the label sits over the track, so it stays readable).
         Overshoot clamps at full — the value text carries the "35 / 30". Rows without cap keep the
         old scale-to-series-max behavior. */
      var pct = isFinite(r.cap) && r.cap > 0
        ? Math.min(100, Math.round(100*r.v/r.cap))
        : Math.max(6, Math.round(100*r.v/max));
      return '<div class="vz-hb" style="--i:' + i + (r.c ? ';--hb:' + esc(r.c) : "") + '"' +
        ' data-tip="' + esc(r.tip || (r.k + " — " + (o.fmt ? o.fmt(r.v, r) : num(r.v)))) + '">' +
        '<span class="vz-hbt"><i style="width:' + pct + '%"></i>' +
          '<em>' + esc(r.k) + '</em>' +
          /* v4.23: an optional tag at the track's end (the survey results' "Banned now"), text so it is never color alone */
          (r.tag ? '<b class="vz-hbtag">' + esc(r.tag) + '</b>' : "") + '</span>' +
        '<span class="vz-hbv">' + esc(o.fmt ? o.fmt(r.v, r) : num(r.v)) + '</span></div>';
    }).join("") + '</div>' +
    (o.note ? '<p class="vz-note">' + esc(o.note) + '</p>' : "");
  }

  /* Donut. One figure, stated plainly in the middle. */
  function donut(val, total, o){
    o = o || {};
    if (!isFinite(val) || !isFinite(total) || total <= 0) return "";
    var pct = Math.max(0, Math.min(1, val/total));
    var R = 52, C = 2*Math.PI*R;
    return '<div class="vz-donut" data-tip="' + esc(o.tip || (num(val) + " of " + num(total) + " — " + Math.round(pct*100) + "%")) + '">' +
      '<svg viewBox="0 0 128 128" aria-hidden="true" focusable="false">' +
        '<circle class="vz-dtrack" cx="64" cy="64" r="' + R + '"/>' +
        '<circle class="vz-dfill" cx="64" cy="64" r="' + R + '"' +
          ' style="--dash:' + C.toFixed(1) + ';--fill:' + (C*pct).toFixed(1) + '"/>' +
      '</svg>' +
      '<div class="vz-dmid"><b>' + Math.round(pct*100) + '%</b>' +
        (o.label ? '<span>' + esc(o.label) + '</span>' : "") + '</div>' +
    '</div>' +
    (o.note ? '<p class="vz-note">' + esc(o.note) + '</p>' : "");
  }

  /* Area line with a dot per point, the way the reference's gradient chart reads.
     o.line:true suppresses the gradient fill — REQUIRED when o.zero:false clips the baseline:
     an area's filled body claims "this much of the total", which is a lie once the y-axis
     doesn't start at zero. A bare line makes no magnitude claim, so a clipped baseline is
     honest there. */
  function area(points, o){
    o = o || {};
    points = (points || []).filter(function(p){ return p && isFinite(p.v); });
    if (points.length < 3) return "";
    var W = 620, H = 168, P = 10;
    var max = points.reduce(function(m,p){ return Math.max(m, p.v); }, 0) || 1;
    var min = o.zero === false ? points.reduce(function(m,p){ return Math.min(m, p.v); }, max) : 0;
    var span = (max - min) || 1;
    var X = function(i){ return P + (W - P*2) * (points.length<2?0:i/(points.length-1)); };
    var Y = function(v){ return H - P - (H - P*2) * ((v-min)/span); };
    var line = points.map(function(p,i){ return (i?"L":"M") + X(i).toFixed(1) + " " + Y(p.v).toFixed(1); }).join("");
    var fill = line + "L" + X(points.length-1).toFixed(1) + " " + (H-P) + "L" + X(0).toFixed(1) + " " + (H-P) + "Z";
    var dots = points.map(function(p,i){
      /* the visible dot is 3px; the HIT target is 11px and invisible — a tooltip nobody can land
         on is furniture. The pair sits in one <g> so hovering the hit ring swells the dot. */
      var tip = p.tip || (p.k != null ? p.k + " — " + num(p.v) : null);
      return '<g' + (tip ? ' data-tip="' + esc(tip) + '"' : "") + '>' +
        '<circle class="vz-hit" cx="' + X(i).toFixed(1) + '" cy="' + Y(p.v).toFixed(1) + '" r="11"/>' +
        '<circle class="vz-dot" cx="' + X(i).toFixed(1) + '" cy="' + Y(p.v).toFixed(1) + '" r="3" style="--i:' + i + '"/></g>';
    }).join("");
    var uid = "vzg" + (area._n = (area._n||0) + 1);
    return '<div class="vz-area">' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
        (o.line ? "" :
          '<defs><linearGradient id="' + uid + '" x1="0" y1="0" x2="0" y2="1">' +
            '<stop offset="0%" stop-color="var(--em-2)" stop-opacity=".5"/>' +
            '<stop offset="100%" stop-color="var(--em-4)" stop-opacity="0"/></linearGradient></defs>' +
          '<path class="vz-afill" d="' + fill + '" fill="url(#' + uid + ')"/>') +
        '<path class="vz-aline rv-draw" d="' + line + '" fill="none"/>' + dots +
      '</svg>' +
      (o.from || o.to ? '<div class="vz-axis"><span>' + esc(o.from||"") + '</span><span>' + esc(o.to||"") + '</span></div>' : "") +
    '</div>';
  }

  /* Two series in one column, the way the reference stacks a light bar behind a solid one. The
     back bar is the total; the front bar is the part of it that is already taken. */
  function bars2(rows, o){
    o = o || {};
    rows = (rows || []).filter(function(r){ return r && isFinite(r.v); });
    if (rows.length < 2) return "";
    var max = rows.reduce(function(m,r){ return Math.max(m, r.v); }, 0) || 1;
    var pick = rows.reduce(function(b,r){ return r.v < b.v ? r : b; }, rows[0]);
    return '<div class="vz-bars vz-bars2" style="--n:' + rows.length + '">' + rows.map(function(r, i){
      var sub = isFinite(r.s) ? r.s : 0;
      return '<div class="vz-bar' + (o.markMin && r === pick ? " on" : "") + '" style="--i:' + i + '">' +
        '<span class="vz-bv">' + num(r.v) + '</span>' +
        '<span class="vz-bt"><i style="height:' + Math.max(4, Math.round(100*r.v/max)) + '%">' +
          '<b style="height:' + Math.round(100 * (r.v ? sub/r.v : 0)) + '%"></b></i></span>' +
        '<span class="vz-bl">' + esc(r.k) + '</span></div>';
    }).join("") + '</div>' + (o.legend ? legend(o.legend) : "") +
    (o.note ? '<p class="vz-note">' + esc(o.note) + '</p>' : "");
  }

  /* Diverging bars around a zero axis — net gain/loss per period. Direction carries the meaning
     (up = gain, down = loss); green/red only reinforces it, so the polarity survives red-green
     color blindness. Values are labeled with an explicit sign because a short bar next to a tall
     one reads as "small", not as "negative". */
  function dbars(rows, o){
    o = o || {};
    rows = (rows || []).filter(function(r){ return r && isFinite(r.v); });
    if (rows.length < 2) return "";
    var mag = rows.reduce(function(m,r){ return Math.max(m, Math.abs(r.v)); }, 0) || 1;
    var dense = rows.length > 16, step = Math.ceil(rows.length / 8);
    var big = rows.reduce(function(b,r){ return Math.abs(r.v) > Math.abs(b.v) ? r : b; }, rows[0]);
    return '<div class="vz-dbars' + (dense ? " vz-dense" : "") + '" style="--n:' + rows.length + '">' + rows.map(function(r, i){
      var up = r.v > 0 ? Math.max(4, Math.round(100*r.v/mag)) : 0;
      var dn = r.v < 0 ? Math.max(4, Math.round(100*(-r.v)/mag)) : 0;
      var tick = !dense || i === rows.length - 1 || (i % step === 0 && i < rows.length - 2);
      var lbl = (r.v > 0 ? "+" : "") + num(r.v);
      return '<div class="vz-db' + (r.v < 0 ? " neg" : r.v === 0 ? " zero" : "") + '" style="--i:' + i + '"' +
        ' data-tip="' + esc(r.tip || (r.k + " — " + lbl)) + '">' +
        ((!dense || r === big) ? '<span class="vz-bv">' + lbl + '</span>' : '<span class="vz-bv vz-bv-off"></span>') +
        '<span class="vz-dbt">' +
          '<i class="up' + (up ? "" : " nil") + '" style="height:' + up + '%"></i>' +
          '<i class="dn' + (dn ? "" : " nil") + '" style="height:' + dn + '%"></i>' +
        '</span>' +
        '<span class="vz-bl">' + (tick ? esc(r.k) : "") + '</span></div>';
    }).join("") + '</div>' +
    (o.note ? '<p class="vz-note">' + esc(o.note) + '</p>' : "");
  }

  function legend(items){
    return '<div class="vz-leg">' + items.map(function(it){
      return '<span class="vz-lg"><i class="' + esc(it.c || "") + '"></i>' + esc(it.k) + '</span>';
    }).join("") + '</div>';
  }

  /* Heatmap: a grid of cells, intensity by value. The reference uses it for density, which is what
     a per-day count is. */
  function heat(cells, o){
    o = o || {};
    cells = (cells || []).filter(function(c){ return c && isFinite(c.v); });
    if (cells.length < 7) return "";
    var max = cells.reduce(function(m,c){ return Math.max(m, c.v); }, 0) || 1;
    return '<div class="vz-heat" style="--cols:' + (o.cols || 7) + '">' + cells.map(function(c, i){
      var t = c.v / max;
      var lvl = c.v === 0 ? 0 : t > .74 ? 4 : t > .49 ? 3 : t > .24 ? 2 : 1;
      return '<span class="vz-cell l' + lvl + '" style="--i:' + i + '"' +
        ' data-tip="' + esc(c.k + " — " + num(c.v)) + '"></span>';
    }).join("") + '</div>' +
    (o.legend ? legend(o.legend) : "") +
    (o.note ? '<p class="vz-note">' + esc(o.note) + '</p>' : "");
  }

  return { card:card, bars:bars, bars2:bars2, hbars:hbars, donut:donut, area:area,
           dbars:dbars, legend:legend, heat:heat };
})();

/* ---------------- chart tooltips ----------------
   One floating card, one pair of DELEGATED listeners for the whole site — charts are static HTML
   strings that get re-rendered wholesale, so anything bound per-mark would be lost on every
   redraw. Any element carrying data-tip participates, wherever it renders. The card follows the
   cursor, clamped to the viewport, and never intercepts the pointer (pointer-events:none). */
(function(){
  var tip = null;
  function ensure(){
    if (tip && document.body.contains(tip)) return tip;
    tip = document.createElement("div");
    tip.className = "vz-tip";
    tip.setAttribute("role", "tooltip");
    document.body.appendChild(tip);
    return tip;
  }
  function place(e){
    var t = ensure(), pad = 12;
    var w = t.offsetWidth, h = t.offsetHeight;
    var x = e.clientX + pad, y = e.clientY - h - pad;
    if (x + w > innerWidth - 6) x = e.clientX - w - pad;   // flip left at the right edge
    if (y < 6) y = e.clientY + pad;                        // flip below near the top
    t.style.left = Math.max(6, x) + "px";
    t.style.top = Math.max(6, y) + "px";
  }
  document.addEventListener("mouseover", function(e){
    var m = e.target && e.target.closest && e.target.closest("[data-tip]");
    if (!m) return;
    var t = ensure();
    t.textContent = m.getAttribute("data-tip") || "";
    t.classList.add("on");
    place(e);
  });
  document.addEventListener("mousemove", function(e){
    if (!tip || !tip.classList.contains("on")) return;
    if (!(e.target && e.target.closest && e.target.closest("[data-tip]"))){ tip.classList.remove("on"); return; }
    place(e);
  });
  document.addEventListener("mouseout", function(e){
    if (!tip) return;
    var m = e.target && e.target.closest && e.target.closest("[data-tip]");
    if (m && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest("[data-tip]")))
      tip.classList.remove("on");
  });
  /* a route change tears the old marks out from under the card — never strand it visible */
  window.addEventListener("hashchange", function(){ if (tip) tip.classList.remove("on"); });
})();

/* ================================================================
   SCROLL REVEALS

   The safety property first, because it is the whole design: every element is
   VISIBLE by default. The hidden starting state lives only under html.rv-on,
   a class JS adds after it already holds a working IntersectionObserver. So a
   blocked script, an old browser, a hidden tab whose rendering steps never run
   — any of them leaves a complete, readable page instead of a blank one. A
   reveal that hides content and waits for a callback is one suspended observer
   away from an empty homepage; this one cannot be.

   Numbers work the same way: the final figure is already in the markup, and
   countUp only animates toward the value it reads out of the DOM.
   ================================================================ */
CG.countUp = function(el){
  var to = parseFloat(String(el.getAttribute("data-to") || el.textContent).replace(/[^0-9.\-]/g, ""));
  if (!isFinite(to)) return;
  var pre = el.getAttribute("data-pre") || "", suf = el.getAttribute("data-suf") || "";
  var dur = 900 + Math.min(600, Math.abs(to) * 6), t0 = 0;
  var step = function(ts){
    if (!t0) t0 = ts;
    var p = Math.min(1, (ts - t0) / dur);
    var e = 1 - Math.pow(1 - p, 3);                 /* ease out: fast start, settles gently */
    el.textContent = pre + Math.round(to * e).toLocaleString() + suf;
    if (p < 1) requestAnimationFrame(step);
  };
  /* The count starts from inside the first frame, never before it. Zeroing the text up front and
     then waiting for rAF would strand the figure reading "0 Members" in any tab that is not
     rendering — a backgrounded tab suspends rAF, and the reveal watchdog can still fire on its
     timer. Left alone, the element keeps the true number the markup already carries. */
  requestAnimationFrame(step);
};

CG.armReveals = function(root){
  var scope = root || document;
  var els = [].slice.call(scope.querySelectorAll("[data-rv]:not(.rv-in)"));
  if (!els.length) return;
  var reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var show = function(el){
    el.classList.add("rv-in");
    [].forEach.call(el.querySelectorAll(".rv-draw"), function(p){ p.style.strokeDashoffset = "0"; });
    [].forEach.call(el.querySelectorAll("[data-to]"), function(n){
      if (reduced) n.textContent = (n.getAttribute("data-pre")||"") +
        Number(n.getAttribute("data-to")).toLocaleString() + (n.getAttribute("data-suf")||"");
      else CG.countUp(n);
    });
  };
  /* A stroke can only draw itself if it knows its own length, and only the browser knows that.
     Both dash values are set here rather than through a custom property the CSS reads back: that
     indirection resolved to its fallback and left the curve permanently invisible. If this throws
     or never runs, the path keeps its default solid stroke — drawn, not blank. */
  var arm = function(root){
    [].forEach.call(root.querySelectorAll(".rv-draw"), function(path){
      try {
        var len = Math.ceil(path.getTotalLength());
        if (!len) return;
        path.style.strokeDasharray = len;
        path.style.strokeDashoffset = len;
      } catch (e){ /* not laid out yet — leave it drawn */ }
    });
  };
  if (!reduced && window.IntersectionObserver) arm(scope);
  /* no observer, or the visitor asked for less motion: everything on, at once */
  if (reduced || !window.IntersectionObserver){ els.forEach(show); return; }

  document.documentElement.classList.add("rv-on");
  CG._rvSeen = false;

  /* Anything already ON SCREEN at arm time is shown right now, synchronously, without waiting for
     the observer to say so. Every page title goes through CG.pageHead and is therefore above the
     fold on arrival — making it wait on a callback means a pathological tab shows a page with no
     heading for the full 3s watchdog. Measured here instead: no callback, no delay, no dependency.
     The observer still owns everything below the fold, which is the part that genuinely needs it. */
  var vh = window.innerHeight || document.documentElement.clientHeight;
  els.forEach(function(el){
    var r = el.getBoundingClientRect();
    if (r.bottom > 0 && r.top < vh) show(el);
  });
  if (!CG._rvObs){
    CG._rvObs = new IntersectionObserver(function(ents){
      ents.forEach(function(e){
        if (!e.isIntersecting) return;
        CG._rvSeen = true;
        CG._rvObs.unobserve(e.target);
        show(e.target);
      });
    }, { rootMargin: "0px 0px -10% 0px", threshold: 0.12 });
  }
  els.forEach(function(el, i){
    el.style.setProperty("--rv-i", i % 10);         /* stagger resets per group, not per page */
    CG._rvObs.observe(el);
  });
  /* Watchdog: trips ONLY if the observer never reported anything at all, which means the
     mechanism is broken rather than the content merely being below the fold. */
  clearTimeout(CG._rvWatch);
  CG._rvWatch = setTimeout(function(){
    if (CG._rvSeen) return;
    [].slice.call(document.querySelectorAll("[data-rv]:not(.rv-in)")).forEach(show);
  }, 3000);
};

CG.router = function(){
  /* Close the mobile menu on any route change — the Android back button and any programmatic
     navigation swap the page underneath while leaving the overlay open on top of it. */
  if (CG.closeMobileNav) CG.closeMobileNav();
  var h = location.hash || "#/home";
  /* OAuth returns land HERE with a bare fragment (#error=... or #access_token=...) that is not a
     route, and this router used to 404 it — which swallowed Supabase's error message entirely. A
     member whose second Discord account failed to sign in (same email as their first) saw a 404,
     went back, and found their OLD cached session still active: "it keeps logging my old Discord
     in". Route both shapes to the sign-in page instead — errors surface there, successes show a
     completing state until onAuthStateChange lands the session. */
  if (/^#(error|access_token|provider_token|code)=/.test(h) || h.indexOf("error_description=") >= 0){
    var frag = new URLSearchParams(h.slice(1));
    if (frag.get("error") || frag.get("error_description")){
      CG._oauthErr = { code: frag.get("error_code") || frag.get("error") || "sign_in_failed",
                       desc: frag.get("error_description") || "Discord sign-in did not complete." };
    } else {
      CG._oauthPending = true;   /* success fragment: supabase-js is consuming it right now */
    }
    try { history.replaceState(null, "", location.pathname + "#/signin"); } catch(e){}
    h = "#/signin";
  }
  var parts = h.replace(/^#\//,"").split("?")[0].split("/");
  var name = parts[0]||"home", param = parts.slice(1).join("/")||null;
  var qs = {};
  (h.split("?")[1]||"").split("&").forEach(function(kv){ if(!kv)return; var p=kv.split("="); qs[decodeURIComponent(p[0])]=decodeURIComponent(p[1]||""); });
  var fn = CG.ROUTES[name] || CG.ROUTES._404;
  var app = $("#app");
  /* THE LOAD-RACE GUARD. On a fresh page load the auth listener can route before buildLiveLeague
     has assigned CG.lg, and every data-hungry page throws its own flavour of "reading X of
     undefined" — a member who bookmarks #/hub/draft opens a broken page with console errors. One
     guard here covers every route forever: paint the boot screen and let the boot's own completion
     re-route. (bootLive always calls router again once the league is built.) */
  if (CG.LIVE_MODE && !CG.lg && CG.bootScreen && name !== "signin"){
    /* signin is exempt: OAuth errors land on a fresh page as bare fragments and MUST surface
       immediately — that page renders from the fragment alone and needs no league data. */
    /* If the boot FAILED, show the failure and its retry — not a spinner. Navigating after a
       failed boot used to replace the error card with a loading screen that never resolved,
       stranding the member with no way back. */
    app.innerHTML = (CG.LIVE && CG.LIVE.error && CG.bootErrorCard) ? CG.bootErrorCard() : CG.bootScreen();
    if (CG.wireBootRetry) CG.wireBootRetry();
    return;
  }
  /* v4.54: THE SEASON ON SCREEN (CG.seasonViewFor, part_live.js). A page asks for the season it should show: its address,
     else the season its history entry was shown in (Back and Forward return there), else the rules in seasonViewFor. A
     repaint (same address) never changes it, so a live update cannot switch the season under the reader. Until the league
     in memory is that season, the boot screen holds a league page (box scores included) and any page while a switch is
     under way, never the other season's numbers under this one's heading. */
  if (CG.LIVE_MODE && CG.lg && CG.seasonViewFor){
    var _entrySeason = (history.state && history.state.cgSeason != null) ? history.state.cgSeason : null;
    var wantSeason = CG._lastRoutedHash === h ? (CG._viewSeasonId || null) : CG.seasonViewFor(name, qs, param, _entrySeason);
    if (wantSeason !== (CG._viewSeasonId || null)) CG.viewSeason(wantSeason);
    if (CG.SEASON_VIEW_ROUTES[name] ? !CG.viewReady() : !CG.viewSeasonBuilt()){
      CG._lastRoutedHash = null;
      app.innerHTML = CG.viewStalled() ? CG.seasonLoadFailedCard() : CG.bootScreen();
      CG.armViewHold();
      return;
    }
  }
  CG._routeName = name; CG._routeParam = param || null;
  /* v4.54: the league page on screen, so a tab or filter on the same club or player keeps its season (CG.seasonViewFor) */
  CG._viewRoute = CG._viewSeasonId ? name : null;
  CG._viewParam = CG._viewSeasonId ? (param || null) : null;
  /* v4.54 (review): the history entry remembers the season it shows, and a completed season is always in the address, so
     reload, Back, Forward and a copied link show it. replaceState fires no hashchange. */
  if (CG.LIVE_MODE && CG.SEASON_VIEW_ROUTES && CG.SEASON_VIEW_ROUTES[name] && CG.LIVE_SEASON){
    var _onNum = CG._viewSeasonId ? (CG.SEASON && CG.SEASON.number) : CG.LIVE_SEASON.number;
    var _addr = (CG._viewSeasonId && !qs.season) ? CG.carrySeason(h) : h;
    if (_onNum != null && (_addr !== h || !history.state || history.state.cgSeason !== _onNum)){
      try { history.replaceState(Object.assign({}, history.state || {}, { cgSeason: _onNum }), "", location.pathname + location.search + _addr); h = _addr; }
      catch(e){ /* a sandbox refusing replaceState keeps the page as it is */ }
    }
  }
  /* Scroll to top ONLY on a real navigation. Many surfaces call router() as "repaint after a state
     change" — assigning a lineup slot, saving a toggle, a realtime update — and yanking the page
     back to the top on each of those made every edit feel like a reload. Same hash as the previous
     render = a repaint: put the viewport back exactly where it was. */
  var sameRoute = CG._lastRoutedHash === h;
  var keepY = sameRoute ? (window.scrollY || 0) : 0;
  CG._lastRoutedHash = h;
  /* A route that throws must not leave the previous page on screen pretending to be this one —
     the reader would act on a stale page. Render an honest error card instead. */
  var _html;
  try { _html = fn(param, qs); }
  catch(e){
    console.error("route "+name+" failed", e);
    _html = '<section class="sec"><div class="shell"><div class="empty" style="padding:64px 20px">'+
      '<div class="e-art">!</div><b>This page hit an error</b>'+
      '<p>The rest of the site still works. If it keeps happening, tell the league office'+
      ' \u2014 the details are in the browser console.</p>'+
      '<button class="btn btn-ghost" style="margin-top:14px" onclick="location.reload()">Reload</button>'+
      '</div></div></section>';
  }
  /* Only animate a real navigation. The router re-renders in place for every small change —
     a lineup slot, a toggle, a realtime update — and a fresh .pg node replayed the 380ms enter
     animation each time, so routine edits flickered and felt like reloads. */
  app.innerHTML = '<div'+(sameRoute?'':' class="pg"')+'>'+_html+'</div>';
  window.scrollTo({top:keepY, left:0, behavior:"instant"});
  CG.markActiveNav();
  /* a11y: every clickable data-go target is keyboard-reachable */
  $$("#app [data-go]").forEach(function(el){
    if (el.closest("a,button") || el.tagName==="A" || el.tagName==="BUTTON") return;
    if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex","0");
    if (!el.hasAttribute("role")) el.setAttribute("role","link");
  });
  /* A crest morph asked for this render: let the page arrive as if we flew into it. The class is
     removed as soon as the animation ends so it never sticks to a later, ordinary render. */
  if (CG._morphIn){
    CG._morphIn = false;
    app.classList.add("morph-in");
    /* animationend BUBBLES. Without the target check, the first [data-rv] reveal inside the new
       page ends its own animation, bubbles to #app, and strips .morph-in a few ms into a 240ms
       arrival — dropping the page in at 35% opacity. */
    app.addEventListener("animationend", function h(ev){
      if (ev.target !== app) return;
      app.classList.remove("morph-in");
      app.removeEventListener("animationend", h);
    });
    setTimeout(function(){ app.classList.remove("morph-in"); }, 600);
  }
  if (CG.AFTER[name]) CG.AFTER[name](param, qs);
  if (CG._viewSeasonId && CG.carryLinks) CG.carryLinks(app);   /* v4.54: a past season's links name it */
  CG.armReveals(app);                              /* after AFTER: hooks may have injected markup */
  /* must land before focus moves: screen readers read the title when #app takes focus */
  document.title = CG.pageTitleFor(CG.ROUTES[name] ? name : "_404", app);
  app.focus({preventScroll:true});
};

/* Discord avatar URLs rot: members change their avatar and the old hash 404s forever (38 broken
   discs on the users table the day this was written). One capture-phase listener heals every
   avatar the site will ever render — no per-page fixes, no sweep dependency: the failed image
   becomes a quiet initial disc that reads as designed rather than broken. */
document.addEventListener("error", function(e){
  var img = e.target;
  if (!img || img.tagName !== "IMG" || img.__avFell) return;
  if (!/cdn\.discordapp\.com|media\.discordapp\.net/.test(img.src || "")) return;
  img.__avFell = true;
  var label = img.alt || (img.closest("[aria-label]") ? img.closest("[aria-label]").getAttribute("aria-label") : "") ||
    (img.closest("a,tr,div") ? (img.closest("a,tr,div").textContent || "").trim() : "");
  var ch = (label.trim()[0] || "?").toUpperCase();
  var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">' +
    '<circle cx="20" cy="20" r="20" fill="%232A3340"/>' +
    '<text x="20" y="26" text-anchor="middle" font-family="Arial,sans-serif" font-size="17" font-weight="700" fill="%238899A6">' + ch + '</text></svg>';
  img.src = "data:image/svg+xml;utf8," + svg;
}, true);

/* ---------- global event wiring ---------- */
document.addEventListener("keydown", function(e){
  if (e.key==="Escape") CG.closeDashPop();
});
document.addEventListener("click", function(e){
  var t;
  if ((t = e.target.closest("[data-role]")) && t.closest("#demobar")){ CG.setRole(t.getAttribute("data-role")); return; }
  if (e.target.closest("[data-demo-reset]")){ CG.confirm("Reset the demo?","Clears every change you made in this prototype — availability, lineups, entered results, edits.","Reset demo", function(){ CG.store.reset(); }); return; }
  if (e.target.closest("#searchBtn")){ CG.openPalette(); return; }
  if (e.target.closest("#bellBtn")){ CG.openBell(); return; }
  var ddTrig = e.target.closest("[data-dd]");
  if (ddTrig && ddTrig.closest(".mh-dd")){
    e.preventDefault();
    var pop = ddTrig.closest(".mh-dd").querySelector(".pop");
    var wasOpen = pop && !pop.hidden;
    CG.closeNavPops();
    if (pop && !wasOpen){ pop.hidden = false; ddTrig.setAttribute("aria-expanded","true"); }
    return;
  }
  if (e.target.closest(".mh-dd .pop a")){ CG.closeNavPops(); /* fall through: let the link navigate */ }
  else if (!e.target.closest(".mh-dd")) CG.closeNavPops();
  if (e.target.closest("#avBtn")){
    var p = CG.persona();
    CG.drawer("Account", '<div class="pop-h" style="padding:0 0 14px"><span class="avatar">'+CG.avatarHtml()+'</span>'+
      '<div><b style="display:block">'+esc(p.tag||"Guest")+'</b><span class="caption">'+esc(p.who)+'</span></div></div>'+
      '<div class="stack" style="gap:4px">'+
      '<a class="pop-item" href="'+(CG.role()==="commish"?"#/admin":"#/hub")+'" data-close-nav>'+CG.ic("home",16)+(CG.role()==="commish"?"Control Center":"My dashboard")+'</a>'+
      (CG.me()?'<a class="pop-item" href="'+CG.playerRoute(CG.me())+'" data-close-nav>'+CG.ic("user",16)+'My player profile</a>':"")+
      (CG.LIVE_MODE?'<a class="pop-item" href="#/hub/messages" data-close-nav>'+CG.ic("msg",16)+'Messages'+
        (CG.dmUnreadTotal&&CG.dmUnreadTotal()?'<span class="hs-n" style="margin-left:auto">'+CG.dmUnreadTotal()+'</span>':"")+'</a>':"")+
      (CG.discordJoinLink&&CG.discordJoinLink()?'<a class="pop-item" href="'+esc(CG.discordJoinLink())+'" target="_blank" rel="noopener" data-close-nav>'+CG.ic("msg",16)+'Join the Discord</a>':"")+
      '<a class="pop-item" href="#/hub/notifications" data-close-nav>'+CG.ic("bell",16)+'Notifications</a>'+
      '<a class="pop-item" href="#/hub/settings" data-close-nav>'+CG.ic("gear",16)+'Settings</a>'+
      '<div class="pop-sep"></div>'+
      '<a class="pop-item" href="#/signin" data-close-nav data-signout>'+CG.ic("out",16)+'Sign out</a>'+
      '</div>');
    return;
  }
  if (e.target.closest("#burger")){ var mnv=$("#mobilenav"); try { mnv.inert = false; } catch(e2){} mnv.classList.add("open"); mnv.setAttribute("aria-hidden","false"); document.body.style.overflow="hidden"; var fl=$("#mobilenav a"); if (fl) fl.focus(); return; }
  if (e.target.closest("[data-mn-search]")){ CG.closeMobileNav(); CG.openPalette(); return; }
  if (e.target.closest("[data-mn-close]")){ CG.closeMobileNav(); return; }
  if (e.target.closest("#mobilenav a")){ CG.closeMobileNav(); return; }
  if (e.target.closest("[data-signout]")){
    /* the drawer item SAID Sign out but only navigated to #/signin, where the still-signed-in
       page greeted the member by name — on a shared machine that is a real problem */
    CG.closeOverlay();
    if (CG.signOut) CG.signOut();
    return;
  }
  if (e.target.closest("[data-close-nav]")){ CG.closeOverlay(); return; }
  if (e.target.closest("[data-close]")){ CG.closeOverlay(); return; }
  var nf = e.target.closest("[data-notif]");
  if (nf){
    var r = CG.store.get("read"); r[nf.getAttribute("data-notif")]=true; CG.store.set("read", r);
    var route = nf.getAttribute("data-route");
    CG.closeOverlay(); CG.renderChrome();
    if (route){
      if (/^https?:\/\//.test(route)) window.open(route, "_blank", "noopener");  /* e.g. the Discord invite */
      /* Assigning an unchanged hash fires no hashchange, so clicking an alert for the page
         you're already on used to do nothing at all — exactly what happens when a second
         reply lands on the case you have open. Re-render explicitly in that case. */
      else if (location.hash === route){ if (CG.router) CG.router(); }
      else location.hash = route;
    }
    return;
  }
  /* v3.03: a watch link inside a card that is itself a link. It must be checked BEFORE data-go,
     or the card would swallow the click and route to the matchup instead of opening the stream. */
  var tw = e.target.closest("[data-twitch]");
  if (tw){
    e.preventDefault(); e.stopPropagation();
    var h = String(tw.getAttribute("data-twitch") || "")
      .trim().replace(/^@/, "").replace(/^https?:\/\/(www\.)?twitch\.tv\//i, "").split(/[/?#]/)[0];
    if (h) window.open("https://twitch.tv/" + encodeURIComponent(h), "_blank", "noopener");
    return;
  }
  var go = e.target.closest("[data-go]");
  if (go){ location.hash = CG.carrySeason(go.getAttribute("data-go")); return; }
});
/* v4.54: a link pressed on a page of a completed season opens the next league page in that season (CG.carrySeason). Capture
   phase, so the address is rewritten before the browser follows it. The router also rewrites the page's links as it draws
   them (CG.carryLinks), so a copied link, a new tab and a middle click carry it too; this catches links added after. */
document.addEventListener("click", function(e){
  if (!CG._viewSeasonId) return;
  var a = e.target.closest && e.target.closest('#app a[href^="#/"]');   /* the page's links; the site's own menus are not the season's */
  if (!a) return;
  var h = a.getAttribute("href"), c = CG.carrySeason(h);
  if (c !== h) a.setAttribute("href", c);
}, true);
document.addEventListener("keydown", function(e){
  if (e.key==="/" && !e.target.closest("input,textarea,select")){ e.preventDefault(); CG.openPalette(); }
  if (e.key==="Escape"){ CG.closeOverlay(); var pal=$("#palette"); if (pal) pal.remove(); CG.closeMobileNav(); }
  /* a watch chip announces itself as a link, so it has to behave like one on the keyboard */
  if ((e.key==="Enter"||e.key===" ") && e.target.getAttribute && e.target.getAttribute("data-twitch")){
    e.preventDefault(); e.stopPropagation(); e.target.click(); return;
  }
  /* keyboard activation for data-go rows/cards */
  if ((e.key==="Enter"||e.key===" ") && e.target.getAttribute && e.target.getAttribute("data-go") && !e.target.closest("a,button,input,select,textarea")){
    e.preventDefault(); location.hash = CG.carrySeason(e.target.getAttribute("data-go"));
  }
  /* focus trap inside open modal/drawer */
  if (e.key==="Tab"){
    var ov = $("#overlay-root .modal, #overlay-root .drawer");
    if (ov){
      var f = $$("a[href],button:not([disabled]),input,select,textarea,[tabindex='0']", ov)
        .filter(function(x){ return x.offsetParent!==null; });
      if (f.length){
        var first=f[0], last=f[f.length-1];
        if (e.shiftKey && document.activeElement===first){ e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement===last){ e.preventDefault(); first.focus(); }
        else if (!ov.contains(document.activeElement)){ e.preventDefault(); first.focus(); }
      }
    }
  }
});
CG.closeMobileNav = function(){
  var mn = $("#mobilenav");
  if (!mn) return;
  if (mn.classList.contains("open")) document.body.style.overflow = "";
  mn.classList.remove("open");
  mn.setAttribute("aria-hidden","true");
  /* it is hidden by transform alone, so without this its links stay in the tab order — a keyboard
     user tabs into an offscreen menu inside an aria-hidden subtree */
  try { mn.inert = true; } catch(e){}
};
window.addEventListener("hashchange", CG.router);
