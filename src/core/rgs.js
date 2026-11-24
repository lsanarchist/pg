/**
 * Lokálny "RGS": načíta výstup math-sdk (public/math/maze_race.json), vyberá kolá podľa váh
 * optimalizovanej lookup tabuľky a každé kolo pred zobrazením overí vlastným prepočtom.
 */
import { ALGORITHMS, MODES, classify, playRound } from './maze.js';

export const TIER_ORDER = ['perfect', 'domination', 'clear', 'photo', 'tie', 'lose'];
export const TIER_LABEL = {
  perfect: 'Perfektný beh',
  domination: 'Dominancia',
  clear: 'Jasná výhra',
  photo: 'Fotofiniš',
  tie: 'Mŕtvy dostih',
  lose: 'Prehra',
};
export const TIER_HINT = {
  perfect: 'vyhrá bez jedinej zbytočnej expanzie',
  domination: 'vyhrá s ≥ 2× menej expanziami',
  clear: 'vyhrá s ≥ 1,4× menej expanziami',
  photo: 'vyhrá tesne',
  tie: 'delí sa o prvé miesto – vklad späť',
  lose: 'iný algoritmus je v cieli skôr',
};

/** Nestranné náhodné celé číslo v [0, bound) z kryptografického generátora (bound: BigInt < 2^64). */
function cryptoBigBelow(bound) {
  const two64 = 1n << 64n;
  const limit = two64 - (two64 % bound);
  const buf = new Uint32Array(2);
  for (;;) {
    crypto.getRandomValues(buf);
    const r = (BigInt(buf[0]) << 32n) | BigInt(buf[1]);
    if (r < limit) return r % bound;
  }
}

export class MathModel {
  static async load(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Nepodarilo sa načítať matematický model (${res.status})`);
    return new MathModel(await res.json());
  }

  constructor(data) {
    this.data = data;
    this.rounds = data.rounds;
    this.codeToTier = Object.fromEntries(Object.entries(data.tierCodes).map(([t, c]) => [c, t]));
    this.modes = {};
    for (const mode of MODES) {
      const spec = data.modes[mode];
      if (spec.tiers.length !== this.rounds) throw new Error(`Poškodené dáta režimu ${mode}`);
      const weightByCode = {};
      for (const [tier, w] of Object.entries(spec.weightByTier)) weightByCode[data.tierCodes[tier]] = BigInt(w);
      // Kumulatívne váhy pre výber kola (BigInt – súčet presahuje 2^53).
      const cumulative = new BigUint64Array(this.rounds);
      let total = 0n;
      let returned = 0n;
      for (let i = 0; i < this.rounds; i++) {
        const tier = this.codeToTier[spec.tiers[i]];
        const w = weightByCode[spec.tiers[i]];
        total += w;
        returned += w * BigInt(Math.round((spec.paytable[tier] ?? 0) * 100));
        cumulative[i] = total;
      }
      this.modes[mode] = { ...spec, cumulative, total, returned };
    }
  }

  /** RTP prepočítané v prehliadači priamo z lookup tabuľky (presne, BigInt). */
  rtp(mode) {
    const m = this.modes[mode];
    const scaled = (m.returned * 10n ** 8n) / (m.total * 100n);
    return Number(scaled) / 1e8;
  }

  payout(mode, tier) {
    return this.modes[mode].paytable[tier] ?? 0;
  }

  probability(mode, tier) {
    return this.modes[mode].stats.tierProbability[tier] ?? 0;
  }

  /** Vyber číslo knihy s pravdepodobnosťou váha / súčet váh (ako RGS pri /play). */
  pick(mode) {
    const m = this.modes[mode];
    const r = cryptoBigBelow(m.total);
    let lo = 0;
    let hi = this.rounds - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (m.cumulative[mid] > r) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }

  /** Prehrá kolo vlastným enginom a porovná ho s knihou math-sdk. */
  replay(id, mode) {
    const round = playRound(id);
    const pick = MODES.indexOf(mode);
    const expected = this.data.expansions.slice(id * 3, id * 3 + 3);
    const actual = round.results.map((r) => r.expansions);
    const { tier, margin } = classify(round.results, pick);
    const bookTier = this.codeToTier[this.modes[mode].tiers[id]];
    const verified = expected.every((e, i) => e === actual[i]) && tier === bookTier;
    if (!verified) throw new Error(`Kolo #${id} sa nezhoduje s knihou math-sdk`);
    return { ...round, mode, pick, algorithm: ALGORITHMS[pick], tier, margin, payout: this.payout(mode, tier) };
  }
}
