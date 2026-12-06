/**
 * Režim Slot (hazard): výber algoritmu a vkladu → výber knihy (RGS) → overenie → animácia v 3D → výplata.
 * Obsahuje aj spoločné ovládanie (peňaženka, zvuk, rýchlosť, dialógy, kamera), ktoré využívajú všetky režimy.
 */
import { ALGORITHMS, MODES } from '../core/maze.js';
import { TIER_LABEL } from '../core/rgs.js';
import { MAX_STAKE, Wallet, formatCoins } from '../core/wallet.js';
import { Hud } from '../ui/Hud.js';

const PICK_KEY = 'maze-race-pick';
const TIME_SCALE = { 1: 1, 2: 1.5, 4: 2.2 }; // rýchlosť točenia valcov a animácií cesty

export class Game {
  constructor({ model, world, sfx }) {
    this.model = model;
    this.world = world;
    this.sfx = sfx;
    this.wallet = new Wallet();
    this.hud = new Hud(model);
    this.busy = false;
    this.roundNo = this.wallet.state.rounds;
    this.pick = Number(localStorage.getItem(PICK_KEY) ?? 2);
    if (!(this.pick >= 0 && this.pick <= 2)) this.pick = 2;

    world.onTick = (k) => this.hud.setTick(k);
    world.onRankChange = (rank, up) => this.rankChanged(rank, up);

    this.bindUi();
    this.hud.setPick(this.pick);
    this.showBalance(this.wallet.balance, true);
    this.hud.renderHistory(this.wallet);
  }

  // ------------------------------------------------------------------ rozhranie režimu (Modes)
  activate() {
    this.world.onReelClick = (i) => this.select(i);
    this.world.onLeverClick = () => this.spin();
    this.select(this.pick, { silent: true });
    this.validateStake();
    this.hud.setStatus('Slot · vyber algoritmus a potiahni páku');
    this.hud.el.roundLabel.textContent = `KOLO ${String(this.roundNo + 1).padStart(3, '0')}`;
  }

  deactivate() {}

  primary() {
    this.spin();
  }

