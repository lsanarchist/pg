/**
 * Režim Architekt (skill): hráč si vyberie algoritmus a pred pretekmi smie urobiť obmedzený počet
 * úprav stien na ľubovoľnom z troch bludísk – prerazí priechod svojmu alebo postaví stenu súperom.
 * Počty expanzií vidí až po štarte, takže musí vedieť, ako jednotlivé algoritmy prehľadávajú.
 *
 * Výber hrany: Raycaster testuje neviditeľné „sloty“ v tvare steny na každej vnútornej hrane
 * (InstancedMesh, instanceId → hrana, MazeReel.pickEdge). Bod zásahu dosky by kvôli šikmému
 * pohľadu kamery ukazoval na susednú hranu.
 */
import { ALGORITHMS } from '../core/maze.js';
import { TIER_LABEL } from '../core/rgs.js';
import {
  ALGO_BONUS,
  SkillLog,
  TIER_POINTS,
  cloneMaze,
  edgeKey,
  hasWall,
  isSolvable,
  judge,
  raceFromMazes,
  randomRace,
  toggleWall,
} from '../core/skill.js';
import { ALGO_STYLE } from '../scene/World.js';

const BUDGET = 3;
const SPARE_EDIT_BONUS = 60; // body za každú nevyužitú úpravu (len pri víťazstve)
const PICK_KEY = 'maze-race-architect-pick';

const $ = (id) => document.getElementById(id);
const num = (x) => x.toLocaleString('sk-SK', { maximumFractionDigits: 2 });
const edits = (n) => `${n} ${n === 1 ? 'úprava' : n >= 2 && n <= 4 ? 'úpravy' : 'úprav'}`;
const DESCRIPTION = ['počíta s každou odbočkou', 'smery ↑ → ↓ ←', 'heuristika k cieľu'];

