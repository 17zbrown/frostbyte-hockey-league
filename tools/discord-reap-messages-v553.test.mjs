// v5.53: the Discord reap's third list, messages by id ({"messages": {"<channel id>": ["<message id>", ...]}}).
// Run: node tools/discord-reap-messages-v553.test.mjs
//
// Commissioner, 2026-12-13, asked "Permanently delete the 1,622 old availability notices from the club rooms?": "Yes,
// delete them". No door deleted a single message before this (the reap took roles and channels, and only deployed code
// holds the bot token). This file drives jobs/discord-sync.js reapMessages against a stubbed Discord and pins the sweep's
// wiring and the SQL record that queued the notices. Discord ids are built here at run time: the repo is public and
// tools/s2-privacy.test.cjs keeps every 17 to 19 digit run out of the lines a checkout adds.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

process.env.SUPABASE_URL ||= "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "k";
process.env.DISCORD_BOT_TOKEN ||= "t";
process.env.DISCORD_GUILD_ID ||= "guild1";

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${p || x === undefined ? "" : "  — " + JSON.stringify(x)}`); };

/* a stubbed Discord: every call is logged; `answer` picks the status for one call */
const calls = [];
let answer = () => 204;
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url), m = opts.method || "GET";
  if (!u.startsWith("https://discord.com/api/v10")) throw new Error("unexpected fetch " + u);
  const p = u.slice("https://discord.com/api/v10".length);
  const call = { m, p, body: opts.body === undefined ? undefined : JSON.parse(opts.body) };
  calls.push(call);
  const s = answer(call);
  if (s === 204) return new Response(null, { status: 204 });
  return new Response(JSON.stringify({ message: "stub", code: s === 403 ? 50013 : 10008 }), { status: s, headers: { "content-type": "application/json", "retry-after": "0" } });
};

const { _internals: I } = await import(new URL("../jobs/discord-sync.js", import.meta.url).pathname);
const reap = I.reapMessages;
A("reapMessages and its call limit are exported for this file", typeof reap === "function" && I.REAP_MESSAGE_CALLS === 20, I.REAP_MESSAGE_CALLS);

const NOW = Date.parse("2026-12-13T19:00:00Z");
const DAY = 864e5;
let seq = 0;
const sf = (ms) => String(((BigInt(Math.round(ms)) - 1420070400000n) << 22n) + BigInt(++seq));   /* a snowflake at that time */
const CH = sf(Date.parse("2026-12-06T01:26:10Z")), CH2 = sf(Date.parse("2026-12-06T01:40:08Z"));
const msgs = (n, ageDays) => Array.from({ length: n }, () => sf(NOW - ageDays * DAY));
const run = async (byChannel) => { calls.length = 0; const sum = { errors: [] }; const rest = await reap(byChannel, sum, NOW); return { sum, rest, calls: calls.slice() }; };

/* 1. fresh messages go in one bulk call, the body exactly the ids (no flags or mentions added on the way) */
{
  const ids = msgs(3, 0.3);
  const { sum, rest, calls: c } = await run({ [CH]: ids });
  A("three fresh messages: one bulk delete in that room", c.length === 1 && c[0].m === "POST" && c[0].p === `/channels/${CH}/messages/bulk-delete`, c);
  A("the bulk body is exactly the message ids", JSON.stringify(c[0].body) === JSON.stringify({ messages: ids }), c[0].body);
  A("counted, nothing left, no error", sum.reapedMessages === 3 && Object.keys(rest).length === 0 && sum.errors.length === 0, { sum, rest });
}
/* 2. one fresh message cannot be bulk deleted (Discord takes 2 to 100), so it goes alone */
{
  const [id] = msgs(1, 1);
  const { calls: c } = await run({ [CH]: [id] });
  A("a single fresh message is deleted by itself", c.length === 1 && c[0].m === "DELETE" && c[0].p === `/channels/${CH}/messages/${id}` && c[0].body === undefined, c);
}
/* 3. a hundred at a time */
{
  const ids = msgs(150, 2);
  const { sum, calls: c } = await run({ [CH]: ids });
  A("150 fresh messages: bulk calls of 100 and 50, in order", c.length === 2 && c.every((x) => x.p.endsWith("/bulk-delete")) &&
    JSON.stringify(c[0].body.messages) === JSON.stringify(ids.slice(0, 100)) && JSON.stringify(c[1].body.messages) === JSON.stringify(ids.slice(100)), c.map((x) => x.body && x.body.messages.length));
  A("all 150 counted", sum.reapedMessages === 150, sum);
}
/* 4. old messages: Discord refuses bulk delete past 14 days, and the reap keeps a day of margin */
{
  const old = msgs(2, 20), edge = msgs(1, 13.5), young = msgs(2, 12);
  const { calls: c } = await run({ [CH]: [...old, ...edge, ...young] });
  const singles = c.filter((x) => x.m === "DELETE").map((x) => x.p.split("/").pop());
  const bulk = c.filter((x) => x.p.endsWith("/bulk-delete"));
  A("20 and 13.5 day old messages go one by one", singles.length === 3 && [...old, ...edge].every((id) => singles.includes(id)), singles);
  A("12 day old messages still go in bulk", bulk.length === 1 && JSON.stringify(bulk[0].body.messages) === JSON.stringify(young), bulk);
  A("the bulk call comes first, then the old ones", c[0].p.endsWith("/bulk-delete"), c.map((x) => x.m));
}
/* 5. at most REAP_MESSAGE_CALLS calls a run; the rest comes back for the key, in order */
{
  const ids = msgs(25, 30);
  const first = await run({ [CH]: ids });
  A("25 old messages: 20 deletes this run", first.calls.length === 20 && first.sum.reapedMessages === 20, first.calls.length);
  A("the last 5 come back for the next sweep", JSON.stringify(first.rest) === JSON.stringify({ [CH]: ids.slice(20) }), first.rest);
  const second = await run(first.rest);
  A("the next sweep finishes them and returns nothing", second.calls.length === 5 && Object.keys(second.rest).length === 0, second.calls.length);
}
{
  const a = msgs(15, 30), b = msgs(10, 30);
  const { rest, calls: c } = await run({ [CH]: a, [CH2]: b });
  A("the limit spans rooms: 15 in one, 5 in the next, its other 5 left", c.length === 20 && JSON.stringify(rest) === JSON.stringify({ [CH2]: b.slice(5) }), rest);
}
{
  const ids = msgs(2500, 1);
  const { rest, calls: c } = await run({ [CH]: ids });
  A("a bulk call counts once against the limit: 2,500 fresh ids take 20 calls and leave 500", c.length === 20 && rest[CH].length === 500, c.length);
}
/* 6. gone counts as done; a refusal is reported and not retried */
{
  answer = () => 404;
  const ids = msgs(1, 30);
  const { sum, rest } = await run({ [CH]: ids });
  A("a message already gone (404) counts as done, no error", sum.reapedMessages === 1 && sum.errors.length === 0 && !Object.keys(rest).length, sum);
  answer = (call) => (call.p.endsWith("/bulk-delete") ? 403 : 204);
  const r2 = await run({ [CH]: msgs(4, 1) });
  A("a refused bulk call is reported with its room and count", r2.sum.errors.length === 1 && r2.sum.errors[0].reapMessages === CH && r2.sum.errors[0].ids === 4 && /403/.test(r2.sum.errors[0].error), r2.sum.errors);
  A("and is not carried to the next sweep (a dead id must not run forever)", !Object.keys(r2.rest).length && !r2.sum.reapedMessages, r2);
  answer = () => 204;
}
/* 7. explicit snowflake strings only */
{
  const good = msgs(2, 1);
  const r1 = await run({ [CH]: [good[0], Number(good[1])] });
  A("a JSON number id (digits lost in JSON.parse) refuses the whole room's list, no call", r1.calls.length === 0 && r1.sum.errors.length === 1, r1.sum.errors);
  const r2 = await run({ "0": good });
  A("a key that is not a channel id is refused", r2.calls.length === 0 && r2.sum.errors.length === 1, r2.sum.errors);
  const r3 = await run({ [CH]: [] });
  const r4 = await run({ [CH]: good[0] });
  A("an empty or non-list entry is reported, no call", r3.calls.length === 0 && r3.sum.errors.length === 1 && r4.calls.length === 0 && r4.sum.errors.length === 1);
  const r5 = await run({ [CH]: [good[0], good[1], good[0]] });
  A("a repeated id is sent once (Discord fails a bulk call holding a duplicate)", r5.calls.length === 1 && JSON.stringify(r5.calls[0].body.messages) === JSON.stringify(good), r5.calls);
  const r6 = await run(undefined);
  A("no messages list: nothing happens", r6.calls.length === 0 && r6.sum.errors.length === 0 && !Object.keys(r6.rest).length);
}
/* 8. it never posts: no call creates a message */
{
  const { calls: c } = await run({ [CH]: msgs(3, 1), [CH2]: msgs(1, 30) });
  A("no call creates or edits a message", c.every((x) => !(x.m === "POST" && /\/messages$/.test(x.p)) && x.m !== "PATCH"), c.map((x) => x.m + " " + x.p));
}

/* the sweep's wiring */
const src = R("jobs/discord-sync.js");
const blk = src.slice(src.indexOf("One-shot Discord reap"), src.indexOf("const deptRoleByChannel = {};"));
A("the sweep reaps messages after roles and rooms, before the key is written",
  blk.indexOf("for (const cid of (reap.channels") > 0 && blk.indexOf("for (const cid of (reap.channels") < blk.indexOf("await reapMessages(reap.messages, sum)") &&
  blk.indexOf("await reapMessages(reap.messages, sum)") < blk.indexOf("key=eq.discord_reap`"), blk.length);
