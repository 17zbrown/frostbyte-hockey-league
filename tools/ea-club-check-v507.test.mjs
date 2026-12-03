// v5.07 (commissioner, 2026-12-03, "Yes, send all", ruling R10): the importer credits a box-score line to a member only with
// club evidence (public._club_evidence: a stint on the club at puck drop, or the club's own lineup naming them). A line that
// fails it is left unlinked and the statistics staff are told; a check that cannot run fails the build loudly.
// The real importer function runs here against a stubbed Supabase; nothing touches the network.
// Run: node tools/ea-club-check-v507.test.mjs
process.env.SUPABASE_URL = "https://sb.invalid"; process.env.SUPABASE_SERVICE_ROLE_KEY = "svc"; process.env.INGEST_KEY = "ingest";
const { _internals: I } = await import("../netlify/functions/ingest-stats.js");

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };
const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });

const game = { id: "g1", season_id: "s2" };
const rows = () => [
  { game_id: "g1", team_id: "tA", profile_id: "pOnClub", skater_name: "OnClub", ea_player_id: "e1" },
  { game_id: "g1", team_id: "tA", profile_id: "pElsewhere", skater_name: "CopiedName", ea_player_id: "e2" },
  { game_id: "g1", team_id: "tB", profile_id: null, skater_name: "Unknown", ea_player_id: "e3" }
];

let calls = [], bells = [];
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.includes("/rest/v1/rpc/_club_evidence")) {
    const b = JSON.parse(opts.body); calls.push(b);
    return J(b.p_profile === "pOnClub" ? [{ how: "roster", pos: "C", squad: "active" }] : []);
  }
  if (u.includes("/rest/v1/rpc/notify_department")) { bells.push(JSON.parse(opts.body)); return J(null); }
  throw new Error("unexpected fetch " + u);
};
let r = rows();
const off = await I.clubCheck(game, r);
A("the member on the club keeps the line", r[0].profile_id === "pOnClub");
A("a member with no evidence for this club loses it: the line is left unlinked, its name and persona kept",
  r[1].profile_id === null && r[1].skater_name === "CopiedName" && r[1].ea_player_id === "e2", JSON.stringify(r[1]));
A("an unlinked line is not checked at all", calls.length === 2 && calls.every((c) => c.p_game === "g1"), JSON.stringify(calls));
A("the statistics staff are told, by game, naming the line", bells.length === 1 && bells[0].p_dept === "statistics" && bells[0].p_param === "g1" && /CopiedName/.test(bells[0].p_body)
  && /Rule 1\.1/.test(bells[0].p_body), JSON.stringify(bells));
A("the result names the lines left unlinked", JSON.stringify(off) === JSON.stringify(["CopiedName"]), JSON.stringify(off));

calls = []; bells = [];
globalThis.fetch = async (url) => { if (String(url).includes("/rest/v1/rpc/_club_evidence")) return new Response("boom", { status: 500 }); throw new Error("unexpected fetch " + url); };
let err = null;
try { await I.clubCheck(game, rows()); } catch (e) { err = e; }
A("a check that cannot run fails the build loudly, never credits unchecked", !!err && /could not run, so the game was not filed/.test(err.message), err && err.message);

console.log(`\n${ok ? "PASS" : "FAIL"}`);
process.exit(ok ? 0 : 1);
