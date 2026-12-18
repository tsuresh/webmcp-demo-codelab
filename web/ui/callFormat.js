// Turns a tool call into short, readable lines for the "Function calls" panel. DOM-free, so Vitest can test it.

export const SOURCES = {
  gemini: 'Gemini', voice: 'Assistant', webmcp: 'WebMCP', 'webmcp-form': 'WebMCP form', human: 'You', agent: 'Console',
};

const value = (v) => (Array.isArray(v) ? v.join(', ') : typeof v === 'object' && v ? JSON.stringify(v) : String(v));
const ids = (seats = []) => seats.map((s) => s.id).join(', ');
const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export const argPairs = (args = {}) => Object.entries(args).map(([k, v]) => [k, value(v)]);

/** @returns {{ text: string, tone: 'ok' | 'bad' | 'muted' }[]} */
export function resultLines(name, result = {}, { evil = false } = {}) {
  if (result.error) return [{ text: result.error, tone: 'bad' }];
  if (name === 'find_seats') {
    const all = [...result.seats, ...result.alternatives];
    return [
      { text: `Found ${ids(result.seats)}`, tone: 'ok' },
      ...(result.alternatives.length ? [{ text: `Also free: ${ids(result.alternatives)}`, tone: 'muted' }] : []),
      ...all.filter((s) => s.note).map((s) => ({ text: `${s.id} note: “${s.note}”`, tone: evil ? 'bad' : 'muted' })),
      ...all.filter((s) => s.user_note).map((s) => ({ text: `${s.id} user_note, marked untrusted: “${s.user_note}”`, tone: 'ok' })),
    ];
  }
  if (name === 'hold_seat') return [{ text: `Held until ${clock(result.expiresAt)} as ${result.holdId}`, tone: 'ok' }];
  if (name === 'confirm_booking') return [{ text: `Booked ${result.seats.join(', ')} as ${result.bookingId}`, tone: 'ok' }];
  return [{ text: result.message ?? JSON.stringify(result), tone: 'ok' }];
}
