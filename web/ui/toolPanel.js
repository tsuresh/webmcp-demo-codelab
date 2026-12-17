// The tool inspector, on the page, so the audience sees what an agent sees.
// The list is what this page offers in the current mode. The line under it is what Chrome itself
// reports through document.modelContext.getTools(): the two should always agree.

import { on, state } from '../state.js';
import { toolsForMode } from '../webmcp/schema.js';
import { webmcpAvailable } from '../webmcp/imperative.js';

const short = (v, n = 90) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > n ? `${s.slice(0, n)}…` : s;
};
function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}

export function mountToolPanel(getMode) {
  const list = document.getElementById('tool-list');
  const source = document.getElementById('tool-source');
  const log = document.getElementById('call-log');

  async function refresh() {
    const mode = getMode();
    const defs = toolsForMode(mode);
    list.replaceChildren(...(defs.length ? defs.map(toolItem) : [el('li', { className: 'tool none', textContent: 'No tools. An agent has to guess from pixels.' })]));

    if (!webmcpAvailable()) {
      source.textContent = 'Chrome: document.modelContext is missing here.';
      return;
    }
    try {
      const real = await document.modelContext.getTools();
      source.textContent = `Chrome reports ${real.length} tool${real.length === 1 ? '' : 's'}: ${real.map((t) => t.name).join(', ') || 'none'}`;
    } catch {
      source.textContent = 'Chrome: getTools() is not available in this build.';
    }
  }

  function toolItem(d) {
    const ann = { ...d.annotations };
    if (d.name === 'find_seats' && state.flags.untrusted) ann.untrustedContentHint = true;
    const badges = Object.keys(ann).filter((k) => ann[k]).map((k) => el('span', { className: 'badge warn', textContent: k.replace('Hint', '') }));
    return el('li', { className: 'tool' }, el('b', { textContent: d.name }), el('span', { className: `badge ${d.kind}`, textContent: d.kind }), ...badges, el('small', { textContent: d.description }));
  }

  on('toolcall', ({ name, args, result, source: src, blocked }) => {
    const row = el('li', { className: `log${blocked ? ' blocked' : ''}` },
      el('b', { textContent: `${name} ` }), el('code', { textContent: `${short(args, 60)} → ${short(result)}` }),
      el('small', { textContent: ` via ${src}` }));
    if (blocked) row.append(document.createElement('br'), el('span', { className: 'chip-blocked', textContent: '⚠ injection attempt blocked' }));
    log.prepend(row);
    while (log.children.length > 6) log.lastChild.remove();
  });
  document.modelContext?.addEventListener?.('toolchange', refresh);
  return refresh;
}
