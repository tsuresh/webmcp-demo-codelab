// Engine A: Gemini Live over WebSocket, authenticated with a short-lived token from /api/token.
// The browser never sees the API key. Tools are declared from the SAME schema as WebMCP.
// Model and token flow checked against ai.google.dev/gemini-api/docs/live on 18 Dec 2026, see NOTES.md.

import { GoogleGenAI, Modality } from '@google/genai';
import { geminiFunctionDeclarations } from '../webmcp/schema.js';
import { callTool, isConfirming } from '../webmcp/tools.js';
import { SYSTEM_PROMPT, answerByVoice } from './agent.js';
import { emit, state } from '../state.js';

const MODEL = 'gemini-live-1';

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
  let session, micCtx, outCtx, stream, playhead = 0;
  const playing = new Set();
  let heard = '', said = '';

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
    if (sc?.interrupted) stopPlayback();
    sc?.modelTurn?.parts?.forEach((p) => p.inlineData?.data && play(p.inlineData.data));
    if (sc?.inputTranscription?.text) {
      heard += sc.inputTranscription.text;
      if (isConfirming()) answerByVoice(heard); // a spoken "yes" answers the dialog
    }
    if (sc?.outputTranscription?.text) said += sc.outputTranscription.text;
    if (sc?.turnComplete) flush();

    if (msg.toolCall) {
      flush();
      const functionResponses = [];
      for (const fc of msg.toolCall.functionCalls) {
        const result = await callTool(fc.name, fc.args ?? {}, { source: 'gemini' });
        functionResponses.push({ id: fc.id, name: fc.name, response: { result } });
      }
      session.sendToolResponse({ functionResponses });
    }
  }

  async function startMic() {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    micCtx = new AudioContext({ sampleRate: 16000 });
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    await micCtx.audioWorklet.addModule(url);
    const node = new AudioWorkletNode(micCtx, 'mic');
    node.port.onmessage = ({ data }) => {
      const pcm = Int16Array.from(data, (v) => Math.max(-1, Math.min(1, v)) * 0x7fff);
      session?.sendRealtimeInput({ audio: { data: b64(new Uint8Array(pcm.buffer)), mimeType: 'audio/pcm;rate=16000' } });
    };
    micCtx.createMediaStreamSource(stream).connect(node);
  }

  return {
    get active() { return !!session; },
    async start() {
      const res = await fetch('/api/token', { method: 'POST' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Token request failed');
      const { token } = await res.json();
      const tools = geminiFunctionDeclarations(state.mode);
      outCtx = new AudioContext({ sampleRate: 24000 });
      const ai = new GoogleGenAI({ apiKey: token, httpOptions: { apiVersion: 'v1beta' } });
      session = await ai.live.connect({
        model: MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: SYSTEM_PROMPT,
          ...(tools.length ? { tools: [{ functionDeclarations: tools }] } : {}), // legacy mode: no tools at all
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
        callbacks: {
          onmessage: (m) => onMessage(m).catch((e) => console.error('live message', e)),
          onerror: (e) => { console.error('live error', e); onState?.('error'); },
          onclose: () => { session = null; onState?.('closed'); },
        },
      });
      try {
        await startMic();
      } catch (e) {
        this.stop(); // mic denied or unavailable: do not leave a silent session open
        throw e;
      }
      onState?.('open');
    },
    sendText(text) {
      emit('say', { who: 'user', text });
      session?.sendRealtimeInput({ text });
    },
    stop() {
      session?.close();
      session = null;
      stream?.getTracks().forEach((t) => t.stop());
      micCtx?.close();
      outCtx?.close();
      stopPlayback();
      flush();
    },
  };
}
