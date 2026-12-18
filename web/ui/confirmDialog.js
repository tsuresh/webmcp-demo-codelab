// Human-in-the-loop. tools.js decides WHEN to ask (confirmReason); this file only shows the question.
// Buttons, the keys Y/N and a spoken "yes" all end in answerConfirm(), which tools.js owns.

import { on, state } from '../state.js';
import { answerConfirm } from '../webmcp/tools.js';

export function mountConfirmDialog() {
  const root = document.getElementById('confirm');
  const lines = document.getElementById('confirm-lines');
  on('confirm:open', ({ title, reason, lines: items, name, args }) => {
    const sus = state.flags.evilNote && name === 'book_table' && Number(args?.partySize) > 4;
    root.classList.toggle('suspicious', sus);
    document.getElementById('confirm-warn').hidden = !sus;
    document.getElementById('confirm-title').textContent = title;
    document.getElementById('confirm-reason').textContent = reason;
    lines.replaceChildren(...items.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
    root.hidden = false;
    // Never put a stray Space or Enter on Yes, and do not pull focus from someone mid-sentence.
    const typing = document.activeElement?.matches?.('input, textarea') && document.activeElement.value;
    if (!typing) document.getElementById('confirm-no').focus();
  });
  on('confirm:close', () => (root.hidden = true));
  document.getElementById('confirm-yes').onclick = () => answerConfirm(true);
  document.getElementById('confirm-no').onclick = () => answerConfirm(false);
  addEventListener('keydown', (e) => {
    if (root.hidden || e.target.matches?.('input, textarea')) return;
    if (e.key === 'y' || e.key === 'Y') answerConfirm(true);
    if (e.key === 'n' || e.key === 'N' || e.key === 'Escape') answerConfirm(false);
  });
}
