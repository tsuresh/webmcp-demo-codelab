// The dock: what you said, what the assistant said, and small chips for each tool call.
import { on } from '../state.js';

const short = (v, n = 60) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > n ? `${s.slice(0, n)}…` : s;
};

export function mountTranscript() {
  const box = document.getElementById('chips');
  const you = document.getElementById('you');
  const bot = document.getElementById('bot');
  const status = document.getElementById('voice-status');
  const add = (text, cls) => {
    box.append(Object.assign(document.createElement('span'), { className: `chip ${cls}`, textContent: text, title: text }));
    while (box.children.length > 4) box.firstChild.remove();
  };
  on('say', ({ who, text }) => {
    const el = who === 'user' ? you : bot;
    el.textContent = text;
    el.hidden = false;
    status.hidden = true;
    if (who === 'user') bot.hidden = true;
  });
  on('toolcall', ({ name, args, result, blocked }) =>
    add(`${name}(${short(args, 40)}) → ${short(result, 40)}`, blocked ? 'blocked' : 'ok'));
  return { status: (t) => { status.textContent = t; status.hidden = false; } };
}
