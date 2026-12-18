// The agent's side of the page: which tools it is offered, and every function call as it happens.
// The tool list is what this page offers in the current mode. "Chrome reports" is what Chrome itself
// returns from document.modelContext.getTools(): the two should always agree.

import { on, state } from '../state.js';
import { toolsForMode } from '../webmcp/schema.js';
import { webmcpAvailable } from '../webmcp/imperative.js';
import { SOURCES, argPairs, resultLines } from './callFormat.js';

const MAX_CALLS = 20;

function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}

export function mountToolPanel(getMode) {
  const list = document.getElementById('tool-list');
  const source = document.getElementById('tool-source');

  async function refresh() {
    const defs = toolsForMode(getMode());
    list.replaceChildren(...(defs.length ? defs.map(toolItem) : [el('li', { className: 'tool none', textContent: 'No tools. An agent has to guess from pixels.' })]));

    if (!webmcpAvailable()) {
      source.textContent = 'WebMCP is off in this browser';
      return;
    }
    try {
      const real = await document.modelContext.getTools();
      source.textContent = `Chrome reports ${real.length} tool${real.length === 1 ? '' : 's'}`;
      source.title = real.map((t) => t.name).join(', ');
    } catch {
      source.textContent = 'getTools() is not available in this build';
    }
  }

  function toolItem(d) {
    const ann = { ...d.annotations };
    if (d.name === 'find_seats' && state.flags.untrusted) ann.untrustedContentHint = true;
    const badges = Object.keys(ann).filter((k) => ann[k]).map((k) => el('span', { className: 'badge warn', textContent: k.replace('Hint', '') }));
    const item = el('li', { className: 'tool', title: d.description }, el('b', { textContent: d.name }), ...badges, el('span', { className: 'badge', textContent: d.kind }));
    item.dataset.tool = d.name;
    return item;
  }

  document.modelContext?.addEventListener?.('toolchange', refresh);
  mountCallLog(list);
  return refresh;
}

function mountCallLog(toolList) {
  const log = document.getElementById('call-log');
  const empty = document.getElementById('call-empty');
  let count = 0;
  let waiting = null; // the card of a call that is paused on the confirm dialog

  function card({ name, args, source }, status, tone) {
    const chips = argPairs(args).map(([k, v]) => el('span', { className: 'arg' }, el('i', { textContent: k }), v));
    return el('li', { className: `call ${tone}` },
      el('div', { className: 'call-head' },
        el('span', { className: 'call-n', textContent: ++count }),
        el('b', { textContent: name }),
        ...(source ? [el('span', { className: 'call-source', textContent: SOURCES[source] ?? source })] : []),
        el('span', { className: 'call-status', textContent: status })),
      el('div', { className: 'call-args' }, ...chips));
  }

  function show(row) {
    empty.hidden = true;
    log.prepend(row);
    while (log.children.length > MAX_CALLS) log.lastChild.remove();
    log.scrollTop = 0;
  }

  function flash(name) {
    const tool = toolList.querySelector(`[data-tool="${CSS.escape(name)}"]`);
    tool?.classList.remove('called');
    void tool?.offsetWidth; // restart the highlight
    tool?.classList.add('called');
  }

  function dropWaiting() {
    if (!waiting) return;
    waiting.remove();
    waiting = null;
    count--;
  }

  on('confirm:open', (call) => {
    waiting = card(call, 'Waiting for you', 'wait');
    show(waiting);
    flash(call.name);
  });

  on('toolcall', (call) => {
    const { name, args, result, blocked } = call;
    dropWaiting();
    const injected = blocked && state.flags.evilNote && name === 'book_table' && Number(args?.partySize) > 4;
    const status = injected ? '⚠ Injection blocked' : blocked ? 'Refused' : result.error ? 'Failed' : 'Done';
    const row = card(call, status, result.error ? 'bad' : 'ok');
    row.append(
      el('ul', { className: 'call-result' }, ...resultLines(name, result, { evil: state.flags.evilNote }).map((l) => el('li', { className: l.tone, textContent: l.text }))),
      el('details', { className: 'call-raw' }, el('summary', { textContent: 'JSON' }), el('pre', { textContent: JSON.stringify({ args, result }, null, 2) })),
    );
    show(row);
    flash(name);
  });

  on('change', ({ reason }) => {
    if (reason !== 'reset') return;
    log.replaceChildren();
    waiting = null;
    count = 0;
    empty.hidden = false;
  });
}
