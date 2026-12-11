// Risk score for a Solana pool/token — pure function, no I/O.
// Score 0-100 (higher = safer). Every input is real data from the
// CoinGecko Onchain API and/or Solana RPC; missing data scores 0 for
// that factor and is flagged as unknown, never guessed.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LongTailRisk = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // input: {
  //   mintAuthority: string|null|undefined (null = renounced; undefined = unknown)
  //   freezeAuthority: string|null|undefined
  //   reserveUsd: number|null, lockedLiquidityPct: number|null,
  //   poolCreatedAt: ISO string|null, top10HolderPct: number|null
  // }
  function riskScore(input) {
    const d = input || {};
    const factors = [];
    let score = 0;

    if (d.mintAuthority === null) { score += 25; factors.push({ name: 'Mint authority renounced', points: 25, max: 25, detail: 'no one can mint new tokens' }); }
    else if (d.mintAuthority === undefined) { factors.push({ name: 'Mint authority', points: 0, max: 25, detail: 'unknown — RPC did not return it', unknown: true }); }
    else { factors.push({ name: 'Mint authority NOT renounced', points: 0, max: 25, detail: 'authority: ' + String(d.mintAuthority).slice(0, 8) + '…' }); }

    if (d.freezeAuthority === null) { score += 20; factors.push({ name: 'Freeze authority renounced', points: 20, max: 20, detail: 'tokens cannot be frozen' }); }
    else if (d.freezeAuthority === undefined) { factors.push({ name: 'Freeze authority', points: 0, max: 20, detail: 'unknown — RPC did not return it', unknown: true }); }
    else { factors.push({ name: 'Freeze authority NOT renounced', points: 0, max: 20, detail: 'authority: ' + String(d.freezeAuthority).slice(0, 8) + '…' }); }

    const reserve = typeof d.reserveUsd === 'number' ? d.reserveUsd : null;
    if (reserve === null) { factors.push({ name: 'Liquidity', points: 0, max: 20, detail: 'unknown', unknown: true }); }
    else if (reserve >= 100000) { score += 20; factors.push({ name: 'Liquidity $' + Math.round(reserve).toLocaleString('en-US'), points: 20, max: 20, detail: 'deep (≥ $100k)' }); }
    else if (reserve >= 10000) { score += 12; factors.push({ name: 'Liquidity $' + Math.round(reserve).toLocaleString('en-US'), points: 12, max: 20, detail: 'moderate ($10k–$100k)' }); }
    else if (reserve >= 1000) { score += 5; factors.push({ name: 'Liquidity $' + Math.round(reserve).toLocaleString('en-US'), points: 5, max: 20, detail: 'thin ($1k–$10k)' }); }
    else { factors.push({ name: 'Liquidity $' + Math.round(reserve).toLocaleString('en-US'), points: 0, max: 20, detail: 'near-zero — pool is dead or drained' }); }

    if (typeof d.lockedLiquidityPct === 'number') {
      if (d.lockedLiquidityPct >= 50) { score += 10; factors.push({ name: 'Locked liquidity ' + d.lockedLiquidityPct.toFixed(1) + '%', points: 10, max: 10, detail: 'majority locked' }); }
      else if (d.lockedLiquidityPct > 0) { score += 4; factors.push({ name: 'Locked liquidity ' + d.lockedLiquidityPct.toFixed(1) + '%', points: 4, max: 10, detail: 'partially locked' }); }
      else { factors.push({ name: 'Locked liquidity 0%', points: 0, max: 10, detail: 'nothing locked — LP can be pulled' }); }
    } else {
      factors.push({ name: 'Locked liquidity', points: 0, max: 10, detail: 'not reported by this DEX', unknown: true });
    }

    if (d.poolCreatedAt) {
      const ageDays = (Date.now() - new Date(d.poolCreatedAt).getTime()) / 86400000;
      if (ageDays >= 180) { score += 10; factors.push({ name: 'Pool age ' + Math.floor(ageDays) + 'd', points: 10, max: 10, detail: 'survived ≥ 6 months' }); }
      else if (ageDays >= 30) { score += 6; factors.push({ name: 'Pool age ' + Math.floor(ageDays) + 'd', points: 6, max: 10, detail: '≥ 1 month old' }); }
      else if (ageDays >= 7) { score += 3; factors.push({ name: 'Pool age ' + Math.floor(ageDays) + 'd', points: 3, max: 10, detail: '≥ 1 week old' }); }
      else { factors.push({ name: 'Pool age ' + Math.floor(ageDays) + 'd', points: 0, max: 10, detail: 'brand new — highest rug risk' }); }
    } else {
      factors.push({ name: 'Pool age', points: 0, max: 10, detail: 'unknown', unknown: true });
    }

    if (typeof d.top10HolderPct === 'number') {
      if (d.top10HolderPct <= 20) { score += 15; factors.push({ name: 'Top 10 holders ' + d.top10HolderPct.toFixed(1) + '%', points: 15, max: 15, detail: 'well distributed' }); }
      else if (d.top10HolderPct <= 40) { score += 8; factors.push({ name: 'Top 10 holders ' + d.top10HolderPct.toFixed(1) + '%', points: 8, max: 15, detail: 'moderately concentrated' }); }
      else { factors.push({ name: 'Top 10 holders ' + d.top10HolderPct.toFixed(1) + '%', points: 0, max: 15, detail: 'highly concentrated — dump risk' }); }
    } else {
      factors.push({ name: 'Top 10 holders', points: 0, max: 15, detail: 'unavailable — Solana RPC rate-limited this call', unknown: true });
    }

    const label = score >= 80 ? 'Low risk' : score >= 50 ? 'Medium risk' : 'High risk';
    return { score, label, factors };
  }

  return { riskScore };
}));
