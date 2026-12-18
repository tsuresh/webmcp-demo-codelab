// The voice dock: mic button, typed input and status line. The header switch (or key G) picks the engine:
//   Gemini Live   needs a key on the server (real model, one session for voice and typed chat)
//   Practice      Web Speech + the scripted offline brain in voice/intents.js
// Switching ends the conversation but keeps seats, tables and the attack toggles, so both can be compared.

import { toast } from './toast.js';
import { createAgent } from '../voice/agent.js';
import { createGeminiLive, SESSION_RESET } from '../voice/geminiLive.js';
import { createWebSpeech, speak, webSpeechSupported } from '../voice/webSpeech.js';

const IDLE = 'Tap the mic and say: "Book me two seats in the AI track, and a table for two at 8."';

export function mountVoiceDock({ hasGemini, transcript, onEngine }) {
  const micBtn = document.getElementById('mic');
  const input = document.getElementById('say-input');
  const setMic = (on) => micBtn.setAttribute('aria-pressed', String(on));
  const isOn = () => micBtn.getAttribute('aria-pressed') === 'true';

  let engine = null; // 'gemini' | 'practice', set by setEngine()
  const live = () => engine === 'gemini';
  const gemini = hasGemini
    ? createGeminiLive({
        onState: (s) => {
          if (s === 'open') return transcript.status('Listening. Go ahead.');
          setMic(false);
          transcript.status(s === 'error' ? 'Gemini connection failed. Tap the mic or type to retry.' : IDLE);
        },
      })
    : null;
  const agent = createAgent({ speak: (t) => !live() && 'speechSynthesis' in window && speak(t) });
  const speech = webSpeechSupported()
    ? createWebSpeech((t) => agent.handleText(t), (err) => {
        setMic(false);
        toast(err === 'network' ? 'Chrome speech needs internet. Type the line instead.' : `Mic: ${err}`, 4000);
      })
    : null;

  micBtn.onclick = async () => {
    try {
      if (live()) {
        if (isOn()) { gemini.stopMic(); transcript.status(IDLE); setMic(false); return; }
        setMic(true);
        transcript.status('Connecting to Gemini…');
        await gemini.startMic();
      } else if (speech) {
        if (isOn()) speech.stop(); else speech.start();
        setMic(!isOn());
      } else {
        toast('This browser has no speech recognition. Type the line instead.', 4000);
      }
    } catch (e) {
      if (e.code === SESSION_RESET) return;
      console.error(e);
      setMic(false);
      transcript.status(IDLE);
      toast(`Mic failed: ${e.message}`, 4000);
    }
  };

  document.getElementById('say-form').onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    input.value = '';
    if (!text) return;
    if (!live()) return agent.handleText(text);
    try {
      await gemini.sendText(text);
    } catch (err) {
      if (err.code === SESSION_RESET) return;
      console.error(err);
      toast(`Gemini failed: ${err.message}`, 4000);
    }
  };

  // A Gemini session keeps its tool list and memory, so a reset or mode switch starts a new one.
  const restart = () => {
    if (!live()) return;
    gemini.stop();
    setMic(false);
    transcript.status(IDLE);
  };

  const buttons = [...document.querySelectorAll('#engine-switch button')];
  function setEngine(next) {
    if (next === engine || (next === 'gemini' && !gemini)) return;
    gemini?.stop();
    speech?.stop();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    agent.reset();
    engine = next;
    setMic(false);
    transcript.clear();
    transcript.status(IDLE);
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.engine === engine)));
    onEngine?.(engine);
  }
  buttons.forEach((b) => {
    b.onclick = () => setEngine(b.dataset.engine);
    if (b.dataset.engine === 'gemini' && !gemini) {
      b.disabled = true;
      b.title = 'Add GEMINI_API_KEY to .env and restart the server (not with npm run demo).';
    }
  });
  const toggleEngine = () => {
    if (!gemini) return toast('Gemini needs a key in .env', 2500);
    setEngine(live() ? 'practice' : 'gemini');
  };

  return { agent, restart, setEngine, toggleEngine };
}
