/* v5.54 (2026-12-13): a drafted player leaves every club's draft board. Commissioner, 2026-12-13: "During the draft,
   players on a team's draft board who were drafted were not removed from their draft board. Can you automatically remove
   players from a team's draft board after the player has been selected in the draft either by another team or the team
   that had the player on their draft board?"
   Pins the two database records (sql/2026-12-13-draft-board-drafted-v554.sql, written and applied as v5.50, so its body
   says v5.50: the archive, the read-only table, the member-delete lists and the cleanup, with a trigger and a save door
   the second record replaced; sql/2026-12-13-draft-board-restore-v554.sql, written and applied as v5.52 after an
   adversarial review: no gap in a board's ranks, a reversal back at the place held on every board, a full one included,
   and a save that never takes off a player its sender did not know was there, p_known, replayed by an Owner's approval
   too), each rehearsal file carrying its record byte for byte, the draft room (src/s2/js/pages/draft.js: the board drops
   a drafted player on the first paint and every repaint and never saves for it, sends the board as last read with every
   save, one save at a time, never applies a read that an edit made stale, keeps a held board when a read fails, and offers
   no control once the draft is over), the classic site's marked limit, Rule 2.8 as the book renders it in both formats,
   and the changelog entry, found by version. The room's behavior in a browser is tools/ui/draftroom.test.cjs ("v5.54: a
   drafted player leaves the board, whoever drafts them").
   Run: node tools/draft-board-drafted-v554.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + more + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const before = (s, a, b) => s.indexOf(a) >= 0 && s.indexOf(b) > s.indexOf(a);
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const HANDLER = /exception\s+when\s+[a-z_]+/i;   /* a handler, not a self-check's own search for one */
const body = (src, head) => { const i = src.indexOf(head); const j = src.indexOf("end $function$;", i); return i >= 0 && j > i ? src.slice(i, j) : ""; };

console.log("1. The first record (applied as v550_draft_board_drafted)");
const sql = R("sql/2026-12-13-draft-board-drafted-v554.sql");
const trg = body(sql, "create or replace function public._draft_pick_clears_boards("), save = body(sql, "create or replace function public.save_draft_board(");
const prose = sql.slice(0, sql.indexOf("\n-- 1. the archive")).replace(/\n-- ?/g, " ");
A("the header quotes the commissioner and says why (nothing ever took a drafted player off a board)",
  prose.includes('"During the draft, players on a team\'s draft board who were drafted were not removed from their draft board. Can you automatically remove players from a team\'s draft board after the player has been selected in the draft either by another team or the team that had the player on their draft board?"')
  && prose.includes("nothing in the database ever took a drafted player off a board"));
A("the record says why its body reads v5.50 (applied before parallel changes took v5.50 to v5.53), and that the second record replaced its trigger and save door",
  sql.startsWith("-- Numbering: written and applied as v5.50 (migration v550_draft_board_drafted); parallel changes shipped as v5.50 to v5.53\n")
  && prose.includes("so this ships as v5.54") && prose.includes("sections 2 and 3 below (the trigger function and the two-argument save_draft_board) were replaced by sql/2026-12-13-draft-board-restore-v554.sql (migration v552_draft_board_restore)"));
