import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from '../../../redux/http';
import endPoints from '../../../redux/constant';
import { aiIdempotencyHeaders } from '../../../utils/aiIdempotency';
import { ttsBody } from '../../../utils/lineDelivery';
import { lineAudio } from '../../../utils/lineAudio';
import { spokenText } from '../../../utils/scriptParse';
import { cueProgress, tok } from '../../../utils/cueMatch';
import { createLineEndDetector } from '../../../utils/lineEnd';
import { createTapeMixer } from '../../../utils/tapeMixer';
import { assignPartnerVoices } from './partnerVoices';
import { sceneDirections } from './sceneDirections';

const LISTEN_INTERVAL_MS = 50;
const FETCH_CONCURRENCY = 2;

// Word matching is desktop-only during a take. On phones the recognizer and
// the camera compete for one microphone, and losing means a silent tape.
function desktopRecognizer() {
  if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1) return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function buildScene(lines, userRole, casting, directions) {
  return lines.map((line, i) => {
    const text = spokenText(line.dialogue);
    const isActor = line.character === userRole;
    const voice = casting[line.character];
    const direction = directions[i] || '';
    return { text, isActor, voice, direction, key: `${voice}\u0000${text}\u0000${direction}` };
  });
}

// One entry per distinct voice + line + direction: that is what a token is charged for.
function distinctReaderLines(scene) {
  const unique = new Map();
  scene.forEach((l) => { if (!l.isActor && l.text) unique.set(l.key, l); });
  return [...unique.values()];
}

async function errorMessage(err) {
  if (err?.response?.status === 402) return 'You’re out of AI tokens, so the reader can’t load every line.';
  try {
    const message = JSON.parse(new TextDecoder().decode(err.response.data))?.message;
    if (message) return message;
  } catch { /* not a JSON error body */ }
  return 'The reader’s voice could not load. Check your connection and try again.';
}

/**
 * The AI reader for a self-tape: loads every partner line BEFORE the take, then
 * plays each one into the recording when the actor finishes theirs.
 */
