import { sfx } from "./sfx";
import { onVolumeChange, volumes } from "./volume";

// Background music: Nine Chronicles tracks streamed with <audio> elements (decoded on the fly, never
// held whole in memory), one element per track, cross-faded. Loudness is set by a GainNode per track
// in the shared audio context: iOS ignores <audio>.volume. Starts on the first tap.

const BASE = "https://jujeongmin.github.io/nine-chronicles-assets/sounds/music/";
const BASE_VOLUME = 0.35;

function target(): number {
  const v = volumes();
  return BASE_VOLUME * v.master * v.music;
}
const FADE_MS = 700;

export type Track =
  | "bgm_title"
  | "bgm_shop"
  | "bgm_stage_green"
  | "bgm_jotunheim_01"
  | "bgm_muspelheim_01"
  | "bgm_pvp_win"
  | "bgm_pvp_lose";

const ONCE: Track[] = ["bgm_pvp_win", "bgm_pvp_lose"];

interface Player {
  el: HTMLAudioElement;
  // Null when the browser has no AudioContext: then el.volume is used instead.
  gain: GainNode | null;
}

class Music {
  constructor() {
    // A moved slider applies at once to the track that is playing.
    onVolumeChange(() => {
      const p = this.current ? this.players.get(this.current) : null;
      if (p && !this.fading.has(p)) this.setLevel(p, target());
    });
  }

  private readonly players = new Map<Track, Player>();
  private current: Track | null = null;
  private wanted: Track | null = null;
  private unlocked = false;
  private hidden = false;
  private readonly fading = new Map<Player, number>();

  private player(track: Track): Player {
    let p = this.players.get(track);
    if (!p) {
      const el = new Audio();
      el.crossOrigin = "anonymous"; // before src: the file is on another site
      el.preload = "none";
      el.loop = !ONCE.includes(track);
      el.src = `${BASE}${track}.ogg`;
      const ctx = sfx.audio;
      let gain: GainNode | null = null;
      if (ctx) {
        // One source node per element, ever: the element and its node are kept and reused.
        gain = ctx.createGain();
        gain.gain.value = 0;
        ctx.createMediaElementSource(el).connect(gain).connect(ctx.destination);
      } else {
        el.volume = 0;
      }
      p = { el, gain };
      this.players.set(track, p);
    }
    return p;
  }

  private level(p: Player): number {
    return p.gain ? p.gain.gain.value : p.el.volume;
  }

  private setLevel(p: Player, v: number): void {
    const clamped = Math.max(0, Math.min(1, v));
    if (p.gain) p.gain.gain.value = clamped;
    else p.el.volume = clamped;
  }

  private fade(p: Player, to: number, then?: () => void): void {
    const running = this.fading.get(p);
    if (running) window.clearInterval(running);
    const from = this.level(p);
    const start = performance.now();
    const timer = window.setInterval(() => {
      const k = Math.min(1, (performance.now() - start) / FADE_MS);
      this.setLevel(p, from + (to - from) * k);
      if (k >= 1) {
        window.clearInterval(timer);
        this.fading.delete(p);
        then?.();
      }
    }, 40);
    this.fading.set(p, timer);
  }

  // Called from every user gesture (browsers refuse to start audio before one). Safe to repeat: it
  // only retries the wanted track when it is not already playing.
  unlock(): void {
    this.unlocked = true;
    if (!this.wanted || this.hidden || sfx.muted) return;
    const p = this.current ? this.players.get(this.current) : null;
    // Playing already, or a one-off jingle that has finished: leave it.
    if (this.current === this.wanted && p && (!p.el.paused || p.el.ended)) return;
    this.current = null;
    this.play(this.wanted);
  }

  play(track: Track): void {
    this.wanted = track;
    if (!this.unlocked || this.hidden || sfx.muted) return;
    if (this.current === track) return;
    const old = this.current ? this.players.get(this.current) : null;
    if (old && old !== this.players.get(track)) this.fade(old, 0, () => old.el.pause());
    const p = this.player(track);
    this.current = track;
    if (ONCE.includes(track)) p.el.currentTime = 0;
    p.el.play().then(
      () => this.fade(p, target()),
      () => {
        // Refused (no gesture yet, or the file could not load): the next tap tries again.
        if (this.current === track) this.current = null;
      },
    );
  }

  // Tab hidden: pause; shown again: carry on with the wanted track.
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    if (hidden) {
      for (const p of this.players.values()) p.el.pause();
      this.current = null;
    } else if (this.unlocked && this.wanted) {
      this.play(this.wanted);
    }
  }

  // Follows the sound toggle.
  setMuted(muted: boolean): void {
    if (muted) {
      for (const p of this.players.values()) p.el.pause();
      this.current = null;
    } else if (this.wanted) {
      this.play(this.wanted);
    }
  }
}

export const music = new Music();