A("the archive: RLS on, every API role revoked, keyed to the pick that took the row away",
  /create table public\.draft_board_removals \(/.test(sql) && sql.includes("pick_id uuid references public.draft_picks(id) on delete set null,")
  && sql.includes("profile_id uuid not null references public.profiles(id) on delete cascade,") && sql.includes("alter table public.draft_board_removals enable row level security;")
  && sql.includes("revoke all on table public.draft_board_removals from public, anon, authenticated;"));
A("the trigger fires after a pick is inserted or its player or use changes",
  sql.includes("create trigger draft_pick_clears_boards after insert or update of player_id, used on public.draft_picks\n  for each row execute function public._draft_pick_clears_boards();"));
A("its first trigger function took a selected player off EVERY club's board (no club filter), into the archive, and refused a pick with no season out loud",
  /language plpgsql\n security definer\n set search_path to ''/.test(trg) && !HANDLER.test(trg)
  && trg.includes("delete from public.draft_boards b where b.season_id = v_season and b.profile_id = new.player_id")
  && !/delete from public\.draft_boards b where[^\n]*team_id/.test(trg) && trg.includes("insert into public.draft_board_removals (pick_id, season_id, team_id, profile_id, rank)")
  && trg.includes("raise exception 'v5.50: pick % names a player in season %, which has no seasons row'"));
A("superseded by the second record, as applied then: a restore skipped a club whose board was full (60), the fault C4 names",
  trg.includes("and (select count(*) from public.draft_boards b where b.season_id = r.season_id and b.team_id = r.team_id) < 60 then"));
A("its first save door: the guard and the Owner gate, never a drafted player, the pick lock, an empty id refused, answering a count (superseded)",
  save.includes("if not (public.is_gm_of(p_team) or public.is_commissioner()) then") && save.includes("perform public.mgmt_gate(p_team, 'draft');")
  && save.includes("where not exists (select 1 from public.draft_picks dp where dp.season_number = v_snum and dp.used and dp.player_id = x.pid);")
  && save.includes("for key share;") && save.includes("if array_position(p_players, null) is not null then") && save.includes("get diagnostics n = row_count;\n  return n;"));
A("draft_boards is read-only to the API roles: the write policy becomes a SELECT policy, the write grants go",
  sql.includes('drop policy "club manages own board" on public.draft_boards;')
  && sql.includes('create policy "club reads own board" on public.draft_boards for select using (public.is_gm_of(team_id));')
  && sql.includes("revoke insert, update, delete, truncate on table public.draft_boards from anon, authenticated;"));
A("the member-delete door lists the archive (erase, plain delete, restore), each anchor asserted exactly once",
  sql.includes("b1 text := $b$'discord_dms.profile_id', 'draft_board_removals.profile_id', 'draft_boards.profile_id',$b$;")
  && sql.includes("b2 text := $b$'draft_boards.profile_id', 'draft_board_removals.profile_id', 'market_boards.profile_id', 'season_survey_responses.profile_id',$b$;")
  && sql.includes("b3 text := $b$'notifications', 'draft_boards', 'draft_board_removals', 'market_boards',$b$;")
  && count(sql, "if n <> 1 then raise exception 'v5.50: office_") === 3);
A("the cleanup archived every board row already naming a player drafted in its season, every season",
  sql.includes("delete from public.draft_boards b\n   using public.seasons s, public.draft_picks dp\n   where s.id = b.season_id and dp.season_number = s.number and dp.used and dp.player_id = b.profile_id"));
A("self-checks raise when anything is wrong",
  ["% board rows still name a drafted player", "the trigger draft_pick_clears_boards is missing", "the trigger function is not a DEFINER",
    "save_draft_board is not the v5.50 door", "function grants are wrong", "draft_boards grants are wrong", "draft_boards still has a write policy",
    "draft_board_removals is open to the API roles", "office_delete_member does not list", "office_restore_member does not put"].every((x) => sql.includes("'v5.50 check: " + x)));
A("no exception handler anywhere in the record (fail loud)", !HANDLER.test(sql));
A("its rehearsal and its apply are recorded, the rehearsal under the file's own name",
  sql.includes("error, so both rolled back): sql/2026-12-13-draft-board-drafted-v554.rehearsal.sql.") && sql.includes("--   B: the same Owner's direct insert into draft_boards: ERROR 42501 permission denied for table draft_boards.")
  && sql.includes("-- APPLIED (2026-12-13, about 1:05 PM ET) as v550_draft_board_drafted"));
A("the record's prose keeps the house rules: no dashes", !DASHES.test(sql));
const reh = R("sql/2026-12-13-draft-board-drafted-v554.rehearsal.sql");
const carried = (reh.match(/-- >>> record\n([\s\S]*?)-- <<< record/) || [])[1] || "";
A("its rehearsal carries the record from \"-- 1. the archive\" on, byte for byte", carried.length > 1000 && carried === sql.slice(sql.indexOf("\n-- 1. the archive") + 1));
A("its rehearsal opens one transaction, and each part ends in an uncaught error (no handler)",
  /\nbegin;\n-- >>> record/.test(reh) && reh.includes("raise exception 'v5.50 REHEARSAL A (rolled back): %', v_out;") && !HANDLER.test(reh)
  && /-- part B[\s\S]*insert into public\.draft_boards \(season_id, team_id, profile_id, rank\)/.test(reh));

console.log("\n2. The second record (applied as v552_draft_board_restore)");
const sq2 = R("sql/2026-12-13-draft-board-restore-v554.sql");
const head2 = sq2.slice(0, sq2.indexOf("\n-- 1. the trigger")).replace(/\n-- ?/g, " ");
const trg2 = body(sq2, "create or replace function public._draft_pick_clears_boards("), save2 = body(sq2, "create function public.save_draft_board(");
A("the header quotes the commissioner, names the three faults the review confirmed, and says why its body reads v5.52",
  head2.includes("\"During the draft, players on a team's draft board who were drafted were not removed from their draft board.")
  && ["C3. The trigger left a gap where a drafted player stood", "C4. \"Returned to each board\" had three exceptions", "C2. a save sent by a room that had not yet seen the reversal"].every((x) => head2.includes(x))
  && head2.includes("Written and applied as v5.52 (migration v552_draft_board_restore)") && head2.includes("so this ships as v5.54"));
A("the header says how to undo it", head2.includes("Undo: re-run sections 2 and 3 of sql/2026-12-13-draft-board-drafted-v554.sql"));
A("the trigger function: SECURITY DEFINER, an empty search_path, no exception handler, revoked from every client role",
  /language plpgsql\n security definer\n set search_path to ''/.test(trg2) && !HANDLER.test(trg2)
  && sq2.includes("revoke all on function public._draft_pick_clears_boards() from public, anon, authenticated;"));
A("a pick takes its player off every board and moves the rows under them up one place, in the statement that archives the place they held (C3)",
  trg2.includes("with gone as (\n      delete from public.draft_boards b where b.season_id = v_season and b.profile_id = new.player_id\n      returning b.season_id, b.team_id, b.profile_id, b.rank),")
  && trg2.includes("select new.id, g.season_id, g.team_id, g.profile_id, g.rank from gone g")
  && trg2.includes("update public.draft_boards b set rank = b.rank - 1 from gone g\n     where b.season_id = g.season_id and b.team_id = g.team_id and b.rank > g.rank;")
  && !/delete from public\.draft_boards b where[^\n]*team_id/.test(trg2));
A("a reversal puts the player back at the place they held, or at the end of a shorter board, on every board, a full one included, and every stamp is true (C4)",
  trg2.includes("v_at := least(greatest(r.rank, 1), v_n + 1);")
  && trg2.includes("update public.draft_boards b set rank = b.rank + 1 where b.season_id = r.season_id and b.team_id = r.team_id and b.rank >= v_at;")
  && trg2.includes("insert into public.draft_boards (season_id, team_id, profile_id, rank) values (r.season_id, r.team_id, r.profile_id, v_at);")
  && !/< ?60/.test(trg2) && trg2.includes("      end if;\n      update public.draft_board_removals x set restored_at = now() where x.id = r.id;"));
A("a reversal (used goes false) or a swapped player restores; a profile's SET NULL with used still true never does; a season with no seasons row refuses the pick",
  trg2.includes("if tg_op = 'UPDATE' and old.used and old.player_id is not null\n     and (not new.used or (new.player_id is not null and new.player_id <> old.player_id)) then")
  && before(trg2, "if tg_op = 'UPDATE' and old.used", "if new.used and new.player_id is not null") && trg2.includes("raise exception 'v5.52: pick % names a player in season %, which has no seasons row'"));
A("the save door is dropped and made again with p_known, answering the board as saved (uuid[]), granted to authenticated alone",
  before(sq2, "drop function public.save_draft_board(uuid, uuid[]);", "create function public.save_draft_board(p_team uuid, p_players uuid[], p_known uuid[] default null)\n returns uuid[]\n language plpgsql\n security definer\n set search_path to ''")
  && before(sq2, "revoke all on function public.save_draft_board(uuid, uuid[], uuid[]) from public, anon, authenticated;", "grant execute on function public.save_draft_board(uuid, uuid[], uuid[]) to authenticated;")
  && !/grant execute on function public\.save_draft_board\([^)]*\) to (anon|public)/.test(sq2));
