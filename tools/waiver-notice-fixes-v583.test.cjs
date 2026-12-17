/* v5.83 (2026-12-17): three fixes to the Season 2 waiver turn notices, found by a read-only review of v5.79.
   Commissioner, 2026-12-17: "Ship all three".
   1. A turn is announced (the bell since v5.34, the Discord DM since v5.79) only while it is still running. After a
      market_tick stall longer than one turn, the first tick back opens the next turn from the old scheduled end, so that
      turn could be over before anyone was told. Its bell and DM invited a claim "until" a time already past.
   2. The waived player's name in the DM is cut to 64 characters and escaped for Discord by one new helper,
      public._discord_escape. Members may edit their own gamertag, and the DM stripped only < and >, so a name could
      bold, hide or carry a masked link in a league DM. The cleared-waivers post to #free-agency is left alone on purpose:
      notify_discord runs it through public._pillify, which shows a linked player's name as a mention chip, and escaping
      first would break that (the record says why).
   3. The "Your turn on waivers" bell (link_view 'camp') opens the Training camp page. S2.notifRoute had no case for it,
      so it fell to "#/hub", which opens You.
   The database half was proved on the live database by the record's rolled-back rehearsal (R1 to R5) and the apply's own
   self-checks; this file pins what a later change could break without anyone noticing:
   1. The record follows the database change protocol: the guard on the two definitions it was written against, the full
      exact anchors asserted once, the gate wrapping the bell and the DM with the notice text unchanged, the undo proofs,
      the escape's vectors, the grants, the rehearsal and the apply recorded.
   2. The bell opens the Training camp page, run through the real src/s2/js/core.js.
   3. The changelog entry, found by its version. No rule changes (Rule S2.5 is pinned by waiver-turn-dm-v579). */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

const rec = R("sql/2026-12-17-waiver-notice-fixes-v583.sql"), reh = R("sql/2026-12-17-waiver-notice-fixes-v583.rehearsal.sql");
const sqlOf = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");
const esc = rec.slice(rec.indexOf("create function public._discord_escape(p text)"), rec.indexOf("$function$;") + 11);
/* the text between a dollar tag and its close, inside the block that starts at `block` */
const quoted = (block, tag) => { const s = rec.indexOf(block), i = rec.indexOf(tag, s) + tag.length; return rec.slice(i, rec.indexOf(tag + ";", i)); };
const advA = quoted("do $patch_adv$", "$a$"), advB = quoted("do $patch_adv$", "$b$");
const dmA = quoted("do $patch_dm$", "$a$"), dmB = quoted("do $patch_dm$", "$b$");
const oldAdv = quoted("do $chk$", "$o$"), oldDm = quoted("old_dm text := $o$", "$o$");

console.log("1. The database change protocol");
A("the guard refuses any live definitions but the two v5.79 left (md5) and an existing _discord_escape, so the file fails on a second run",
  rec.includes("if v_adv <> '2a7eb52549078ae586bb8e3122a2f875' then") && rec.includes("if v_dm <> '7aeffe97df1b78787751fccded812330' then")
  && rec.includes("if to_regprocedure('public._discord_escape(text)') is not null then") && rec.indexOf("do $guard$") < rec.indexOf("create function public._discord_escape"));
A("_discord_escape is plain SQL, immutable and strict, with an empty search_path, not SECURITY DEFINER, and no client role may execute it",
  esc.includes(" language sql\n immutable strict\n set search_path to ''") && !/security definer/i.test(esc)
  && rec.includes("revoke all on function public._discord_escape(text) from public, anon, authenticated;"));
A("...it turns control characters into spaces, drops < and >, and backslash-escapes Discord's markdown characters and a leading # or -",
  esc.includes("regexp_replace(p, '[[:cntrl:]]', ' ', 'g')") && esc.includes("'<', ''), '>', ''))")
  && esc.includes("'([\\\\*_~|`\\[\\]():@])', '\\\\\\1', 'g')") && esc.includes("'^([#-])', '\\\\\\1')"), esc);
