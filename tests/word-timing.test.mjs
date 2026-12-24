import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dialogueWords, wordAtChar, wordStarts } from '../src/utils/wordTiming.js';
import { spokenText } from '../src/utils/scriptParse.js';

const RATE = 8000;
/** [seconds, loud?] stretches of sound. */
const sound = (...parts) => Float32Array.from(parts.flatMap(([seconds, loud]) => (
  Array.from({ length: seconds * RATE }, (_, i) => (loud ? Math.sin(i / 3) * 0.5 : 0)))));

test('shown words and spoken words are counted the same way', () => {
  for (const line of ['(quietly) I never left — not once.', 'Stay(beat)here. [turns] "Please."', '... No.', '']) {
    const shown = dialogueWords(line).filter((p) => p.word >= 0).map((p) => p.text);
    const spoken = spokenText(line);
    const reached = [...spoken.matchAll(/\S+/g)].map((m) => wordAtChar(spoken, m.index));
    assert.equal(Math.max(-1, ...reached), shown.length - 1, line);
    assert.equal(dialogueWords(line).map((p) => p.text).join(''), line);
  }
});

test('directions are only counted when the reader speaks them', () => {
  assert.equal(dialogueWords('(quietly) No.').at(-1).word, 0);
  assert.equal(dialogueWords('(quietly) No.', { speakDirections: true }).at(-1).word, 1);
  assert.doesNotMatch(dialogueWords('(quietly) No.', { showDirections: false }).map((p) => p.text).join(''), /quietly/);
});

test('words wait for the voice and hold through a pause', () => {
  const starts = wordStarts('Stop there. Now go.', sound([0.4, 0], [1, 1], [0.8, 0], [1, 1], [0.5, 0]), RATE);
  assert.equal(starts.length, 4);
  assert.ok(Math.abs(starts[0] - 0.4) < 0.05, 'waits for the first sound');
  assert.ok(starts[1] < 1.4, 'second word is inside the first phrase');
  assert.ok(Math.abs(starts[2] - 2.2) < 0.05, 'next phrase starts after the pause');
});

test('commas with no pause still give every word a time, in order', () => {
  const starts = wordStarts('No, no, no, listen to me.', sound([2, 1]), RATE);
  assert.equal(starts.length, 6);
  assert.ok(starts.every((t, i) => i === 0 || t > starts[i - 1]));
});

test('silence or an empty line gives no times rather than wrong ones', () => {
  assert.equal(wordStarts('Hello there.', sound([1, 0]), RATE), null);
  assert.equal(wordStarts('...', sound([1, 1]), RATE), null);
  assert.equal(wordStarts('Hello.', new Float32Array(0), RATE), null);
});