A("the same guard and Owner gate, the cap, an empty id in either list refused, a bounded p_known, the pick lock before the board is touched",
  save2.includes("if not (public.is_gm_of(p_team) or public.is_commissioner()) then") && save2.includes("perform public.mgmt_gate(p_team, 'draft');")
  && save2.includes("if cardinality(p_players) > 60 then raise exception 'The board caps at 60 players.'; end if;")
  && save2.includes("if array_position(p_players, null) is not null or array_position(p_known, null) is not null then")
  && save2.includes("if cardinality(p_known) > 200 then raise exception")
  && before(save2, "perform 1 from public.draft_state ds where ds.season_number = v_snum for key share;", "delete from public.draft_boards b where b.season_id = v_season and b.team_id = p_team;") && !HANDLER.test(save2));
A("never a drafted player; a repeated id keeps its first place",
  save2.includes("from (select u.pid, min(u.ord) as ord from unnest(coalesce(p_players, '{}'::uuid[])) with ordinality as u(pid, ord) group by u.pid) x\n   where not exists (select 1 from public.draft_picks dp where dp.season_number = v_snum and dp.used and dp.player_id = x.pid);"));
A("a player on the board the sender did not know (in neither list) stays at the place they hold; one the sender saw and left out goes; without p_known the list replaces the board (C2)",
  save2.includes("if p_known is not null then\n    for r in select b.profile_id, b.rank from public.draft_boards b\n              where b.season_id = v_season and b.team_id = p_team\n                and b.profile_id <> all(p_known) and b.profile_id <> all(v_list)\n              order by b.rank")
  && save2.includes("v_at := least(greatest(r.rank, 1), cardinality(v_list) + 1);\n      v_list := v_list[1:(v_at - 1)] || r.profile_id || v_list[v_at:];"));
