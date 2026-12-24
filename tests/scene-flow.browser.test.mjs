// Starting a scene takes two taps, and every line is paid for once.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser } from './browser.mjs';
import { openFlow, serveFlow } from './scene-flow-harness.mjs';

let browser;
let site;
before(async () => {
  site = await serveFlow();
  browser = await launchBrowser();
});
after(async () => { await browser?.close(); site?.close(); });

test('role, then Rehearse: the reader speaks first and the actor answers hands-free', async () => {
  const { errors, click, sees, atLine, say, voiced } = await openFlow(browser, site.url);
  await click('CLAIRE');
  await click('Rehearse as CLAIRE');
  await atLine(2); // MARA has spoken; it is the actor's turn
  await say('I never left');
  await atLine(4);
  await say('close enough to hear you call my name');
  await sees('Run it again');
  assert.deepEqual((await voiced()).sort(), ['Then where were you?', 'You came back.']);
  assert.deepEqual(errors, []);
});

test('go back, run it again and the self-tape reuse lines already heard', async () => {
  const { page, errors, click, sees, atLine, say, listening, voiced } = await openFlow(browser, site.url);
  await click('CLAIRE');
  await click('Rehearse as CLAIRE');
  await say('I never left');
  await atLine(4);
  await listening();
  await click('↺ Go back');
  await atLine(3);
  await atLine(4);
  await say('close enough to hear you call my name');
  await sees('Run it again');
  await click('Run it again');
  await atLine(2);
  await say('I never left');
  await atLine(4);
  await say('close enough to hear you call my name');
  await sees('Run it again');
  await click('Record self-tape');
  await click('Load the reader');
  await sees('Hear reader');
  assert.equal(await page.$('[data-journal]'), null);
  assert.deepEqual((await voiced()).sort(), ['Then where were you?', 'You came back.'], 'a line was paid for twice');
  assert.deepEqual(errors, []);
});

test('a double tap on Go back plays one reader, not two', async () => {
  const { page, errors, click, atLine, say, listening } = await openFlow(browser, site.url);
  await click('CLAIRE');
  await click('Rehearse as CLAIRE');
  await say('I never left');
  await atLine(4);
  await listening();
  await page.evaluate(() => {
    const back = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Go back'));
    back.click();
    back.click();
  });
  await atLine(2); // two cues back is MARA's first line, then the actor
  await new Promise((resolve) => setTimeout(resolve, 600));
  await atLine(2);
  assert.equal(await page.evaluate(() => window.recognizers.filter((r) => r.on).length), 1);
  assert.deepEqual(errors, []);
});

test('a beat in the middle of a line does not bring the reader in', async () => {
  const { errors, click, atLine, say } = await openFlow(browser, site.url);
  await click('CLAIRE');
  await click('Rehearse as CLAIRE');
  await say('I never left');
  await atLine(4);
  await say('close enough');
  await new Promise((resolve) => setTimeout(resolve, 2200)); // the old limit was 1.5 s
  await atLine(4);
  await say(' to hear you call my name');
  await click('Run it again');
  assert.deepEqual(errors, []);
});

test('pausing offers every line as a starting point', async () => {
  const { errors, click, atLine, listening } = await openFlow(browser, site.url);
  await click('CLAIRE');
  await click('Rehearse as CLAIRE');
  await atLine(2);
  await listening();
  await click('⏸ Pause');
  await click('Start from line 4');
  await atLine(4);
  await listening();
  assert.deepEqual(errors, []);
});

test('the mic is asked for once, and saying no still runs the scene', async () => {
  const { errors, click, sees, atLine } = await openFlow(browser, site.url, () => { window.micState = 'prompt'; });
  await click('CLAIRE');
  await click('Rehearse as CLAIRE');
  await click('Not Now');
  await sees('Pre-Timed');
  await atLine(2);
  assert.deepEqual(errors, []);
});

test('the timer choice and the voice are remembered for the next scene', async () => {
  const { page, errors, click, sees, voiced } = await openFlow(browser, site.url);
  await click('LilyFemale · British');
  await click('CLAIRE');
  await click('More options');
  await click('Begin');
  await sees('Choose Your Mode');
  await page.evaluate(() => [...document.querySelectorAll('h3')].find((h) => h.textContent === 'Pre-Timed Reader').click());
  await sees('Pre-Timed');
  await page.reload();
  await click('CLAIRE');
  await click('Rehearse as CLAIRE');
  await sees('Pre-Timed');
  await page.waitForFunction(() => window.requests.some((r) => r.url === 'tts'));
  assert.ok((await voiced()).includes('You came back.'));
  assert.equal(await page.evaluate(() => window.requests[0].body.voice), 'partner_female');
  assert.deepEqual(errors, []);
});
