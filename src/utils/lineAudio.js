/**
 * Reader audio already paid for, kept for as long as the app is open.
 *
 * The server keeps no audio and charges a token every time a line is made, so
 * running a scene again, or recording it after rehearsing it, used to buy the
 * same lines twice. Keyed on the whole request body: a different voice or
 * direction is a different performance.
 */
const MAX_LINES = 200; // roughly 50 KB each

export function createLineAudio(max = MAX_LINES) {
  const lines = new Map();
  const keyOf = (body) => JSON.stringify([body.voice, body.text, body.direction || '']);
  return {
    get: (body) => lines.get(keyOf(body)),
    keep(body, audio) {
      if (!audio?.byteLength) return;
      const key = keyOf(body);
      lines.delete(key); // re-adding moves it to the newest end
      lines.set(key, audio);
      if (lines.size > max) lines.delete(lines.keys().next().value);
    },
  };
}

export const lineAudio = createLineAudio();
