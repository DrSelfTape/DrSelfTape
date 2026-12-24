import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useDispatch } from 'react-redux';
import ModePicker from './ModePicker';
import StudioScript from './StudioScript';
import ReaderSettings from './ReaderSettings';
import ReaderDialogue from './ReaderDialogue';
import SceneResults from './SceneResults';
import { speakBasic } from '../../../utils/basicReader';
import { followWords, wordAtChar, wordStarts } from '../../../utils/wordTiming';
import { StudioRehearsalHeader, StudioRehearsalControls } from './StudioRehearsalChrome';
import axios from '../../../redux/http';
import endPoints from '../../../redux/constant';
import PermissionsModal from '../../../components/PermissionsModal';
import useHideMobileHeader from '../../../components/Shared/useHideMobileHeader';
import { isNativeIOS } from '../../../utils/purchases';
import { SpeechRecognition as NativeSpeech } from '@capgo/capacitor-speech-recognition';
import { cueProgress, tok as cueTokens, quietMsToEnd } from '../../../utils/cueMatch';
import { spokenText } from '../../../utils/scriptParse';
import { lineResult, savedResult, sceneClock, summarize } from '../../../utils/sceneResults';
import { ttsBody as buildTtsBody } from '../../../utils/lineDelivery';
import { DIRECTIONS_ENABLED, sceneDirections } from './sceneDirections';
import { lineAudio } from '../../../utils/lineAudio';
import { unlockAudio } from '../../../utils/unlockAudio';
import { readerPrefs, saveReaderPrefs } from './readerPrefs';
import { resetAudioToPlayback } from '../../../utils/audioSession';
import { logSession } from '../../../redux/features/jericho/jerichoSlice';
import { completeCraftNode, fetchCraftJourney } from '../../../redux/features/craftJourney/craftJourneySlice';
import { aiIdempotencyHeaders } from '../../../utils/aiIdempotency';
import {
  PARTNER_VOICES,
  DEFAULT_PARTNER_VOICE,
  assignPartnerVoices,
  voiceLabel,
} from './partnerVoices';

// Partner lines rendered ahead of the actor's cue.
//
// For a scene played to the end this adds no requests — it moves the same one
// off the critical path. But a scene ABANDONED mid-way has already fetched the
// lines beyond where the actor stopped, and /ai/tts charges a token per line
// (apps/ai/views.TTSView -> _spend_token), so every unplayed prefetch is a
// token the actor paid for audio they never heard. Replays come from lineAudio
// and are free; a first fetch is not.
//
// Hence ONE line of lookahead, not two: the next line is the only one that
// removes the pause, and a deeper queue just doubles what an abandoned scene
// costs someone on a 10-token plan.
const TTS_LOOKAHEAD = 1;
// Whole MP3s live in this cache; a long scene would otherwise hold every line of
// audio for the session.
const TTS_CACHE_MAX = 8;

// Skip our own mic explainer when the device has already said yes.
async function micAlreadyAllowed() {
  try {
    if (isNativeIOS()) return (await NativeSpeech.checkPermissions())?.speechRecognition === 'granted';
    return (await navigator.permissions.query({ name: 'microphone' })).state === 'granted';
  } catch {
    return false;
  }
}

/**
 * Voice picker modal shown before starting a live scene. One row per character
 * the actor is playing opposite, pre-cast from the roster — a three-hander
 * should not sound like one person doing all the parts, and the actor can
 * recast any of them before the scene starts.
 */
