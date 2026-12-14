// v5.55: the discord-sync run report (app_config rl_discord-sync_result) carries the reap's message counts.
// Run: node tools/discord-reap-report-v555.test.mjs
//
// v5.53 added the reap's third list, bot messages by id, and counted what it sent (sum.reapedMessages) and what it carried
// to the next sweep (sum.reapMessagesLeft). The run report names each field it keeps, and it did not name those two, so the
// first message reap (2026-12-14, the 511 availability notices in the club rooms) showed only a cleared key and errCount 0:
// only reading the rooms again proved it worked. This pins both counts into the report, beside the roles and rooms.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${p || x === undefined ? "" : "  : " + JSON.stringify(x)}`); };

const src = R("jobs/discord-sync.js");
/* the report a finished run writes: from its key to its error count (the second write of that key is the crash path) */
const start = src.indexOf('key: "rl_discord-sync_result"');
const report = start < 0 ? "" : src.slice(start, src.indexOf("errCount: sum.errors.length", start));
A("the run report is found, ending at its error count", start > 0 && report.length > 0 && report.length < 6000, report.length);
A("it keeps the reaped roles and rooms, as before", /reapedRoles: sum\.reapedRoles \|\| 0, reapedChannels: sum\.reapedChannels \|\| 0,/.test(report));
A("it keeps the messages the reap sent to Discord this run", /reapedMessages: sum\.reapedMessages \|\| 0/.test(report));
A("it keeps the messages carried to the next sweep", /reapMessagesLeft: sum\.reapMessagesLeft \|\| 0/.test(report));

/* the counts it reads are the ones the reap sets, by the same names */
A("reapMessages counts each call's ids after Discord accepts it", /sum\.reapedMessages = \(sum\.reapedMessages \|\| 0\) \+ b\.length;/.test(src));
A("the sweep counts the ids it carries over", /if \(left\) sum\.reapMessagesLeft = left;/.test(src));

/* the changelog entry, by version, in both books */
const ctx = { CG: {} }; vm.createContext(ctx); vm.runInContext(R("src/live/part3_content.js"), ctx);
const e = ((ctx.CG.CONTENT && ctx.CG.CONTENT.rulebook && ctx.CG.CONTENT.rulebook.changelog) || []).find((x) => x.version === "5.55");
A("the 5.55 changelog entry exists", !!e);
if (e) {
  const all = [e.summary].concat(e.items || []).join(" ");
  A("it says the automation's run report now shows the bot messages removed", /report/i.test(e.summary) && /messages/i.test(e.summary), e.summary);
  A("it says no rules changed", /No rules changed/.test(all));
  A("no code names, no dashes", !/discord_reap|reapMessages|reapedMessages|rl_discord|app_config|bulk-delete/.test(all) && !/[–—]| - /.test(all));
}
const s2c = { window: {} }; vm.createContext(s2c); vm.runInContext(R("src/s2/js/rulebook.js"), s2c);
const s2e = ((s2c.window.S2 && s2c.window.S2.RB && s2c.window.S2.RB.changelog) || []).find((x) => x.version === "5.55");
A("the Season 2 site's rulebook carries the 5.55 entry as the live book has it", !!e && !!s2e && s2e.dateIso === e.dateIso && s2e.summary === e.summary, s2e);

console.log(ok ? "\nALL OK" : "\nSOME CHECKS FAILED");
process.exit(ok ? 0 : 1);