A("the DM patch anchors on the full exact name statement and raises unless it is found once",
  dmA === "\n  select replace(replace(coalesce(nullif(p.gamertag, ''), p.display_name, 'a player'), '<', ''), '>', '') into v_name\n    from public.profiles p where p.id = v_w.profile_id;"
  && rec.includes("if n <> 1 then raise exception 'v5.83: _market_waiver_turn_dm anchor found % times', n; end if;"), dmA);
A("...and only the name changes: cut to 64 characters, then escaped by public._discord_escape",
  dmB.endsWith("\n  select public._discord_escape(left(coalesce(nullif(p.gamertag, ''), p.display_name, 'a player'), 64)) into v_name\n    from public.profiles p where p.id = v_w.profile_id;")
  && dmB.startsWith("\n  /* v5.83 (review of v5.79, 2026-12-17; commissioner: \"Ship all three\"): the name"), dmB);
A("the advance patch anchors on the full exact turn notice, from its comment to the return, and raises unless it is found once",
  advA.startsWith("\n      /* front office only (p_room false): the waiver order is public, a club's turn is its own business */\n      perform public.club_notify(v_team, 'waive', 'Your turn on waivers: ' || v_clean,")
  && advA.endsWith("        null, 'camp', null, null, false);\n      /* v5.79 (commissioner, 2026-12-17): and by Discord DM to each of those seats, as the turn opens, at night too */\n      perform public._market_waiver_turn_dm(v_w.id);\n      return;")
  && rec.includes("if n <> 1 then raise exception 'v5.83: _market_waiver_advance anchor found % times', n; end if;") && count(rec, "execute replace(v_def, a, b);") === 2);
const bl = advB.split("\n"), gi = bl.indexOf("      if v_end > clock_timestamp() then"), ge = bl.lastIndexOf("      end if;");
const inner = gi > 0 && ge > gi ? bl.slice(gi + 1, ge) : [];
A("the gate: the bell and the DM sit inside \"if v_end > clock_timestamp() then ... end if;\", and the return stays after it",
  gi > 0 && ge === bl.length - 2 && bl[bl.length - 1] === "      return;" && inner.length > 0 && inner.every((l) => l.startsWith("        ")), advB);
A("...the notice, the DM call and their order unchanged word for word, only indented (the turn itself is untouched)",
  same(inner.map((l) => l.slice(2)), advA.split("\n").slice(1, -1)), inner.join("\n"));
A("...with the limit it accepts marked (a club whose whole turn falls inside an outage is not told)",
  count(advB, "\n      -- shortcut: a club whose whole turn falls inside an outage is not told and gets no fresh turn, revisit when ") === 1
  && advB.indexOf("-- shortcut:") < advB.indexOf("if v_end > clock_timestamp() then"));
