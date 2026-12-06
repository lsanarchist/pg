/**
 * Prepínač troch režimov nad tou istou 3D scénou. Rebríček od náhody k skillu:
 *   Slot      – bludiská nevidíš, rozhoduje vyžrebovaná kniha (hazard, RTP 96 %),
 *   Prognóza  – bludiská vidíš pred tipom, rozhoduje ich čítanie,
 *   Architekt – bludiská vidíš a smieš meniť, rozhoduje pochopenie algoritmov.
 * Každý režim má activate / deactivate / primary (medzera, páka) / select(i) (1–3, klik na valec).
 */
import { playRound } from '../core/maze.js';

const KEY = 'maze-race-mode';
export const MODE_NAMES = { slot: 'Slot', forecast: 'Prognóza', architect: 'Architekt' };

export class Modes {
  constructor({ world, controllers }) {
    this.world = world;
    this.controllers = controllers;
    this.current = null;
    this.tabs = [...document.querySelectorAll('[data-mode-tab]')];
    for (const t of this.tabs) t.addEventListener('click', () => this.switch(t.dataset.modeTab));
    for (const b of document.querySelectorAll('[data-goto]')) b.addEventListener('click', () => this.switch(b.dataset.goto));

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || document.querySelector('dialog[open]')) return;
      const active = this.active;
      if (e.code === 'Space') {
        e.preventDefault(); // počas pretekov medzera zrýchľuje (World.updateRace)
        // inak by medzera navyše „stlačila“ tlačidlo s fokusom (napr. + v peňaženke alebo Späť)
        if (e.target instanceof HTMLButtonElement) e.target.blur();
        if (!e.repeat && !active.busy) active.primary();
      } else if (['Digit1', 'Digit2', 'Digit3'].includes(e.code)) {
        active.select(Number(e.code.at(-1)) - 1);
      } else if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey)) {
        active.undo?.();
      }
    });

    const saved = localStorage.getItem(KEY);
    this.switch(Object.hasOwn(controllers, saved ?? '') ? saved : 'slot', { initial: true });
  }

  get active() {
    return this.controllers[this.current];
  }

  get busy() {
    return Boolean(this.active?.busy);
  }

  switch(name, { initial = false } = {}) {
    if (!Object.hasOwn(this.controllers, name) || name === this.current) return;
    if (this.busy) {
      this.controllers.slot.flash('Najprv dohraj kolo, potom prepni režim');
      return;
    }
    this.active?.deactivate();
    this.current = name;
    localStorage.setItem(KEY, name);
    document.body.dataset.mode = name;
    for (const t of this.tabs) t.setAttribute('aria-selected', String(t.dataset.modeTab === name));
    for (const el of document.querySelectorAll('[data-modes]')) el.hidden = !el.dataset.modes.split(' ').includes(name);

    // čistá scéna: ukážkové bludiská mimo kníh, bez výsledku predchádzajúceho režimu
    const hud = this.controllers.slot.hud;
    hud.hideResult();
    hud.showRace(false);
    this.world.onReelClick = null;
    this.world.onLeverClick = null;
    this.world.onStageClick = null;
    this.world.onFrame = null;
    this.world.attract(playRound(20_000_000 + Math.floor(Math.random() * 1e6)));
    if (!initial) this.world.cameraHome(1.2);
    this.active.activate();
  }
}
