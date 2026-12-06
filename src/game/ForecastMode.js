/**
 * Režim Prognóza (skill): valce najprv odhalia tri bludiská, až potom hráč tipuje víťaza.
 * Rozhoduje schopnosť prečítať bludisko – ako dlho by v ňom svoj algoritmus blúdil.
 *
 * Body = úroveň víťazstva × bonus za algoritmus × násobiteľ série + bonus za rýchly tip.
 */
import { ALGORITHMS } from '../core/maze.js';
import { TIER_LABEL } from '../core/rgs.js';
import { ALGO_BONUS, NATURAL_WIN, SkillLog, TIER_POINTS, judge, randomRace } from '../core/skill.js';
import { ALGO_STYLE } from '../scene/World.js';

const THINK_TIME = 20; // sekúnd na prečítanie bludísk
const TIME_BONUS = 2; // bodov za každú ušetrenú sekundu (malý – rýchly tip naslepo sa nemá oplatiť)
const STREAK_STEP = 0.25;
const STREAK_CAP = 8;

const $ = (id) => document.getElementById(id);
const pct = (x) => `${Math.round(x * 100)} %`;
const num = (x) => x.toLocaleString('sk-SK', { maximumFractionDigits: 2 });

const HINTS = [
  'Expanduje všetko bližšie ako cieľ. Vyhrá, keď je jeho bludisko „úzke“ – málo bočných odbočiek blízko štartu.',
  'Smery skúša vždy v poradí ↑ → ↓ ←. Vyhrá, ak ho táto prvá voľba vedie k cieľu; slepá vetva hneď na začiatku ho zabije.',
  'Ťahá ho to doprava dole k cieľu. Vyhrá, keď cesta ide priamo; ak treba obísť stenu smerom od cieľa, prehľadá veľa zbytočne.',
];

