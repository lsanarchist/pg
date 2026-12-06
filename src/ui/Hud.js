/** Vykresľovanie HTML časti (tiket, výplatná tabuľka, PAR tabuľka, história). */
import { ALGORITHMS, MODES } from '../core/maze.js';
import { TIER_HINT, TIER_LABEL, TIER_ORDER } from '../core/rgs.js';
import { formatCoins } from '../core/wallet.js';
import { ALGO_STYLE } from '../scene/World.js';

const $ = (id) => document.getElementById(id);
const pct = (x, d = 2) => `${(x * 100).toLocaleString('sk-SK', { minimumFractionDigits: d, maximumFractionDigits: d })} %`;
const mult = (x) => `${x.toLocaleString('sk-SK', { maximumFractionDigits: 2 })}×`;
const odds = (p) => (p > 0 ? `1 : ${Math.round(1 / p).toLocaleString('sk-SK')}` : '—');
const DESCRIPTION = ['prehľadáva po vrstvách', 'rúti sa do hĺbky', 'heuristika smerom k cieľu'];

/** Počty expanzií všetkých troch algoritmov – výsledok kola v číslach (menej = lepšie). */
export function raceDetail(results, winners = []) {
  return results
    .map(
      (r, i) =>
        `<span class="${winners.includes(i) ? 'is-best' : ''}" style="--algo:${ALGO_STYLE[i].color}"><b>${ALGORITHMS[i]}</b> ${r.expansions}</span>`,
    )
    .join('<i>·</i>') + '<em>expanzií do cieľa</em>';
}

export class Hud {
  constructor(model) {
    this.model = model;
    this.el = {
      algos: $('algos'),
      paytable: $('paytable'),
      paytableAlgo: $('paytable-algo'),
      stake: $('stake'),
      stakeError: $('stake-error'),
      spin: $('spin'),
      spinText: $('spin-text'),
      balance: $('balance'),
      status: $('status-text'),
      dot: $('status-dot'),
      roundLabel: $('round-label'),
      rtpValue: $('rtp-value'),
      rtpCheck: $('rtp-check'),
      history: $('history'),
      net: $('session-net'),
      raceHud: $('race-hud'),
      tick: $('tick'),
      result: $('result'),
      loading: $('loading'),
    };
    this.renderAlgos();
    this.renderPar();
  }

  renderAlgos() {
    this.el.algos.innerHTML = MODES.map((mode, i) => {
      const max = Math.max(...Object.values(this.model.modes[mode].paytable));
      const p = this.model.modes[mode].stats.tierProbability;
      const chance = 1 - p.lose - p.tie;
      return `<button class="algo" role="radio" aria-checked="false" data-pick="${i}" style="--algo:${ALGO_STYLE[i].color}">
        <span class="algo-badge">${ALGORITHMS[i]}</span>
        <span><b>${ALGORITHMS[i]}</b><small>${DESCRIPTION[i]} · klávesa ${i + 1}</small><small class="algo-chance">šanca na výhru ${pct(chance, 0)}</small></span>
        <span class="algo-max">výhra až<strong>${mult(max)}</strong></span>
      </button>`;
    }).join('');
  }

  setPick(i) {
    const mode = MODES[i];
    for (const b of this.el.algos.querySelectorAll('.algo')) b.setAttribute('aria-checked', String(Number(b.dataset.pick) === i));
    this.el.paytableAlgo.textContent = `· ${ALGORITHMS[i]}`;
    this.el.paytable.style.setProperty('--algo', ALGO_STYLE[i].color);
    const m = this.model.modes[mode];
    this.el.paytable.innerHTML = `<tbody>${TIER_ORDER.map(
      (tier) => `<tr data-tier="${tier}">
        <td><b>${TIER_LABEL[tier]}</b><small>${TIER_HINT[tier]}</small></td>
        <td class="prob" title="Pravdepodobnosť podľa lookup tabuľky">${pct(m.stats.tierProbability[tier], 1)}</td>
        <td class="mult">${tier === 'lose' ? '0×' : mult(m.paytable[tier])}</td>
      </tr>`,
    ).join('')}</tbody>`;
    this.el.rtpValue.textContent = pct(m.stats.rtp);
    this.el.rtpCheck.textContent = `✓ ${pct(this.model.rtp(mode), 4)}`;
    this.el.spinText.textContent = `Staviť na ${ALGORITHMS[i]} & točiť`;
  }

  highlightTier(tier) {
    for (const tr of this.el.paytable.querySelectorAll('tr')) tr.classList.toggle('hit', tr.dataset.tier === tier);
  }

