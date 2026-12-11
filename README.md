# LongTail — Solana DEX Strategy Backtester (no survivorship bias)

**Long Tail hackathon · Trading & Financial Markets track**

Most backtesters only show you tokens that survived. LongTail backtests **any Solana pool — alive or dead** — on real OHLCV history, with the pool's real fee and your slippage charged on every trade. If a strategy only wins on survivors, it doesn't win.

![Discover trending pools](screenshots/01-discover-trending.png)

## What it does

1. **Discover** — trending Solana pools, newest pools, search, or paste any pool address. A **☠ Graveyard** tab lists verified dead pools (HAWK, LIBRA) that are still backtestable on their full history.
2. **Backtest** — SMA-crossover or RSI strategies on real daily/hourly OHLCV. Every fill charges the pool's real fee (when reported) plus your slippage. Results show strategy return vs buy-and-hold, max drawdown, win rate, profit factor, and a full trades table with fee + slippage per trade.
3. **Risk score (0–100)** — mint authority, freeze authority (via Solana RPC), liquidity, locked-liquidity %, pool age, top-10 holder concentration. Unknown data scores 0 for that factor and is flagged — never guessed.
4. **Decision log** — every run is logged locally (good, bad, and rugged). Export as JSON. No cherry-picking.

![Backtest on SOL/USDC](screenshots/02-backtest-sol-usdc.png)

### Real results (live data, 11 Dec 2026 — will change as markets move)

| Pool | Strategy (SMA 10/30, daily) | Buy & hold | Max drawdown |
|---|---|---|---|
| SOL / USDC (Raydium) | **+40.06%** | −13.03% | −13.57% |
| HawkTuah / SOL (fallen) | **+25.37%** | −39.35% | −15.20% |

Fees + slippage are real costs: the HAWK run paid $102.58 in fees and $205.70 in slippage on $10,000 capital. The equity curve shows the strategy flat after exiting while buy-and-hold craters — that is the point.

![Backtest on HawkTuah](screenshots/04-backtest-hawk.png)
![Graveyard](screenshots/03-graveyard.png)

## Quick start

Requires Node.js 18+ (tested on Node 24). No build step, no `npm install` — zero dependencies.

```bash
git clone <repo-url>
cd longtail-backtester
cp .env.example .env   # optional — only if you have a CoinGecko API key
node server.js          # → http://localhost:3000
npm test                # 7 unit tests on real OHLCV fixtures
```

Open http://localhost:3000, pick a pool, press **Run backtest**.

Deep links work too: `/?pool=<address>&strategy=sma&fast=10&slow=30&timeframe=day&autorun=1`.

## How CoinGecko API is used

| Feature | Endpoint |
|---|---|
| SOL price ticker | `GET /coins/markets?vs_currency=usd&ids=solana` (public API, no key) |
| Trending pools | `GET /onchain/networks/solana/trending_pools` |
| New pools | `GET /onchain/networks/solana/new_pools` |
| Pool search | `GET /onchain/search/pools?query=…&network=solana` |
| Pool detail (price, reserve, FDV, fee, age) | `GET /onchain/networks/solana/pools/{address}` |
| OHLCV history (the backtest data) | `GET /onchain/networks/solana/pools/{address}/ohlcv/{day,hour}` |

The server proxies all onchain calls. Upstream selection, first match wins:

- `COINGECKO_API_KEY` → `pro-api.coingecko.com/api/v3/onchain` (`x-cg-pro-api-key`)
- `COINGECKO_DEMO_API_KEY` → `api.coingecko.com/api/v3/onchain` (`x-cg-demo-api-key`)
- neither → `api.geckoterminal.com/api/v2` (public, no key — same data, same JSON shape)

**The app fully works with no key.** A key only raises rate limits. Keys live in `.env` only — never in the repo (see `.env.example`, `.gitignore`).

Attribution: **"Data by CoinGecko API"** is shown in the hero, on every data section, and in the footer.

## How Solana is used

- **Network id `solana`** on every onchain call; all pools, tokens, and prices are Solana mainnet DEX data (Raydium, PumpSwap, Meteora, Orca, …).
- **Solana JSON-RPC** (`SOLANA_RPC_URL`, default `https://api.mainnet-beta.solana.com`) for the risk score:
  - `getAccountInfo` (jsonParsed) on the base-token mint → mint authority / freeze authority / supply.
  - `getTokenLargestAccounts` + `getTokenSupply` → top-10 holder concentration (best-effort: the public RPC rate-limits this method, so the app retries once, then honestly reports it as unavailable instead of inventing a number).
- Pool addresses are real Solana base58 addresses; paste any pool address to backtest it.

## How the backtest works (no lookahead)

- Signals are computed on candle `i` and execute at candle `i`'s **close**.
- Buys pay slippage on top of price; sells lose slippage. Fee = pool fee when the pool reports one, otherwise the form default (0.25%).
- Long-only, configurable position size, optional stop-loss / take-profit, final position closed at the last candle so results are comparable.
- Engine: `lib/backtest.js` (pure, shared by browser + Node tests). Risk score: `lib/risk.js`.

## Project structure

```
server.js            zero-dep Node server: static files + /api proxy + cache
lib/backtest.js      backtest engine (UMD: browser + Node)
lib/risk.js          risk-score computation (UMD)
public/              index.html, styles.css, app.js (vanilla JS, no CDN)
test/                node:test suite + real OHLCV fixtures
screenshots/         real screenshots of the running app
docs/VIDEO_PLAN.md   3-minute demo video script
.env.example         key config template (no real keys)
```

## Known limits (honest ones)

- The public OHLCV endpoint returns ~183 daily candles (~6 months) / 1,000 hourly candles (~41 days) per pool in our testing. The app always prints the exact date range backtested — nothing is extrapolated beyond the returned history.
- Some pools (e.g. Raydium) do not report `pool_fee_percentage`; the form then uses an editable 0.25% default and says so.
- The public Solana RPC rate-limits `getTokenLargestAccounts`; holder concentration may show as unavailable. Mint/freeze authority and supply come from the same RPC and are normally fine.
- This is a backtester, not investment advice. Past backtest performance does not predict future results — especially on memecoins.

## License

MIT. Data by CoinGecko API.
