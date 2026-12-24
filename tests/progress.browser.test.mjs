// The Progress page against a fake server: real page, real styles of failure.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { launchBrowser } from './browser.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const script = 'MAYA: You came back.\nLEO: I said I would.\nMAYA: Then open the door.\nLEO: Not until you tell me why.';
const result = (byVoice, revisit) => ({ scene_result: {
  lines_by_voice: byVoice, lines_ran: 2, lines_total: 2, script, characters: ['MAYA', 'LEO'],
  lines_to_revisit: revisit, revisit_text: revisit.map((n) => script.split('\n')[n - 1].slice(5)),
} });
export const FIXTURE = {
  user: { ai_consent_accepted_at: '2026-01-01' },
  week: { days: [0, 300, 0, 0, 620, 140, 380].map((seconds, i) => ({ date: `2026-12-${18 + i}`, seconds })), current_streak_days: 3 },
  list: [3, 2, 1].map((id) => ({ id, session_type: 'live_scene', role_played: 'LEO', created_at: `2026-12-${20 + id}T20:00:00Z`, duration_seconds: 95 * id })),
  detail: { 3: result(2, [4]), 2: result(1, [2, 4]), 1: { conversation_history: [] } },
};
const mocks = {
  'react-redux': 'export const useSelector = (pick) => pick({ auth: { user: window.fx.user } });',
  'react-router-dom': 'export const useNavigate = () => (to) => { window.went = to; };',
  http: `export default { get: async (url) => {
    window.calls.push(url);
    const fx = window.fx;
    if (fx.down) throw new Error('down');
    if (url.includes('practice')) return { data: { success: true, data: fx.week } };
    const id = url.match(/session-log\\/(\\d+)/)?.[1];
    return { data: { success: true, data: id ? { id, ai_feedback: fx.detail[id] } : fx.list } };
  } };`,
};

let browser;
let site;
before(async () => {
  const { outputFiles } = await build({
    absWorkingDir: root, bundle: true, write: false, outdir: 'out', platform: 'browser', format: 'iife', jsx: 'automatic',
    stdin: { contents: "import { createRoot } from 'react-dom/client'; import Progress from './src/panels/Dashboard/Progress/index.jsx'; window.calls = []; createRoot(document.getElementById('root')).render(<Progress/>);", resolveDir: root, loader: 'jsx' },
    plugins: [{ name: 'services', setup(b) {
      b.onResolve({ filter: /.*/ }, ({ path }) => {
        const key = Object.keys(mocks).find((k) => path === k || path.endsWith(`/${k}`));
        return key && { path: key, namespace: 'mock' };
      });
      b.onLoad({ filter: /.*/, namespace: 'mock' }, ({ path }) => ({ contents: mocks[path], loader: 'js' }));
    } }],
  });
  const js = outputFiles.find((f) => f.path.endsWith('.js')).text;
  const css = ['src/tokens.css', 'src/components/FutureStudio/future-theme.css'].map((f) => readFileSync(root + f, 'utf8')).join('\n') + outputFiles.find((f) => f.path.endsWith('.css')).text;
  const server = createServer((req, res) => {
    const isJs = req.url === '/p.js';
    res.setHeader('Content-Type', isJs ? 'text/javascript' : 'text/html; charset=utf-8');
    res.end(isJs ? js : `<!doctype html><meta name="viewport" content="width=device-width"><style>${css} body{margin:0;padding:24px 0;background:var(--dst-paper);font-family:sans-serif}</style><body class="future-theme"><div id="root"></div><script src="/p.js"></script>`);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  site = { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
  browser = await launchBrowser();
});
after(async () => { await browser?.close(); site?.close(); });

async function open(fixture = {}, width = 1280) {
  const page = await (await browser.createBrowserContext()).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewport({ width, height: 900 });
  await page.evaluateOnNewDocument((fx) => { window.fx = fx; }, { ...FIXTURE, ...fixture });
  await page.goto(site.url);
  page.setDefaultTimeout(8000);
  const sees = (text) => page.waitForFunction((t) => document.body.innerText.includes(t), {}, text);
  const click = (text) => page.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent === t).click(), text);
  return { page, errors, sees, click };
}

test('the week, the lines to work on and every session are shown', async () => {
  for (const width of [1280, 375]) {
    const { page, errors, sees } = await open({}, width);
    await sees('3-day streak');
    await sees('4 of the last 7 days');
    await sees('Not until you tell me why.');
    await sees('2 → 1');
    await sees('2/2 lines by voice');
    await sees('No line results');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `sideways scroll at ${width}`);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/progress-${width}.png`, fullPage: true });
    assert.deepEqual(errors, []);
  }
});

test('Rehearse this scene hands over the whole script and the role', async () => {
  const { page, sees, click } = await open();
  await sees('Lines to work on');
  await click('Rehearse this scene');
  const handed = await page.evaluate(() => JSON.parse(sessionStorage.getItem('preloadedScript')));
  assert.equal(handed.scriptContent, script);
  assert.equal(handed.role, 'LEO');
  assert.equal(await page.evaluate(() => window.went), '/dashboard/scene-study');
});

test('a new actor is invited to run a scene, with no consent prompt', async () => {
  const { page, sees } = await open({ user: {}, week: { days: FIXTURE.week.days.map((d) => ({ ...d, seconds: 0 })), current_streak_days: 0 } });
  await sees('Your first scene goes here');
  await sees('Start a streak today');
  assert.equal(await page.evaluate(() => window.calls.some((u) => u.includes('session-log'))), false);
});

test('a failure says so and can be tried again', async () => {
  const { page, sees, click } = await open({ down: true });
  await sees('Your practice week didn’t load.');
  await sees('Your sessions didn’t load.');
  await page.evaluate(() => { window.fx.down = false; });
  await click('Try again');
  await sees('3-day streak');
  await sees('Recent sessions');
});

test('a history from before line results points to the next scene', async () => {
  const { page, sees, click } = await open({ detail: {} });
  await sees('See how your lines went');
  await sees('Recent sessions');
  assert.equal(await page.evaluate(() => document.body.innerText.includes('No line results')), false);
  await click('Run a scene');
  assert.equal(await page.evaluate(() => window.went), '/dashboard/scene-study');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('preloadedScript')), null);
});
