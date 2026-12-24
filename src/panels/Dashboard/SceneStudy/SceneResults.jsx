import ReaderDialogue from './ReaderDialogue';
import { clock, resultLabel } from '../../../utils/sceneResults';

/** What the actor sees when the scene ends: how it went, and what to run next. */
export default function SceneResults({ summary, seconds, run, practiced, hideActor, showDirections, onPractice }) {
  const { byVoice, ran, mine, revisit, strongest } = summary;
  const listened = ran > 0;
  const title = !listened ? 'You got through the scene.'
    : practiced ? (revisit.length ? 'Good work. Those lines are fresher now.' : 'Every line is there now.')
      : revisit.length === 0 ? 'Nice run. Your lines are there.'
        : `Nice run. ${revisit.length === 1 ? 'One line' : 'A few lines'} to revisit.`;
  return (
    <section className="studio-results" aria-label="Scene results">
      <p className="studio-results-eyebrow">Scene complete</p>
      <h2 role="status">{title}</h2>
      {listened && <>
        <p className="studio-results-score"><strong>{byVoice}</strong><span>/{ran}</span></p>
        <p className="studio-results-note">lines by voice</p>
        <div className="studio-results-bar" aria-hidden="true"><span style={{ width: `${(byVoice / ran) * 100}%` }} /></div>
        {ran < mine && <p className="studio-results-note">You ran {ran} of your {mine} lines.</p>}
      </>}
      <p className="studio-results-facts"><span>Time <b>{clock(seconds)}</b></span><span>Run <b>{run}</b></span></p>
      {!listened && <p className="studio-results-note">Timed mode doesn’t listen, so there are no line results. Run it hands-free to see them.</p>}
      {strongest && <p className="studio-results-note">Strongest: <b>line {strongest.index + 1}</b>, every word on the first try</p>}
      {revisit.length > 0 && <div className="studio-results-revisit">
        <h3>Lines to revisit</h3>
        <ul>{revisit.map((line) => (
          <li key={line.index}>
            <p><ReaderDialogue text={line.text} hidden={hideActor} showDirections={showDirections} /></p>
            <small>Line {line.index + 1} · {resultLabel(line)}</small>
            {line.heard && <small>We heard “{line.heard}”</small>}
          </li>
        ))}</ul>
        {onPractice && <button type="button" onClick={() => onPractice(revisit.map((line) => line.index))}>
          {revisit.length === 1 ? 'Practice this line' : `Practice these ${revisit.length} lines`}
        </button>}
        <small>The app can mishear, so trust your own ear too.</small>
      </div>}
    </section>
  );
}
