/* LongTail Backtester — frontend. All market data comes from the server
   (/api/*), which proxies the CoinGecko Onchain API (or the public
   GeckoTerminal endpoint when no key is configured). No fabricated data:
   every number on screen comes from a live API response. */
'use strict';

const $ = s => document.querySelector(s);
const fmtUSD = n => n == null || !isFinite(n) ? '—'
  : n >= 1000 ? '$' + n.toLocaleString('en-US', { maximumFractionDigits: 0 })
  : '$' + n.toLocaleString('en-US', { maximumFractionDigits: 4 });
const fmtPct = n => n == null || !isFinite(n) ? '—' : (n > 0 ? '+' : '') + n.toFixed(2) + '%';
const fmtDate = ts => new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const fmtDateTime = ts => new Date(ts * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const poolAddr = id => String(id).replace(/^solana_/, '');

let currentPool = null;   // {address, name, attributes, included}
let currentCandles = null; // ascending [[ts,o,h,l,c,v],...]
let currentRisk = null;
let currentTab = 'trending';

// Featured fallen pools — verified real on 2026-12-11 via CoinGecko Onchain API.
// These pools are dead or nearly dead; their full OHLCV history is still
// returned, so they can be backtested like any other pool.
const GRAVEYARD = [
  { address: 'ErRdtWwYKdz37oGVjdruq2tXNC9NTX78x32pnXWPeQ7L', note: 'HawkTuah / SOL — Dec 2024 memecoin. FDV $78k, still bleeding.' },
  { address: 'DywR4cjNLhPy1dV9tBShpCbXoAAq3LN3Wajj9Gw64co9', note: 'LIBRA / SOL — launched 14 Feb 2025. Reserve $2,783.' },
  { address: '3oa7uWWztewyUR27yP6NPVpde1XNuyAgfTBxhxxqPVTx', note: 'LIBRA / SOL — reserve $171. Effectively dead.' },
  { address: '5o4b3z5LETqM8EMspgp9WVpQt7CAx589hVrUFonTWywu', note: 'LIBRA / SOL — launched 14 Feb 2025. Reserve $107.' },
];

async function api(path) {
  const res = await fetch(path);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ? body.error + (body.detail ? ': ' + body.detail : '') : 'HTTP ' + res.status);
  return body;
}

function poolName(p) {
  const a = p.attributes || {};
  return a.name || a.pool_name || poolAddr(p.id);
}
function tokenSymbol(p, which) {
  // included tokens: base_token is index 0 in relationships order; fall back to name split.
  const name = poolName(p);
  const parts = name.split(' / ');
  return which === 'base' ? (parts[0] || '?') : (parts[1] || '?');
}

