import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLineEndDetector } from '../src/utils/lineEnd.js';

const SPEECH = 0.1;
const ROOM = 0.004;

/** Feed [level, ms] segments every 50ms; returns when it fired, or null. */
function firedAt(text, segments) {
  const detector = createLineEndDetector(text);
  let now = 0;
  for (const [level, ms] of segments) {
    for (const end = now + ms; now < end; now += 50) {
      if (detector.push(level, now)) return now;
    }
  }
  return null;
}

const LINE = 'I sat in the bathroom and practiced saying it like it did not matter'; // 14 words

test('the reader comes in shortly after the line is finished', () => {
  const at = firedAt(LINE, [[ROOM, 500], [SPEECH, 4000], [ROOM, 3000]]);
  assert.ok(at >= 5300 && at <= 5600, `fired at ${at}`);
});

test('a dramatic pause early in a line does not bring the reader in', () => {
  const at = firedAt(LINE, [[SPEECH, 1000], [ROOM, 2500], [SPEECH, 2500], [ROOM, 2000]]);
  assert.ok(at > 6000, `fired at ${at}`);
});

test('silence alone never triggers the reader', () => {
  assert.equal(firedAt(LINE, [[ROOM, 60000]]), null);
  assert.equal(firedAt('No.', [[ROOM, 60000]]), null);
});

test('a one-word line works', () => {
  const at = firedAt('No.', [[ROOM, 1000], [SPEECH, 350], [ROOM, 2000]]);
  assert.ok(at >= 2200 && at <= 2500, `fired at ${at}`);
});

test('steady background noise is not mistaken for speech', () => {
  assert.equal(firedAt('No.', [[ROOM, 200], [0.011, 20000]]), null);
});

test('a dropped half line still moves on after a long pause', () => {
  const at = firedAt(LINE, [[SPEECH, 1200], [ROOM, 6000]]);
  assert.ok(at >= 5000 && at <= 5400, `fired at ${at}`);
});
