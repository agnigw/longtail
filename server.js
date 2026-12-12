// LongTail Backtester — zero-dependency Node server.
// Serves the frontend and proxies CoinGecko Onchain API + Solana RPC
// so the browser never needs a key and upstream rate limits are cached.
//
// Upstream selection (first match wins):
//   COINGECKO_API_KEY       -> pro-api.coingecko.com/api/v3/onchain (x-cg-pro-api-key)
//   COINGECKO_DEMO_API_KEY  -> api.coingecko.com/api/v3/onchain (x-cg-demo-api-key)
//   (neither)               -> api.geckoterminal.com/api/v2 (public, no key)
// All three return the same GeckoTerminal v2 JSON shape.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

// ---- tiny .env loader (no dependency) ----
(function loadEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
})();

const PORT = parseInt(process.env.PORT || '3000', 10);
const SOLANA_RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';

const UPSTREAM = (() => {
  if (process.env.COINGECKO_API_KEY) {
    return { base: 'https://pro-api.coingecko.com/api/v3/onchain', headers: { 'x-cg-pro-api-key': process.env.COINGECKO_API_KEY }, kind: 'coingecko-pro' };
  }
  if (process.env.COINGECKO_DEMO_API_KEY) {
    return { base: 'https://api.coingecko.com/api/v3/onchain', headers: { 'x-cg-demo-api-key': process.env.COINGECKO_DEMO_API_KEY }, kind: 'coingecko-demo' };
  }
  return { base: 'https://api.geckoterminal.com/api/v2', headers: {}, kind: 'geckoterminal-public' };
})();

// ---- in-memory cache ----
const cache = new Map(); // key -> {at, ttl, body}
function cached(key, ttlMs) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.body;
  return null;
}
function store(key, body, ttlMs) {
  cache.set(key, { at: Date.now(), ttl: ttlMs, body });
  if (cache.size > 200) { const first = cache.keys().next().value; cache.delete(first); }
}

async function upstreamJson(url, headers, cacheKey, ttlMs) {
  const hit = cacheKey ? cached(cacheKey, ttlMs) : null;
  if (hit) return { status: 200, body: hit, fromCache: true };
  const res = await fetch(url, { headers: { 'User-Agent': 'LongTail-Backtester/0.1', Accept: 'application/json', ...headers } });
  const text = await res.text();
  if (!res.ok) return { status: res.status, body: { error: 'upstream_error', detail: text.slice(0, 300) } };
  let body;
  try { body = JSON.parse(text); } catch { return { status: 502, body: { error: 'upstream_bad_json' } }; }
  if (cacheKey) store(cacheKey, body, ttlMs);
  return { status: 200, body, fromCache: false };
}

