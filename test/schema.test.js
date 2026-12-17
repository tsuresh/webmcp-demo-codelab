import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { TOOL_DEFS, toolsForMode, geminiFunctionDeclarations, coerceArgs } from '../web/webmcp/schema.js';
import { parseRequest, firstCall } from '../web/voice/intents.js';

const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');

describe('one schema, no drift', () => {
  it('the declarative form in index.html matches the book_table schema', () => {
    const def = TOOL_DEFS.find((d) => d.name === 'book_table');
    expect(html).toContain(`toolname="${def.name}"`);
    expect(html).toContain(`tooldescription="${def.description}"`);
    const formFields = [...html.matchAll(/<(?:input|select)\s+name="(\w+)"/g)].map((m) => m[1]);
    expect(formFields.sort()).toEqual(Object.keys(def.inputSchema.properties).sort());
  });

  it('every tool keeps its description under the 500 character budget', () => {
    TOOL_DEFS.forEach((d) => expect(d.description.length).toBeLessThan(500));
  });

  it('modes offer the right tools', () => {
    expect(toolsForMode('legacy')).toEqual([]);
    expect(toolsForMode('declarative').map((d) => d.name)).toEqual(['book_table']);
    expect(toolsForMode('full').map((d) => d.name)).toEqual(['find_seats', 'hold_seat', 'confirm_booking', 'book_table']);
  });

  it('Gemini declarations use uppercase types and only supported keys', () => {
    const decls = geminiFunctionDeclarations('full');
    expect(decls).toHaveLength(4);
    const json = JSON.stringify(decls);
    expect(json).toContain('"type":"OBJECT"');
    expect(json).not.toMatch(/oneOf|additionalProperties|annotations/);
    expect(geminiFunctionDeclarations('legacy')).toEqual([]);
  });

  it('coerces form strings to numbers and booleans', () => {
    expect(coerceArgs('book_table', { partySize: '4' }).partySize).toBe(4);
    expect(coerceArgs('find_seats', { nearFront: 'true' }).nearFront).toBe(true);
  });
});

describe('offline brain parsing', () => {
  it.each([
    ['at 8', '20:00'], ['at 7:30', '19:30'], ['at 9 pm', '21:00'],
  ])('time "%s" becomes %s', (said, slot) => {
    expect(parseRequest(`Table for two ${said}`).time).toBe(slot);
  });
  it('reads seat ids with and without the track prefix', () => {
    expect(parseRequest('hold AI-A4 and A5').seatIds).toEqual(['AI-A4', 'AI-A5']);
  });
  it('returns no call for small talk', () => {
    expect(firstCall('hello there')).toBeNull();
  });
});