function renderPoolGrid(pools, note) {
  const grid = $('#poolGrid');
  $('#discoverNote').textContent = note || '';
  grid.innerHTML = '';
  if (!pools || !pools.length) {
    grid.innerHTML = '<p class="dim">No pools returned. The upstream API may be rate-limited — try again in a minute.</p>';
    return;
  }
  for (const p of pools) {
    const a = p.attributes || {};
    const reserve = parseFloat(a.reserve_in_usd || '0');
    const chg = a.price_change_percentage ? parseFloat(a.price_change_percentage.h24 || '0') : 0;
    const dead = reserve < 500;
    const btn = document.createElement('button');
    btn.className = 'pool-card' + (currentPool && poolAddr(currentPool.id) === poolAddr(p.id) ? ' selected' : '');
    btn.innerHTML =
      '<div class="name">' + escapeHtml(poolName(p)) + (dead ? ' <span class="badge dead">DEAD</span>' : '') + '</div>' +
      '<div class="sub">' + escapeHtml(a.pool_created_at ? 'created ' + fmtDate(Date.parse(a.pool_created_at) / 1000) : '') + ' · ' + escapeHtml((a.dex_id || '')) + '</div>' +
      '<div class="row"><span>Price</span><b>' + fmtUSD(parseFloat(a.base_token_price_usd || '0')) + '</b></div>' +
      '<div class="row"><span>24h</span><b class="' + (chg >= 0 ? 'up' : 'down') + '">' + fmtPct(chg) + '</b></div>' +
      '<div class="row"><span>Reserve</span><b>' + fmtUSD(reserve) + '</b></div>' +
      '<div class="row"><span>FDV</span><b>' + fmtUSD(parseFloat(a.fdv_usd || '0')) + '</b></div>';
    btn.onclick = () => selectPool(poolAddr(p.id));
    grid.appendChild(btn);
  }
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function loadTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
  const grid = $('#poolGrid');
  grid.innerHTML = '<p class="dim">Loading pools…</p>';
  try {
    if (tab === 'trending') {
      const d = await api('/api/pools/trending');
      renderPoolGrid(d.data, 'Trending Solana pools right now. Data by CoinGecko API.');
    } else if (tab === 'new') {
      const d = await api('/api/pools/new?page=1');
      renderPoolGrid(d.data, 'Newest Solana pools. Most of these will die — backtest them before they do. Data by CoinGecko API.');
    } else {
      // Graveyard: fetch each featured pool's live detail (proves they are still dead).
      const items = [];
      for (const g of GRAVEYARD) {
        try {
          const d = await api('/api/pools/' + g.address);
          d.data.attributes._graveyardNote = g.note;
          items.push(d.data);
        } catch (e) { /* pool may have vanished from the index; skip honestly */ }
      }
      renderPoolGrid(items, 'Pools that rugged, died, or bled out — still backtestable on their full history. Survivorship bias ends here. Data by CoinGecko API.');
    }
  } catch (e) {
    grid.innerHTML = '<p class="error">Could not load pools: ' + escapeHtml(e.message) + '</p>';
  }
}

async function selectPool(address, opts) {
  const doScroll = !opts || opts.scroll !== false;
  $('#poolHeader').innerHTML = 'Loading pool ' + escapeHtml(address.slice(0, 8)) + '…';
  $('#poolHeader').classList.remove('empty');
  $('#results').hidden = true;
  $('#runError').hidden = true;
  currentPool = null; currentCandles = null; currentRisk = null;
  try {
    const [detail, ohlcv, risk] = await Promise.all([
      api('/api/pools/' + address),
      api('/api/pools/' + address + '/ohlcv?timeframe=' + $('#timeframe').value + '&limit=1000'),
      api('/api/pools/' + address + '/risk'),
    ]);
    currentPool = detail.data;
    currentRisk = risk;
    const list = (ohlcv.data && ohlcv.data.attributes && ohlcv.data.attributes.ohlcv_list) || [];
    currentCandles = list.slice().reverse(); // API: newest-first → ascending
    renderPoolHeader();
    renderRisk();
    document.querySelectorAll('.pool-card').forEach(c => c.classList.remove('selected'));
    if (doScroll) $('#backtest').scrollIntoView({ behavior: 'auto', block: 'start' });
  } catch (e) {
    $('#poolHeader').innerHTML = '<span class="error">Could not load pool: ' + escapeHtml(e.message) + '</span>';
  }
}

