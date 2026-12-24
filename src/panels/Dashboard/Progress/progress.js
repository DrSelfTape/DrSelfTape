// Reads the actor's own rehearsal history. Nothing here is estimated: a session
// without line results says so, and the streak is the server's.
const MAX_SESSIONS = 12;

const unwrap = (response) => {
  if (response?.data?.success === false) throw new Error('unavailable');
  return response?.data?.data ?? null;
};

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : null);

function toSession(row, feedback) {
  const saved = feedback?.scene_result;
  const ran = count(saved?.lines_ran);
  const byVoice = count(saved?.lines_by_voice);
  const text = Array.isArray(saved?.revisit_text) ? saved.revisit_text : [];
  const numbers = Array.isArray(saved?.lines_to_revisit) ? saved.lines_to_revisit : [];
  return {
    id: row.id,
    at: row.created_at,
    role: row.role_played || 'Your scene',
    seconds: count(row.duration_seconds) || 0,
    result: ran && byVoice !== null && byVoice <= ran ? {
      ran, byVoice, total: Math.max(count(saved.lines_total) || ran, ran),
      revisit: numbers.map((line, i) => ({ line, text: typeof text[i] === 'string' ? text[i] : '' })),
    } : null,
    script: typeof saved?.script === 'string' ? saved.script : '',
    characters: Array.isArray(saved?.characters) ? saved.characters.filter((c) => typeof c === 'string') : [],
  };
}

export async function loadWeek(get, signal) {
  const week = unwrap(await get('/v1/growth/practice/week/', { signal }));
  if (!Array.isArray(week?.days)) throw new Error('unavailable');
  return { days: week.days, streak: count(week.current_streak_days) || 0 };
}

/** The latest rehearsals, newest first, with line results where there are any. */
export async function loadSessions(get, signal) {
  const rows = unwrap(await get('/v1/ai/session-log/', { params: { limit: 50 }, signal }));
  if (!Array.isArray(rows)) throw new Error('unavailable');
  const scenes = rows.filter((row) => row?.id && row.session_type === 'live_scene').slice(0, MAX_SESSIONS);
  const sessions = [];
  for (let i = 0; i < scenes.length; i += 4) {
    sessions.push(...await Promise.all(scenes.slice(i, i + 4).map(async (row) => {
      // One unreadable session must not hide the rest.
      const detail = await get(`/v1/ai/session-log/${row.id}/`, { signal }).then(unwrap).catch(() => null);
      return toSession(row, detail?.ai_feedback);
    })));
  }
  return sessions;
}

/** Sessions of the same script and role, newest scene first. */
export function groupScenes(sessions) {
  const scenes = new Map();
  sessions.filter((s) => s.result && s.script).forEach((session) => {
    const key = `${session.role}\n${session.script}`;
    if (!scenes.has(key)) scenes.set(key, []);
    scenes.get(key).push(session);
  });
  return [...scenes.values()].map((runs) => {
    const latest = runs[0];
    const first = runs[runs.length - 1];
    // Only a like-for-like comparison says anything about improving.
    const comparable = runs.length > 1 && first.result.ran === latest.result.ran;
    return {
      latest,
      sessions: runs.length,
      partners: latest.characters.filter((name) => name !== latest.role),
      opening: latest.script.split('\n')[0].replace(/^[^:]*:\s*/, ''),
      change: comparable ? { from: first.result.revisit.length, to: latest.result.revisit.length } : null,
    };
  });
}

export function duration(seconds) {
  if (seconds < 60) return seconds > 0 ? 'under a minute' : '0 min';
  return `${Math.round(seconds / 60)} min`;
}

/** 'YYYY-MM-DD' is a calendar day, so read it as one, not as midnight UTC. */
export function weekday(date) {
  const [y, m, d] = String(date).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short' });
}
