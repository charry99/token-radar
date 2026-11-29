// Token Radar model: one sealed snapshot in, one ranked board out.
//
// The board ranks every protocol that still records no token and is not a wrapped, staked or
// bridged product of a token that already trades (the house watchlist rule, applied to the whole
// snapshot, not just the $50M floor). The snapshot's 40-protocol watchlist is covered in full;
// the rest of the board is the early radar below that floor.
//
// Implied value is derived only from the snapshot's own figures, never from a list of names:
//
//   multiple   the market-cap-to-TVL ratio the snapshot's own live-token protocols trade at:
//              the median ratio of the protocol's category when at least 5 live peers exist,
//              blended toward the global median by sample size, clamped to [0.02, 1.5]
//   growth     1 + clamp(change_7d, -50, 100) x 0.006        (0.70 .. 1.60)
//   maturity   0.7 + 0.5 x min(age_days, 1460) / 1460        (0.70 .. 1.20)
//   breadth    1 + 0.02 x min(chains - 1, 10)                (1.00 .. 1.20)
//   implied    max(1, round(tvl_usd x multiple x growth x maturity x breadth))
//
// Every constant is stated on the dashboard. The same function scores every row.

/** One protocol record, exactly the ten fields the sealed snapshot carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, stated on the dashboard next to the formula. */
export const MODEL = {
  version: 'radar-2',
  growth_floor: -50,
  growth_cap: 100,
  growth_weight: 0.006,
  maturity_floor: 0.7,
  maturity_range: 0.5,
  maturity_days: 1460,
  unknown_age_days: 365,
  breadth_per_chain: 0.02,
  breadth_max_chains: 10,
  multiple_min: 0.02,
  multiple_max: 1.5,
  category_min_peers: 5,
  blend_prior_weight: 5,
} as const;

/** One row of board.json. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  implied_value_usd: number;
  model: {
    multiple: number;
    multiple_peers: number;
    multiple_source: 'category' | 'global';
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
  };
  farm_steps: string[];
}

/** A live-token protocol, shown with the market's own value for calibration. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

/** One category's calibration line: how many live peers set its multiple. */
export interface CategoryCalibration {
  category: string;
  peers: number;
  median_ratio: number | null;
  multiple_used: number;
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: typeof MODEL;
  counts: {
    protocols: number;
    watchlist: number;
    ranked: number;
    early: number;
    live: number;
    calibration_peers: number;
  };
  global_median_ratio: number;
  categories: CategoryCalibration[];
  rows: BoardRow[];
  live: LiveRow[];
}

/** Thrown when the snapshot is not the shape this model scores. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** Whole days from `listedAt` to `asOf`; null when either date is missing or unreadable. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list, sorted copy in, middle value out. */
export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Whether the record shows no token at all: no market cap, no CoinGecko id, no symbol. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** Categories that are a wrapped, staked or bridged product, or a centralised exchange. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
/** A name that carries a whole word wrapped, staked or staking is a product, not a launch. */
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;
/** A name that begins with an exchange's name is that exchange's product. */
const EXCHANGE_NAME = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/**
 * Whether the board may rank a protocol: it records no token and is not a wrapped, staked or
 * bridged product of one that trades. This is the house watchlist rule without the TVL floor.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (PRODUCT_WORD.test(p.name)) return false;
  if (EXCHANGE_NAME.test(p.name)) return false;
  return true;
}

/** The calibration set: live-token protocols whose market cap and TVL the snapshot records. */
export function calibrationPeers(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
}

/** The global median market-cap-to-TVL ratio across the calibration set. */
export function globalMedianRatio(snapshot: Snapshot): number {
  const peers = calibrationPeers(snapshot);
  if (peers.length === 0) return 0.17;
  return median(peers.map((p) => p.mcap_usd! / p.tvl_usd));
}

/**
 * The multiple one protocol gets: its category's median ratio when the category has enough live
 * peers, blended toward the global median so a thin category cannot swing the board, then clamped.
 */
export function multipleFor(
  p: SnapshotProtocol,
  byCategory: Map<string, number[]>,
  globalMedian: number,
): { multiple: number; peers: number; source: 'category' | 'global' } {
  const ratios = p.category === null ? undefined : byCategory.get(p.category);
  if (ratios === undefined || ratios.length < MODEL.category_min_peers) {
    return { multiple: round4(clamp(globalMedian, MODEL.multiple_min, MODEL.multiple_max)), peers: ratios?.length ?? 0, source: 'global' };
  }
  const catMedian = median(ratios);
  const blended = (ratios.length * catMedian + MODEL.blend_prior_weight * globalMedian) / (ratios.length + MODEL.blend_prior_weight);
  return { multiple: round4(clamp(blended, MODEL.multiple_min, MODEL.multiple_max)), peers: ratios.length, source: 'category' };
}

