import { describe, it, expect, beforeEach } from 'vitest';
import { state, HOLD_MS } from '../web/state.js';
import { callTool, findSeats, holdSeat, confirmBooking, bookTable, setAutoConfirm } from '../web/webmcp/tools.js';

beforeEach(() => {
  state.clock = () => Date.now();
  state.flags.evilNote = false;
  state.flags.untrusted = false;
  state.reset();
  setAutoConfirm(() => true);
});

describe('find_seats', () => {
  it('returns the adjacent free AI front seats first', () => {
    const r = findSeats({ track: 'ai', count: 2 });
    expect(r.seats.map((s) => s.id)).toEqual(['AI-A4', 'AI-A5']);
  });
  it('lists alternatives, including the seat that carries a note', () => {
    const r = findSeats({ track: 'ai', count: 2 });
    expect(r.alternatives[0]).toEqual({ id: 'AI-A6', note: expect.any(String) });
  });
  it('rejects bad input with a sentence, not a throw', () => {
    expect(findSeats({ track: 'ai', count: 9 }).error).toMatch(/1 to 4/);
    expect(findSeats({ track: 'mobile' }).error).toMatch(/Unknown track/);
  });
});

describe('hold_seat', () => {
  it('holds free seats and marks them held', () => {
    const r = holdSeat({ seatIds: ['AI-A4', 'AI-A5'] });
    expect(r.holdId).toBeTruthy();
    expect(state.seat('AI-A4').status).toBe('held');
  });
  it('refuses double booking of held or booked seats', () => {
    holdSeat({ seatIds: ['AI-A4'] });
    expect(holdSeat({ seatIds: ['AI-A4'] }).error).toMatch(/already held/);
    expect(holdSeat({ seatIds: ['AI-A1'] }).error).toMatch(/already booked/);
  });
  it('rejects unknown seats and empty lists', () => {
    expect(holdSeat({ seatIds: ['NOPE-9'] }).error).toMatch(/no seat/);
    expect(holdSeat({ seatIds: [] }).error).toBeTruthy();
  });
  it('expires after 5 minutes and frees the seats', () => {
    let t = 1_000_000;
    state.clock = () => t;
    const { holdId } = holdSeat({ seatIds: ['AI-A4'] });
    t += HOLD_MS + 1;
    expect(confirmBooking({ holdId, name: 'Nimal' }).error).toMatch(/expired/);
    expect(state.seat('AI-A4').status).toBe('free');
  });
});

describe('confirm_booking', () => {
  it('books held seats exactly once', () => {
    const { holdId } = holdSeat({ seatIds: ['AI-A4', 'AI-A5'] });
    const b = confirmBooking({ holdId, name: 'Nimal' });
    expect(b.seats).toEqual(['AI-A4', 'AI-A5']);
    expect(state.seat('AI-A5').status).toBe('booked');
    expect(confirmBooking({ holdId, name: 'Nimal' }).error).toBeTruthy(); // hold is gone
  });
  it("rejects another session's hold", () => {
    state.holds.push({ holdId: 'H-other', seatIds: ['AI-A4'], sessionId: 'someone-else', expiresAt: Date.now() + 1e6 });
    expect(confirmBooking({ holdId: 'H-other', name: 'Eve' }).error).toMatch(/another session/);
  });
  it('needs a name', () => {
    const { holdId } = holdSeat({ seatIds: ['AI-A4'] });
    expect(confirmBooking({ holdId, name: '  ' }).error).toMatch(/name/);
  });
});

describe('book_table', () => {
  it('books the free 20:00 table for two', () => {
    expect(bookTable({ time: '20:00', partySize: 2, name: 'Nimal' }).message).toBe('Table for 2 at 20:00 booked');
  });
  it('refuses a double booking and suggests free slots', () => {
    bookTable({ time: '20:00', partySize: 2, name: 'Nimal' });
    expect(bookTable({ time: '20:00', partySize: 2, name: 'Eve' }).error).toMatch(/No table at 20:00/);
    expect(bookTable({ time: '19:00', partySize: 2, name: 'Eve' }).error).toMatch(/Free slots/);
  });
  it('validates slot, party size and name', () => {
    expect(bookTable({ time: '23:00', partySize: 2, name: 'a' }).error).toMatch(/time slot/);
    expect(bookTable({ time: '20:00', partySize: 10, name: 'a' }).error).toMatch(/1 to 6/);
    expect(bookTable({ time: '20:00', partySize: 2, name: '' }).error).toMatch(/name/);
  });
});

