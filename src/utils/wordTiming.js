// Which word of a line the reader is on. A device voice reports its own words;
// the premium voices send only sound, so theirs are worked out from that sound:
// the words are spread over the speech and held still through the pauses.
const HAS_WORD = /[\p{L}\p{N}]/u;
const ENDS_PHRASE = /[.,;:!?…—–-]["'”’)\]]*$/;
const FRAME_SECONDS = 0.02;
const SHORTEST_PAUSE = 0.1;

/** A line as it is shown, each piece numbered if the reader says it. */
export function dialogueWords(text, { speakDirections = false, showDirections = true } = {}) {
  let next = 0;
  const pieces = [];
  String(text || '').split(/(\([^)]*\)|\[[^\]]*\])/).forEach((part, i) => {
    const said = i % 2 === 0 || speakDirections;
    if (!said && !showDirections) { pieces.push({ text: ' ', word: -1 }); return; }
    (part.match(/\s+|\S+/g) || []).forEach((piece) => {
      pieces.push({ text: piece, word: said && HAS_WORD.test(piece) ? next++ : -1 });
    });
  });
  return pieces;
}

const spokenWords = (text) => [...String(text || '').matchAll(/\S+/g)].filter((m) => HAS_WORD.test(m[0]));

/** The word a device voice has reached, from the character it reports. */
export function wordAtChar(text, charIndex) {
  return spokenWords(text).findLastIndex((m) => m.index <= charIndex);
}

/** Stretches of speech: [{ start, end }] in frames, split at the `count - 1` longest pauses. */
function phrasesHeard(loud, count) {
  const first = loud.indexOf(true);
  const last = loud.lastIndexOf(true);
  const pauses = [];
  for (let i = first, from = -1; i <= last; i += 1) {
    if (!loud[i]) { if (from < 0) from = i; } else if (from >= 0) { pauses.push({ from, to: i }); from = -1; }
  }
  const splits = pauses.filter((p) => (p.to - p.from) * FRAME_SECONDS >= SHORTEST_PAUSE)
    .sort((a, b) => (b.to - b.from) - (a.to - a.from)).slice(0, count - 1).sort((a, b) => a.from - b.from);
  const starts = [first, ...splits.map((p) => p.to)];
  return starts.map((start, i) => ({ start, end: splits[i]?.from ?? last + 1 }));
}

/** When each word starts, in seconds, or null if there is nothing to go on. */
export function wordStarts(text, samples, sampleRate) {
  const words = spokenWords(text).map((m) => m[0]);
  const size = Math.round(sampleRate * FRAME_SECONDS);
  const levels = [];
  for (let at = 0; at + size <= samples.length; at += size) {
    let sum = 0;
    for (let i = at; i < at + size; i += 1) sum += samples[i] * samples[i];
    levels.push(Math.sqrt(sum / size));
  }
  const peak = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.95)];
  if (!words.length || !(peak > 0)) return null;
  const loud = levels.map((level) => level > peak * 0.05);

  const phrases = [[]];
  words.forEach((word, i) => {
    phrases.at(-1).push(word);
    if (ENDS_PHRASE.test(word) && i < words.length - 1) phrases.push([]);
  });
  const heard = phrasesHeard(loud, phrases.length);
  // Not a pause for every comma: spread the whole line over the whole speech.
  const groups = heard.length === phrases.length
    ? phrases.map((phrase, i) => [phrase, heard[i]])
    : [[words, { start: heard[0].start, end: heard.at(-1).end }]];

  return groups.flatMap(([group, { start, end }]) => {
    const speech = [];
    for (let i = start; i < end; i += 1) if (loud[i]) speech.push(i);
    const weights = group.map((word) => word.replace(/[^\p{L}\p{N}]/gu, '').length + 1.5);
    const total = weights.reduce((a, b) => a + b, 0);
    let before = 0;
    return weights.map((weight) => {
      const frame = speech[Math.floor((before / total) * speech.length)];
      before += weight;
      return frame * FRAME_SECONDS;
    });
  });
}

/** Calls onWord(index) whenever the reader reaches another word. Returns a stop. */
export function followWords(starts, seconds, onWord) {
  if (!starts) return () => {};
  let current = -1;
  const timer = setInterval(() => {
    const now = seconds();
    const word = starts.findLastIndex((start) => start <= now);
    if (word > current) { current = word; onWord(word); }
  }, 40);
  return () => clearInterval(timer);
}
