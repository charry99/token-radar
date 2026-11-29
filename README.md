# Token Radar — build the best token launch radar

[![make.fun competition](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/charry99/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/charry99/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

Entry for the make.fun competition [token-radar-01](https://make.fun/bounty/token-radar-01):
a program that reads the sealed DefiLlama snapshot, ranks every protocol that still records
no token by what its launch would be worth, and writes a dashboard with a farm plan for each.

## What it does

- Scans all 758 protocols in the snapshot and ranks the 198 that record no token and are not
  a wrapped, staked or bridged product of a token that trades — the house watchlist rule
  applied to the whole snapshot, so all 40 watchlist protocols are covered and 158 early
  protocols below the $50M floor are ranked too.
- Values each one from the snapshot's own figures only:
  `implied = TVL × category multiple × growth × maturity × chain breadth`, where the multiple
  is the median market-cap-to-TVL ratio of the category's live-token protocols in the same
  snapshot (128 calibration peers; thin categories blend toward the global median, 0.214×).
- Gives every protocol a six-step farm plan with the action, its cost and how long it takes,
  derived from its category, chains, TVL and age.
- Writes a static dashboard (no network): a sortable, filterable board, a detail view with
  the full value breakdown and farm plan, the model stated in full, and the live-token
  calibration table the multiples come from.

## Run it

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22.18 or later, standard library only. The program writes `board.json`, `data.js`,
`dashboard/`, `screenshots/` and `dossier.json` into the output directory. Two runs write
the same bytes.

## Layout

- `main.ts` — entrypoint: reads the snapshot, writes the board, the page data and the dossier.
- `lib/model.ts` — the ranking model and the farm-plan generator.
- `vendor/makefun-board.ts` — the kit's dossier library, byte for byte.
- `dashboard/` — the static page (`index.html`, `app.css`, `app.js`).
- `screenshots/` — the board, a detail view, a filtered view and the model view.

An implied value is this radar's estimate from the snapshot's figures, not a promise that a
token will launch. A protocol "records no token" when its DefiLlama record carries none.