A("a merge past 60 is refused with the reason, and the board saved is answered",
  save2.includes("if cardinality(v_list) > 60 then\n    raise exception 'The board caps at 60 players, and % since you opened it (a reversed pick, or another seat of your club). Remove one first.',")
  && save2.includes("select v_season, p_team, u.pid, u.ord from unnest(v_list) with ordinality as u(pid, ord);\n  return v_list;"));
A("an Owner's approval replays a queued save with its p_known: an anchored patch asserted exactly once, null when the request carries no list",
  sq2.includes("declare d text; a1 text := $a$when 'save_draft_board'   then perform public.save_draft_board(v.team_id, public._mgmt_uuid_array(a->'p_players'));$a$;")
  && sq2.includes("if (length(d) - length(replace(d, a1, ''))) / length(a1) <> 1 then")
  && sq2.includes("case when jsonb_typeof(a->'p_known') = 'array' then public._mgmt_uuid_array(a->'p_known') end);"));
A("the archive's ranks become places by replaying the picks in order, in one statement, then every board is numbered 1..n",
  sq2.includes("and y.rank < x.rank and py.overall_pick > px.overall_pick)\n  from public.draft_picks px\n where px.id = x.pick_id and x.restored_at is null;")
  && sq2.includes("row_number() over (partition by c.season_id, c.team_id order by c.rank, c.id) as at from public.draft_boards c) z"));