  bindUi() {
    const { el } = this.hud;
    el.algos.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]');
      if (b) this.select(Number(b.dataset.pick));
    });
    el.spin.addEventListener('click', () => this.spin());
    el.stake.addEventListener('input', () => this.validateStake());
    el.stake.addEventListener('change', () => this.setStake(this.stake));
    document.getElementById('stake-minus').addEventListener('click', () => this.setStake(this.stake - this.stakeStep(-1)));
    document.getElementById('stake-plus').addEventListener('click', () => this.setStake(this.stake + this.stakeStep(1)));
    document.getElementById('presets').addEventListener('click', (e) => {
      const b = e.target.closest('[data-stake]');
      if (b) this.setStake(Number(b.dataset.stake));
    });
    document.getElementById('top-up').addEventListener('click', () => {
      this.wallet.topUp();
      this.showBalance(this.wallet.balance);
      this.validateStake();
    });
    for (const b of document.querySelectorAll('.speed [data-speed]')) {
      b.addEventListener('click', () => this.setSpeed(Number(b.dataset.speed)));
    }
    const sound = document.getElementById('sound-toggle');
    sound.addEventListener('click', () => {
      const on = !this.sfx.enabled;
      this.sfx.setEnabled(on);
      sound.setAttribute('aria-pressed', String(on));
      sound.textContent = on ? '🔊' : '🔇';
    });
    for (const b of document.querySelectorAll('[data-open]')) {
      b.addEventListener('click', () => document.getElementById(b.dataset.open).showModal());
    }
    for (const d of document.querySelectorAll('dialog')) {
      d.addEventListener('click', (e) => {
        if (e.target === d || e.target.closest('.close')) d.close();
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || document.querySelector('dialog[open]')) return;
      const slot = this.modes?.current === 'slot';
      if (e.code === 'KeyT') {
        this.world.toggleTreasuryView();
      } else if (e.code === 'KeyC') {
        this.world.autoCamera = !this.world.autoCamera;
        this.flash(this.world.autoCamera ? 'Auto-kamera zapnutá' : 'Auto-kamera vypnutá – kamera je len tvoja');
      } else if (slot && (e.key === '+' || e.code === 'NumpadAdd')) {
        this.setStake(this.stake + this.stakeStep(1));
      } else if (slot && (e.key === '-' || e.code === 'NumpadSubtract')) {
        this.setStake(this.stake - this.stakeStep(-1));
      }
    });
    this.setSpeed(1);
  }

  get stake() {
    return Math.floor(Number(this.hud.el.stake.value));
  }

  stakeStep(dir) {
    const s = this.stake;
    if (dir > 0) return s < 10 ? 1 : s < 50 ? 5 : s < 100 ? 10 : 50;
    return s <= 10 ? 1 : s <= 50 ? 5 : s <= 100 ? 10 : 50;
  }

  setStake(v) {
    if (this.busy) return;
    const s = Math.max(1, Math.min(MAX_STAKE, Math.floor(Number.isFinite(v) ? v : 1)));
    this.hud.el.stake.value = String(s);
    for (const b of document.querySelectorAll('#presets button')) b.classList.toggle('active', Number(b.dataset.stake) === s);
    this.validateStake();
  }

  validateStake() {
    const s = Number(this.hud.el.stake.value);
    let msg = '';
    if (!Number.isInteger(s) || s < 1) msg = 'Vklad musí byť celé číslo aspoň 1.';
    else if (s > MAX_STAKE) msg = `Maximálny vklad je ${MAX_STAKE} mincí.`;
    else if (s * 100 > this.wallet.balance) msg = 'Nedostatok mincí – pridaj si ďalšie tlačidlom + v hornej lište.';
    this.hud.el.stakeError.textContent = msg;
    if (!this.busy) this.hud.el.spin.disabled = Boolean(msg);
    return !msg;
  }

  select(i, { silent = false } = {}) {
    if (this.busy) return;
    this.pick = i;
    localStorage.setItem(PICK_KEY, String(i));
    this.hud.setPick(i);
    this.world.setSelected(i);
    if (!silent) this.sfx.click();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.world.raceSpeed = speed;
    this.world.timeScale = TIME_SCALE[speed];
    for (const b of document.querySelectorAll('.speed [data-speed]')) b.classList.toggle('active', Number(b.dataset.speed) === speed);
  }

  /** Mince zarobené v skill režimoch (body / 10) – pripíšu sa do tej istej pokladnice. */
  earn(cents) {
    if (cents <= 0) return;
    this.wallet.earn(cents);
    this.showBalance(this.wallet.balance);
    this.validateStake();
  }

  /** Zostatok v HUD aj v 3D pokladnici pred automatom. */
  showBalance(cents, instant = false) {
    this.hud.setBalance(cents);
    this.world.setBalance(cents, instant);
  }

  rankChanged(rank, up) {
    if (up) {
      this.world.coins.burst(this.world.treasury.top, 70);
      this.sfx.win(false);
    }
    this.flash(up ? `Nová hodnosť: ${rank.name} ★` : `Pokles hodnosti: ${rank.name}`);
  }

  flash(text) {
    // krátka správa; potom sa vráti pôvodný stav (napr. pokyn režimu), ak ho medzitým nič neprepísalo
    const busy = () => this.modes?.busy ?? this.busy; // flash volajú aj skill režimy
    if (!this.flashTimer) this.flashBase = this.hud.el.status.textContent;
    this.hud.setStatus(text, busy());
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => {
      this.flashTimer = null;
      if (this.hud.el.status.textContent === text) this.hud.setStatus(this.flashBase, busy());
    }, 1800);
  }

  async spin() {
    if (this.busy || !this.validateStake()) return;
    const stake = this.stake;
    const mode = MODES[this.pick];

    let round;
    try {
      round = this.model.replay(this.model.pick(mode), mode);
    } catch (err) {
      this.hud.el.stakeError.textContent = `${err.message}. Mince sa neodpočítali.`;
      return;
    }

    this.busy = true;
    this.hud.setBusy(true);
    this.hud.hideResult();
    this.hud.highlightTier(null);
    this.roundNo += 1;
    this.hud.el.roundLabel.textContent = `KOLO ${String(this.roundNo).padStart(3, '0')} · KNIHA #${round.id}`;

    // Výsledok je daný už pri stávke (ako na RGS); animácia ho iba prehrá.
    const before = this.wallet.balance;
    const payoutCents = this.wallet.settle(round, stake);
    this.showBalance(before - stake * 100);

    this.hud.setStatus(`Stávka ${stake} na ${ALGORITHMS[this.pick]} · valce sa točia…`, true);
    await this.world.spin(round);

    this.hud.setStatus('Preteky! Drž medzeru pre zrýchlenie', true);
    this.hud.showRace(true);
    await this.world.wait(0.35);
    await this.world.race(round);

    const won = round.payout > 1;
    const refund = round.payout === 1;
    const winnerNames = round.winners.map((i) => ALGORITHMS[i]).join(' + ');
    const finishPromise = this.world.finish(round, won);
    this.hud.highlightTier(round.tier);
    this.hud.showResult({
      kicker: round.winners.length > 1 ? `NEROZHODNE · ${winnerNames}` : `${winnerNames} JE V CIELI · TAKT ${round.finishTick}`,
      title: won ? `+${formatCoins(payoutCents)}` : refund ? 'Vklad späť' : 'Tentoraz nie',
      text: won
        ? `${TIER_LABEL[round.tier]} · ${round.payout.toLocaleString('sk-SK')}× vklad${round.margin > 1 ? ` · náskok ${round.margin.toLocaleString('sk-SK', { maximumFractionDigits: 2 })}×` : ''}`
        : refund
          ? `Mŕtvy dostih – ${ALGORITHMS[this.pick]} sa delí o prvé miesto`
          : `Stavil si na ${ALGORITHMS[this.pick]} · ${round.results[this.pick].expansions} expanzií by potreboval`,
      win: won,
      results: round.results,
      winners: round.winners,
      note: 'Kniha bola vyžrebovaná v momente stávky, bludiská si nevidel – výsledok bol čistá náhoda.',
    });
    if (won) this.sfx.win(round.payout >= 5);
    else if (!refund) this.sfx.lose();

    await finishPromise;
    this.showBalance(this.wallet.balance);
    this.hud.renderHistory(this.wallet);
    this.hud.showRace(false);
    await this.world.wait(0.6);
    this.world.resetAfterRound();
    this.busy = false;
    this.hud.setBusy(false);
    this.validateStake();
    this.hud.setStatus('Pripravené · ďalšie kolo?');
  }
}
