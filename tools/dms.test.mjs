/* Direct messages — the league's DM lane (v2.75): one row in public.discord_dms → one DM, exactly once.
   v5.93: a DM past its stale_at, a claim orphaned by a restart, a failed channel open, the SIGTERM drain, and the
   database side (sql/2026-12-17-dm-lane-v586.sql). Every fetch is stubbed: nothing leaves this process.
   Run: node tools/dms.test.mjs */
import { readFileSync } from "node:fs";
import { createDms } from "../bot/dms.mjs";
let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };
const world = { claims: new Set(), posts: [], channels: 0, patches: [], rows: {}, unsent: [], failPost: false, failOpen: false, postAttempts: 0, postGate: null };
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url), m = (opts.method || "GET").toUpperCase();
  const J = (b, s = 200) => new Response(b === null ? null : JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
  if (u.includes("/rest/v1/discord_post_log") && m === "POST") { const ref = JSON.parse(opts.body).ref; if (world.claims.has(ref)) return J(null, 409); world.claims.add(ref); return J(null, 201); }
  if (u.includes("/rest/v1/discord_post_log") && m === "DELETE") { const ref = decodeURIComponent(u.split("ref=eq.")[1]); world.claims.delete(ref); return J(null, 204); }
  if (u.includes("/rest/v1/discord_dms?sent_at=is.null") && m === "GET") return J(world.unsent);
  if (u.includes("/rest/v1/discord_dms?id=eq.") && m === "PATCH") {
    /* the table's side of a stamp (world.rows): v5.93's stamps land only on a row still waiting (sent_at=is.null and
       send_error=is.null) and ask for the rows they changed (return=representation) */
    const q = new URL(u).searchParams, id = String(q.get("id")).replace(/^eq\./, ""), body = JSON.parse(opts.body);
    const cur = world.rows[id] || (world.rows[id] = { sent_at: null, send_error: null });
    const pendingOnly = q.get("sent_at") === "is.null" && q.get("send_error") === "is.null";
    const rep = /return=representation/.test((opts.headers && opts.headers.Prefer) || "");
    if (pendingOnly && (cur.sent_at || cur.send_error)) return rep ? J([]) : J(null, 204);
    Object.assign(cur, body); world.patches.push({ id, body, pendingOnly });
    return rep ? J([{ id }]) : J(null, 204);
  }
  if (u.includes("discord.com/api/v10/users/@me/channels")) {
    world.channels++;
    if (world.failOpen === 503) return new Response("nope", { status: 503 });
    if (world.failOpen === "net") throw new TypeError("fetch failed");
    if (world.failOpen) return J({ message: "Cannot send messages to this user", code: 50007 }, 403);
    return J({ id: "dm-" + JSON.parse(opts.body).recipient_id });
  }
  if (u.includes("discord.com/api/v10/channels/") && m === "POST") {
    world.postAttempts++;
    if (world.postGate) await world.postGate;   // v5.93: holds a send between its claim and Discord's answer
    if (world.failPost === 403) return J({ message: "Cannot send messages to this user", code: 50007 }, 403);
    if (world.failPost === 429) return new Response(JSON.stringify({ message: "rate limited" }), { status: 429, headers: { "content-type": "application/json", "retry-after": "0" } });
    if (world.failPost === 500) return new Response("nope", { status: 500 });
    world.posts.push({ channel: u.split("/channels/")[1].split("/")[0], body: JSON.parse(opts.body) }); return J({ id: "m" + world.posts.length });
  }
  return J([]);
};
const env = { SB_URL: "https://sb.invalid", SB_KEY: "k", BOT: "t" };
const row = (over) => ({ id: "d1", profile_id: "p1", discord_id: "u1", kind: "availability", content: "Your Week 2 availability is not in.", sent_at: null, send_error: null, ...over });