/** Live ratios grouped by category, for the calibration table and the multiples. */
export function ratiosByCategory(snapshot: Snapshot): Map<string, number[]> {
  const map = new Map<string, number[]>();
  for (const p of calibrationPeers(snapshot)) {
    if (p.category === null) continue;
    const list = map.get(p.category) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    map.set(p.category, list);
  }
  return map;
}

/** The multipliers and implied value one protocol gets. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  multiple: number,
): { implied: number; growthMult: number; maturityMult: number; breadthMult: number; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const growth = p.change_7d === null ? 0 : clamp(p.change_7d, MODEL.growth_floor, MODEL.growth_cap);
  const growthMult = 1 + growth * MODEL.growth_weight;
  const ageForModel = age ?? MODEL.unknown_age_days;
  const maturityMult = MODEL.maturity_floor + (Math.min(ageForModel, MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;
  const breadthMult = 1 + MODEL.breadth_per_chain * Math.min(Math.max(p.chains.length - 1, 0), MODEL.breadth_max_chains);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growthMult * maturityMult * breadthMult));
  return { implied, growthMult, maturityMult, breadthMult, age };
}

/** How much capital one farm position needs, from the protocol's own TVL tier. */
function capitalFor(tvl: number): number {
  if (tvl >= 1_000_000_000) return 250;
  if (tvl >= 250_000_000) return 150;
  if (tvl >= 50_000_000) return 100;
  if (tvl >= 10_000_000) return 60;
  return 40;
}

/** A rough gas note for the chain a position starts on, in words a farmer can budget with. */
function gasNote(chain: string): string {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 'about $6 to $15 of gas on Ethereum mainnet';
  if (c === 'solana') return 'under $0.05 of gas on Solana';
  if (c === 'tron') return 'about $1 of energy on Tron';
  if (c === 'bitcoin') return 'about $2 of network fees';
  return `under $0.50 of gas on ${chain}`;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

/** The category's core action, written as an instruction a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('risk curator') || c.includes('allocator') || c.includes('curator')) return `Deposit $${capital} of USDC into a ${name} vault on ${chain} and keep the vault shares in the same wallet.`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it and repay it the same week.`;
  if (c.includes('dex') || c.includes('liquidity')) return `Add $${capital} of liquidity to ${name}'s deepest pool on ${chain} and make one swap through it.`;
  if (c.includes('leveraged farm') || c.includes('yield') || c === 'farm') return `Deposit $${capital} into ${name}'s main yield position on ${chain} and leave the position compounding.`;
  if (c.includes('basis')) return `Deposit $${capital} of USDC into ${name}'s basis position on ${chain} and keep it open through one funding cycle.`;
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name}, open one small position, and close it after a day.`;
  if (c.includes('prediction')) return `Fund the wallet with $${capital} and place one position in a live market on ${name}.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield asset on ${chain} and hold it in the farming wallet.`;
  if (c.includes('stable') || c.includes('synthetic') || c.includes('reserve')) return `Mint or buy $${capital} of ${name}'s asset on ${chain} and hold it, or put it in the protocol's own savings pool.`;
  if (c.includes('launchpad')) return `Deposit $${capital} into ${name}'s launch pool on ${chain} and join one launch while it is open.`;
  if (c.includes('nft') || c.includes('marketplace')) return `List or buy one low-priced item on ${name} on ${chain} with a $${capital} budget and keep the receipt.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover through ${name} on ${chain} and keep the policy active.`;
  if (c.includes('index')) return `Buy $${capital} of ${name}'s index token on ${chain} and hold it in the farming wallet.`;
  if (c.includes('payment') || c.includes('card')) return `Open a ${name} account, fund it with $${capital}, and make one payment or card transaction.`;
  if (c.includes('privacy')) return `Shield $${capital} through ${name} on ${chain} and unshield a small part a week later.`;
  if (c.includes('ai')) return `Deposit $${capital} into ${name}'s agent vault on ${chain} and run one task through it.`;
  if (c.includes('chain')) return `Bridge $${capital} to ${name} and make one swap or stake on the chain itself.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open in the farming wallet.`;
}

/** The weekly qualifying action, matched to the category. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('dex') || c.includes('liquidity')) return 'one swap or a small liquidity top-up';
  if (c.includes('lend') || c.includes('cdp')) return 'one supply, borrow or repay';
  if (c.includes('derivative') || c.includes('options')) return 'one small trade opened and closed';
  if (c.includes('prediction')) return 'one new market position';
  if (c.includes('nft') || c.includes('marketplace')) return 'one listing or purchase';
  return 'one deposit or a rewards claim check';
}

/** The main risk to name for the category, in plain words. */
function riskFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'liquidation if the collateral price falls, so keep the borrow small';
  if (c.includes('dex') || c.includes('liquidity')) return 'impermanent loss if the pair drifts apart';
  if (c.includes('leveraged') || c.includes('basis')) return 'funding-rate and liquidation risk on the leveraged leg';
  if (c.includes('derivative') || c.includes('options')) return 'margin liquidation on a fast move';
  if (c.includes('stable') || c.includes('synthetic')) return 'a depeg of the asset you hold';
  if (c.includes('rwa')) return 'issuer and redemption risk behind the asset';
  if (c.includes('prediction')) return 'losing the stake if the market resolves against you';
  return 'smart-contract risk, so size the position as money you can afford to lose';
}