export class ArchitectMode {
  constructor({ game, world, sfx }) {
    this.game = game;
    this.world = world;
    this.sfx = sfx;
    this.hud = game.hud;
    this.log = new SkillLog('maze-race-architect-v1');
    this.busy = false;
    this.phase = 'idle'; // idle → spinning → edit → racing → done
    this.edits = [];
    this.pick = Number(localStorage.getItem(PICK_KEY) ?? 0);
    if (!(this.pick >= 0 && this.pick <= 2)) this.pick = 0;
    this.el = {
      algos: $('ar-algos'),
      start: $('ar-start'),
      startText: $('ar-start-text'),
      budget: $('ar-budget'),
      undo: $('ar-undo'),
      reset: $('ar-reset'),
      score: $('ar-score'),
      best: $('ar-best'),
      rounds: $('ar-rounds'),
      history: $('ar-history'),
      editHint: $('ar-edit-hint'),
    };
    this.el.algos.innerHTML = ALGORITHMS.map(
      (name, i) => `<button class="algo" role="radio" aria-checked="false" data-pick="${i}" style="--algo:${ALGO_STYLE[i].color}">
        <span class="algo-badge">${name}</span>
        <span><b>${name}</b><small>${DESCRIPTION[i]} · klávesa ${i + 1}</small></span>
        <span class="algo-max">body<strong>×${num(ALGO_BONUS[i])}</strong></span>
      </button>`,
    ).join('');
    this.el.algos.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]');
      if (b) this.select(Number(b.dataset.pick));
    });
    this.el.start.addEventListener('click', () => this.primary());
    this.el.undo.addEventListener('click', () => this.undo());
    this.el.reset.addEventListener('click', () => this.resetAll());
    this.renderStats();
    this.setPhase('idle');
  }

  renderStats() {
    const s = this.log.state;
    this.el.score.textContent = s.total.toLocaleString('sk-SK');
    this.el.best.textContent = s.bestRound.toLocaleString('sk-SK');
    this.el.rounds.textContent = s.rounds ? `${s.hits}/${s.rounds}` : '0';
    this.el.history.innerHTML = s.history.length
      ? s.history
          .slice(0, 8)
          .map(
            (h) => `<li>
              <span class="n">#${h.n}</span>
              <span class="algo-tag" style="color:${ALGO_STYLE[h.pick].color}">${ALGORITHMS[h.pick]}</span>
              <span>${TIER_LABEL[h.tier]} · ${h.used} úpr.</span>
              <span class="${h.points ? 'won' : 'lost'}">${h.points ? `+${h.points}` : '0'}</span>
            </li>`,
          )
          .join('')
      : '<li class="empty">Zatiaľ žiadna stavba.</li>';
  }

  renderBudget() {
    const left = BUDGET - this.edits.length;
    this.el.budget.innerHTML =
      Array.from({ length: BUDGET }, (_, k) => `<i class="${k < left ? 'on' : ''}"></i>`).join('') +
      `<span>${left} z ${BUDGET} úprav</span>`;
    const editing = this.phase === 'edit';
    this.el.undo.disabled = !editing || !this.edits.length;
    this.el.reset.disabled = !editing || !this.edits.length;
  }

  setPhase(phase) {
    this.phase = phase;
    const editing = phase === 'edit';
    const pickable = editing || phase === 'idle' || phase === 'done';
    for (const b of this.el.algos.querySelectorAll('.algo')) {
      b.disabled = !pickable;
      b.setAttribute('aria-checked', String(Number(b.dataset.pick) === this.pick));
    }
    this.el.start.disabled = !(editing || phase === 'idle' || phase === 'done');
    this.el.startText.textContent = editing ? `Spustiť preteky · ${ALGORITHMS[this.pick]}` : phase === 'spinning' || phase === 'racing' ? 'Preteky bežia…' : 'Nové bludiská';
    this.el.editHint.hidden = !editing;
    if (!editing) for (const r of this.world.reels) r.showGhost(null);
    this.renderBudget();
  }

  // ------------------------------------------------------------------ rozhranie režimu
  activate() {
    this.world.onReelClick = (i) => this.select(i);
    this.world.onLeverClick = () => this.primary();
    this.world.onStageClick = (hover, hit) => this.stageClick(hover, hit);
    this.world.onFrame = () => this.frame();
    this.world.setSelected(this.pick);
    this.renderStats();
    this.hud.setStatus('Architekt · vyber šampióna a odhaľ bludiská');
    this.hud.el.roundLabel.textContent = `STAVBA ${String(this.log.state.rounds + 1).padStart(3, '0')}`;
  }

  deactivate() {
    this.world.onStageClick = null;
    this.world.onFrame = null;
    for (const r of this.world.reels) {
      r.showGhost(null);
      r.markEdits([]);
    }
    this.edits = [];
    this.round = null;
    this.setPhase('idle');
  }

  primary() {
    if (this.phase === 'edit') this.race();
    else if (this.phase === 'idle' || this.phase === 'done') this.reveal();
  }

  select(i) {
    if (!['idle', 'edit', 'done'].includes(this.phase)) return;
    this.pick = i;
    localStorage.setItem(PICK_KEY, String(i));
    this.world.setSelected(i);
    this.sfx.click();
    this.setPhase(this.phase);
  }

  // ------------------------------------------------------------------ úpravy stien
  /** Čo by urobil klik na hranu: 'add' / 'remove' / 'bad' + dôvod pri 'bad'. */
  probe(reel, edge) {
    const maze = this.round.mazes[reel];
    const key = edgeKey(edge);
    const undo = this.edits.some((e) => e.reel === reel && edgeKey(e.edge) === key);
    if (!undo && this.edits.length >= BUDGET) return { kind: 'bad', reason: 'Úpravy sú minuté – vráť niektorú alebo spusti preteky' };
    if (hasWall(maze, edge)) return { kind: 'remove', undo };
    if (!this.keepsSolvable(maze, edge)) return { kind: 'bad', reason: 'Táto stena by odrezala cieľ – bludisko musí ostať priechodné' };
    return { kind: 'add', undo };
  }

  /** Ostane bludisko priechodné aj po prepnutí hrany? (skúšobne prepne a vráti) */
  keepsSolvable(maze, edge) {
    toggleWall(maze, edge);
    const ok = isSolvable(maze);
    toggleWall(maze, edge);
    return ok;
  }

  hoveredEdge(hover, hit) {
    if (this.phase !== 'edit' || !hover?.board || !hit) return null;
    const reel = hover.reel;
    const edge = this.world.reels[reel].pickEdge(this.world.raycaster);
    return edge ? { reel, edge } : null;
  }

  frame() {
    if (this.phase !== 'edit') return;
    const h = this.hoveredEdge(this.world.hover, this.world.hoverHit);
    this.world.reels.forEach((r, i) => {
      if (h?.reel === i) r.showGhost(h.edge, this.probe(i, h.edge).kind);
      else r.showGhost(null);
    });
  }

  stageClick(hover, hit) {
    if (this.phase !== 'edit') return false;
    const h = this.hoveredEdge(hover, hit);
    if (!h) return Boolean(hover?.board); // stred bunky nič nerobí; podstavec ďalej vyberá šampióna
    const p = this.probe(h.reel, h.edge);
    if (p.kind === 'bad') {
      this.game.flash(p.reason);
      this.sfx.lose();
      return true;
    }
    if (p.undo) {
      const idx = this.edits.findIndex((e) => e.reel === h.reel && edgeKey(e.edge) === edgeKey(h.edge));
      if (!this.revert(idx)) {
        this.sfx.lose();
        return true;
      }
    } else {
      toggleWall(this.round.mazes[h.reel], h.edge);
      this.edits.push({ reel: h.reel, edge: h.edge, added: p.kind === 'add' });
      this.refresh(h.reel);
    }
    this.sfx.reelStop(h.reel);
    this.renderBudget();
    return true;
  }

  /** Vráti jednu úpravu – iba ak tým neodreže cieľ (napr. stena postavená vďaka skoršiemu priechodu). */
  revert(idx) {
    const e = this.edits[idx];
    const maze = this.round.mazes[e.reel];
    if (!this.keepsSolvable(maze, e.edge)) {
      this.game.flash('Túto úpravu teraz nejde vrátiť – cieľ by sa odrezal. Skús „Zrušiť všetko“.');
      return false;
    }
    toggleWall(maze, e.edge);
    this.edits.splice(idx, 1);
    this.refresh(e.reel);
    return true;
  }

  undo() {
    if (this.phase !== 'edit' || !this.edits.length) return;
    if (this.revert(this.edits.length - 1)) this.sfx.click();
    this.renderBudget();
  }

  /** Všetky bludiská späť do pôvodného stavu naraz. */
  resetAll() {
    if (this.phase !== 'edit') return;
    const touched = new Set(this.edits.map((e) => e.reel));
    this.edits = [];
    for (const i of touched) {
      this.round.mazes[i].walls = this.original[i].walls.slice();
      this.refresh(i);
    }
    this.sfx.click();
    this.renderBudget();
  }

  /** Prekreslí steny valca; výsledok prehľadávania sa prepočíta, ale hráčovi sa neukáže. */
  refresh(reel) {
    const r = this.world.reels[reel];
    const maze = this.round.mazes[reel];
    r.setMaze(maze, r.result);
    r.seeker.visible = true;
    r.countEl.textContent = edits(this.edits.filter((e) => e.reel === reel).length);
    r.markEdits(this.edits.filter((e) => e.reel === reel));
  }

  // ------------------------------------------------------------------ kolo
  async reveal() {
    this.busy = true;
    this.hud.hideResult();
    this.edits = [];
    this.setPhase('spinning');
    this.round = randomRace();
    this.original = this.round.mazes.map(cloneMaze);
    this.hud.el.roundLabel.textContent = `STAVBA ${String(this.log.state.rounds + 1).padStart(3, '0')}`;
    this.hud.setStatus('Valce odhaľujú bludiská…', true);
    await this.world.spin(this.round);
    for (const r of this.world.reels) r.countEl.textContent = edits(0);
    this.busy = false;
    this.setPhase('edit');
    this.hud.setStatus(`Klikaj na hrany medzi bunkami · ${BUDGET} úpravy · potom medzera alebo páka`);
  }

  async race() {
    this.busy = true;
    const pick = this.pick;
    const used = this.edits.length;
    this.setPhase('racing');
    const race = raceFromMazes(this.round.mazes);
    const before = raceFromMazes(this.original);
    this.world.reels.forEach((r, i) => {
      r.setMaze(race.mazes[i], race.results[i]);
      r.markEdits(this.edits.filter((e) => e.reel === i));
    });
    this.hud.setStatus(`Šampión ${ALGORITHMS[pick]} · ${edits(used)} · preteky!`, true);
    this.hud.showRace(true);
    await this.world.wait(0.3);
    await this.world.race(race);

    const { tier, margin } = judge(race.results, pick);
    const hit = tier !== 'lose';
    const spare = hit ? (BUDGET - used) * SPARE_EDIT_BONUS : 0;
    const points = hit ? Math.round(TIER_POINTS[tier] * ALGO_BONUS[pick]) + spare : 0;
    const beforeTier = judge(before.results, pick).tier;
    const winnerNames = race.winners.map((i) => ALGORITHMS[i]).join(' + ');

    const finished = this.world.finish({ ...race, pick, payout: points >= 600 ? 5 : 2 }, hit);
    this.hud.showResult({
      kicker: `${winnerNames} V CIELI · TAKT ${race.finishTick}`,
      title: hit ? `+${points} bodov` : 'Stavba nevyšla',
      text: hit
        ? `${TIER_LABEL[tier]} ${TIER_POINTS[tier]} × ${ALGORITHMS[pick]} ${num(ALGO_BONUS[pick])}${spare ? ` + nevyužité úpravy ${spare}` : ''}${margin > 1 ? ` · náskok ${num(margin)}×` : ''}`
        : `${ALGORITHMS[pick]} potreboval ${race.results[pick].expansions} expanzií`,
      win: hit,
      results: race.results,
      winners: race.winners,
      note: `Bez úprav: ${before.results.map((r, i) => `${ALGORITHMS[i]} ${r.expansions}`).join(' · ')} → ${ALGORITHMS[pick]} by mal „${TIER_LABEL[beforeTier]}“.`,
    });
    if (hit) this.sfx.win(points >= 600);
    else this.sfx.lose();

    this.log.record({ pick, tier, points, used });
    this.renderStats();
    await finished;
    this.game.earn(points * 10);
    this.hud.showRace(false);
    await this.world.wait(0.5);
    this.world.resetAfterRound();
    this.busy = false;
    this.setPhase('done');
    this.hud.setStatus(points ? `+${num(points / 10)} mincí do pokladnice · ďalšia stavba?` : 'Ďalšia stavba?');
  }
}
