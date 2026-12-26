// Solana 1H paper bot. Three layers in one target-weight book, rebalanced hourly:
// a small always-on core basket, a dip sleeve that buys symbols closing well below
// their 21-bar EMA and sells on recovery, and a rally sleeve that adds basket
// exposure while the basket's 18-bar return is positive. Deterministic: no clock,
// no environment, no randomness. Paper money only; the harness does the fills.
import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, OrderInput } from './vendor/makefun-bars.ts';

const WARM = 6; // bars of history before the first order
const EMA_N = 21;
const DIP = 0.025; // enter at 2.5% below the EMA
const EXIT_ABOVE = 0.0075; // leave at 0.75% above the EMA
const STOP = 0.05; // leave 5% below the entry close, then cool down
const COOLDOWN = 10;
const MAX_HOLD = 48; // bars; the final window is 72, so nothing rides forever
const CORE = 0.08; // always-on basket weight, split evenly
const DIP_TOTAL = 0.85; // most the dip sleeve may hold across its names
const CAP = 0.20; // most one symbol may hold in total
const TOTAL = 0.95;
const MOM = 18;
const RALLY_ON = 0.008;
const RALLY_OFF = 0.0;
const RALLY_W = 0.45;
const DEAD = 0.008; // ignore target gaps under 0.8% of equity; fees are real
const MIN_ORDER = 25_000_000n; // 25 USDC in raw units
const SLIP_BPS = 800;

interface Sym {
  hist: number[];
  ema: number;
  dip: boolean;
  entry: number;
  peak: number;
  age: number;
  cool: number;
}

const book = new Map<string, Sym>();
let rally = false;

function mom(s: Sym, m: number): number {
  const h = s.hist;
  return h.length > m ? h[h.length - 1] / h[h.length - 1 - m] - 1 : 0;
}

await runBars({
  onBatch(state: BarsState): OrderInput[] {
    if (state.warmingUp) {
      for (const [symbol, bar] of state.latest) update(symbol, Number(BigInt(bar.c)));
      return [];
    }
    const seq = state.seq - state.warmupBars;
    // Only symbols that have printed a bar can be sized or traded; a symbol with
    // no bar yet stays out of every average and target until it appears.
    const symbols = [...state.symbols.keys()].filter((symbol) => state.latest.has(symbol));
    for (const symbol of symbols) {
      const bar = state.latest.get(symbol)!;
      update(symbol, Number(BigInt(bar.c)));
    }
    if (symbols.length === 0) return [];
    const basketMom = avg(symbols.map((s) => mom(book.get(s)!, MOM)));
    const basket24 = avg(symbols.map((s) => mom(book.get(s)!, 24)));
    if (rally) {
      if (basketMom < RALLY_OFF) rally = false;
    } else if (basketMom > RALLY_ON) rally = true;

    const dipNames: string[] = [];
    for (const symbol of symbols) {
      const s = book.get(symbol)!;
      const c = s.hist[s.hist.length - 1];
      if (s.cool > 0) s.cool -= 1;
      if (s.dip) {
        s.age += 1;
        if (c > s.peak) s.peak = c;
        const trailed = c > s.entry * 1.025 && c < s.peak * (1 - 0.012);
        if (c > s.ema * (1 + EXIT_ABOVE) || s.age >= MAX_HOLD || c < s.entry * (1 - STOP) || trailed) {
          if (c < s.entry * (1 - STOP)) s.cool = COOLDOWN;
          s.dip = false;
        }
      }
      if (!s.dip && s.cool === 0 && seq >= WARM) {
        // Skip a name crashing on its own unless the dip is much deeper than usual.
        const lagging = mom(s, 24) - basket24 < -0.08;
        if (c < s.ema * (1 - DIP) && (!lagging || c < s.ema * (1 - DIP - 0.02))) {
          s.dip = true;
          s.entry = c;
          s.peak = c;
          s.age = 0;
        }
      }
      if (s.dip) dipNames.push(symbol);
    }

    const target = new Map<string, number>();
    for (const symbol of symbols) target.set(symbol, seq >= WARM ? CORE / symbols.length : 0);
    if (dipNames.length > 0) {
      const each = Math.min(DIP_TOTAL, CAP * dipNames.length) / dipNames.length;
      for (const symbol of dipNames) target.set(symbol, target.get(symbol)! + each);
    }
    if (rally) {
      for (const symbol of symbols) target.set(symbol, target.get(symbol)! + RALLY_W / symbols.length);
    }
    let total = 0;
    for (const symbol of symbols) {
      target.set(symbol, Math.min(target.get(symbol)!, CAP));
      total += target.get(symbol)!;
    }
    if (total > TOTAL) {
      for (const symbol of symbols) target.set(symbol, (target.get(symbol)! * TOTAL) / total);
    }

    const equity = Number(state.equity);
    const orders: OrderInput[] = [];
    // Sells first so a name leaving the book is not crowded out by buys.
    for (const symbol of symbols) {
      const pos = state.positions.get(symbol);
      if (!pos || pos.qty === 0n) continue;
      const cur = Number(state.value(symbol, pos.qty));
      const gap = cur - target.get(symbol)! * equity;
      if (gap > Math.max(25_000_000, DEAD * equity)) {
        const sellQty = (pos.qty * BigInt(Math.floor(gap))) / BigInt(Math.floor(cur));
        if (sellQty > 0n) orders.push({ side: 'sell', symbol, qty: sellQty, max_slippage_bps: SLIP_BPS });
      }
    }
    let cashLeft = state.cash;
    for (const symbol of symbols) {
      const pos = state.positions.get(symbol);
      const cur = pos ? Number(state.value(symbol, pos.qty)) : 0;
      const gap = target.get(symbol)! * equity - cur;
      if (gap > Math.max(25_000_000, DEAD * equity)) {
        let spend = BigInt(Math.floor(gap));
        if (spend > cashLeft) spend = cashLeft;
        if (spend >= MIN_ORDER) {
          orders.push({ side: 'buy', symbol, notional_quote_units: spend, max_slippage_bps: SLIP_BPS });
          cashLeft -= spend;
        }
      }
    }
    return orders.slice(0, state.hello.caps.max_orders_per_bar);
  },
});

function update(symbol: string, close: number): void {
  let s = book.get(symbol);
  if (!s) {
    s = { hist: [], ema: close, dip: false, entry: 0, peak: 0, age: 0, cool: 0 };
    book.set(symbol, s);
  }
  s.hist.push(close);
  if (s.hist.length > 64) s.hist.shift();
  const a = 2 / (EMA_N + 1);
  s.ema = s.hist.length === 1 ? close : a * close + (1 - a) * s.ema;
}

function avg(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}
