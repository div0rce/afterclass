// apps/web — the game's few sounds, made on the spot with Web Audio: no files, nothing to load.
// A sound only ever plays after the player has pressed something (the first call that makes the
// audio context is `unlock`, from a press), and never while they have sound switched off.
const KEY = 'quad:sound:v1';

export type Sound = 'place' | 'earn' | 'event';

// Each sound is a few square-wave notes: [frequency Hz, starts at s, lasts s].
export const NOTES: Readonly<Record<Sound, ReadonlyArray<readonly [number, number, number]>>> = {
  // The knock of it landing, then the pop.
  place: [
    [196, 0, 0.05],
    [784, 0.05, 0.07],
  ],
  earn: [
    [660, 0, 0.08],
    [880, 0.08, 0.08],
    [1320, 0.16, 0.14],
  ],
  event: [
    [440, 0, 0.1],
    [660, 0.12, 0.1],
    [440, 0.24, 0.1],
    [660, 0.36, 0.16],
  ],
};

let context: AudioContext | null = null;

export function soundOn(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

const listeners = new Set<() => void>();

/** For `useSyncExternalStore`: the switch can be read by more than one control. */
export function subscribeSound(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setSoundOn(on: boolean): void {
  try {
    window.localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // ponytail: no storage, no memory: the switch then stays on. Keep it in a variable if anyone browses that way and minds.
  }
  for (const listener of listeners) listener();
}

/** Call from a press: from then on the page may make sound. */
export function unlock(): void {
  if (context || typeof window === 'undefined' || typeof window.AudioContext === 'undefined') return;
  try {
    context = new window.AudioContext();
  } catch {
    context = null;
  }
}

/** `after` holds it back that many milliseconds, for a sound that belongs to something still falling. */
export function play(sound: Sound, after = 0): void {
  if (!context || !soundOn()) return; // no press yet, or switched off
  if (context.state === 'suspended') void context.resume().catch(() => undefined);
  const start = context.currentTime + after / 1000;
  for (const [frequency, at, length] of NOTES[sound]) {
    const tone = context.createOscillator();
    const level = context.createGain();
    tone.type = 'square';
    tone.frequency.value = frequency;
    level.gain.setValueAtTime(0.05, start + at);
    level.gain.exponentialRampToValueAtTime(0.0001, start + at + length);
    tone.connect(level).connect(context.destination);
    tone.start(start + at);
    tone.stop(start + at + length);
  }
}
