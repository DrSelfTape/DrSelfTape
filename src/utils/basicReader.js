// Use only installed voices: never silently send a basic-reader line to a
// remote speech service. WKWebViews without this API keep the premium reader.
// Apple's sound-effect voices. No scene partner sounds like a bubble.
const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox)\b/;

export function localReaderVoices(synth = globalThis.speechSynthesis) {
  const english = voice => /^en/i.test(voice.lang || '');
  // Scripts are read in English, so those voices come first.
  return (synth?.getVoices().filter(voice => voice.localService && !NOVELTY.test(voice.name || '')) || [])
    .sort((a, b) => english(b) - english(a) || Boolean(b.default) - Boolean(a.default));
}

/** Phones only let a page speak later if it first speaks inside a tap. */
export function unlockBasic(env = globalThis) {
  try {
    const silent = new env.SpeechSynthesisUtterance(' ');
    silent.volume = 0;
    env.speechSynthesis.speak(silent);
  } catch { /* no device voices: playing the line reports it */ }
}

export function speakBasic(text, voiceURI, env = globalThis, onChar) {
  const synth = env.speechSynthesis;
  const voice = localReaderVoices(synth).find(item => item.voiceURI === voiceURI);
  if (!voice || !env.SpeechSynthesisUtterance) {
    throw new Error('This device has no selected installed voice. Choose another voice or Premium.');
  }
  const utterance = new env.SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = voice.lang;
  if (onChar) utterance.onboundary = event => { if (event.name !== 'sentence') onChar(event.charIndex); };
  let finish;
  let timer;
  const promise = new Promise((resolve, reject) => {
    finish = error => {
      clearTimeout(timer);
      utterance.onboundary = null;
      utterance.onend = null;
      utterance.onerror = null;
      error ? reject(error) : resolve();
    };
    utterance.onend = () => finish();
    utterance.onerror = event => finish(new Error(`Basic voice could not play (${event.error}).`));
    // A stalled device must offer recovery rather than advance silently.
    timer = setTimeout(() => {
      finish(new Error('Basic voice timed out. Try the line again.'));
      synth.cancel();
    }, Math.max(60000, text.length * 200));
    try { synth.speak(utterance); } catch (error) { finish(error); }
  });
  return { promise, stop() { finish(); synth.cancel(); } };
}
