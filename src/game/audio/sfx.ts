// Short chiptune effects made on the fly: no audio files to fetch or decode.
import { onVolumeChange, volumes } from "./volume";

const BASE_GAIN = 0.32;

export type SfxName = "hit" | "crit" | "magic" | "cast" | "die" | "buy" | "merge" | "reroll" | "win" | "lose" | "click" | "error" | "heal";

const MIN_GAP_MS = 45;
const MUTE_KEY = "valhalla-draft-mute";

// The title's sound on/off switch is gone (the volume sliders in Settings replace it), so a mute saved
// by it is dropped: otherwise a player who once muted would have no way back to sound.
function readMuted(): boolean {
  try {
    localStorage.removeItem(MUTE_KEY);
  } catch {
    // Nothing saved, then.
  }
  return false;
}

class Sfx {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly last = new Map<SfxName, number>();
  muted = readMuted();

  // The shared audio context, once a tap has made one (music plays through it too).
  get audio(): AudioContext | null {
    return this.context;
  }

  // Browsers only allow sound after a tap. Called on every tap, key and click: a phone may not count
  // the first touch's pointerdown as one, and iOS leaves the context "interrupted" after a call.
  unlock(): void {
    if (!this.context) {
      const Ctor = window.AudioContext;
      if (!Ctor) return;
      // Safari 16.4+: play like media, so the ringer switch does not silence the game.
      try {
        const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
        if (session) session.type = "playback";
      } catch {
        // Older browsers: nothing to set.
      }
      this.context = new Ctor();
      this.master = this.context.createGain();
      this.master.gain.value = this.level();
      onVolumeChange(() => {
        if (this.master) this.master.gain.value = this.level();
      });
      this.master.connect(this.context.destination);
      const length = Math.floor(this.context.sampleRate * 0.25);
      this.noise = this.context.createBuffer(1, length, this.context.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.context.state !== "running" && !document.hidden) void this.context.resume().catch(() => {});
  }

  // Tab hidden: stop the clock (battery, no sound in the background). Shown again: back on.
  setHidden(hidden: boolean): void {
    if (!this.context) return;
    if (hidden) void this.context.suspend().catch(() => {});
    else void this.context.resume().catch(() => {});
  }

  private level(): number {
    const v = volumes();
    return BASE_GAIN * v.master * v.sfx;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
    } catch {
      // Only a preference.
    }
  }

  private tone(type: OscillatorType, from: number, to: number, start: number, length: number, volume: number): void {
    const { context, master } = this;
    if (!context || !master) return;
    const at = context.currentTime + start;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + length);
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    osc.connect(gain).connect(master);
    osc.start(at);
    osc.stop(at + length + 0.01);
  }

  private burst(length: number, volume: number, cutoff: number): void {
    const { context, master, noise } = this;
    if (!context || !master || !noise) return;
    const at = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = cutoff;
    const gain = context.createGain();
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    source.connect(filter).connect(gain).connect(master);
    source.start(at);
    source.stop(at + length + 0.01);
  }

  play(name: SfxName): void {
    if (this.muted || !this.context || this.context.state !== "running") return;
    const now = performance.now();
    if (now - (this.last.get(name) ?? -1000) < MIN_GAP_MS) return;
    this.last.set(name, now);
    switch (name) {
      case "hit": this.burst(0.07, 0.5, 1800); this.tone("square", 180, 90, 0, 0.06, 0.12); break;
      case "crit": this.burst(0.12, 0.7, 3200); this.tone("square", 420, 120, 0, 0.12, 0.2); break;
      case "magic": this.tone("triangle", 720, 240, 0, 0.14, 0.3); break;
      case "cast": this.tone("sawtooth", 200, 880, 0, 0.18, 0.12); break;
      case "die": this.tone("square", 260, 50, 0, 0.3, 0.2); this.burst(0.2, 0.3, 900); break;
      case "heal": this.tone("sine", 520, 1040, 0, 0.2, 0.3); break;
      case "buy": this.tone("square", 660, 660, 0, 0.05, 0.16); this.tone("square", 990, 990, 0.05, 0.08, 0.16); break;
      case "merge": [523, 659, 784, 1047].forEach((f, i) => this.tone("square", f, f, i * 0.07, 0.1, 0.18)); break;
      case "reroll": this.tone("triangle", 300, 700, 0, 0.1, 0.25); break;
      case "win": [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone("square", f, f, i * 0.1, 0.16, 0.18)); break;
      case "lose": [392, 330, 262, 196].forEach((f, i) => this.tone("square", f, f, i * 0.14, 0.2, 0.18)); break;
      case "click": this.tone("square", 500, 400, 0, 0.03, 0.1); break;
      case "error": this.tone("square", 160, 120, 0, 0.12, 0.18); break;
    }
  }
}

export const sfx = new Sfx();