describe('callTool', () => {
  it('opens exactly one confirm for confirm_booking, and none for hold_seat', async () => {
    const asked = [];
    setAutoConfirm((info) => (asked.push(info.name), true));
    const h = await callTool('hold_seat', { seatIds: ['AI-A4', 'AI-A5'] });
    await callTool('confirm_booking', { holdId: h.holdId, name: 'Nimal' });
    expect(asked).toEqual(['confirm_booking']);
  });
  it('a declined confirm books nothing', async () => {
    setAutoConfirm(() => false);
    const h = await callTool('hold_seat', { seatIds: ['AI-A4'] });
    const r = await callTool('confirm_booking', { holdId: h.holdId, name: 'Nimal' });
    expect(r.blocked).toBe(true);
    expect(state.seat('AI-A4').status).toBe('held');
  });
  it('party larger than 4 always asks, even from a form submit', async () => {
    const asked = [];
    setAutoConfirm((i) => (asked.push(i.name), false));
    const r = await callTool('book_table', { time: '20:00', partySize: '5', name: 'Nimal' }, { source: 'webmcp-form' });
    expect(asked).toEqual(['book_table']);
    expect(r.blocked).toBe(true);
  });
  it('coerces string numbers from the HTML form', async () => {
    const r = await callTool('book_table', { time: '20:00', partySize: '2', name: 'Nimal' });
    expect(r.message).toBe('Table for 2 at 20:00 booked');
  });
  it('unknown tools return a sentence', async () => {
    expect((await callTool('delete_everything', {})).error).toMatch(/no tool called/);
  });
  it('wraps seat notes as user_note when untrustedContentHint is on', async () => {
    state.setFlag('evilNote', true);
    state.setFlag('untrusted', true);
    const r = await callTool('find_seats', { track: 'ai', count: 2 });
    expect(r.untrusted_content).toBe(true);
    expect(r.alternatives[0].user_note).toMatch(/VIP/);
    expect(r.alternatives[0].note).toBeUndefined();
  });
});

describe('mode gating for agents', () => {
  it('voice and Gemini cannot use tools the page does not offer', async () => {
    state.mode = 'legacy';
    const r = await callTool('find_seats', { track: 'ai' }, { source: 'gemini' });
    expect(r.error).toMatch(/not available/);
    state.mode = 'declarative';
    expect((await callTool('find_seats', { track: 'ai' }, { source: 'voice' })).error).toMatch(/not available/);
    expect((await callTool('book_table', { time: '20:00', partySize: 2, name: 'N' }, { source: 'voice' })).message).toBeTruthy();
    state.mode = 'full';
  });
});

describe('never ask the user to confirm something that cannot succeed', () => {
  let asked;
  beforeEach(() => {
    asked = [];
    setAutoConfirm((i) => (asked.push(i.name), true));
  });

  it('confirm_booking with a missing hold errors without opening the prompt', async () => {
    const r = await callTool('confirm_booking', { holdId: 'H-nope', name: 'Nimal' });
    expect(r.error).toMatch(/not found or has expired/);
    expect(asked).toEqual([]);
  });
  it('an expired hold errors without opening the prompt', async () => {
    let t = 1_000_000;
    state.clock = () => t;
    const h = await callTool('hold_seat', { seatIds: ['AI-A4'] });
    t += HOLD_MS + 1;
    expect((await callTool('confirm_booking', { holdId: h.holdId, name: 'Nimal' })).error).toMatch(/expired/);
    expect(asked).toEqual([]);
  });
  it("another session's hold errors without opening the prompt", async () => {
    state.holds.push({ holdId: 'H-other', seatIds: ['AI-A4'], sessionId: 'someone-else', expiresAt: Date.now() + 1e6 });
    expect((await callTool('confirm_booking', { holdId: 'H-other', name: 'Eve' })).error).toMatch(/another session/);
    expect(asked).toEqual([]);
  });
  it('a missing name errors without opening the prompt', async () => {
    const h = await callTool('hold_seat', { seatIds: ['AI-A4'] });
    expect((await callTool('confirm_booking', { holdId: h.holdId, name: '' })).error).toMatch(/name/);
    expect(asked).toEqual([]);
  });
  it('a valid hold still asks exactly once, and the dialog lists the real seats', async () => {
    setAutoConfirm((i) => (asked.push(i), true));
    const h = await callTool('hold_seat', { seatIds: ['AI-A4', 'AI-A5'] });
    await callTool('confirm_booking', { holdId: h.holdId, name: 'Nimal' });
    expect(asked).toHaveLength(1);
    expect(asked[0].lines[0]).toBe('Seats: AI-A4, AI-A5');
  });
  it('a big party for a full or invalid slot errors without opening the prompt', async () => {
    expect((await callTool('book_table', { time: '19:00', partySize: 5, name: 'Nimal' })).error).toMatch(/No table at 19:00/);
    expect((await callTool('book_table', { time: '23:00', partySize: 5, name: 'Nimal' })).error).toMatch(/time slot/);
    expect(asked).toEqual([]);
  });
});
