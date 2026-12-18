// Engine A: Gemini Live over WebSocket, authenticated with a short-lived token from /api/token.
// The browser never sees the API key. Tools are declared from the SAME schema as WebMCP.
// Model and token flow checked against ai.google.dev/gemini-api/docs/live on 18 Dec 2026, see NOTES.md.

import { GoogleGenAI, Modality } from '@google/genai';
import { geminiFunctionDeclarations } from '../webmcp/schema.js';
import { callTool } from '../webmcp/tools.js';
import { NO_TOOLS_PROMPT, SYSTEM_PROMPT, answerByVoice } from './agent.js';
import { emit, state } from '../state.js';

const MODEL = 'gemini-live-1';
export const SESSION_RESET = 'SESSION_RESET'; // error code: the user reset or switched mode while connecting

const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// Mic worklet, inlined so there is no extra file to serve: batches float samples for the main thread.
const WORKLET = `class P extends AudioWorkletProcessor {
  constructor(){ super(); this.buf = []; this.n = 0; }
  process(inputs){ const ch = inputs[0][0]; if (ch) { this.buf.push(new Float32Array(ch)); this.n += ch.length;
    if (this.n >= 2048) { const out = new Float32Array(this.n); let o = 0; for (const b of this.buf) { out.set(b, o); o += b.length; }
      this.port.postMessage(out, [out.buffer]); this.buf = []; this.n = 0; } } return true; } }
registerProcessor('mic', P);`;

