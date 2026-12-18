// The Gemini engine against a fake Live API: session handling and tool routing, not the model itself.
import { beforeEach, expect, test, vi } from 'vitest';

const live = vi.hoisted(() => ({ sessions: [], closeEarly: false }));
vi.mock('@google/genai', () => ({
  Modality: { AUDIO: 'AUDIO' },
  GoogleGenAI: class {
    live = {
      connect: async ({ config, callbacks }) => {
        if (live.closeEarly) { callbacks.onclose({ reason: 'quota' }); throw new Error('quota'); } // what the SDK does
        const s = { config, callbacks, sent: [], replies: [], closed: false,
          sendRealtimeInput: (m) => s.sent.push(m),
          sendToolResponse: (m) => s.replies.push(m),
          close: () => { s.closed = true; callbacks.onclose(); } };
        live.sessions.push(s);
        return s;
      },
    };
  },
}));

import { createGeminiLive, SESSION_RESET } from '../web/voice/geminiLive.js';
import { state } from '../web/state.js';
import { isConfirming } from '../web/webmcp/tools.js';

const getUserMedia = vi.fn();
const played = [];
const fakeMic = () => { const track = { stop: vi.fn() }; return { track, getTracks: () => [track] }; };
const audio = { serverContent: { modelTurn: { parts: [{ inlineData: { data: 'AAAA' + 'AAAA' } }] } } };
beforeEach(() => {
  live.sessions.length = 0;
  live.closeEarly = false;
  getUserMedia.mockReset();
  state.mode = 'full';
  state.reset();
  played.length = 0;
  vi.stubGlobal('AudioContext', class {
    currentTime = 0;
    audioWorklet = { addModule: async () => {} };
    createMediaStreamSource() { return { connect() {} }; }
    createBuffer() { return { duration: 1, copyToChannel() {} }; }
    createBufferSource() { return { connect() {}, stop() {}, start() { played.push(1); } }; }
    close() {}
  });
  vi.stubGlobal('AudioWorkletNode', class { port = {}; });
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ token: 'fake' }) })));
});
const call = (s, name, args) => s.callbacks.onmessage({ toolCall: { functionCalls: [{ id: '1', name, args }] } });

test('typed chat connects without a mic and reuses one session', async () => {
  const g = createGeminiLive({});
  await Promise.all([g.sendText('hello'), g.sendText('two AI seats')]);
  await g.sendText('thanks');
  expect(live.sessions).toHaveLength(1);
  expect(live.sessions[0].sent).toEqual([{ text: 'hello' }, { text: 'two AI seats' }, { text: 'thanks' }]);
  expect(getUserMedia).not.toHaveBeenCalled();
});

test('a tool call runs and its result goes back to the model', async () => {
  const g = createGeminiLive({});
  await g.sendText('table for two at 8');
  const [s] = live.sessions;
  await call(s, 'book_table', { time: '20:00', partySize: 2, name: 'Suresh' });
  expect(s.replies[0].functionResponses[0].response.result.message).toMatch(/Table for 2/);
});

test('a typed no answers the dialog and is not sent to the model', async () => {
  const g = createGeminiLive({});
  await g.sendText('hi');
  const [s] = live.sessions;
  const done = call(s, 'book_table', { time: '20:00', partySize: 10, name: 'Suresh' });
  expect(isConfirming()).toBe(true);
  await g.sendText('no');
  await done;
  expect(s.sent).toEqual([{ text: 'hi' }]);
  expect(s.replies[0].functionResponses[0].response.result.error).toMatch(/said no/);
});

test('after stop, the next message opens a new session with the current tools', async () => {
  const g = createGeminiLive({});
  await g.sendText('hi');
  g.stop();
  expect(live.sessions[0].closed).toBe(true);
  state.mode = 'legacy';
  await g.sendText('again');
  expect(live.sessions).toHaveLength(2);
  expect(live.sessions[0].config.tools).toBeDefined();
  expect(live.sessions[1].config.tools).toBeUndefined();
});

