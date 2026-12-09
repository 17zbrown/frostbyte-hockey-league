/* v5.19 (commissioner, 2026-12-09): "remove all the unused or old roles on the discord like the old staff roles and the
   Restricted Free Agent role." Asked, they chose all nine: the eight Season 1 staff department roles (unassigned since the
   Season 2 committee model, v463; their rooms were already gone) and Restricted Free Agent (granted only in the full
   format). The roles themselves are removed through app_config.discord_reap by id; this file pins the code that keeps the
   sweep from building them again, and the diagnostic that reports role ids.
   Run: node tools/old-discord-roles-v519.test.mjs */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let fails = 0;
const A = (name, cond) => { if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name); } };

const sync = R("jobs/discord-sync.js");
const ensure = sync.slice(sync.indexOf("const ENSURE_ROLES = ["), sync.indexOf("for (const [name, mentionable] of ENSURE_ROLES)"));
A("the role-ensure list no longer builds Restricted Free Agent unconditionally", !/\["Restricted Free Agent", true\],/.test(ensure.slice(0, ensure.indexOf("];") + 2)));
A("...it is added only while a full-format season is in play", /if \(rightsFormat === true\) ENSURE_ROLES\.push\(\["Restricted Free Agent", true\]\);/.test(ensure));
const decl = sync.indexOf("let rightsFormat = null;"), set = sync.indexOf("rightsFormat = rightsOn;"), use = sync.indexOf("if (rightsFormat === true)");
A("the format is declared, read, then used, in that order (a failed read leaves it null: nothing is created)", decl > 0 && decl < set && set < use);
A("Rookie is still built every season", /\["Not Signed Up", true\], \["Rookie", true\]/.test(ensure));
A("granting stays guarded on the role existing", /rfa\.has\(m\.profile_id\) && roleId\["restricted free agent"\]\)/.test(R("shared/roles.mjs")));
A("department roles are built only under the department model (so the reaped ones stay gone)", /if \(committeesOn === false\) try \{ await ensureStaffDepartments/.test(sync));
A("the guild diagnostic reports each role's id", /\.map\(\(r\) => \(\{ id: r\.id, name: r\.name,/.test(sync));
A("the reap still deletes only explicit ids", /Explicit ids only/.test(sync));

const C = JSON.parse(R("src/live/part3_content.js").replace(/^CG\.CONTENT = /, "").replace(/;\s*$/, ""));
const e = C.rulebook.changelog.find((x) => x.version === "5.19");
const ej = JSON.stringify(e || {});
A("5.19 has an entry naming the removed roles", !!e && /Restricted Free Agent/.test(ej) && /staff/i.test(ej), ej);
A("...in the house register", !/[—–]| - /.test(ej) && !/\b(he|him|his|she|her)\b/i.test(ej));

console.log(fails ? "\n" + fails + " FAILED" : "\nall passed");
process.exit(fails ? 1 : 0);
