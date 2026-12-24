/**
 * Create (or wake) an AudioContext so the reader can be heard.
 *
 * Must run synchronously inside a tap: iOS only unlocks audio there. Returns
 * null where Web Audio is unavailable; the reader then plays through <audio>.
 */
export function unlockAudio(existing = null) {
  try {
    let ctx = existing;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume();
    // Play a 1-sample silent buffer to fully unlock the context on iOS
    const src = ctx.createBufferSource();
    src.buffer = ctx.createBuffer(1, 1, 22050);
    src.connect(ctx.destination);
    src.start(0);
    return ctx;
  } catch {
    return existing;
  }
}