function renderPoolHeader() {
  const a = currentPool.attributes;
  const reserve = parseFloat(a.reserve_in_usd || '0');
  const status = isNaN(reserve) ? ['unknown', 'UNKNOWN'] : reserve < 500 ? ['dead', 'DEAD — reserve under $500'] : ['alive', 'ALIVE'];
  const fee = a.pool_fee_percentage != null ? parseFloat(a.pool_fee_percentage) : null;
  if (fee != null) {
    $('#feePct').value = fee;
    $('#feeHint').textContent = '(real pool fee)';
  } else {
    $('#feeHint').textContent = '(pool does not report a fee — 0.25% default, edit it)';
  }
  const chg = a.price_change_percentage || {};
  $('#poolHeader').innerHTML =
    '<div><b style="font-size:18px">' + escapeHtml(poolName(currentPool)) + '</b>' +
    '<span class="badge ' + status[0] + '">' + status[1] + '</span>' +
    '<span class="dim"> · ' + escapeHtml(poolAddr(currentPool.id)) + '</span></div>' +
    '<div class="stats">' +
    stat('Price', fmtUSD(parseFloat(a.base_token_price_usd || '0'))) +
    stat('24h', fmtPct(parseFloat(chg.h24 || '0'))) +
    stat('Reserve', fmtUSD(reserve)) +
    stat('FDV', fmtUSD(parseFloat(a.fdv_usd || '0'))) +
    stat('Market cap', fmtUSD(parseFloat(a.market_cap_usd || '0'))) +
    stat('Pool fee', fee != null ? fee + '%' : 'not reported') +
    stat('24h volume', fmtUSD(parseFloat((a.volume_usd || {}).h24 || '0'))) +
    stat('Created', a.pool_created_at ? fmtDate(Date.parse(a.pool_created_at) / 1000) : '—') +
    stat('History', currentCandles.length + ' candles') +
    '</div>' +
    '<p class="attr" style="margin:8px 0 0">Data by CoinGecko API</p>';
  function stat(k, v) { return '<div><span>' + k + '</span><b>' + v + '</b></div>'; }
}

function renderRisk() {
  const r = currentRisk;
  const input = {
    mintAuthority: r.mintAuthorityKnown ? r.mintAuthority : undefined,
    freezeAuthority: r.freezeAuthorityKnown ? r.freezeAuthority : undefined,
    reserveUsd: r.reserveUsd,
    lockedLiquidityPct: r.lockedLiquidityPct,
    poolCreatedAt: r.poolCreatedAt,
    top10HolderPct: r.top10HolderPct,
  };
  const s = LongTailRisk.riskScore(input);
  const panel = $('#riskPanel');
  panel.hidden = false;
  panel.innerHTML =
    '<div><span class="score">' + s.score + '/100</span> — <b>' + s.label + '</b> ' +
    '<span class="dim">for ' + escapeHtml((r.baseToken && r.baseToken.attributes.symbol) || tokenSymbol(currentPool, 'base')) + ' · mint ' + escapeHtml((r.mint || '').slice(0, 12)) + '…</span></div>' +
    '<ul>' + s.factors.map(f =>
      '<li><b>' + escapeHtml(f.name) + '</b> — ' + f.points + '/' + f.max + ' · ' + escapeHtml(f.detail) + '</li>').join('') + '</ul>' +
    '<p class="attr" style="margin:8px 0 0">Authorities &amp; holders via Solana RPC · liquidity &amp; age via CoinGecko API</p>';
}

async function runBacktest(ev) {
  ev.preventDefault();
  const err = $('#runError');
  err.hidden = true;
  if (!currentPool) { err.textContent = 'Pick a pool first (section 1).'; err.hidden = false; return; }
  const btn = $('#runBtn');
  btn.disabled = true; btn.textContent = 'Running…';
  try {
    const tf = $('#timeframe').value;
    // Re-fetch OHLCV if timeframe changed since pool load.
    const ohlcv = await api('/api/pools/' + poolAddr(currentPool.id) + '/ohlcv?timeframe=' + tf + '&limit=1000');
    const list = (ohlcv.data && ohlcv.data.attributes && ohlcv.data.attributes.ohlcv_list) || [];
    currentCandles = list.slice().reverse();
    if (currentCandles.length < 5) throw new Error('not enough history returned for this pool (' + currentCandles.length + ' candles)');

    const strategy = $('#strategy').value;
    const cfg = {
      strategy,
      fast: parseInt($('#fast').value, 10), slow: parseInt($('#slow').value, 10),
      rsiPeriod: parseInt($('#rsiPeriod').value, 10),
      rsiOversold: parseInt($('#rsiOversold').value, 10),
      rsiOverbought: parseInt($('#rsiOverbought').value, 10),
      initialCapital: parseFloat($('#capital').value),
      positionPct: parseFloat($('#positionPct').value),
      feePct: parseFloat($('#feePct').value),
      slippagePct: parseFloat($('#slippagePct').value),
      stopLossPct: parseFloat($('#stopLossPct').value),
      takeProfitPct: parseFloat($('#takeProfitPct').value),
    };
    if (strategy === 'sma' && cfg.fast >= cfg.slow) throw new Error('Fast SMA must be smaller than Slow SMA.');
    if (currentCandles.length <= Math.max(cfg.slow, cfg.rsiPeriod) + 2) {
      throw new Error('Only ' + currentCandles.length + ' candles available — shorten the slow SMA / RSI period, or switch timeframe.');
    }
    const result = LongTailBacktest.backtest(currentCandles, cfg);
    renderResults(result, cfg, tf);
    addToLog(result, cfg);
  } catch (e) {
    err.textContent = 'Backtest failed: ' + e.message;
    err.hidden = false;
  } finally {
    btn.disabled = false; btn.textContent = '▶ Run backtest';
  }
}

