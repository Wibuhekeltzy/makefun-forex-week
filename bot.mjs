// Quiet Meridian FX — live tick for predicted-forex-week-01 (Node 22+, stdlib only).
//
// Ranked by annualized MPPM(gamma=10) over five forex trading days, so
// variance is the enemy: 88% of equity stays in cash and gross exposure
// is capped at 12% across four Kraken majors — EUR-USD 3.5%, GBP-USD
// 3%, AUD-USD 2.5%, USD-CAD 3%. The first three are long foreign
// currency against the dollar; long USD-CAD is long dollars, so the
// book is partly hedged rather than one outright dollar bet. Margin is
// only 5% on majors, but notional stays near 0.12x equity, far from
// any liquidation.
//
// Each tick moves at most one $300 tranche per pair toward target,
// which clears the >=10 window-fills gate over the first few ticks
// without one large swing. A pair drifting 25% over target is trimmed
// back; a pair down 1.2% from average cost (a large move for a major)
// is closed and benched for the rest of that UTC day. Pairs the venue
// lists as not tradable (weekend, New Year's Day, the 4:55-5:15pm New
// York rollover pause) are skipped, as is any pair with a resting
// open order, so ticks never stack duplicates. Every race order is
// tagged mf1.<commit8>.<n> from a counter persisted before sending.
//
// Env: CT_API_KEY, RACE_COMMIT8, optional BOT_STATE, CT_API_URL.
// Prices: Kraken public tickers (predicted.gg serves no quotes).
import { readFileSync, writeFileSync } from "node:fs";

const TARGETS = [
  { symbol: "EUR-USD.KRAKEN", pair: "EURUSD", frac: 0.035 },
  { symbol: "GBP-USD.KRAKEN", pair: "GBPUSD", frac: 0.03 },
  { symbol: "AUD-USD.KRAKEN", pair: "AUDUSD", frac: 0.025 },
  { symbol: "USD-CAD.KRAKEN", pair: "USDCAD", frac: 0.03 },
];
const TRANCHE_USD = 300;
const TRIM_OVER = 1.25;
const STOP_FRAC = -0.012;
const MIN_ORDER_USD = 25;

const apiKey = process.env.CT_API_KEY?.trim();
const commit8 = process.env.RACE_COMMIT8?.trim().toLowerCase();
if (!apiKey) throw new Error("CT_API_KEY is required");
if (!/^[0-9a-f]{8}$/.test(commit8 ?? "")) {
  throw new Error("RACE_COMMIT8 must be the first 8 hex chars of the submitted commit");
}
const base = (process.env.CT_API_URL || "https://api.predicted.gg").replace(/\/+$/, "");
const statePath = process.env.BOT_STATE || new URL("./bot-state.json", import.meta.url).pathname;

let state = { seq: 0, benched: {} };
try {
  state = { ...state, ...JSON.parse(readFileSync(statePath, "utf8")) };
} catch { /* first tick: start fresh */ }
const saveState = () => writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n");

// USD value of one unit of base currency: the price when quoted in USD
// (EUR-USD), one dollar when USD is the base (USD-CAD).
function unitValueUsd(symbol, price) {
  const [baseCcy, quoteCcy] = symbol.split(".")[0].split("-");
  if (quoteCcy === "USD") return price;
  if (baseCcy === "USD") return 1;
  throw new Error(`${symbol} has no USD side`);
}