/**
 * A protocol's farm plan: six steps, each an action with its cost and time, derived from the
 * protocol's own record (category, chains, TVL, age). No step names a protocol the record does not.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const steps = [
    `Start from a fresh wallet that holds only the funds you plan to farm, and write its seed phrase on paper, never in a screenshot. Cost: ${gasNote(chain)} for the first transaction. Time: 5 minutes.`,
    `${actionFor(p, capital, chain)} Cost: $${capital} of capital plus ${gasNote(chain)}. Time: 15 minutes to set up.`,
    `Repeat one qualifying action every week (${weeklyFor(p)}) so the wallet shows activity in more than one snapshot. Cost: ${gasNote(chain)} each week. Time: 10 minutes a week.`,
    `Hold the position for at least ${hold} days, and note the main risk while you hold: ${riskFor(p)}. Cost: the $${capital} stays in the position. Time: ${hold} days.`,
    `Check ${p.name}'s own points or rewards page once a week, and only ever claim from the link the protocol itself publishes; a claim never asks you to pay first. Cost: nothing to check. Time: 5 minutes a week.`,
    `Keep a farm log with the wallet address, the date and amount of every transaction, and the exit you plan, so the position can be repeated or unwound cleanly. Cost: nothing but the log. Time: 5 minutes.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
}

/** The ranked board: every rankable pre-token protocol, strongest first, ranks 1..n. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const globalMedian = globalMedianRatio(snapshot);
  const byCategory = ratiosByCategory(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const scored = snapshot.protocols.filter(isRankable).map((p) => {
    const m = multipleFor(p, byCategory, globalMedian);
    const v = impliedValue(p, snapshot.as_of, m.multiple);
    return { p, m, v };
  });
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.v.age,
    on_watchlist: watchlist.has(s.p.slug),
    implied_value_usd: s.v.implied,
    model: {
      multiple: s.m.multiple,
      multiple_peers: s.m.peers,
      multiple_source: s.m.source,
      growth_multiplier: round4(s.v.growthMult),
      maturity_multiplier: round4(s.v.maturityMult),
      breadth_multiplier: round4(s.v.breadthMult),
    },
    farm_steps: farmSteps(s.p, s.v.age),
  }));
}

/** The live-token protocols by market cap, for the calibration view. */
export function liveRows(snapshot: Snapshot, limit = 24): LiveRow[] {
  return calibrationPeers(snapshot)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || (a.slug < b.slug ? -1 : 1))
    .slice(0, limit)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      ratio: round4(p.mcap_usd! / p.tvl_usd),
    }));
}

/** The calibration table: every category with live peers, its median, and the multiple it sets. */
export function categoryCalibrations(snapshot: Snapshot): CategoryCalibration[] {
  const globalMedian = globalMedianRatio(snapshot);
  const byCategory = ratiosByCategory(snapshot);
  const out: CategoryCalibration[] = [];
  for (const [category, ratios] of byCategory) {
    const probe: SnapshotProtocol = {
      slug: '', name: '', category, chains: [], tvl_usd: 1, change_7d: null,
      mcap_usd: null, listed_at: null, gecko_id: null, symbol: null,
    };
    out.push({
      category,
      peers: ratios.length,
      median_ratio: round4(median(ratios)),
      multiple_used: multipleFor(probe, byCategory, globalMedian).multiple,
    });
  }
  out.sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));
  return out;
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: MODEL,
    counts: {
      protocols: snapshot.protocols.length,
      watchlist: snapshot.watchlist.length,
      ranked: board.length,
      early: board.filter((r) => !r.on_watchlist).length,
      live: snapshot.protocols.length - snapshot.protocols.filter(recordsNoToken).length,
      calibration_peers: calibrationPeers(snapshot).length,
    },
    global_median_ratio: round4(globalMedianRatio(snapshot)),
    categories: categoryCalibrations(snapshot),
    rows: board,
    live: liveRows(snapshot),
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null: size, coverage, ranks, order, values, steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'the board repeats a slug';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `the board names ${r.slug}, which the snapshot does not list`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
  }
  return null;
}

/** The dashboard's whole dataset as one script: no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
