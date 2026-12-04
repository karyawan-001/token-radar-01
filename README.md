# token-radar-01
[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/karyawan-001/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/karyawan-001/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Launch Radar ranks the protocols that record no token yet by what a launch could be worth, and hands each one a five-step farm plan. It reads a frozen DefiLlama snapshot, scores every protocol with one open formula — a slice of its TVL, stretched by seven-day growth, tempered by how long it has run with no token, and widened a little across chains — and renders the board as a static page that works with no network. The watchlist is the floor: all 40 of its protocols are ranked, plus 160 early pre-token protocols below the floor. Protocols whose token already trades are kept apart in their own table, shown with the market cap the snapshot carries instead of a modelled value. The dashboard sorts and filters by name, category and chain, and every row opens a drawer with the model's step-by-step breakdown and the farm plan, so a reader can check any number against `board.json`.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

Node 22 or later is all it needs; the program uses the standard library only. It writes `board.json`, `data.js`, the dashboard, the screenshots and `dossier.json` into the output directory.

<sub>Entered on [make.fun](https://make.fun/?ref=7n7dapse&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
