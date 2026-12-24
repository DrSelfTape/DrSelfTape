import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quietMsToEnd } from '../src/utils/cueMatch.js';

const line = 'Close enough to hear you call my name.';

test('waits out a beat early in the line, and moves on once most of it was heard', () => {
  assert.equal(quietMsToEnd(line, 'close enough'), 4000);
  assert.equal(quietMsToEnd(line, 'close enough to hear you'), 1500);
});

test('one wrong word on a short line is not the end of it', () => {
  assert.equal(quietMsToEnd('No, stop.', 'banana'), 4000);
  assert.equal(quietMsToEnd('No.', 'no'), 1500);
});
