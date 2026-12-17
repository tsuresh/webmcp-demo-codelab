// The voice dock: mic button, typed input and status line. Picks the engine:
//   Gemini Live   when the server has a key (real model, real voice)
//   Practice mode otherwise: Web Speech + the scripted offline brain in voice/intents.js

import { toast } from './toast.js';
import { createAgent } from '../voice/agent.js';
import { createGeminiLive } from '../voice/geminiLive.js';
import { createWebSpeech, speak, webSpeechSupported } from '../voice/webSpeech.js';

const IDLE = 'Tap the mic and say: "Book me two seats in the AI track, and a table for two at 8."';

/** @returns {{ agent, engine: 'gemini' | 'practice' }} */
export function mountVoiceDock({ canGemini, transcript }) {
  const micBtn = document.getElementById('mic');
  const input = document.getElementById('say-input');
  const setMic = (on) => micBtn.setAttribute('aria-pressed', String(on));
  const isOn = () => micBtn.getAttribute('aria-pressed') === 'true';

  // Engine A: Gemini Live. Engine B: Web Speech + scripted brain.
  const gemini = canGemini
    ? createGeminiLive({
        onState: (s) => {
          if (s === 'open') return transcript.status('Listening. Go ahead.');
          setMic(false);
          transcript.status(s === 'error' ? 'Voice connection failed. Tap the mic to retry.' : IDLE);
        },
      })
    : null;
  const agent = createAgent({ speak: (t) => !gemini && 'speechSynthesis' in window && speak(t) });
  const speech = !gemini && webSpeechSupported()
    ? createWebSpeech((t) => agent.handleText(t), (err) => {
        setMic(false);
        toast(err === 'network' ? 'Chrome speech needs internet. Type the line instead.' : `Mic: ${err}`, 4000);
      })
    : null;

  document.getElementById('engine-label').textContent = gemini ? 'Gemini Live' : 'Practice mode (no Gemini key)';

  micBtn.onclick = async () => {
    try {
      if (gemini) {
        if (isOn()) { gemini.stop(); transcript.status(IDLE); setMic(false); return; }
        setMic(true);
        transcript.status('Connecting to Gemini…');
        await gemini.start();
      } else if (speech) {
        if (isOn()) speech.stop(); else speech.start();
        setMic(!isOn());
      } else {
        toast('This browser has no speech recognition. Type the line instead.', 4000);
      }
    } catch (e) {
      console.error(e);
      setMic(false);
      transcript.status(IDLE);
      toast(`Mic failed: ${e.message}`, 4000);
    }
  };

  document.getElementById('say-form').onsubmit = (e) => {
    e.preventDefault();
    const text = input.value.trim();
    input.value = '';
    if (!text) return;
    if (!gemini) return agent.handleText(text);
    if (gemini.active) return gemini.sendText(text);
    toast('Tap the mic first to start the Gemini session.', 3000);
  };

  return { agent, engine: gemini ? 'gemini' : 'practice' };
}
