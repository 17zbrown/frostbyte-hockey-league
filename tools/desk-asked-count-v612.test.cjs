/* v5.85 (2026-12-17): a training camp request carries the count Rule S2.5 turns on as it stood when the request was made.
   Commissioner, 2026-12-17, "Approve all (a)", of the position-ruling list; edit 17 to Rule S2.5: "a pool player may be
   requested only for a game in which, when the request is made, fewer than six (6) of the club's eligible rostered players
   have said they are available"; edit 18: a club that breaks it "is dealt with by the league office under Chapter 7".
   The availability row keeps no time for each answer, so the Staff Desk, which counted the answers as they stood when it
   read them, could not tell a request made with six available from one the later answers overtook (the v5.80 inPlay
   shortcut). The database now takes the count as the request is written and keeps it; the desk reads it.
   Numbering: built, rehearsed and applied as v5.85 (migration v585_tc_request_asked_count); shipped as VER below, the
   next number free on origin after the rulebook session's release (built as v5.84), as the record's numbering note says.
   The page is driven in a real browser by tools/ui/deskavail.test.cjs (node tools/ui/run.cjs deskavail): each request's
   count line, the mark on a request made with six or more whatever became of it, none on one the later answers overtook,
   the line of a request made before the count began, a refused read said with Try again. This file pins what it cannot see:
   1. The database record (sql/2026-12-17-tc-request-asked-count-v585.sql): the reading of an answer, the two columns, the
      trigger that takes the count and keeps it, the staff door, the grants, the self-check, the rolled-back rehearsal, the
      apply.
   2. One reading of an answer in both languages: public.available_for_game reads an answer as the site's lineup layer does
      (weekKey, nightKey, avGame), pinned here so one never changes without the other.
   3. The grant audit: the two columns are private on purpose (check 12's list) and guarded (check 15), the trigger and the
      three bodies are watched in the database (checks 16 and 17), and so is who may run the reader (check 18, ninth
      review); the four checks pinned whole, each read with the whole audit's comments, and the staff door in check 4b's
      own list.
   4. The desk: the read, the count line's and the mark's cases run here on their own source, a player suspended now left
      out of a game still to come (rosterAt, run here too), the retired inPlay, a change during a read read once more, the
      section's sentence.
   5. Rule S2.5 as approved, in the rendered book: edit 17's count when the request is made, and paragraph 3's Staff Desk
      sentence, changed with this page (the rulebook session's OK, 2026-12-17); and the changelog entry, found by its
      version (VER), with the release it names for the site's own limit. */
const fs = require("fs"), path = require("path"), vm = require("vm"), crypto = require("crypto");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const flat = (s) => s.replace(/\s*\n\s*(--\s*)?/g, " ");   /* a quote may wrap across a comment's lines */
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const E17 = "when the request is made, fewer than six (6) of the club's eligible rostered players have said they are available";
/* the version this ships as and its date (Eastern): set when it ships, to the next number free on origin */
const VER = "6.12", DATE = "2026-12-22";

