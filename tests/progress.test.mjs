process.env.TZ = 'America/Los_Angeles';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { duration, groupScenes, loadSessions, loadWeek, weekday } from '../src/panels/Dashboard/Progress/progress.js';

const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
  stdin: { contents: "export * from './src/utils/sceneResults'; export { parseScript } from './src/utils/scriptParse';", resolveDir: fileURLToPath(new URL('../', import.meta.url)) },
  bundle: true, write: false, format: 'esm',
});
const { lineResult, savedResult, parseScript } = await import(`data:text/javascript,${encodeURIComponent(outputFiles[0].text)}`);

const lines = [
  { character: 'MAYA', dialogue: 'You came back.' },
  { character: 'LEO', dialogue: '(quietly) I said I would\ncome back to you.' },
];
const spoken = 'I said I would come back to you';

test('a saved result reopens as the same scene', () => {
  const saved = savedResult(lines, 'LEO', { 1: lineResult(spoken, null) });
  assert.deepEqual([saved.lines_by_voice, saved.lines_ran, saved.lines_total], [0, 1, 1]);
  assert.deepEqual(saved.lines_to_revisit, [2]);
  const again = parseScript(saved.script, saved.characters);
  assert.deepEqual(again.map((l) => l.character), ['MAYA', 'LEO']);
  assert.match(again[1].dialogue, /I said I would come back to you/);
});

test('nothing is saved for a scene that was never listened to, and a huge script is left out', () => {
  assert.equal(savedResult(lines, 'LEO', {}), null);
  const long = [...lines, { character: 'MAYA', dialogue: 'word '.repeat(4000) }];
  assert.equal(savedResult(long, 'LEO', { 1: lineResult(spoken, spoken) }).script, undefined);
});

const row = (id, extra = {}) => ({ id, session_type: 'live_scene', role_played: 'LEO', created_at: `2026-12-${10 + id}T20:00:00Z`, duration_seconds: 120, ...extra });
const feedback = (revisit, script = 'MAYA: You came back.\nLEO: I said I would.') => ({ scene_result: {
  lines_by_voice: 4, lines_ran: 5, lines_total: 6, lines_to_revisit: revisit, revisit_text: revisit.map((n) => `line ${n}`), script, characters: ['MAYA', 'LEO'],
} });

test('sessions keep their order, skip other work, and survive one bad record', async () => {
  const details = { 3: feedback([2]), 2: null, 1: { conversation_history: [] } };
  const get = async (url) => {
    const id = url.match(/session-log\/(\d+)\//)?.[1];
    if (!id) return { data: { success: true, data: [row(3), row(9, { session_type: 'cd_coach' }), row(2), row(1)] } };
    if (!details[id]) throw new Error('500');
    return { data: { success: true, data: { id: Number(id), ai_feedback: details[id] } } };
  };
  const sessions = await loadSessions(get);
  assert.deepEqual(sessions.map((s) => s.id), [3, 2, 1]);
  assert.deepEqual(sessions.map((s) => Boolean(s.result)), [true, false, false]);
  assert.deepEqual(sessions[0].result.revisit, [{ line: 2, text: 'line 2' }]);
});

test('improvement is only claimed between equal runs of the same scene', () => {
  const session = (id, revisit, ran = 5) => ({ id, role: 'LEO', script: 'MAYA: Hi.\nLEO: Yes.', characters: ['MAYA', 'LEO'], result: { ran, revisit: revisit.map((line) => ({ line })) } });
  const [scene] = groupScenes([session(2, [1]), session(1, [1, 2, 3])]);
  assert.deepEqual([scene.sessions, scene.change, scene.partners, scene.opening], [2, { from: 3, to: 1 }, ['MAYA'], 'Hi.']);
  assert.equal(groupScenes([session(2, [1]), session(1, [1, 2], 2)])[0].change, null);
});

test('a calendar day stays that day in Los Angeles', () => {
  assert.equal(weekday('2026-12-24'), 'Thu');
  assert.equal(duration(0), '0 min');
  assert.equal(duration(40), 'under a minute');
  assert.equal(duration(130), '2 min');
});

test('an answer that is not a week is a failure, not an empty week', async () => {
  await assert.rejects(loadWeek(async () => ({ data: { success: true, data: null } })));
});
