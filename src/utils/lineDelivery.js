/**
 * How each reader line should be PLAYED, not just what it says.
 *
 * Two sources, best first:
 *   1. The script's own parenthetical: "(cutting her off) I called him back."
 *   2. One server pass over the whole scene, which directs every other line.
 *
 * Off unless VITE_READER_DIRECTIONS=true, because the server has to support it
 * first (scene-directions and `direction` on /ai/tts). While off, requests are byte-for-byte
 * what they were: { text, voice }.
 */
const MAX_DIRECTION = 80;

export const clean = (value) => (typeof value === 'string' ? value : '')
  .replace(/[()[\]]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, MAX_DIRECTION)
  .trim();

// Script notes that say nothing about how a line sounds.
const NOT_DELIVERY = /^(?:(?:a )?(?:beat|pause)|v\.?\s?o|o\.?\s?[sc]|cont['’]?d)\.?$/i;

/** The direction written in the script itself, or ''. */
export function scriptDirection(dialogue) {
  const notes = String(dialogue || '').match(/\([^)]*\)|\[[^\]]*\]/g) || [];
  return clean(notes.map(clean).filter((n) => n && !NOT_DELIVERY.test(n)).join(', '));
}

/**
 * Request body for one line; its charge key is derived from it. Without a
 * direction both are exactly what they were before directions existed.
 */
export function ttsBody(text, voice, direction = '') {
  return direction ? { text, voice, direction } : { text, voice };
}

const sceneKey = (lines) => JSON.stringify(lines.map((l) => [l.character, l.dialogue]));

/**
 * Loads directions once per scene, shared by rehearsal and the self-tape so
 * both get the same performance.
 *
 * @param {(lines: object[]) => Promise<string[]>} fetchDirections
 */
export function createDirectionLoader(fetchDirections) {
  const scenes = new Map();
  return function loadDirections(lines) {
    const key = sceneKey(lines);
    if (scenes.has(key)) return scenes.get(key);
    const written = lines.map((l) => scriptDirection(l.dialogue));
    const promise = Promise.resolve()
      .then(() => fetchDirections(lines.map((l, i) => ({
        character: l.character, text: l.dialogue || '', direction: written[i],
      }))))
      .then((directed) => {
        // Directions are matched by position: a wrong count would put the wrong
        // feeling on every line after the slip, so use none of them.
        if (!Array.isArray(directed) || directed.length !== lines.length) throw new Error('bad directions');
        return written.map((note, i) => note || clean(directed[i]));
      })
      .catch(() => {
        scenes.delete(key); // the next screen may try again
        return written; // the scene still runs, on the script's own notes
      });
    scenes.set(key, promise);
    return promise;
  };
}