const REC = "2026-12-17-tc-request-asked-count-v585.sql", sql = R("sql/" + REC), reh = R("sql/2026-12-17-tc-request-asked-count-v585.rehearsal.sql");
const av = R("src/s2/js/pages/deskav.js"), lu = R("src/s2/js/pages/lineups.js"), audit = R("tools/sql/grant-audit.sql"), ui = R("tools/ui/deskavail.test.cjs");
const avCode = av.replace(/\/\*[\s\S]*?\*\//g, "");   /* the page without its comments, for the checks on its code: a comment may quote a call */
/* round six: one reading of SQL as Postgres reads it, in source order. The fifth review found that two passes of
   patterns (block comments cut, then line comments) let a string holding -- hide the rest of its line from the checks
   below; round six found that they also let "-- /*" hide the lines after it, and a dollar quote holding -- hide what
   follows it on its line. Here a quoted string, a quoted name and a dollar quote end where Postgres ends them (a dollar
   quote at the first copy of its own tag, found before anything inside it is read; an E'' string takes backslash
   escapes), block comments nest, and the text inside a dollar quote (a function body or a DO block) is read the same
   way, as code. Sixth review, from Postgres's scanner (scan.l): a lone carriage return also ends a -- comment
   (non_newline is [^\n\r]), a dollar quote's tag has no length limit and may hold letters outside ASCII (dolq_start,
   dolq_cont, as an identifier may: IDST, IDCH), and a comment reads as one space (uncomment), so it cannot glue two
   words into one. Seventh review, from scan.l again: a name or a number is read as one token, so a dollar quote or an
   E'' string opens only where a token starts (the look back one character it replaced took a tag's closing $, or a
   number's digit, for part of a name, so an E'' string at the very start of a dollar quote read as a plain string),
   and an E'' string continued onto the next line (quotecontinue: blanks and -- comments, a newline, then a quote) stays
   an E'' string, its backslashes still escapes (qcont). sqlRead marks each character that is in a comment and names
   anything left open at the end of the text (inside a dollar quote a quote may run to that quote's end, as an
   apostrophe in a dollar-quoted message does, which hides nothing past it) */
const IDST = /[A-Za-z_\u0080-\uffff]/, IDCH = /[\w$\u0080-\uffff]/, DQ = /\$(?:[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*)?\$/y;
/* scan.l's quotecontinue, read from k, just past a closing quote: blanks and a -- comment, a newline, then blanks,
   newlines and comments that end at a newline, then a quote; returns that quote's index, or -1 */
const qcont = (t, k, b) => {
  const gap = (j, nl) => { for (;;) {
    if (j < b && (nl ? /[ \t\n\r\f\v]/ : /[ \t\f\v]/).test(t[j])) j++;
    else if (j + 1 < b && t[j] === "-" && t[j + 1] === "-") { let e = j; while (e < b && t[e] !== "\n" && t[e] !== "\r") e++; if (nl && e >= b) return -1; j = nl ? e + 1 : e; }
    else return j; } };
  let j = gap(k, false); if (!(j < b && (t[j] === "\n" || t[j] === "\r"))) return -1;
  j = gap(j + 1, true); return j >= 0 && j < b && t[j] === "'" ? j : -1;
};
const sqlRead = (t) => {
  const mask = new Uint8Array(t.length);
  let open = "";
  const lineComment = (i, b) => { let e = i; while (e < b && t[e] !== "\n" && t[e] !== "\r") e++; mask.fill(1, i, e); return e; };
  const lex = (a, b) => {
    let i = a;
    while (i < b) {
      const c = t[i], n = t[i + 1];
      if (c === "-" && n === "-") i = lineComment(i, b);
      else if (c === "/" && n === "*") {
        let d = 0, j = i;
        while (j < b) { if (t.startsWith("/*", j)) { d++; j += 2; } else if (t.startsWith("*/", j)) { d--; j += 2; if (!d) break; } else j++; }
        if (d && b === t.length) open = open || "a comment at " + i;
        j = Math.min(j, b); mask.fill(1, i, j); i = j;
      } else if (c === "'" || c === '"' || (/[eE]/.test(c) && n === "'")) {
        const esc = c !== "'" && c !== '"', q = esc ? "'" : c, s = esc ? i + 1 : i;
        let j = s + 1;
        for (;;) {
          while (j < b && !(t[j] === q && t[j + 1] !== q)) j += t[j] === q || (esc && t[j] === "\\") ? 2 : 1;
          const k = esc && j < b ? qcont(t, j + 1, b) : -1;
          if (k < 0) break;
          for (let x = j + 1; x < k; x++) if (t[x] === "-" && t[x + 1] === "-") x = lineComment(x, k);
          j = k + 1;
        }
        if (j >= b && b === t.length) open = open || "a quote at " + s;
        i = Math.min(j + 1, b);
      } else if (c === "$" && (DQ.lastIndex = i, DQ.test(t))) {
        DQ.lastIndex = i; const tag = DQ.exec(t)[0], st = i + tag.length;
        const e = t.indexOf(tag, st), shut = e >= 0 && e + tag.length <= b;
        if (!shut && b === t.length) open = open || "the dollar quote " + tag + " at " + i;
        lex(st, shut ? e : b); i = shut ? e + tag.length : b;
      } else if (IDST.test(c)) { let j = i + 1; while (j < b && IDCH.test(t[j])) j++; i = j; }   /* a name or a keyword, a $ in it included */
      else if (/[0-9]/.test(c)) { let j = i + 1; while (j < b && /[\w.]/.test(t[j])) j++; i = j; }   /* a number (junk after it Postgres refuses) */
      else i++;
    }
  };
  lex(0, t.length);
  return { mask: mask, open: open };
};
/* the text with each comment read as one space, as Postgres reads it (uncomment), or blanked to spaces with newlines
   kept, so offsets and line starts stay (blankComments) */
const uncomment = (t) => { const m = sqlRead(t).mask; return t.split("").map((ch, k) => (!m[k] ? ch : m[k - 1] ? "" : " ")).join(""); };
const blankComments = (t) => { const m = sqlRead(t).mask; return t.split("").map((ch, k) => (m[k] && ch !== "\n" ? " " : ch)).join(""); };
const T63 = "$" + "a".repeat(63) + "$";
A("the SQL reader reads comments, strings, quoted names and dollar quotes as Postgres does (a self-check on small cases)",
  uncomment("select '--x'; -- c\nselect 1;") === "select '--x';  \nselect 1;"
  && uncomment("-- /*\ngrant x;\n-- */") === " \ngrant x;\n "
  && uncomment("/* a /* b */ ' */ grant y; -- '") === "  grant y;  "
  && uncomment('select "a--b"; grant z;') === 'select "a--b"; grant z;'
  && uncomment("select $x$--$x$; grant w;") === "select $x$ $x$; grant w;"
  && uncomment("select E'\\''; grant v; -- '") === "select E'\\''; grant v;  "
  && uncomment("do $p$ begin null; -- c\nend $p$; /* d */") === "do $p$ begin null;  \nend $p$;  "
  && uncomment("select a$b$c, $1; -- d") === "select a$b$c, $1;  "
  && uncomment("do $g$ begin/**/grant x; end $g$;") === "do $g$ begin grant x; end $g$;"
  && uncomment("-- a\rgrant x;") === " \rgrant x;"
  && uncomment("select " + T63 + " -- " + T63 + "; grant y;") === "select " + T63 + "  " + T63 + "; grant y;"
  && uncomment("select $é$ -- $é$; grant z;") === "select $é$  $é$; grant z;"
  && uncomment("select E'a'\n'\\' -- '; grant x;") === "select E'a'\n'\\' -- '; grant x;"
  && uncomment("select E'a' -- b\n'\\' -- '; grant x;") === "select E'a'  \n'\\' -- '; grant x;"
  && uncomment("do $b$E'\\' -- '; grant y;$b$;") === "do $b$E'\\' -- '; grant y;$b$;"
  && uncomment("select nameE'\\'; grant z; -- '") === "select nameE'\\'; grant z;  "
  /* ninth review: four spellings the cases above left out, a lower-case e'' string, a doubled quote before an escaped one,
     an E'' string continued past a blank line, and a tag holding a digit */
  && uncomment("select e'\\' -- '; grant x;") === "select e'\\' -- '; grant x;"
  && uncomment("select E'a''\\' -- '; grant x;") === "select E'a''\\' -- '; grant x;"
  && uncomment("select E'a'\n\n'\\' -- '; grant x;") === "select E'a'\n\n'\\' -- '; grant x;"
  && uncomment("select $g1$--$g1$; grant w;") === "select $g1$ $g1$; grant w;"
  && blankComments("a -- b\nc /* d\ne */ f") === "a     \nc     \n     f"
  && sqlRead("select $u$ x").open === "the dollar quote $u$ at 7" && sqlRead("select 'x").open === "a quote at 7" && sqlRead("x /* y").open === "a comment at 2"
  && sqlRead("select 1; -- fine").open === "" && sqlRead("select a$b$c, $1; -- d").open === "" && sqlRead("select $m$it's$m$; -- e").open === "" && uncomment("select $m$it's$m$; -- e") === "select $m$it's$m$;  ", "");
/* v5.85 (third review): this record is the live definition of what it set up while no record of its day or later touches
   any of it (CLAUDE.md: the newest create or replace wins), and a version number does not order records of one day: the
   Awards desk's record (sql/2026-12-17-awards-desk-v583.sql), numbered below this one, was applied after it. So every
   record of this day or later that names any of it outside a comment (read by sqlRead, round six), in any letter case, fails here,
   whatever its version and whatever its way of changing a function (a create, or one of the house's text patches:
   replace then execute, the array and temp-table loops, a pg_temp helper), until it is reviewed: one that changes any of
   it moves these checks and pins to itself; one that only reads it joins READERS, by its exact name, with what it reads.
   Rehearsals and reverse scripts are left out: neither applies on its own. A change that names none of it (a table-wide
   grant on market_pool_requests, or one built from the catalog) is the grant audit's: check 15 reports either count
   readable by an API role (fourth review) */
const OWNED = ["available_for_game", "market_pool_request_asked", "market_pool_request_counts", "market_pool_requests_asked", "asked_available", "asked_eligible"];
const READERS = [
  { re: /^2026-12-17-unrequested-camp-player-alert-v587\.sql$/,
    code: "97129dc0fd8264a9b902ed9e3f99eb9f",
    why: "the unrequested camp player alert (applied as migration v587_unrequested_camp_player, shipped as v5.90): it guards on available_for_game's md5 and shape and calls it in roster first; it names the trigger, the two counts and this record only in comments; read 2026-12-17" },
  { re: /^2026-12-27-move-staff-account\.sql$/,
    code: "8279fe1f65297c796c0aa369ffc5e245",
    why: "a data fix that moves a replaced account's rows: on market_pool_requests it counts and changes the member of 3 closed requests (profile_id only, and the counts' trigger fires on an insert or a change of the two counts, so both counts stand); the triggers it switches off, one statement each, are on profiles, application_ballots and availability; its built SQL only selects; read 2026-12-29" },
];
/* sixth review: a reader is exempt only while its code is the code READERS read (its comments may change, as a data
   fix's record adds them: bd5ee95 did to v587), so a statement appended to it is a touch. A later record is also listed for
   a U& name (a name spelled with escapes), for switching the table's triggers off (disable trigger by name, as the
   house's data fixes do, or user or all), and (seventh review) for naming standard_conforming_strings: switched off, it
   lets a plain string take backslash escapes, which sqlRead does not read. None of the three names what this record set
   up. codeOf is a record's code with its comments blanked and its spaces collapsed.
   shortcut: this reads the text of records; a name or command built from pieces, or a change made outside a record, is
   not seen here
   (checks 16 and 17 of the grant audit watch the trigger's state and shape and the three bodies in the database after
   every migration); revisit if a record ever needs to build one of these names */
const codeOf = (t) => crypto.createHash("md5").update(blankComments(t).replace(/\s+/g, " ").trim()).digest("hex");
/* ninth review: the rule for one record is a function (scanned, touchOf), so it is checked below on records made up here;
   a switch-off was read per statement, the table and the words in either order (a format() call names the table after
   them), and session_replication_role is listed too: set to replica, it stops the table's ordinary triggers firing.
   Tenth review: a switch-off is read per record, the table and the words anywhere in it, since a statement split missed
   a command ending in a semicolon inside a string or a dollar quote, and a table name held in a variable (no record of
   the day or later switched a trigger off at all when this was written; the first that did, 2026-12-27, is in READERS) */
const scanned = (f) => /\.sql$/.test(f) && !/\.(rehearsal|reverse)\.sql$/.test(f) && f !== REC && f.slice(0, 10) >= REC.slice(0, 10);
const touchOf = (f, raw) => {
  const s = uncomment(raw), r = READERS.find((x) => x.re.test(f));
  if (r && codeOf(raw) === r.code) return [];
  const n = OWNED.filter((o) => new RegExp("\\b" + o + "\\b", "i").test(s));
  if (/\bu&["']/i.test(s)) n.push("a U& name");
  if (/\bmarket_pool_requests\b/i.test(s) && /\bdisable\s+trigger\b/i.test(s)) n.push("triggers switched off on market_pool_requests");
  if (/\bstandard_conforming_strings\b/i.test(s)) n.push("standard_conforming_strings named");
  if (/\bsession_replication_role\b/i.test(s)) n.push("session_replication_role named");
  if (r) n.unshift("its code is not the code READERS read (now " + codeOf(raw) + ")");
  return n;
};
const touchers = fs.readdirSync(path.join(root, "sql")).filter(scanned).map((f) => ({ f: f, n: touchOf(f, R("sql/" + f)) })).filter((x) => x.n.length);
const V587 = "2026-12-17-unrequested-camp-player-alert-v587.sql", L9 = "2026-12-17-later-v999.sql";
A("the later-record scan's own rules, on records made up here: same day or later and none before, this record, rehearsals and reverses left out; a name in any letter case, a switch-off in either order, replica mode, a commented name not, a reader whose code changed (ninth review); a switch-off whose command ends in a semicolon, sits in a dollar quote or takes the table from a variable, a U& name and standard_conforming_strings (tenth review)",
  scanned(L9) && scanned("2027-01-02-later-v999.sql") && !scanned("2026-12-16-earlier-v999.sql") && !scanned(REC) && !scanned("2026-12-18-x-v999.rehearsal.sql") && !scanned("2026-12-18-x-v999.reverse.sql")
  && same(touchOf(L9, "SELECT PUBLIC.AVAILABLE_FOR_GAME(NULL, NULL);"), ["available_for_game"])
  && same(touchOf(L9, "do $d$ begin execute format('alter table %I disable trigger all', 'market_pool_requests'); end $d$;"), ["triggers switched off on market_pool_requests"])
  && same(touchOf(L9, "set local session_replication_role = replica;"), ["session_replication_role named"])
  && same(touchOf(L9, "do $d$ begin execute format('alter table %I disable trigger all;', 'market_pool_requests'); end $d$;"), ["triggers switched off on market_pool_requests"])
  && same(touchOf(L9, "do $$ begin execute format($f$alter table %I disable trigger all;$f$, 'market_pool_requests'); end $$;"), ["triggers switched off on market_pool_requests"])
  && same(touchOf(L9, "do $$ declare t text := 'market_pool_requests'; begin execute format('alter table %I disable trigger all', t); end $$;"), ["triggers switched off on market_pool_requests"])
  && same(touchOf(L9, "select U&'x';"), ["a U& name"]) && same(touchOf(L9, "set standard_conforming_strings = off;"), ["standard_conforming_strings named"])
  && same(touchOf(L9, "select 1; -- available_for_game"), [])
  && same(touchOf(V587, R("sql/" + V587)), []) && (touchOf(V587, R("sql/" + V587) + "\nselect 1;")[0] || "").indexOf("its code is not the code READERS read") === 0);
/* each function's definition is read from this record: found in a statement (its comments blanked, offsets kept, so a
   commented-out copy is not one), its body cut from the record as written, since production's prosrc keeps the comments
   inside a body */
const blank = blankComments(sql);
/* fifth review: the count takes every spelling of a definition (the schema left off, which the migration's search_path
   would put in public, or either name quoted); the position is still read where a statement starts, as this record spells it */
const defRe = (name, start) => start
  ? new RegExp("^[ \\t]*create\\s+(or\\s+replace\\s+)?function\\s+public\\." + name + "\\s*\\(", "gim")
  : new RegExp('\\bcreate\\s+(or\\s+replace\\s+)?function\\s+(?:"?public"?\\s*\\.\\s*)?"?' + name + '"?\\s*\\(', "gi");
const defOf = (name) => {
  /* counted anywhere, so a second definition in a string or after a semicolon counts (fourth review); read where a statement starts */
  const n = (blank.match(defRe(name, false)) || []).length, d = defRe(name, true).exec(blank), i = n === 1 && d ? d.index + d[0].search(/create/i) : -1;
  const m = i < 0 ? null : /\bas (\$[a-z_]*\$)/i.exec(blank.slice(i)), a = m ? i + m.index + m[0].length : -1, b = m ? blank.indexOf(m[1] + ";", a) : -1;
  return b < 0 ? { n: n, text: "", body: "" } : { n: n, text: sql.slice(i, b + m[1].length + 1), body: sql.slice(a, b) };
};
const fnOf = (name) => defOf(name).text;
const md5 = (s) => crypto.createHash("md5").update(s).digest("hex");
/* the record's statements: its comments, both kinds, left out, so a comment can neither satisfy nor trip a statement check */
const stmts = uncomment(sql);
/* its grant statements, each taken from a statement's start (a line's, a semicolon's, or a begin, then, else or loop's
   inside a block), so a string that says "grant" is not one; the semicolon that ends one is looked at, not taken, so two
   grants on one line are both listed (fourth review). A grant built as a string and run is refused in section 1. Fifth
   review: a grant is also taken from a dollar quote's opening (a language sql helper's body), and ends at a semicolon, a
   closing dollar quote or the end of the record, all of which Postgres runs */
/* a dollar quote's tag as Postgres reads it (dolq_start, dolq_cont): a letter, an underscore or a letter outside ASCII, then
   those or digits (sixth review: a tag such as $g1$ opened a body this did not see) */
const TAG = "\\$(?:[a-z_\\u0080-\\uffff][\\w\\u0080-\\uffff]*)?\\$";
const grants = (stmts.match(new RegExp("(?:^|;|" + TAG + "|\\b(?:begin|then|else|loop)\\b)\\s*grant\\b[^;]*?(?=\\s*;|\\s*" + TAG + "|\\s*$(?![\\s\\S]))", "gim")) || [])
  .map((g) => g.replace(new RegExp("^(?:;|" + TAG + "|begin|then|else|loop)?\\s*", "i"), "") + ";");

/* the md5 of each function's body, as read back from production after the apply (the record's note): pinned in section 1,
   and the md5s check 17 of the grant audit compares production's bodies with (section 3), so the two move together */
const BODY = { available_for_game: "3843e936054ae14081b158c3dc36ed2c", market_pool_request_asked: "3a7b3cb0887e9578a17946ff5e4102c8", market_pool_request_counts: "33755f2258bc8b1648a515c35421bc33" };

console.log("1. The database record");
const FNS = ["available_for_game", "market_pool_request_asked", "market_pool_request_counts"];
A("this record defines each of its three functions once, in a statement, and is their live definition: no record of its day or later names anything it set up outside a comment, apart from its reviewed readers",
  FNS.every((n) => defOf(n).n === 1 && !!defOf(n).body) && !touchers.length,
  FNS.filter((n) => !(defOf(n).n === 1 && defOf(n).body)).map((n) => n + ": defined " + defOf(n).n + " times in a statement")
    .concat(touchers.map((x) => x.f + " names " + x.n.join(", ") + " (review it: one that changes any of it moves these checks and pins to itself; one that only reads it joins READERS)")).join("; "));
A("...and runs no SQL built as a string: no execute starts a statement in it (its other executes are a trigger's, a grant's and the self-check's privilege names), so nothing it runs can define, patch or grant out of sight (fourth review)",
  !/(?:^|;|\b(?:begin|then|else|loop)\b)\s*execute\b/im.test(stmts), (stmts.match(/(?:^|;|\b(?:begin|then|else|loop)\b)\s*execute\b[^\n]{0,60}/im) || [""])[0]);
/* fifth review: those checks once read the record through patterns that did not know strings, so a string holding --
   could hide the rest of its line from them. Round six reads it with sqlRead, which ends each string, name and dollar
   quote where Postgres does; what is left is that the record reads to its end, as it did when it was applied */
A("...and it reads to its end as Postgres reads it: no quote, dollar quote or comment left open (round six)", !sqlRead(sql).open, sqlRead(sql).open);
/* sixth review: the record is applied (migration v585_tc_request_asked_count, 2026-12-17 22:19 UTC), so its code never
   changes again; only its comments may (a numbering note, a data fix's record). The checks above each name the spellings
   they look for, and Postgres accepts more (a U& name, a grant inside create schema, a helper's body under a tag with a
   digit, default privileges, a cron job, a rename, a dropped trigger), so the whole of its code, its comments blanked and
   its spaces collapsed, is pinned as its bodies are. The pin rests on sqlRead finding every comment exactly */
A("the record's code is pinned: comments aside and spaces collapsed, its md5 is the one this test was reviewed with (sixth review)",
  codeOf(sql) === "ad664f68117543b98a6852794d85f459", codeOf(sql));
A("the record quotes the approval and the rule it counts for", flat(sql).includes("Approve all (a)") && flat(sql).includes(E17), "");
A("it waits at most two seconds for the table's lock, so the site's reads never queue behind a long wait for it",
  /set local lock_timeout = '2s';/.test(stmts) && stmts.indexOf("set local lock_timeout") < stmts.indexOf("alter table public.market_pool_requests"));
const afg = fnOf("available_for_game");
A("public.available_for_game reads an answer as the site does: the week's row, the night by its Eastern day among the week's game days, that night's answer for the game, and the night's own answer only when it holds none per game",
  /returns boolean\s+language sql\s+stable\s+security definer\s+set search_path to ''/.test(afg)
  && afg.includes("case when nullif(nullif(a.nights -> k.nk -> 'games', '{}'::jsonb), 'null'::jsonb) is not null")
  && afg.includes("then a.nights -> k.nk -> 'games' ->> p_game::text = 'yes'") && afg.includes("else a.nights -> k.nk ->> 'st' = 'yes' end")
  && afg.includes("case coalesce(g.stage, 'regular') when 'preseason' then 'pre' when 'playoff' then 'po' else 'w' end")
  && afg.includes("'n' || (select count(distinct (x.scheduled_at at time zone 'America/New_York')::date)")
  && afg.includes("and coalesce(x.stage, 'regular') = coalesce(g.stage, 'regular')") && afg.includes("<= (g.scheduled_at at time zone 'America/New_York')::date) as nk")
  && afg.includes("where x.season_id = g.season_id and x.week = g.week") && afg.includes("where g.id = p_game) k")
  && afg.includes("join public.availability a on a.season_id = k.season_id and a.profile_id = p_profile and a.week_key = k.wk), false)")
  && /\), false\)\n\$\$;$/.test(afg), afg.slice(0, 300));
A("...word for word (the md5 of its body): a later record that changes the reading fails here until it, the site's reading (section 2) and the trigger's count are reviewed together",
  md5(defOf("available_for_game").body) === BODY.available_for_game, md5(defOf("available_for_game").body));
A("...and keeps its grants: no API role may run it (the trigger and the camp alert's roster-first check call it)", grants.every((g) => !/\bavailable_for_game\b/i.test(g)));
A("the two counts are nullable integers, and this record grants nothing on the table to anyone", stmts.includes("alter table public.market_pool_requests\n  add column asked_available integer,\n  add column asked_eligible integer;")
  && grants.every((g) => !/\b(asked_available|asked_eligible|market_pool_requests)\b/i.test(g)));
const trg = fnOf("market_pool_request_asked");
A("the trigger function takes the count as the request is written: the club's active rostered players this season, no camp squad, none suspended or banned, and how many of them said Available for the game",
  trg.includes("select count(*)::int, (count(*) filter (where public.available_for_game(rs.profile_id, new.game_id)))::int\n    into new.asked_eligible, new.asked_available")
  && trg.includes("where rs.season_id = new.season_id and rs.team_id = new.team_id and rs.status = 'active'") && trg.includes("and rs.squad is distinct from 'tc'")
  && trg.includes("and not public.is_suspended(rs.profile_id) and not public.is_banned(rs.profile_id);") && /security definer\s+set search_path to ''/.test(trg), trg.slice(0, 400));
A("...keeps it as taken: an update never changes either count, whatever it names",
  trg.includes("if tg_op = 'UPDATE' then\n    new.asked_available := old.asked_available;\n    new.asked_eligible := old.asked_eligible;\n    return new;\n  end if;"));
A("...and refuses nothing: a breach is for the league office under Chapter 7 (Rule S2.5)", !/raise exception/.test(trg) && flat(sql).includes("is dealt with by the league office under Chapter 7"));
A("one trigger runs it, before the insert and before an update that names either count",
  stmts.includes("create trigger market_pool_requests_asked\n  before insert or update of asked_available, asked_eligible on public.market_pool_requests\n  for each row execute function public.market_pool_request_asked();")
  && stmts.includes("revoke all on function public.market_pool_request_asked() from public, anon, authenticated;"));
const door = fnOf("market_pool_request_counts");
A("the staff door: league staff and the commissioners read the counts; anyone else is refused, never answered empty",
  door.includes("returns table(id uuid, asked_available integer, asked_eligible integer)") && /stable\s+security definer\s+set search_path to ''/.test(door)
  && door.includes("if not (public.is_staff() or public.is_commissioner()) then\n    raise exception 'Only league staff can read the counts taken at training camp requests.' using errcode = '42501';")
  && door.includes("select q.id, q.asked_available, q.asked_eligible from public.market_pool_requests q where q.id = any(p_requests);"), door.slice(0, 300));
A("...executable by a signed-in member alone (the gate decides), never by anon or PUBLIC: the record's only grant",
  stmts.includes("revoke all on function public.market_pool_request_counts(uuid[]) from public, anon, authenticated;\ngrant execute on function public.market_pool_request_counts(uuid[]) to authenticated;")
  && same(grants, ["grant execute on function public.market_pool_request_counts(uuid[]) to authenticated;"]), grants.join(" | "));
A("...and the trigger and the staff door are pinned word for word too: the md5 of each body, as read back from production after the apply",
  md5(defOf("market_pool_request_asked").body) === BODY.market_pool_request_asked && md5(defOf("market_pool_request_counts").body) === BODY.market_pool_request_counts,
  [md5(defOf("market_pool_request_asked").body), md5(defOf("market_pool_request_counts").body)]);
A("the migration checks itself and raises when anything is off", count(stmts, "raise exception 'v5.85 check:") === 11 && stmts.includes("do $chk$"));
A("the rehearsal: one rolled-back transaction ending in an uncaught raise, never caught, its result in the record",
  /raise exception 'REHEARSAL OK: A % answers/.test(reh) && !/exception\s+when/i.test(sql + reh) && !/\b(begin|commit);/i.test(reh.replace(/do \$probe\$[\s\S]*$/, ""))
  && sql.includes("-- REHEARSAL OK: A 1053 answers of 117 rostered players' club games compared (696 of them Available), 0 read differently"));
A("...and the apply", sql.includes("-- Applied 2026-12-17 at 22:19 UTC as migration v585_tc_request_asked_count; its self-check passed."));
A("...and its numbering: built, rehearsed and applied as v5.85, shipped as this version",
  count(sql, "-- Numbering: built, rehearsed and applied as v5.85 (migration v585_tc_request_asked_count") === 1 && sql.includes("shipped as v" + VER + ", the next number free on origin"));
A("the record keeps the house rules: no dashes", !DASHES.test(sql) && !DASHES.test(reh));

console.log("\n2. One reading of an answer, in both languages");
/* if anything here changes, public.available_for_game must change with it (a new sql/ record), and this pin with both;
   each function is pinned whole, and so is the Eastern day the site keys a night by (v5.85 review) */
const WEEKKEY = 'function weekKey(g) { return (g.stage === "preseason" ? "pre" : g.stage === "playoff" ? "po" : "w") + g.week; }';
const NIGHTKEY = 'function nightKey(g) {\n    var days = []; M.games.forEach(function (x) { if (x.week === g.week && (x.stage || "regular") === (g.stage || "regular") && days.indexOf(x.night) < 0) days.push(x.night); });\n    return "n" + (days.sort().indexOf(g.night) + 1);\n  }';
const AVGAME = 'function avGame(nights, g) {\n    var n = nights && nights[nightKey(g)]; if (!n) return null;\n    if (n.games && n.games[g.id]) return n.games[g.id] === "yes" ? "yes" : n.games[g.id] === "no" ? "no" : null;\n    if (!n.games || !Object.keys(n.games).length) return n.st === "yes" ? "yes" : n.st === "no" ? "no" : null;\n    return null;\n  }';
A("the site keys a game's week as the database does (w, pre, po and the week)", count(lu, WEEKKEY) === 1);
A("...its night by its place among the week's game days of its stage, every game counted (nightKey, whole)", count(lu, NIGHTKEY) === 1);
A("...and reads that night's answer for the game, the night's own answer only when it holds none per game, and nothing else as a yes (avGame, whole)", count(lu, AVGAME) === 1);
const md = R("src/s2/js/model.js");
A("...a game's night is its Eastern day, as the database's America/New_York date is (src/s2/js/model.js)",
  md.includes('const TZ = "America/New_York";') && md.includes('day: new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }),')
  && md.includes('M.etDay = fmt("day");') && md.includes("x.night = M.etDay(g.at);"));
A("...and the request doors judge a suspension as the count does: one that runs now and covers play (v5.84 model.js suspended), public.is_suspended as the request is made, its limit marked",
  md.includes('M.suspensions.forEach((x) => { if (x.running && (x.scope === "play" || x.scope === "both") && P[x.profile_id]) P[x.profile_id].suspended = true; });')
  && trg.includes("and not public.is_suspended(rs.profile_id)") && sql.includes("-- shortcut: a suspension is judged as the request is made, not for its game"));

console.log("\n3. The grant audit");
A("check 12 lists the two counts as private on purpose", audit.includes("'market_pool_requests.code_dm_at', 'market_pool_requests.asked_available', 'market_pool_requests.asked_eligible',"));
/* round seven: checks 15, 16 and 17 are pinned whole, each read from its heading to the next check's heading as Postgres
   reads it (uncomment), as tools/grant-audit-column-grants-v549.test.cjs pins checks 8 and 11b: a clause deleted, changed,
   added or commented out fails here. The line pins of round six passed a check commented out with the union all beside
   it, and a left join made an inner one, which gives no row for a missing trigger. The union all above 15 is check 14's,
   pinned whole in tools/inbox-read-hide-v557.test.cjs. Check 17's md5s are BODY, the pins of section 1, so a body pin
   moved without the audit fails here */
const sectionOf = (t, mark) => { const i = t.indexOf(mark); if (i < 0) return ""; const re = /\n-- \d+[a-z]?\) /g; re.lastIndex = i + 1; const m = re.exec(t); return t.slice(i, m ? m.index + 1 : t.length); };
const auditSection = (mark) => sectionOf(audit, mark);
/* ninth review: each section's code is read with the whole audit's comments (blankComments keeps offsets), so a comment
   opened in an earlier check and closed in one of these is one here too, as Postgres reads it; read alone, a section took
   such a comment's end for code. Tenth review: a function of the text, its blanked copy and the mark (codeIn), checked
   on an audit made up here.
   shortcut: grant-audit-column-grants-v549 and inbox-read-hide-v557 still read their sections alone, so a block comment
   that spans checks can hide check 8, 11b or 14 from them; revisit when either file is next touched */
const codeIn = (t, blank, mark) => { const s = sectionOf(t, mark), i = t.indexOf(mark); return !s ? "" : blank.slice(i, i + s.length).split("\n").map((l) => l.trimEnd()).filter((l) => l.trim()).join("\n"); };
const auditBlank = blankComments(audit);
const auditCode = (mark) => codeIn(audit, auditBlank, mark);
const FA = "-- 1) a\nselect 1\nunion all\n/*\n-- 2) b\nselect 2\nunion all\n-- 3) c */\nselect 3\n-- 4) d\nselect 4\n";
A("each section is read with the whole audit's comments: on an audit made up here, a comment opened in one check and closed in a later check's heading hides the check between, and read alone it would not (tenth review)",
  same(["-- 2) b", "-- 3) c", "-- 4) d"].map((m) => codeIn(FA, blankComments(FA), m)), ["", "select 3", "select 4"])
  && uncomment(sectionOf(FA, "-- 2) b")).includes("select 2"));
const C15_CODE = "select 'request-counts-readable', r.role || ' market_pool_requests.' || c.col, '', r.role = 'anon'\nfrom unnest(array['anon','authenticated']) r(role), unnest(array['asked_available','asked_eligible']) c(col)\nwhere has_column_privilege(r.role, 'public.market_pool_requests', c.col, 'SELECT')\nunion all";
const C16_CODE = "select 'request-count-trigger-off', 'market_pool_requests.market_pool_requests_asked', coalesce(t.tgenabled::text || ' ' || pg_get_triggerdef(t.oid), 'missing'), false\nfrom (select 1) one\nleft join pg_catalog.pg_trigger t\n  on t.tgrelid = to_regclass('public.market_pool_requests')::oid and t.tgname = 'market_pool_requests_asked' and not t.tgisinternal\nwhere t.oid is null or t.tgenabled <> 'O' or t.tgfoid is distinct from to_regprocedure('public.market_pool_request_asked()')::oid\n   or pg_get_triggerdef(t.oid) !~ 'BEFORE INSERT OR UPDATE OF asked_available, asked_eligible ON (public\\.)?market_pool_requests FOR EACH ROW EXECUTE FUNCTION (public\\.)?market_pool_request_asked\\(\\)$'\nunion all";
const C17_CODE = "select 'request-count-body-changed', f.sig, coalesce(md5(p.prosrc), 'missing'), false\nfrom (values ('public.available_for_game(uuid,uuid)', '" + BODY.available_for_game + "'),\n             ('public.market_pool_request_asked()', '" + BODY.market_pool_request_asked + "'),\n             ('public.market_pool_request_counts(uuid[])', '" + BODY.market_pool_request_counts + "')) f(sig, want)\nleft join pg_catalog.pg_proc p on p.oid = to_regprocedure(f.sig)\nwhere md5(p.prosrc) is distinct from f.want\nunion all";
/* tenth review: check 18 reads every function of the name, as check 4 reads its list, so a copy with other arguments (born
   runnable by every API role) is a row too */
const C18_CODE = "select 'availability-reader-callable', p.oid::regprocedure::text, r.role, r.role = 'anon'\nfrom pg_catalog.pg_proc p, unnest(array['anon','authenticated']) r(role)\nwhere p.pronamespace = 'public'::regnamespace and p.proname = 'available_for_game'\n  and has_function_privilege(r.role, p.oid, 'EXECUTE')\nunion all";
const at = (mark) => audit.indexOf(mark), C4 = "-- 4) client RPCs";
A("checks 15, 16, 17 and 18 each appear once, in that order, after check 14 and before check 4, for the reason 13 gives",
  ["-- 15) (v5.85)", "-- 16) (v5.85)", "-- 17) (v5.85)", "-- 18) (v5.85)"].every((m) => count(audit, m) === 1)
  && at("-- 14)") < at("-- 15) (v5.85)") && at("-- 15) (v5.85)") < at("-- 16) (v5.85)") && at("-- 16) (v5.85)") < at("-- 17) (v5.85)")
  && at("-- 17) (v5.85)") < at("-- 18) (v5.85)") && at("-- 18) (v5.85)") < at(C4));
A("check 15 reports either count readable by anon or a signed-in member (pinned whole)", auditCode("-- 15) (v5.85)") === C15_CODE, auditCode("-- 15) (v5.85)"));
A("check 16 reports the trigger that takes the counts missing, switched off, out of its shape (before an insert and an update of either count, each row, no WHEN) or firing another function (pinned whole; sixth and seventh reviews)",
  auditCode("-- 16) (v5.85)") === C16_CODE, auditCode("-- 16) (v5.85)"));
A("check 17 reports a body the counts rest on changed in place, missing or renamed away, by the md5s section 1 pins (pinned whole; seventh review)",
  auditCode("-- 17) (v5.85)") === C17_CODE, auditCode("-- 17) (v5.85)"));
A("check 18 reports the reader of an answer runnable by anon or a signed-in member, who could then read any member's answer for any game (pinned whole; ninth review)",
  auditCode("-- 18) (v5.85)") === C18_CODE, auditCode("-- 18) (v5.85)"));
A("check 4b's own list names the staff door, which the desk calls (read as tools/sql/client-rpcs.cjs reads it for --write; ninth review), in its code and not in a comment (tenth review)",
  require(path.join(root, "tools/sql/client-rpcs.cjs")).listed(audit).gen.includes("market_pool_request_counts")
  && count(audit, "-- 4b)") === 1 && auditCode("-- 4b)").includes("'market_pool_request_counts'"));

console.log("\n4. The desk");
A("the week's read asks the staff door for the counts of the requests it read, through the one read door, and keeps them by request",
  avCode.includes('var asked = qids.length ? rd(function (c) { return c.rpc("market_pool_request_counts", { p_requests: qids }); }) : Promise.resolve([]);')
  && avCode.includes("return Promise.all([avOf(camp), asked]).then(function (z) { return [y[0], y[1], y[2].concat(z[0]), z[1]]; });")
  && avCode.includes("R.ask = {}; y[3].forEach(function (a) { R.ask[a.id] = a; });") && avCode.includes("lu: {}, av: {}, ask: {} });"));
const src = (avCode.match(/\n  function askLine\(a\) \{[\s\S]*?\n  \}\n/) || [""])[0];   /* the page's code: a commented-out askLine is not one (fourth review) */
/* tenth review: the line and the mark share one test of a count (askCount), run from its own source with each */
const csrc = (avCode.match(/\n  function askCount\(a\) \{[^\n]*\n/) || [""])[0];
const box = { console: { error: function () { box.logged = (box.logged || 0) + 1; } } }; vm.createContext(box);   /* ninth review: a broken count is logged */
let askLine = null;
try { vm.runInContext(csrc + src + "\nthis.askLine = askLine;", box); askLine = box.askLine; } catch (e) { askLine = null; }
A("askLine is one function, its source found once in the page's code, and so is askCount", !!src && !!csrc && count(avCode, "function askLine(a) {") === 1 && count(avCode, "function askCount(a) {") === 1 && typeof askLine === "function");
if (askLine) {
  A("...a request with its count: how many had said Available, of the club's eligible rostered players, when it was asked",
    askLine({ id: "q", asked_available: 6, asked_eligible: 15 }) === "When this was asked, 6 of the club's 15 eligible rostered players had said Available for this game.");
  A("...a club with no eligible rostered player then says so, never 0 of 0", askLine({ id: "q", asked_available: 0, asked_eligible: 0 }) === "When this was asked, the club had no eligible rostered player.");
  A("...a request made before the league began taking the count (the apply, 22:19 UTC) says it carries none", askLine({ id: "q", asked_available: null, asked_eligible: null }) === "Asked before the league began recording, at each request, how many of the club's eligible rostered players had said Available.");
  A("...and one missing from the answer says so, never reads as a count", askLine(undefined) === "The count taken when this was asked is not in the league's answer. Reload the page to read it again.");
  /* ninth review: none of fifteen is a count; a count given as anything but two numbers, or one null and one not, is logged
     and said as missing, never read as a count or as a request made before the count began */
  A("...none of fifteen who had said Available is a count too, never a request made before the count began",
    askLine({ id: "q", asked_available: 0, asked_eligible: 15 }) === "When this was asked, 0 of the club's 15 eligible rostered players had said Available for this game.");
  const MISS = "The count taken when this was asked is not in the league's answer. Reload the page to read it again.";
  box.logged = 0;
  A("...and a count that is not two numbers, one with neither field among them, is logged and said as missing (ninth and tenth reviews)",
    askLine({ id: "q", asked_available: "6", asked_eligible: 15 }) === MISS && askLine({ id: "q", asked_available: null, asked_eligible: 15 }) === MISS
    && askLine({ id: "q", asked_available: 6 }) === MISS && askLine({ id: "q" }) === MISS && box.logged === 4, box.logged);
}
/* ninth review: the mark run on its own source, as askLine is (the pin before it read its text alone) */
const msrc = (avCode.match(/\n  function askMark\(a\) \{[^\n]*\n/) || [""])[0], mbox = { HQ: { SLOTS: ["LW", "C", "RW", "LD", "RD", "G"] } };
vm.createContext(mbox);
let askMark = null;
try { vm.runInContext(csrc + msrc + "\nthis.askMark = askMark;", mbox); askMark = mbox.askMark; } catch (e) { askMark = null; }
A("the mark, run on its own source: six or more of the eligible rostered players when asked marks a request; five or fewer, none recorded, none in the answer or a count the line says is missing never (tenth review); it is given the count alone, so neither what became of the request nor today's answers can move it",
  typeof askMark === "function" && askMark.length === 1 && count(avCode, "function askMark(a) {") === 1 && !/\bR\.|\bq\.|status/.test(msrc)
  && askMark({ asked_available: 6, asked_eligible: 15 }) === true && askMark({ asked_available: 15, asked_eligible: 15 }) === true
  && askMark({ asked_available: 5, asked_eligible: 15 }) === false && askMark({ asked_available: 2, asked_eligible: 16 }) === false
  && askMark({ asked_available: null, asked_eligible: null }) === false && askMark(undefined) === false && askMark({ asked_available: "6", asked_eligible: 15 }) === false
  && askMark({ asked_available: 6 }) === false && askMark({ asked_available: 6, asked_eligible: "15" }) === false && askMark({ asked_available: 6, asked_eligible: null }) === false, msrc);
A("...and each request is marked by it from its own count, its count line beside it (the page's code)",
  avCode.includes("var a = R.ask[q.id], flags = [], sp = q.status === \"accepted\" ? spotOf(x, R, g, q) : null;")
  && avCode.includes("if (askMark(a)) flags.push([\"warn\", \"Roster could ice a lineup when asked\"]);")
  && avCode.includes("'<span class=\"sub dk-avail-n\">' + askLine(a) + \"</span>\" +"));
/* tenth review: the row run on its own source too (campRow, with the page's STATE, ENDED, askCount, askLine and askMark),
   over stubs where eight of the club's rostered players say Available now and two of them sit while an accepted camp
   player dresses: each request's mark and count line come from its own count alone, whatever became of it and whatever
   the answers say now, and an accepted one's callout opens its row. tools/ui/deskavail drives the same cases in a browser,
   which npm test does not run. The counts are written once by the read and read once by the row (R.ask, three times) */
const grab = (re) => (avCode.match(re) || [""])[0];
const rowSrc = [grab(/\n  var STATE = \{[^\n]*\n/), grab(/\n  var ENDED = \{[^\n]*\n/), csrc, src, msrc, grab(/\n  function campRow\(x, R, g, q\) \{[\s\S]*?\n  \}\n/)];
const yes8 = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"].map((id) => ({ id: id, tag: id, pos: "C" }));
const rowBox = { console: { error: function () {} }, esc: (s) => String(s), M: { etDateTime: (s) => s },
  HQ: { SLOTS: ["LW", "C", "RW", "LD", "RD", "G"], opp: () => "OPP", tag: (c, t) => "[" + t + "]" },
  person: (pid) => ({ id: pid, tag: "Camp " + pid, pos: "LW" }), rosterAt: () => yes8, avFn: () => () => "yes",
  spotOf: () => ({ line: "Dressed at LW on the club's filed lineup.", bench: [{ p: yes8[6] }, { p: yes8[7] }], rest: [] }),
  benchHtml: (bench) => "<CALLOUT " + bench.length + ">", restHtml: () => "rest" };
vm.createContext(rowBox);
let campRow = null;
try { vm.runInContext(rowSrc.join("") + "\nthis.campRow = campRow;", rowBox); campRow = rowBox.campRow; } catch (e) { campRow = null; }
const MARK = "Roster could ice a lineup when asked", countLine = (n) => "When this was asked, " + n + " of the club's 16 eligible rostered players had said Available for this game.";
const rowR = { ask: { w: { id: "w", asked_available: 2, asked_eligible: 16 }, l: { id: "l", asked_available: 6, asked_eligible: 16 }, a: { id: "a", asked_available: 5, asked_eligible: 16 } } };
const rowG = { id: "g", home: "BOS", time: "9:00 PM", state: "upcoming" }, rowOf = (q) => (campRow ? campRow({ code: "BOS" }, rowR, rowG, q) : "");
const rw = rowOf({ id: "w", profile_id: "c1", status: "pending", created_at: "t" }), rl = rowOf({ id: "l", profile_id: "c2", status: "lapsed", created_at: "t", ended_at: "t2" });
const ra = rowOf({ id: "a", profile_id: "c3", status: "accepted", created_at: "t", answered_at: "t1" });
A("the row, run on its own source: a request waiting, asked when two had said Available, shows its own count and no mark while eight say Available now; one lapsed, asked when six had, is marked though it ended; one accepted, asked when five had, is not marked and opens with the callout for the two benched now (tenth review)",
  rowSrc.every(Boolean) && typeof campRow === "function"
  && rw.includes(countLine(2)) && !rw.includes(MARK) && rl.includes(countLine(6)) && rl.includes(MARK)
  && ra.includes(countLine(5)) && !ra.includes(MARK) && ra.indexOf("<CALLOUT 2>") > 0 && ra.indexOf("<CALLOUT 2>") < ra.indexOf("Camp c3")
  && count(avCode, "R.ask") === 3, [rw, rl, ra].join(" | "));
A("...and the page's text has no inPlay, no call to canIce and no inPlay shortcut left (the request's count is the database's)",
  !av.includes("function inPlay(") && !av.includes("HQ.canIce(") && !av.includes("the read has no time\n     for each answer, so the desk cannot tell"));
/* ninth review: what the callout reads is run in tools/desk-benched-v581.test.cjs (spotOf, a request asked at four while
   seven say Available now); here, its comment */
A("the comment above overRoster says the callout and the players not dressed read every answer as it stands, a late one included (Rule 5.1)",
  av.includes("the same bench (spotOf: empty unless the camp player is on the six). Both read every answer as it stands, a late one\n     included (Rule 5.1; v5.82) */"));
A("the section's sentence says the count is as the answers stood when the request was made, and the rule",
  /* tenth review: an eligible rostered player, the rule's own word */
  av.includes("with how many of the club's eligible rostered players had said Available for that game when it was made. A club may ask for a camp player only for a game in which fewer than six had, so a request made with six or more is marked, and no camp player may play while an eligible rostered player who said Available sits, whatever their position (Rule S2.5)."));
/* ninth review: a player suspended now, left out of a game still to come as Team HQ leaves them out (v5.84), run on
   rosterAt's own source; the grid draws them under Team HQ's own heading for them */
const rsrc = (avCode.match(/\n  function rosterAt\(x, g\) \{[^\n]*\n/) || [""])[0];
/* tenth review: rosterAt reads soonOn, one test of a night with a game still to come for the grid's group and every count */
const ssrc = (avCode.match(/\n  function soonOn\(x, night\) \{[^\n]*\n/) || [""])[0];
const rbox = { ownOf: () => [{ id: "a" }, { id: "s", suspended: true }, { id: "t" }], tenAt: (p) => ({ squad: p.id === "t" ? "tc" : "pro" }) };
vm.createContext(rbox);
let rosterAt = null;
try { vm.runInContext(ssrc + rsrc + "\nthis.rosterAt = rosterAt;", rbox); rosterAt = rbox.rosterAt; } catch (e) { rosterAt = null; }
const idsOf = (l) => (l || []).map((p) => p.id);
/* the week's games as [night, state] pairs, and one game of it */
const wkOf = (list) => ({ code: "BOS", w: { games: list.map((s) => ({ night: s[0], state: s[1] })) } }), gm = (night, state) => ({ night: night, state: state, at: "t" });
A("a player suspended now is not one of the club's rostered players for any game of a night with a game still to come, one begun that night included, and is for every game of a night whose games have all begun (rosterAt and soonOn, run on their own source; ninth and tenth reviews)",
  typeof rosterAt === "function" && !!ssrc && count(avCode, "function soonOn(x, night) {") === 1
  && same(idsOf(rosterAt(wkOf([["n1", "upcoming"]]), gm("n1", "upcoming"))), ["a"])
  && same(idsOf(rosterAt(wkOf([["n1", "live"], ["n1", "upcoming"]]), gm("n1", "live"))), ["a"])
  && same(idsOf(rosterAt(wkOf([["n1", "final"], ["n1", "live"], ["n2", "upcoming"]]), gm("n1", "live"))), ["a", "s"])
  && same(idsOf(rosterAt(wkOf([["n1", "final"], ["n2", "upcoming"]]), gm("n1", "final"))), ["a", "s"]), ssrc + rsrc);
/* tenth review: the grid run on its own source too (gridHtml with soonOn), HQ.gridFor handing back the groups it is given */
const gsrc = grab(/\n  function gridHtml\(x, R\) \{[\s\S]*?\n  \}\n/);
const gbox = { ownOf: () => [{ id: "a" }, { id: "s", suspended: true }], person: () => ({}), stateBox: () => "", esc: String, avFn: () => null,
  rosterAt: () => [], M: { byRink: () => 0 }, HQ: { gridFor: (o) => o } };
vm.createContext(gbox);
let gridHtml = null;
try { vm.runInContext(ssrc + gsrc + "\nthis.gridHtml = gridHtml;", gbox); gridHtml = gbox.gridHtml; } catch (e) { gridHtml = null; }
const groupsOf = (state) => { const o = gridHtml ? gridHtml({ code: "BOS", team: { full: "Boston" }, n: { night: "n1", label: "Wed", games: [{ id: "g1" }] }, w: { games: [{ night: "n1", state: state }] } }, { rq: [] }) : null;
  return o && o.groups ? o.groups.map((gr) => gr[0] + ":" + idsOf(gr[1]).join(",")).join(" | ") : ""; };
A("...and the grid draws them apart for that same night, by the same test, under Team HQ's own heading for them and not under Active roster (v5.84 hq.js gridInner; tenth review), and with everyone else on a night whose games have all begun (run on its own source)",
  !!gsrc && typeof gridHtml === "function"
  && groupsOf("upcoming") === "Active roster:a | Suspended, cannot dress (Rule 7.2):s | Training camp:"
  && groupsOf("final") === "Active roster:a,s | Suspended, cannot dress (Rule 7.2): | Training camp:"
  && avCode.includes("var soon = soonOn(x, x.n.night), out = function (p) { return soon && !!p.suspended; };")
  && avCode.includes('[["Active roster", own.filter(function (p) { return !out(p); })],')
  && avCode.includes("[\"Suspended, cannot dress (Rule 7.2)\", own.filter(out)]") && R("src/s2/js/pages/hq.js").includes("[\"Suspended, cannot dress (Rule 7.2)\", out]"));
/* tenth review: a read again over a failure shows the wait, and a change marks every week read, off screen too */
A("the pulse's code keeps a change that lands while the week is read and reads the week once more when that read settles, either way, showing the wait over a failure, and marks every other week read as out of date (its text; tools/ui/deskavail drives it; ninth and tenth reviews)",
  avCode.includes("    if (R.p) R.again = true;\n    else if (R.state === \"ready\") load(x, R);")
  && avCode.includes("function again(x, R) { if (!R.again) return; R.again = false; var shown = R.state === \"error\"; load(x, R); if (shown) repaint(R.key); }")
  && avCode.includes("    var S = reads(); Object.keys(S).forEach(function (k) { if (S[k].p) S[k].again = true; else S[k].at = 0; });\n    if (DESK.st.view !== \"availability\" || !$(\"#dkAvailBody\")) return;")
  && count(avCode, "      again(x, R);\n") === 2);
A("the header quotes the rule once, by version", count(flat(av), E17) === 1 && av.includes('v5.85 (Rule S2.5; commissioner, 2026-12-17, "Approve all (a)":'));
A("the browser suite drives it (its v5.85 checks are there, the refused read too), and its header quotes the rule",
  count(ui, "v5.85") >= 8 && count(flat(ui), E17) === 1 && ui.includes('W.fail === "counts"') && ui.includes("W.asks.length === 1"));
A("the changed code keeps the house rules: no dashes", !DASHES.test(av) && !DASHES.test(ui) && !DASHES.test(src));

console.log("\n5. The rulebook and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const s25 = (ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections).find((x) => x.id === "S2.5") || { paragraphs: [] }).paragraphs.join(" ");
A("Rule S2.5 says the count is the one when the request is made, the rule this page reads (rendered)", s25.includes(E17), s25.slice(0, 600));
const P3 = "On the Staff Desk, each request also shows how many of the club's eligible rostered players had said they were available for that game when the request was made and, where the pool player is on the club's filed lineup for that game, every eligible rostered player who has said they are available for it and is not on that lineup.";   /* "eligible": ninth review, the desk leaves a suspended player out of a game still to come */
A("...and its Staff Desk sentence says what this page shows: the count taken when the request was made, and who said Available and is not on the lineup, the old sentence gone (rendered)",
  count(s25, P3) === 1 && !s25.includes("shows the number of the club's rostered players who have said they are available"), s25.slice(-1200));
A("...and the Season 2 site's copy of the book carries it (src/s2/js/rulebook.js)", count(R("src/s2/js/rulebook.js"), P3) === 1);
const log = (rb.changelog || []).find((x) => x.version === VER), logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
A("the changelog has this version's entry (" + VER + ", " + DATE + "), its keys in the order the build reads", !!log && log.dateIso === DATE && same(Object.keys(log), ["version", "dateIso", "summary", "items"]), JSON.stringify(log && Object.keys(log)));
A("...it says what changed: the count taken when the request was made and kept, read on the Staff Desk, the mark, the rule (Rule S2.5), and when the count began",
  /Staff Desk/.test(logT) && /when the request (was|is) made/.test(logT) && /keeps it/.test(logT) && /Roster could ice a lineup when asked/.test(logT) && /Rule S2\.5/.test(logT) && /before the league began recording the count \(5:19 PM ET on December 17\)/.test(logT), logT);
/* the entry names the release that put the limit on the site's own request doors by the number it shipped as. Fifth
   review: any earlier entry that mentions training camp passed, and a number left behind by a renumber (tonight's numbers
   moved three times) would have told staff the wrong release. That release is the rulebook session's, built as v5.84: its
   own records carry its shipping number ("Numbering: built and rehearsed as v5.84, shipped as vX.YY", written at its push),
   and this record's note names it, so both are read here, with the item's second number */
const vnum = (v) => { const p = String(v).split("."); return Number(p[0]) * 100 + Number(p[1]); };
const doorV = (/\bSince v(\d+\.\d{2}) the site itself sends no request\b/.exec(logT) || [])[1], doorE = doorV ? rb.changelog.find((x) => x.version === doorV) : null;
A("...the release it names for the site's own limit is an earlier entry, about training camp requests, named the same both times",
  !!doorE && vnum(doorV) < vnum(VER) && /training camp/i.test([doorE.summary].concat(doorE.items || []).join(" "))
  && (/\ba request made before v(\d+\.\d{2}) reached\b/.exec(logT) || [])[1] === doorV, doorV);
/* ninth review (S7): a record of that release is found by its numbering note, whatever its file is named */
const doorRecs = !doorV ? [] : fs.readdirSync(path.join(root, "sql")).filter((x) => x.endsWith(".sql") && !x.endsWith(".rehearsal.sql")
  && new RegExp("^-- Numbering: built and rehearsed as v5\\.84, shipped as v" + doorV.replace(".", "\\.") + "\\b", "m").test(R("sql/" + x)));
A("...and it is the rulebook session's (built as v5.84): its own records say they shipped as that number, and this record's note names it",
  doorRecs.length > 0 && (/\(built as v5\.84, shipped as v(\d+\.\d{2})\)/.exec(sql) || [])[1] === doorV, doorV + ": " + doorRecs.join(", "));
/* v5.85, after the tenth review: and no semicolons. The commissioner, 2026-12-22: "I dont like "-" or ";" in my sentences as
   it make it feel like AI." Staff and members read the entry */
A("...and keeps the house rules: no dashes, no spaced hyphens, no semicolons, neutral pronouns", !!log && !DASHES.test(logT) && !/ - /.test(logT) && !/;/.test(logT) && !/\b(he|his|him|himself|she|her|hers|herself)\b/i.test(logT));
/* the Season 2 copy carries each entry's version, date and summary, not its items (tools/s2-rulebook-js-build.cjs) */
A("the Season 2 site's copy of the book was rebuilt with it: its version, date and summary (src/s2/js/rulebook.js)",
  !!log && R("src/s2/js/rulebook.js").includes('"version":"' + VER + '","dateIso":"' + DATE + '","summary":"' + log.summary + '"'));

console.log("\n" + pass + "/" + (pass + fail) + " checks passed" + (fail ? "\n" + fail + " FAILED" : ""));
process.exit(fail ? 1 : 0);
