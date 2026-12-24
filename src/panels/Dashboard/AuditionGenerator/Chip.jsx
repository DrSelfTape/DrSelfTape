/** One choice in a row of choices. */
export default function Chip({ label, active, onClick, wide }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      style={{
        minHeight: 44,
        padding: wide ? '10px 0' : '8px 14px',
        flex: wide ? 1 : undefined,
        borderRadius: 20,
        cursor: 'pointer',
        fontSize: 13,
        fontWeight: 500,
        transition: 'all 0.15s',
        background: active ? 'var(--dst-brass-tint)' : 'var(--aurora-glass-strong)',
        color: active ? 'var(--aurora-accent-deep)' : 'var(--aurora-sub)',
        border: active ? '1px solid var(--dst-brass-tint-line)' : '1px solid var(--aurora-line)',
        textAlign: 'center',
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </button>
  );
}