function VoicePicker({ partnerCharacters, primaryVoice = DEFAULT_PARTNER_VOICE, onSelect, onCancel, settings, onSettings }) {
  const roles = partnerCharacters.length > 0 ? partnerCharacters : ['Scene Partner'];
  // Default casting is derived, not frozen in state, so a script that finishes
  // parsing after this mounts still shows every character pre-cast. Only the
  // actor's explicit recasts live in state.
  const [picked, setPicked] = useState({});
  const casting = assignPartnerVoices(roles, primaryVoice, picked);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="bg-white rounded-2xl border border-[rgba(10,10,10,0.08)] p-6 sm:p-8 max-w-md w-full mx-4 shadow-2xl max-h-[85vh] overflow-y-auto">
        <h3 className="text-[#0A0A0A] text-xl font-bold mb-2">Who plays opposite you?</h3>
        <p className="text-[rgba(10,10,10,0.4)] text-sm mb-6">
          {roles.length > 1
            ? 'Each character gets their own voice. Tap to recast.'
            : 'Choose a voice for the AI scene partner'}
        </p>

        <ReaderSettings value={settings} onChange={onSettings}/>
        <div className="space-y-5" hidden={settings.engine === 'basic'}>
          {roles.map((name) => (
            <div key={name}>
              <div className="text-[#7A5A18] text-xs font-bold uppercase tracking-widest mb-2">{name}</div>
              <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
                {PARTNER_VOICES.map((v) => {
                  const isSelected = casting[name] === v.id;
                  return (
                    <button
                      key={v.id}
                      onClick={() => setPicked((prev) => ({ ...prev, [name]: v.id }))}
                      className={`flex-shrink-0 flex items-center gap-2 px-3 py-2 rounded-xl border-2 transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#D4A85F] bg-[#D4A85F]/10'
                          : 'border-[var(--dst-line)] hover:border-[var(--dst-line)] bg-white'
                      }`}
                    >
                      <span className="text-lg">{v.emoji}</span>
                      <span className={`text-sm font-medium whitespace-nowrap ${isSelected ? 'text-[#0A0A0A]' : 'text-[rgba(10,10,10,0.62)]'}`}>
                        {v.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="flex gap-3 mt-8">
          <button
            onClick={onCancel}
            className="flex-1 px-5 py-3 rounded-xl border border-[rgba(10,10,10,0.08)] text-[rgba(10,10,10,0.4)] hover:text-[#0A0A0A] hover:border-[rgba(10,10,10,0.14)] transition-colors cursor-pointer font-medium"
          >
            Cancel
          </button>
          <button
            onClick={() => onSelect(casting[roles[0]] || DEFAULT_PARTNER_VOICE, casting)}
            className="flex-1 px-5 py-3 rounded-xl bg-[#D4A85F] hover:bg-[#C09850] text-[#0A0A0A] font-semibold transition-colors cursor-pointer"
          >
            Start Scene
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Pulsing mic/status indicator in the center of the scene.
 */
function StatusIndicator({ status, compact = false }) {
  const colors = {
    listening: '#FF8280',
    thinking: '#FF8280',
    playing: '#ffffff',
    idle: '#4b5563',
    error: '#ef4444',
  };
  const color = colors[status] || colors.idle;
  const isActive = status === 'listening' || status === 'thinking';

  return (
    <div className="flex items-center justify-center py-8">
      <div className="relative">
        {/* Outer pulse ring */}
        {isActive && (
          <div
            className="absolute inset-0 rounded-full animate-ping opacity-20"
            style={{ backgroundColor: color }}
          />
        )}
        {/* Second ring */}
        {status === 'listening' && (
          <div
            className="absolute -inset-3 rounded-full animate-pulse opacity-10"
            style={{ backgroundColor: color }}
          />
        )}
        {/* Main circle */}
        <div
          className={`relative ${compact ? 'w-12 h-12' : 'w-20 h-20'} rounded-full flex items-center justify-center transition-colors duration-300 shadow-lg`}
          style={{ backgroundColor: `${color}20`, border: `3px solid ${color}` }}
        >
          {status === 'listening' && (
            <svg className={`${compact ? 'w-5 h-5' : 'w-8 h-8'}`} fill={color} viewBox="0 0 24 24">
              <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm-1-9c0-.55.45-1 1-1s1 .45 1 1v6c0 .55-.45 1-1 1s-1-.45-1-1V5z" />
              <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
            </svg>
          )}
          {status === 'thinking' && (
            <div className="flex gap-1">
              <div className="w-2 h-2 rounded-full bg-[#D4A85F] animate-bounce" style={{ animationDelay: '0ms' }} />
              <div className="w-2 h-2 rounded-full bg-[#D4A85F] animate-bounce" style={{ animationDelay: '150ms' }} />
              <div className="w-2 h-2 rounded-full bg-[#D4A85F] animate-bounce" style={{ animationDelay: '300ms' }} />
            </div>
          )}
          {status === 'playing' && (
            <svg className={`${compact ? 'w-5 h-5' : 'w-8 h-8'}`} fill="white" viewBox="0 0 24 24">
              <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
            </svg>
          )}
          {status === 'idle' && (
            <svg className={`${compact ? 'w-5 h-5' : 'w-8 h-8'}`} fill="#4b5563" viewBox="0 0 24 24">
              <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
              <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
            </svg>
          )}
          {status === 'error' && (
            <svg className={`${compact ? 'w-5 h-5' : 'w-8 h-8'}`} fill="#ef4444" viewBox="0 0 24 24">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" />
            </svg>
          )}
        </div>
      </div>
    </div>
  );
}

const STATUS_MESSAGES = {
  idle: 'Ready to start',
  listening: 'Your turn. Say your line',
  thinking: 'is responding...',
  playing: 'Playing response...',
  error: 'Something went wrong',
};

export default function LiveSceneMode({ lines, userRole, characters, initialVoice, initialEngine = 'premium', initialVoiceURI = '', onReader, craftSkill, autoStart = false, audioContextRef: sharedAudioRef, onTape, onExit }) {
  // Live Study Mode owns its own Pause / End Scene controls in the top
  // banner — the persistent MobileApp top bar + bottom tab pill just
  // crowd the script and the mic. Slide them both away.
  useHideMobileHeader(true);
  const dispatch = useDispatch();
  const sceneStartTimeRef = useRef(null);
  const [status, setStatus] = useState('idle'); // idle | listening | thinking | playing | error
  const [showVoicePicker, setShowVoicePicker] = useState(!initialVoice);
  const [showModePicker, setShowModePicker] = useState(false);
  const [readerMode, setReaderMode] = useState(null); // 'pretimed' | 'voice'
  const [pendingVoice, setPendingVoice] = useState(null);
  const [prePauseSeconds, setPrePauseSeconds] = useState(() => readerPrefs().pauseSeconds); // pause after AI line before next
  // `voice` is the LEAD partner's voice. Everyone else in the scene is cast from
  // the rest of the roster — see partnerVoices.assignPartnerVoices.
  const [voice, setVoice] = useState(initialVoice || DEFAULT_PARTNER_VOICE);
  const [voiceOverrides, setVoiceOverrides] = useState({});
  const [liveTranscript, setLiveTranscript] = useState('');
  const [conversationHistory, setConversationHistory] = useState([]);
  const conversationHistoryRef = useRef([]);
  const [currentLineIdx, setCurrentLineIdx] = useState(0);
  const currentLineIdxRef = useRef(0);
  const setCurrentLine = useCallback((idx) => {
    currentLineIdxRef.current = idx;
    setCurrentLineIdx(idx);
  }, []);
  const [errorMsg, setErrorMsg] = useState('');
  const [readerSettings, setReaderSettings] = useState({ hideActor: false, showDirections: true, speakDirections: false, engine: initialEngine, voiceURI: initialVoiceURI });
  const readerSettingsRef = useRef(readerSettings);
  const updateReaderSettings = value => {
    readerSettingsRef.current = value;
    setReaderSettings(value);
    onReader?.({ engine: value.engine, voiceURI: value.voiceURI });
    // Do not keep paid prefetches alive after selecting a device voice.
    ttsCacheRef.current.forEach(entry => entry.controller.abort());
    ttsCacheRef.current.clear();
  };
  const readerText = useCallback(text => readerSettingsRef.current.speakDirections ? text : spokenText(text), []);
  const [aiCurrentLine, setAiCurrentLine] = useState('');
  // The word of that line the reader is on, or -1 when it isn't speaking.
  const [spokenWord, setSpokenWord] = useState(-1);
  // Which partner is speaking right now — with a voice per character the
  // on-screen name has to follow the audio instead of always naming the lead.
  const [aiCurrentCharacter, setAiCurrentCharacter] = useState('');

  const recognitionRef = useRef(null);
  const silenceTimerRef = useRef(null);
  // Web cue-match confirm timer (the native path has its own, nativeConfirmRef).
  const cueConfirmRef = useRef(null);
  const audioRef = useRef(null);
  const ownAudioRef = useRef(null);
  const audioContextRef = sharedAudioRef || ownAudioRef;
  const hasInterimRef = useRef(false);
  const isActiveRef = useRef(false);
  const isProcessingRef = useRef(false);
  const scriptPanelRef = useRef(null);
  // Live mirror of `status` for the SpeechRecognition onerror/onend handlers,
  // which are registered once and otherwise close over a stale `status` —
  // making them drop or wrongly auto-restart listening (#11).
  const statusRef = useRef('idle');
  useEffect(() => { statusRef.current = status; }, [status]);
  // ── Native "listen" mode (iOS default) — SFSpeechRecognizer via the Capgo
  // plugin + known-line endpointing (cueMatch). Refs avoid stale closures in
  // the per-partial handler + the silence-deadlock ticker.
  const readerModeRef = useRef(null);
  const liveTranscriptRef = useRef('');
  const nativeListenersRef = useRef([]);
  const nativeLastSpeechRef = useRef(0);
  const nativeLastChangeRef = useRef(0);
  const nativeConfirmRef = useRef(null);
  const nativeFiredRef = useRef(false);
  const nativeTickRef = useRef(null);
  // Forward refs (these functions are defined below; calling sites above use
  // the ref to dodge the TDZ, same pattern as startPreTimedSceneRef).
  const beginListeningRef = useRef(null);
  const startListenSceneRef = useRef(null);
  const switchToPretimedRef = useRef(null);
  useEffect(() => { readerModeRef.current = readerMode; }, [readerMode]);
  // Stores the resolver for the actor-line wait so the manual "Next"
  // button can short-circuit the auto-advance setTimeout in pre-timed
  // mode. iOS WKWebView doesn't support real speech recognition, so
  // we rely on the actor tapping when they're done.
  const actorAdvanceRef = useRef(null);
  const [sceneStarted, setSceneStarted] = useState(false);
  const [sceneComplete, setSceneComplete] = useState(false);
  // How each actor line went, keyed by its place in the script.
  const [results, setResults] = useState({});
  const resultsRef = useRef({});
  const [clockwork] = useState(() => sceneClock());
  const [runInfo, setRunInfo] = useState({ run: 1, seconds: 0, practiced: false });
  // Lines still to practice, or null while the whole scene is running.
  const drillRef = useRef(null);
  const nextDrillLineRef = useRef(null);
  const [showMicPermission, setShowMicPermission] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const isPausedRef = useRef(false);

  // Keep conversationHistory ref in sync
  useEffect(() => {
    conversationHistoryRef.current = conversationHistory;
  }, [conversationHistory]);

  const craftDoneRef = useRef(false);
  // Craft Journey completion — when the scene naturally finishes and the
  // session was launched from a Craft Journey node, mark that node done
  // on the BE and unlock the next one. Fires once per session. Also
  // re-fetches the journey map so any other open mount (Home widget,
  // Craft Journey panel) sees the new state without a navigate cycle.
  useEffect(() => {
    if (sceneComplete && craftSkill && !craftDoneRef.current) {
      craftDoneRef.current = true; // running it again must not complete it twice
      dispatch(completeCraftNode({ node: craftSkill, stars: 2 }))
        .then(() => dispatch(fetchCraftJourney()));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneComplete]);

  // Fire practice_with_ai analytics event when the session opens.
  useEffect(() => {
    import('../../../utils/analytics').then(({ trackEvent, Events }) => {
      trackEvent(Events.PRACTICE_AI, { script_lines: lines?.length || 0, role: userRole || null });
    }).catch(() => { /* swallow */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // iOS WKWebView refuses to play audio unless the AudioContext is created
  // AND resumed inside a synchronous user-gesture handler. Creating on mount
  // (the previous approach) left the context permanently suspended on iOS,
  // so playTTS appeared silent. We now create it lazily via primeAudio()
  // called from the Begin button's onClick — see line ~915.
  useEffect(() => {
    return () => {
      if (audioContextRef.current) {
        try { audioContextRef.current.close(); } catch { /* Optional operation failed; continue with the existing fallback. */ }
        audioContextRef.current = null;
      }
    };
  }, [audioContextRef]);

  // Must be called synchronously inside a user-gesture handler (e.g. Begin tap).
  // Creates the AudioContext if needed and resumes it; on iOS this is the only
  // way to unlock audio playback for the rest of the session.
  const primeAudio = useCallback(() => {
    audioContextRef.current = unlockAudio(audioContextRef.current);
  }, [audioContextRef]);

  // Determine partner character name
  const partnerName = characters.find((c) => c !== userRole) || 'Scene Partner';

  // Can the listening reader actually work? It needs the script to have parsed
  // into a real back-and-forth: 2+ distinct characters, with lines for BOTH the
  // actor's role AND the partner. A flattened/garbled script that collapses to
  // one undifferentiated blob has no cue to listen for — so we run TIMED mode
  // instead of stranding the actor on a dead "Line 1 of 1" reader.
  // A monologue: every line is the actor's. There is no reader to hand over to,
  // so the scene moves on one beat at a time.
  const solo = lines?.length > 1 && lines.every((l) => l.character === userRole);

  const canListen = useMemo(() => {
    if (solo) return true;
    // Derive the distinct-character check from `lines` (the actual playback
    // array) rather than the `characters` prop — after a mis-parse the two can
    // diverge, leaving the selected role with no real beats and stranding the
    // actor in listen mode forever (BUG 17).
    if (!Array.isArray(lines) || lines.length < 2) return false;
    const distinctInLines = new Set(lines.map((l) => l.character).filter(Boolean));
    if (distinctInLines.size < 2) return false;
    const actorBeats = lines.filter((l) => l.character === userRole).length;
    const partnerBeats = lines.filter((l) => l.character !== userRole).length;
    return actorBeats >= 1 && partnerBeats >= 1;
  }, [lines, userRole, solo]);

  // ── Casting ────────────────────────────────────────────────────────────────
  // Every non-user character, in the order they first speak. Derived from
  // `lines` (not the `characters` prop) for the same reason canListen is: after
  // a mis-parse the two diverge.
  const partnerCharacters = useMemo(() => {
    const seen = [];
    (lines || []).forEach((l) => {
      const name = l?.character;
      if (!name || name === userRole || seen.includes(name)) return;
      seen.push(name);
    });
    return seen;
  }, [lines, userRole]);

  // The start handlers set the voice and kick playback in the same tick, so
  // reading `voice` state there speaks the PREVIOUS pick. Refs are the live
  // value; the state copies exist for render.
  const primaryVoiceRef = useRef(initialVoice || DEFAULT_PARTNER_VOICE);
  const voiceOverridesRef = useRef({});

  const applyPrimaryVoice = useCallback((v) => {
    if (!v) return;
    primaryVoiceRef.current = v;
    setVoice(v);
  }, []);

  /** Which roster voice reads this character. */
  const voiceFor = useCallback((character) => (
    assignPartnerVoices(partnerCharacters, primaryVoiceRef.current, voiceOverridesRef.current)[character]
    || primaryVoiceRef.current
  ), [partnerCharacters]);

  // ── TTS prefetch cache ─────────────────────────────────────────────────────
  // Keyed on (spoken line, voice): an edited line or a recast character is a
  // different key, so it can never be served stale audio. Entries hold the
  // ArrayBuffer promise plus the AbortController that cancels it.
  const ttsCacheRef = useRef(new Map());
  // With directions on, the same words can be played two ways in one scene, so
  // the line's position is part of the key too.
  const ttsCacheKey = (text, voiceId, idx) => `${voiceId}\u0000${text}\u0000${DIRECTIONS_ENABLED ? idx : ''}`;

  // Ask for the scene's directions on arrival, while the actor is still
  // choosing a voice, so they are ready before the first line is requested.
  useEffect(() => { if (lines?.length && readerSettingsRef.current.engine === 'premium') sceneDirections(lines); }, [lines]);

  /**
   * Fetch — or reuse — the audio for one line. Prefetch and playback both come
   * through here, so a line the actor's own turn already warmed plays with no
   * network round trip.
   */
  const requestTTS = useCallback((text, voiceId, idx) => {
    const cache = ttsCacheRef.current;
    const key = ttsCacheKey(text, voiceId, idx);
    const hit = cache.get(key);
    if (hit) return hit.promise;

    const controller = new AbortController();
    const send = async (ttsBody) => {
      const kept = lineAudio.get(ttsBody);
      if (kept) return kept;
      const { data } = await axios.post(
        endPoints.tts,
        ttsBody,
        // Keyed on the line + voice, so a double request is one charge.
        aiIdempotencyHeaders('tts', ttsBody, {
          responseType: 'arraybuffer',
          timeout: 25000,
          signal: controller.signal,
        }),
      );
      lineAudio.keep(ttsBody, data);
      return data;
    };
    const request = DIRECTIONS_ENABLED
      ? sceneDirections(lines).then((directions) => {
        // Cancelled while waiting: never send, so it is never charged.
        if (controller.signal.aborted) throw new Error('cancelled');
        return send(buildTtsBody(text, voiceId, directions[idx]));
      })
      : send(buildTtsBody(text, voiceId));
    const promise = request.catch((err) => {
      // A failed fetch must never poison the cache: drop it so the play path
      // retries live and surfaces the real error.
      if (cache.get(key)?.promise === promise) cache.delete(key);
      throw err;
    });

    // A prefetch has no awaiter yet — swallow here so a rejected warm-up doesn't
    // land as an unhandled rejection. The real caller still sees the throw.
    promise.catch(() => { /* handled by the awaiting caller */ });

    const entry = { controller, promise, done: false };
    const settle = () => { entry.done = true; };
    promise.then(settle, settle);
    cache.set(key, entry);

    // Trim settled entries only — evicting an in-flight prefetch would abort
    // audio we're about to need.
    if (cache.size > TTS_CACHE_MAX) {
      for (const [k, e] of cache) {
        if (cache.size <= TTS_CACHE_MAX) break;
        if (k !== key && e.done) cache.delete(k);
      }
    }
    return promise;
  }, [lines]);

  /**
   * Warm the next few partner lines so the reader speaks the instant the cue
   * lands instead of after a cold round trip.
   */
  const prefetchPartnerLines = useCallback((fromIdx, count = TTS_LOOKAHEAD) => {
    if (readerSettingsRef.current.engine !== 'premium') return;
    let warmed = 0;
    for (let i = Math.max(0, fromIdx); i < lines.length && warmed < count; i += 1) {
      const line = lines[i];
      if (!line || line.character === userRole) continue;
      // Improv beats have no scripted words yet — nothing to render ahead.
      const text = readerText(line.dialogue || '').trim();
      if (!text) continue;
      warmed += 1;
      requestTTS(text, voiceFor(line.character), i);
    }
  }, [lines, userRole, requestTTS, voiceFor, readerText]);

  // Drop anything the scene can no longer use — a recast character or an edited
  // line leaves audio behind that will never be served (the key carries both),
  // so cancel it and free the buffer.
  useEffect(() => {
    const live = new Set();
    (lines || []).forEach((l, i) => {
      if (!l || l.character === userRole) return;
      const text = readerText(l.dialogue || '').trim();
      if (text) live.add(ttsCacheKey(text, voiceFor(l.character), i));
    });
    ttsCacheRef.current.forEach((entry, key) => {
      if (live.has(key)) return;
      try { entry.controller.abort(); } catch { /* already settled */ }
      ttsCacheRef.current.delete(key);
    });
  }, [lines, userRole, voice, voiceOverrides, voiceFor, readerText, readerSettings.speakDirections]);

  // Check browser support
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  /**
   * Scroll the script panel to the current line.
   */
  const scrollToLine = useCallback((idx) => {
    const panel = scriptPanelRef.current;
    if (!panel) return;
    const lineEl = panel.querySelector(`[data-line-idx="${idx}"]`);
    if (lineEl) {
      lineEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, []);

  /**
   * Play TTS audio for the AI response.
   */
  const playPremiumTTS = useCallback(async (text, selectedVoice, idx, onWord) => {
    // Each line starts with a clean slate — a failure banner from a previous
    // line disappears as soon as a new line attempts playback.
    setErrorMsg('');
    // Lazy fallback: if no gesture has fired yet (shouldn't happen on iOS
    // since Begin / VoicePicker / Allow all prime), still try to create.
    if (!audioContextRef.current) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        try { audioContextRef.current = new AC(); } catch { /* swallow */ }
      }
    }
    const ctx = audioContextRef.current;
    // The scene this playback belongs to. Every await below can outlive it
    // (a TTS response, a resume(), a decode), and without this check a late
    // decode starts audio over a screen the actor already left.
    const myGen = playGenRef.current;
    const stale = () => playGenRef.current !== myGen;

    // Resume if suspended. NOTE: outside a user gesture this can silently
    // fail and leave the context suspended (iOS suspends it after any
    // audio-session interruption) — we branch on the REAL state below
    // instead of assuming resume worked. A missing/suspended context no
    // longer bails: the HTMLAudio path plays regardless.
    if (ctx && ctx.state === 'suspended') {
      try { await ctx.resume(); } catch { /* swallow */ }
    }
    if (stale()) return;

    let arrayBuf;
    try {
      // Served from the prefetch cache when the actor's own turn already warmed
      // this line — that's the whole point: no dead air on the beat.
      arrayBuf = await requestTTS(text, selectedVoice, idx);
    } catch (err) {
      // Try to decode error response body as JSON for a better message
      let errMsg = err.message;
      try {
        if (err?.response?.data) {
          const decoded = JSON.parse(new TextDecoder().decode(err.response.data));
          errMsg = decoded?.message || errMsg;
        }
      } catch { /* Optional operation failed; continue with the existing fallback. */ }
      throw new Error(`Voice error: ${errMsg}`);
    }

    if (stale()) return;

    if (!arrayBuf || arrayBuf.byteLength === 0) {
      throw new Error('The reader returned no audio.');
    }

    // HTMLAudio path — NOT gated by AudioContext state. Serves two cases:
    // (1) the context is missing or stuck suspended (iOS suspends WebAudio
    //     after an audio-session interruption and resume() outside a gesture
    //     silently fails — previously source.start() then played NOTHING with
    //     no error while the scene marched on: the June-29 silent-reader
    //     1-star, session #114);
    // (2) decodeAudioData rejects (the original fallback).
    // audio.play() rejections propagate to the caller so silence can be
    // surfaced instead of swallowed.
    const playViaHtmlAudio = async () => {
      if (stale()) return;
      const blob = new Blob([arrayBuf], { type: 'audio/mpeg' });
      const blobUrl = URL.createObjectURL(blob);
      const audio = new Audio(blobUrl);
      audioRef.current = audio;
      await new Promise((resolve, reject) => {
        let done = false;
        let watchdog;
        let stopFollowing = () => {};
        // A suspended context can still decode, which is all the word times
        // need. Never waited for: the voice plays with or without them.
        ctx?.decodeAudioData(arrayBuf.slice(0)).then((heard) => {
          if (done) return;
          stopFollowing = followWords(wordStarts(text, heard.getChannelData(0), heard.sampleRate), () => audio.currentTime, onWord);
        }).catch(() => { /* no highlight for this line */ });
        const cleanup = (error) => {
          if (done) return;
          done = true;
          clearTimeout(watchdog);
          stopFollowing();
          audio.onended = null;
          audio.onerror = null;
          audio.pause();
          try { URL.revokeObjectURL(blobUrl); } catch { /* noop */ }
          if (audioRef.current === audio) audioRef.current = null;
          error ? reject(error) : resolve();
        };
        audio.stop = () => cleanup();
        audio.onended = () => cleanup();
        // Without these the scene hangs forever if the blob fails to play
        // or never fires 'ended'. Watchdog = clip duration + 2s slack,
        // falling back to 60s before metadata loads.
        audio.onerror = () => cleanup(new Error('The reader audio could not play.'));
        watchdog = setTimeout(() => cleanup(new Error('The reader audio timed out.')), ((audio.duration || 58) + 2) * 1000);
        audio.play().catch(cleanup);
      });
    };

    const webAudioReady = ctx && ctx.state === 'running';
    if (!webAudioReady) {
      await playViaHtmlAudio();
      return;
    }

    let audioBuffer;
    try {
      // .slice(0) prevents "detached ArrayBuffer" crash in Chrome
      audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));
    } catch {
      await playViaHtmlAudio();
      return;
    }

    // Decoding is the longest await in the chain and the one Codex caught:
    // cleanup saw no source to stop because the source did not exist yet.
    if (stale()) return;

    return new Promise((resolve, reject) => {
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      let starts = null;
      try {
        starts = wordStarts(text, audioBuffer.getChannelData(0), audioBuffer.sampleRate);
      } catch { /* the line still plays, without the highlight */ }
      let stopFollowing = () => {};
      // Boost the reader's voice — TTS output + the post-recording speaker route
      // can be quiet. >1 gain amplifies above the raw buffer level.
      const gain = ctx.createGain();
      gain.gain.value = 3.5;
      source.connect(gain);
      gain.connect(ctx.destination);
      audioRef.current = source;
      // Watchdog: if iOS still has the context suspended (so source.start
      // silently fails to fire onended), we'd hang runPreTimed forever.
      // Cap the wait at the buffer's known duration + 1.5s slack.
      const watchdogMs = Math.ceil((audioBuffer.duration + 1.5) * 1000);
      let done = false;
      let watchdog;
      const finish = (error) => {
        if (done) return;
        done = true;
        clearTimeout(watchdog);
        stopFollowing();
        source.onended = null;
        if (audioRef.current === source) audioRef.current = null;
        source.disconnect();
        gain.disconnect();
        error ? reject(error) : resolve();
      };
      source.onended = () => finish();
      watchdog = setTimeout(() => {
        finish(new Error('The reader audio timed out.'));
        try { source.stop(); } catch { /* already ended */ }
      }, watchdogMs);
      try {
        source.start(0);
        const begun = ctx.currentTime + (ctx.outputLatency || 0);
        stopFollowing = followWords(starts, () => ctx.currentTime - begun, onWord);
      } catch (error) { finish(error); }
    });
  }, [requestTTS, audioContextRef]);

  const playTTS = useCallback(async (text, selectedVoice, idx) => {
    const generation = playGenRef.current;
    setErrorMsg('');
    setSpokenWord(-1);
    if (!text?.trim()) return;
    // A stopped line can settle after the next one has begun.
    const onWord = (word) => { if (generation === playGenRef.current) setSpokenWord(word); };
    try {
      if (readerSettingsRef.current.engine === 'basic') {
        const playback = speakBasic(text, readerSettingsRef.current.voiceURI, undefined, (char) => onWord(wordAtChar(text, char)));
        audioRef.current = playback;
        await playback.promise;
        if (audioRef.current === playback) audioRef.current = null;
      } else {
        await playPremiumTTS(text, selectedVoice, idx, onWord);
      }
      onWord(-1);
    } catch (error) {
      if (generation !== playGenRef.current || !isActiveRef.current) return;
      isActiveRef.current = false;
      isPausedRef.current = true;
      setIsPaused(true);
      setStatus('error');
      setErrorMsg(`${error.message} Your place is saved. Choose a voice below, then Resume to retry this line.`);
    }
  }, [playPremiumTTS]);

  const finishScene = useCallback(() => {
    clockwork.stop();
    const practiced = drillRef.current !== null;
    drillRef.current = null;
    // Practicing a few lines keeps the time of the run they came from.
    setRunInfo((info) => ({ ...info, practiced, seconds: practiced ? info.seconds : clockwork.seconds() }));
    setStatus('idle');
    setSceneComplete(true);
  }, [clockwork]);

  /**
   * Play ALL consecutive AI lines from startIdx, one line at a time.
   * Each line: fetch GPT response for that exact script line → display → TTS → next line.
   */
  const playAiLinesFrom = useCallback(async (startIdx, historySnapshot) => {
    const generation = playGenRef.current;
    const stopped = () => !isActiveRef.current || generation !== playGenRef.current;
    let idx = startIdx;

    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch { /* Optional operation failed; continue with the existing fallback. */ }
    }
    // Route audio to the loud playback speaker before the reader speaks — the
    // native recognizer otherwise leaves the session on a quiet record route.
    await resetAudioToPlayback();

    while (idx < lines.length && lines[idx].character !== userRole) {
      if (stopped()) return;

      const scriptLine = lines[idx];
      setCurrentLine(idx);
      scrollToLine(idx);
      setStatus('thinking');
      // Render the line AFTER this one while this one is still speaking.
      prefetchPartnerLines(idx + 1);

      let aiText = scriptLine.dialogue || '';
      // Scripted read: the partner's line is already known, so speak it directly.
      // The scene-partner endpoint only echoes next_script_line back verbatim
      // while charging a live_scene token + a Claude call — skip that redundant
      // cost. Only the improv path (no scripted line) needs a generated line.
      if (!scriptLine.dialogue) {
        try {
          const partnerBody = {
            line: historySnapshot[historySnapshot.length - 1]?.text || '',
            actor_line: historySnapshot[historySnapshot.length - 1]?.text || '',
            script_context: lines.map((l) => `${l.character}: ${l.dialogue}`).join('\n'),
            character: scriptLine.character,
            previous_lines: historySnapshot.slice(-6),
          };
          const { data } = await axios.post(
            endPoints.scenePartner, partnerBody,
            aiIdempotencyHeaders('live_scene', partnerBody),
          );
          aiText = data?.data?.response || data?.response || '';
        } catch {
          aiText = '';
        }
      }

      if (stopped()) return;
      setAiCurrentLine(aiText);
      setAiCurrentCharacter(scriptLine.character || '');
      setStatus('playing');

      // Same rule as the pre-timed path: speak the words, not the direction.
      await playTTS(readerText(aiText), voiceFor(scriptLine.character), idx);

      if (stopped()) return;
      setConversationHistory((prev) => {
        const updated = [...prev, { role: 'ai', text: aiText }];
        conversationHistoryRef.current = updated;
        return updated;
      });
      idx++;
    }

    setAiCurrentLine('');
    setAiCurrentCharacter('');

    if (idx >= lines.length) {
      finishScene();
      return;
    }

    setCurrentLine(idx);
    scrollToLine(idx);
    setStatus('listening');
    beginListeningRef.current?.();
  }, [lines, userRole, voiceFor, prefetchPartnerLines, playTTS, scrollToLine, setCurrentLine, readerText, finishScene]);

  /**
   * Called when actor finishes speaking. Records their line, then plays AI lines one by one.
   * `heard` is what the recognizer returned; null when they tapped on instead.
   */
  const handleActorLineComplete = useCallback(
    async (said, heard = null) => {
      if (!said.trim()) return;
      if (isProcessingRef.current) return; // prevent double-fire
      isProcessingRef.current = true;

      // Use refs for both to avoid stale closures
      const newHistory = [...conversationHistoryRef.current, { role: 'actor', text: said.trim() }];
      setConversationHistory(newHistory);
      conversationHistoryRef.current = newHistory;
      setLiveTranscript('');

      const at = currentLineIdxRef.current;
      const result = lineResult(spokenText(lines[at]?.dialogue || ''), heard, (resultsRef.current[at]?.tries || 0) + 1);
      if (result) {
        resultsRef.current = { ...resultsRef.current, [at]: result };
        setResults(resultsRef.current);
      }
      if (drillRef.current) {
        isProcessingRef.current = false;
        nextDrillLineRef.current?.();
        return;
      }

      // Use ref for current index — always up to date
      // Listen mode advances ONE line at a time (consecutive same-character
      // lines are separate beats). Voice mode keeps skip-to-next-AI.
      let nextIdx;
      if (solo || readerModeRef.current === 'listen') {
        nextIdx = currentLineIdxRef.current + 1;
      } else {
        nextIdx = currentLineIdxRef.current;
        while (nextIdx < lines.length && lines[nextIdx].character === userRole) {
          nextIdx++;
        }
      }

      if (nextIdx >= lines.length) {
        finishScene();
        isProcessingRef.current = false;
        return;
      }

      // The next line is ALSO the actor's (listen mode) → advance the
      // teleprompter and listen for it; don't hand off to the reader yet.
      if ((solo || readerModeRef.current === 'listen') && lines[nextIdx].character === userRole) {
        setCurrentLine(nextIdx);
        scrollToLine(nextIdx);
        setStatus('listening');
        isProcessingRef.current = false;
        beginListeningRef.current?.();
        return;
      }

      // Play all consecutive AI lines from this point, one at a time
      try {
        await playAiLinesFrom(nextIdx, newHistory);
      } finally {
        isProcessingRef.current = false;
      }
    },
    [lines, userRole, solo, playAiLinesFrom, scrollToLine, setCurrentLine, finishScene]
  );

  // The actor's expected turn = the CURRENT line only — progress one beat at a
  // time, matching the teleprompter and pre-timed mode. (Consecutive
  // same-character lines are separate beats, NOT one turn — treating them as
  // one made the reader wait for a line the teleprompter never showed.)
  //
  // Parentheticals are stripped: they are direction to be read, not words to be
  // said. Left in, the matcher waits for the actor to speak "cutting her off"
  // and the beat never completes. A line that is ONLY a parenthetical reduces
  // to '' here, which the callers already treat as a no-wait beat.
  const expectedActorTurn = useCallback(() => (
    spokenText(lines[currentLineIdxRef.current]?.dialogue || '')
  ), [lines]);

  /**
   * Initialize and start SpeechRecognition (web + Android).
   */
  const startRecognition = useCallback(() => {
    if (!SpeechRecognition) return;

    // Clean up existing
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch { /* Optional operation failed; continue with the existing fallback. */ }
    }
    if (cueConfirmRef.current) { clearTimeout(cueConfirmRef.current); cueConfirmRef.current = null; }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';
    recognitionRef.current = recognition;

    // Content endpointing, same as the native path: the actor's line is KNOWN,
    // so reaching its ending phrase is the cue — not silence, which steps on
    // every dramatic pause. quietMsToEnd is the fallback for a line the
    // recognizer mangles badly enough to never hit the anchor.
    const expected = expectedActorTurn();
    const hasCue = cueTokens(expected).length > 0;
    let finalSoFar = '';
    let fired = false;

    const fire = (text) => {
      if (fired) return;
      fired = true;
      if (cueConfirmRef.current) { clearTimeout(cueConfirmRef.current); cueConfirmRef.current = null; }
      if (silenceTimerRef.current) { clearTimeout(silenceTimerRef.current); silenceTimerRef.current = null; }
      try { recognition.stop(); } catch { /* already stopped */ }
      if (isActiveRef.current) handleActorLineComplete(text || expected, text);
    };

    recognition.onresult = (event) => {
      if (fired) return;
      let interim = '';
      let final = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          final += transcript;
        } else {
          interim += transcript;
        }
      }
      if (final) finalSoFar += final;

      const displayText = final || interim;
      if (displayText) {
        hasInterimRef.current = true;
        setLiveTranscript(displayText);
      }

      // Reset silence timer
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);

      // Primary trigger: they reached the line's last meaningful word. Match
      // against the WHOLE utterance, not just this event's slice. A clean
      // full-line match hands off a touch faster.
      const heard = `${finalSoFar} ${interim}`.trim();
      if (hasCue && heard && !cueConfirmRef.current) {
        const p = cueProgress(expected, heard);
        if (p.anchorReached) {
          cueConfirmRef.current = setTimeout(() => fire(heard), p.complete ? 350 : 600);
          return;
        }
      }

      if (final) {
        // Got a final result — trigger after silence
        silenceTimerRef.current = setTimeout(() => {
          if (isActiveRef.current) {
            fire(finalSoFar || final);
          }
        }, quietMsToEnd(expected, heard) * (solo ? 2 : 1)); // a pause belongs to a monologue
      } else if (hasInterimRef.current) {
        // Still getting interim results — set longer timeout
        silenceTimerRef.current = setTimeout(() => {
          if (isActiveRef.current && displayText) {
            fire(heard || displayText);
          }
        }, quietMsToEnd(expected, heard) * (solo ? 2 : 1)); // a pause belongs to a monologue
      }
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed') {
        setStatus('error');
        setErrorMsg('Microphone access required. Please allow mic in browser settings.');
        isActiveRef.current = false;
      } else if (event.error !== 'aborted' && !fired) {
        // Auto-restart on non-fatal errors
        setTimeout(() => {
          if (isActiveRef.current && statusRef.current === 'listening') {
            startRecognition();
          }
        }, 500);
      }
    };

    recognition.onend = () => {
      // Auto-restart if we're still supposed to be listening. Use statusRef
      // (not the closed-over `status`) so it doesn't see a stale value — same
      // as onerror above (#11). A beat that already fired stays stopped.
      if (!fired && isActiveRef.current && statusRef.current === 'listening') {
        setTimeout(() => {
          if (!fired && isActiveRef.current) {
            try { recognition.start(); } catch { /* Optional operation failed; continue with the existing fallback. */ }
          }
        }, 100);
      }
    };

    try {
      recognition.start();
    } catch {
      // recognition start failed
    }
  }, [SpeechRecognition, handleActorLineComplete, expectedActorTurn, solo]);

  // ── Native "listen" mode (iOS default): SFSpeechRecognizer via the Capgo
  // plugin + known-line endpointing. Both engines share expectedActorTurn and
  // cueMatch — see the content-trigger block in startRecognition above.

  // audioRef holds EITHER an AudioBufferSourceNode (WebAudio path) or an
  // Audio element (HTMLAudio fallback). Calling .stop() on the element
  // throws TypeError, and every cleanup site swallowed it — so the fallback
  // voice kept playing after End Scene and after unmount. Stop by type, and
  // revoke the blob URL the element was holding.
  const stopCurrentAudio = useCallback(() => {
    const current = audioRef.current;
    audioRef.current = null;
    if (!current) return;
    if (typeof current.stop === 'function') {
      try { current.stop(); } catch { /* already stopped */ }
      return;
    }
    try {
      current.pause();
      const src = current.src;
      current.removeAttribute('src');
      current.load();
      if (src && src.startsWith('blob:')) URL.revokeObjectURL(src);
    } catch { /* element already torn down */ }
  }, []);

  // Bumped whenever the scene stops. Anything that resumes after an await
  // compares against it and refuses to start audio for a scene that is over.
  const playGenRef = useRef(0);

  const stopNativeListen = useCallback(async () => {
    if (nativeConfirmRef.current) { clearTimeout(nativeConfirmRef.current); nativeConfirmRef.current = null; }
    if (nativeTickRef.current) { clearInterval(nativeTickRef.current); nativeTickRef.current = null; }
    try { await NativeSpeech.stop(); } catch { /* not running */ }
    try { await NativeSpeech.removeAllListeners(); } catch { /* none */ }
    nativeListenersRef.current = [];
  }, []);

  const startNativeListen = useCallback(async () => {
    const expected = expectedActorTurn();
    // Empty / stage-direction "line" (whitespace, a parenthetical, etc.) has no
    // words to listen for — there's no fire path, so the scene would hang on
    // "listening" forever. Treat it as a no-wait beat and advance immediately.
    if (cueTokens(expected).length === 0) {
      await stopNativeListen();
      // handleActorLineComplete drops whitespace-only text, so pass a tiny
      // placeholder beat to get past its trim guard and advance the scene.
      if (isActiveRef.current) handleActorLineComplete(expected.trim() || '(beat)');
      return;
    }
    nativeFiredRef.current = false;
    nativeLastSpeechRef.current = Date.now();
    nativeLastChangeRef.current = Date.now();
    liveTranscriptRef.current = '';
    setLiveTranscript('');
    await stopNativeListen();

    const fire = async (text) => {
      if (nativeFiredRef.current) return;
      nativeFiredRef.current = true;
      // FULLY stop recognition first — iOS holds the AVAudioSession in record
      // mode while listening, which leaves the reader's TTS silent (the scene
      // "advances" but you hear nothing). Await the stop, give the session a
      // beat to hand back to playback, then re-arm the AudioContext.
      await stopNativeListen();
      // The real fix: the recognizer left the AVAudioSession in `.measurement`
      // mode + `.duckOthers` (silences TTS). Restore the playback session
      // natively before the reader speaks.
      await resetAudioToPlayback();
      await new Promise((r) => setTimeout(r, 120));
      try {
        const ctx = audioContextRef.current;
        if (ctx && ctx.state === 'suspended') await ctx.resume();
        primeAudio(); // silent-buffer kick to re-wake playback after recording
      } catch { /* swallow */ }
      if (isActiveRef.current) handleActorLineComplete(text || expected, text);
    };

    // Content-match is the primary trigger; this ticker catches the very common
    // case where iOS DROPS THE LAST WORD when you stop talking.
    nativeTickRef.current = setInterval(() => {
      if (!isActiveRef.current || isPausedRef.current) return;
      if (nativeConfirmRef.current || nativeFiredRef.current) return;
      // Absolute wall-clock safety: no line can EVER hang on "listening" — if
      // we've gone 8s without any speech at all, advance regardless of content.
      if (Date.now() - nativeLastSpeechRef.current > 8000) { fire(liveTranscriptRef.current); return; }
      const t = liveTranscriptRef.current;
      if (!t) return;
      const stable = Date.now() - nativeLastChangeRef.current; // transcript settled
      const p = cueProgress(expected, t);
      // Deadlock insurance only — the anchor (above) handles normal completion.
      // If recognition was rough and never hit the anchor, but they've said most
      // of the line and the transcript has settled, advance so it never stalls.
      // Floor the threshold so 1–2 word lines ("No.", "Stop.") don't go negative
      // and fire on any settled noise; require a near-full match on short lines.
      if (p.total > 0 && p.covered >= Math.max(1, p.total - 2) && stable > 1600) {
        if (p.total <= 2 && !p.complete) return;
        fire(t);
      }
    }, 200);

    try {
      const avail = await NativeSpeech.available();
      if (!avail?.available) { switchToPretimedRef.current?.(); return; }
      // Don't discard the permission result — on denial the listener never
      // hears anything and the scene hangs. Fall back to pre-timed instead.
      const perm = await NativeSpeech.requestPermissions();
      const speechPerm = perm?.speechRecognition || perm?.permission || perm?.status;
      if (speechPerm && speechPerm !== 'granted') { switchToPretimedRef.current?.(); return; }
      const h = await NativeSpeech.addListener('partialResults', (e) => {
        if (!isActiveRef.current || isPausedRef.current) return;
        const t = (e?.matches && e.matches[0]) || '';
        if (!t) return;
        nativeLastSpeechRef.current = Date.now();
        // Track when the TEXT actually changes (not just when a partial fires) —
        // a settled transcript is the real "they're done" signal.
        if (t !== liveTranscriptRef.current) {
          liveTranscriptRef.current = t;
          nativeLastChangeRef.current = Date.now();
          setLiveTranscript(t);
        }
        const p = cueProgress(expected, t);
        // Fire when they reach the line's last MEANINGFUL word (the cue). We do
        // NOT reset this on later partials — trailing laughter or a fumbled
        // final syllable is expected and shouldn't delay the reader. A clean
        // full-line match fires a touch faster.
        if (p.anchorReached && !nativeConfirmRef.current) {
          const wait = p.complete ? 350 : 600;
          nativeConfirmRef.current = setTimeout(() => fire(liveTranscriptRef.current), wait);
        }
      });
      nativeListenersRef.current = [h];
      await NativeSpeech.start({
        language: 'en-US',
        partialResults: true,
        contextualStrings: cueTokens(expected),  // bias toward the scripted words
        maxResults: 3,
      });
    } catch {
      // Native recognition failed → fall back to pre-timed so the scene works.
      switchToPretimedRef.current?.();
    }
  }, [expectedActorTurn, stopNativeListen, handleActorLineComplete, primeAudio, audioContextRef]);

  // Route "now listen for the actor" to the right engine for the current mode.
  const beginListening = useCallback(() => {
    // The actor's turn just began — start rendering the line that answers it,
    // so the reader isn't waiting on a cold round trip when the cue lands.
    prefetchPartnerLines(currentLineIdxRef.current + 1);
    if (readerModeRef.current === 'listen') startNativeListen();
    else startRecognition();
  }, [prefetchPartnerLines, startNativeListen, startRecognition]);
  useEffect(() => { beginListeningRef.current = beginListening; }, [beginListening]);

  // Start the scene in LISTEN mode (the iOS default).
  const startListenScene = useCallback((selectedVoice) => {
    applyPrimaryVoice(selectedVoice);
    setShowVoicePicker(false);
    setShowModePicker(false);
    setReaderMode('listen');
    readerModeRef.current = 'listen';   // sync now so beginListening routes right
    setSceneStarted(true);
    isActiveRef.current = true;
    sceneStartTimeRef.current = Date.now();
    clockwork.start();
    const firstLine = lines[0];
    if (firstLine && firstLine.character !== userRole) {
      playAiLinesFrom(0, []);
    } else {
      setCurrentLine(0);
      scrollToLine(0);
      setStatus('listening');
      beginListeningRef.current?.();
    }
  }, [lines, userRole, applyPrimaryVoice, playAiLinesFrom, scrollToLine, setCurrentLine, clockwork]);
  useEffect(() => { startListenSceneRef.current = startListenScene; }, [startListenScene]);

  // Fallback: if listening misbehaves (noisy room, hard delivery), drop to the
  // reliable pre-timed flow from the current line.
  const switchToPretimed = useCallback(async () => {
    await stopNativeListen();
    // Native listening left the AVAudioSession in record mode (silences TTS).
    // Restore the playback session + re-wake the AudioContext BEFORE the
    // pre-timed reader speaks, mirroring fire() — otherwise the fallback reader
    // plays silent. (See fire() ~666-671.)
    await resetAudioToPlayback();
    try {
      const ctx = audioContextRef.current;
      if (ctx && ctx.state === 'suspended') await ctx.resume();
      primeAudio();
    } catch { /* swallow */ }
    setReaderMode('pretimed');
    readerModeRef.current = 'pretimed';
    drillRef.current = null; // the timed reader plays on to the end
    // primaryVoiceRef, not `voice` — this can fire in the same tick the scene
    // started (native recognition unavailable), when the state is still stale.
    startPreTimedSceneRef.current?.(primaryVoiceRef.current, prePauseSeconds, currentLineIdxRef.current);
  }, [stopNativeListen, prePauseSeconds, primeAudio, audioContextRef]);
  useEffect(() => { switchToPretimedRef.current = switchToPretimed; }, [switchToPretimed]);

  /**
   * Start the live scene session.
   */
  // Called after voice is picked — show mode picker.
  // On iOS Capacitor, webkitSpeechRecognition is defined but doesn't
  // actually transcribe (known WKWebView limitation), so skip the mode
  // picker and auto-start in pre-timed mode. Pre-timed plays the AI's
  // line, then pauses for the actor's beat, then auto-advances — same
  // dramatic flow without the broken speech recognition path.
  const onVoiceSelected = useCallback((selectedVoice, casting = {}) => {
    // Unlock audio INSIDE this user gesture — iOS pre-timed mode never
    // reaches the Begin/Allow buttons, so this is our only chance to
    // create + resume the AudioContext before runPreTimed → playTTS.
    primeAudio();
    setPendingVoice(selectedVoice);
    // Refs first: the start calls below run in this same tick and would
    // otherwise cast the scene with the previous pick.
    voiceOverridesRef.current = casting;
    setVoiceOverrides(casting);
    applyPrimaryVoice(selectedVoice);
    setShowVoicePicker(false);
    // Smart auto-fallback: if the script didn't parse into a real back-and-forth
    // there's no cue to listen against, so skip listen/the mode picker entirely
    // and run timed — the reader is never stranded on a dead single "line".
    if (!canListen) {
      startPreTimedSceneRef.current?.(selectedVoice, prePauseSeconds);
      return;
    }
    // No Web Speech API (Safari / Firefox desktop) — degrade to the pre-timed
    // reader instead of dead-ending, same as the iOS branch below.
    if (!SpeechRecognition && !isNativeIOS()) {
      startPreTimedSceneRef.current?.(selectedVoice, prePauseSeconds);
      return;
    }
    if (isNativeIOS()) {
      // Listen mode is the iOS default: the reader hears the actor finish their
      // line and responds on their cue. If recognition misbehaves it auto-falls
      // back to pre-timed (and the actor can switch manually mid-scene).
      startListenSceneRef.current?.(selectedVoice);
    } else {
      setShowModePicker(true);
    }
  }, [primeAudio, canListen, prePauseSeconds, applyPrimaryVoice, SpeechRecognition]);
  // Forward ref to startPreTimedScene — it's defined later in the file
  // and useCallback deps would hit the TDZ if referenced directly.
  const startPreTimedSceneRef = useRef(null);

  // Start voice-activated mode (original behavior)
  const startScene = useCallback(
    (selectedVoice) => {
      // Defensive fallback: if SpeechRecognition isn't available (iOS
      // WKWebView, older browsers), DON'T enter voice mode — the user
      // would get stranded forever on "Your turn" because there's
      // nothing listening. Fall back to pre-timed mode silently so
      // every code path that lands here still produces a working scene.
      if (!SpeechRecognition || isNativeIOS() || !canListen) {
        startPreTimedSceneRef.current?.(selectedVoice, 3);
        return;
      }

      applyPrimaryVoice(selectedVoice);
      setShowVoicePicker(false);
      setShowModePicker(false);
      setReaderMode('voice');
      readerModeRef.current = 'voice';   // sync now so beginListening routes right
      setSceneStarted(true);
      isActiveRef.current = true;
      sceneStartTimeRef.current ??= Date.now();
      clockwork.start();

      const firstLine = lines[0];
      if (firstLine && firstLine.character !== userRole) {
        playAiLinesFrom(0, []);
      } else {
        setCurrentLine(0);
        scrollToLine(0);
        setStatus('listening');
        beginListeningRef.current?.();
      }
    },
    [SpeechRecognition, lines, userRole, applyPrimaryVoice, playAiLinesFrom, scrollToLine, canListen, setCurrentLine, clockwork]
  );

  // Start pre-timed mode — AI reads, then pauses for actor, then auto-advances
  const startPreTimedScene = useCallback(
    (selectedVoice, pauseSecs, startIdx = 0) => {
      applyPrimaryVoice(selectedVoice);
      setShowVoicePicker(false);
      setShowModePicker(false);
      setReaderMode('pretimed');
      setSceneStarted(true);
      isActiveRef.current = true;
      // Stamp the start time so endScene's duration math actually works.
      // Without this, every iOS session (which forces pre-timed mode) had
      // duration=0 → practice-log skipped, Jericho session_log dur=0, and
      // the Craft Journey End-Scene completion guard never fired.
      sceneStartTimeRef.current ??= Date.now();
      clockwork.start();

      const generation = playGenRef.current;
      const stopped = () => !isActiveRef.current || generation !== playGenRef.current;

      const runPreTimed = async (idx) => {
        if (stopped()) return;
        if (idx >= lines.length) {
          finishScene();
          return;
        }

        const line = lines[idx];
        setCurrentLineIdx(idx);
        currentLineIdxRef.current = idx;
        scrollToLine(idx);
        // Render what comes next while this beat is still running.
        prefetchPartnerLines(idx + 1);

        if (line.character !== userRole) {
          // AI line — play TTS then auto-advance after pause
          setStatus('playing');
          // Display keeps the parenthetical (useful direction for the actor);
          // only what is SPOKEN drops it, so the reader never says "cutting
          // her off" out loud.
          setAiCurrentLine(line.dialogue);
          setAiCurrentCharacter(line.character || '');
          await playTTS(readerText(line.dialogue), voiceFor(line.character), idx);
          if (stopped()) return;
          // Pause for actor to absorb / react
          setStatus('idle');
          setAiCurrentLine('');
          setAiCurrentCharacter('');
          await new Promise((res) => setTimeout(res, pauseSecs * 1000));
          runPreTimed(idx + 1);
        } else {
          // Memory rehearsal leaves space for thought: only Next advances
          // an actor line. Study retains the existing timed pacing.
          setStatus('listening'); // repurpose as "your turn"
          setAiCurrentLine('');
          if (isActiveRef.current) {
            await new Promise((res) => {
              actorAdvanceRef.current = res;
              if (!readerSettingsRef.current.hideActor) setTimeout(() => {
                // Only fire the safety timer if no manual tap landed first.
                if (actorAdvanceRef.current === res) res();
              }, pauseSecs * 2000);
            });
            if (stopped()) return;
            actorAdvanceRef.current = null;
            runPreTimed(idx + 1);
          }
        }
      };

      runPreTimed(startIdx);
    },
    [lines, userRole, applyPrimaryVoice, voiceFor, prefetchPartnerLines, playTTS, scrollToLine, readerText, finishScene, clockwork]
  );

  // Bind the ref so onVoiceSelected (defined above) can call into the
  // latest startPreTimedScene without taking it as a useCallback dep.
  useEffect(() => {
    startPreTimedSceneRef.current = startPreTimedScene;
  }, [startPreTimedScene]);

  /**
   * Pause the live scene — stop recognition and audio, keep state.
   */
  /**
   * Advance past the current actor line manually. Resolves the
   * actor-wait Promise inside runPreTimed so the scene moves on
   * without waiting for the auto-advance timer.
   */
  const advanceLine = useCallback(() => {
    const resolve = actorAdvanceRef.current;
    if (resolve) {
      actorAdvanceRef.current = null;
      resolve();
    }
  }, []);

  // Manual "I'm done" — works in every mode. In listen mode it skips ahead with
  // whatever was heard (escape hatch if recognition whiffs); in pre-timed it
  // resolves the actor-wait Promise.
  const forceAdvanceActor = useCallback(() => {
    if (readerModeRef.current === 'listen') {
      stopNativeListen();
      const text = liveTranscriptRef.current || expectedActorTurn();
      if (isActiveRef.current) handleActorLineComplete(text);
    } else if (readerModeRef.current === 'voice') {
      // Web voice mode has no actor-wait Promise to resolve, so advanceLine()
      // did nothing and an unrecognised cue stranded the actor. Take the path a
      // recognised cue takes (fire() in startRecognition). Handlers are
      // detached first so the abandoned recognizer can't auto-restart or fire a
      // late result into the next beat.
      const recognition = recognitionRef.current;
      if (recognition) {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        try { recognition.stop(); } catch { /* already stopped */ }
      }
      if (cueConfirmRef.current) { clearTimeout(cueConfirmRef.current); cueConfirmRef.current = null; }
      if (silenceTimerRef.current) { clearTimeout(silenceTimerRef.current); silenceTimerRef.current = null; }
      // handleActorLineComplete drops whitespace-only text (a line that is only
      // a parenthetical), so pass a token, as the native path does.
      if (isActiveRef.current) handleActorLineComplete(expectedActorTurn().trim() || '(beat)');
    } else {
      advanceLine();
    }
  }, [stopNativeListen, expectedActorTurn, handleActorLineComplete, advanceLine]);

  // Stop whatever this moment is doing: listening, speaking or waiting.
  // Resolves once the microphone has let go.
  const haltTurn = useCallback(() => {
    isActiveRef.current = false;
    const recognition = recognitionRef.current;
    if (recognition) {
      // Detached first, or its onend restarts it for a line we have left.
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try { recognition.stop(); } catch { /* already stopped */ }
    }
    const micReleased = stopNativeListen();
    if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    if (cueConfirmRef.current) { clearTimeout(cueConfirmRef.current); cueConfirmRef.current = null; }
    playGenRef.current += 1;
    setSpokenWord(-1);
    stopCurrentAudio();
    // Resolve any pending actor-line wait so the pre-timed Promise
    // doesn't dangle forever. runPreTimed's post-await `isActiveRef`
    // check will then bail cleanly.
    const resolve = actorAdvanceRef.current;
    if (resolve) {
      actorAdvanceRef.current = null;
      resolve();
    }
    setStatus('idle');
    return micReleased;
  }, [stopNativeListen, stopCurrentAudio]);

  const pauseScene = useCallback(() => {
    isPausedRef.current = true;
    setIsPaused(true);
    clockwork.stop();
    haltTurn();
    if (audioContextRef.current?.state === 'running') {
      audioContextRef.current.suspend();
    }
  }, [haltTurn, audioContextRef, clockwork]);

  /**
   * Resume from pause — restart recognition and audio context.
   */
  const resumeScene = useCallback(() => {
    isPausedRef.current = false;
    setIsPaused(false);
    isActiveRef.current = true;
    clockwork.start();
    if (audioContextRef.current?.state === 'suspended') {
      audioContextRef.current.resume();
    }

    // Pre-timed (iOS-only path) needs to re-enter runPreTimed from the
    // current line — startRecognition would drop the user into broken
    // voice mode on iOS where webkitSpeechRecognition is non-functional.
    if (readerMode === 'pretimed') {
      startPreTimedSceneRef.current?.(voice, prePauseSeconds, currentLineIdxRef.current);
      return;
    }

    const currentLine = lines[currentLineIdxRef.current];
    if (currentLine && currentLine.character === userRole) {
      setStatus('listening');
      beginListeningRef.current?.();
    } else if (currentLine && currentLine.character !== userRole) {
      playAiLinesFrom(currentLineIdxRef.current, conversationHistoryRef.current);
    }
  }, [lines, userRole, playAiLinesFrom, readerMode, voice, prePauseSeconds, audioContextRef, clockwork]);

  // Play the scene from any line: go back a beat, start here, or run it again.
  const jumpSeqRef = useRef(0);
  const playFrom = useCallback(async (idx) => {
    const seq = (jumpSeqRef.current += 1);
    primeAudio(); // still inside the tap
    const micReleased = haltTurn();
    setErrorMsg('');
    setSceneComplete(false);
    setLiveTranscript('');
    setAiCurrentLine('');
    setAiCurrentCharacter('');
    if (idx === 0) {
      setConversationHistory([]);
      conversationHistoryRef.current = [];
    }
    setCurrentLine(idx);
    scrollToLine(idx);
    await micReleased;
    // A second tap, or leaving the scene, while the mic was letting go.
    if (seq !== jumpSeqRef.current) return;
    isProcessingRef.current = false;
    resumeScene();
  }, [haltTurn, primeAudio, resumeScene, scrollToLine, setCurrentLine]);

  // A new run from the top, or from a line picked once the scene is over.
  const runFrom = (idx) => {
    drillRef.current = null;
    if (idx === 0 || sceneComplete) {
      resultsRef.current = {};
      setResults({});
      clockwork.reset();
      setRunInfo((info) => ({ run: info.run + 1, seconds: 0, practiced: false }));
    }
    playFrom(idx);
  };

  // Practice only some lines: hear the cue, say the line, on to the next one.
  const nextDrillLine = useCallback(() => {
    const idx = drillRef.current?.shift();
    if (idx === undefined) { finishScene(); return; }
    playFrom(idx > 0 && lines[idx - 1].character !== userRole ? idx - 1 : idx);
  }, [finishScene, lines, playFrom, userRole]);
  useEffect(() => { nextDrillLineRef.current = nextDrillLine; }, [nextDrillLine]);
  const practice = (indexes) => { drillRef.current = [...indexes]; nextDrillLine(); };

  // Back to the cue before this line: the actor hears it again, then answers.
  const goBack = useCallback(() => {
    let idx = currentLineIdxRef.current - 1;
    while (!solo && idx > 0 && lines[idx].character === userRole) idx -= 1;
    playFrom(Math.max(0, idx));
  }, [lines, userRole, solo, playFrom]);

  const startHandsFree = () => {
    setShowMicPermission(false);
    setSceneStarted(true);
    // iOS WKWebView has no working webkitSpeechRecognition; it listens natively.
    if (isNativeIOS()) startListenSceneRef.current?.(voice);
    else startScene(voice);
  };

  // Straight into the scene, the way the actor ran the last one. Runs after the
  // effects above have filled the start refs.
  useEffect(() => {
    if (!autoStart) return undefined;
    if (!canListen || (!SpeechRecognition && !isNativeIOS()) || readerPrefs().timed) {
      startPreTimedSceneRef.current?.(voice, prePauseSeconds);
      return undefined;
    }
    let left = false;
    micAlreadyAllowed().then((allowed) => {
      if (left) return;
      if (allowed) startHandsFree();
      else setShowMicPermission(true);
    });
    return () => { left = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * End the scene and clean up.
   */
  const endScene = useCallback((next = onExit) => {
    jumpSeqRef.current += 1;
    isActiveRef.current = false;
    isPausedRef.current = false;
    // Resolve any pending actor-line wait so runPreTimed bails cleanly.
    const resolve = actorAdvanceRef.current;
    if (resolve) {
      actorAdvanceRef.current = null;
      resolve();
    }
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch { /* Optional operation failed; continue with the existing fallback. */ }
    }
    stopNativeListen();
    if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    if (cueConfirmRef.current) { clearTimeout(cueConfirmRef.current); cueConfirmRef.current = null; }
    // Cancel any prefetch still in flight — the scene is over, nobody will
    // hear it, and an orphaned arraybuffer request keeps the socket open.
    ttsCacheRef.current.forEach((entry) => {
      try { entry.controller.abort(); } catch { /* already settled */ }
    });
    ttsCacheRef.current.clear();
    playGenRef.current += 1;
    stopCurrentAudio();
    if (audioContextRef.current) {
      try { audioContextRef.current.close(); } catch { /* Optional operation failed; continue with the existing fallback. */ }
      audioContextRef.current = null;
    }
    // Log session to Jericho (fire and forget)
    const saved = savedResult(lines, userRole, resultsRef.current);
    const duration = sceneStartTimeRef.current ? Math.round((Date.now() - sceneStartTimeRef.current) / 1000) : 0;
    dispatch(logSession({
      session_type: 'live_scene',
      script_text: lines.map((l) => `${l.character}: ${l.dialogue}`).join('\n').slice(0, 2000),
      role_played: userRole,
      ai_feedback: {
        conversation_history: conversationHistoryRef.current?.slice(-20) || [],
        ...(saved && { scene_result: saved }),
      },
      duration_seconds: duration,
    }));
    // Log to the practice-time tracker so the home widget reflects this
    // session. Skip if < 5s to avoid logging accidental Begin → Exit taps.
    if (duration >= 5) {
      axios.post('/v1/growth/practice/log/', { seconds: duration }).catch(() => {});
      sceneStartTimeRef.current = null; // don't double-log on unmount
    }
    // Craft Journey early-out: tapping "End Scene" after a meaningful
    // session (≥15s) should still count the skill as practiced. Without
    // this, the only completion path was getting all the way through
    // every line — most users tap End Scene first and were left stuck
    // on the same node forever. The BE complete_node is idempotent, so
    // re-firing on a session the user already finished is harmless.
    // Not when the scene ran to its last line, though: the sceneComplete
    // effect already dispatched, and a second response (already_done) would
    // overwrite lastResult and swallow the Craft Journey celebration.
    if (craftSkill && duration >= 15 && !craftDoneRef.current) {
      dispatch(completeCraftNode({ node: craftSkill, stars: 2 }))
        .then(() => dispatch(fetchCraftJourney()));
    }
    next();
  }, [onExit, dispatch, lines, userRole, craftSkill, stopNativeListen, stopCurrentAudio, audioContextRef]);

  // Cleanup on unmount
  useEffect(() => {
    // The cache Map is mutated in place as lines are prefetched after mount.
    const ttsCache = ttsCacheRef.current;
    return () => {
      jumpSeqRef.current += 1;
      isActiveRef.current = false;
      playGenRef.current += 1;
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch { /* Optional operation failed; continue with the existing fallback. */ }
      }
      // Capacitor resolves a plugin's web stub through a dynamic import, so
      // these REJECT A PROMISE rather than throwing — and a try/catch around a
      // call we never await catches nothing. On the web the stub rejects with
      // "Speech recognition is not available on the web." and it surfaced as an
      // unhandled rejection every time someone left Live Scene Mode in a
      // browser (Sentry JAVASCRIPT-REACT-R). Unmount cleanup cannot be async,
      // so catch the promise instead. Promise.resolve().then() rather than a
      // bare .catch() because it also covers a stub that throws synchronously.
      Promise.resolve().then(() => NativeSpeech.stop()).catch(() => { /* not running */ });
      Promise.resolve().then(() => NativeSpeech.removeAllListeners()).catch(() => { /* none */ });
      if (nativeTickRef.current) clearInterval(nativeTickRef.current);
      if (nativeConfirmRef.current) clearTimeout(nativeConfirmRef.current);
      if (cueConfirmRef.current) clearTimeout(cueConfirmRef.current);
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
      // Abort every in-flight prefetch on unmount.
      ttsCache.forEach((entry) => {
        try { entry.controller.abort(); } catch { /* already settled */ }
      });
      ttsCache.clear();
      if (audioRef.current) {
        try { audioRef.current.stop(); } catch { /* Optional operation failed; continue with the existing fallback. */ }
        audioRef.current = null;
      }
      // If the user backed out without tapping End, the timer is still
      // live — log whatever they got so home practice time isn't lost.
      const startedAt = sceneStartTimeRef.current;
      if (startedAt) {
        const duration = Math.round((Date.now() - startedAt) / 1000);
        if (duration >= 5) {
          axios.post('/v1/growth/practice/log/', { seconds: duration }).catch(() => {});
        }
        sceneStartTimeRef.current = null;
      }
    };
  }, []);

  // Voice picker
  if (showVoicePicker) {
    return (
      <VoicePicker
        partnerCharacters={partnerCharacters}
        primaryVoice={voice}
        settings={readerSettings}
        onSettings={updateReaderSettings}
        onSelect={onVoiceSelected}
        // Opened from the start screen (a voice was already chosen in the role
        // picker): Cancel goes back there instead of leaving the reader.
        onCancel={initialVoice ? () => setShowVoicePicker(false) : onExit}
      />
    );
  }

  // ── Mode Picker ─────────────────────────────────────────────────────────────
  if (showModePicker) {
    return (
      <ModePicker
        prePauseSeconds={prePauseSeconds}
        setPrePauseSeconds={setPrePauseSeconds}
        onPreTimed={() => { primeAudio(); saveReaderPrefs({ timed: true, pauseSeconds: prePauseSeconds }); startPreTimedScene(pendingVoice || voice, prePauseSeconds); }}
        // Only the voice reader needs the mic, so this is where it is asked for.
        onVoice={() => { primeAudio(); saveReaderPrefs({ timed: false }); setShowModePicker(false); setShowMicPermission(true); }}
        onBack={() => setShowModePicker(false)}
      />
    );
  }

  // No Web Speech API (Safari / Firefox desktop) is NOT a dead end — the scene
  // runs on the pre-timed reader instead, the same fallback iOS takes. See the
  // routing in onVoiceSelected and the Begin handler below.
  const canHearActor = !!SpeechRecognition || isNativeIOS();

  const statusLabel = status === 'listening' && readerMode === 'listen'
    ? '🎧 Your line. I\'m listening'
    : status === 'listening' && readerMode === 'pretimed'
    ? '🎬 Your line. Deliver it now'
    : status === 'thinking'
    ? `${partnerName} ${STATUS_MESSAGES.thinking}`
    : STATUS_MESSAGES[status];

  return (
    <div
      className="dst-rehearsal fixed inset-0 z-[60] flex flex-col overflow-hidden"
      data-started={sceneStarted}
      data-paused={isPaused}
      data-complete={sceneComplete}
      data-running={sceneStarted && !isPaused && !sceneComplete}
      style={{
        background: 'var(--aurora-bg, #FAFAF7)',
        // Full-screen takeover: keep the top bar out of the notch and the
        // bottom status bar (with the mobile Pause/End controls) above the
        // home indicator.
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      {/* Mic Permission Modal */}
      <PermissionsModal
        isOpen={showMicPermission}
        requireCamera={false}
        requireMic={true}
        context="Live Study Mode"
        onGranted={() => {
          // Belt + suspenders: prime audio again inside this gesture in case
          // iOS suspended the context between Begin and Allow.
          primeAudio();
          startHandsFree();
        }}
        onDenied={() => {
          setShowMicPermission(false);
          // No mic is not a dead end: the timed reader runs without one.
          startPreTimedSceneRef.current?.(voice, prePauseSeconds);
        }}
      />
      {/* Top Bar */}
      <StudioRehearsalHeader role={userRole} lineIndex={currentLineIdx} lineCount={lines.length} onEnd={() => endScene()} />
      {errorMsg && <div role="alert" className="mx-4 my-2 p-3 rounded-xl bg-red-50 text-red-800 text-sm shrink-0">{errorMsg}</div>}
      {(sceneStarted ? isPaused : !autoStart) && <div className="px-4 overflow-y-auto max-h-[40vh] shrink-0"><ReaderSettings value={readerSettings} onChange={updateReaderSettings}/></div>}
      <div className="dst-rehearsal-header flex items-center justify-between px-6 py-4 border-b border-[#1a1a2e]">
        <div className="flex items-center gap-3">
          <div className="w-2 h-2 rounded-full bg-[#D4A85F] animate-pulse" />
            <span className="text-[#0A0A0A] font-semibold text-sm">Scene study</span>
          {readerMode === 'pretimed' && (
            <span className="text-xs bg-[#D4A85F]/20 text-[#7A5A18] border border-[#D4A85F]/30 px-2 py-0.5 rounded-full font-semibold ml-2">
              ⏱ Pre-Timed
            </span>
          )}
          {readerMode === 'voice' && (
            <span className="text-xs bg-[#A7ECDA]/15 text-[#A7ECDA] border border-[#A7ECDA]/20 px-2 py-0.5 rounded-full font-semibold ml-2">
              🎙 Voice
            </span>
          )}
          {readerMode === 'listen' && (
            <span className="text-xs bg-[#A7ECDA]/15 text-[#7A5A18] border border-[#A7ECDA]/30 px-2 py-0.5 rounded-full font-semibold ml-2">
              🎧 Listening
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {sceneStarted && !sceneComplete && (
            <button
              type="button"
              onClick={goBack}
              className="min-h-[44px] px-4 py-2 rounded-lg border border-[#D4A85F]/40 text-[#7A5A18] hover:bg-[#D4A85F]/10 text-sm font-medium cursor-pointer"
            >
              ↺ Go back
            </button>
          )}
          {sceneStarted && !sceneComplete && (
            <button
              onClick={isPaused ? resumeScene : pauseScene}
              className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                isPaused
                  ? 'bg-[#D4A85F] text-[#0A0A0A] hover:bg-[#C09850]'
                  : 'border border-[#D4A85F]/40 text-[#7A5A18] hover:bg-[#D4A85F]/10'
              }`}
            >
              {isPaused ? '▶ Resume' : '⏸ Pause'}
            </button>
          )}
          <button
            onClick={() => endScene()}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center px-4 py-2 rounded-lg border border-red-500/40 text-red-400 hover:bg-red-500/10 text-sm font-medium transition-colors cursor-pointer"
          >
            End Scene
          </button>
        </div>
      </div>

      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {/* Mobile "your turn" indicator + manual Next button — only on
            actor lines. iOS WKWebView can't actually listen to the
            actor's voice, so tapping Next is how the scene advances
            once they finish delivering the line. A safety timer
            (pauseSecs * 2) still fires as a fallback. */}
        {status === 'listening' && lines[currentLineIdx]?.character === userRole && (
          <div className="dst-rehearsal-cue lg:hidden w-full">
            <button
              type="button"
              onClick={forceAdvanceActor}
              className="w-full flex items-center justify-center gap-2 py-3 bg-[#D4A85F] active:bg-[#C09850] text-[#0A0A0A] font-bold text-sm tracking-wide cursor-pointer transition-colors"
              style={{ touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#7A5A18] animate-pulse" />
              {readerMode === 'listen' ? 'Your turn · tap to skip' : 'Your turn · tap when done'}
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12h14M13 5l7 7-7 7" />
              </svg>
            </button>
            {readerMode === 'listen' && liveTranscript && (
              <div className="w-full px-4 py-1.5 text-center text-xs text-[#7A5A18]/80 italic truncate">“{liveTranscript}”</div>
            )}
            {readerMode === 'listen' && (
              <button
                type="button"
                onClick={() => switchToPretimedRef.current?.()}
                className="w-full text-center py-2 text-xs text-[#7A5A18]/70 underline cursor-pointer"
                style={{ touchAction: 'manipulation' }}
              >
                Trouble hearing you? Switch to timed mode
              </button>
            )}
          </div>
        )}
        <StudioScript lines={lines} userRole={userRole} currentLineIdx={currentLineIdx} panelRef={scriptPanelRef} hideActor={readerSettings.hideActor} showDirections={readerSettings.showDirections}
          speakDirections={readerSettings.speakDirections} spokenWord={spokenWord}
          onPick={sceneStarted && (isPaused || sceneComplete) ? runFrom : undefined} results={sceneComplete ? results : undefined}/>

        {/* Main Stage */}
        <div className="dst-rehearsal-stage flex-1 flex flex-col items-center justify-center px-4 lg:px-6 min-h-0 overflow-y-auto relative z-10 bg-[var(--aurora-bg,#FAFAF7)]">

          {/* START SCREEN — shown before scene begins */}
          {status === 'idle' && !sceneStarted && !autoStart && (
            <div className="text-center max-w-sm w-full">
              <div className="w-14 h-14 rounded-full bg-[#D4A85F]/15 flex items-center justify-center mx-auto mb-7">
                <svg className="w-7 h-7 text-[#7A5A18]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 18.75a6 6 0 006-6v-1.5m-6 7.5a6 6 0 01-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 01-3-3V4.5a3 3 0 116 0v8.25a3 3 0 01-3 3z" />
                </svg>
              </div>
              <h2
                className="text-[#0A0A0A] text-3xl font-medium tracking-tight mb-3"
                style={{ fontFamily: "'Playfair Display', serif" }}
              >
                Ready to study?
              </h2>
              <p className="text-[rgba(10,10,10,0.55)] text-sm mb-10 tracking-wide">
                <span className="text-[#7A5A18] font-semibold">{userRole}</span>
                <span className="mx-2 text-[rgba(10,10,10,0.25)]">·</span>
                <span className="text-[#0A0A0A] font-semibold">{partnerName}</span>
              </p>
              <button
                onClick={() => {
                  // Unlock audio inside the user gesture — iOS WKWebView
                  // requires this BEFORE any later async playback.
                  primeAudio();
                  // The timed reader needs no mic, so don't ask for one.
                  if (!canHearActor) {
                    startPreTimedSceneRef.current?.(voice, prePauseSeconds);
                    return;
                  }
                  // Web: choose the reader first (timed vs voice). Every mount
                  // passes initialVoice, so the voice picker that used to lead
                  // here never ran and the choice was unreachable. iOS keeps
                  // its listen-by-default path.
                  if (!isNativeIOS() && canListen) {
                    setShowModePicker(true);
                    return;
                  }
                  setShowMicPermission(true);
                }}
                className="w-full bg-[#D4A85F] hover:bg-[#C09850] text-[#0A0A0A] px-8 py-3.5 rounded-full font-semibold text-base transition-colors cursor-pointer flex items-center justify-center gap-2.5"
              >
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M8 5v14l11-7z" />
                </svg>
                Begin
              </button>
              {/* Per-character casting: the picker's own gate (!initialVoice)
                  never opens now that the role picker always supplies a voice. */}
              {partnerCharacters.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowVoicePicker(true)}
                  className="mt-4 min-h-[44px] px-3 text-sm text-[#7A5A18] underline cursor-pointer"
                >
                  Recast voices
                </button>
              )}
              <p className="text-[rgba(10,10,10,0.4)] text-xs mt-5 leading-relaxed">
                {canHearActor
                  ? 'Say your line, then pause. The AI handles the rest.'
                  : "This browser can't listen for your cue, so the reader runs on a timer. Tap Next when you finish a line."}
              </p>
            </div>
          )}

          {/* Paused Overlay */}
          {isPaused && sceneStarted && (
            <div className="studio-paused-overlay absolute inset-0 z-20 flex flex-col items-center justify-center bg-transparent/80 backdrop-blur-sm">
              <div className="text-6xl mb-4">⏸</div>
              <h2 className="text-[#0A0A0A] text-2xl font-bold mb-2">Scene Paused</h2>
              <p className="text-[rgba(10,10,10,0.62)] text-sm mb-6">Take a moment. Resume when you&apos;re ready.</p>
              <div className="flex gap-3">
                <button
                  onClick={resumeScene}
                  className="bg-[#D4A85F] hover:bg-[#C09850] text-[#0A0A0A] px-8 py-3 rounded-xl font-semibold transition-colors cursor-pointer flex items-center gap-2"
                >
                  <span>▶</span> Resume Scene
                </button>
                <button
                  onClick={() => endScene()}
                  className="border border-red-500/40 text-red-400 hover:bg-red-500/10 px-6 py-3 rounded-xl font-semibold transition-colors cursor-pointer"
                >
                  End Scene
                </button>
              </div>
            </div>
          )}

          {/* AI Character Line Display — when listening, show the
              user's UPCOMING line in big teleprompter type so they can
              read it. When the AI is speaking, show the AI line. */}
          {sceneComplete && <SceneResults summary={summarize(lines, userRole, results)} {...runInfo}
            hideActor={readerSettings.hideActor} showDirections={readerSettings.showDirections}
            onPractice={readerMode === 'pretimed' ? undefined : practice} />}
          {!sceneComplete && (sceneStarted || status !== 'idle') && (
          <div className="dst-rehearsal-quote text-center max-w-2xl w-full mb-2 lg:mb-4">
            {status === 'playing' || aiCurrentLine ? (
              <>
                <span className="text-[#7A5A18] text-xs font-bold uppercase tracking-widest block mb-3">
                  {aiCurrentCharacter || partnerName}
                </span>
                <p className="text-[#0A0A0A] text-xl md:text-3xl font-light leading-relaxed">
                  <ReaderDialogue text={aiCurrentLine} showDirections={readerSettings.showDirections} speakDirections={readerSettings.speakDirections} spokenWord={spokenWord}/>
                </p>
              </>
            ) : status === 'listening' && lines[currentLineIdx]?.character === userRole ? (
              <>
                <span className="text-[#7A5A18] text-xs font-bold uppercase tracking-widest block mb-3">
                  Your line · {userRole}
                </span>
                <p className="text-[#0A0A0A] text-xl md:text-3xl font-light leading-relaxed px-2">
                  <ReaderDialogue key={`${currentLineIdx}-${readerSettings.hideActor}`} text={lines[currentLineIdx]?.dialogue} hidden={readerSettings.hideActor} showDirections={readerSettings.showDirections}/>
                </p>
              </>
            ) : status === 'listening' ? (
              <p className="text-[rgba(10,10,10,0.62)] text-lg">Your turn...</p>
            ) : null}
          </div>
          )}

          {/* Wide screens; phones get these from StudioRehearsalControls. */}
          {sceneStarted && !isPaused && (sceneComplete || (status === 'listening' && lines[currentLineIdx]?.character === userRole)) && (
            <div className="hidden lg:flex items-center gap-3 mt-4">
              <button
                type="button"
                onClick={sceneComplete ? () => runFrom(0) : forceAdvanceActor}
                className="min-h-[48px] px-7 rounded-xl bg-[#D4A85F] hover:bg-[#C09850] text-[#0A0A0A] font-semibold cursor-pointer"
              >
                {sceneComplete ? 'Run it again' : 'Next line'}
              </button>
              {sceneComplete && onTape && (
                <button
                  type="button"
                  onClick={() => endScene(onTape)}
                  className="min-h-[48px] px-6 rounded-xl border-2 border-[#D4A85F] text-[#7A5A18] font-semibold cursor-pointer"
                >
                  Record self-tape
                </button>
              )}
            </div>
          )}

          {/* Status Indicator */}
          {!sceneComplete && <>
            <span className="hidden lg:block"><StatusIndicator status={status} /></span>
            <span className="dst-rehearsal-mic lg:hidden"><StatusIndicator status={status} compact={true} /></span>
          </>}

          {/* Status Label */}
          <div className="dst-rehearsal-status mt-2 mb-3 lg:mb-6">
            <span
              className={`text-sm font-medium px-4 py-1.5 rounded-full ${
                status === 'listening'
                  ? 'bg-[#D4A85F]/10 text-[#7A5A18]'
                  : status === 'thinking'
                  ? 'bg-[#D4A85F]/10 text-[#7A5A18]'
                  : status === 'playing'
                  ? 'bg-[#1AB680]/10 text-[var(--dst-brass-ink)]'
                  : status === 'error'
                  ? 'bg-red-500/10 text-red-400'
                  : 'text-[rgba(10,10,10,0.62)]'
              }`}
            >
              {sceneComplete ? 'Go again while it’s fresh, or put it on tape.' : statusLabel}
            </span>
          </div>

          {/* Live Transcript */}
          <div className="dst-rehearsal-transcript max-w-xl w-full text-center">
            {liveTranscript && status === 'listening' && (
              <p className="text-[rgba(10,10,10,0.4)] text-lg italic animate-pulse">&ldquo;{liveTranscript}&rdquo;</p>
            )}
          </div>

          {/* Conversation History (last few lines) */}
          {conversationHistory.length > 0 && (
            <div className="dst-rehearsal-history mt-8 max-w-lg w-full space-y-2 lg:hidden">
              {conversationHistory.slice(-4).map((turn, i) => (
                <div
                  key={i}
                  className={`text-xs px-3 py-2 rounded-lg ${
                    turn.role === 'actor'
                      ? 'bg-[#D4A85F]/10 text-[#7A5A18]/70 text-right'
                      : 'bg-white/5 text-[rgba(10,10,10,0.62)] text-left'
                  }`}
                >
                  <span className="font-bold uppercase text-[10px] block mb-0.5">
                    {turn.role === 'actor' ? userRole : partnerName}
                  </span>
                  <ReaderDialogue key={`${currentLineIdx}-${readerSettings.hideActor}`} text={turn.text} hidden={turn.role === 'actor' && readerSettings.hideActor} showDirections={readerSettings.showDirections}/>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Status Bar */}
      {sceneStarted && <StudioRehearsalControls status={status} paused={isPaused} complete={sceneComplete}
        actorTurn={status === 'listening' && lines[currentLineIdx]?.character === userRole}
        solo={solo} readerMode={readerMode} transcript={liveTranscript} onNext={forceAdvanceActor}
        onPause={pauseScene} onResume={resumeScene} onEnd={() => endScene()} onTimed={() => switchToPretimedRef.current?.()}
        onBack={goBack} onAgain={() => runFrom(0)} onTape={onTape && (() => endScene(onTape))} />}
      <div className="dst-rehearsal-footer px-4 sm:px-6 py-3 border-t border-[#1a1a2e] flex items-center justify-between">
        <div className="flex items-center gap-3 sm:gap-4 text-xs text-[rgba(10,10,10,0.62)]">
          <span>
            Line {Math.min(currentLineIdx + 1, lines.length)} of {lines.length}
          </span>
          <span className="hidden sm:inline">|</span>
          <span className="hidden sm:inline">{conversationHistory.length} exchanges</span>
        </div>
        <div className="flex items-center gap-2">
          {/* Mobile pause/end buttons — compact for bottom bar */}
          {sceneStarted && (
            <div className="flex items-center gap-2 sm:hidden">
              <button
                onClick={isPaused ? resumeScene : pauseScene}
                className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  isPaused
                    ? 'bg-[#D4A85F] text-[#0A0A0A]'
                    : 'border border-[#D4A85F]/40 text-[#7A5A18]'
                }`}
              >
                {isPaused ? 'Resume' : 'Pause'}
              </button>
              <button
                onClick={() => endScene()}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center px-3 rounded-lg border border-red-500/40 text-red-400 text-xs font-semibold transition-colors cursor-pointer"
              >
                End
              </button>
            </div>
          )}
          <span className="text-xs text-[rgba(10,10,10,0.62)] hidden sm:inline">
            {solo ? 'Monologue' : readerSettings.engine === 'basic' ? 'Device voice' : partnerCharacters.length > 1
              ? `${partnerCharacters.length} voices`
              : voiceLabel(voiceFor(partnerName))}
          </span>
        </div>
      </div>
    </div>
  );
}
