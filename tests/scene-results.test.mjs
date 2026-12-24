import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
  entryPoints: ['src/utils/sceneResults.js'], bundle: true, write: false, format: 'esm',
});
const { lineResult, summarize, resultLabel, sceneClock, clock } = await import(`data:text/javascript,${encodeURIComponent(outputFiles[0].text)}`);

const line = 'Close enough to hear you call my name';

test('a line counts as said by voice only when something was heard', () => {
  assert.equal(lineResult(line, null).byVoice, false);
  assert.equal(lineResult(line, '  ').byVoice, false);
  assert.equal(lineResult(line, line).byVoice, true);
  assert.equal(resultLabel(lineResult(line, line)), 'Every word');
  assert.equal(resultLabel(lineResult(line, null)), 'Not heard');
});

test('a partly heard line is one to revisit; one misheard word is not', () => {
  const partial = lineResult(line, 'close enough my name');
  assert.equal(partial.clear, false);
  assert.equal(resultLabel(partial), 'Heard 4 of 8 words');
  assert.equal(lineResult(line, 'close enough to hear you call my dog').clear, true);
});

test('a short line the recognizer misheard is not held against the actor', () => {
  assert.equal(lineResult('No.', 'know').clear, true);
});

test('directions with nothing to say are never counted', () => {
  assert.equal(lineResult('', 'anything'), null);
  const lines = [{ character: 'A', dialogue: '(waits)' }, { character: 'B', dialogue: 'Hi.' }, { character: 'A', dialogue: line }];
  const summary = summarize(lines, 'A', { 2: lineResult(line, line) });
  assert.deepEqual([summary.mine, summary.ran, summary.byVoice, summary.revisit.length], [1, 1, 1, 0]);
  assert.equal(summary.strongest.index, 2);
});

test('the strongest line has to be right on the first try', () => {
  const lines = [{ character: 'A', dialogue: line }];
  assert.equal(summarize(lines, 'A', { 0: lineResult(line, line, 2) }).strongest, null);
});

test('scene time leaves out pauses', () => {
  let now = 0;
  const timer = sceneClock(() => now);
  timer.start(); now = 60_000; timer.stop(); now = 500_000; timer.start(); timer.start(); now = 566_000;
  assert.equal(clock(timer.seconds()), '2:06');
});
