// The word the reader is on lights up, and the voice is chosen before starting.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launchBrowser } from './browser.mjs';
import { openFlow, serveFlow } from './scene-flow-harness.mjs';

let browser;
let site;
before(async () => {
  site = await serveFlow(['tokens.css', 'studio.css'].map((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')).join('\n'));
  browser = await launchBrowser();
});
after(async () => { await browser?.close(); site?.close(); });

/** Records each word as it lights up in the script. */
const watchWords = () => {
  window.lit = [];
  new MutationObserver(() => {
    const word = document.querySelector('[data-line-idx] .studio-word')?.textContent;
    if (word && window.lit.at(-1) !== word) window.lit.push(word);
  }).observe(document, { subtree: true, childList: true, characterData: true });
};

/** A device with two voices that reports each word as it speaks. */
const deviceVoices = () => {
  const voices = [{ voiceURI: 'fr', name: 'Amelie', lang: 'fr-FR', localService: true }, { voiceURI: 'sam', name: 'Samantha', lang: 'en-US', localService: true }];
  window.spoken = [];
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  Object.defineProperty(window, 'speechSynthesis', { value: {
    getVoices: () => voices, addEventListener() {}, removeEventListener() {}, cancel() {},
    speak(u) {
      if (u.volume === 0) return;
      window.spoken.push([u.text, u.voice.voiceURI]);
      const at = [...u.text.matchAll(/\S+/g)].map((m) => m.index);
      at.forEach((charIndex, i) => setTimeout(() => u.onboundary?.({ name: 'word', charIndex }), 60 * (i + 1)));
      setTimeout(() => u.onend?.(), 60 * (at.length + 1));
    },
  } });
};

test('each word of a premium line lights up in turn, then goes out', async () => {
  const { page, errors, click, atLine } = await openFlow(browser, site.url, () => { window.voiceSeconds = 1.2; });
  await page.evaluate(watchWords);
  await click('CLAIRE');
  await click('Rehearse as CLAIRE');
  await atLine(2);
  assert.deepEqual(await page.evaluate(() => window.lit), ['You', 'came', 'back.']);
  assert.equal(await page.$('.studio-word'), null);
  assert.deepEqual(errors, []);
});

test('pausing mid-line leaves no word lit', async () => {
  const { page, errors, click } = await openFlow(browser, site.url, () => { window.voiceSeconds = 4; });
  await click('CLAIRE');
  await click('Rehearse as CLAIRE');
  await page.waitForSelector('.studio-word');
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /^(\W*)Pause/.test(b.textContent) && b.checkVisibility()).click());
  await page.waitForFunction(() => !document.querySelector('.studio-word'));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await page.$('.studio-word'), null);
  assert.deepEqual(errors, []);
});

test('Basic is chosen before starting, costs nothing, lights each word and is remembered', async () => {
  const { page, errors, click, sees, atLine, voiced } = await openFlow(browser, site.url, deviceVoices);
  const basic = 'BasicYour device’s own voice. Never uses tokens.';
  await click(basic);
  await sees('Device voice');
  await page.evaluate(watchWords);
  await click('CLAIRE');
  await click('Rehearse as CLAIRE');
  await atLine(2);
  assert.deepEqual(await page.evaluate(() => window.lit), ['You', 'came', 'back.']);
  assert.deepEqual(await page.evaluate(() => window.spoken[0]), ['You came back.', 'sam']);
  assert.deepEqual(await voiced(), []);
  await page.reload();
  await page.waitForFunction((t) => [...document.querySelectorAll('button')].find((b) => b.textContent === t)?.getAttribute('aria-pressed') === 'true', {}, basic);
  assert.deepEqual(errors, []);
});

test('a device with no voices keeps Premium and says why', async () => {
  const { page, errors } = await openFlow(browser, site.url, () => {
    localStorage.setItem('dst.reader.prefs', JSON.stringify({ engine: 'basic', voiceURI: 'gone' }));
    Object.defineProperty(window, 'speechSynthesis', { value: undefined });
  });
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.disabled && b.textContent.includes('No voices installed')));
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Premium')).getAttribute('aria-pressed')), 'true');
  assert.deepEqual(errors, []);
});