test('a failed connection can be retried', async () => {
  const g = createGeminiLive({});
  fetch.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'nope' }) });
  await expect(g.sendText('hi')).rejects.toThrow('nope');
  await g.sendText('hi');
  expect(live.sessions).toHaveLength(1);
});

test('a denied mic keeps typed chat working', async () => {
  getUserMedia.mockRejectedValue(new Error('denied'));
  const g = createGeminiLive({});
  await expect(g.startMic()).rejects.toThrow('denied');
  await g.sendText('hi');
  expect(live.sessions).toHaveLength(1);
});

test('a socket that closes before opening fails instead of hanging, and can be retried', async () => {
  const g = createGeminiLive({});
  live.closeEarly = true;
  await expect(g.sendText('hi')).rejects.toThrow('quota');
  live.closeEarly = false;
  await g.sendText('hi');
  expect(live.sessions).toHaveLength(1);
});

test('a reset while connecting drops the old message', async () => {
  const g = createGeminiLive({});
  const old = g.sendText('old');
  g.stop();
  await g.sendText('new');
  await expect(old).rejects.toMatchObject({ code: SESSION_RESET });
  expect(live.sessions.flatMap((s) => s.sent)).toEqual([{ text: 'new' }]);
});

test('mic on, off, on while connecting leaves one mic, and off stops it', async () => {
  const mics = [];
  getUserMedia.mockImplementation(async () => { mics.push(fakeMic()); return mics.at(-1); });
  const g = createGeminiLive({});
  const first = g.startMic();
  g.stopMic();
  await Promise.all([first, g.startMic()]);
  g.stopMic();
  expect(mics).toHaveLength(1);
  expect(mics[0].track.stop).toHaveBeenCalled();
});

test('turning the mic off during the permission prompt stops the late stream', async () => {
  const mic = fakeMic();
  let allow;
  getUserMedia.mockReturnValue(new Promise((r) => (allow = r)));
  const g = createGeminiLive({});
  const starting = g.startMic();
  await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalled());
  g.stopMic();
  allow(mic);
  await starting;
  expect(mic.track.stop).toHaveBeenCalled();
});

test('a cut-off reply stays quiet, the next reply plays', async () => {
  const g = createGeminiLive({});
  await g.sendText('hi');
  const [s] = live.sessions;
  await s.callbacks.onmessage(audio);
  g.stopMic();
  await s.callbacks.onmessage(audio);
  expect(played).toHaveLength(1);
  await s.callbacks.onmessage({ serverContent: { turnComplete: true } });
  await s.callbacks.onmessage(audio);
  expect(played).toHaveLength(2);
});

test('an old connection failing after a reset is reported as a reset', async () => {
  const g = createGeminiLive({});
  fetch.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'late 502' }) });
  const old = g.sendText('old');
  g.stop();
  await expect(old).rejects.toMatchObject({ code: SESSION_RESET });
});

test('one spoken yes answers one dialog, not two', async () => {
  const g = createGeminiLive({});
  await g.sendText('hi');
  const [s] = live.sessions;
  const hear = (text) => s.callbacks.onmessage({ serverContent: { inputTranscription: { text } } });
  const args = { time: '20:00', name: 'Suresh' };
  const done = s.callbacks.onmessage({ toolCall: { functionCalls: [
    { id: '1', name: 'book_table', args: { ...args, partySize: 5 } },
    { id: '2', name: 'book_table', args: { ...args, time: '21:00', partySize: 6 } },
  ] } });
  await hear('yes');
  await vi.waitFor(() => expect(isConfirming()).toBe(true));
  await hear(' please');
  expect(isConfirming()).toBe(true);
  await hear(' no');
  await done;
  expect(s.replies[0].functionResponses[1].response.result.error).toMatch(/said no/);
});