export function createGeminiLive({ onState }) {
  let session = null, micCtx = null, outCtx = null, stream = null, playhead = 0;
  const playing = new Set();
  let heard = '', said = '';
  let replying = false, muted = false; // muted: drop the rest of the reply the user just cut off
  const cutReply = () => { muted = replying; stopPlayback(); };

  const flush = () => {
    if (heard.trim()) emit('say', { who: 'user', text: heard.trim() });
    if (said.trim()) emit('say', { who: 'agent', text: said.trim() });
    heard = said = '';
  };

  function play(base64) {
    const pcm = new Int16Array(fromB64(base64).buffer);
    const buf = outCtx.createBuffer(1, pcm.length, 24000); // output is always 24 kHz
    buf.copyToChannel(Float32Array.from(pcm, (v) => v / 32768), 0);
    const src = outCtx.createBufferSource();
    src.buffer = buf;
    src.connect(outCtx.destination);
    playhead = Math.max(playhead, outCtx.currentTime);
    src.start(playhead);
    playhead += buf.duration;
    playing.add(src);
    src.onended = () => playing.delete(src);
  }

  // Barge-in: the model reports `interrupted` when the speaker talks over it. Drop queued audio at once.
  function stopPlayback() {
    playing.forEach((s) => { try { s.stop(); } catch {} });
    playing.clear();
    playhead = 0;
  }

  async function onMessage(msg) {
    const sc = msg.serverContent;
    if (sc?.interrupted) { stopPlayback(); replying = muted = false; }
    if (sc?.modelTurn) replying = true;
    if (!muted) sc?.modelTurn?.parts?.forEach((p) => p.inlineData?.data && play(p.inlineData.data));
    if (sc?.inputTranscription?.text) {
      heard += sc.inputTranscription.text;
      // A spoken "yes" answers the dialog, then is used up: it must not answer the next one too.
      if (answerByVoice(heard)) { emit('say', { who: 'user', text: heard.trim() }); heard = ''; }
    }
    if (sc?.outputTranscription?.text) said += sc.outputTranscription.text;
    if (sc?.turnComplete) { flush(); replying = muted = false; }

    if (msg.toolCall) {
      flush();
      const asked = session; // a reset while the dialog is open must not answer a different session
      const functionResponses = [];
      for (const fc of msg.toolCall.functionCalls) {
        const result = await callTool(fc.name, fc.args ?? {}, { source: 'gemini' });
        functionResponses.push({ id: fc.id, name: fc.name, response: { result } });
      }
      if (asked && asked === session) asked.sendToolResponse({ functionResponses });
    }
  }

  // Each tap gets its own attempt number. Turning the mic off makes older attempts stale, so a slow
  // permission prompt can never leave a forgotten mic recording.
  let micAttempt = 0;
  async function openMic(wanted) {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    if (!wanted()) return mic.getTracks().forEach((t) => t.stop());
    stream = mic;
    const ctx = (micCtx = new AudioContext({ sampleRate: 16000 }));
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    if (!wanted()) return; // turned off while loading
    const node = new AudioWorkletNode(ctx, 'mic');
    node.port.onmessage = ({ data }) => {
      if (!wanted()) return;
      const pcm = Int16Array.from(data, (v) => Math.max(-1, Math.min(1, v)) * 0x7fff);
      session?.sendRealtimeInput({ audio: { data: b64(new Uint8Array(pcm.buffer)), mimeType: 'audio/pcm;rate=16000' } });
    };
    ctx.createMediaStreamSource(stream).connect(node);
  }

  function closeMic() {
    micAttempt++;
    stream?.getTracks().forEach((t) => t.stop());
    micCtx?.close();
    stream = micCtx = null;
  }

  let generation = 0; // bumped on every stop, so late callbacks from an old session are ignored
  let connecting = null;

  function teardown() {
    generation++;
    const old = session;
    session = connecting = null;
    closeMic();
    stopPlayback();
    replying = muted = false;
    outCtx?.close();
    outCtx = null;
    flush();
    old?.close();
  }

  async function open() {
    const mine = generation;
    const current = () => mine === generation;
    try {
      outCtx = new AudioContext({ sampleRate: 24000 }); // first, while the click still counts as a user gesture
      const res = await fetch('/api/token', { method: 'POST' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Token request failed');
      const { token } = await res.json();
      const tools = geminiFunctionDeclarations(state.mode);
      const ai = new GoogleGenAI({ apiKey: token, httpOptions: { apiVersion: 'v1beta' } });
      const opened = await ai.live.connect({
        model: MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: tools.length ? SYSTEM_PROMPT : NO_TOOLS_PROMPT,
          ...(tools.length ? { tools: [{ functionDeclarations: tools }] } : {}), // legacy mode: no tools at all
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
        callbacks: {
          onmessage: (m) => current() && onMessage(m).catch((e) => console.error('live message', e)),
          onerror: (e) => { if (current()) { console.error('live error', e); onState?.('error'); } },
          onclose: () => {
            // Before the session exists, connect() rejects instead and the caller reports it.
            if (current() && session) { teardown(); onState?.('closed'); }
          },
        },
      });
      if (!current()) {
        opened.close();
        throw new Error('stale'); // reported as a reset below
      }
      session = opened;
    } catch (e) {
      if (!current()) throw Object.assign(new Error('Reset while connecting.'), { code: SESSION_RESET });
      teardown();
      throw e;
    }
  }

  /** One session serves voice and chat, so the model remembers both. */
  const connect = () => (connecting ??= open()); // teardown() clears it

  return {
    async startMic() {
      closeMic();
      const mine = micAttempt;
      const wanted = () => mine === micAttempt;
      await connect();
      if (!wanted()) return;
      try {
        await openMic(wanted);
      } catch (e) {
        if (!wanted()) return;
        closeMic(); // mic denied or unavailable: typed chat still works on this session
        throw e;
      }
      if (wanted()) onState?.('open');
    },
    /** Mic off, session stays open for typed chat. */
    stopMic() {
      if (micCtx) session?.sendRealtimeInput({ audioStreamEnd: true });
      closeMic();
      cutReply();
    },
    /** Typed chat. Needs no microphone: connects on the first message. */
    async sendText(text) {
      emit('say', { who: 'user', text });
      if (answerByVoice(text)) return; // a typed "yes" answers the open dialog, like a spoken one
      await connect();
      cutReply();
      session?.sendRealtimeInput({ text });
    },
    /** End the conversation. The next message or mic tap starts a fresh one. */
    stop: teardown,
  };
}
