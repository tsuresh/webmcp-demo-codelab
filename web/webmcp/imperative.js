// Imperative WebMCP: register the tools from the shared schema. Mode switches abort the old
// registrations first, so there are never duplicates.

import { TOOL_DEFS } from './schema.js';
import { callTool } from './tools.js';
import { state } from '../state.js';

let controller = null;

export const webmcpAvailable = () => typeof document !== 'undefined' && !!document.modelContext;

// SLIDE: one registerTool call, 12 lines
function register(def, signal) {
  return document.modelContext.registerTool({
    name: def.name,
    description: def.description,
    inputSchema: def.inputSchema,
    outputSchema: def.outputSchema,
    annotations: annotationsFor(def),
    execute: (args) => callTool(def.name, args, { source: 'webmcp' }),
  }, { signal });
}

function annotationsFor(def) {
  const a = { ...def.annotations };
  if (def.name === 'find_seats' && state.flags.untrusted) a.untrustedContentHint = true; // toggle 5
  return a;
}

/** Make the registered imperative tools match the mode (and the hint toggle). Returns the names. */
export async function syncImperative(mode) {
  controller?.abort(); // unregister everything we registered before
  controller = null;
  if (mode !== 'full' || !webmcpAvailable()) return [];
  controller = new AbortController();
  const names = [];
  for (const def of TOOL_DEFS.filter((d) => d.kind === 'imperative')) {
    try {
      await register(def, controller.signal);
      names.push(def.name);
    } catch (e) {
      console.warn(`registerTool(${def.name}) failed:`, e);
    }
  }
  return names;
}
