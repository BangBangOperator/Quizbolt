// Tiny sound + haptic helpers. Sounds are generated with the Web Audio API (no files to ship).
// Every call is a no-op when the person has switched the feature off or the browser can't do it.
let ctx = null;

function tone(freq, start, length, type = "sine", volume = 0.08) {
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t = ctx.currentTime + start;
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + length);
  } catch {
    /* audio blocked or unsupported */
  }
}

function buzz(pattern) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* ignore */
  }
}

const SOUNDS = {
  correct: () => {
    tone(660, 0, 0.12);
    tone(880, 0.1, 0.18);
  },
  streak: () => {
    tone(660, 0, 0.1);
    tone(880, 0.08, 0.1);
    tone(1100, 0.16, 0.2);
  },
  wrong: () => tone(180, 0, 0.28, "triangle", 0.1),
  finish: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.22)),
};
const HAPTICS = { correct: 25, streak: [25, 40, 25], wrong: [60, 40, 60], finish: [30, 30, 30, 30, 80] };

export function cue(name, prefs) {
  if (prefs.sound) SOUNDS[name]?.();
  if (prefs.haptics) buzz(HAPTICS[name]);
}
