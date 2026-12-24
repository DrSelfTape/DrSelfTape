// The end of a scene says how it went and offers the shaky lines again.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser } from './browser.mjs';
import { openFlow, serveFlow } from './scene-flow-harness.mjs';

let browser;
let site;
before(async () => { site = await serveFlow(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); site?.close(); });

const begin = async () => {
  const flow = await openFlow(browser, site.url);
  await flow.click('CLAIRE');
  await flow.click('Rehearse as CLAIRE');
  await flow.atLine(2);
  return flow;
};
const score = (page) => page.$eval('.studio-results-score', (n) => n.textContent);

test('a clean run is counted, and running again starts a fresh count', async () => {
  const { page, errors, click, sees, atLine, say } = await begin();
  await say('I never left');
  await atLine(4);
  await say('close enough to hear you call my name');
  await sees('Nice run. Your lines are there.');
  assert.equal(await score(page), '2/2');
  await sees('every word on the first try');
  assert.equal(await page.$('.studio-results-revisit'), null);
  await click('Run it again');
  await atLine(2);
  assert.equal(await page.$('.studio-results'), null);
  await say('I never left');
  await atLine(4);
  await say('close enough to hear you call my name');
  await sees('Run 2');
  assert.equal(await score(page), '2/2');
  assert.deepEqual(errors, []);
});

test('practice plays only the cue and the line, then updates the result for free', async () => {
  const { page, errors, click, sees, atLine, say, listening, voiced } = await begin();
  await say('I never left');
  await atLine(4);
  await listening();
  await click('Next line');
  await sees('Lines to revisit');
  assert.equal(await score(page), '1/2');
  await sees('Not heard');
  await click('Practice this line');
  await atLine(4);
  await say('close enough to hear you call my name');
  await sees('Every line is there now.');
  assert.equal(await score(page), '2/2');
  assert.equal((await voiced()).length, 2, 'practice paid for a line again');
  assert.deepEqual(errors, []);
});

test('two lines are practiced in order, and a line can still be picked to start from', async () => {
  const { page, errors, click, sees, atLine, say, listening } = await begin();
  for (const n of [2, 4]) { await atLine(n); await listening(); await click('Next line'); }
  await click('Practice these 2 lines');
  await atLine(2);
  await say('I never left');
  await atLine(4);
  await say('close enough to hear you call my name');
  await sees('Every line is there now.');
  await click('Start from line 3');
  await atLine(4);
  await say('close enough to hear you call my name');
  await sees('You ran 1 of your 2 lines.');
  assert.equal(await score(page), '1/1');
  assert.deepEqual(errors, []);
});

test('timed mode gives no score it cannot know', async () => {
  const { page, errors, click, sees, atLine } = await openFlow(browser, site.url, () => { window.micState = 'prompt'; });
  await click('CLAIRE');
  await click('Rehearse as CLAIRE');
  await click('Not Now');
  await atLine(2);
  await click('Next line');
  await atLine(4);
  await click('Next line');
  await sees('Timed mode doesn’t listen');
  assert.equal(await page.$('.studio-results-score'), null);
  await sees('Run it again');
  assert.deepEqual(errors, []);
});
