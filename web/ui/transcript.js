// The dock: what you said and what the assistant said. Tool calls have their own panel (toolPanel.js).
import { on } from '../state.js';

export function mountTranscript() {
  const you = document.getElementById('you');
  const bot = document.getElementById('bot');
  const status = document.getElementById('voice-status');
  const clear = () => { you.hidden = bot.hidden = true; status.hidden = false; };
  on('say', ({ who, text }) => {
    const el = who === 'user' ? you : bot;
    el.textContent = text;
    el.hidden = false;
    status.hidden = true;
    if (who === 'user') bot.hidden = true;
  });
  on('change', ({ reason }) => {
    if (reason === 'reset') clear();
  });
  return { clear, status: (t) => { status.textContent = t; status.hidden = false; } };
}
