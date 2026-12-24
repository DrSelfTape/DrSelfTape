/**
 * Audio mixer for a self-tape with the AI reader in it.
 *
 *   mic ───── micGain ────────────┐
 *                                 ├─► recorded audio track
 *   reader ── tapeGain ───────────┘
 *        └─── roomGain ───────────► speaker, so the actor hears the cue
 *
 * The reader goes into the file directly rather than through the room, so it
 * is clean and its level is the actor's choice. The mic dips while the reader
 * speaks: otherwise the speaker's sound comes back through the mic and the
 * reader is heard twice.
 */
const MIC_DUCK = 0.2;
const RAMP_SECONDS = 0.04;

export function createTapeMixer(cameraStream, { AudioContextClass } = {}) {
  const AC = AudioContextClass || window.AudioContext || window.webkitAudioContext;
  if (!AC || !cameraStream?.getAudioTracks().length) return null;

  const ctx = new AC();
  const tape = ctx.createMediaStreamDestination();
  const mic = ctx.createMediaStreamSource(cameraStream);
  const micGain = ctx.createGain();
  const tapeGain = ctx.createGain();
  const roomGain = ctx.createGain();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;

  mic.connect(micGain);
  micGain.connect(tape);
  // Measured before the dip, so ducking never looks like the actor going quiet.
  mic.connect(analyser);
  tapeGain.connect(tape);
  roomGain.connect(ctx.destination);

  const samples = new Uint8Array(analyser.fftSize);
  let current = null;

  const setMic = (value) => {
    micGain.gain.cancelScheduledValues(ctx.currentTime);
    micGain.gain.setTargetAtTime(value, ctx.currentTime, RAMP_SECONDS);
  };

  const stopReader = () => { current?.(); };

  return {
    /** Camera picture + mixed sound: the stream to hand to MediaRecorder. */
    stream: new MediaStream([...cameraStream.getVideoTracks(), ...tape.stream.getAudioTracks()]),

    /** Call inside a tap. iOS only unlocks audio from a user gesture. */
    async resume() {
      if (ctx.state !== 'running') {
        // A blocked resume() can stay pending forever, so never wait on it alone.
        await Promise.race([
          ctx.resume().catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 1500)),
        ]);
      }
      return ctx.state === 'running';
    },

    isRunning: () => ctx.state === 'running',
    onStateChange(handler) { ctx.onstatechange = () => handler(ctx.state); },
    decode: (bytes) => ctx.decodeAudioData(bytes.slice(0)),
    setReaderVolume(value) { tapeGain.gain.setTargetAtTime(value, ctx.currentTime, RAMP_SECONDS); },

    /** Mic loudness right now, 0 to 1 (RMS). */
    level() {
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) sum += ((sample - 128) / 128) ** 2;
      return Math.sqrt(sum / samples.length);
    },

    /** Play one reader line. Resolves when it ends or is stopped. */
    playReader(buffer) {
      stopReader();
      return new Promise((resolve) => {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(tapeGain);
        source.connect(roomGain);
        let done = false;
        let watchdog;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(watchdog);
          source.onended = null;
          try { source.stop(); } catch { /* already ended */ }
          source.disconnect();
          if (current === finish) current = null;
          setMic(1);
          resolve();
        };
        current = finish;
        source.onended = finish;
        // An interrupted context never fires onended; do not hang the take.
        watchdog = setTimeout(finish, (buffer.duration + 1.5) * 1000);
        setMic(MIC_DUCK);
        source.start();
      });
    },

    stopReader,

    close() {
      stopReader();
      ctx.onstatechange = null;
      tape.stream.getTracks().forEach((track) => track.stop());
      ctx.close().catch(() => {});
    },
  };
}
