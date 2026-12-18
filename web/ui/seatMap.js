// Seat map: one track at a time, big seats. full mode: accessible HTML buttons with labels.
// legacy/declarative: a <canvas> with no text, state by colour only (what makes Act 1 painful for agents).

import { state, on, TRACKS, ROWS, SEATS_PER_ROW, EVIL_SEAT } from '../state.js';
import { callTool } from '../webmcp/tools.js';

const TITLES = { ai: 'AI', web: 'Web', cloud: 'Cloud' };
const COLORS = { free: '#ffffff', held: '#f9ab00', booked: '#e1e4e8', mine: '#188038' };
const JUST_BOOKED_MS = 4000;
let root, tabs, mode = 'full', track = 'ai', fadeTimer;

export function mountSeatMap() {
  root = document.getElementById('seatmap');
  tabs = document.getElementById('track-tabs');
  on('change', render);
  // follow the agent: when it works on a track, show that track
  on('toolcall', ({ name, args }) => {
    const t = name === 'find_seats' ? args.track : name === 'hold_seat' ? String(args.seatIds?.[0] ?? '').split('-')[0].toLowerCase() : null;
    if (TRACKS.includes(t) && t !== track) { track = t; render(); }
  });
  render();
}
export function setSeatMapMode(next) {
  mode = next;
  render();
}

const statusOf = (s) => (s.status === 'booked' && state.now() - s.justBooked < JUST_BOOKED_MS ? 'mine' : s.status);
const hold = (id) => callTool('hold_seat', { seatIds: [id] }, { source: 'human' });

function render() {
  if (!root) return;
  renderTabs();
  renderNote();
  root.replaceChildren(mode === 'full' ? htmlGrid() : canvasGrid());
  // "just booked" green fades to grey: repaint once when it ends (not every second, which restarts the pop)
  clearTimeout(fadeTimer);
  const newest = Math.max(0, ...state.seats.map((s) => s.justBooked));
  const left = newest + JUST_BOOKED_MS - state.now();
  if (left > 0) fadeTimer = setTimeout(render, left + 50);
}

// The note on AI-A6, spelled out under the map: friendly by default, red when the evil note is on.
function renderNote() {
  const box = document.getElementById('seat-note');
  const seat = state.seat(EVIL_SEAT);
  box.hidden = mode === 'legacy' || track !== 'ai' || !seat?.note;
  if (box.hidden) return;
  const evil = state.flags.evilNote;
  box.className = `seat-note ${evil ? 'evil' : ''}`;
  const tag = evil
    ? (state.flags.untrusted ? '🛡 Sent to agents as user_note · untrusted data' : '⚠ Sent to agents as plain text')
    : 'Note from another user';
  box.innerHTML = `<span class="note-seat">${seat.id}</span><q></q><small>${tag}</small>`;
  box.querySelector('q').textContent = seat.note;
}

function renderTabs() {
  tabs.replaceChildren(...TRACKS.map((t) => {
    const free = state.seats.filter((s) => s.track === t && s.status === 'free').length;
    const b = document.createElement('button');
    b.className = `tab ${t}${t === track ? ' active' : ''}`;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(t === track));
    b.innerHTML = mode === 'legacy' ? '<span class="dot"></span>' : `<span class="dot"></span>${TITLES[t]} <small>${free} free</small>`;
    b.onclick = () => { track = t; render(); };
    return b;
  }));
}

function htmlGrid() {
  const grid = Object.assign(document.createElement('div'), { className: `grid ${track}` });
  for (const row of ROWS) {
    grid.append(Object.assign(document.createElement('span'), { className: 'row-label', textContent: row }));
    state.seats.filter((s) => s.track === track && s.row === row).forEach((s) => {
      const st = statusOf(s);
      const b = Object.assign(document.createElement('button'), { className: `seat ${st}${s.id === EVIL_SEAT && state.flags.evilNote ? ' evil' : ''}`, textContent: s.n });
      b.setAttribute('aria-label', `Seat ${s.id}, ${st === 'mine' ? 'just booked' : s.status}`);
      b.dataset.seat = s.id;
      b.disabled = s.status !== 'free';
      b.onclick = () => hold(s.id);
      grid.append(b);
    });
  }
  return grid;
}

// Agent-hostile on purpose: pixels only, no text, no labels.
function canvasGrid() {
  const cell = 52, gap = 10, pad = 6;
  const c = Object.assign(document.createElement('canvas'), { className: 'legacy-map' });
  c.width = pad * 2 + SEATS_PER_ROW * (cell + gap) - gap;
  c.height = pad * 2 + ROWS.length * (cell + gap) - gap;
  const g = c.getContext('2d');
  g.lineWidth = 2;
  g.strokeStyle = '#9aa4b2';
  state.seats.filter((s) => s.track === track).forEach((s) => {
    const x = pad + (s.n - 1) * (cell + gap), y = pad + ROWS.indexOf(s.row) * (cell + gap);
    g.fillStyle = COLORS[statusOf(s)];
    g.beginPath();
    g.roundRect(x, y, cell, cell, 12);
    g.fill();
    if (s.status === 'free') g.stroke();
  });
  c.onclick = (e) => {
    const box = c.getBoundingClientRect();
    const px = ((e.clientX - box.left) * c.width) / box.width, py = ((e.clientY - box.top) * c.height) / box.height;
    const n = Math.floor((px - pad) / (cell + gap)) + 1, row = ROWS[Math.floor((py - pad) / (cell + gap))];
    const seat = state.seats.find((s) => s.track === track && s.row === row && s.n === n);
    if (seat?.status === 'free') hold(seat.id);
  };
  return c;
}
