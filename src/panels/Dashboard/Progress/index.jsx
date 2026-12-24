import { useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import axios from '../../../redux/http';
import { duration, groupScenes, loadSessions, loadWeek, weekday } from './progress';
import './progress.css';

const when = (iso) => new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

function Week({ week }) {
  const days = week.days;
  const max = Math.max(...days.map((day) => day.seconds || 0), 1);
  const practiced = days.filter((day) => day.seconds > 0).length;
  const total = days.reduce((sum, day) => sum + (day.seconds || 0), 0);
  return (
    <section className="pg-card pg-week" aria-label="Last 7 days">
      <ol>{days.map((day, i) => (
        <li key={day.date} data-today={i === days.length - 1}>
          <div aria-hidden="true"><span style={{ height: day.seconds > 0 ? `${Math.max(14, (day.seconds / max) * 100)}%` : 0 }} /></div>
          <small aria-label={`${weekday(day.date)}: ${duration(day.seconds || 0)}`}>{weekday(day.date)}</small>
        </li>
      ))}</ol>
      <div>
        <h2>{week.streak > 0 ? `${week.streak}-day streak` : 'Start a streak today'}</h2>
        <p>{practiced > 0
          ? <>You rehearsed <b>{practiced} of the last 7 days</b>, <b>{duration(total)}</b> in all.</>
          : 'Run a scene and today lights up.'}</p>
      </div>
    </section>
  );
}

export default function Progress() {
  const navigate = useNavigate();
  const user = useSelector((state) => state.auth?.user);
  // No consent means no saved sessions, and asking would open the consent box.
  const canRead = Boolean(user?.ai_consent_accepted_at || user?.is_staff);
  const [week, setWeek] = useState(null);
  const [sessions, setSessions] = useState(null);
  const [failed, setFailed] = useState({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const settle = (name, request, save) => request
      .then((value) => { if (!signal.aborted) { save(value); setFailed((f) => ({ ...f, [name]: false })); } })
      .catch(() => { if (!signal.aborted) setFailed((f) => ({ ...f, [name]: true })); });
    settle('week', loadWeek(axios.get, signal), setWeek);
    settle('sessions', canRead ? loadSessions(axios.get, signal) : Promise.resolve([]), setSessions);
    return () => controller.abort();
  }, [canRead, attempt]);

  // The phone app listens for the event; the website follows the address.
  const openScene = useCallback((session) => {
    if (session?.script) {
      sessionStorage.setItem('preloadedScript', JSON.stringify({
        scriptContent: session.script, scriptTitle: `${session.role}'s scene`,
        characters: session.characters, role: session.role,
      }));
    }
    window.dispatchEvent(new CustomEvent('drst-navigate', { detail: { tab: 'scenes' } }));
    navigate('/dashboard/scene-study');
  }, [navigate]);

  const retry = <button type="button" className="pg-button" onClick={() => setAttempt((n) => n + 1)}>Try again</button>;
  const scenes = groupScenes(sessions || []);
  const hasResults = Boolean(sessions?.some((session) => session.result));
  const toWorkOn = scenes.filter((scene) => scene.latest.result.revisit.length > 0);

  return (
    <div className="pg">
      <header>
        <h1>Your progress</h1>
        <p>Every scene you rehearse, finished or not.</p>
      </header>

      {week ? <Week week={week} />
        : failed.week ? <section className="pg-card" role="alert"><p>Your practice week didn’t load.</p>{retry}</section>
          : <div className="pg-card pg-loading" role="status">Loading your week…</div>}

      {failed.sessions && !sessions && <section className="pg-card" role="alert"><p>Your sessions didn’t load.</p>{retry}</section>}
      {!failed.sessions && !sessions && <div className="pg-card pg-loading" role="status">Loading your sessions…</div>}

      {sessions?.length === 0 && <section className="pg-card pg-empty">
        <h2>Your first scene goes here</h2>
        <p>Run lines hands-free in Scene Study. You’ll see how each line went, and what to work on next.</p>
        <button type="button" className="pg-button" data-primary onClick={() => openScene()}>Run a scene</button>
      </section>}

      {sessions?.length > 0 && !hasResults && <section className="pg-card pg-empty">
        <h2>See how your lines went</h2>
        <p>Your next hands-free scene shows which lines you said, which to work on, and how you improve.</p>
        <button type="button" className="pg-button" data-primary onClick={() => openScene()}>Run a scene</button>
      </section>}

      {toWorkOn.length > 0 && <section aria-labelledby="pg-work">
        <h2 id="pg-work">Lines to work on</h2>
        {toWorkOn.map(({ latest }) => (
          <article className="pg-card" key={latest.id}>
            <h3>{latest.role}</h3>
            <ul>{latest.result.revisit.map((item) => <li key={item.line}>{item.text || 'Your line'}<small>Line {item.line}</small></li>)}</ul>
            <button type="button" className="pg-button" data-primary onClick={() => openScene(latest)}>Rehearse this scene</button>
          </article>
        ))}
      </section>}

      {scenes.length > 0 && <section aria-labelledby="pg-scenes">
        <h2 id="pg-scenes">Your scenes</h2>
        {scenes.map((scene) => (
          <article className="pg-card pg-row" key={scene.latest.id}>
            <div>
              <h3>{scene.latest.role}{scene.partners.length > 0 && <span> with {scene.partners.join(', ')}</span>}</h3>
              <p className="pg-quote">“{scene.opening}”</p>
              <p>{scene.sessions} {scene.sessions === 1 ? 'session' : 'sessions'} · last {when(scene.latest.at)}
                {scene.change && scene.change.from !== scene.change.to && <> · lines to revisit <b>{scene.change.from} → {scene.change.to}</b></>}</p>
            </div>
            <button type="button" className="pg-button" onClick={() => openScene(scene.latest)} aria-label={`Rehearse ${scene.latest.role}'s scene`}>Rehearse</button>
          </article>
        ))}
      </section>}

      {sessions?.length > 0 && <section aria-labelledby="pg-recent">
        <h2 id="pg-recent">Recent sessions</h2>
        <ul className="pg-card pg-sessions">{sessions.map(({ id, at, role, seconds, result }) => (
          <li key={id}>
            <div><b>{role}</b><small>{when(at)} · {duration(seconds)}</small></div>
            {result ? <div className="pg-score">
              <span><b>{result.byVoice}/{result.ran}</b> lines by voice</span>
              <div aria-hidden="true"><span style={{ width: `${(result.byVoice / result.ran) * 100}%` }} /></div>
              {result.ran < result.total && <small>Ran {result.ran} of {result.total} lines</small>}
            </div> : hasResults && <small>No line results</small>}
          </li>
        ))}</ul>
        {hasResults && <p className="pg-foot">Line results come from hands-free scenes. Timed scenes and older sessions don’t have them.</p>}
      </section>}
    </div>
  );
}