async function api(path, init = {}) {
  const res = await fetch(base + path, {
    ...init,
    signal: AbortSignal.timeout(20_000),
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

async function place(order) {
  state.seq += 1;
  const clientOrderId = `mf1.${commit8}.${state.seq}`;
  saveState(); // persist before sending so a crash never reuses an id
  const { status, body } = await api("/v1/orders", {
    method: "POST",
    body: JSON.stringify({
      client_order_id: clientOrderId,
      asset_class: "fx",
      type: "market",
      time_in_force: "gtc",
      ...order,
    }),
  });
  const filled = body?.order?.status ?? body?.receipt?.status ?? `http${status}`;
  console.log(`${order.side} ${order.symbol} ${order.notional ? "$" + order.notional : order.qty} id=${clientOrderId} status=${filled}`);
  if (status >= 400) console.log("  refused:", JSON.stringify(body).slice(0, 240));
  return status < 400;
}

const account = (await api("/v1/account")).body;
const equity = Number(account?.equity ?? account?.balance ?? 0);
if (!(equity > 0)) throw new Error(`equity unavailable: ${JSON.stringify(account).slice(0, 200)}`);
const positions = new Map(
  ((await api("/v1/positions")).body?.items ?? []).map((p) => [p.symbol, p]),
);
const openBody = (await api("/v1/orders?status=open&limit=100")).body;
const resting = new Set((openBody?.items ?? openBody?.orders ?? []).map((o) => o.symbol));

// Venue list decides what trades now; a pair can leave the list or be
// shut for the weekend / rollover. If the list cannot be read, fall
// through and let order refusals speak for themselves.
let tradable = null;
try {
  const inst = (await api("/v1/instruments?asset_class=fx&limit=50")).body;
  if (Array.isArray(inst?.items)) {
    tradable = new Map(inst.items.map((i) => [i.symbol, i.tradable !== false]));
  }
} catch { /* proceed without the list */ }

// Kraken public mids for all four pairs in one call. assetVersion=1
// answers under plain names (EUR/USD) instead of ZEURZUSD.
const mids = {};
try {
  const query = TARGETS.map((t) => t.pair).join(",");
  const r = await fetch(`https://api.kraken.com/0/public/Ticker?assetVersion=1&pair=${query}`, {
    signal: AbortSignal.timeout(15_000),
    headers: { accept: "application/json", "user-agent": "quiet-meridian-fx/1.0" },
  });
  const doc = await r.json().catch(() => null);
  for (const { symbol, pair } of TARGETS) {
    const t = doc?.result?.[pair.slice(0, 3) + "/" + pair.slice(3)];
    const ask = Number(t?.a?.[0]);
    const bid = Number(t?.b?.[0]);
    if (ask > 0 && bid > 0) mids[symbol] = (ask + bid) / 2;
  }
} catch { /* symbols without a price are skipped below */ }

const today = new Date().toISOString().slice(0, 10);
let gross = 0;

// Belt and braces on market hours: even if the venue list still says
// tradable, never send into the 4:55-5:15pm New York rollover pause
// or the Thursday 5pm to Sunday 5pm New York close (which covers
// New Year's Day this race). Refused orders do not count as fills,
// but they burn sequence numbers for nothing.
function nyMarketShut(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", weekday: "short",
    hour: "numeric", minute: "numeric", hour12: false,
  }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  const day = get("weekday");
  const mins = Number(get("hour")) * 60 + Number(get("minute"));
  const nyDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", month: "2-digit", day: "2-digit",
  }).format(now);
  if (nyDate === "01-01") return "New Year's Day close";
  if (day === "Thu" && mins >= 17 * 60 && nyDate === "12-31") return "New Year close";
  if (mins >= 16 * 60 + 55 && mins < 17 * 60 + 15) return "rollover pause";
  if (day === "Sat") return "weekend close";
  if (day === "Fri" && mins >= 17 * 60) return "weekend close";
  if (day === "Sun" && mins < 17 * 60) return "weekend close";
  return null;
}
const shut = nyMarketShut();
if (shut) console.log(`New York market shut (${shut}); no orders this tick`);

for (const { symbol, frac } of TARGETS) {
  const price = Number(mids[symbol]);
  if (!(price > 0)) { console.log(`${symbol} no price, skipped`); continue; }
  const unit = unitValueUsd(symbol, price);
  const pos = positions.get(symbol);
  const qty = Number(pos?.qty ?? 0);
  const value = qty * unit;
  gross += Math.abs(value);
  const target = equity * frac;
  if (shut) { console.log(`${symbol} market shut, skipped`); continue; }
  if (tradable && tradable.get(symbol) === false) {
    console.log(`${symbol} not tradable now (market shut), skipped`);
    continue;
  }
  if (resting.has(symbol)) { console.log(`${symbol} resting order, skipped`); continue; }

  const avgCost = Number(pos?.avg_cost ?? pos?.average_cost ?? pos?.entry_price ?? 0);
  if (qty > 0 && avgCost > 0 && price / avgCost - 1 <= STOP_FRAC) {
    console.log(`${symbol} stop ${(100 * (price / avgCost - 1)).toFixed(2)}% from cost, closing + benching today`);
    if (await place({ symbol, side: "sell", qty: String(pos.qty) })) state.benched[symbol] = today;
    saveState();
    continue;
  }
  if (state.benched[symbol] === today) { console.log(`${symbol} benched today`); continue; }

  if (value > target * TRIM_OVER && value - target >= MIN_ORDER_USD) {
    const trimQty = ((value - target) / unit).toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
    await place({ symbol, side: "sell", qty: trimQty });
  } else if (target - value >= MIN_ORDER_USD) {
    const notional = Math.min(TRANCHE_USD, target - value, equity * 0.2);
    await place({ symbol, side: "buy", notional: notional.toFixed(2) });
  } else {
    console.log(`${symbol} at target $${value.toFixed(2)}/$${target.toFixed(2)}`);
  }
}
saveState();
console.log(`equity=$${equity.toFixed(2)} gross_before=$${gross.toFixed(2)} seq=${state.seq} tick done`);