function renderResults(r, cfg, tf) {
  $('#results').hidden = false;
  $('#coverageNote').textContent =
    'Backtested on ' + r.candlesUsed + ' real ' + (tf === 'hour' ? 'hourly' : 'daily') + ' candles, ' +
    fmtDate(r.firstCandle) + ' → ' + fmtDate(r.lastCandle) + '. No lookahead: signals trade at the signal candle’s close. Data by CoinGecko API.';
  const m = [
    ['Strategy return', fmtPct(r.totalReturnPct), r.totalReturnPct >= 0 ? 'pos' : 'neg'],
    ['Buy & hold', fmtPct(r.buyHoldReturnPct), r.buyHoldReturnPct >= 0 ? 'pos' : 'neg'],
    ['Final equity', fmtUSD(r.finalEquity), ''],
    ['Max drawdown', '−' + Math.abs(r.maxDrawdownPct).toFixed(2) + '%', r.maxDrawdownPct > 30 ? 'neg' : ''],
    ['Trades', String(r.numTrades), ''],
    ['Win rate', r.numTrades ? r.winRatePct.toFixed(1) + '%' : '—', ''],
    ['Profit factor', r.profitFactor === Infinity ? '∞' : r.profitFactor.toFixed(2), ''],
    ['Fees paid', fmtUSD(r.totalFees), ''],
    ['Slippage paid', fmtUSD(r.totalSlippage), ''],
    ['Total costs', fmtUSD(r.totalCosts), ''],
  ];
  $('#metrics').innerHTML = m.map(x =>
    '<div class="metric"><div class="k">' + x[0] + '</div><div class="v ' + x[2] + '">' + x[1] + '</div></div>').join('');

  // Equity chart: strategy vs buy-and-hold, both starting at initial capital.
  const p0 = currentCandles[0][4];
  const strat = r.equityCurve.map(p => p.equity);
  const hold = r.equityCurve.map(p => r.initialCapital * p.price / p0);
  drawChart($('#equityChart'), strat, hold);

  const tb = $('#tradesTable tbody');
  tb.innerHTML = '';
  if (!r.trades.length) {
    tb.innerHTML = '<tr><td colspan="11" class="dim">No trades — the strategy never triggered on this history. Try shorter SMA periods.</td></tr>';
  } else {
    // Pair BUY/SELL rows: show P&L on the SELL row.
    r.trades.forEach((t, i) => {
      const tr = document.createElement('tr');
      const isBuy = t.type === 'BUY';
      tr.innerHTML =
        '<td>' + (i + 1) + '</td><td>' + fmtDateTime(t.time) + '</td>' +
        '<td class="' + (isBuy ? 'buy' : 'sell') + '">' + t.type + '</td>' +
        '<td>' + fmtUSD(t.price) + '</td><td>' + fmtUSD(t.execPrice) + '</td>' +
        '<td>' + (t.qty >= 1 ? t.qty.toLocaleString('en-US', { maximumFractionDigits: 2 }) : t.qty.toPrecision(3)) + '</td>' +
        '<td>' + fmtUSD(isBuy ? t.cost : t.proceeds) + '</td>' +
        '<td>' + fmtUSD(t.fee) + '</td><td>' + fmtUSD(t.slippage) + '</td>' +
        '<td class="' + (isBuy ? '' : (t.pnl >= 0 ? 'up' : 'down')) + '">' + (isBuy ? '—' : fmtUSD(t.pnl)) + '</td>' +
        '<td>' + escapeHtml(t.reason) + '</td>';
      tb.appendChild(tr);
    });
  }
}