A("ids over the limit go back on the key alone, roles and rooms done",
  /method: "PATCH", headers: sbHead\(\), body: JSON\.stringify\(\{ value: JSON\.stringify\(\{ roles: \[\], channels: \[\], messages: restMessages \}\) \}\)/.test(blk));
A("an empty remainder clears the key, as before", /: await fetch\(`\$\{SB_URL\}\/rest\/v1\/app_config\?key=eq\.discord_reap`, sbOpts\(\{ method: "DELETE", headers: sbHead\(\) \}\)\);/.test(blk));
A("a key write that fails is reported, not ignored", /if \(!kr\.ok\) sum\.errors\.push\(\{ reap: /.test(blk));
A("the reap still deletes only explicit ids, and the helper says so", /Explicit ids only/.test(blk) && /Explicit ids only, as for roles and channels/.test(src));
A("bulk delete is not a message post (no one-shot, no link-preview flag on its body)",
  !new RegExp(src.match(/const MESSAGE_CREATE_PATH = (\/.*\/);/)[1].slice(1, -1)).test("/channels/1/messages/bulk-delete"));

/* the SQL record that queued the availability notices (ids substituted when applied; none in this file) */
const rec = R("sql/2026-12-13-availability-notice-room-reap-v553.sql");
A("the record quotes the commissioner's answer", /"Permanently delete the 1,622 old availability notices from the club rooms\?"/.test(rec) && /"Yes, delete them"/.test(rec));
A("an insert, not an upsert: a pending reap fails it loudly", /insert into public\.app_config \(key, value, updated_at\)\s*values \('discord_reap', '\{"roles":\[\],"channels":\[\],"messages":\{:rooms\}\}', now\(\)\);/.test(rec) && !/on conflict/i.test(rec));
A("self-checks: 8 current club rooms, 511 snowflake strings, the exact list by md5, no roles or rooms",
  /jsonb_typeof\(v->'messages'\) <> 'object'/.test(rec) && /<> 8 then raise exception/.test(rec) && /<> 511 then raise exception/.test(rec) &&
  /md5\(/.test(rec) && /'4a7f348ade9bb2142a31bcb1e78aa0db'/.test(rec) && /discord_channel_id/.test(rec) && /jsonb_array_length\(coalesce\(v->'roles'/.test(rec));
A("it refuses unless the Edge sweep reports the v5.53 build (an older sweep would clear the key and delete nothing)",
  /where fn = 'discord-sync'/.test(rec) && /host <> 'edge'/.test(rec) && /edge_build is distinct from '[0-9a-f]{12}'/.test(rec));
A("the record holds no Discord id", !/(^|[^0-9])[0-9]{17,19}([^0-9]|$)/.test(rec));
A("the rehearsal and the result are recorded", /REHEARSAL \(2026-12-13/.test(rec) && /Result: REHEARSAL OK: T0 T1 T2 T3 T4 T5\./.test(rec));
const reh = R("sql/2026-12-13-availability-notice-room-reap-v553.rehearsal.sql");
const recSpan = rec.slice(rec.indexOf("insert into public.app_config (key, value, updated_at)"), rec.indexOf("end $chk$;") + "end $chk$;".length);
const guardSpan = rec.slice(rec.indexOf("do $guard$"), rec.indexOf("end $guard$;") + "end $guard$;".length);
A("the rehearsal runs the record's insert and self-checks byte for byte", recSpan.length > 500 && reh.includes(recSpan));
A("T0 runs the record's guard and expects its refusal", reh.includes("execute $g$" + guardSpan + "$g$;") && /if sqlerrm not like 'v5\.53 guard:%' then raise; end if;/.test(reh));
A("the rehearsal opens a transaction and ends in an uncaught raise", /^begin;$/m.test(reh) && /do \$v\$ begin raise exception 'REHEARSAL OK: T0 T1 T2 T3 T4 T5'; end \$v\$;\s*$/.test(reh));
A("its only handler is T0's, inside the call the closing raise rolls back", (reh.match(/exception when/g) || []).length === 1);
A("the rehearsal holds no Discord id and no other write", !/(^|[^0-9])[0-9]{17,19}([^0-9]|$)/.test(reh) && !/\b(update|delete from|truncate)\b/i.test(reh.replace(/^--.*$/gm, "")));

/* the changelog entry, by version */
const vm = await import("node:vm");
const ctx = { CG: {} }; vm.createContext(ctx); vm.runInContext(R("src/live/part3_content.js"), ctx);
const e = ((ctx.CG.CONTENT && ctx.CG.CONTENT.rulebook && ctx.CG.CONTENT.rulebook.changelog) || []).find((x) => x.version === "5.53");
A("the 5.53 changelog entry exists", !!e);
if (e) {
  const all = [e.summary].concat(e.items || []).join(" ");
  A("it says what members see: old availability notices leave the club rooms", /availability notices/i.test(e.summary) && /club rooms/i.test(e.summary), e.summary);
  A("it says Team HQ's notice list is unchanged and no rules changed", /Team HQ/.test(all) && /No rules changed/.test(all));
  A("no code names, no dashes", !/discord_reap|reapMessages|bulk-delete|app_config/.test(all) && !/[–—]| - /.test(all));
}
const s2c = { window: {} }; vm.createContext(s2c); vm.runInContext(R("src/s2/js/rulebook.js"), s2c);
const s2e = ((s2c.window.S2 && s2c.window.S2.RB && s2c.window.S2.RB.changelog) || []).find((x) => x.version === "5.53");
A("the Season 2 site's rulebook carries the 5.53 entry as the live book has it", !!e && !!s2e && s2e.dateIso === e.dateIso && s2e.summary === e.summary, s2e);

console.log(ok ? "\nALL OK" : "\nSOME CHECKS FAILED");
process.exit(ok ? 0 : 1);