A("the cleared-waivers post to #free-agency is left as it was, and the record says why (public._pillify shows a linked player's name as a mention chip)",
  !/notify_discord|_discord_escape\(left\(v_name/.test(sqlOf(rec)) && rec.includes("notify_discord runs every post through public._pillify, which turns a linked member's gamertag into a mention"));
A("the self-checks raise when the gate is not around the bell and the DM once, a definition changed beyond its patch, the name is not escaped, an escape is wrong or a grant is wrong",
  rec.includes("raise exception 'v5.83 check: the gate does not wrap the turn''s bell and DM exactly once';")
  && rec.includes("raise exception 'v5.83 check: _market_waiver_advance changed beyond the gate (undo md5 %)'")
  && rec.includes("raise exception 'v5.83 check: the DM does not escape the name through public._discord_escape';")
  && rec.includes("raise exception 'v5.83 check: _market_waiver_turn_dm changed beyond the name (undo md5 %)'")
  && rec.includes("raise exception 'v5.83 check: _discord_escape(%) gave %, not %'")
  && rec.includes("raise exception 'v5.83 check: a helper lost SECURITY DEFINER, _discord_escape is not a plain immutable strict function, or a client role may execute one';"));
A("...the undo proofs put the anchors back and get v5.79's definitions byte for byte (the old text there is the anchor's)",
  rec.includes("if md5(replace(v_adv, new_adv, old_adv)) <> '2a7eb52549078ae586bb8e3122a2f875' then")
  && rec.includes("if md5(replace(v_dm, new_dm, old_dm)) <> '7aeffe97df1b78787751fccded812330' then") && oldAdv === advA && oldDm === dmA);
A("...the escape is checked on the cases the review named: markdown, a masked link, a mention, a new line, a plain name left alone",
  rec.includes("('_Ace_', '\\_Ace\\_'), ('Themay7', 'Themay7'), ('[x](https://e.com)', '\\[x\\]\\(https\\://e.com\\)'),")
  && rec.includes("('<@123>', '\\@123'), ('@everyone', '\\@everyone'), ('-dash', '\\-dash'), ('#tag', '\\#tag'),")
  && rec.includes("(E'line1\\nline2\\ttab', 'line1 line2 tab')") && rec.includes("('Jean-Luc', 'Jean-Luc'), ('100%', '100%')"));
A("the record takes no table lock (the rehearsal-lock trap): no alter, lock, drop or table DDL",
  !/\b(alter|lock|drop|truncate|create\s+(table|index|trigger|policy))\b/i.test(sqlOf(rec)));
A("the rehearsal carries the record byte for byte, opens a transaction and ends in an uncaught raise (no exception handler anywhere)",
  reh.includes(rec.slice(0, rec.indexOf("end $chk$;") + 10)) && /^begin;$/m.test(reh) && reh.trim().endsWith("end $t$;") && reh.includes("raise exception 'REHEARSAL OK: %', v_out;")
  && !/\bexception\s+when\b/i.test(sqlOf(reh)) && !/\bcommit\b/i.test(sqlOf(reh)));
A("...R1 opens a turn already over (from a day ago, at any time of day) and expects no bell and no DM; R2 opens one now and expects both, word for word",
  reh.includes("perform public._market_waiver_advance(w, clock_timestamp() - interval '1 day');") && reh.includes("if n_d <> 0 or n_b <> 0 then raise exception 'R1:")
  && reh.includes("perform public._market_waiver_advance(w, clock_timestamp());") && reh.includes("raise exception 'R2: a DM is not the approved text';"));
A("...R3 proves the escape at run time on a real underscore name without printing it, and R4 that no room heard anything",
  reh.includes("position('may claim ' || public._discord_escape(left(v_tag, 64)) || ' (' in d.content) > 0") && reh.includes("raise exception 'R3: a DM carries the name unescaped';")
  && reh.includes("raise exception 'R4: a club_notices row was written';") && reh.includes("update public.market_waivers set profile_id = v_pid0 where id = w;"));
A("...R5 runs the waiver to its clear and finds the one #free-agency post queued in pg_net, pinging no one, with no preview (never reading its address)",
  reh.includes("if v.status <> 'cleared' then raise exception 'R5: the waiver did not clear (status %, turn %)', v.status, v.turn_idx; end if;")
  && reh.includes("and r.j->'allowed_mentions'->'parse' = '[]'::jsonb and r.j->>'flags' = '4';")
  && reh.includes("raise exception 'R5: % cleared-waivers posts that ping no one and carry no preview, expected 1', n_d;") && !/\burl\b/.test(reh.slice(reh.indexOf("-- R5 "))));
/* 2026-12-17: the audit, run after the apply, returned two rows from v5.85's new columns and none from this record
   (v5.85's own audit change, not yet pushed, lists both). The record states that result as it was, so this pins it. */
A("the record says how the rehearsal went, that the migration was applied, and what the grant audit returned",
  rec.includes("Result: REHEARSAL OK: R1 R2 R3 R4 R5.") && rec.includes("Applied as migration v583_waiver_notice_fixes")
  && rec.includes("tools/sql/grant-audit.sql, as on origin/main at 6:55 PM ET, returned two rows, neither from this record:")
  && rec.includes("No row names this record's functions."));
A("the record and the rehearsal keep the house rules: no dashes", !DASHES.test(rec) && !DASHES.test(reh));

console.log("\n2. The bell opens the Training camp page");
{
  /* the real js/core.js in a vm over a do-nothing DOM, every page the Season 2 files register (as s2-site-modes does) */
  const stub = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => "" : k === "length" ? 0 : stub(), apply: () => stub(), construct: () => stub() });
  const store = {};
  const win = { S2: {}, console, setTimeout, clearTimeout, URLSearchParams, CustomEvent: function () {}, navigator: { userAgent: "" }, requestAnimationFrame: () => 0,
    localStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }), location: { hash: "", pathname: "/", search: "", origin: "https://chelgamingleague.com" },
    history: { state: null, replaceState() {}, pushState() {} }, document: stub(), addEventListener() {}, getComputedStyle: () => ({ getPropertyValue: () => "" }) };
  win.window = win;
  vm.createContext(win);
  vm.runInContext(R("src/s2/js/core.js"), win, { filename: "src/s2/js/core.js" });
  const S2 = win.S2, pages = new Set();
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const f of walk(path.join(root, "src/s2/js")).filter((f) => /\.js$/.test(f))) for (const m of fs.readFileSync(f, "utf8").matchAll(/S2\.page\("([a-z-]+)"/g)) pages.add(m[1]);
  pages.forEach((p) => S2.page(p, {}));
  win.S2.state.role = "player";
  A("a Season 2 file registers the camp page", pages.has("camp"), [...pages].join(" "));
  A("a \"Your turn on waivers\" bell (link_view camp) opens the Training camp page, with or without a parameter",
    S2.notifRoute("camp") === "#/camp" && S2.notifRoute("camp", null) === "#/camp" && S2.notifRoute("camp", "x") === "#/camp", S2.notifRoute("camp"));
  A("...it is in S2.NOTIF_VIEWS, once", count(JSON.stringify(S2.NOTIF_VIEWS), '"camp"') === 1, JSON.stringify(S2.NOTIF_VIEWS));
  A("...and a view with no case still falls back where it did (the hub alias)", S2.notifRoute("no-such-view") === (S2.alias("#/hub") || "#/hub"), S2.notifRoute("no-such-view"));
  A("the bell the advance writes still names that view (the record keeps link_view camp)", count(advB, "null, 'camp', null, null, false);") === 1);
}

console.log("\n3. The changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const log = (ctx.CG.CONTENT.rulebook.changelog || []).find((x) => x.version === "5.83"), logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
A("the changelog has a 5.83 entry dated 2026-12-17, its keys in the order the build reads", !!log && log.dateIso === "2026-12-17" && same(Object.keys(log), ["version", "dateIso", "summary", "items"]), JSON.stringify(log && Object.keys(log)));
A("...it says what changed: the bell opens the Training camp page, a turn already over is not announced, the name shows as written in the Discord message",
  /bell/.test(logT) && /Training camp page/.test(logT) && /run out/.test(logT) && /name/.test(logT) && /as written/.test(logT) && /Discord/.test(logT)
  && /Rulebook: no change/.test(logT), logT);
A("...and keeps the house rules: no dashes, no spaced hyphens", !!log && !DASHES.test(logT) && !/ - /.test(logT));

console.log("\n" + pass + "/" + (pass + fail) + " checks passed" + (fail ? "\n" + fail + " FAILED" : ""));
process.exit(fail ? 1 : 0);
