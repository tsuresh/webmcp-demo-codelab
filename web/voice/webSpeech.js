// Engine B: the browser's own speech recognition + speech synthesis. No model, no audio streaming.

// SLIDE: the core loop, under 15 lines
export function listen(onText, onEnd) {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const rec = new Rec();
  rec.lang = 'en-US'; // TODO: test 'si-LK' and 'ta-LK'
  rec.onresult = (e) => onText(e.results[0][0].transcript);
  rec.onend = onEnd;
  rec.start();
  return rec;
}
export const speak = (text) => speechSynthesis.speak(new SpeechSynthesisUtterance(text));

export const webSpeechSupported = () => !!(window.SpeechRecognition || window.webkitSpeechRecognition);

/** Keep listening until stopped. Chrome ends each recognition after one phrase. */
export function createWebSpeech(onText, onError) {
  let rec = null, active = false;
  const next = () => {
    if (!active) return;
    try {
      rec = listen(onText, next);
      rec.onerror = (e) => {
        // "network" is what Chrome reports when Wi-Fi is off: its recogniser is cloud-based.
        if (e.error === 'network' || e.error === 'not-allowed') {
          active = false;
          onError?.(e.error);
        }
      };
    } catch (e) {
      active = false;
      onError?.(String(e));
    }
  };
  return {
    get active() { return active; },
    start() { active = true; next(); },
    stop() { active = false; rec?.abort(); },
  };
}
