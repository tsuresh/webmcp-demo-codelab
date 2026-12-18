// Boots the app: reads the URL, mounts the UI, wires modes and keyboard shortcuts.
//   ?mode=legacy|declarative|full   which tools the page offers agents
//   ?demo=1                         start with the scripted Practice assistant (key G switches live)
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
const hasGemini = !!health?.gemini;
const firstEngine = !forceDemo && hasGemini && navigator.onLine ? 'gemini' : 'practice';

// ── mount the UI
mountSeatMap();
mountTablePicker();
mountConfirmDialog();
mountInjectionToggle();
mountSecurityFlow();
const transcript = mountTranscript();
const refreshPanel = mountToolPanel(() => mode);
const { agent, restart, setEngine, toggleEngine } = mountVoiceDock({ hasGemini, transcript, onEngine: rememberEngine });
document.getElementById('banner').hidden = webmcpAvailable();
bindDinnerForm((text) => toast(text, 2500));
on('toolcall', ({ name, result }) => {
  if (name === 'confirm_booking' && !result.error) toast('Date night saved ❤️');
});

// ── modes: switch live, no reload, no duplicate tools
let syncing = Promise.resolve();
const resyncTools = () => (syncing = syncing.then(() => syncImperative(mode)).then(refreshPanel, console.error));

const saveUrl = () => history.replaceState(null, '', `?${new URLSearchParams({ ...Object.fromEntries(params), mode })}`);

// Keep the choice in the URL, so a reload starts with the same assistant.
function rememberEngine(engine) {
  if (engine === 'practice') params.set('demo', '1');
  else if (health?.demo) params.set('demo', '0');
  else params.delete('demo');
  saveUrl();
}

function setMode(next) {
  if (next !== mode) restart();
  mode = state.mode = next;
  saveUrl();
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

// ── keyboard: 1 2 3 modes · 4 evil note · 5 untrustedContentHint · G assistant · R reset
addEventListener('keydown', (e) => {
  if (e.target.matches?.('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (!document.getElementById('confirm').hidden) return;
  if (e.key >= '1' && e.key <= '3') setMode(MODES[Number(e.key) - 1]);
  else if (flagForKey(e.key)) toggle(flagForKey(e.key));
  else if (e.key.toLowerCase() === 'g') toggleEngine();
  else if (e.key.toLowerCase() === 'r') reset();
});

// Holds expire after 5 minutes: check once a second (expireHolds emits `change` itself).
setInterval(() => state.expireHolds(), 1000);

// Handy while rehearsing: window.devfest.callTool('find_seats', { track: 'ai' })
window.devfest = { state, callTool, agent, setMode, emit };
setEngine(firstEngine);
await setMode(mode);
