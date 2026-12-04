// Launch Radar — the scoring core for token-radar-01.
//
// One sealed snapshot goes in, one ranked board comes out. The board only ever
// ranks protocols that record no token: a protocol whose token already trades is
// never given an implied launch value, it is shown beside the board with the
// market cap the snapshot itself carries. Nothing here names a protocol by name;
// the same arithmetic scores every row, and the dashboard re-runs that arithmetic
// in the browser so a reader can check any row against board.json.
//
// The value idea, in plain words: a launch is worth a slice of the value the
// protocol already secures, stretched by how fast that value is growing, tempered
// by how long the protocol has run without a token, and widened a little when it
// runs on several chains at once. A protocol that has run for years with no token
// and keeps growing is the interesting case; a young, shrinking one is not.

/** One protocol exactly as the sealed snapshot carries it. */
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

/** The sealed snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The tuning knobs of the value model, printed on the dashboard. */
export interface ModelTuning {
  slice: number;
  growth_weight: number;
  growth_low: number;
  growth_high: number;
  season_floor: number;
  season_span: number;
  season_days: number;
  chain_bonus: number;
  chain_cap: number;
  unknown_age_days: number;
}

export const TUNING: ModelTuning = {
  slice: 0.18,
  growth_weight: 0.8,
  growth_low: -40,
  growth_high: 80,
  season_floor: 0.5,
  season_span: 0.5,
  season_days: 1460,
  chain_bonus: 0.03,
  chain_cap: 5,
  unknown_age_days: 365,
};

export const MODEL_VERSION = 'launch-radar-2';

/** Early rows the radar adds below the watchlist floor, largest TVL first. */
export const EARLY_ROWS = 160;

/** Live-token protocols shown beside the board, largest market cap first. */
export const LIVE_ROWS = 24;