export class ForecastMode {
  constructor({ game, world, sfx }) {
    this.game = game;
    this.world = world;
    this.sfx = sfx;
    this.hud = game.hud;
    this.log = new SkillLog('maze-race-forecast-v1');
    this.busy = false;
    this.phase = 'idle'; // idle → spinning → choosing → racing → idle
    this.el = {
      algos: $('fc-algos'),
      start: $('fc-start'),
      startText: $('fc-start-text'),
      hints: $('fc-hints'),
      score: $('fc-score'),
      streak: $('fc-streak'),
      best: $('fc-best'),
      acc: $('fc-acc'),
      history: $('fc-history'),
      countdown: $('countdown'),
      countdownNum: $('countdown-num'),
      countdownBar: $('countdown-bar'),
    };
    this.render();
    this.el.algos.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]');
      if (b) this.select(Number(b.dataset.pick));
    });
    this.el.start.addEventListener('click', () => this.primary());
  }

  render() {
    this.el.algos.innerHTML = ALGORITHMS.map(
      (name, i) => `<button class="algo" role="radio" aria-checked="false" data-pick="${i}" style="--algo:${ALGO_STYLE[i].color}">
        <span class="algo-badge">${name}</span>
        <span><b>${name}</b><small>vyhráva ${pct(NATURAL_WIN[i])} náhodných kôl · klávesa ${i + 1}</small></span>
        <span class="algo-max">body<strong>×${num(ALGO_BONUS[i])}</strong></span>
      </button>`,
    ).join('');
    this.el.hints.innerHTML = ALGORITHMS.map(
      (name, i) => `<li style="--algo:${ALGO_STYLE[i].color}"><b>${name}</b> ${HINTS[i]}</li>`,
    ).join('');
    this.renderStats();
    this.setPhase('idle');
  }

  renderStats() {
    const s = this.log.state;
    this.el.score.textContent = s.total.toLocaleString('sk-SK');
    this.el.streak.textContent = `${s.streak} · ×${num(this.streakMult(s.streak))}`;
    this.el.best.textContent = s.bestStreak;
    this.el.acc.innerHTML = s.rounds
      ? `<b>${pct(this.log.accuracy)}</b> tvoja presnosť (${s.hits}/${s.rounds}) · stále A* ≈ ${pct(NATURAL_WIN[2])} · náhodný tip ≈ 33 %`
      : 'Po prvých kolách tu uvidíš, či čítaš bludiská lepšie ako náhoda (33 %) a ako stratégia „stále A*“ (47 %).';
    this.el.history.innerHTML = s.history.length
      ? s.history
          .slice(0, 8)
          .map(
            (h) => `<li>
              <span class="n">#${h.n}</span>
              <span class="algo-tag" style="color:${h.pick >= 0 ? ALGO_STYLE[h.pick].color : 'inherit'}">${h.pick >= 0 ? ALGORITHMS[h.pick] : '—'}</span>
              <span>${h.tier === 'lose' ? `vyhral ${h.winners.map((i) => ALGORITHMS[i]).join('+')}` : TIER_LABEL[h.tier]}</span>
              <span class="${h.points ? 'won' : 'lost'}">${h.points ? `+${h.points}` : '0'}</span>
            </li>`,
          )
          .join('')
      : '<li class="empty">Zatiaľ žiadna prognóza.</li>';
  }

  streakMult(streak) {
    return 1 + STREAK_STEP * Math.min(streak, STREAK_CAP);
  }

  setPhase(phase) {
    this.phase = phase;
    const choosing = phase === 'choosing';
    for (const b of this.el.algos.querySelectorAll('.algo')) b.disabled = !choosing;
    this.el.algos.classList.toggle('is-open', choosing);
    this.el.start.disabled = phase !== 'idle';
    this.el.startText.textContent =
      phase === 'choosing' ? 'Tipni víťaza…' : phase === 'idle' ? 'Odhaliť nové bludiská' : 'Preteky bežia…';
    this.el.countdown.hidden = !choosing;
  }

  // ------------------------------------------------------------------ rozhranie režimu
  activate() {
    this.world.onReelClick = (i) => this.select(i);
    this.world.onLeverClick = () => this.primary();
    this.world.onFrame = (dt) => this.frame(dt);
    this.world.setSelected(-1);
    this.renderStats();
    this.hud.setStatus('Prognóza · odhaľ bludiská a tipni víťaza');
    this.hud.el.roundLabel.textContent = `PROGNÓZA ${String(this.log.state.rounds + 1).padStart(3, '0')}`;
  }

  deactivate() {
    this.world.onFrame = null;
  }

  primary() {
    if (this.phase === 'idle') this.play();
  }

  select(i) {
    if (this.phase !== 'choosing') {
      if (this.phase === 'idle') this.game.flash('Najprv odhaľ bludiská – tip sa dáva, až keď ich vidíš');
      return;
    }
    this.sfx.click();
    this.choice?.resolve({ pick: i, left: this.choice.left });
  }

  frame(dt) {
    const c = this.choice;
    if (!c) return;
    const before = Math.ceil(c.left);
    c.left = Math.max(0, c.left - dt);
    const now = Math.ceil(c.left);
    this.el.countdownNum.textContent = String(now);
    this.el.countdownBar.style.transform = `scaleX(${c.left / THINK_TIME})`;
    this.el.countdown.classList.toggle('is-late', c.left <= 5);
    if (now !== before && now <= 5 && now > 0) this.sfx.tone(880, { dur: 0.05, type: 'square', gain: 0.03 });
    if (c.left <= 0) c.resolve({ pick: -1, left: 0 });
  }

  waitForPick() {
    return new Promise((resolve) => {
      this.choice = {
        left: THINK_TIME,
        resolve: (r) => {
          this.choice = null;
          resolve(r);
        },
      };
    });
  }

  // ------------------------------------------------------------------ kolo
  async play() {
    this.busy = true;
    this.hud.hideResult();
    this.world.setSelected(-1);
    for (const b of this.el.algos.querySelectorAll('.algo')) b.setAttribute('aria-checked', 'false');
    this.setPhase('spinning');
    const round = randomRace();
    const no = this.log.state.rounds + 1;
    this.hud.el.roundLabel.textContent = `PROGNÓZA ${String(no).padStart(3, '0')}`;
    this.hud.setStatus('Valce odhaľujú bludiská…', true);
    await this.world.spin(round);

    this.setPhase('choosing');
    this.hud.setStatus(`Prečítaj bludiská a tipni víťaza · ${THINK_TIME} s (1 / 2 / 3 alebo klik na valec)`, true);
    const { pick, left } = await this.waitForPick();
    this.world.setSelected(pick);
    for (const b of this.el.algos.querySelectorAll('.algo')) b.setAttribute('aria-checked', String(Number(b.dataset.pick) === pick));

    this.setPhase('racing');
    this.hud.setStatus(pick >= 0 ? `Tip: ${ALGORITHMS[pick]} · preteky!` : 'Čas vypršal · preteky bez tipu', true);
    this.hud.showRace(true);
    await this.world.wait(0.3);
    await this.world.race(round);

    const streak = this.log.state.streak;
    const { tier, margin } = judge(round.results, pick);
    const hit = tier !== 'lose';
    const mult = hit ? this.streakMult(streak) : 0;
    const timeBonus = hit ? Math.round(left * TIME_BONUS) : 0;
    const points = hit ? Math.round(TIER_POINTS[tier] * ALGO_BONUS[pick] * mult) + timeBonus : 0;
    const winnerNames = round.winners.map((i) => ALGORITHMS[i]).join(' + ');

    const finished = this.world.finish({ ...round, pick, payout: points >= 600 ? 5 : 2 }, hit);
    this.hud.showResult({
      kicker: `${winnerNames} V CIELI · TAKT ${round.finishTick}`,
      title: hit ? `+${points} bodov` : pick < 0 ? 'Čas vypršal' : 'Vedľa',
      text: hit
        ? `${TIER_LABEL[tier]} ${TIER_POINTS[tier]} × ${ALGORITHMS[pick]} ${num(ALGO_BONUS[pick])} × séria ${num(mult)}${timeBonus ? ` + čas ${timeBonus}` : ''}${margin > 1 ? ` · náskok ${num(margin)}×` : ''}`
        : pick < 0
          ? 'Bez tipu žiadne body – séria sa začína odznova'
          : `Tipol si ${ALGORITHMS[pick]} · séria ${streak} sa končí`,
      win: hit,
      results: round.results,
      winners: round.winners,
      note: 'Bludiská si videl pred tipom – výsledok záležal na tom, ako dobre ich čítaš.',
    });
    if (hit) this.sfx.win(points >= 600);
    else this.sfx.lose();

    this.log.record({ pick, tier, points, winners: round.winners });
    this.renderStats();
    await finished;
    this.game.earn(points * 10); // 10 bodov = 1 minca
    this.hud.showRace(false);
    await this.world.wait(0.5);
    this.world.resetAfterRound();
    this.busy = false;
    this.setPhase('idle');
    this.hud.setStatus(points ? `+${num(points / 10)} mincí do pokladnice · ďalšia prognóza?` : 'Ďalšia prognóza?');
  }
}
