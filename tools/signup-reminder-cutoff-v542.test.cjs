/* v5.42 (2026-12-12): "you can end the not signed up notifications now that the sign up deadline for the draft has
   ended". The recurring sign-up notice (it tags the season's Not Signed Up role, v4.39) tagged S2 Not Signed Up again
   on Dec 12 at 6 PM ET, the evening after the Dec 11 cutoff: registration stays open for late sign-ups (Rule 1.1), and
   v2.8 had dropped the cutoff test the notice was built with (2026-07-21). The test is back, so the notice ends at
   every season's draft cutoff with no switch to flip. No SQL and no rule text changed (no rule promises the notice).
   The runtime half (the job run with a passed cutoff posts and claims nothing) is in tools/signup-reminder.test.mjs.
   Run: node tools/signup-reminder-cutoff-v542.test.cjs */
const fs = require("fs"), path = require("path");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + got)); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

const sched = R("jobs/discord-scheduler.js");
const i = sched.indexOf("async function signupReminder"), fn = sched.slice(i, sched.indexOf("\n}\n", i));
const code = fn.split("\n").filter((l) => !/^\s*(\/\*|\*|\/\/)/.test(l)).join("\n");

console.log("# the notice stops at the draft cutoff");
{
  const gate = code.indexOf("if (deadline && Date.parse(deadline) <= Date.now()) return `draft sign-up cutoff passed (${fmtDay(deadline)}): no notice until the next season's sign-ups`;");
  const bind = code.indexOf("const deadline = s.signup_deadline_at || s.registration_deadline || null;");
  A("the cutoff is read the way the sign-up page reads it (signup_deadline_at, then registration_deadline)", bind > 0);
  A("...once: one binding in the function", code.split("const deadline =").length === 2);
  A("the notice returns, posting nothing, once the cutoff has passed", gate > bind, `bind ${bind}, gate ${gate}`);
  A("...after the open season is found (registration stays open for late sign-ups)",
    code.indexOf('if (!s) return "registration closed";') > 0 && code.indexOf('if (!s) return "registration closed";') < gate);
  A("...before the member count, the copy and the window claim, so no 3-day window is used up",
    /* v6.11: claim() takes the run's error list now. The anchor moved with it, and it must be found (-1 would fail this). */
    gate < code.indexOf("const [members, regs]") && gate < code.indexOf("const content =") && gate < code.indexOf('claim("signup_reminder", windowRef, errors)'));
  A("...and below the off switch, which still answers first", code.indexOf('return `paused (app_config.signup_reminder_enabled=${sw})`') < gate);
  A("a season with no cutoff yet still gets the notice (the gate needs a deadline)", /if \(deadline && Date\.parse\(deadline\) <= Date\.now\(\)\)/.test(code));
  A("the ruling is quoted where the gate is", /v5\.42 \(commissioner, 2026-12-12\): "you can end the not signed up notifications now that the sign up deadline for the\s+draft has ended"/.test(fn));
  A("the door and the forced run share the function, so both stop too",
    /export async function runSignupReminder[\s\S]*?await signupReminder\(w\.cfg, etParts\(new Date\(\)\), dry, errors, unconfigured\)/.test(sched)
    && /forceRun === "signups"\s+\|\| \(et\.hr === 18 && et\.mi < 30\)\) sum\.signups\s+= await signupReminder\(/.test(sched));
  A("the module notes say the notice ends at the cutoff", /\(E\) sign-up reminder: tags the season's sign-up role \(v4\.39\) until the draft\s+\/\/\s+cutoff \(v5\.42\)/.test(sched));
  A("the runtime test runs the job with a passed cutoff",
    /v5\.42: the notice ends at the draft cutoff/.test(R("tools/signup-reminder.test.mjs")) && /\?post=signup-reminder door stops too/.test(R("tools/signup-reminder.test.mjs")));
}

console.log("\n# the switch, the role and the rulebook are left alone");
{
  A("the off switch still pauses it", /if \(\["off", "0", "false", "no", "paused"\]\.includes\(sw\)\)/.test(code));
  A("the notice still tags only the sign-up role before the cutoff", /postWebhook\(url, content, tag \? \{ roles: \[nsu\] \} : \{\}\)/.test(code));
  const CG = {}; new Function("CG", R("src/live/part3_content.js"))(CG);
  const rules = JSON.stringify(CG.CONTENT.rulebook.chapters);
  A("no rule promises a recurring sign-up notice, so no rule text changes", !/sign-up (notice|reminder)|reminders? every three \(3\) days/i.test(rules));
}

console.log("\n# the changelog");
{
  const CG = {}; new Function("CG", R("src/live/part3_content.js"))(CG);
  const e = CG.CONTENT.rulebook.changelog.find((c) => c.version === "5.42") || {};   /* by version: a later release takes changelog[0] */
  const t = JSON.stringify(e);
  A("the changelog has its 5.42 entry", e.dateIso === "2026-12-12" && typeof e.summary === "string" && Array.isArray(e.items) && e.items.length > 0);
  A("...saying the notice ends at the draft cutoff, and late sign-ups stay open", /cutoff/i.test(t) && /Not Signed Up/.test(t) && /late sign-ups/i.test(t));
  A("...with no dashes and no gendered pronouns", !DASHES.test(t) && !/\b(he|his|him|she|her)\b/i.test(t));
}

console.log(fail ? `\n${fail} of ${n} FAILED` : `\nall ${n} passed`);
process.exit(fail ? 1 : 0);