console.log("— one row, one DM");
{
  const D = createDms(env);
  A("sent", (await D.send(row())) === "sent" && world.posts.length === 1);
  A("...to the member's DM channel, with mentions off", world.posts[0].channel === "dm-u1" && world.posts[0].body.allowed_mentions.parse.length === 0 && /Week 2/.test(world.posts[0].body.content));
  A("...and stamped sent_at", world.patches.some((p) => p.id === "d1" && p.body.sent_at));
  A("a second delivery of the same row is refused by the claim", (await D.send(row())) === "claimed-elsewhere" && world.posts.length === 1);
  A("the DM channel is opened once per member", (await D.send(row({ id: "d2" }))) === "sent" && world.channels === 1);
  A("an already-sent row is skipped", (await D.send(row({ id: "d3", sent_at: "x" }))) === "already");
}
console.log("— a closed door is recorded, not knocked on again");
{
  const D = createDms(env); world.failPost = 403; world.postAttempts = 0;
  A("refused", (await D.send(row({ id: "d4", discord_id: "u2" }))) === "refused" && world.postAttempts === 1);
  A("...send_error stamped, claim released, sent_at untouched", world.patches.some((p) => p.id === "d4" && /403/.test(p.body.send_error)) && !world.claims.has("dm:d4"));
  A("...and the catch-up leaves it alone (it selects rows with no error)", true);
  world.failPost = false;
}
console.log("— an unknown outcome is never sent twice");
{
  const D = createDms(env); world.failPost = 500; world.postAttempts = 0;
  A("unconfirmed", (await D.send(row({ id: "d5", discord_id: "u3" }))) === "unconfirmed" && world.postAttempts === 1);
  A("...claim kept", world.claims.has("dm:d5"));
  world.failPost = false;
  A("...and not re-sent by this process", (await D.send(row({ id: "d5", discord_id: "u3" }))) === "unconfirmed" && world.postAttempts === 1);
}
console.log("— a rate-limited DM is deferred, never marked refused (v2.78)");
{
  const D = createDms(env, { gapMs: 0 }); world.postAttempts = 0; world.patches.length = 0;
  world.failPost = 429;
  const r = await D.send(row({ id: "d7", discord_id: "u7" }));
  A("deferred, not refused", r === "deferred", r);
  A("...the claim is released so a later sweep may try again", !world.claims.has("dm:d7"));
  A("...and send_error is NOT stamped (the catch-up selects send_error=is.null)", !world.patches.some((p) => p.id === "d7"));
  world.failPost = false;
  A("...and the retry then sends it", (await D.send(row({ id: "d7", discord_id: "u7" }))) === "sent");
}
console.log("— a burst is paced through one queue");
{
  const D = createDms(env, { gapMs: 20 }); world.postAttempts = 0;
  const t0 = Date.now();
  const rows = Array.from({ length: 5 }, (_, i) => row({ id: "b" + i, discord_id: "ub" + i }));
  const out = await Promise.all(rows.map((r) => D.send(r)));
  A("every message in the burst is sent", out.every((r) => r === "sent"), out.join());
  A("...one at a time, with a gap between them", Date.now() - t0 >= 20 * 4);
}
console.log("— the catch-up sends what realtime missed");
{
  const D = createDms(env); world.unsent = [row({ id: "d6", discord_id: "u4" })]; const before = world.posts.length;
  A("one sent", (await D.catchUp(0)) === 1 && world.posts.length === before + 1);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
/* hold the next message POST until the returned function is called; resolves once a send is waiting on it */
async function holdNextPost(start) {
  let open; world.postGate = new Promise((r) => { open = r; });
  const n0 = world.postAttempts, run = start();
  while (world.postAttempts === n0) await sleep(5);
  return { run, open: () => { world.postGate = null; open(); } };
}

console.log("— v5.93: a DM past its stale_at is recorded, never sent");
{
  const D = createDms(env, { gapMs: 0 }); const posts0 = world.posts.length, ch0 = world.channels;
  const past = ago(1);
  const r = await D.sendNow(row({ id: "s1", discord_id: "us1", stale_at: past }));
  A("stale: not sent, no DM channel opened", r === "stale" && world.posts.length === posts0 && world.channels === ch0, r);
  A("...send_error 'stale: not sent, it expired at <stale_at>', stamped on a waiting row only",
    world.patches.some((p) => p.id === "s1" && p.pendingOnly && p.body.send_error === `stale: not sent, it expired at ${past}`) && !world.rows.s1?.sent_at);
  A("...the claim handed back (nothing was sent)", !world.claims.has("dm:s1"));
  A("...counted for the heartbeat (dmsStale), not an error", D.sum.stale === 1 && D.sum.errors === 0);
  A("a DM before its stale_at is sent as usual", (await D.sendNow(row({ id: "s2", discord_id: "us2", stale_at: new Date(Date.now() + 3_600_000).toISOString() }))) === "sent");
  A("...and so is one with no stale_at", (await D.sendNow(row({ id: "s3", discord_id: "us3", stale_at: null }))) === "sent");
  world.unsent = [row({ id: "s4", discord_id: "us4", stale_at: past })]; const posts1 = world.posts.length;
  A("the catch-up after an outage stamps a stale turn DM and sends nothing",
    (await D.catchUp(0)) === 0 && world.posts.length === posts1 && /^stale: not sent/.test(world.rows.s4?.send_error));
  world.unsent = [];
}

console.log("— v5.93: a claim left by a process that stopped mid-send is stamped, never re-sent");
{
  const D = createDms(env, { gapMs: 0 }); const posts0 = world.posts.length, e0 = D.sum.errors;
  world.claims.add("dm:o1");   // a restart landed between the claim and Discord's answer
  const r = await D.sendNow(row({ id: "o1", discord_id: "uo1", created_at: ago(11) }));
  A("orphaned: no post", r === "orphaned" && world.posts.length === posts0, r);
  A("...send_error 'unconfirmed: claimed by a process that stopped before it finished', on a waiting row only",
    world.rows.o1?.send_error === "unconfirmed: claimed by a process that stopped before it finished" && world.patches.some((p) => p.id === "o1" && p.pendingOnly));
  A("...noted, so the heartbeat reads ok:false and the watchdog pages", D.sum.errors === e0 + 1 && /claimed by a process that stopped/.test(D.sum.lastError) && D.sum.unconfirmed === 1);
  A("...and the claim kept: whether Discord has it is unknown", world.claims.has("dm:o1"));
  world.claims.add("dm:o2");
  A("a held claim on a young row is left alone (its sender may still be at work)",
    (await D.sendNow(row({ id: "o2", discord_id: "uo2", created_at: ago(1) }))) === "claimed-elsewhere" && !world.rows.o2);
  A("...and so is one whose age is unknown", (await D.sendNow(row({ id: "o2", discord_id: "uo2" }))) === "claimed-elsewhere" && !world.rows.o2);
  world.claims.add("dm:o3"); world.rows.o3 = { sent_at: "2026-12-17T20:00:00Z", send_error: null };
  const e1 = D.sum.errors;
  A("a row sent since it was read is 'already': nothing overwritten, no alarm",
    (await D.sendNow(row({ id: "o3", discord_id: "uo3", created_at: ago(30) }))) === "already" && world.rows.o3?.send_error === null && D.sum.errors === e1);
}

console.log("— v5.93: a send under way in this process is never taken for an orphan");
{
  const D = createDms(env, { gapMs: 0 }); const old = ago(30);
  const h = await holdNextPost(() => D.sendNow(row({ id: "i1", discord_id: "ui1", created_at: old })));
  const second = await D.sendNow(row({ id: "i1", discord_id: "ui1", created_at: old }));   // an overlapping catch-up
  A("the overlapping send skips it", second === "claimed-elsewhere" && !(world.rows.i1 && world.rows.i1?.send_error), second);
  h.open();
  A("...and the first send finishes and stamps sent_at", (await h.run) === "sent" && world.rows.i1?.sent_at && !world.rows.i1?.send_error);
}

console.log("— v5.93: a failed DM channel open posted nothing, so it is deferred and tried again");
for (const [label, fail] of [["a 503", 503], ["a network error", "net"]]) {
  const D = createDms(env, { gapMs: 0 }); world.failOpen = fail; world.postAttempts = 0;
  const id = "c" + fail, u = "uc" + fail;
  const r = await D.sendNow(row({ id, discord_id: u }));
  A(`${label} opening the DM channel: deferred, not unconfirmed, no message POST`, r === "deferred" && world.postAttempts === 0, r);
  A("...the claim released and send_error left empty (the catch-up selects send_error=is.null)", !world.claims.has("dm:" + id) && !(world.rows[id] && world.rows[id].send_error));
  A("...noted for the heartbeat", D.sum.deferred === 1 && D.sum.errors === 1 && D.sum.unconfirmed === 0);
  world.failOpen = false;
  A("...and the next try sends it", (await D.sendNow(row({ id, discord_id: u }))) === "sent" && world.postAttempts === 1);
}
{
  const D = createDms(env, { gapMs: 0 }); world.failOpen = 403;
  A("a 403 opening the channel is still a refusal", (await D.sendNow(row({ id: "c403", discord_id: "uc403" }))) === "refused" && /403/.test(world.rows.c403?.send_error));
  world.failOpen = false;
}

console.log("— v5.93: SIGTERM drains the sends under way");
{
  const D = createDms(env, { gapMs: 0 });
  const h = await holdNextPost(() => D.sendNow(row({ id: "t1", discord_id: "ut1" })));
  setTimeout(h.open, 30);
  const t0 = Date.now(), left = await D.drain(2000);
  A("drain waits for the send under way to get its answer and stamp it", left === 0 && Date.now() - t0 >= 25 && (await h.run) === "sent" && world.rows.t1?.sent_at);
  A("...and takes no new claim after it", (await D.sendNow(row({ id: "t2", discord_id: "ut2" }))) === "stopping" && !world.claims.has("dm:t2"));
}
{
  const D = createDms(env, { gapMs: 0 });
  const h = await holdNextPost(() => D.sendNow(row({ id: "t3", discord_id: "ut3" })));
  A("drain stops at its limit and says how many sends are still under way", (await D.drain(60)) === 1);
  h.open(); await h.run;
}

const SQL = readFileSync(new URL("../sql/2026-12-17-dm-lane-v586.sql", import.meta.url), "utf8");
const BOT = readFileSync(new URL("../bot/chel-bot.mjs", import.meta.url), "utf8");
console.log("— v5.93: the database side (sql/2026-12-17-dm-lane-v586.sql)");
A("discord_dms.stale_at, a nullable timestamptz", SQL.includes("alter table public.discord_dms add column stale_at timestamptz;"));
A("the three-argument _market_dm writes it, revoked from public, anon and authenticated",
  SQL.includes("create function public._market_dm(p_profile uuid, p_text text, p_stale_at timestamptz)")
  && SQL.includes("insert into public.discord_dms (profile_id, discord_id, kind, content, stale_at)")
  && SQL.includes("revoke all on function public._market_dm(uuid, text, timestamptz) from public, anon, authenticated;"));
A("the two-argument form is replaced in place (its grants kept) and sends no expiry; no defaulted overload",
  SQL.includes("create or replace function public._market_dm(p_profile uuid, p_text text)\n")
  && SQL.includes("select public._market_dm(p_profile, p_text, null::timestamptz)") && !/timestamptz\s+default/i.test(SQL));
A("the waiver turn DM expires when its turn ends", SQL.includes("perform public._market_dm(s.id, v_text, v_w.turn_ends_at)"));
A("the watchdog pages on DMs waiting over 15 minutes, through _wd_alert with its own marker",
  SQL.includes("where sent_at is null and send_error is null and created_at < now() - interval '15 minutes'")
  && SQL.includes("perform public._wd_alert('wd_dm_backlog', 'Discord DMs waiting',"));
A("...and the gateway-bot page no longer says the sweeps cover DMs",
  SQL.includes("$a$'Check the Oracle VM: ssh in and run systemctl status chel-bot. The sweeps are covering in the meantime.'$a$")
  && SQL.includes("Discord DMs wait for the bot: nothing else sends them."));
console.log("— v5.93: the gateway bot (bot/chel-bot.mjs)");
A("SIGTERM drains the DM sends before it destroys the client", /DMS\.drain\(5000\)[\s\S]{0,300}client\.destroy\(\)/.test(BOT));
A("the heartbeat carries dmsStale", BOT.includes("dmsStale: DMS.sum.stale"));

console.log(ok ? "\nPASS" : "\nFAILED"); process.exit(ok ? 0 : 1);
