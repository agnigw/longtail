# LongTail — 3-minute demo video plan

Target: Superteam Earn "Long Tail" submission (Trading & Financial Markets track).
Format: screen recording + voiceover, 3:00 max. No facecam needed.
Live demo URL: http://localhost:3000 (or the deployed URL — see README).

## Script

### 0:00–0:20 — Hook: survivorship bias
**On screen:** hero + Graveyard tab (screenshot 03).
**Say:** "Every backtester shows you the winners — because the losers got deleted.
LongTail backtests any Solana pool, alive or dead, on real CoinGecko history.
If a strategy only wins on survivors, it doesn't win."

### 0:20–0:55 — Discover
**On screen:** click Trending, hover a few pool cards; use Search for HAWK.
**Say:** "Pick from trending pools, new pools, search, or paste any pool address.
Prices, reserves, FDV — all live from the CoinGecko Onchain API.
And this is the Graveyard: HAWK, LIBRA — pools that rugged or bled out.
They're still here, still backtestable."

### 0:55–1:40 — Backtest a live pool (SOL/USDC)
**On screen:** open `/?pool=58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2&autorun=1`.
Point at: pool header (ALIVE, 183 candles), risk panel, metrics, equity chart.
**Say:** "SOL/USDC, 183 real daily candles. SMA 10 over 30, ten thousand dollars,
quarter-percent fee, half-percent slippage. Strategy: plus forty percent.
Buy and hold: minus thirteen. Max drawdown thirteen and a half percent.
Every trade in the table shows its fee and slippage — nothing hidden."

### 1:40–2:25 — Backtest a dead pool (HAWK) — the point of the product
**On screen:** open `/?pool=ErRdtWwYKdz37oGVjdruq2tXNC9NTX78x32pnXWPeQ7L&autorun=1`.
Point at: risk score 77/100 (mint + freeze renounced, 99.7% liquidity locked),
metrics (+25.37% vs −39.35% HODL), the equity chart where the blue strategy
line goes flat after exiting while orange buy-and-hold craters.
**Say:** "Same strategy on HawkTuah — a token that lost almost forty percent
in six months. The strategy got out: plus twenty-five percent, and it paid
three hundred and eight dollars in fees and slippage to do it. The chart is
the whole pitch: blue exits, orange rides it to the floor. Most tools would
never show you this pool at all."

### 2:25–2:45 — Risk score + decision log
**On screen:** risk factor list; scroll to Decision log, show the two logged runs.
**Say:** "Risk comes from Solana itself — mint and freeze authority straight
from RPC, plus liquidity, locked percentage, and age. And every run lands in
the decision log — wins and losses — so you can't cherry-pick."

### 2:45–3:00 — Close: CoinGecko + Solana, how to run
**On screen:** footer attribution; terminal: `node server.js`.
**Say:** "Data by CoinGecko API, Solana onchain throughout. Zero dependencies —
clone, `node server.js`, and backtest the losers yourself."

## Shot list (already captured in screenshots/)
1. `01-discover-trending.png` — hero + trending grid
2. `02-backtest-sol-usdc.png` — full SOL/USDC backtest (metrics + chart + trades)
3. `03-graveyard.png` — Graveyard tab with DEAD badges
4. `04-backtest-hawk.png` — HAWK backtest (strategy vs HODL divergence)

## Production notes
- Record at 1280×720 or higher, browser zoom 100%.
- Use the deep links above so each segment loads in one click.
- Numbers on screen are live — re-record the metrics lines if the market
  moves them; never narrate a number that isn't on screen.
- Attribution "Data by CoinGecko API" must stay visible in every shot.
