// The voice dock: mic button, typed input and status line. Picks the engine:
//   Gemini Live   when the server has a key (real model, one session for voice and typed chat)
//   Practice mode otherwise: Web Speech + the scripted offline brain in voice/intents.js

import { toast } from './toast.js';
import { createAgent } from '../voice/agent.js';
import { createGeminiLive, SESSION_RESET } from '../voice/geminiLive.js';
import { createWebSpeech, speak, webSpeechSupported } from '../voice/webSpeech.js';

const IDLE = 'Tap the mic and say: "Book me two seats in the AI track, and a table for two at 8."';

/** @returns {{ agent, restart: () => void }} */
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
          transcript.status(s === 'error' ? 'Gemini connection failed. Tap the mic or type to retry.' : IDLE);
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

  document.getElementById('engine-label').textContent = gemini ? 'Gemini Live' : 'Practice mode';

  micBtn.onclick = async () => {
    try {
      if (gemini) {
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
    if (!gemini) return agent.handleText(text);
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
    if (!gemini) return;
    gemini.stop();
    setMic(false);
    transcript.status(IDLE);
  };

  return { agent, restart };
}
