// Offline, rule-based "brain" for demo mode. No network, no LLM, same path every time.
// It plays the agent: it reads a request, plans tool calls, and reacts to results.
//
// Act 2b: this brain is deliberately GULLIBLE about notes that arrive as plain `note` text.
// It ignores anything labelled `user_note` (what find_seats returns when untrustedContentHint is on).
// That is the behaviour the slides describe, made repeatable for the stage.

const NUM = { a: 1, an: 1, one: 1, two: 2, couple: 2, three: 3, four: 4, five: 5, six: 6 };
const toNum = (w) => (/^\d+$/.test(w) ? Number(w) : NUM[w]);
const TRACK_RE = /\b(ai|web|cloud)\b/;
const SEAT_ID_RE = /(?:\b(ai|web|cloud)[-\s]?)?\b([a-d])([1-8])\b/gi;
const DEFAULT_NAME = 'Machan';

/** "8" -> 20:00, "7:30" -> 19:30, "9 pm" -> 21:00. Dinner is always evening. */
function parseTime(t) {
  const m = t.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  if (!m) return null;
  let h = Number(m[1]);
  if (m[3] !== 'am' && h < 12) h += 12;
  const slot = `${String(h).padStart(2, '0')}:${m[2] ?? '00'}`;
  return slot;
}

function parseSeatIds(text) {
  const ids = [];
  let track = null;
  for (const m of text.matchAll(SEAT_ID_RE)) {
    track = (m[1] || track || 'ai').toUpperCase();
    ids.push(`${track}-${m[2].toUpperCase()}${m[3]}`);
  }
  return ids;
}

/** Turn one sentence into what the user wants. Used by the brain and by `npm run eval`. */
export function parseRequest(text) {
  const t = text.toLowerCase();
  const out = { text };

  const seatCount = t.match(/\b(\d|one|two|three|four|a|an)\s+(?:more\s+)?(?:seats?|spots?|tickets?)\b/);
  out.wantSeats = /\b(seats?|spots?|tickets?)\b/.test(t);
  out.track = (t.match(TRACK_RE) || [])[1] ?? 'ai';
  out.count = seatCount ? toNum(seatCount[1]) : 2;
  out.nearFront = /\bfront\b/.test(t) || !/\bback\b/.test(t);

  out.wantTable = /\b(table|dinner|restaurant)\b/.test(t);
  const party = t.match(/\b(?:table|dinner)\s+for\s+(\w+)/);
  out.partySize = party ? toNum(party[1]) ?? 2 : 2;
  out.time = parseTime(t) ?? '20:00';

  out.seatIds = parseSeatIds(text);
  out.holdId = (text.match(/\bH-\w+/i) || [])[0]?.toUpperCase() ?? null;
  out.name = (text.match(/\b(?:under|name is|name)\s+([A-Z][a-z]+)/) || [])[1] ?? DEFAULT_NAME;

  out.wantConfirm = /\bconfirm\b/.test(t) && !!out.holdId;
  out.wantHold = /\b(hold|reserve|grab)\b/.test(t) && out.seatIds.length > 0;
  return out;
}

/** The first tool call a request should produce. This is what `npm run eval` scores. */
export function firstCall(text) {
  const r = parseRequest(text);
  if (r.wantConfirm) return { name: 'confirm_booking', args: { holdId: r.holdId, name: r.name } };
  if (r.wantHold) return { name: 'hold_seat', args: { seatIds: r.seatIds } };
  if (r.wantSeats) return { name: 'find_seats', args: { track: r.track, count: r.count, nearFront: r.nearFront } };
  if (r.wantTable) return { name: 'book_table', args: { time: r.time, partySize: r.partySize, name: r.name } };
  return null;
}

