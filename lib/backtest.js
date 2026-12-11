// LongTail Backtester — strategy backtest engine (pure, no I/O).
// Works in Node (require) and in the browser (window.LongTailBacktest).
// Candles: [[unix_ts, open, high, low, close, volume], ...] ascending by time.
// Prices are base-token prices in USD (or in quote token — engine is unit-agnostic).
// No lookahead: a signal computed on candle i trades at candle i's close.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LongTailBacktest = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function sma(values, period) {
    const out = new Array(values.length).fill(null);
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
      sum += values[i];
      if (i >= period) sum -= values[i - period];
      if (i >= period - 1) out[i] = sum / period;
    }
    return out;
  }

  // Wilder's RSI.
  function rsi(closes, period) {
    const out = new Array(closes.length).fill(null);
    if (closes.length <= period) return out;
    let gain = 0, loss = 0;
    for (let i = 1; i <= period; i++) {
      const d = closes[i] - closes[i - 1];
      if (d > 0) gain += d; else loss -= d;
    }
    let avgGain = gain / period, avgLoss = loss / period;
    out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    for (let i = period + 1; i < closes.length; i++) {
      const d = closes[i] - closes[i - 1];
      const g = d > 0 ? d : 0, l = d < 0 ? -d : 0;
      avgGain = (avgGain * (period - 1) + g) / period;
      avgLoss = (avgLoss * (period - 1) + l) / period;
      out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
    return out;
  }

  function maxDrawdown(equity) {
    let peak = -Infinity, mdd = 0, peakIdx = 0, troughIdx = 0, curPeakIdx = 0;
    for (let i = 0; i < equity.length; i++) {
      if (equity[i] > peak) { peak = equity[i]; curPeakIdx = i; }
      const dd = peak === 0 ? 0 : (peak - equity[i]) / peak;
      if (dd > mdd) { mdd = dd; peakIdx = curPeakIdx; troughIdx = i; }
    }
    return { maxDrawdownPct: mdd * 100, peakIndex: peakIdx, troughIndex: troughIdx };
  }

  // config:
  // { strategy:'sma'|'rsi', fast, slow, rsiPeriod, rsiOversold, rsiOverbought,
  //   initialCapital, positionPct (0-100), feePct, slippagePct,
  //   stopLossPct (0=off), takeProfitPct (0=off) }
  function backtest(candles, config) {
    const cfg = Object.assign({
      strategy: 'sma', fast: 10, slow: 30, rsiPeriod: 14,
      rsiOversold: 30, rsiOverbought: 70,
      initialCapital: 10000, positionPct: 100,
      feePct: 0.25, slippagePct: 0.5,
      stopLossPct: 0, takeProfitPct: 0,
    }, config || {});
    if (!Array.isArray(candles) || candles.length < 2) {
      throw new Error('need at least 2 candles');
    }
    const closes = candles.map(c => c[4]);
    const fastSMA = sma(closes, cfg.fast);
    const slowSMA = sma(closes, cfg.slow);
    const rsiArr = cfg.strategy === 'rsi' ? rsi(closes, cfg.rsiPeriod) : null;

    const feeRate = cfg.feePct / 100;
    const slipRate = cfg.slippagePct / 100;
    const posFrac = Math.min(100, Math.max(0, cfg.positionPct)) / 100;

    let cash = cfg.initialCapital;
    let qty = 0;              // base tokens held
    let entryPrice = 0;       // price paid (after slippage) on open
    let inPosition = false;
    const trades = [];
    const equityCurve = [];   // {t, equity, price}
    let totalFees = 0, totalSlippage = 0;
    let peak = cfg.initialCapital;

    function equityAt(i) { return cash + qty * closes[i]; }

    function openTrade(i, reason) {
      const price = closes[i];
      const execPrice = price * (1 + slipRate);       // buy pays slippage
      const spend = cash * posFrac;
      if (spend <= 0) return;
      const fee = spend * feeRate;
      const slipCost = spend * slipRate;
      const netSpend = spend - fee;
      const bought = netSpend / execPrice;
      cash -= spend;
      qty += bought;
      entryPrice = execPrice;
      totalFees += fee; totalSlippage += slipCost;
      inPosition = true;
      trades.push({ type: 'BUY', index: i, time: candles[i][0], price,
        execPrice, qty: bought, cost: spend, fee, slippage: slipCost, reason });
    }

    function closeTrade(i, reason) {
      const price = closes[i];
      const execPrice = price * (1 - slipRate);       // sell loses slippage
      const gross = qty * execPrice;
      const fee = gross * feeRate;
      const slipCost = qty * price * slipRate;
      const proceeds = gross - fee;
      const pnl = proceeds - trades[trades.length - 1].cost;
      cash += proceeds;
      totalFees += fee; totalSlippage += slipCost;
      trades.push({ type: 'SELL', index: i, time: candles[i][0], price,
        execPrice, qty, proceeds, fee, slippage: slipCost, pnl, reason });
      qty = 0; inPosition = false; entryPrice = 0;
    }

    const startIdx = cfg.strategy === 'sma'
      ? Math.max(cfg.slow, cfg.fast)
      : cfg.rsiPeriod + 1;

    for (let i = 0; i < candles.length; i++) {
      if (i >= startIdx) {
        let buySignal = false, sellSignal = false;
        if (cfg.strategy === 'sma') {
          const crossUp = fastSMA[i] > slowSMA[i] && fastSMA[i - 1] <= slowSMA[i - 1];
          const crossDown = fastSMA[i] < slowSMA[i] && fastSMA[i - 1] >= slowSMA[i - 1];
          buySignal = crossUp; sellSignal = crossDown;
        } else {
          buySignal = rsiArr[i] !== null && rsiArr[i - 1] !== null &&
            rsiArr[i - 1] >= cfg.rsiOversold && rsiArr[i] < cfg.rsiOversold;
          sellSignal = rsiArr[i] !== null && rsiArr[i - 1] !== null &&
            rsiArr[i - 1] <= cfg.rsiOverbought && rsiArr[i] > cfg.rsiOverbought;
        }
        if (inPosition) {
          let exitReason = null;
          if (sellSignal) exitReason = cfg.strategy === 'sma' ? 'SMA cross down' : 'RSI overbought';
          else if (cfg.stopLossPct > 0 && closes[i] <= entryPrice * (1 - cfg.stopLossPct / 100)) exitReason = 'stop-loss';
          else if (cfg.takeProfitPct > 0 && closes[i] >= entryPrice * (1 + cfg.takeProfitPct / 100)) exitReason = 'take-profit';
          if (exitReason) closeTrade(i, exitReason);
        } else if (buySignal) {
          openTrade(i, cfg.strategy === 'sma' ? 'SMA cross up' : 'RSI oversold');
        }
      }
      const eq = equityAt(i);
      if (eq > peak) peak = eq;
      equityCurve.push({ t: candles[i][0], equity: eq, price: closes[i] });
    }
    // Close any open position at the last candle so results are comparable.
    if (inPosition) closeTrade(candles.length - 1, 'end of data');

    const finalEquity = cash; // qty is 0 after final close
    const totalReturnPct = (finalEquity - cfg.initialCapital) / cfg.initialCapital * 100;
    const buyHoldReturnPct = (closes[closes.length - 1] - closes[0]) / closes[0] * 100;
    const mdd = maxDrawdown(equityCurve.map(p => p.equity));
    const sells = trades.filter(t => t.type === 'SELL');
    const wins = sells.filter(t => t.pnl > 0).length;
    const grossWin = sells.filter(t => t.pnl > 0).reduce((s, t) => s + t.pnl, 0);
    const grossLoss = sells.filter(t => t.pnl <= 0).reduce((s, t) => s + Math.abs(t.pnl), 0);
    const avgWin = wins ? grossWin / wins : 0;
    const avgLoss = (sells.length - wins) ? grossLoss / (sells.length - wins) : 0;

    return {
      config: cfg,
      candlesUsed: candles.length,
      firstCandle: candles[0][0],
      lastCandle: candles[candles.length - 1][0],
      initialCapital: cfg.initialCapital,
      finalEquity,
      totalReturnPct,
      buyHoldReturnPct,
      maxDrawdownPct: mdd.maxDrawdownPct,
      drawdownPeakIndex: mdd.peakIndex,
      drawdownTroughIndex: mdd.troughIndex,
      numTrades: sells.length,
      winRatePct: sells.length ? wins / sells.length * 100 : 0,
      profitFactor: grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? Infinity : 0),
      avgWin, avgLoss,
      totalFees, totalSlippage,
      totalCosts: totalFees + totalSlippage,
      trades, equityCurve,
    };
  }

  return { backtest, sma, rsi, maxDrawdown };
}));
