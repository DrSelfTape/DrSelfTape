import { cueProgress, tok } from './cueMatch';
import { parseScript, spokenText } from './scriptParse';

/**
 * How each of the actor's lines went, for the end-of-scene screen.
 *
 * Speech recognition mishears, so nothing here is called a mistake: a line is
 * "clear", or it is one to revisit. Only words the recognizer returned count as
 * said by voice; a line the actor tapped past never does.
 */

// Below this share of the words, a line is worth another look.
const REVISIT_BELOW = 0.75;

/** `heard` is what the recognizer returned, or null when the actor tapped on. */
export function lineResult(expected, heard, tries = 1) {
  const { covered, total } = cueProgress(expected, heard || '');
  if (!total) return null; // a direction with nothing to say
  const byVoice = tok(heard).length > 0;
  // One or two words are too few to judge: "No" comes back as "know".
  const clear = byVoice && (total <= 2 || covered / total >= REVISIT_BELOW);
  return { byVoice, clear, covered: Math.min(covered, total), total, heard: byVoice ? heard.trim() : '', tries };
}

export function summarize(lines, userRole, results) {
  const mine = lines
    .map((line, index) => ({ index, text: line.dialogue || '', character: line.character }))
    .filter((line) => line.character === userRole && tok(spokenText(line.text)).length > 0);
  const ran = mine.filter((line) => results[line.index]).map((line) => ({ ...line, ...results[line.index] }));
  // Worth naming only if it is a real sentence, said fully, on the first go.
  const strongest = ran
    .filter((line) => line.byVoice && line.tries === 1 && line.total >= 4 && line.covered === line.total)
    .sort((a, b) => b.total - a.total)[0] || null;
  return {
    mine: mine.length,
    ran: ran.length,
    byVoice: ran.filter((line) => line.byVoice).length,
    revisit: ran.filter((line) => !line.clear),
    strongest,
  };
}

/** Why a line is on the revisit list, in plain words. */
export function resultLabel(result) {
  if (!result) return '';
  if (!result.byVoice) return 'Not heard';
  if (result.clear) return result.covered === result.total ? 'Every word' : 'Said by voice';
  return `Heard ${result.covered} of ${result.total} words`;
}

export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Time spent in the scene, leaving out pauses. */
export function sceneClock(now = Date.now) {
  let total = 0;
  let since = null;
  return {
    start() { since ??= now(); },
    stop() { if (since !== null) { total += now() - since; since = null; } },
    reset() { total = 0; since = null; },
    seconds() { return Math.round((total + (since === null ? 0 : now() - since)) / 1000); },
  };
}

// Keeps one saved session small; a longer script still saves its results.
const MAX_SAVED_SCRIPT = 12000;

/** What is stored with the session, and read back by the Progress page. */
export function savedResult(lines, userRole, results) {
  const { ran, mine, byVoice, revisit } = summarize(lines, userRole, results);
  if (!ran) return null;
  const characters = [...new Set(lines.map((line) => line.character).filter(Boolean))];
  const script = lines.map((line) => `${line.character}: ${String(line.dialogue || '').replace(/\s+/g, ' ')}`).join('\n');
  // Reopening must give back the same scene, or the line numbers are wrong.
  const reopens = script.length <= MAX_SAVED_SCRIPT && parseScript(script, characters).length === lines.length;
  return {
    lines_by_voice: byVoice,
    lines_ran: ran,
    lines_total: mine,
    lines_to_revisit: revisit.map((line) => line.index + 1),
    revisit_text: revisit.map((line) => line.text.slice(0, 200)),
    ...(reopens && { script, characters }),
  };
}
