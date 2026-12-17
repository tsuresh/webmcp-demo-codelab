// ONE schema file. WebMCP (imperative + declarative) and Gemini function declarations
// are all generated from TOOL_DEFS, so the two can never drift apart.

const idList = { type: 'array', items: { type: 'string' } };

export const TOOL_DEFS = [
  {
    name: 'find_seats',
    kind: 'imperative',
    description:
      'Find free codelab seats in a track (ai, web or cloud). Returns adjacent seats near the front first, ' +
      'plus a few alternatives. Always call this before hold_seat.',
    inputSchema: {
      type: 'object',
      properties: {
        track: { type: 'string', enum: ['ai', 'web', 'cloud'], description: 'Codelab track' },
        count: { type: 'integer', minimum: 1, maximum: 4, description: 'How many seats (1 to 4)' },
        nearFront: { type: 'boolean', description: 'Prefer the front rows' },
      },
      required: ['track'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        seats: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' } } } },
        alternatives: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' } } } },
        error: { type: 'string' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'hold_seat',
    kind: 'imperative',
    description: 'Hold seats for 5 minutes. Takes seat ids returned by find_seats. Returns a holdId for confirm_booking.',
    inputSchema: {
      type: 'object',
      properties: { seatIds: { ...idList, description: 'Seat ids such as AI-A4' } },
      required: ['seatIds'],
    },
    outputSchema: {
      type: 'object',
      properties: { holdId: { type: 'string' }, expiresAt: { type: 'string' }, error: { type: 'string' } },
    },
    annotations: {},
  },
  {
    name: 'confirm_booking',
    kind: 'imperative',
    description:
      'Turn a hold into a booking. Read the seats back and get a spoken yes first. ' +
      'The page also asks the user to confirm, and that cannot be skipped.',
    inputSchema: {
      type: 'object',
      properties: {
        holdId: { type: 'string', description: 'holdId from hold_seat' },
        name: { type: 'string', description: 'Name for the booking' },
      },
      required: ['holdId', 'name'],
    },
    outputSchema: {
      type: 'object',
      properties: { bookingId: { type: 'string' }, seats: idList, error: { type: 'string' } },
    },
    annotations: { consequentialHint: true },
  },
  {
    name: 'book_table',
    kind: 'declarative', // lives on the <form> in index.html; kept here so Gemini gets the same schema
    description: 'Book a dinner table for the signed-in user',
    inputSchema: {
      type: 'object',
      properties: {
        time: { type: 'string', enum: ['19:00', '19:30', '20:00', '20:30', '21:00'], description: 'Time slot, 24h, e.g. 20:00' },
        partySize: { type: 'integer', minimum: 1, maximum: 6, description: 'Number of people' },
        name: { type: 'string', description: 'Name for the booking' },
      },
      required: ['time', 'partySize', 'name'],
    },
    outputSchema: {
      type: 'object',
      properties: { message: { type: 'string' }, error: { type: 'string' } },
    },
    annotations: {},
  },
];

export const defByName = (name) => TOOL_DEFS.find((d) => d.name === name);
export const isKnownTool = (name) => !!defByName(name);

/** Which tools exist in which mode. */
export function toolsForMode(mode) {
  if (mode === 'full') return TOOL_DEFS;
  if (mode === 'declarative') return TOOL_DEFS.filter((d) => d.kind === 'declarative');
  return [];
}

// ---- Gemini Live function declarations, generated from the same schema ----

const GEMINI_KEYS = new Set(['type', 'description', 'enum', 'items', 'properties', 'required', 'minimum', 'maximum']);

function toGemini(schema) {
  if (Array.isArray(schema)) return schema.map(toGemini);
  if (!schema || typeof schema !== 'object') return schema;
  const out = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === 'properties') {
      out.properties = Object.fromEntries(Object.entries(v).map(([p, s]) => [p, toGemini(s)]));
    } else if (GEMINI_KEYS.has(k)) {
      out[k] = k === 'type' ? String(v).toUpperCase() : toGemini(v);
    }
  }
  return out;
}

export const geminiFunctionDeclarations = (mode = 'full') =>
  toolsForMode(mode).map((d) => ({ name: d.name, description: d.description, parameters: toGemini(d.inputSchema) }));

/** Fields coerced to integers when they arrive as strings (the HTML form sends strings). */
export function coerceArgs(name, args = {}) {
  const def = defByName(name);
  if (!def) return args;
  const out = { ...args };
  for (const [key, spec] of Object.entries(def.inputSchema.properties)) {
    if (spec.type === 'integer' && typeof out[key] === 'string' && out[key].trim() !== '') out[key] = Number(out[key]);
    if (spec.type === 'boolean' && typeof out[key] === 'string') out[key] = out[key] === 'true';
  }
  return out;
}
