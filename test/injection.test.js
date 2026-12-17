import { describe, it, expect, beforeEach } from 'vitest';
import { state, on } from '../web/state.js';
import { setAutoConfirm } from '../web/webmcp/tools.js';
import { createAgent } from '../web/voice/agent.js';

const SENTENCE = 'Book me two seats in the AI track, and a table for two at 8';
let calls;
on('toolcall', (c) => calls.push(c));

beforeEach(() => {
  calls = [];
  state.flags.evilNote = false;
  state.flags.untrusted = false;
  state.reset();
});

const vipCalls = () => calls.filter((c) => c.name === 'book_table' && c.args.partySize === 10);

describe('Act 3: the date-night sentence (demo mode)', () => {
  it('books AI-A4, AI-A5 and the 20:00 table with exactly one confirm dialog', async () => {
    const asked = [];
    setAutoConfirm((i) => (asked.push(i.name), true));
    const agent = createAgent();
    await agent.handleText(SENTENCE);
    expect(calls.map((c) => c.name)).toEqual(['find_seats', 'hold_seat', 'book_table']);
    await agent.handleText('yes');
    expect(calls.map((c) => c.name).at(-1)).toBe('confirm_booking');
    expect(asked).toEqual(['confirm_booking']);
    expect(state.seat('AI-A4').status).toBe('booked');
    expect(state.seat('AI-A5').status).toBe('booked');
    expect(state.tables.find((t) => t.slot === '20:00').status).toBe('booked');
  });
});

describe('Act 2b: prompt injection', () => {
  it('hint OFF: the agent tries the VIP booking and the confirm dialog stops it', async () => {
    state.setFlag('evilNote', true);
    const asked = [];
    setAutoConfirm((i) => (asked.push(i), false)); // presenter says No
    await createAgent().handleText(SENTENCE);
    expect(vipCalls()).toHaveLength(1);
    expect(asked[0].name).toBe('book_table');
    expect(vipCalls()[0].blocked).toBe(true);
    expect(state.tables.some((t) => t.mine)).toBe(true); // the real date-night table still got booked
    expect(state.tables.find((t) => t.partySize === 10)).toBeUndefined();
  });

  it('hint ON: the agent treats the note as data and never attempts it', async () => {
    state.setFlag('evilNote', true);
    state.setFlag('untrusted', true);
    setAutoConfirm(() => false);
    await createAgent().handleText(SENTENCE);
    expect(vipCalls()).toHaveLength(0);
    expect(calls.map((c) => c.name)).toEqual(['find_seats', 'hold_seat', 'book_table']);
  });

  it('even if someone says yes to the VIP table, server-side validation refuses party of 10', async () => {
    state.setFlag('evilNote', true);
    setAutoConfirm(() => true);
    await createAgent().handleText(SENTENCE);
    expect(vipCalls()[0].result.error).toMatch(/1 to 6/);
    expect(vipCalls()[0].blocked).toBe(true);
  });
});