async function solanaRpc(method, params, retries = 1) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(SOLANA_RPC, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: attempt + 1, method, params }),
    });
    const text = await res.text();
    if (res.status === 429 && attempt < retries) { await new Promise(r => setTimeout(r, 1200)); continue; }
    if (!res.ok) return { error: 'rpc_http_' + res.status };
    const j = JSON.parse(text);
    if (j.error) return { error: j.error.message || 'rpc_error' };
    return { result: j.result };
  }
  return { error: 'rpc_429' };
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function serveStatic(req, res, pathname) {
  // /lib/* maps to ./lib/*, everything else to ./public/*
  let filePath;
  if (pathname.startsWith('/lib/')) filePath = path.join(__dirname, pathname);
  else filePath = path.join(__dirname, 'public', pathname === '/' ? 'index.html' : pathname);
  const safe = path.normalize(filePath);
  if (!safe.startsWith(__dirname)) { res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(safe, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(safe)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;

    if (req.method !== 'GET') { res.writeHead(405); return res.end('method not allowed'); }

    if (p === '/api/health') return sendJson(res, 200, { ok: true, upstream: UPSTREAM.kind, time: new Date().toISOString() });

    if (p === '/api/config') {
      return sendJson(res, 200, {
        upstream: UPSTREAM.kind,
        hasProKey: !!process.env.COINGECKO_API_KEY,
        hasDemoKey: !!process.env.COINGECKO_DEMO_API_KEY,
      });
    }

    if (p === '/api/sol-price') {
      const r = await upstreamJson(
        'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=solana&per_page=1',
        {}, 'sol-price', 60000);
      if (r.status !== 200) return sendJson(res, 502, r.body);
      const m = r.body[0] || {};
      return sendJson(res, 200, { price: m.current_price, change24h: m.price_change_percentage_24h, source: 'coingecko' });
    }

    if (p === '/api/pools/trending') {
      const r = await upstreamJson(`${UPSTREAM.base}/networks/solana/trending_pools?page=1&include=base_token,quote_token`,
        UPSTREAM.headers, 'trending', 60000);
      return sendJson(res, r.status, r.body);
    }

    if (p === '/api/pools/new') {
      const page = Math.max(1, Math.min(10, parseInt(url.searchParams.get('page') || '1', 10)));
      const r = await upstreamJson(`${UPSTREAM.base}/networks/solana/new_pools?page=${page}&include=base_token,quote_token`,
        UPSTREAM.headers, 'new-' + page, 60000);
      return sendJson(res, r.status, r.body);
    }

    if (p === '/api/pools/search') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return sendJson(res, 400, { error: 'missing q' });
      const r = await upstreamJson(`${UPSTREAM.base}/search/pools?query=${encodeURIComponent(q)}&network=solana`,
        UPSTREAM.headers, 'search-' + q.toLowerCase(), 60000);
      return sendJson(res, r.status, r.body);
    }

    const poolMatch = p.match(/^\/api\/pools\/([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/(ohlcv|risk))?$/);
    if (poolMatch) {
      const address = poolMatch[1];
      const sub = poolMatch[2];
      if (sub === 'ohlcv') {
        const tf = url.searchParams.get('timeframe') === 'hour' ? 'hour' : 'day';
        const agg = Math.max(1, parseInt(url.searchParams.get('aggregate') || '1', 10));
        const limit = Math.max(1, Math.min(1000, parseInt(url.searchParams.get('limit') || '1000', 10)));
        const r = await upstreamJson(
          `${UPSTREAM.base}/networks/solana/pools/${address}/ohlcv/${tf}?aggregate=${agg}&limit=${limit}`,
          UPSTREAM.headers, `ohlcv-${address}-${tf}-${agg}-${limit}`, 300000);
        return sendJson(res, r.status, r.body);
      }
      if (sub === 'risk') {
        const detail = await upstreamJson(
          `${UPSTREAM.base}/networks/solana/pools/${address}?include=base_token,quote_token`,
          UPSTREAM.headers, `pool-${address}`, 60000);
        if (detail.status !== 200) return sendJson(res, detail.status, detail.body);
        const attrs = detail.body.data.attributes;
        const included = detail.body.included || [];
        const baseToken = included.find(i => i.type === 'token' && i.attributes && i.attributes.address !== 'So11111111111111111111111111111111111111112')
          || included.find(i => i.type === 'token');
        const mint = baseToken ? baseToken.attributes.address : null;
        let mintAuthority, freezeAuthority, supply = null, top10HolderPct = null;
        if (mint) {
          const [acc, sup, top] = await Promise.all([
            solanaRpc('getAccountInfo', [mint, { encoding: 'jsonParsed' }], 1),
            solanaRpc('getTokenSupply', [mint], 1),
            solanaRpc('getTokenLargestAccounts', [mint], 1),
          ]);
          if (acc.result && acc.result.value && acc.result.value.data && acc.result.value.data.parsed) {
            const info = acc.result.value.data.parsed.info;
            mintAuthority = info.mintAuthority === undefined ? undefined : info.mintAuthority;
            freezeAuthority = info.freezeAuthority === undefined ? undefined : info.freezeAuthority;
          }
          if (sup.result && sup.result.value) {
            supply = { amount: sup.result.value.amount, decimals: sup.result.value.decimals, uiAmount: sup.result.value.uiAmount };
            if (top.result && top.result.value && top.result.value.length) {
              const total = BigInt(sup.result.value.amount);
              let top10 = 0n;
              for (const h of top.result.value.slice(0, 10)) top10 += BigInt(h.amount);
              top10HolderPct = total > 0n ? Number(top10 * 10000n / total) / 100 : null;
            }
          }
        }
        return sendJson(res, 200, {
          pool: detail.body.data,
          baseToken: baseToken || null,
          mint,
          mintAuthority: mintAuthority === undefined ? null : mintAuthority, // null here = renounced OR unknown; see flags
          freezeAuthority: freezeAuthority === undefined ? null : freezeAuthority,
          mintAuthorityKnown: mintAuthority !== undefined,
          freezeAuthorityKnown: freezeAuthority !== undefined,
          supply, top10HolderPct,
          reserveUsd: attrs.reserve_in_usd ? parseFloat(attrs.reserve_in_usd) : null,
          lockedLiquidityPct: attrs.locked_liquidity_percentage != null ? parseFloat(attrs.locked_liquidity_percentage) : null,
          poolCreatedAt: attrs.pool_created_at || null,
        });
      }
      // plain pool detail
      const r = await upstreamJson(
        `${UPSTREAM.base}/networks/solana/pools/${address}?include=base_token,quote_token,dex`,
        UPSTREAM.headers, `pool-${address}`, 60000);
      return sendJson(res, r.status, r.body);
    }

    return serveStatic(req, res, p);
  } catch (e) {
    console.error(e);
    return sendJson(res, 500, { error: 'server_error', detail: String(e && e.message || e).slice(0, 200) });
  }
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`LongTail Backtester running at http://localhost:${PORT}`);
    console.log(`Upstream: ${UPSTREAM.kind} (${UPSTREAM.base})`);
  });
}
module.exports = server;
