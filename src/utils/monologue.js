// A monologue is one long speech. Scene Study works a line at a time, so the
// speech is cut into beats an actor can hold in one look.
const MIN_WORDS = 14;
const MAX_WORDS = 32;
const count = (text) => text.split(/\s+/).filter(Boolean).length;

function group(units, max) {
  const out = [];
  for (const unit of units) {
    const last = out[out.length - 1];
    if (last && count(last) < MIN_WORDS && count(last) + count(unit) <= max) out[out.length - 1] = `${last} ${unit}`;
    else out.push(unit);
  }
  return out;
}

/** Break after each word that `ends` matches, but never inside a (direction). */
function splitAfter(text, ends) {
  const out = [];
  let words = [];
  let depth = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    words.push(word);
    depth = Math.max(0, depth + word.split('(').length - word.split(')').length);
    if (depth === 0 && ends.test(word) && !/^(Mr|Mrs|Ms|Dr|St)\.$/.test(word)) { out.push(words.join(' ')); words = []; }
  }
  if (words.length) out.push(words.join(' '));
  return out;
}

/** Paragraphs, with one too short to stand alone ("(beat)", "No.") kept beside its neighbour. */
function paragraphs(text) {
  const out = [];
  let held = '';
  for (const part of String(text || '').split(/\n\s*\n/)) {
    held = `${held} ${part}`.trim();
    if (count(held.replace(/\([^)]*\)/g, ' ')) >= 4) { out.push(held); held = ''; }
  }
  if (held) out.push(`${out.pop() || ''} ${held}`.trim());
  return out;
}

/** A new paragraph is a new thought, so no beat runs across two. */
export function speechBeats(text) {
  return paragraphs(text).flatMap(paragraphBeats);
}

/** Whole sentences where possible, clauses when a sentence runs on (verse does). */
function paragraphBeats(text) {
  const units = splitAfter(text, /[.!?…][”’"')—]*$/).flatMap((s) => (
    count(s) <= MAX_WORDS ? [s] : group(splitAfter(s, /[,;:—][”’"')]*$/), MAX_WORDS)
  ));
  const beats = group(units, MAX_WORDS);
  // A last word or two on its own is a stray beat, not an ending.
  if (beats.length > 1 && count(beats[beats.length - 1]) < 4) beats.push(beats.splice(-2).join(' '));
  return beats;
}

/** A name the script parser accepts as a speaker. */
export function speakerName(name) {
  const clean = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
    .replace(/’/g, "'").replace(/[^A-Z .'-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  return /^[A-Z]/.test(clean) ? clean : 'ACTOR';
}

/** Verse starts every line with a capital; run together, only new sentences keep it. */
function runOn(verse) {
  return verse.replace(/([^.!?\s]["”’]?—?)\n(?!(?:I|O|Nature|Justice)\b)([A-Z])/g, (_, end, letter) => `${end} ${letter.toLowerCase()}`);
}

/** The speech as a script Scene Study, the recorder and the coach all read. */
export function monologueScript({ character, text, verse }) {
  return speechBeats(verse ? runOn(text) : text).map((beat) => `${speakerName(character)}: ${beat}`).join('\n');
}

const HEADING = /^(FADE\b|CUT TO|INT\.|EXT\.|INT\/EXT)/i;

/** Pull the speaker and the speech out of what the writer sent back. */
export function readMonologue(raw) {
  const lines = String(raw || '').replace(/[*#_]{1,3}/g, '').split('\n').map((l) => l.trim());
  let character = '';
  const kept = [];
  for (const line of lines) {
    if (HEADING.test(line)) continue;
    const cue = line.match(/^([A-Z][A-Z .'’-]{0,39}?)(?:\s*\([^)]*\))?(?::\s*(.*))?$/);
    // The first name is the speaker; the same name again is only a new paragraph.
    if (cue && (cue[2] !== undefined || !/[.]$/.test(cue[1])) && (!character || cue[1] === character)) {
      character = cue[1];
      if (cue[2]) kept.push(cue[2]);
      continue;
    }
    kept.push(line);
  }
  return { character: speakerName(character), text: kept.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
}
