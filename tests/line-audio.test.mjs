import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLineAudio } from '../src/utils/lineAudio.js';

const audio = () => new ArrayBuffer(4);

test('keeps a line by words, voice and direction', () => {
  const store = createLineAudio();
  const a = audio();
  store.keep({ text: 'No.', voice: 'v1' }, a);
  assert.equal(store.get({ text: 'No.', voice: 'v1', direction: '' }), a);
  assert.equal(store.get({ text: 'No.', voice: 'v2' }), undefined);
  assert.equal(store.get({ text: 'No.', voice: 'v1', direction: 'furious' }), undefined);
});

test('never keeps empty audio, and drops the oldest line when full', () => {
  const store = createLineAudio(2);
  store.keep({ text: 'empty', voice: 'v' }, new ArrayBuffer(0));
  assert.equal(store.get({ text: 'empty', voice: 'v' }), undefined);
  for (const text of ['a', 'b', 'c']) store.keep({ text, voice: 'v' }, audio());
  assert.equal(store.get({ text: 'a', voice: 'v' }), undefined);
  assert.ok(store.get({ text: 'c', voice: 'v' }));
});
