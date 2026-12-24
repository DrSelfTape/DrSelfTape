// The real Scene Study flow, from choosing a role to hearing the scene, with
// fake voices, a fake recognizer and no network. Shared by the flow test and
// anything that wants to look at the screens.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';

const root = fileURLToPath(new URL('../', import.meta.url));

export const SCRIPT = [
  'MARA: You came back.',
  'CLAIRE: (quietly) I never left.',
  'MARA: Then where were you?',
  'CLAIRE: Close enough to hear you call my name.',
].join('\n');

const entry = `
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import SceneStudy from './src/panels/Dashboard/SceneStudy/index.jsx';
import Generator from './src/panels/Dashboard/AuditionGenerator/index.jsx';
window.requests = [];
window.recognizers = [];
// Hears nothing by itself; a test says a line with window.say(text).
if (!window.noRecognition) window.SpeechRecognition = class {
  constructor() { window.recognizers.push(this); }
  start() { this.on = true; }
  stop() { if (!this.on) return; this.on = false; setTimeout(() => this.onend?.(), 0); }
};
window.say = text => window.recognizers.at(-1).onresult?.({
  resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true })],
});
Object.defineProperty(navigator, 'permissions', { value: { query: async () => ({ state: window.micState || 'granted' }) } });
// Headless Chrome's fake microphone never answers, so the camera is ours.
const canvas = document.createElement('canvas');
canvas.getContext('2d');
navigator.mediaDevices.getUserMedia = async () => new MediaStream([
  ...canvas.captureStream(5).getTracks(),
  ...new AudioContext().createMediaStreamDestination().stream.getTracks(),
]);
// window.startAt = 'generator' opens the Scene Generator; its buttons lead on to Scene Study.
function Flow() {
  const [path, setPath] = useState(window.startAt);
  window.goTo = setPath;
  return path === 'generator' ? <Generator/> : <SceneStudy/>;
}
createRoot(document.getElementById('root')).render(<Flow/>);
`;

// A real, short WAV, so the page decodes and plays it for real. Silent unless a
// test sets window.voiceSeconds, which makes it sound that long.
const http = `
const wav = () => {
  const n = window.voiceSeconds ? window.voiceSeconds * 8000 : 1200, b = new ArrayBuffer(44 + n * 2), v = new DataView(b);
  const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * 2, true);
  if (window.voiceSeconds) for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin(i / 3) * 9000, true);
  return b;
};
export default { post: async (url, body) => { window.requests.push({ url, body }); return { data: url === 'tts' ? wav() : url === 'generate' ? { data: { scene: window.written } } : {} }; } };`;

const mocks = {
  'react-router-dom': `let location = { state: { scriptContent: ${JSON.stringify(SCRIPT)}, characters: ['MARA', 'CLAIRE'] } };
    export const useNavigate = () => (path, options) => { location = options; window.goTo(path); };
    export const useLocation = () => location; export const useSearchParams = () => [new URLSearchParams()];`,
  'react-redux': 'const dispatch = () => Promise.resolve({}); export const useDispatch = () => dispatch; export const useSelector = () => null;',
  'http': http,
  'constant': `export const baseURL = ''; export default { tts: 'tts', scenePartner: 'partner', sceneDirections: 'directions', generateScene: 'generate' };`,
  'analytics': 'export const trackEvent = () => {}; export const Events = {};',
  'PermissionsModal': `import React from 'react';
    export default ({ isOpen, onGranted, onDenied }) => isOpen ? React.createElement('div', { 'data-mic-modal': true },
      React.createElement('button', { onClick: () => onGranted(null) }, 'Allow mic'),
      React.createElement('button', { onClick: onDenied }, 'Not Now')) : null;`,
  'useHideMobileHeader': 'export default function useHideMobileHeader() {}',
  'useAIGate': 'export default function useAIGate() {}',
  'consentRequest': 'export const requestAiConsent = async () => true;',
  'tutorialProgress': 'export const markStep = () => {};',
  'PostSessionJournal': `import React from 'react'; export default () => React.createElement('div', { 'data-journal': true });`,
  'purchases': 'export const isNativeIOS = () => false;',
  'audioSession': 'export const resetAudioToPlayback = async () => {};',
  'saveMedia': 'export const saveBlobUrl = async () => {};',
  '@capgo/capacitor-speech-recognition': 'export const SpeechRecognition = { stop() {}, removeAllListeners() {} };',
  'jerichoSlice': 'export const logSession = x => x; export const reviewTape = x => x;',
  'craftJourneySlice': 'export const completeCraftNode = x => x; export const fetchCraftJourney = () => ({});',
  './ScriptUpload': 'export default () => null;',
  './SidesUpload': 'export default () => null;',
};

export async function bundleFlow() {
  const { outputFiles } = await build({
    absWorkingDir: root,
    stdin: { contents: entry, resolveDir: root, loader: 'jsx' },
    bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic',
    plugins: [{ name: 'flow-services', setup(builder) {
      builder.onResolve({ filter: /.*/ }, ({ path }) => {
        const key = Object.keys(mocks).find((k) => path === k || path.endsWith(`/${k}`));
        return key && { path: key, namespace: 'mock' };
      });
      builder.onLoad({ filter: /.*/, namespace: 'mock' }, ({ path }) => ({ contents: mocks[path], loader: 'js', resolveDir: root }));
    } }],
  });
  return outputFiles[0].text;
}

/** localStorage and the camera need a real origin, so serve the page. */
export async function serveFlow(css = '') {
  const js = await bundleFlow();
  const server = createServer((req, res) => {
    const isJs = req.url === '/flow.js';
    res.setHeader('Content-Type', isJs ? 'text/javascript' : 'text/html; charset=utf-8');
    res.end(isJs ? js : `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><div id="root"></div><script src="/flow.js"></script>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}

export async function openFlow(browser, url, setup = () => {}) {
  const context = await browser.createBrowserContext(); // fresh localStorage
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluateOnNewDocument(setup);
  await page.goto(url);
  const click = async (text) => {
    const find = (t) => [...document.querySelectorAll('button')].find((b) => !b.disabled && b.checkVisibility() && (b.textContent.trim() === t || b.getAttribute('aria-label') === t));
    await page.waitForFunction(find, {}, text);
    await (await page.evaluateHandle(find, text)).click();
  };
  const sees = (text) => page.waitForFunction((t) => document.body.innerText.includes(t), {}, text);
  const atLine = (n) => page.waitForFunction((i) => document.querySelector('[data-current="true"]')?.dataset.lineIdx === String(i), {}, n - 1);
  const listening = () => page.waitForFunction(() => window.recognizers.at(-1)?.on && window.recognizers.at(-1).onresult);
  const say = async (text) => { await listening(); await page.evaluate((t) => window.say(t), text); };
  const voiced = () => page.evaluate(() => window.requests.filter((r) => r.url === 'tts').map((r) => r.body.text));
  page.on('dialog', (dialog) => { errors.push(dialog.message()); dialog.dismiss(); });
  page.setDefaultTimeout(8000);
  return { page, errors, click, sees, atLine, say, listening, voiced };
}