export default function useTapeReader({ lines, userRole, voice }) {
  const [status, setStatus] = useState('idle'); // idle | loading | ready | error
  const [loaded, setLoaded] = useState(0);
  const [error, setError] = useState('');
  const [currentLineIdx, setCurrentLineIdx] = useState(-1);
  const [turn, setTurn] = useState(null); // 'actor' | 'reader' | null

  const mixerRef = useRef(null);
  const buffersRef = useRef(new Map());
  const abortRef = useRef(null);
  const cueRef = useRef(null);
  const runRef = useRef(0);

  const casting = useMemo(() => {
    const partners = [...new Set(lines.map((l) => l.character).filter((c) => c && c !== userRole))];
    return assignPartnerVoices(partners, voice);
  }, [lines, userRole, voice]);

  const [directions, setDirections] = useState([]);
  const scene = useMemo(() => buildScene(lines, userRole, casting, directions), [lines, userRole, casting, directions]);
  const readerLines = useMemo(() => distinctReaderLines(scene), [scene]);

  /** Build the mixer. Must be called from a tap so iOS unlocks audio. */
  const openMixer = useCallback(async (cameraStream) => {
    if (!mixerRef.current) mixerRef.current = createTapeMixer(cameraStream);
    return (await mixerRef.current?.resume()) ? mixerRef.current : null;
  }, []);

  const load = useCallback(async (cameraStream) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('loading');
    setError('');
    try {
      const mixer = await openMixer(cameraStream);
      if (controller.signal.aborted) return;
      if (!mixer) throw Object.assign(new Error(), { friendly: 'This device blocked the reader’s audio. Tap to try again.' });

      const directed = await sceneDirections(lines);
      if (controller.signal.aborted) return;
      setDirections(directed);
      const wanted = distinctReaderLines(buildScene(lines, userRole, casting, directed));
      const queue = wanted.filter((l) => !buffersRef.current.has(l.key));
      setLoaded(wanted.length - queue.length);
      const worker = async () => {
        while (queue.length && !controller.signal.aborted) {
          const line = queue.shift();
          const body = ttsBody(line.text, line.voice, line.direction);
          let data = lineAudio.get(body); // already heard in rehearsal: no new token
          if (!data) {
            ({ data } = await axios.post(endPoints.tts, body, aiIdempotencyHeaders('tts', body, {
              responseType: 'arraybuffer', timeout: 25000, signal: controller.signal,
            })));
            if (!data?.byteLength) throw new Error('empty audio');
            lineAudio.keep(body, data);
          }
          buffersRef.current.set(line.key, await mixer.decode(data));
          if (!controller.signal.aborted) setLoaded((n) => n + 1);
        }
      };
      await Promise.all(Array.from({ length: FETCH_CONCURRENCY }, worker));
      if (!controller.signal.aborted) setStatus('ready');
    } catch (err) {
      if (controller.signal.aborted) return;
      const message = err.friendly || await errorMessage(err);
      controller.abort(); // stop the other worker spending tokens
      setError(message);
      setStatus('error');
    }
  }, [openMixer, lines, userRole, casting]);

  const waitForActor = useCallback((text, isLive) => new Promise((resolve) => {
    const mixer = mixerRef.current;
    const detector = createLineEndDetector(text);
    let recognition = null;
    let confirm = null;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearInterval(timer);
      clearTimeout(confirm);
      cueRef.current = null;
      if (recognition) {
        recognition.onresult = null;
        try { recognition.abort(); } catch { /* not running */ }
      }
      resolve();
    };
    const timer = setInterval(() => {
      if (!isLive()) { finish(); return; }
      if (mixer.isRunning() && detector.push(mixer.level(), performance.now())) finish();
    }, LISTEN_INTERVAL_MS);
    cueRef.current = finish;

    const Recognizer = desktopRecognizer();
    if (!Recognizer) return;
    try {
      recognition = new Recognizer();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';
      recognition.onresult = (event) => {
        const heard = Array.from(event.results, (r) => r[0].transcript).join(' ');
        const progress = cueProgress(text, heard);
        // Cover most of the line too: a repeated phrase can match the ending early.
        if (!confirm && progress.anchorReached && progress.covered >= progress.total * 0.6) {
          confirm = setTimeout(finish, progress.complete ? 350 : 600);
        }
      };
      recognition.start();
    } catch { recognition = null; /* loudness still brings the reader in */ }
  }), []);

  const stop = useCallback(() => {
    runRef.current += 1;
    cueRef.current?.();
    mixerRef.current?.stopReader();
    setTurn(null);
  }, []);

  /** Run the scene once. Resolves true if it reached the end. */
  const run = useCallback(async () => {
    const id = (runRef.current += 1);
    const isLive = () => runRef.current === id;
    mixerRef.current.stopReader(); // a preview must not run into the take
    for (let i = 0; i < scene.length; i += 1) {
      const line = scene[i];
      if (!isLive()) return false;
      setCurrentLineIdx(i);
      // A line that is only a stage direction has nothing to say or hear.
      if (tok(line.text).length === 0) continue;
      setTurn(line.isActor ? 'actor' : 'reader');
      if (line.isActor) await waitForActor(line.text, isLive);
      else await mixerRef.current.playReader(buffersRef.current.get(line.key));
    }
    if (!isLive()) return false;
    setTurn(null);
    return true;
  }, [scene, waitForActor]);

  const preview = useCallback(async () => {
    const first = readerLines.find((l) => buffersRef.current.has(l.key));
    if (!first || !(await mixerRef.current?.resume())) return;
    await mixerRef.current.playReader(buffersRef.current.get(first.key));
  }, [readerLines]);

  const cue = useCallback(() => cueRef.current?.(), []);
  const reset = useCallback(() => setCurrentLineIdx(-1), []);

  useEffect(() => () => {
    runRef.current += 1;
    abortRef.current?.abort();
    cueRef.current?.();
    mixerRef.current?.close();
    mixerRef.current = null;
  }, []);

  return {
    status, loaded, total: readerLines.length, error, currentLineIdx, turn,
    load, openMixer, run, stop, cue, preview, reset,
  };
}
