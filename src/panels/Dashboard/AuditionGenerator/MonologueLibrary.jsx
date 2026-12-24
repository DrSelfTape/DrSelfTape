import { useState } from 'react';
import Chip from './Chip';
import { CLASSICS, MODERN } from './monologues';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'shakespeare', label: 'Shakespeare' },
  { id: 'classic', label: 'Classic plays' },
  { id: 'modern', label: 'Modern plays' },
];
const isShakespeare = (piece) => piece.writer === 'William Shakespeare';

const minutes = (text) => {
  const spoken = text.replace(/\([^)]*\)/g, ' ').split(/\s+/).filter(Boolean).length;
  const half = Math.max(1, Math.round(spoken / 130 * 2)) / 2;
  return half === 0.5 ? 'About 30 seconds' : `About ${String(half).replace('.5', '½').replace(/^0/, '')} min`;
};

const row = {
  width: '100%', minHeight: 44, textAlign: 'left', padding: '14px 16px', borderRadius: 14,
  background: 'var(--aurora-glass)', border: '1px solid var(--aurora-line)', color: 'var(--aurora-text)',
};
const quiet = { display: 'block', fontSize: 13, lineHeight: 1.5, color: 'var(--aurora-sub)' };

/** Well-known speeches: free ones to read here, modern ones to go and find. */
export default function MonologueLibrary({ onPick, onWriteLike }) {
  const [filter, setFilter] = useState('all');
  const classics = CLASSICS.filter((p) => (
    filter === 'all' || (filter === 'shakespeare' && isShakespeare(p)) || (filter === 'classic' && !isShakespeare(p))
  ));
  const modern = filter === 'all' || filter === 'modern' ? MODERN : [];

  return (
    <div style={{ animation: 'fadeIn 0.25s ease both' }}>
      <div role="group" aria-label="Show" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
        {FILTERS.map((f) => <Chip key={f.id} label={f.label} active={filter === f.id} onClick={() => setFilter(f.id)} />)}
      </div>

      {classics.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))' }}>
          {classics.map((p) => (
            <li key={p.id} style={{ display: 'flex' }}>
              <button type="button" onClick={() => onPick(p)} style={{ ...row, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                <span style={{ display: 'block', fontSize: 15, fontWeight: 700 }}>{p.character}</span>
                <span style={quiet}>{p.play} · {p.writer}</span>
                <span style={{ ...quiet, color: 'var(--aurora-text)', margin: '6px 0' }}>{p.about}</span>
                <span style={quiet}>{p.mood} · {minutes(p.text)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {modern.length > 0 && (
        <section style={{ marginTop: classics.length ? 28 : 0 }}>
          <h3 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 4px', color: 'var(--aurora-text)' }}>Modern plays</h3>
          <p style={{ ...quiet, margin: '0 0 12px' }}>
            These are still under copyright, so we can’t show the words. Find the play at a library or bookshop, then add the speech in Scripts. Or have us write an original piece on the same themes.
          </p>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))' }}>
            {modern.map((p) => (
              <li key={p.id} style={row}>
                <span style={{ display: 'block', fontSize: 15, fontWeight: 700 }}>{p.character}</span>
                <span style={quiet}>{p.play} · {p.writer}</span>
                <span style={{ ...quiet, color: 'var(--aurora-text)', margin: '6px 0' }}>Themes: {p.themes}.</span>
                <button
                  type="button"
                  aria-label={`Write an original on the themes of ${p.character}, ${p.play}`}
                  onClick={() => onWriteLike(p)}
                  style={{ minHeight: 44, padding: 0, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--aurora-accent-deep)', fontSize: 14, fontWeight: 600, textDecoration: 'underline' }}
                >
                  Write an original
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
