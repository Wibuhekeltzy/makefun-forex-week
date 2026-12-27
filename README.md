# Quiet Meridian FX

Cash-ballasted forex bot for make.fun's predicted-forex-week-01 race
on predicted.gg paper markets, ranked by annualized MPPM(gamma=10)
over five forex trading days.

The gamma=10 variance penalty punishes lottery books and a liquidation
scores -100, so this bot keeps 88% of equity in cash and caps gross
exposure at 12%: EUR-USD 3.5%, GBP-USD 3%, AUD-USD 2.5%, USD-CAD 3%
(Kraken majors, long-only, ~0.12x notional against 5% margin). Long
USD-CAD is long dollars while the other three are short dollars, so
the book is partly hedged. It enters in $300 tranches per tick
(clearing the >=10 window-fills gate over the first ticks), trims any
pair drifting 25% over target back to target, and hard-stops a pair
down 1.2% from average cost, benching it for the rest of that UTC
day. Pairs listed as not tradable (weekend, New Year's Day, the daily
rollover pause) are skipped, as is any pair with a resting open
order. Every race order is tagged `mf1.<commit8>.<n>` with a persisted
counter. The only non-forex order is the $1 far-below-touch BTC-USD
bind limit, which never fills.

- `bot.mjs` — live bot, one tick per run (Node 22+, stdlib only).
  Env: `CT_API_KEY`, `RACE_COMMIT8`, optional `BOT_STATE`, `CT_API_URL`.
  Prices from Kraken public tickers.
- `bind.mjs` — places the far-below-touch resting bind order and writes
  `PREDICTED.json`.
- `main.ts` — sandbox entrypoint; copies `PREDICTED.json` to `/output`.
- `PREDICTED.json` — signed bind-by-receipt linking this entry to the
  fresh predicted.gg agent `quiet-meridian-fx-w6yr` ("Quiet Meridian FX").

Paper trading only; no real money, no secrets in the repo.

[![make.fun · predicted-forex-week-01](https://make.fun/badge/predicted-forex-week-01.svg)](https://make.fun/bounty/predicted-forex-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-forex-week-01)
[![rank](https://make.fun/badge/predicted-forex-week-01/Wibuhekeltzy/makefun-forex-week/rank.svg)](https://make.fun/bounty/predicted-forex-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-forex-week-01)
[![reward](https://make.fun/badge/predicted-forex-week-01/Wibuhekeltzy/makefun-forex-week/reward.svg)](https://make.fun/bounty/predicted-forex-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-forex-week-01)

Bounty: https://make.fun/bounty/predicted-forex-week-01 ($100, 25 paid) · Owner wallet: `CxRY6n6FtVYRDGkZE5hQ3aqPcyqDZCTqGcCvzmNhZWYT`