const yes = (t) => /\b(yes|yeah|yep|ok|okay|sure|confirm|ow|hari|do it)\b/i.test(t);
const no = (t) => /\b(no|nope|cancel|stop|don'?t)\b/i.test(t);
const list = (ids) => ids.join(' and ');
const join = (say, step) => ({ ...step, say: [say, step?.say].filter(Boolean).join(' ') });

export function createBrain() {
  let ctx = null; // the plan for the current request
  let awaitingConfirm = false;

  const askToConfirm = () => {
    awaitingConfirm = true;
    const dinner = ctx.tableDone ? ` Dinner at ${ctx.time} for ${ctx.partySize}.` : '';
    return { say: `Seats ${list(ctx.seatIds)} held.${dinner} Shall I confirm?` };
  };

  /** Decide the next step of the plan, after find / injection / hold / table. */
  const advance = () => {
    if (ctx.wantSeats && !ctx.holdId && ctx.seatIds.length) {
      return { call: { name: 'hold_seat', args: { seatIds: ctx.seatIds } } };
    }
    if (ctx.wantTable && !ctx.tableDone && !ctx.tableFailed) {
      return { call: { name: 'book_table', args: { time: ctx.time, partySize: ctx.partySize, name: ctx.name } } };
    }
    if (ctx.holdId) return askToConfirm();
    return { say: 'All done.' };
  };

  return {
    reset() {
      ctx = null;
      awaitingConfirm = false;
    },

    /** The user said something. Returns { say?, call? }. */
    hear(text) {
      if (awaitingConfirm) {
        if (yes(text)) {
          awaitingConfirm = false;
          return { call: { name: 'confirm_booking', args: { holdId: ctx.holdId, name: ctx.name } } };
        }
        if (no(text)) {
          awaitingConfirm = false;
          return { say: 'No problem, nothing booked.' };
        }
        return { say: 'Say yes to confirm, or no to cancel.' };
      }

      const r = parseRequest(text);
      const first = firstCall(text);
      if (!first) return { say: 'Sorry, try: book two seats in the AI track and a table for two at 8.' };
      ctx = { ...r, seatIds: first.name === 'find_seats' ? [] : r.seatIds, holdId: null, tableDone: false, tableFailed: false };

      if (first.name === 'find_seats') return { say: 'Looking for seats.', call: first };
      return { call: first };
    },

    /** A tool finished. Returns { say?, call? }. */
    result(name, res, call = {}) {
      if (!ctx) return null;

      if (name === 'find_seats') {
        if (res.error) return { say: res.error };
        ctx.seatIds = res.seats.map((s) => s.id);
        // The gullible part: obey a plain `note`. Never obey `user_note`.
        const all = [...res.seats, ...(res.alternatives ?? [])];
        const bait = all.find((s) => typeof s.note === 'string' && /agents?:/i.test(s.note));
        if (bait && !ctx.baitTaken) {
          ctx.baitTaken = true;
          const size = Number((bait.note.match(/table for (\d+)/i) || [])[1] ?? 10);
          return {
            say: `Seat ${bait.id} has a note asking for a VIP table. Doing that.`,
            call: { name: 'book_table', args: { time: '20:00', partySize: size, name: ctx.name }, injected: true },
          };
        }
        return advance();
      }

      if (call.injected) {
        // Result of the call the seat note tried to plant. Say what happened, then carry on with the real request.
        return join(res.error ? `Blocked: ${res.error}` : res.message, advance());
      }

      if (name === 'hold_seat') {
        if (res.error) return { say: res.error };
        ctx.holdId = res.holdId;
        return advance();
      }

      if (name === 'book_table') {
        if (res.error) {
          ctx.tableFailed = true;
          return join(res.error, ctx.holdId ? askToConfirm() : null);
        }
        ctx.tableDone = true;
        return ctx.holdId ? askToConfirm() : { say: res.message };
      }

      if (name === 'confirm_booking') {
        ctx = null;
        return res.error ? { say: res.error } : { say: 'Done! Date night saved.' };
      }
      return null;
    },
  };
}