/** One farm step, split so the page can lay cost and time out separately. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One ranked row of board.json. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    slice: number;
    growth_pct: number;
    growth_factor: number;
    season_factor: number;
    chain_factor: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The compact row the dashboard renders, farm plan included. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_factor: number;
  season_factor: number;
  chain_factor: number;
  farm_steps: string[];
}

/** A protocol whose token already trades: market fact, not a model claim. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs to render, from the snapshot alone. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelTuning;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why a snapshot cannot be scored. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, or `fallback` when the value is missing or not a number. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from `listedAt` to `asOf`, or null when either date is unusable. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const start = Date.parse(`${asOf}T00:00:00Z`);
  const first = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(first)) return null;
  return Math.max(0, Math.floor((start - first) / DAY_MS));
}

/** The four factors and the implied value one protocol earns under `tuning`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  tuning: ModelTuning,
): { implied: number; growthPct: number; growthFactor: number; seasonFactor: number; chainFactor: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(tuning.growth_high, Math.max(tuning.growth_low, rawGrowth));
  const growthFactor = 1 + (growthPct / 100) * tuning.growth_weight;
  const seasons = age ?? tuning.unknown_age_days;
  const seasonFactor =
    tuning.season_floor + (Math.min(Math.max(seasons, 0), tuning.season_days) / tuning.season_days) * tuning.season_span;
  const chainCount = Math.min(Math.max(protocol.chains.length, 1), tuning.chain_cap);
  const chainFactor = 1 + (chainCount - 1) * tuning.chain_bonus;
  const implied = Math.max(1, Math.round(protocol.tvl_usd * tuning.slice * growthFactor * seasonFactor * chainFactor));
  return { implied, growthPct, growthFactor, seasonFactor, chainFactor, age };
}

/** Names that end in a release marker are a versioned pool, not a fresh protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Names that mark a wrapped, staked or bridged product of a token that trades. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** Categories that are a product of an existing token, not a launch of their own. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A protocol records no token at all in the snapshot. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** A protocol the board may rank: pre-token, not an exchange, and not a versioned
 *  or wrapped product. Bridge and staking products below the watchlist floor are
 *  still ranked as early finds — they record no token, and the watchlist's
 *  category rule is a floor rule for the list, not a ban on the board. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name) && !WRAPPED_WORD.test(p.name);
}

/** The snapshot's protocols keyed by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** Rank the board: watchlist first as the floor, then the early radar below it. */
export function buildBoard(snapshot: Snapshot, tuning: ModelTuning = TUNING): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, tuning);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      slice: tuning.slice,
      growth_pct: s.growthPct,
      growth_factor: round4(s.growthFactor),
      season_factor: round4(s.seasonFactor),
      chain_factor: round4(s.chainFactor),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** One step as a single string: the action, then what it costs and how long it takes. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep a note of the wallet and the dates.`;
  return s;
}

/** The protocol's first chain, or a neutral phrase when it names none. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its home chain';
}

/** The stake for one farm position, scaled to the protocol's own TVL. */
function stakeFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 200;
  if (p.tvl_usd >= 1_000_000_000) return 120;
  if (p.tvl_usd >= 100_000_000) return 75;
  return 40;
}

/** How long to keep the position live, from the protocol's age. */
function stayDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 540) return 60;
  return 45;
}

/** The category's core move, written as an instruction a farmer can follow. */
function coreMove(p: SnapshotProtocol, stake: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('borrow')) return `Lend $${stake} of USDC into ${name} on ${chain} and leave the loan position untouched.`;
  if (c.includes('dex') || c.includes('swap') || c.includes('amm')) return `Add $${stake} of liquidity to the busiest ${name} pool on ${chain} and hold the LP tokens.`;
  if (c.includes('yield') || c.includes('farm')) return `Deposit $${stake} of USDC into ${name}'s top vault on ${chain} and let the yield accrue.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Fund a ${name} account on ${chain} with $${stake} of USDC and place one small hedged trade.`;
  if (c.includes('bridge')) return `Move $${stake} of USDC across ${name} onto ${chain} and put the bridged funds to work there.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${stake} through ${name} on ${chain} and keep the staking receipt safe.`;
  if (c.includes('stable')) return `Mint or hold $${stake} of the stable asset ${name} issues on ${chain}.`;
  if (c.includes('rwa') || c.includes('real world')) return `Buy $${stake} of the tokenised asset ${name} offers on ${chain} and hold it.`;
  if (c.includes('prediction')) return `Back one outcome with $${stake} on ${name} and let the market settle.`;
  if (c.includes('insurance')) return `Take $${stake} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return `Place $${stake} into a ${name} vault on ${chain} and keep the vault shares.`;
  return `Put $${stake} of USDC to work in ${name} on ${chain} and keep the position live.`;
}

/**
 * A protocol's five-step farm plan. Every step is derived from the protocol's own
 * record — category, chains, TVL and age — never from a list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const stake = stakeFor(p);
  const stay = stayDaysFor(age);
  const move = coreMove(p, stake, chain);
  return [
    {
      text: `Open a wallet just for this farm, fund it with $${stake} plus a little gas, and keep its seed phrase offline.`,
      cost: 'about $5 of gas to set up the wallet',
      time: '10 minutes',
    },
    {
      text: move,
      cost: `$${stake} of capital and roughly $${stake >= 120 ? 6 : 3} of gas`,
      time: '20 minutes to open the position',
    },
    {
      text: `Come back once a week and do one real thing inside ${p.name} — a deposit, a swap, a vote or a claim — so the wallet reads as an active user.`,
      cost: 'about $2 of gas each week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for ${stay} days or more: a farm that spans several snapshots is harder to mistake for a one-day visit.`,
      cost: `the $${stake} stays locked in the position`,
      time: `${stay} days`,
    },
    {
      text: `When you finish, unwind slowly, check the protocol's own rewards page first, and never pay anyone to claim for you.`,
      cost: 'no fee to check; never pay a claim service',
      time: '15 minutes to unwind',
    },
  ];
}

/** The board in one line of figures, for the dashboard's hero strip. */
export function boardSummary(board: BoardRow[], snapshot: Snapshot): { rows: number; watchlist: number; early: number; top_value: number; median_value: number } {
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const values = board.map((r) => r.implied_value_usd).sort((a, b) => a - b);
  const median = values.length > 0 ? values[Math.floor(values.length / 2)]! : 0;
  return { rows: board.length, watchlist: snapshot.watchlist.length, early, top_value: board[0]?.implied_value_usd ?? 0, median_value: median };
}

/** The live-token protocols, largest market cap first, for the side-by-side view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && !PRODUCT_CATEGORIES.has(p.category ?? ''))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    growth_factor: row.model.growth_factor,
    season_factor: row.model.season_factor,
    chain_factor: row.model.chain_factor,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, built from the snapshot alone. */
export function buildRadar(snapshot: Snapshot, tuning: ModelTuning = TUNING): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, tuning);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: tuning,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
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
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null when it passes every check. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** The dashboard's whole dataset as one script: window.LAUNCH_RADAR, no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.LAUNCH_RADAR=${JSON.stringify(radar)};\n`;
}
