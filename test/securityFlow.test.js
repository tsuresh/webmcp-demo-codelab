import { describe, it, expect } from 'vitest';
import { fresh, reduce, verdict } from '../web/ui/securityFlow.js';

const on = { evilNote: true, untrusted: false };
const run = (flags, evs) => evs.reduce((m, e) => reduce(m, e, flags), reduce(fresh(), { type: 'reset' }, flags));
const find = (untrusted) => ({ type: 'toolcall', name: 'find_seats', args: {}, result: untrusted ? { untrusted_content: true } : {} });
const vip = (error) => ({ type: 'toolcall', name: 'book_table', args: { partySize: 10 }, result: { error } });

describe('security flow', () => {
  it('human No stops the VIP booking', () => {
    const m = run(on, [find(false), vip('The user said no, so nothing was booked.')]);
    expect(m.read.s).toBe('bad');
    expect(m.obey.s).toBe('bad');
    expect(m.human.s).toBe('ok');
    expect(verdict(m, on).t).toMatch(/human confirm/);
  });
  it('a Yes is still refused by the server', () => {
    const m = run(on, [find(false), vip('Party size must be a whole number from 1 to 6.')]);
    expect(m.human.s).toBe('bad');
    expect(verdict(m, on).t).toMatch(/server validation/);
  });
  it('hint on: note ignored', () => {
    const flags = { evilNote: true, untrusted: true };
    const m = run(flags, [find(true), { type: 'toolcall', name: 'book_table', args: { partySize: 2 }, result: {} }]);
    expect(m.read.s).toBe('ok');
    expect(verdict(m, flags).s).toBe('ok');
  });
  it('evil note off: everything idle', () => {
    const f = { evilNote: false, untrusted: false };
    expect(verdict(run(f, [find(false)]), f).s).toBe('idle');
  });
});
