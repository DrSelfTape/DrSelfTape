import { PARTNER_VOICES as VOICES, DEFAULT_PARTNER_VOICE } from './partnerVoices';

const chip = (selected) => `min-h-[44px] rounded-xl border-2 transition-colors cursor-pointer ${
  selected
    ? 'border-[#D4A85F] bg-[#D4A85F]/10 text-[#7A5A18]'
    : 'border-[var(--dst-line)] bg-white text-[rgba(10,10,10,0.72)] hover:border-[rgba(10,10,10,0.3)]'
}`;

/** The one screen between a script and hearing it: who you are, who reads with you, go. */
export default function RolePicker({
  characters,
  solo = false,
  selectedRole,
  onSelectRole,
  selectedVoice,
  onSelectVoice,
  deviceVoices = [],
  engine = 'premium',
  voiceURI,
  onSelectEngine,
  onStart,
  onOptions,
  onTape,
  onBack,
}) {
  const voice = selectedVoice || DEFAULT_PARTNER_VOICE;

  return (
    <div className="max-w-xl mx-auto">
      <button type="button" onClick={onBack} className="min-h-[44px] text-sm font-medium text-[rgba(10,10,10,0.62)] cursor-pointer">
        ← Change script
      </button>

      <h2 className="text-2xl font-bold text-[#0A0A0A] mt-1 mb-4">{solo ? 'Your monologue' : 'Who are you playing?'}</h2>
      {characters.length === 0 ? (
        <div className="bg-yellow-50 border border-yellow-200 text-yellow-800 px-4 py-3 rounded-lg text-sm">
          No characters detected. Make sure your script uses the format{' '}
          <code className="bg-yellow-100 px-1 rounded">CHARACTER: dialogue</code>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {characters.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={selectedRole === name}
              onClick={() => onSelectRole(name)}
              className={`${chip(selectedRole === name)} px-5 text-base font-semibold`}
            >
              {name}
            </button>
          ))}
        </div>
      )}

      {solo && (
        <p className="mt-4 text-sm text-[rgba(10,10,10,0.72)]">
          It’s just you, so no reader and no tokens. The speech moves on beat by beat as you say it.
        </p>
      )}
      {!solo && <>
      <h3 className="text-base font-bold text-[#0A0A0A] mt-8 mb-3">Your reader’s voice</h3>
      <div className="grid grid-cols-2 gap-2 mb-3" role="group" aria-label="Voice quality">
        {[
          { id: 'premium', label: 'Premium', note: 'Natural character voices. Uses AI tokens unless your plan is unlimited.' },
          { id: 'basic', label: 'Basic', note: deviceVoices.length ? 'Your device’s own voice. Never uses tokens.' : 'No voices installed on this device.' },
        ].map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={engine === option.id}
            disabled={option.id === 'basic' && !deviceVoices.length}
            onClick={() => onSelectEngine({ engine: option.id })}
            className={`${chip(engine === option.id)} px-4 py-3 text-left disabled:opacity-50 disabled:cursor-not-allowed`}
          >
            <span className="block text-sm font-semibold">{option.label}</span>
            <span className="block text-xs text-[rgba(10,10,10,0.62)]">{option.note}</span>
          </button>
        ))}
      </div>
      {engine === 'basic' ? (
        <label className="block text-sm font-medium text-[#0A0A0A]">
          Device voice
          <select
            value={voiceURI}
            onChange={(event) => onSelectEngine({ voiceURI: event.target.value })}
            className="block w-full min-h-[44px] mt-1 px-3 rounded-xl border border-[var(--dst-line)] bg-white"
          >
            {deviceVoices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name} · {v.lang}</option>)}
          </select>
          <span className="block mt-2 text-xs font-normal text-[rgba(10,10,10,0.62)]">
            One voice reads every other character.{onTape && ' Self-tapes always use a premium voice.'}
          </span>
        </label>
      ) : <div className="flex flex-wrap gap-2">
        {VOICES.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={voice === v.id}
            onClick={() => onSelectVoice(v.id)}
            className={`${chip(voice === v.id)} px-4 py-2 text-left`}
          >
            <span className="block text-sm font-semibold">{v.label}</span>
            <span className="block text-xs text-[rgba(10,10,10,0.62)]">{v.gender} · {v.accent}</span>
          </button>
        ))}
      </div>}
      </>}

      <button
        type="button"
        onClick={onStart}
        disabled={!selectedRole}
        className="w-full min-h-[56px] mt-8 rounded-xl bg-[#D4A85F] hover:bg-[#C09850] text-[#0A0A0A] text-base font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {selectedRole ? `Rehearse as ${selectedRole}` : 'Pick your role to start'}
      </button>
      {selectedRole && (
        <div className="flex flex-wrap justify-center gap-x-6 mt-2 text-sm font-medium text-[#7A5A18]">
          {onTape && <button type="button" onClick={onTape} className="min-h-[44px] underline cursor-pointer">Record self-tape</button>}
          <button type="button" onClick={onOptions} className="min-h-[44px] underline cursor-pointer">More options</button>
        </div>
      )}
    </div>
  );
}
