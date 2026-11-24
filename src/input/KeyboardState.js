/**
 * Stav klávesnice v duchu THREEx.KeyboardState z cvičenia C06:
 * update() sa každú snímku pýta keyboard.pressed('A') a hýbe objektmi podľa delta času.
 */
const ALIASES = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  space: 'Space',
  shift: 'ShiftLeft',
};

export class KeyboardState {
  constructor(target = window) {
    this.codes = new Set();
    this.onDown = (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      this.codes.add(e.code);
    };
    this.onUp = (e) => this.codes.delete(e.code);
    this.onBlur = () => this.codes.clear();
    target.addEventListener('keydown', this.onDown);
    target.addEventListener('keyup', this.onUp);
    window.addEventListener('blur', this.onBlur);
  }

  /** pressed('A'), pressed('left'), pressed('space') … */
  pressed(name) {
    const code = ALIASES[name] ?? (name.length === 1 ? (/\d/.test(name) ? `Digit${name}` : `Key${name.toUpperCase()}`) : name);
    return this.codes.has(code);
  }
}
