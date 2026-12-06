/** Peňaženka s virtuálnymi mincami v localStorage. Sumy sú v centoch (celé čísla). */
const KEY = 'maze-race-wallet-v1';
export const START_CENTS = 1000_00;
export const MAX_STAKE = 500;

const fresh = () => ({ version: 1, balance: START_CENTS, staked: 0, paid: 0, granted: 0, rounds: 0, wins: 0, history: [] });

export class Wallet {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.state = this.load();
  }

  load() {
    try {
      const s = JSON.parse(this.storage?.getItem(KEY) ?? 'null');
      const ints = ['balance', 'staked', 'paid', 'granted', 'rounds', 'wins'].every((k) => Number.isSafeInteger(s?.[k]) && s[k] >= 0);
      if (s?.version === 1 && ints && Array.isArray(s.history)) return s;
    } catch {
      /* poškodené dáta → nová peňaženka */
    }
    return fresh();
  }

  save() {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.state));
    } catch {
      /* súkromný režim prehliadača – hra pokračuje bez uloženia */
    }
  }

  get balance() {
    return this.state.balance;
  }

  canBet(stake) {
    return Number.isInteger(stake) && stake >= 1 && stake <= MAX_STAKE && stake * 100 <= this.state.balance;
  }

  /** Zaúčtuje celé kolo naraz (výsledok je známy pri stávke ako v RGS); animácia ho len odohrá. */
  settle(round, stake) {
    if (!this.canBet(stake)) throw new Error('Neplatná stávka');
    const payoutCents = Math.round(stake * round.payout * 100);
    const s = this.state;
    s.balance += payoutCents - stake * 100;
    s.staked += stake * 100;
    s.paid += payoutCents;
    s.rounds += 1;
    if (round.payout > 1) s.wins += 1;
    s.history = [
      { n: s.rounds, id: round.id, mode: round.mode, stake, payoutCents, tier: round.tier, winners: round.winners },
      ...s.history,
    ].slice(0, 20);
    this.save();
    return payoutCents;
  }

  /** Mince zarobené hrou v skill režimoch (nie výhra zo stávky). */
  earn(cents) {
    this.state.balance += cents;
    this.state.earned = (this.state.earned ?? 0) + cents;
    this.save();
  }

  topUp() {
    this.state.balance += START_CENTS;
    this.state.granted += START_CENTS; // darované mince, nie výhra
    this.save();
  }

  reset() {
    this.state = fresh();
    this.save();
  }
}

export const formatCoins = (cents) =>
  (cents / 100).toLocaleString('sk-SK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