  renderPar() {
    const d = this.model.data;
    $('math-rtp').textContent = `${pct(d.targetRtp)}`;
    $('math-rounds').textContent = d.rounds.toLocaleString('sk-SK');
    $('math-meta').innerHTML = `Dáta: <code>public/math/maze_race.json</code>, vygenerované ${new Date(d.generatedAt).toLocaleString('sk-SK')} · math-sdk commit <code>${d.sdk.commit.slice(0, 10)}</code> · plný PAR sheet a súbory pre RGS v <code>math/output/</code>.`;
    const rows = [
      '<thead><tr><th>Výsledok</th><th>Výplata</th><th>Pravdepodobnosť</th><th>Šanca</th><th>Prirodzene (simulácia)</th><th>Príspevok k RTP</th></tr></thead><tbody>',
    ];
    MODES.forEach((mode, i) => {
      const m = this.model.modes[mode];
      rows.push(`<tr class="algo-head" style="--algo:${ALGO_STYLE[i].color}"><td colspan="6">Stávka na ${ALGORITHMS[i]} · režim <code>${mode}</code></td></tr>`);
      for (const tier of TIER_ORDER) {
        const p = m.stats.tierProbability[tier];
        const pay = m.paytable[tier] ?? 0;
        rows.push(`<tr><td>${TIER_LABEL[tier]}</td><td>${mult(pay)}</td><td>${pct(p, 3)}</td><td>${odds(p)}</td><td>${pct(m.stats.naturalTierProbability[tier], 3)}</td><td>${pct(p * pay, 3)}</td></tr>`);
      }
      rows.push(`<tr class="total"><td>Spolu</td><td>max ${mult(m.stats.maxWin)}</td><td>hit rate ${pct(m.stats.hitRate)}</td><td>σ = ${m.stats.stdDev.toFixed(2)}</td><td>RTP bez váh ${pct(m.stats.naturalRtp)}</td><td>RTP ${pct(m.stats.rtp, 4)}</td></tr>`);
    });
    rows.push('</tbody>');
    $('par-table').innerHTML = rows.join('');
  }

  setStatus(text, busy = false) {
    this.el.status.textContent = text;
    this.el.dot.classList.toggle('busy', busy);
  }

  setBalance(cents) {
    this.el.balance.textContent = formatCoins(cents);
  }

  setBusy(busy) {
    this.el.spin.disabled = busy;
    for (const b of document.querySelectorAll('#algos .algo, .presets button, #stake-minus, #stake-plus, #top-up')) b.disabled = busy;
    this.el.stake.disabled = busy;
  }

  showRace(on) {
    this.el.raceHud.hidden = !on;
    if (on) this.el.tick.textContent = '0';
  }

  setTick(k) {
    this.el.tick.textContent = String(k);
  }

  showResult({ kicker, title, text, win, results, winners, note }) {
    const r = this.el.result;
    r.hidden = false;
    r.classList.toggle('win', win);
    $('result-kicker').textContent = kicker;
    $('result-title').textContent = title;
    $('result-text').textContent = text;
    $('result-detail').innerHTML = results ? raceDetail(results, winners) : '';
    $('result-note').textContent = note ?? '';
    $('result-note').hidden = !note;
    // reštart animácie
    r.style.animation = 'none';
    void r.offsetWidth;
    r.style.animation = '';
  }

  hideResult() {
    this.el.result.hidden = true;
  }

  renderHistory(wallet) {
    const s = wallet.state;
    const net = s.paid - s.staked;
    this.el.net.textContent = s.rounds ? `${s.rounds} kôl · čistý výsledok ${net >= 0 ? '+' : '−'}${formatCoins(Math.abs(net))}` : '';
    if (!s.history.length) {
      this.el.history.innerHTML = '<li class="empty">Zatiaľ žiadne kolo – potiahni páku.</li>';
      return;
    }
    this.el.history.innerHTML = s.history
      .slice(0, 8)
      .map((h) => {
        const i = MODES.indexOf(h.mode);
        const diff = h.payoutCents - h.stake * 100;
        const cls = h.payoutCents > h.stake * 100 ? 'won' : 'lost';
        return `<li title="Kniha #${h.id}">
          <span class="n">#${h.n}</span>
          <span class="algo-tag" style="color:${ALGO_STYLE[i].color}">${ALGORITHMS[i]}</span>
          <span>${TIER_LABEL[h.tier]}</span>
          <span class="${cls}">${diff >= 0 ? '+' : '−'}${formatCoins(Math.abs(diff))}</span>
        </li>`;
      })
      .join('');
  }

  doneLoading() {
    this.el.loading.classList.add('done');
  }

  fail(message) {
    this.el.loading.classList.remove('done');
    const p = document.createElement('p');
    p.style.cssText = 'color:var(--danger);max-width:420px;text-align:center';
    p.textContent = message;
    this.el.loading.replaceChildren(p);
  }
}
