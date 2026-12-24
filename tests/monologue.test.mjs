import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monologueScript, readMonologue, speakerName, speechBeats } from '../src/utils/monologue.js';
import { extractCharacters, parseScript } from '../src/utils/scriptParse.js';
import { CLASSICS, MODERN } from '../src/panels/Dashboard/AuditionGenerator/monologues.js';

const words = (text) => text.split(/\s+/).filter(Boolean);

test('every famous speech reaches Scene Study whole, in beats short enough to hold', () => {
  for (const piece of CLASSICS) {
    const lines = parseScript(monologueScript(piece));
    assert.deepEqual(extractCharacters(lines), [piece.character], piece.id);
    // Capitals aside: verse gives up the ones that only marked a new line.
    assert.deepEqual(words(lines.map((l) => l.dialogue).join(' ').toLowerCase()), words(piece.text.toLowerCase()), piece.id);
    assert.ok(lines.length > 2, piece.id);
    for (const { dialogue } of lines) assert.ok(words(dialogue).length <= 45, `${piece.id}: ${dialogue}`);
  }
});

test('a beat never runs across a paragraph, and a lone direction stays with what follows it', () => {
  assert.deepEqual(speechBeats('Not garage sale. New. I did that.\n\nAnd I am proud of you. God, so proud.\n\n(beat)\n\nYou think I owe you my silence?\n\nNo.\n\nI owe you the truth.\n\n(She goes.)'), [
    'Not garage sale. New. I did that.',
    'And I am proud of you. God, so proud.',
    '(beat) You think I owe you my silence?',
    'No. I owe you the truth. (She goes.)',
  ]);
  assert.deepEqual(speechBeats('(beat)'), ['(beat)']);
});

test('verse run together reads as sentences', () => {
  const script = monologueScript({ character: 'HAMLET', verse: true, text: 'Whether nobler to suffer\nThe slings of fortune,\nAnd I say no.\nTo die, before\nNature and\nI agree' });
  assert.equal(script, 'HAMLET: Whether nobler to suffer the slings of fortune, and I say no. To die, before Nature and I agree');
});

test('the library names modern plays but never holds their words', () => {
  assert.equal(new Set([...CLASSICS, ...MODERN].map((p) => p.id)).size, CLASSICS.length + MODERN.length);
  for (const piece of MODERN) assert.deepEqual(Object.keys(piece), ['id', 'writer', 'play', 'character', 'themes']);
  assert.ok(MODERN.some((p) => p.writer === 'August Wilson'));
  assert.ok(!CLASSICS.some((p) => MODERN.some((m) => m.writer === p.writer)));
});

test('a direction stays in one piece, and no words are left stranded at the end', () => {
  assert.deepEqual(speechBeats('I waited. (She sits. She looks away.) You never came home, and I kept the light on every night. No.'),
    ['I waited. (She sits. She looks away.) You never came home, and I kept the light on every night. No.']);
  assert.deepEqual(speechBeats('I met Mr. Hale at 10:30, with 1,000 reasons to lie. I told him the truth instead, every word, right there on the step.').length, 1);
  assert.deepEqual(speechBeats(''), []);
});

test('what the writer sends back is read whichever way it is laid out', () => {
  const speech = 'You kept it.\n\nAll these years, you kept it.';
  for (const raw of [`DANA\n\n${speech}`, `**DANA**\n${speech}`, `FADE IN:\nDANA: You kept it.\n\nDANA (quietly)\nAll these years, you kept it.\nFADE OUT.`]) {
    const { character, text } = readMonologue(raw);
    assert.equal(character, 'DANA');
    assert.deepEqual(words(text), words(speech));
  }
  assert.equal(readMonologue('You kept it. All these years.').character, 'ACTOR');
  assert.equal(readMonologue('DANA\n\nListen to me.\nNO.\nNot again.').text, 'Listen to me.\nNO.\nNot again.');
  assert.equal(speakerName('René O’Neill 3'), "RENE O'NEILL");
});
