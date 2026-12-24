import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDirectionLoader, scriptDirection, ttsBody } from '../src/utils/lineDelivery.js';
import { aiIdempotencyKey } from '../src/utils/aiIdempotency.js';
import { parseScript, sidesToScript, spokenText } from '../src/utils/scriptParse.js';

const SCENE = [
  { character: 'MARA', dialogue: 'You came back.' },
  { character: 'CLAIRE', dialogue: '(quietly) I never left.' },
];

test('reads the direction out of the script line', () => {
  assert.equal(scriptDirection('(quietly) Stay here.'), 'quietly');
  assert.equal(scriptDirection('(softly) No. [turning away] Go.'), 'softly, turning away');
  // Not a way of speaking: left blank so the scene pass directs the line.
  for (const note of ['beat', 'A pause.', 'V.O.', "CONT'D"]) assert.equal(scriptDirection(`(${note}) No.`), '');
  assert.equal(scriptDirection('Stay here.'), '');
  assert.equal(scriptDirection(undefined), '');
  assert.ok(scriptDirection(`(${'x'.repeat(500)})`).length <= 80);
});

test('a line without a direction sends today\'s request and keeps its paid key', () => {
  const before = { text: 'Stay here.', voice: 'george' };
  assert.deepEqual(ttsBody('Stay here.', 'george', ''), before);
  assert.deepEqual(ttsBody('Stay here.', 'george', undefined), before);
  assert.equal(aiIdempotencyKey('tts', ttsBody('Stay here.', 'george')), aiIdempotencyKey('tts', before));
  assert.notEqual(aiIdempotencyKey('tts', ttsBody('Stay here.', 'george', 'angry')), aiIdempotencyKey('tts', before));
});

test('the script\'s own direction wins; the server fills in the rest, once per scene', async () => {
  let calls = 0;
  const load = createDirectionLoader(async (lines) => {
    calls += 1;
    assert.deepEqual(lines[1], { character: 'CLAIRE', text: '(quietly) I never left.', direction: 'quietly' });
    return ['[stunned, soft]', 'shouting'];
  });
  assert.deepEqual(await load(SCENE), ['stunned, soft', 'quietly']);
  assert.deepEqual(await load(SCENE.map((l) => ({ ...l }))), ['stunned, soft', 'quietly']);
  assert.equal(calls, 1);
});

test('a failed or miscounted answer falls back to the script and can be retried', async () => {
  const answers = [() => { throw new Error('404'); }, () => ['one'], () => undefined, () => ['warm', 'x']];
  const load = createDirectionLoader(async () => answers.shift()());
  for (let i = 0; i < 3; i += 1) assert.deepEqual(await load(SCENE), ['', 'quietly']);
  assert.deepEqual(await load(SCENE), ['warm', 'quietly']);
});

test('uploaded sides keep parentheticals on their own line, never spoken', () => {
  // The shape apps/ai/sides_parser.py returns.
  const script = sidesToScript({ scenes: [{ lines: [
    { type: 'action', character: '', parenthetical: '', text: 'Rain.' },
    { type: 'dialogue', character: 'MARA', parenthetical: '', text: 'You came back.' },
    { type: 'dialogue', character: 'CLAIRE', parenthetical: '(quietly)', text: 'I never left.' },
    { type: 'dialogue', character: 'MARA', parenthetical: 'off her silence', text: 'Then stay.' },
  ] }] });
  const lines = parseScript(script);
  assert.deepEqual(lines.map((l) => l.dialogue),
    ['You came back.', '(quietly) I never left.', '(off her silence) Then stay.']);
  assert.equal(spokenText(lines[1].dialogue), 'I never left.');
});
