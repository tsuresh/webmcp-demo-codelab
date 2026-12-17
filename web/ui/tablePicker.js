// The "Table for two" card. The form itself lives in index.html (it is a slide).
import { state, on } from '../state.js';

export function mountTablePicker() {
  const paint = () => {
    const mine = state.tables.find((t) => t.mine);
    const st = document.getElementById('table-status');
    st.textContent = mine ? `✓ Table for ${mine.partySize} at ${mine.slot} is saved` : 'Pick a time and we will save you a table.';
    st.classList.toggle('ok', !!mine);
    document.querySelectorAll('#dinner option').forEach((o) => {
      const free = state.tables.find((x) => x.slot === o.value)?.status === 'free';
      o.textContent = free ? o.value : `${o.value} (full)`;
    });
  };
  on('change', paint);
  paint();
}

/** Legacy mode: the button loses its words, like a lot of real sites. */
export function setTablePickerMode(mode) {
  const btn = document.getElementById('book-table');
  btn.textContent = mode === 'legacy' ? '🍽' : 'Book table';
  if (mode === 'legacy') btn.removeAttribute('aria-label');
}