A("self-checks raise when anything is wrong",
  ["% boards are not numbered 1..n", "% open archive rows have no place or no pick", "% board rows name a drafted player", "the trigger function is not the v5.52 one",
    "the trigger draft_pick_clears_boards is missing or disabled", "another save_draft_board is still defined", "save_draft_board is not the v5.52 door",
    "function grants are wrong", "_mgmt_execute does not replay p_known"].every((x) => sq2.includes("'v5.52 check: " + x)));
A("no exception handler anywhere in the record (fail loud)", !HANDLER.test(sq2));
A("its rehearsal (parts A, B and C, each rolled back) and its apply are recorded",
  sq2.includes("so each rolled back): sql/2026-12-13-draft-board-restore-v554.rehearsal.sql.") && sq2.includes("--   C: as anon, save_draft_board: ERROR 42501 permission denied for function save_draft_board.")
  && sq2.includes("--   B: the same full board at 61, then a save from a room that had read the 60 before the reversal: ERROR P0001")
  && sq2.includes("-- APPLIED (2026-12-13, about 2:06 PM ET) as v552_draft_board_restore, every self-check passing; tools/sql/grant-audit.sql\n-- then returned zero rows."));
A("the record's prose keeps the house rules: no dashes", !DASHES.test(sq2));
const reh2 = R("sql/2026-12-13-draft-board-restore-v554.rehearsal.sql");
const carried2 = (reh2.match(/-- >>> record\n([\s\S]*?)-- <<< record/) || [])[1] || "";
A("its rehearsal carries the record from \"-- 1. the trigger\" on, byte for byte", carried2.length > 1000 && carried2 === sq2.slice(sq2.indexOf("\n-- 1. the trigger") + 1), carried2.length + " vs " + (sq2.length - sq2.indexOf("\n-- 1. the trigger")));
A("its rehearsal opens one transaction, each part ends in an uncaught error (no handler), and part C calls the door as anon",
  /\nbegin;\n-- >>> record/.test(reh2) && reh2.includes("raise exception 'v5.52 REHEARSAL A (rolled back): %', v_out;")
  && reh2.includes("raise exception 'v5.52 REHEARSAL B: the save went through with % players; it should have been refused', cardinality(v_res);")
  && /-- part C[^\n]*\nset local role anon;\nselect public\.save_draft_board\(/.test(reh2) && !HANDLER.test(reh2));

console.log("\n3. The draft room (src/s2/js/pages/draft.js)");
const dr = R("src/s2/js/pages/draft.js");
const fnJs = (name) => { const i = dr.indexOf("  function " + name + "("); const j = dr.indexOf("\n  }\n", i); return i >= 0 && j > i ? dr.slice(i, j) : ""; };
const keep = fnJs("drBoardKeep"), paint = fnJs("drPaint"), sv = fnJs("drBoardSave"), send = fnJs("drBoardSend"), next = fnJs("drBoardNext"), read = fnJs("drBoardRead"), html = fnJs("drBoardHtmlLive");
A("every paint keeps the board, right after the room is read from the league, and the first paint (render) too (C1)",
  paint.includes("    DR = drFromLive(DR);\n    drBoardKeep();") && dr.includes('      if (!M) return fail("Draft room");\n      DR = drFromLive(DR);\n      drBoardKeep();'));
A("drBoardKeep drops every drafted player from the club's copy and from the board as last read, and saves nothing for it",
  keep.includes("DR.board[mine] = DR.board[mine].filter(keep);") && keep.includes("if (BOARD.base) BOARD.base = BOARD.base.filter(keep);") && !/drBoardSave|drBoardSend|S2\.write/.test(keep));
A("a player no longer drafted (a reversal) reads the board again, after the paint",
  keep.includes("if (!mine || !was || !Object.keys(was).some(function (pid) { return !taken[pid]; })) return;") && keep.includes("setTimeout(function () { drBoardRead(true); }, 0);"));
A("the 1.2 second window the first room left open is closed, so its shortcut marker is gone", !/loses the returned player to the save/.test(dr));
A("an edit counts itself and waits for the ranking to settle", sv.includes("BOARD.gen++;") && sv.includes("BOARD.t = setTimeout(function () { BOARD.t = 0; drBoardSend(mine); }, DRL.boardSave);"));
A("one save on its way at a time; a player drafted while it waited is neither sent nor known",
  send.includes("if (BOARD.inflight || !BOARD.pending) return;") && send.includes("var ids = BOARD.pending.filter(keep), known = (BOARD.base || []).filter(keep);") && send.includes("BOARD.pending = null; BOARD.inflight = true;"));
/* v5.59: and it names the member who made the edit and their club, read at the edit (by, opts.as and opts.team) */
A("every save sends the board as last read (p_known), to the Owner's queue as well",
  send.includes('S2.write("save_draft_board", { p_team: tid, p_players: ids, p_known: known }, { approval: "owner", action: "save_draft_board", queueArgs: { p_players: ids, p_known: known }, as: by.as, team: by.team })'));
A("an applied save's answer becomes the board the room shows, unless a newer edit waits; then only what it sent counts as seen",
  send.includes("if (BOARD.pending) BOARD.base = saved.filter(function (pid) { return ids.indexOf(pid) >= 0; });")
  && send.includes("else { BOARD.base = saved.slice(); if (!cur || cur.join() !== saved.join()) { DR.board[mine] = saved; drPaint(); } }")
  && send.includes("} else BOARD.reread = true;") && /S2\.toast\("Your board went to the Owner for approval: it changes when they approve it"\);/.test(send));
A("a refused save says why, drops the edit waiting behind it, and reads the board back from the league",
  send.includes('BOARD.inflight = false; clearTimeout(BOARD.t); BOARD.t = 0; BOARD.pending = null; BOARD.reread = false;\n        S2.toast("Your board did not save: " + drErr(e), "err");\n        drBoardRead(true);'));
A("after a save settles, the edit that waited goes, else an owed read runs",
  next.includes("if (BOARD.pending) { if (!BOARD.t) drBoardSend(mine); }") && next.includes("else if (BOARD.reread) { BOARD.reread = false; drBoardRead(true); }"));
A("a read never goes while an edit waits or a save is out, and one an edit made stale is set aside and run again",
  read.includes("if (BOARD.pending || BOARD.inflight) { BOARD.reread = true; return; }") && read.includes("gen = BOARD.gen;")
  && read.includes("var held = function () { if (BOARD.gen === gen) return false; BOARD.reread = true; drBoardNext(mine); return true; };")
  && count(read, "if (held()) return;") === 2);
A("a read sets the board as last read; a failed one clears the stamp, so reopening the room reads again",
  read.includes("BOARD.base = DR.board[mine].slice();") && count(read, "DR.boardAt = 0;") === 3);
A("a version reload or repaint waits while an edit waits or a save is out", dr.includes("S2.holds.push(function () { return !!BOARD.pending || BOARD.inflight; });"));
A("a move button drawn disabled hands focus to its row's other move button, never to a Draft button",
  paint.includes('if (n && n.disabled) n = n.getAttribute("data-mv") ? n.parentNode.querySelector("button:not([disabled])") : null;'));
A("a read that fails over a board the room holds keeps that board on screen, under the note",
  html.includes('(ids ? "Your board could not be read again: " : "Your board could not be read: ")') && html.includes('if (!ids) return err || \'<p class="lg-dr-note">Reading your board.</p>\';')
  && html.includes("if (!ids.length) return err + ") && html.includes("return err + (open ?"));
A("the board no longer shows a drafted row (no \"drafted by\"); a player rostered another way stays struck through, without a Draft button",
  !/drafted by/.test(html) && html.includes("gone = !!p.rostered;") && html.includes('(gone ? ", on a roster" : "")'));
A("once the draft is over the board offers no remove, move or Draft control, and says so",
  html.includes("(open ? '<button type=\"button\" class=\"icon-btn lg-dr-x\" data-star=\"' + pid") && html.includes("(gone || !open ? \"\" :")
  && html.includes("The draft is complete. Your board stays as it stood when the draft ended.") && html.includes("The draft is complete, and your board is empty."));
A("the empty board says a drafted player leaves every board", html.includes("A drafted player leaves every club&rsquo;s board, yours included."));
A("the board's box and row anchors are the ones the scroll-box suite pins", html.includes('S2.sbox({ key: "drBoard", cls: "lg-dr-bbox", label: "Your board"') && html.includes('data-row="\' + esc(pid) + \'"'));
A("the room's new code keeps the house rules: no dashes", !DASHES.test(keep + sv + send + next + read + html + paint));
A("the classic site's board save, which sends no p_known, carries a marker naming the limit and when to revisit it",
  /shortcut: v5\.54, sends no p_known, so save_draft_board replaces the board[\s\S]{0,200}revisit if this classic room drafts again \*\/\nCG\.saveMyBoard = function\(ids\)\{/.test(R("src/live/part_live.js")));

console.log("\n4. Rule 2.8, as the book renders it");
const ctx = { CG: { ROUTES: {}, AFTER: {} } }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js");
const rff = (pub2.match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/) || [])[0];
A("the live renderer is found once", !!rff && count(pub2, "CG.rulebookForFormat = function(rb, fmt){") === 1);
vm.runInContext(rff || "", ctx);
const sec = (fmt, id) => { const b = ctx.CG.rulebookForFormat(ctx.CG.CONTENT.rulebook, fmt); for (const c of b.chapters) for (const s of c.sections) if (s.id === id) return (s.paragraphs || []).join(" "); return ""; };
const basic28 = sec("basic", "2.8"), full28 = sec("full", "2.8");
const NEW28 = "Once a player is selected, by any club, the player is removed from every club's draft board, the selecting club's included; should the league office reverse the selection, the player is returned to each board the player left, in the place the player held, or at the end of any board that has since become shorter than that place.";
A("basic: a selected player leaves every club's board, the selecting club's included, and a reversal returns them to the place they held, or the end of a shorter board",
  basic28.includes(NEW28));
A("basic: the sentence sits between the one-action pick and the expired clock", before(basic28, "on the clock, the club selects from it in one action.", "Once a player is selected, by any club") && before(basic28, "become shorter than that place.", "If a club's clock expires"));
A("full (shelved): the same rule in its own words", full28.includes("A selected player is removed from every club's board, the selecting club's included, and returns to each, at the place they held, if the selection is reversed."));
A("the Season 2 site's rulebook is rebuilt with it", R("src/s2/js/rulebook.js").includes("or at the end of any board that has since become shorter than that place."));

console.log("\n5. The changelog");
const log = (ctx.CG.CONTENT.rulebook.changelog || []).find((e) => e.version === "5.54");
const logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
A("v5.54 (found by version), dated 2026-12-13, says a drafted player leaves every board, names Rule 2.8 and the reversal",
  !!log && log.dateIso === "2026-12-13" && /draft board/i.test(logT) && /Rule 2\.8/.test(logT) && /revers/i.test(logT), logT.slice(0, 200));
A("the entry keeps the house rules: no dashes, no spaced hyphens", !!log && !DASHES.test(logT) && !/ - /.test(logT));

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