function drawChart(svg, a, b) {
  const W = 800, H = 300, padL = 64, padR = 16, padT = 14, padB = 28;
  let min = Infinity, max = -Infinity;
  for (const v of a.concat(b)) { if (v < min) min = v; if (v > max) max = v; }
  if (!isFinite(min)) { svg.innerHTML = ''; return; }
  const span = (max - min) || 1;
  min -= span * 0.05; max += span * 0.05;
  const X = i => padL + (i / (a.length - 1 || 1)) * (W - padL - padR);
  const Y = v => padT + (1 - (v - min) / (max - min)) * (H - padT - padB);
  const line = arr => arr.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ');
  const gridYs = [0, .25, .5, .75, 1].map(f => min + f * (max - min));
  svg.innerHTML =
    gridYs.map(v => '<line x1="' + padL + '" y1="' + Y(v) + '" x2="' + (W - padR) + '" y2="' + Y(v) + '" stroke="#30363d" stroke-width="1"/>' +
      '<text x="' + (padL - 8) + '" y="' + (Y(v) + 4) + '" fill="#8b949e" font-size="11" text-anchor="end">$' + Math.round(v).toLocaleString('en-US') + '</text>').join('') +
    '<path d="' + line(b) + '" fill="none" stroke="#d29922" stroke-width="2"/>' +
    '<path d="' + line(a) + '" fill="none" stroke="#2f81f7" stroke-width="2.5"/>';
}

// ---- decision log (localStorage) ----
const LOG_KEY = 'longtail-decision-log';
function getLog() { try { return JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); } catch { return []; } }
function addToLog(r, cfg) {
  const log = getLog();
  log.unshift({
    t: new Date().toISOString(),
    pool: poolName(currentPool),
    address: poolAddr(currentPool.id),
    strategy: cfg.strategy,
    params: cfg.strategy === 'sma' ? 'SMA ' + cfg.fast + '/' + cfg.slow : 'RSI ' + cfg.rsiPeriod + ' (' + cfg.rsiOversold + '/' + cfg.rsiOverbought + ')',
    feePct: cfg.feePct, slippagePct: cfg.slippagePct,
    returnPct: +r.totalReturnPct.toFixed(2),
    vsHoldPct: +(r.totalReturnPct - r.buyHoldReturnPct).toFixed(2),
    maxDrawdownPct: +r.maxDrawdownPct.toFixed(2),
    trades: r.numTrades,
    costs: +r.totalCosts.toFixed(2),
  });
  localStorage.setItem(LOG_KEY, JSON.stringify(log.slice(0, 200)));
  renderLog();
}
function renderLog() {
  const log = getLog();
  const tb = $('#logTable tbody');
  if (!log.length) {
    tb.innerHTML = '<tr><td colspan="9" class="dim">No runs yet — run a backtest above.</td></tr>';
    return;
  }
  tb.innerHTML = '';
  for (const e of log) {
    const tr = document.createElement('tr');
    tr.innerHTML =
      '<td>' + escapeHtml(new Date(e.t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })) + '</td>' +
      '<td>' + escapeHtml(e.pool) + '</td><td>' + escapeHtml(e.strategy) + '</td><td>' + escapeHtml(e.params) + '</td>' +
      '<td class="' + (e.returnPct >= 0 ? 'up' : 'down') + '">' + fmtPct(e.returnPct) + '</td>' +
      '<td class="' + (e.vsHoldPct >= 0 ? 'up' : 'down') + '">' + fmtPct(e.vsHoldPct) + '</td>' +
      '<td>−' + Math.abs(e.maxDrawdownPct).toFixed(1) + '%</td><td>' + e.trades + '</td><td>' + fmtUSD(e.costs) + '</td>';
    tb.appendChild(tr);
  }
}

