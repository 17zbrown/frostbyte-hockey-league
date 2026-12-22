# Chel Gaming Hockey League

The website and Discord automation of the Chel Gaming Hockey League (CGHL), a competitive 6v6 EA Sports NHL 27
league. Live at <https://chelgamingleague.com>.

The site carries standings, stats, rosters, trades, the draft, the schedule, the rulebook and the staff desks. Box
scores come straight from EA after each game. A bot-run Discord server carries the league's rooms, roles and notices.

## What is in this repository

| Path | What it is |
| --- | --- |
| `src/s2/` | The live site: plain browser scripts and stylesheets, no framework and no packages. |
| `src/live/` | The classic site and the rulebook source (`part3_content.js`). |
| `netlify/functions/` | HTTP functions: the EA box-score import, Discord interactions and operations. |
| `jobs/`, `edge/` | Five scheduled jobs (Discord sync, schedule posts, welcomes, Drop-In timers, Twitch), run as Supabase Edge Functions. |
| `bot/` | The Discord gateway bot and the EA score poller. |
| `shared/` | Helpers the functions, jobs and bot share. |
| `sql/` | The record of every database change, one file each, with its rehearsal results. |
| `tools/` | Tests and build tools. |
| `docs/` | Guides, audits and the backup and restore guide (`docs/RESTORE.md`). |

The database is Supabase (Postgres with row level security). The site is hosted on Netlify and deploys on a push to
`main`.

## Build and test

```bash
npm test
```

This builds the site and runs every test in `tools/`. It must end with `ALL TESTS PASSED`.

To build the site alone:

```bash
node src/live/build.cjs index.html
```

## Rules of the league

The rulebook is on the site under Rulebook. Its source is `CG.CONTENT.rulebook` in `src/live/part3_content.js`.

*Not affiliated with the NHL or EA Sports.*
