import { useState, useMemo, useEffect, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import ScriptUpload from './ScriptUpload';
import SidesUpload from './SidesUpload';
import RolePicker from './RolePicker';
import LiveSceneMode from './LiveSceneMode';
import SelfTapeRecorder from './SelfTapeRecorder';
import PostSessionJournal from '../../../components/Shared/PostSessionJournal';
import { markStep } from '../../../components/Dashboard/tutorialProgress';
import useAIGate from '../../../components/AIConsent/useAIGate';
import { parseScript, extractCharacters } from '../../../utils/scriptParse';
import { unlockAudio } from '../../../utils/unlockAudio';
import { readerPrefs, saveReaderPrefs } from './readerPrefs';
import useDeviceVoices from './useDeviceVoices';
import { unlockBasic } from '../../../utils/basicReader';

// Picking a role lands straight in the AI Reader. The silent teleprompter
// used to sit between them as its own step with a Practice / AI Reader toggle,
// which asked the actor to choose a mode before they had heard the scene — and
// the reader IS the product. Removed 2026-10-10 at Joseph's call: "for the
// practice we only need the AI reader, instead of practice or AI reader."
const STEPS = ['upload', 'pick-role', 'live'];
const STEP_LABELS = ['Upload Script', 'Pick Role', 'AI Reader'];

export default function SceneStudy() {
  // Apple Guideline 5.1.1(i) — Practice mode pipes script text through
  // Claude / GPT for scene partner replies + script formatting.
  useAIGate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  // v2 is now the default; ?layout=v1 falls back to the legacy chrome.
  const useV2 = searchParams.get('layout') !== 'v1';
  const [step, setStep] = useState('upload');
  const [scriptText, setScriptText] = useState('');
  const [cachedCharacters, setCachedCharacters] = useState(null);
  const [selectedRole, setSelectedRole] = useState('');
  const [selectedVoice, setSelectedVoice] = useState(() => readerPrefs().voice);
  const deviceVoices = useDeviceVoices();
  const [reader, setReader] = useState(() => ({ engine: readerPrefs().engine, voiceURI: readerPrefs().voiceURI }));
  // A remembered voice can be missing on this device: fall back to one it has.
  const engine = reader.engine === 'basic' && deviceVoices.length ? 'basic' : 'premium';
  const voiceURI = (deviceVoices.find((v) => v.voiceURI === reader.voiceURI) || deviceVoices[0])?.voiceURI || '';
  const selectReader = (patch) => {
    const next = { engine, voiceURI, ...patch };
    setReader(next);
    saveReaderPrefs(next);
  };
  // False only when the actor asked for the reader's full setup first.
  const [autoStart, setAutoStart] = useState(true);
  // Unlocked by the tap that starts the scene, then owned by LiveSceneMode.
  const audioContextRef = useRef(null);
  const [showJournal, setShowJournal] = useState(null); // null or session type string
  // Set when entering from Craft Journey — passed to LiveSceneMode so the
  // session-complete handler can dispatch completeCraftNode and unlock
  // the next node on the path.
  const [craftSkill, setCraftSkill] = useState('');

  // Check for preloaded script from route state or sessionStorage
  useEffect(() => {
    // Priority 1: route state (passed via navigate)
    const routeScript = location?.state?.scriptContent;
    const routeCharacters = location?.state?.characters;
    const routeCraftSkill = location?.state?.craft_skill;
    const routeRole = location?.state?.role;
    if (routeScript) {
      setScriptText(routeScript);
      if (Array.isArray(routeCharacters) && routeCharacters.length) {
        setCachedCharacters(routeCharacters);
      }
      if (routeCraftSkill) setCraftSkill(routeCraftSkill);
      if (routeRole) setSelectedRole(routeRole);
      setStep('pick-role');
      // Clear sessionStorage if it was also set
      sessionStorage.removeItem('preloadedScript');
      return;
    }

    // Priority 2: sessionStorage (fallback for mobile tab navigation)
    const raw = sessionStorage.getItem('preloadedScript');
    if (raw) {
      try {
        const { scriptContent, characters: preloadedCharacters, craft_skill, role } = JSON.parse(raw);
        if (scriptContent) {
          setScriptText(scriptContent);
          if (Array.isArray(preloadedCharacters) && preloadedCharacters.length) {
            setCachedCharacters(preloadedCharacters);
          }
          if (craft_skill) setCraftSkill(craft_skill);
          if (role) setSelectedRole(role);
          setStep('pick-role');
        }
      } catch { /* ignore */ }
      sessionStorage.removeItem('preloadedScript');
    }
  }, [location?.state]);

  // Parse lines (always — LiveSceneMode / RecordTake need the dialogue
  // structure, not just the cast list). For the character list itself
  // we prefer the BE-cached value when available and fall back to the
  // parser, so legacy scripts saved before the `characters` field
  // landed still work.
  const parsedLines = useMemo(
    () => parseScript(scriptText, cachedCharacters),
    [scriptText, cachedCharacters]
  );
  const parsedCharacters = useMemo(() => extractCharacters(parsedLines), [parsedLines]);
  const characters = cachedCharacters && cachedCharacters.length
    ? cachedCharacters
    : parsedCharacters;

  const currentStepIdx = STEPS.indexOf(step);

  // Mark tutorial step when user starts practicing
  useEffect(() => {
    if (step === 'live') {
      markStep('practice_ai');
    }
  }, [step]);

  // Focus mode — breathing exercise before recording

  // Self-tape recording mode — full screen camera overlay
  if (step === 'tape') {
    return (
      <SelfTapeRecorder
        lines={parsedLines}
        userRole={selectedRole}
        voice={selectedVoice}
        onClose={() => setStep('pick-role')}
      />
    );
  }

  // Live scene mode — full screen overlay
  if (step === 'live') {
    return (
      <LiveSceneMode
        lines={parsedLines}
        userRole={selectedRole}
        characters={characters}
        initialVoice={selectedVoice}
        initialEngine={engine}
        initialVoiceURI={voiceURI}
        onReader={selectReader}
        craftSkill={craftSkill}
        autoStart={autoStart}
        audioContextRef={audioContextRef}
        onTape={() => setStep('tape')}
        onExit={() => { setShowJournal('live-scene'); setStep('pick-role'); }}
      />
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-2">
      {/* Live Study Mode Banner — hidden in v2 layout (tabs replace it) */}
      {!useV2 && step === 'pick-role' && selectedRole && (
        <div className="mb-4 sm:mb-6 rounded-2xl p-5 border relative overflow-hidden aurora-card">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_left,_rgba(212,168,95,0.16),_transparent_60%)]" />
          <div className="relative flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-[#0A0A0A] text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider" style={{ background: 'var(--aurora-heritage-gold)' }}>New</span>
                <h3 className="font-bold text-base" style={{ color: 'var(--aurora-text)' }}>Live Study Mode</h3>
              </div>
              <p className="text-sm" style={{ color: 'var(--aurora-sub)' }}>
                Hands-free real-time AI scene partner. Say your lines. The AI responds with voice instantly.
              </p>
            </div>
            <button
              onClick={() => { setAutoStart(false); setStep('live'); }}
              className="font-semibold px-5 py-2.5 rounded-xl transition-all duration-200 whitespace-nowrap cursor-pointer flex items-center justify-center gap-2 text-sm w-full sm:w-auto"
              style={{ background: 'linear-gradient(135deg, var(--aurora-heritage-gold-light), var(--aurora-heritage-gold), var(--aurora-accent-deep))', color: 'var(--dst-on-fill-ink)', boxShadow: 'var(--aurora-shadow-coral)' }}
            >
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
                <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
              </svg>
              Study with AI
            </button>
          </div>
        </div>
      )}

      {/* Step Indicator — hidden in v2 practice view (tabs replace it) */}
      <div className="flex items-center gap-2 mb-4 sm:mb-8">
        {STEPS.map((s, i) => (
          <div key={s} className="flex items-center gap-2">
            <div
              className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                i <= currentStepIdx
                  ? 'text-[var(--dst-on-fill-ink)]'
                  : 'text-[rgba(10,10,10,0.4)]'
              }`}
              style={{ background: i <= currentStepIdx ? 'var(--aurora-heritage-gold)' : 'var(--aurora-glass-strong)', border: '1px solid var(--aurora-line)' }}
            >
              {i + 1}
            </div>
            <span
              className={`text-sm font-medium hidden sm:inline ${
                i <= currentStepIdx ? 'text-[#0A0A0A]' : 'text-[rgba(10,10,10,0.4)]'
              }`}
            >
              {STEP_LABELS[i]}
            </span>
            {i < STEPS.length - 1 && (
              <div
                className={`w-8 h-0.5 ${
                  i < currentStepIdx ? 'bg-[#D4A85F]' : 'bg-[var(--dst-line)]'
                }`}
              />
            )}
          </div>
        ))}
      </div>

      {/* Step Content */}
      {step === 'upload' && (
        <div className="max-w-2xl mx-auto">
          <SidesUpload
            onReady={({ scriptContent, characters, role }) => {
              setScriptText(scriptContent);
              if (Array.isArray(characters) && characters.length) setCachedCharacters(characters);
              if (role) setSelectedRole(role);
              setStep('pick-role');
            }}
          />
          <div className="flex items-center gap-3 my-4">
            <div className="flex-1 h-px bg-[#F4F4EE]" />
            <span className="text-[11px] text-[rgba(10,10,10,0.4)] font-semibold uppercase tracking-wide">or a plain script</span>
            <div className="flex-1 h-px bg-[#F4F4EE]" />
          </div>
          <ScriptUpload
            onSubmit={(text) => {
              setScriptText(text);
              setStep('pick-role');
            }}
          />
        </div>
      )}

      {step === 'pick-role' && (
        <RolePicker
          characters={characters}
          solo={parsedLines.length > 0 && parsedCharacters.length === 1 && characters.length === 1}
          selectedRole={selectedRole}
          onSelectRole={setSelectedRole}
          selectedVoice={selectedVoice}
          onSelectVoice={(v) => { setSelectedVoice(v); saveReaderPrefs({ voice: v }); }}
          deviceVoices={deviceVoices}
          engine={engine}
          voiceURI={voiceURI}
          onSelectEngine={selectReader}
          onStart={() => {
            audioContextRef.current = unlockAudio(audioContextRef.current);
            if (engine === 'basic') unlockBasic();
            setAutoStart(true);
            setStep('live');
          }}
          onOptions={() => { setAutoStart(false); setStep('live'); }}
          onTape={parsedLines.length > 0 ? () => setStep('tape') : undefined}
          onBack={() => setStep('upload')}
        />
      )}

      {/* Post-session journal modal */}
      {showJournal && (
        <PostSessionJournal
          sessionType={showJournal}
          scriptTitle={selectedRole ? `${selectedRole}'s ${parsedCharacters.length === 1 ? 'monologue' : 'scene'}` : ''}
          onClose={() => setShowJournal(null)}
        />
      )}
    </div>
  );
}
