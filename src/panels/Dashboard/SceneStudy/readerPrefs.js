import { PARTNER_VOICE_IDS, DEFAULT_PARTNER_VOICE } from './partnerVoices';

// How the actor last ran a scene, so the next one starts the same way without
// asking. Storage can be blocked, so every read has a default.
const KEY = 'dst.reader.prefs';

export function readerPrefs() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* use defaults */ }
  return {
    voice: PARTNER_VOICE_IDS.includes(saved.voice) ? saved.voice : DEFAULT_PARTNER_VOICE,
    engine: saved.engine === 'basic' ? 'basic' : 'premium',
    voiceURI: typeof saved.voiceURI === 'string' ? saved.voiceURI : '',
    timed: saved.timed === true,
    pauseSeconds: [2, 3, 5, 8].includes(saved.pauseSeconds) ? saved.pauseSeconds : 3,
  };
}

export function saveReaderPrefs(patch) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...readerPrefs(), ...patch })); } catch { /* not remembered */ }
}