// ---- init ----
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => loadTab(t.dataset.tab)));
$('#searchBtn').addEventListener('click', async () => {
  const q = $('#searchInput').value.trim();
  if (!q) return;
  const grid = $('#poolGrid');
  grid.innerHTML = '<p class="dim">Searching…</p>';
  try {
    const d = await api('/api/pools/search?q=' + encodeURIComponent(q));
    renderPoolGrid(d.data, 'Search results for “' + q + '”. Data by CoinGecko API.');
  } catch (e) { grid.innerHTML = '<p class="error">Search failed: ' + escapeHtml(e.message) + '</p>'; }
});
$('#searchInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('#searchBtn').click(); });
$('#poolAddrBtn').addEventListener('click', () => {
  const a = $('#poolAddrInput').value.trim();
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) selectPool(a);
  else alert('That does not look like a Solana pool address (base58, 32–44 chars).');
});
$('#strategy').addEventListener('change', () => {
  const isSma = $('#strategy').value === 'sma';
  document.querySelectorAll('.sma-only').forEach(el => el.hidden = !isSma);
  document.querySelectorAll('.rsi-only').forEach(el => el.hidden = isSma);
});
$('#timeframe').addEventListener('change', () => { if (currentPool) selectPool(poolAddr(currentPool.id), { scroll: false }); });
$('#strategyForm').addEventListener('submit', runBacktest);
$('#exportLogBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(getLog(), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'longtail-decision-log.json';
  a.click();
});
$('#clearLogBtn').addEventListener('click', () => { localStorage.removeItem(LOG_KEY); renderLog(); });

(async function init() {
  try {
    const c = await api('/api/config');
    $('#upstreamBadge').textContent = 'upstream: ' + c.upstream;
  } catch { $('#upstreamBadge').textContent = 'upstream: ?'; }
  try {
    const s = await api('/api/sol-price');
    $('#solPrice').textContent = 'SOL $' + (s.price != null ? s.price.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '…') +
      (s.change24h != null ? ' (' + (s.change24h >= 0 ? '+' : '') + s.change24h.toFixed(2) + '% 24h)' : '');
  } catch { $('#solPrice').textContent = 'SOL $…'; }
  renderLog();
  // Deep links: ?tab=graveyard, ?pool=<address>&strategy=sma&fast=10&slow=30&timeframe=day&autorun=1
  const q = new URLSearchParams(location.search);
  const tab = q.get('tab');
  loadTab(tab === 'graveyard' || tab === 'new' ? tab : 'trending');
  const set = (id, v) => { if (v != null && $(id)) $(id).value = v; };
  set('#strategy', q.get('strategy')); set('#fast', q.get('fast')); set('#slow', q.get('slow'));
  set('#rsiPeriod', q.get('rsiPeriod')); set('#timeframe', q.get('timeframe'));
  set('#capital', q.get('capital')); set('#feePct', q.get('feePct')); set('#slippagePct', q.get('slippagePct'));
  if (q.get('strategy')) $('#strategy').dispatchEvent(new Event('change'));
  const pool = q.get('pool');
  if (pool && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(pool)) {
    await selectPool(pool, { scroll: false });
    if (q.get('autorun') === '1' && currentPool) {
      $('#strategyForm').dispatchEvent(new Event('submit', { cancelable: true }));
    }
  }
})();
