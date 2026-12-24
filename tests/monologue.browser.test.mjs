// Writing or picking a monologue, then rehearsing it alone.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser } from './browser.mjs';
import { openFlow, serveFlow } from './scene-flow-harness.mjs';

let browser;
let site;
before(async () => { site = await serveFlow(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); site?.close(); });

const generator = () => {
  window.startAt = 'generator';
  window.written = 'DANA\n\nYou kept it. All these years you told me it was lost, and you kept it in a drawer.\n\nSo tell me why. I am not leaving this kitchen until you say it to my face, out loud.';
};
const asked = (page) => page.evaluate(() => window.requests.filter((r) => r.url === 'generate').map((r) => r.body));

test('a written monologue is rehearsed beat by beat, with no reader and no voice tokens', async () => {
  const { page, errors, click, sees, atLine, say, voiced } = await openFlow(browser, site.url, generator);
  await click('Monologue');
  await click('2 minutes');
  await page.type('textarea', 'a sister finds a letter');
  await click('Write my monologue');
  await sees('You kept it.');
  assert.deepEqual(await asked(page), [{ format: 'monologue', genre: 'drama', tone: 'intense', length: '2 minutes', about: 'a sister finds a letter' }]);
  await click('🎭 Practice in Scene Study');
  await sees('Your monologue');
  assert.ok(!await page.evaluate(() => document.body.innerText.includes('Your reader’s voice')));
  await click('Rehearse as DANA');
  await atLine(1);
  await say('You kept it all these years you told me it was lost and you kept it in a drawer');
  await atLine(2);
  await click('Go back');
  await atLine(1);
  await click('Next line');
  await atLine(2);
  await say('so tell me why I am not leaving this kitchen until you say it to my face out loud');
  await sees('Run it again');
  assert.deepEqual(await voiced(), []);
  assert.deepEqual(errors, []);
});

test('a famous speech opens without a request and goes to Scene Study', async () => {
  const { page, errors, click, sees } = await openFlow(browser, site.url, generator);
  await click('Famous monologues');
  await click('Classic plays');
  assert.ok(!await page.evaluate(() => document.body.innerText.includes('HAMLET')));
  await click('Shakespeare');
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('HAMLET')).click());
  await sees('To be, or not to be, that is the question');
  await click('🎭 Practice in Scene Study');
  await sees('Rehearse as HAMLET');
  assert.deepEqual(await asked(page), []);
  assert.deepEqual(errors, []);
});

test('a modern play shows no text and starts an original on its themes', async () => {
  const { page, errors, click } = await openFlow(browser, site.url, generator);
  await click('Famous monologues');
  await click('Modern plays');
  await click('Write an original on the themes of Troy Maxson, Fences');
  assert.match(await page.$eval('textarea', (t) => t.value), /parent owes a child/);
  assert.deepEqual(await asked(page), []);
  assert.deepEqual(errors, []);
});

test('writing a scene asks for exactly what it did before', async () => {
  const { page, errors, click, sees } = await openFlow(browser, site.url, () => { window.startAt = 'generator'; window.written = 'MARA: You came back.\nCLAIRE: I never left.'; });
  await click('Generate scene');
  await sees('I never left.');
  const [body] = await asked(page);
  assert.deepEqual(Object.keys(body), ['genre', 'tone', 'difficulty', 'character_type', 'free_prompt']);
  await click('🎭 Practice in Scene Study');
  await sees('Who are you playing?');
  await sees('Your reader’s voice');
  assert.deepEqual(errors, []);
});

test('a monologue is taped without a reader to load', async () => {
  const { page, errors, click, sees } = await openFlow(browser, site.url, generator);
  await click('Famous monologues');
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('NORA')).click());
  await click('🎭 Practice in Scene Study');
  await click('Record self-tape');
  await sees('simply transferred');
  assert.ok(!await page.evaluate(() => /Load the reader|Reader: ON/.test(document.body.innerText)));
  assert.deepEqual(errors, []);
});
