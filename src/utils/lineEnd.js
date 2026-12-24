import { tok } from './cueMatch.js';

/**
 * Decides when the actor has finished a KNOWN line, from mic loudness alone.
 *
 * The rehearsal reader matches words with the native recognizer, but that takes
 * the iOS audio session away from the camera, so it cannot run during a take.
 * This keeps the same principle: the script says how much speech to expect, and
 * a pause only counts as the end once about that much has been heard. A beat
 * taken early in a long line does not bring the reader in.
 *
 * It never fires on silence alone. A reader that jumps in ruins the take; one
 * that waits is fixed with a tap.
 */
const VOICED_MS_PER_WORD = 170; // a fast read; slower reads pass it easily
const MIN_VOICED_MS = 120;
const END_PAUSE_MS = 900;
const LONG_PAUSE_MS = 4000;     // covers a dropped or trimmed line
const MAX_STEP_MS = 250;        // a stalled timer must not count as speech
const MIN_THRESHOLD = 0.012;

export function createLineEndDetector(text, { endPauseMs = END_PAUSE_MS } = {}) {
  const needed = Math.max(MIN_VOICED_MS, tok(text).length * VOICED_MS_PER_WORD);
  let floor = null;
  let last = null;
  let voiced = 0;
  let quiet = 0;

  return {
    /** Feed the current level; returns true once the line is finished. */
    push(level, now) {
      const step = last === null ? 0 : Math.min(MAX_STEP_MS, now - last);
      last = now;
      // Room tone: drops at once, creeps up slowly so speech cannot raise it.
      if (floor === null) floor = Math.min(level, MIN_THRESHOLD);
      floor = level < floor ? level : floor + (level - floor) * 0.002;

      if (level > Math.max(MIN_THRESHOLD, floor * 2.5)) {
        voiced += step;
        quiet = 0;
        return false;
      }
      quiet += step;
      if (voiced >= needed) return quiet >= endPauseMs;
      return voiced >= Math.max(MIN_VOICED_MS, needed * 0.25) && quiet >= LONG_PAUSE_MS;
    },
  };
}
