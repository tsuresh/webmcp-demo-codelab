// Boots the app: reads the URL, mounts the UI, wires modes and keyboard shortcuts.
//   ?mode=legacy|declarative|full   which tools the page offers agents
//   ?demo=1                         force offline practice mode (no Gemini)
import { state, on, emit } from './state.js';
import { callTool } from './webmcp/tools.js';
import { syncDeclarative, bindDinnerForm } from './webmcp/declarative.js';
import { syncImperative, webmcpAvailable } from './webmcp/imperative.js';
import { mountSeatMap, setSeatMapMode } from './ui/seatMap.js';
import { mountTablePicker, setTablePickerMode } from './ui/tablePicker.js';
import { mountToolPanel } from './ui/toolPanel.js';
import { mountConfirmDialog } from './ui/confirmDialog.js';
import { mountInjectionToggle, toggle, flagForKey } from './ui/injectionToggle.js';
import { mountSecurityFlow } from './ui/securityFlow.js';
import { mountTranscript } from './ui/transcript.js';
import { mountVoiceDock } from './ui/voiceDock.js';
import { toast } from './ui/toast.js';

const MODES = ['legacy', 'declarative', 'full'];
const params = new URLSearchParams(location.search);
let mode = MODES.includes(params.get('mode')) ? params.get('mode') : 'full';

// What does the server offer? If it is unreachable we fall back to offline practice mode.
const health = await fetch('/api/health').then((r) => r.json()).catch(() => null);
const forceDemo = params.has('demo') ? params.get('demo') !== '0' : (health?.demo ?? true);
const canGemini = !forceDemo && !!health?.gemini && navigator.onLine;

// ── mount the UI
mountSeatMap();
mountTablePicker();
mountConfirmDialog();
mountInjectionToggle();
mountSecurityFlow();
const transcript = mountTranscript();
const refreshPanel = mountToolPanel(() => mode);
const { agent, restart } = mountVoiceDock({ canGemini, transcript });
document.getElementById('banner').hidden = webmcpAvailable();
bindDinnerForm((text) => toast(text, 2500));
on('toolcall', ({ name, result }) => {
  if (name === 'confirm_booking' && !result.error) toast('Date night saved ❤️');
});

// ── modes: switch live, no reload, no duplicate tools
let syncing = Promise.resolve();
const resyncTools = () => (syncing = syncing.then(() => syncImperative(mode)).then(refreshPanel, console.error));

function setMode(next) {
  if (next !== mode) restart();
  mode = state.mode = next;
  history.replaceState(null, '', `?${new URLSearchParams({ ...Object.fromEntries(params), mode })}`);
  document.body.dataset.mode = mode;
  document.querySelectorAll('#mode-switch button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  setSeatMapMode(mode);
  setTablePickerMode(mode);
  syncDeclarative(mode);
  return resyncTools();
}
document.querySelectorAll('#mode-switch button').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
on('flags', resyncTools); // the untrustedContentHint annotation changes with toggle 5

function reset() {
  state.reset();
  agent.reset();
  restart();
  toast('Reset', 1200);
}
document.getElementById('reset').onclick = reset;

// ── keyboard: 1 2 3 modes · 4 evil note · 5 untrustedContentHint · R reset
addEventListener('keydown', (e) => {
  if (e.target.matches?.('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (!document.getElementById('confirm').hidden) return;
  if (e.key >= '1' && e.key <= '3') setMode(MODES[Number(e.key) - 1]);
  else if (flagForKey(e.key)) toggle(flagForKey(e.key));
  else if (e.key.toLowerCase() === 'r') reset();
});

// Holds expire after 5 minutes: check once a second (expireHolds emits `change` itself).
setInterval(() => state.expireHolds(), 1000);

// Handy while rehearsing: window.devfest.callTool('find_seats', { track: 'ai' })
window.devfest = { state, callTool, agent, setMode, emit };
await setMode(mode);
