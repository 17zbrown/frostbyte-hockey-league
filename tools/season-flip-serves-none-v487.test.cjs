/* v4.87 (2026-12-01): the season flip serves no suspension. Commissioner, asked whether to send the fixes a read-only review
   of v4.84 confirmed: "Yes, send all fixes". v4.84 ended flip_season_status with "perform public.mark_served_suspensions()"
   and no exception boundary, so an error serving any suspension rolled back the tick's season changes. Pins the SQL record
   (the call removed, the old silent UPDATE not restored, the suspension-served job still scheduled), its rolled-back
   rehearsal (a due season-long suspension served once with one notice by mark_served_suspensions; the flip's transitions
   intact) and the changelog entry, found by version.
   Run: node tools/season-flip-serves-none-v487.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const flat = (t) => t.replace(/\n--\s?/g, " ").replace(/\s+/g, " ");

console.log("\n1. The SQL record");
const rec = R("sql/2026-12-01-season-flip-serves-none-v487.sql"), reh = R("sql/2026-12-01-season-flip-serves-none-v487.rehearsal.sql");
const body = rec.slice(rec.indexOf("do $patch$"));
A("the record quotes the go-ahead", flat(rec).includes('"Yes, send all fixes"'));
A("the anchor is the v4.84 call, matched exactly once", body.includes("  perform public.mark_served_suspensions();\n$a$;")
  && body.includes("if n <> 1 then raise exception 'v4.87: the flip_season_status anchor matched % times', n; end if;"));
const b = body.slice(body.indexOf("$b$"), body.lastIndexOf("$b$"));
A("the replacement is a comment only: no call, and the silent UPDATE is not restored",
  !/perform|update public\.suspensions/.test(b.replace(/\/\*[\s\S]*?\*\//g, "")) && /\/\* v4\.87: the flip serves no suspension\./.test(b));
A("it proves nothing else changed (the reverse replace gives the old text back)", body.includes("if replace(v_new, b, a) <> v_old then raise exception"));
A("self-checks: no call, no UPDATE, the transitions kept, the suspension-served job active",
  ["the flip still serves suspensions", "the silent UPDATE is back", "the flip lost its transitions", "the suspension-served job is not scheduled"].every((t) => body.includes(t)));
A("nothing here posts or DMs", !/discord_http_post|discord_dms|notify_staff_ch|club_notify/.test(body));

console.log("\n2. The rehearsal");
const between = reh.slice(reh.indexOf("-- >>> record\n") + "-- >>> record\n".length, reh.indexOf("-- <<< record\n"));
A("the rehearsal carries the record byte for byte", between === body, between.length + " vs " + body.length);
A("a due season-long suspension: the flip leaves it, mark_served_suspensions serves it with one notice, a second run adds none",
  reh.includes("values (y, 'rehearsal', 'seasons', 1, 'play', 'ice') returning id into sid;") && reh.includes("if snap1 is distinct from snap0 then raise exception 'R2: the flip changed a suspension'; end if;")
  && reh.includes("if st <> 'served' or n <> 1 or n2 <> 1 or at1 is distinct from at0 then"));
A("the flip still starts a season, closes its sign-ups and opens the next", reh.includes("if v_n <> 1 or s2.status <> 'active' or s2.registration_open or s3.id is null"));
A("the rehearsal ends in an uncaught raise and never commits",
  reh.trimEnd().split("\n").pop() === "do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;" && !/^\s*commit\s*;/im.test(reh));
A("both files record the result", [rec, reh].every((s) => flat(s).includes("mark_served_suspensions served it with 1 notice, a second run added 0")
  && flat(s).includes("Season 3 inserted upcoming with sign-ups open, no suspension changed") && !/filled in after the run/.test(s)));

console.log("\n3. The changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const log = ctx.CG.CONTENT.rulebook.changelog.find((e) => e.version === "4.87");
A("v4.87 (found by version), plain words, no dashes", log && log.dateIso === "2026-12-01" && [log.summary].concat(log.items).every((t) => !/—|–| - /.test(t)));
A("...and it corrects the v4.84 claim that a club is told", log && log.items.some((i) => /correction to the v4\.84 notes/.test(i) && /A club is told only when the member is on its roster/.test(i)));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
