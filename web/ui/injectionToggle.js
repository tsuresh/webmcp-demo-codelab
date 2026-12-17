// Act 2b: key 4 = evil seat note, key 5 = untrustedContentHint (and the user_note wrapping).
import { state, on } from '../state.js';

const SWITCHES = [
  { key: '4', flag: 'evilNote', label: 'Evil seat note', danger: true },
  { key: '5', flag: 'untrusted', label: 'untrustedContentHint', danger: false },
];

export function mountInjectionToggle() {
  const host = document.getElementById('injection-switch');
  const buttons = SWITCHES.map((s) => {
    const b = document.createElement('button');
    b.innerHTML = `<kbd>${s.key}</kbd> ${s.label}`;
    b.className = s.danger ? 'danger' : '';
    b.onclick = () => toggle(s.flag);
    host.append(b);
    return b;
  });
  const paint = () => buttons.forEach((b, i) => {
    const on = state.flags[SWITCHES[i].flag];
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  on('flags', paint);
  paint();
}

export const toggle = (flag) => state.setFlag(flag, !state.flags[flag]);
export const flagForKey = (key) => SWITCHES.find((s) => s.key === key)?.flag;
