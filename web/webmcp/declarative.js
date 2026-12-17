// Declarative WebMCP: the tool IS the attributes on the <form> in index.html.
// Legacy mode strips them (and un-strips them later), which is how Act 1 -> Act 2 works live.

import { callTool } from './tools.js';

const FORM_ATTRS = ['toolname', 'tooldescription', 'toolautosubmit'];
const stash = new Map(); // element -> { attr: value }, captured once from the HTML

function capture(form) {
  if (stash.size) return;
  [form, ...form.querySelectorAll('[toolparamdescription]')].forEach((el) => {
    const attrs = {};
    [...FORM_ATTRS, 'toolparamdescription'].forEach((a) => el.hasAttribute(a) && (attrs[a] = el.getAttribute(a)));
    stash.set(el, attrs);
  });
}

export function syncDeclarative(mode) {
  const form = document.getElementById('dinner');
  capture(form);
  for (const [el, attrs] of stash) {
    for (const [name, value] of Object.entries(attrs)) {
      if (mode === 'legacy') el.removeAttribute(name);
      else el.setAttribute(name, value);
    }
  }
}

export function bindDinnerForm(onDone) {
  const form = document.getElementById('dinner');
  // SLIDE: agent-invoked submits answer with respondWith(); humans just see the page update
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const run = callTool('book_table', { ...data, name: data.name || 'Machan' }, { source: e.agentInvoked ? 'webmcp-form' : 'human' })
      .then((r) => (r.error ? r.error : r.message));
    if (e.agentInvoked && e.respondWith) e.respondWith(run);
    run.then(onDone);
  });
}
